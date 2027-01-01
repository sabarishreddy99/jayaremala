from __future__ import annotations

import asyncio
import json
import re
import logging
import threading
import time
from typing import Iterator, Literal

import google.genai as genai
from google.genai import types
from fastapi import APIRouter, HTTPException
from app.core.limiter import client_ip, limiter
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field

from fastapi import Request

from app.core.settings import settings
from app.db import analytics
from app.db import answer_cache
from app.obs.trace import Trace
from app.rag import graph as rag_graph
from app.rag import store as rag_store

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/ai", tags=["ai"])

from app.rag import persona  # noqa: E402  (after router so import order matches the rest of the module)

_genai_client: genai.Client | None = None

# Avocado's system prompt is built from the knowledge files (rag/persona.py):
# core facts, contact, page links and the intro proof points all follow what
# the admin publishes, so nothing here can go stale.



# SDK clients are built lazily under this lock. Both google-genai and openai
# close their HTTP connection when a client object is garbage-collected, so two
# threads racing to build one would leave a loser that closes mid-request
# ("Cannot send a request, as the client has been closed").
_client_lock = threading.Lock()


def _get_client() -> genai.Client:
    global _genai_client
    if _genai_client is None:
        if not settings.google_api_key:
            raise HTTPException(status_code=503, detail="GOOGLE_API_KEY is not configured")
        with _client_lock:
            if _genai_client is None:
                _genai_client = genai.Client(api_key=settings.google_api_key)
    return _genai_client


# ── Multi-provider generation (Gemini + OpenAI-compatible free tiers) ─────────
# Chain entries are "provider:model" (bare names default to gemini). Groq and
# OpenRouter speak the OpenAI API, so one client type covers both; stacking their
# free tiers behind Gemini keeps the chatbot answering after Gemini's daily quota.

_openai_clients: dict[str, object] = {}

_OPENAI_PROVIDERS = {
    "groq":       ("https://api.groq.com/openai/v1", "groq_api_key"),
    "openrouter": ("https://openrouter.ai/api/v1",   "openrouter_api_key"),
}


def _split(entry: str) -> tuple[str, str]:
    """'provider:model' → (provider, model); a bare name defaults to gemini."""
    if ":" in entry:
        provider, _, model = entry.partition(":")
        return provider, model
    return "gemini", entry


def _openai_client(provider: str):
    client = _openai_clients.get(provider)
    if client is None:
        import openai
        base_url, key_attr = _OPENAI_PROVIDERS[provider]
        api_key = getattr(settings, key_attr, "")
        if not api_key:
            raise HTTPException(status_code=503, detail=f"{provider} API key is not configured")
        with _client_lock:
            client = _openai_clients.get(provider)
            if client is None:
                client = openai.OpenAI(base_url=base_url, api_key=api_key)
                _openai_clients[provider] = client
    return client


def _gemini_models() -> list[str]:
    """Bare Gemini model names from the chain — for Gemini-only paths (agent mode)."""
    out: list[str] = []
    for entry in settings.model_chain:
        provider, model = _split(entry)
        if provider == "gemini":
            out.append(model)
    return out


_GREETINGS = frozenset({
    "hi", "hello", "hey", "howdy", "sup", "yo", "hiya", "greetings",
    "good morning", "good afternoon", "good evening", "morning", "afternoon", "evening",
})

_HYDE_PROMPT = (
    "Write 2-3 sentences of factual biography text about Jaya Sabarish Reddy Remala that directly answers this question. "
    "Third person, specific details and numbers only. Be concise.\n"
    "Question: {question}"
)


# Strong category signals — these retrieve well via the name-anchored + topic
# query variants already, so HyDE's extra LLM round-trip adds latency without
# improving precision. Skip it for them; reserve HyDE for genuinely vague queries.
_HYDE_SKIP_KEYWORDS = (
    "experience", "work", "job", "role", "company", "wipro", "shell", "nyu", "intern",
    "project", "built", "build", "snaplog", "codecollab", "genecart", "hackathon", "qualcomm",
    "skill", "stack", "tech", "language", "framework", "python", "react", "aws", "kubernetes",
    "education", "degree", "university", "gpa", "tandon", "master",
    "contact", "email", "reach", "hire", "linkedin", "resume", "cv",
    "award", "win", "achiev", "available", "open to", "location", "based", "who is",
    "quote", "saying", "wisdom", "gallery", "photo", "milestone",
    "now", "currently", "right now", "these days",
)

_hyde_cache: dict[str, "str | None"] = {}
_HYDE_CACHE_MAX = 256


def _should_use_hyde(stripped: str) -> bool:
    if len(stripped) < 15 or stripped in _GREETINGS:
        return False
    if any(kw in stripped for kw in _HYDE_SKIP_KEYWORDS):
        return False
    return True


async def _hyde_query(user_message: str) -> str | None:
    """HyDE — Hypothetical Document Embeddings (Gao et al. 2022).
    Generates a short hypothetical answer and embeds *that* for vector search.
    Only runs for genuinely vague queries (no strong category signal); results
    are cached by normalized query and the call is hard-timeout bounded.
    """
    stripped = user_message.lower().strip()
    if not _should_use_hyde(stripped):
        return None
    if stripped in _hyde_cache:
        return _hyde_cache[stripped]

    prompt = _HYDE_PROMPT.format(question=user_message)
    try:
        loop = asyncio.get_running_loop()
        doc = await asyncio.wait_for(
            loop.run_in_executor(None, lambda: _generate("", prompt)),
            timeout=2.5,
        )
        result = doc.strip() or None
    except Exception as exc:
        logger.debug("HyDE generation skipped: %s", exc)
        result = None

    if len(_hyde_cache) >= _HYDE_CACHE_MAX:
        _hyde_cache.clear()
    _hyde_cache[stripped] = result
    return result


def _mentions(text: str, names: list[str]) -> bool:
    """Whole-word match, so a short name like "cas" does not fire on "case"."""
    return any(re.search(rf"(?<![a-z0-9]){re.escape(n)}(?![a-z0-9])", text) for n in names if n)


