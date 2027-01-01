"""Generation down the model fallback chain (settings.model_chain), one-shot and
streaming, and the error classifiers that decide when to try the next model."""
from __future__ import annotations

import logging
from typing import Iterator

from app.core.settings import settings
from app.llm import clients

logger = logging.getLogger(__name__)


def is_capacity_error(exc: Exception) -> bool:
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


def is_transient_error(exc: Exception) -> bool:
    """Whether the chain should try the next model: capacity errors, plus
    provider-side failures (5xx, timeouts, dropped connections) the next
    provider is unlikely to share. A request error (4xx other than 429) stays
    fatal, since every model would reject the same prompt. Kept apart from
    is_capacity_error, which also decides whether the visitor is told the
    daily quota ran out."""
    import httpx
    import openai
    from google.genai import errors as genai_errors

    return (
        is_capacity_error(exc)
        or isinstance(exc, (genai_errors.ServerError, httpx.TransportError, openai.APIConnectionError))
        or (isinstance(exc, openai.APIStatusError) and exc.status_code >= 500)
    )


def generate(system: str, prompt: str, used: list[str] | None = None) -> str:
    """One-shot generation down the model chain. When `used` is given, the
    serving `provider:model` entry is appended to it."""
    chain = settings.model_chain
    last_exc: Exception | None = None
    for entry in chain:
        provider, model = clients.split_entry(entry)
        try:
            if provider == "gemini":
                contents = f"{system}\n\n{prompt}" if system else prompt
                response = clients.gemini_client().models.generate_content(model=model, contents=contents)
                text = response.text or ""
            else:
                messages = ([{"role": "system", "content": system}] if system else [])
                messages.append({"role": "user", "content": prompt})
                resp = clients.openai_client(provider).chat.completions.create(model=model, messages=messages)
                text = resp.choices[0].message.content or ""
            if entry != chain[0]:
                logger.info("Generated via fallback: %s", entry)
            if used is not None:
                used.append(entry)
            return text
        except Exception as exc:
            if is_transient_error(exc):
                logger.warning("%s unavailable (%s), trying next...", entry, exc)
                last_exc = exc
            else:
                raise
    raise last_exc or RuntimeError("All models exhausted")


RESET = object()  # yielded to signal "discard partial output, retrying next model"


def stream_tokens(full_prompt: str, used_model: list[str], usage: dict | None = None) -> Iterator:
    """Yields str tokens, or RESET when switching models mid-stream.
    Dispatches per chain entry: Gemini via google-genai, Groq/OpenRouter via the
    OpenAI-compatible streaming API. Appends the served `provider:model` to used_model.
    When `usage` is provided, populates it with prompt/completion token counts from the
    serving provider (best-effort — left at 0 when a provider omits usage)."""
    chain = settings.model_chain
    last_exc: Exception | None = None
    for entry in chain:
        provider, model = clients.split_entry(entry)
        yielded_any = False
        try:
            if provider == "gemini":
                for chunk in clients.gemini_client().models.generate_content_stream(model=model, contents=full_prompt):
                    if chunk.text:
                        yield chunk.text
                        yielded_any = True
                    meta = getattr(chunk, "usage_metadata", None)
                    if usage is not None and meta:
                        usage["prompt_tokens"] = getattr(meta, "prompt_token_count", 0) or 0
                        usage["completion_tokens"] = getattr(meta, "candidates_token_count", 0) or 0
            else:
                stream = clients.openai_client(provider).chat.completions.create(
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
            if is_transient_error(exc):
                logger.warning("%s unavailable (%s), trying next...", entry, exc)
                if yielded_any:
                    # Partial tokens already sent — tell the frontend to discard them
                    yield RESET
                last_exc = exc
            else:
                raise
    raise last_exc or RuntimeError("All models exhausted")