def _build_rag_queries(req: ChatRequest) -> list[str]:
    """Generate up to 4 targeted query angles: verbatim, name-anchored, topic keyword, follow-up context."""
    queries = [req.message]

    # Name-anchored variant improves person-specific retrieval
    queries.append(f"{req.message} Jaya Sabarish Reddy Remala")

    # Single topic-specific keyword variant (mutually exclusive, first match wins).
    # Company, project and school names come from the knowledge files.
    stripped = req.message.lower().strip()
    topic_q = persona.topic_queries()
    topic_kw = persona.topic_keywords()
    if stripped in {"hi", "hello", "hey", "howdy", "sup", "yo", "hiya", "greetings", "good morning",
                    "good afternoon", "good evening", "morning", "afternoon", "evening"} or \
            (len(stripped) < 20 and any(kw in stripped for kw in ["hi ", "hello ", "hey ", "howdy"])):
        queries.append("who is Jaya Sabarish Reddy Remala background profile achievements summary")
    # Specific topics first, so "how does he work" or "tell me about the case
    # study" are not swallowed by the broad work / intro branches below.
    elif any(kw in stripped for kw in ["case stud", "case-stud"]):
        queries.append("case study brief challenge research solution impact prototype")
    elif any(kw in stripped for kw in ["principle", "how he work", "how does he work", "how do you work",
                                       "approach", "philosophy of work", "don't", "dont", "work style"]):
        queries.append("how Jaya works principles don'ts execution approach")
    elif any(kw in stripped for kw in ["who is", "who are", "background", "about jaya", "tell me about",
                                       "introduce", "overview", "summary", "yourself", "what does he do",
                                       "what is he", "what kind"]):
        queries.append("who is Jaya Sabarish Reddy Remala background profile achievements summary")
    elif (any(kw in stripped for kw in ["experience", "work", "job", "role", "company"]) or _mentions(stripped, topic_kw["experience"])):
        queries.append(topic_q["experience"])
    elif (any(kw in stripped for kw in ["project", "built", "created", "developed"]) or _mentions(stripped, topic_kw["projects"])):
        queries.append(topic_q["projects"])
    elif any(kw in stripped for kw in ["skill", "tech", "stack", "language", "know"]):
        queries.append("technical skills programming languages frameworks")
    elif (any(kw in stripped for kw in ["educat", "degree", "study", "university", "school", "master"]) or _mentions(stripped, topic_kw["education"])):
        queries.append(topic_q["education"])
    elif any(kw in stripped for kw in ["award", "win", "hackathon", "achiev", "special", "stand out", "impress"]):
        queries.append(topic_q["award"])
    elif any(kw in stripped for kw in ["why", "origin", "start", "story", "motivat", "brick", "father"]):
        queries.append("why Jaya builds origin story first project values still running")
    elif any(kw in stripped for kw in ["page", "where can i", "where do i", "find on", "site", "website", "navigate"]):
        queries.append("site map pages on jayaremala.com where to find")
    elif any(kw in stripped for kw in ["contact", "email", "reach", "hire", "linkedin", "resume", "cv"]):
        queries.append("contact email LinkedIn GitHub resume CV download")
    elif any(kw in stripped for kw in ["quote", "saying", "wisdom", "words", "philosophy", "live by"]):
        queries.append("quotes curated collection favorite Jaya books reading wisdom")
    elif any(kw in stripped for kw in ["gallery", "photo", "milestone", "achievement photo", "event"]):
        queries.append("gallery milestones events achievements photos Jaya")
    elif any(kw in stripped for kw in ["now", "currently", "right now", "these days", "up to", "reading now", "building now"]):
        queries.append("Jaya currently building learning reading now page")

    # Add recent conversation context for follow-up questions (only if slot remains)
    if len(queries) < 4:
        recent = [m.content for m in req.messages[-4:] if m.role == "user"][-1:]
        if recent:
            combined = recent[0] + " " + req.message
            if combined.strip() != req.message.strip():
                queries.append(combined)

    return queries[:4]


_STOP_WORDS = {"what", "tell", "about", "your", "have", "does", "that", "with", "from", "this",
               "jaya", "his", "the", "and", "for", "you", "can", "more", "some", "any"}


def _rerank_chunks(chunks: list[dict], user_message: str) -> list[dict]:
    """Boost chunks that contain keywords from the user message as a tie-breaker."""
    keywords = {w.lower() for w in user_message.split() if len(w) > 3 and w.lower() not in _STOP_WORDS}
    if not keywords:
        return chunks
    for chunk in chunks:
        text_lower = chunk["text"].lower()
        overlap = sum(1 for kw in keywords if kw in text_lower)
        chunk["_rank"] = chunk["score"] + overlap * 0.05
    return sorted(chunks, key=lambda c: c.get("_rank", c["score"]), reverse=True)


# Section label per document type, in the order sections appear in the prompt.
# A type missing here (a new knowledge file) still renders, after these, under
# its own name.
_CONTEXT_SECTIONS = {
    "faq":         "Key Facts",
    "profile":     "Profile",
    "experience":  "Work Experience",
    "project":     "Projects",
    "case_study":  "Case Studies",
    "education":   "Education",
    "skills":      "Skills",
    "testimonial": "Testimonials",
    "app":         "Hosted Apps",
    "blog":        "Blog Posts",
    "lab":         "Lab / System Design",
    "site":        "Site Pages",
    "quote":       "Quotes",
    "gallery":     "Gallery",
}


def _build_context(chunks: list[dict]) -> str:
    """Format retrieved chunks into a clean, structured context block.
    Returns empty string when nothing is retrieved — the system prompt's ABOUT
    section already has core facts so the model can still answer.
    """
    if not chunks or all(c.get("rrf_score", c.get("score", 0)) < 0.005 for c in chunks):
        return ""

    # Group by type for cleaner context
    by_type: dict[str, list[str]] = {}
    for c in chunks:
        by_type.setdefault(c["type"], []).append(c["text"])

    known = [t for t in _CONTEXT_SECTIONS if t in by_type]
    unknown = [t for t in by_type if t not in _CONTEXT_SECTIONS]
    sections = []
    for t in known + unknown:
        label = _CONTEXT_SECTIONS.get(t) or t.replace("_", " ").title()
        content = "\n".join(f"• {text}" for text in by_type[t])
        sections.append(f"[{label}]\n{content}")

    return "\n\n".join(sections)


_CALENDAR_KEYWORDS = frozenset({
    "book", "schedule", "call", "meeting", "available", "availability",
    "slot", "free", "interview", "chat", "connect", "this week", "next week",
    "30 min", "30-min", "30 minute", "hop on", "catch up",
})


def _keyword_re(keywords) -> re.Pattern:
    """Whole words only (plus plural / verb endings). Plain substring matching
    read "technically" as a "call" and "chatbot" as a "chat"."""
    forms = []
    for k in sorted(keywords, key=len, reverse=True):
        forms.append(re.escape(k) + "(?:s|es|d|ed|ing)?")
        if k.endswith("e"):  # schedule → scheduling
            forms.append(re.escape(k[:-1]) + "ing")
    return re.compile(rf"\b(?:{'|'.join(forms)})\b")


_CALENDAR_RE = _keyword_re(_CALENDAR_KEYWORDS)


def _is_calendar_query(text: str) -> bool:
    return bool(_CALENDAR_RE.search(text.lower()))


_RESUME_KEYWORDS = {"resume", "cv", "curriculum", "download resume", "latest resume"}
_RESUME_RE = _keyword_re(_RESUME_KEYWORDS)


def _is_resume_query(text: str) -> bool:
    return bool(_RESUME_RE.search(text.lower()))


def _build_chat_prompt(req: ChatRequest, context: str, extra_blocks: dict[str, str] | None = None) -> str:
    history_text = ""
    for m in req.messages[-4:]:
        prefix = "User" if m.role == "user" else "Avocado"
        history_text += f"{prefix}: {m.content}\n"

    context_block = (
        f"--- RETRIEVED CONTEXT ---\n{context}\n--- END CONTEXT ---\n\n"
        if context else ""
    )

    persona_block = ""
    if req.persona and req.persona in _PERSONA_GUIDANCE:
        guidance = _PERSONA_GUIDANCE[req.persona].replace("{standouts}", "; ".join(persona.highlights()))
        persona_block = f"AUDIENCE TAILORING: {guidance}\n\n"

    extra_text = ""
    if extra_blocks:
        for label, content in extra_blocks.items():
            if content:
                extra_text += f"[{label}]\n{content}\n\n"

    return (
        f"{persona.system_prompt()}\n\n"
        f"{persona_block}"
        f"{context_block}"
        f"{extra_text}"
        f"Conversation history:\n{history_text}"
        f"User: {req.message}\nAvocado:"
    )


def _is_capacity_error(exc: Exception) -> bool:
    # OpenAI-compatible providers (Groq / OpenRouter) raise typed rate/5xx errors.
    try:
        import openai
        if isinstance(exc, openai.RateLimitError):
            return True
        if isinstance(exc, openai.APIStatusError) and getattr(exc, "status_code", None) in (429, 500, 502, 503):
            return True
    except Exception:
        pass
    msg = str(exc)
    return (
        "503" in msg or "429" in msg
        or "UNAVAILABLE" in msg or "RESOURCE_EXHAUSTED" in msg
        or "exhausted" in msg.lower()
        # 404 means this model name is deprecated/removed — skip to next, not a code bug
        or ("404" in msg and "NOT_FOUND" in msg)
    )


def _is_transient_error(exc: Exception) -> bool:
    """Whether the chain should try the next model: capacity errors, plus
    provider-side failures (5xx, timeouts, dropped connections) the next
    provider is unlikely to share. A request error (4xx other than 429) stays
    fatal, since every model would reject the same prompt. Kept apart from
    _is_capacity_error, which also decides whether the visitor is told the
    daily quota ran out."""
    import httpx
    import openai
    from google.genai import errors as genai_errors

    return (
        _is_capacity_error(exc)
        or isinstance(exc, (genai_errors.ServerError, httpx.TransportError, openai.APIConnectionError))
        or (isinstance(exc, openai.APIStatusError) and exc.status_code >= 500)
    )


def _generate(system: str, prompt: str, used: list[str] | None = None) -> str:
    """One-shot generation down the model chain. When `used` is given, the
    serving `provider:model` entry is appended to it."""
    chain = settings.model_chain
    last_exc: Exception | None = None
    for entry in chain:
        provider, model = _split(entry)
        try:
            if provider == "gemini":
                contents = f"{system}\n\n{prompt}" if system else prompt
                response = _get_client().models.generate_content(model=model, contents=contents)
                text = response.text or ""
            else:
                messages = ([{"role": "system", "content": system}] if system else [])
                messages.append({"role": "user", "content": prompt})
                resp = _openai_client(provider).chat.completions.create(model=model, messages=messages)
                text = resp.choices[0].message.content or ""
            if entry != chain[0]:
                logger.info("Generated via fallback: %s", entry)
            if used is not None:
                used.append(entry)
            return text
        except Exception as exc:
            if _is_transient_error(exc):
                logger.warning("%s unavailable (%s), trying next...", entry, exc)
                last_exc = exc
            else:
                raise
    raise last_exc or RuntimeError("All models exhausted")


_RESET_SENTINEL = object()  # yielded to signal "discard partial output, retrying next model"


def _stream_tokens(full_prompt: str, used_model: list[str], usage: dict | None = None) -> Iterator:
    """Yields str tokens, or _RESET_SENTINEL when switching models mid-stream.
    Dispatches per chain entry: Gemini via google-genai, Groq/OpenRouter via the
    OpenAI-compatible streaming API. Appends the served `provider:model` to used_model.
    When `usage` is provided, populates it with prompt/completion token counts from the
    serving provider (best-effort — left at 0 when a provider omits usage)."""
    chain = settings.model_chain
    last_exc: Exception | None = None
    for entry in chain:
        provider, model = _split(entry)
        yielded_any = False
        try:
            if provider == "gemini":
                for chunk in _get_client().models.generate_content_stream(model=model, contents=full_prompt):
                    if chunk.text:
                        yield chunk.text
                        yielded_any = True
                    meta = getattr(chunk, "usage_metadata", None)
                    if usage is not None and meta:
                        usage["prompt_tokens"] = getattr(meta, "prompt_token_count", 0) or 0
                        usage["completion_tokens"] = getattr(meta, "candidates_token_count", 0) or 0
            else:
                stream = _openai_client(provider).chat.completions.create(
                    model=model,
                    messages=[{"role": "user", "content": full_prompt}],
                    stream=True,
                    stream_options={"include_usage": True},
                )
                for chunk in stream:
                    delta = chunk.choices[0].delta.content if chunk.choices else None
                    if delta:
                        yield delta
                        yielded_any = True
                    u = getattr(chunk, "usage", None)
                    if usage is not None and u:
                        usage["prompt_tokens"] = getattr(u, "prompt_tokens", 0) or 0
                        usage["completion_tokens"] = getattr(u, "completion_tokens", 0) or 0
            used_model.append(entry)
            if entry != chain[0]:
                logger.info("Streamed via fallback: %s", entry)
            return
        except Exception as exc:
            if _is_transient_error(exc):
                logger.warning("%s unavailable (%s), trying next...", entry, exc)
                if yielded_any:
                    # Partial tokens already sent — tell the frontend to discard them
                    yield _RESET_SENTINEL
                last_exc = exc
            else:
                raise
    raise last_exc or RuntimeError("All models exhausted")


# ── Models ────────────────────────────────────────────────────────────────────
# Input caps for these public routes. The chat UI sends its last 10 turns;
# real questions run ~100 chars and replies ~1.2K, so the caps leave room for a
# pasted job description or an unusually long reply.

_MAX_MESSAGE = 16_000
_MAX_TURN = 32_000
_MAX_HISTORY = 20
_MAX_LABEL = 200


class ChatMessage(BaseModel):
    role: Literal["user", "assistant"]
    content: str = Field(max_length=_MAX_TURN)


class ChatRequest(BaseModel):
    messages: list[ChatMessage] = Field(default=[], max_length=_MAX_HISTORY)
    message: str = Field(max_length=_MAX_MESSAGE)
    persona: str | None = Field(default=None, max_length=32)


_PERSONA_GUIDANCE = {
    "recruiter": (
        "The visitor is a RECRUITER or hiring manager. Lead with impact, outcomes, and fit: "
        "availability, target roles, standout achievements ({standouts}), "
        "and how Jaya works with teams. Keep it crisp and results-focused, "
        "quantify wherever possible, and proactively surface availability and how to reach him."
    ),
    "engineer": (
        "The visitor is a SOFTWARE ENGINEER. Lead with technical depth: architecture, the stack, "
        "design tradeoffs, and how systems were actually built (hybrid RAG retrieval, HyDE, RRF, "
        "Edge AI inference on Snapdragon NPUs, distributed infra). Use precise technical language "
        "and concrete implementation details."
    ),
    "founder": (
        "The visitor is a FOUNDER or startup leader. Lead with ownership, shipping speed, and "
        "end-to-end capability: what Jaya can build solo and how fast, breadth across the stack, "
        "and the business impact of his work. Emphasize turning ambiguity into shipped product."
    ),
}


class ChatResponse(BaseModel):
    reply: str
    sources: list[str]


# ── Answer cache (first-turn questions) ──────────────────────────────────────
# An opening question has no history, so its answer depends only on the
# question, the persona and the knowledge base — db/answer_cache.py keeps it
# until the knowledge version changes. Only starter prompts are stored; any
# first turn may be served one by semantic match. Live-data questions never are.

def _cache_persona(req: ChatRequest) -> str | None:
    return req.persona if req.persona in _PERSONA_GUIDANCE else None


def _cacheable(req: ChatRequest) -> bool:
    """First turn only, and not a calendar or resume question (both answer from
    live data: free slots, the latest Drive resume)."""
    msg = req.message.strip()
    return (
        not req.messages
        and 0 < len(msg) <= 500
        and not _is_calendar_query(msg)
        and not _is_resume_query(msg)
    )


# Bump whenever prompt or retrieval code changes, so answers cached by older code retire.
_ANSWER_CACHE_VERSION = 2


def _kb_version() -> str:
    from app.rag.ingest import knowledge_version
    return f"{knowledge_version()}:p{_ANSWER_CACHE_VERSION}"


def _cache_lookup(req: ChatRequest) -> tuple["answer_cache.Entry | None", list[float] | None]:
    """(hit, question embedding). The embedding is returned so a miss can store
    the live answer without embedding the question twice."""
    try:
        embedding = rag_store.embed_query(req.message.strip())
    except Exception as exc:
        logger.debug("Answer cache embedding failed (exact match only): %s", exc)
        embedding = None
    hit = answer_cache.lookup(req.message, _cache_persona(req), _kb_version(), embedding)
    return hit, embedding


# The persona's "I can't answer that" line (rag/persona.py). A deflection can
# come from a weak retrieval or a small model rather than a truly off-topic
# question, so it is never cached — the next visitor gets a fresh attempt.
_DEFLECTION = "outside what i know"


def _is_starter(req: ChatRequest) -> bool:
    """Only the curated starter prompts are written to the cache. A visitor's own
    question is answered live and never stored, so no one can plant an answer
    that the semantic match would then replay to everyone who asks alike."""
    asked = (_cache_persona(req), answer_cache.normalize(req.message))
    return asked in {(p, answer_cache.normalize(q)) for p, q in _starter_prompts()}


def _cache_store(req: ChatRequest, embedding, reply: str, sources: list[str], model: str) -> None:
    if _DEFLECTION in reply.lower() or not _is_starter(req):
        return
    try:
        if embedding is None:
            embedding = rag_store.embed_query(req.message.strip())
        answer_cache.store(
            req.message, _cache_persona(req), _kb_version(), embedding, reply, sources, model,
        )
    except Exception as exc:
        logger.warning("Answer cache store failed (non-fatal): %s", exc)


def _simple_rag(req: ChatRequest) -> tuple[str, list[str]]:
    """Synchronous retrieval + prompt build (no HyDE, no live blocks) — the
    /ai/chat path, also used to pre-warm the starter answers. → (prompt, sources)"""
    queries = _build_rag_queries(req)
    dense = rag_store.query_batch(queries, n_per_query=6)
    bm25 = rag_store.bm25_query(req.message, n_results=15)
    merged = rag_store.rrf_merge(dense, bm25, k=60, top_n=20)
    top_chunks = rag_store.rerank_cross_encoder(req.message, merged, top_n=4)
    graph_extras = rag_graph.expand_context(
        retrieved_ids=[c["id"] for c in top_chunks],
        rrf_pool=merged,
        max_expansion=1,
    )
    if graph_extras:
        top_chunks = top_chunks + graph_extras
    context = _build_context(top_chunks)
    sources = [f"{c['type']}:{c['id']}" for c in top_chunks]
    return _build_chat_prompt(req, context), sources


# ── Starter-prompt pre-warm ──────────────────────────────────────────────────

_PREWARM_DELAY_S = 3.0  # spacing between generations, to stay under per-minute limits
_prewarm_lock = threading.Lock()


def _starter_prompts() -> list[tuple[str | None, str]]:
    """(persona, question) for every card on the /chat landing. The list lives in
    backend/data/chat/starter_prompts.json; the frontend gets a synced copy."""
    from app.rag.ingest import DATA_DIR
    path = DATA_DIR.parent / "chat" / "starter_prompts.json"
    try:
        data = json.loads(path.read_text())
    except (FileNotFoundError, json.JSONDecodeError) as exc:
        logger.warning("Starter prompts unavailable (%s) — skipping pre-warm", exc)
        return []
    out: list[tuple[str | None, str]] = []
    for group, prompts in data.items():
        persona_id = group if group in _PERSONA_GUIDANCE else None
        out += [(persona_id, p["full"]) for p in prompts if p.get("full")]
    return out


def prewarm_starter_answers() -> dict:
    """Generate and cache the answer to every starter prompt that has none for
    the current knowledge version. Idempotent — a restart or the second
    blue-green container finds them cached and spends nothing. Stops at the
    first quota error; the rest then fill as visitors ask them."""
    if not _prewarm_lock.acquire(blocking=False):
        return {"skipped": "already running"}
    generated = cached = 0
    try:
        version = _kb_version()
        for persona_id, question in _starter_prompts():
            req = ChatRequest(message=question, persona=persona_id)
            if not _cacheable(req) or answer_cache.has(question, persona_id, version):
                cached += 1
                continue
            if generated:
                time.sleep(_PREWARM_DELAY_S)
            try:
                prompt, sources = _simple_rag(req)
                used: list[str] = []
                reply = _generate("", prompt, used).strip()
            except Exception as exc:
                if _is_capacity_error(exc):
                    logger.warning("Pre-warm stopped at quota after %d answers: %s", generated, exc)
                    break
                logger.warning("Pre-warm failed for %r: %s", question[:60], exc)
                continue
            _cache_store(req, None, reply, sources, used[0] if used else "")
            generated += 1
    finally:
        _prewarm_lock.release()
    logger.info("Starter answers pre-warmed: %d generated, %d already cached", generated, cached)
    return {"generated": generated, "cached": cached}


# ── /ai/chat (non-streaming fallback) ────────────────────────────────────────

@router.post("/chat", response_model=ChatResponse)
@limiter.limit("10/minute")
def ai_chat(req: ChatRequest, request: Request) -> ChatResponse:
    cacheable = _cacheable(req)
    embedding = None
    if cacheable:
        hit, embedding = _cache_lookup(req)
        if hit:
            return ChatResponse(reply=hit.reply, sources=hit.sources)
    prompt, sources = _simple_rag(req)
    used: list[str] = []
    reply = _generate("", prompt, used).strip()
    if cacheable:
        _cache_store(req, embedding, reply, sources, used[0] if used else "")
    return ChatResponse(reply=reply, sources=sources)


# ── /ai/chat/stream (SSE streaming) ──────────────────────────────────────────

_REPLAY_WORDS = 3         # words per replayed token event
_REPLAY_DELAY_S = 0.012   # pacing between events, so a cached answer still types out


def _replay_cached(hit: "answer_cache.Entry", trace: Trace, identifier: str, ip: str) -> StreamingResponse:
    """Serve a cached answer over the same SSE protocol as a live one."""
    lookup_ms = trace.total_ms()
    trace.add("cache", lookup_ms)
    words = re.findall(r"\S+\s*", hit.reply)
    chunks = [
        "".join(words[i:i + _REPLAY_WORDS]) for i in range(0, len(words), _REPLAY_WORDS)
    ]
    logger.info("Answer cache %s hit (%.3f)", hit.match, hit.similarity)

    async def replay():
        for chunk in chunks:
            yield f"data: {json.dumps({'token': chunk})}\n\n"
            await asyncio.sleep(_REPLAY_DELAY_S)
        # Latency is the lookup, not the typing pacing above.
        latency_ms = int(lookup_ms)
        stages = trace.as_list()
        row_id = analytics.record(identifier, "cache", latency_ms)
        yield "data: " + json.dumps({
            "done": True, "sources": hit.sources, "model": hit.model or "cache",
            "trace": stages, "latency_ms": latency_ms, "cached": True,
        }) + "\n\n"
        threading.Thread(
            target=analytics.record_stage_timings, args=(row_id, stages), daemon=True,
        ).start()
        if row_id:
            threading.Thread(
                target=analytics.geo_update_sync,
                args=("interactions", row_id, ip),
                daemon=True,
            ).start()

    return StreamingResponse(
        replay(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )


@router.post("/chat/stream")
@limiter.limit("10/minute")
async def ai_chat_stream(req: ChatRequest, request: Request) -> StreamingResponse:
    trace = Trace()  # glass-box: per-stage timing for the "how this answer was built" waterfall
    ip = client_ip(request)
    # Prefer the stable per-device UUID so unique chat users counts devices, not IPs.
    identifier = request.headers.get("x-visitor-id", "").strip() or ip

    # 0. Answer cache — a repeat first-turn question skips retrieval and the LLM.
    cacheable = _cacheable(req)
    cache_embedding = None
    if cacheable:
        loop = asyncio.get_running_loop()
        hit, cache_embedding = await loop.run_in_executor(None, _cache_lookup, req)
        if hit:
            analytics.record_question(req.message)
            return _replay_cached(hit, trace, identifier, ip)

    queries = _build_rag_queries(req)
    try:
        # 1. HyDE generation + original dense retrieval run in parallel.
        #    HyDE generates a hypothetical answer; embedding it yields higher cosine
        #    similarity to real KB chunks than the raw question (Gao et al. 2022).
        with trace.span("retrieve"):
            hyde_task = asyncio.create_task(_hyde_query(req.message))
            dense_task = asyncio.create_task(rag_store.query_batch_async(queries, n_per_query=6))
            # 2. BM25 is sync and fast (~2ms) — run while async tasks are in flight
            bm25 = rag_store.bm25_query(req.message, n_results=15)
            hyde_doc, dense_result = await asyncio.gather(hyde_task, dense_task, return_exceptions=True)
            if isinstance(dense_result, BaseException):
                raise dense_result
            dense: list[dict] = list(dense_result)
            # 3. If HyDE produced a doc, embed it and prepend results so RRF rewards
            #    chunks retrieved by both signals (accumulated score = double rank bonus).
            if isinstance(hyde_doc, str) and hyde_doc:
                try:
                    hyde_chunks = await rag_store.query_batch_async([hyde_doc], n_per_query=8)
                    dense = hyde_chunks + dense
                    logger.debug("HyDE retrieved %d additional chunks", len(hyde_chunks))
                except Exception as exc:
                    logger.debug("HyDE embedding step failed (non-fatal): %s", exc)
        # 4. Hybrid merge via Reciprocal Rank Fusion
        with trace.span("rrf"):
            merged = rag_store.rrf_merge(dense, bm25, k=60, top_n=20)
        # 5. Cross-encoder rerank → top 4 (fewer context tokens = faster first token)
        with trace.span("rerank"):
            top_chunks = await rag_store.rerank_cross_encoder_async(req.message, merged, top_n=4)
        # 6. Graph expansion — pull in 1 related doc from the merged pool
        with trace.span("graph"):
            graph_extras = rag_graph.expand_context(
                retrieved_ids=[c["id"] for c in top_chunks],
                rrf_pool=merged,
                max_expansion=1,
            )
            if graph_extras:
                top_chunks = top_chunks + graph_extras
    except Exception as exc:
        logger.warning("Hybrid RAG pipeline failed, falling back to simple retrieval: %s", exc)
        top_chunks = await rag_store.query_multi_async(queries)
    context = _build_context(top_chunks)
    sources = [f"{c['type']}:{c['id']}" for c in top_chunks]
    # Best retrieval score for this query — drives the /system retrieval-quality metric.
    top_score = max((c.get("rrf_score", c.get("score", 0)) for c in top_chunks), default=0.0)

    # Gather live context blocks in parallel (calendar + inbox signals)
    extra_blocks: dict[str, str] = {}
    booking_card: dict = {}  # structured "book a call" card surfaced to the UI
    live_tasks = []

    if _is_calendar_query(req.message):
        async def _fetch_calendar():
            try:
                from app.integrations.calendar import get_availability_summary
                loop = asyncio.get_running_loop()
                summary = await asyncio.wait_for(
                    loop.run_in_executor(None, get_availability_summary),
                    timeout=2.5,
                )
                if summary:
                    extra_blocks["Availability"] = summary
            except Exception as exc:
                logger.debug("Calendar availability fetch skipped: %s", exc)
        live_tasks.append(_fetch_calendar())

        async def _fetch_booking():
            try:
                from app.integrations.calendar import get_booking_card
                loop = asyncio.get_running_loop()
                card = await asyncio.wait_for(
                    loop.run_in_executor(None, get_booking_card),
                    timeout=3.5,
                )
                if card:
                    booking_card.update(card)
            except Exception as exc:
                logger.debug("Booking card fetch skipped: %s", exc)
        live_tasks.append(_fetch_booking())

    if req.persona == "recruiter":
        async def _fetch_signals():
            try:
                from app.rag.ingest import fresh_inbox_signals
                summary = (fresh_inbox_signals() or {}).get("summary_text", "")
                if summary:
                    extra_blocks["Market Signals"] = summary
            except Exception as exc:
                logger.debug("Inbox signals injection skipped: %s", exc)
        live_tasks.append(_fetch_signals())

    if live_tasks:
        await asyncio.gather(*live_tasks, return_exceptions=True)

    # When a booking card is shown, tell the model not to duplicate it in prose —
    # warmly invite the visitor to pick a time below instead of listing slots/links.
    if booking_card:
        extra_blocks["Booking"] = (
            "The visitor wants to schedule a call. A booking card with Jaya's open times "
            "and a Google booking button is displayed right below your reply. Warmly invite "
            "them to pick a time below — do NOT list the slots or paste a link yourself."
        )

    # Inject Drive resume context for resume-intent queries
    if _is_resume_query(req.message):
        try:
            import json as _json
            from app.rag.ingest import DATA_DIR as _DATA_DIR
            resume_path = _DATA_DIR / "drive_resume.json"
            if resume_path.exists():
                rdata = _json.loads(resume_path.read_text())
                modified = rdata.get("modified_time", "")[:10]
                link = rdata.get("web_view_link", "")
                if link:
                    extra_blocks["Resume"] = f"Jaya's latest resume (updated {modified}): {link}"
        except Exception:
            pass

    full_prompt = _build_chat_prompt(req, context, extra_blocks if extra_blocks else None)

    # Determine if lead-capture prompt should be shown after response
    user_turn_count = sum(1 for m in req.messages if m.role == "user") + 1
    show_lead_capture = user_turn_count >= 3

    analytics.record_question(req.message)

    def event_stream():
        used_model: list[str] = []
        usage: dict = {}
        reply_parts: list[str] = []  # the full answer, for the answer cache
        try:
            llm_start = time.perf_counter()
            first_token_seen = False
            for item in _stream_tokens(full_prompt, used_model, usage):
                if item is _RESET_SENTINEL:
                    reply_parts.clear()
                    yield f"data: {json.dumps({'reset': True})}\n\n"
                else:
                    reply_parts.append(item)
                    if not first_token_seen:
                        # Time-to-first-token: a key latency signal — the moment the
                        # visitor sees the answer start, not when it finishes.
                        trace.add("ttft", (time.perf_counter() - llm_start) * 1000)
                        first_token_seen = True
                    yield f"data: {json.dumps({'token': item})}\n\n"
            trace.add("llm", (time.perf_counter() - llm_start) * 1000)
            model_used = used_model[0] if used_model else settings.gemini_model
            latency_ms = int(trace.total_ms())
            row_id = analytics.record(
                identifier, model_used, latency_ms,
                prompt_tokens=usage.get("prompt_tokens", 0),
                completion_tokens=usage.get("completion_tokens", 0),
                top_score=top_score,
            )
            stages = trace.as_list()
            done_payload: dict = {
                "done": True, "sources": sources, "model": model_used,
                "trace": stages, "latency_ms": latency_ms,
            }
            if show_lead_capture:
                done_payload["lead_capture_prompt"] = True
            if booking_card:
                done_payload["booking_card"] = booking_card
            yield f"data: {json.dumps(done_payload)}\n\n"
            # Persist the stage breakdown + geo off the hot path
            threading.Thread(
                target=analytics.record_stage_timings,
                args=(row_id, stages),
                daemon=True,
            ).start()
            if cacheable and not booking_card:
                threading.Thread(
                    target=_cache_store,
                    args=(req, cache_embedding, "".join(reply_parts), sources, model_used),
                    daemon=True,
                ).start()
            if row_id:
                threading.Thread(
                    target=analytics.geo_update_sync,
                    args=("interactions", row_id, ip),
                    daemon=True,
                ).start()
        except Exception as exc:
            logger.error("Streaming error: %s", exc)
            error_code = "quota_exhausted" if _is_capacity_error(exc) else "stream_error"
            model_attempted = used_model[0] if used_model else settings.gemini_model
            analytics.record_error(identifier, model_attempted, error_code, int(trace.total_ms()))
            yield f"data: {json.dumps({'error': error_code})}\n\n"

    return StreamingResponse(
        event_stream(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )


# ── /ai/chat/agentic (visible tool-calling agent) ────────────────────────────

def _agent_system_prompt() -> str:
    """System prompt for the tool-calling agent. The tool list is generated from
    the registry, so a tool added in agent/tools.py is announced here too."""
    from app.agent.tools import TOOLS
    catalog = "\n".join(f"- `{t.name}`: {t.description}" for t in TOOLS)
    return persona.system_prompt() + (
        "\n\nYOU HAVE TOOLS. You are an agent — decide which tools to call to answer.\n"
        f"{catalog}\n"
        "Prefer `search_knowledge` for open-ended questions and the `get_*` tools for specific "
        "structured facts. For blog/lab: call get_blog/get_lab with no args to list, then pass a "
        "`slug` to read one in full.\n"
        "When the visitor wants to book / schedule / set up a call, meeting, or interview, call "
        "`get_booking_link`. A booking card with open times + a booking button is shown below "
        "your reply automatically — so warmly invite them to pick a time instead of listing "
        "slots or pasting the link yourself.\n"
        "Call tools before answering; ground every claim in their results. Once you have "
        "enough, give a concise final answer. Do not mention the tools by name to the user."
    )

_GEMINI_TYPE = {
    "string": "STRING", "integer": "INTEGER", "number": "NUMBER",
    "boolean": "BOOLEAN", "object": "OBJECT", "array": "ARRAY",
}

_gemini_tools_cache: list | None = None


def _json_schema_to_gemini(js: dict):
    props = {
        k: types.Schema(
            type=getattr(types.Type, _GEMINI_TYPE.get(v.get("type", "string"), "STRING")),
            description=v.get("description"),
        )
        for k, v in (js.get("properties") or {}).items()
    }
    return types.Schema(
        type=types.Type.OBJECT,
        properties=props or None,
        required=(js.get("required") or None),
    )


def _gemini_tools() -> list:
    """Build (once) the Gemini Tool declaration list from the shared registry."""
    global _gemini_tools_cache
    if _gemini_tools_cache is None:
        from app.agent.tools import TOOLS
        decls = [
            types.FunctionDeclaration(
                name=t.name, description=t.description,
                parameters=_json_schema_to_gemini(t.parameters),
            )
            for t in TOOLS
        ]
        _gemini_tools_cache = [types.Tool(function_declarations=decls)]
    return _gemini_tools_cache


_openai_tools_cache: list | None = None


def _openai_tools() -> list:
    """Same registry in OpenAI tool-calling shape (for Groq / OpenRouter agent mode)."""
    global _openai_tools_cache
    if _openai_tools_cache is None:
        from app.agent.tools import TOOLS
        _openai_tools_cache = [
            {"type": "function", "function": {
                "name": t.name, "description": t.description, "parameters": t.parameters,
            }}
            for t in TOOLS
        ]
    return _openai_tools_cache


def _is_thinking_model(model: str) -> bool:
    """Gemini 2.5 / flash-latest / pro are thinking models. Manual (non-automatic)
    function-calling with thinking on requires round-tripping a `thought_signature`
    on every function call; we disable thinking instead (plenty for tool selection)
    so those signatures are never produced or required. 2.0 / lite models are not
    thinking models and must NOT receive a thinking_config."""
    m = model.lower()
    return ("2.5" in m) or ("flash-latest" in m) or ("pro" in m) or ("gemini-3" in m)


def _agent_config(model: str, with_tools: bool):
    kwargs: dict = {"system_instruction": _agent_system_prompt()}
    if with_tools:
        kwargs["tools"] = _gemini_tools()
        kwargs["automatic_function_calling"] = types.AutomaticFunctionCallingConfig(disable=True)
    if _is_thinking_model(model):
        kwargs["thinking_config"] = types.ThinkingConfig(thinking_budget=0)
    return types.GenerateContentConfig(**kwargs)


def _is_deterministic_skip(exc: Exception) -> bool:
    """Errors that will recur identically for this model every round, so the model
    should be blocked for the rest of the request instead of retried each round:
    a missing thought_signature (the model demands signatures we can't supply in a
    manual tool loop) or a non-existent model id (404)."""
    msg = str(exc).lower()
    return (
        "thought_signature" in msg
        or ("404" in msg and "not_found" in msg)
        or "is not found for api version" in msg
    )


_MAX_TOOL_ROUNDS = 4


@router.post("/chat/agentic")
@limiter.limit("8/minute")
async def ai_chat_agentic(req: ChatRequest, request: Request) -> StreamingResponse:
    """Gemini function-calling agent over the shared tool registry. Streams visible
    `step` events as each tool runs, then the final answer tokens, then a `done`
    payload with the per-stage trace. The classic /chat/stream stays the default;
    this is opt-in 'Agent mode'."""
    from app.agent.tools import TOOLS_BY_NAME

    ip = client_ip(request)
    identifier = request.headers.get("x-visitor-id", "").strip() or ip
    analytics.record_question(req.message)

    # Shared per-request state used by both provider agents.
    trace = Trace()
    sources: list[str] = []
    booking_card: dict = {}  # populated when the agent calls get_booking_link

    def _emit_tool(name: str, args: dict):
        """Run one tool, streaming its running/done step events; return the result.
        Shared by the Gemini and OpenAI agents (the visible 'steps' are identical)."""
        yield f"data: {json.dumps({'step': {'tool': name, 'status': 'running'}})}\n\n"
        t0 = time.perf_counter()
        tool = TOOLS_BY_NAME.get(name)
        try:
            result = tool.run(**args) if tool else {"error": f"unknown tool {name}"}
        except Exception as exc:
            result = {"error": str(exc)}
        ms = (time.perf_counter() - t0) * 1000
        trace.add(f"tool:{name}", ms)
        if name == "search_knowledge" and isinstance(result, list):
            sources.extend(f"{c.get('type')}:{c.get('id')}" for c in result if isinstance(c, dict))
        if name == "get_booking_link" and isinstance(result, dict):
            booking_card.clear()
            booking_card.update(result)
            yield f"data: {json.dumps({'booking_card': result})}\n\n"
        yield f"data: {json.dumps({'step': {'tool': name, 'status': 'done', 'ms': round(ms, 1)}})}\n\n"
        return result

    # ── Gemini agent (native function-calling) ──────────────────────────────
    contents: list = []
    for m in req.messages[-8:]:
        role = "user" if m.role == "user" else "model"
        contents.append(types.Content(role=role, parts=[types.Part(text=m.content)]))
    contents.append(types.Content(role="user", parts=[types.Part(text=req.message)]))

    # Pin to the model that served the previous round; block models that fail
    # deterministically (404 / thought_signature) for the rest of the request.
    preferred: list[str | None] = [None]
    blocked: set[str] = set()

    def _ordered_chain() -> list[str]:
        chain = _gemini_models()
        ordered = ([preferred[0]] + [m for m in chain if m != preferred[0]]) if preferred[0] else list(chain)
        return [m for m in ordered if m not in blocked]

    def _should_fall_through(model: str, exc: Exception) -> bool:
        if _is_deterministic_skip(exc):
            logger.warning("Agentic: blocking %s for this request (%s)", model, str(exc)[:120])
            blocked.add(model)
            return True
        if _is_transient_error(exc):
            logger.warning("Agentic: %s unavailable (%s); trying next", model, str(exc)[:80])
            return True
        return False

    def _gemini_generate(used: list[str]):
        last_exc: Exception | None = None
        for model in _ordered_chain():
            try:
                resp = _get_client().models.generate_content(
                    model=model, contents=contents, config=_agent_config(model, with_tools=True)
                )
                used.append(model)
                preferred[0] = model
                return resp
            except Exception as exc:
                last_exc = exc
                if _should_fall_through(model, exc):
                    continue
                raise
        raise last_exc or RuntimeError("All models exhausted")

    def _gemini_agent():
        for _ in range(_MAX_TOOL_ROUNDS):
            used: list[str] = []
            resp = _gemini_generate(used)
            cand = resp.candidates[0] if resp.candidates else None
            parts = cand.content.parts if (cand and cand.content and cand.content.parts) else []
            fcs = [p.function_call for p in parts if getattr(p, "function_call", None)]
            if not fcs:
                break
            contents.append(cand.content)
            tool_parts = []
            for fc in fcs:
                result = yield from _emit_tool(fc.name, dict(fc.args or {}))
                tool_parts.append(types.Part.from_function_response(name=fc.name, response={"result": result}))
            contents.append(types.Content(role="tool", parts=tool_parts))
        # Final answer — tools off forces a text response; stream it.
        llm_start = time.perf_counter()
        streamed = False
        last_exc: Exception | None = None
        final_model = preferred[0] or settings.gemini_model
        for model in _ordered_chain():
            try:
                for chunk in _get_client().models.generate_content_stream(
                    model=model, contents=contents, config=_agent_config(model, with_tools=False)
                ):
                    if chunk.text:
                        streamed = True
                        yield f"data: {json.dumps({'token': chunk.text})}\n\n"
                final_model = model
                preferred[0] = model
                break
            except Exception as exc:
                last_exc = exc
                if _should_fall_through(model, exc):
                    if streamed:
                        yield f"data: {json.dumps({'reset': True})}\n\n"
                        streamed = False
                    continue
                raise
        if not streamed and last_exc:
            raise last_exc
        trace.add("llm", (time.perf_counter() - llm_start) * 1000)
        return f"gemini:{final_model}"

    # ── OpenAI-compatible agent (Groq / OpenRouter) ─────────────────────────
    def _openai_agent(provider: str, model: str):
        oclient = _openai_client(provider)
        messages: list = [{"role": "system", "content": _agent_system_prompt()}]
        for m in req.messages[-8:]:
            messages.append({"role": "user" if m.role == "user" else "assistant", "content": m.content})
        messages.append({"role": "user", "content": req.message})
        for _ in range(_MAX_TOOL_ROUNDS):
            resp = oclient.chat.completions.create(
                model=model, messages=messages, tools=_openai_tools(), tool_choice="auto"
            )
            msg = resp.choices[0].message
            tcs = msg.tool_calls or []
            if not tcs:
                break
            messages.append({
                "role": "assistant",
                "content": msg.content or None,
                "tool_calls": [
                    {"id": tc.id, "type": "function",
                     "function": {"name": tc.function.name, "arguments": tc.function.arguments}}
                    for tc in tcs
                ],
            })
            for tc in tcs:
                try:
                    args = json.loads(tc.function.arguments or "{}")
                except Exception:
                    args = {}
                result = yield from _emit_tool(tc.function.name, args)
                messages.append({
                    "role": "tool", "tool_call_id": tc.id,
                    "content": json.dumps(result, default=str)[:8000],
                })
        # Final answer — stream it.
        llm_start = time.perf_counter()
        stream = oclient.chat.completions.create(model=model, messages=messages, stream=True)
        for chunk in stream:
            delta = chunk.choices[0].delta.content if chunk.choices else None
            if delta:
                yield f"data: {json.dumps({'token': delta})}\n\n"
        trace.add("llm", (time.perf_counter() - llm_start) * 1000)
        return f"{provider}:{model}"

    def event_stream():
        model_used: str | None = None
        gemini_exc: Exception | None = None
        try:
            # 1) Gemini agent first (native function-calling), if configured. ANY
            #    failure — quota, thought_signature, all-models-exhausted — falls over
            #    to the OpenAI providers rather than erroring out. (step_reset clears
            #    any tool chips emitted by a partial attempt before the next one.)
            if settings.google_api_key and _gemini_models():
                yield f"data: {json.dumps({'step_reset': True})}\n\n"
                try:
                    model_used = yield from _gemini_agent()
                except Exception as exc:
                    gemini_exc = exc
                    logger.warning("Gemini agent failed (%s); falling to OpenAI providers", str(exc)[:120])
            # 2) Fall over to Groq / OpenRouter agents (OpenAI tool-calling).
            if model_used is None:
                last_exc: Exception | None = gemini_exc
                for entry in settings.model_chain:
                    provider, model = _split(entry)
                    if provider == "gemini":
                        continue
                    yield f"data: {json.dumps({'step_reset': True})}\n\n"
                    try:
                        model_used = yield from _openai_agent(provider, model)
                        break
                    except Exception as exc:
                        last_exc = exc
                        logger.warning("Agentic: %s:%s failed (%s); trying next", provider, model, str(exc)[:90])
                        continue
                if model_used is None:
                    raise last_exc or RuntimeError("No agent-capable model configured")

            # ── Done + analytics (once, whichever provider answered) ──
            latency_ms = int(trace.total_ms())
            row_id = analytics.record(identifier, model_used, latency_ms)
            stages = trace.as_list()
            done_payload = {
                "done": True, "agent": True,
                "sources": list(dict.fromkeys(sources)),
                "model": model_used, "trace": stages, "latency_ms": latency_ms,
            }
            if booking_card:
                done_payload["booking_card"] = booking_card
            yield f"data: {json.dumps(done_payload)}\n\n"
            threading.Thread(target=analytics.record_stage_timings, args=(row_id, stages), daemon=True).start()
            if row_id:
                threading.Thread(target=analytics.geo_update_sync, args=("interactions", row_id, ip), daemon=True).start()
        except Exception as exc:
            logger.error("Agentic streaming error: %s", exc)
            code = "quota_exhausted" if _is_capacity_error(exc) else "stream_error"
            yield f"data: {json.dumps({'error': code})}\n\n"

    return StreamingResponse(
        event_stream(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )


# ── /ai/warmup ────────────────────────────────────────────────────────────────

@router.get("/warmup")
async def ai_warmup() -> dict:
    """Pre-warm the ONNX embedder + retrieval path so the first real query is hot.
    Called by the chat page on mount to eliminate the cold-start cliff."""
    try:
        await rag_store.query_batch_async(["warmup"], n_per_query=1)
    except Exception as exc:
        logger.debug("warmup skipped: %s", exc)
    return {"status": "warm"}


# ── /ai/booking ───────────────────────────────────────────────────────────────

@router.get("/booking")
@limiter.limit("30/minute")
async def ai_booking(request: Request) -> dict:
    """Open call slots + booking link for the contact surface.

    The same payload the chat's booking card uses, exposed as a plain read so the
    static portfolio can render real times instead of a bare calendar link. Slots
    are already cached ~3 min in the calendar integration; this adds no fetching
    of its own. Read-only and public: it exposes free/busy-derived openings and
    `booking_url`, never event content.

    Always 200s with a usable payload — an unconnected or failing calendar yields
    an empty `slots` list, and the booking link still works.
    """
    payload = {"booking_url": "", "open": True, "slots": []}
    try:
        from app.integrations.calendar import get_booking_card

        loop = asyncio.get_running_loop()
        card = await asyncio.wait_for(
            loop.run_in_executor(None, get_booking_card), timeout=4.0
        )
        if isinstance(card, dict):
            payload.update(card)
    except Exception as exc:  # noqa: BLE001
        logger.debug("booking card unavailable: %s", exc)
    return payload


# ── /ai/feedback ──────────────────────────────────────────────────────────────

class FeedbackRequest(BaseModel):
    message_hash: str = Field(max_length=64)  # the UI sends 16 hex chars
    rating: int  # 1 = thumbs up, -1 = thumbs down


@router.post("/feedback")
@limiter.limit("30/minute")
def ai_feedback(req: FeedbackRequest, request: Request) -> dict:
    if req.rating not in (1, -1):
        raise HTTPException(status_code=422, detail="rating must be 1 or -1")
    analytics.record_feedback(req.message_hash, req.rating)
    return {"ok": True}


# ── /ai/lead-capture ──────────────────────────────────────────────────────────

class LeadCaptureRequest(BaseModel):
    recruiter_name: str = Field(max_length=_MAX_LABEL)
    recruiter_email: str = Field(max_length=320)
    company: str = Field(max_length=_MAX_LABEL)
    note: str = Field(default="", max_length=_MAX_MESSAGE)
    # The card sends the whole conversation, not the last 10 turns.
    messages: list[ChatMessage] = Field(default=[], max_length=500)
    persona: str | None = Field(default=None, max_length=32)


@router.post("/lead-capture")
@limiter.limit("2/hour")
def ai_lead_capture(req: LeadCaptureRequest, request: Request) -> dict:
    """Receive a recruiter intro form, send Jaya an email, record in analytics."""
    from app.db import analytics as _analytics

    # Build a short conversation summary for the email body
    history = "\n".join(
        f"{'Recruiter' if m.role == 'user' else 'Avocado'}: {m.content[:200]}"
        for m in req.messages[-8:]
    ) or "(no conversation history)"

    try:
        summary = _generate(
            "You are a concise assistant. Summarize in 2-3 sentences.",
            f"Summarize this recruiter conversation with Jaya's AI:\n\n{history}",
        ).strip()
    except Exception:
        summary = history[:500]

    try:
        from app.core.settings import settings as _settings
        from app.integrations.gmail import send_visitor_intro
        send_visitor_intro(
            name=req.recruiter_name.strip(),
            visitor_email=req.recruiter_email.strip(),
            company=req.company.strip(),
            note=req.note.strip(),
            summary=summary,
            recipient=_settings.gmail_digest_recipient,
            persona=req.persona,
        )
        email_sent = True
    except Exception as exc:
        logger.warning("Lead capture email failed (non-fatal): %s", exc)
        email_sent = False

    _analytics.record_lead_capture(req.recruiter_email, req.company)
    return {"ok": True, "email_sent": email_sent}


# ── /ai/followups ──────────────────────────────────────────────────────────────

class FollowUpsRequest(BaseModel):
    message: str = Field(max_length=_MAX_MESSAGE)
    response: str = Field(max_length=_MAX_TURN)


class FollowUpsResponse(BaseModel):
    followups: list[str]


@router.post("/followups", response_model=FollowUpsResponse)
@limiter.limit("20/minute")
def ai_followups(req: FollowUpsRequest, request: Request) -> FollowUpsResponse:
    """Generate 2-3 dynamic follow-up questions from the last exchange."""
    prompt = (
        "A recruiter is chatting with an AI assistant about a software engineer named Jaya.\n\n"
        f"Recruiter asked: {req.message}\n\n"
        f"AI answered: {req.response[:700]}\n\n"
        "Generate exactly 2-3 short follow-up questions the recruiter would naturally ask next.\n"
        "Rules:\n"
        "- Reference specific things mentioned in the answer (technologies, companies, projects, metrics)\n"
        "- Each question must be under 12 words\n"
        "- Output only the questions, one per line, no numbering, bullets, or prefixes\n"
        "- Make them feel like natural curiosity, not generic questions"
    )
    try:
        text = _generate("", prompt)
        followups = [
            q.strip().lstrip("•-–—0123456789.) ").strip()
            for q in text.strip().splitlines()
            if q.strip() and len(q.strip()) > 8
        ][:3]
        return FollowUpsResponse(followups=followups)
    except Exception:
        return FollowUpsResponse(followups=[])
