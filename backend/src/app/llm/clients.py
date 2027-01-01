"""SDK clients for the model providers, built once per process.

Chain entries are "provider:model" (bare names default to gemini). Groq and
OpenRouter speak the OpenAI API, so one client type covers both; stacking their
free tiers behind Gemini keeps the chatbot answering after Gemini's daily quota.
"""
from __future__ import annotations

import threading

import google.genai as genai
from fastapi import HTTPException

from app.core.settings import settings

# SDK clients are built lazily under this lock. Both google-genai and openai
# close their HTTP connection when a client object is garbage-collected, so two
# threads racing to build one would leave a loser that closes mid-request
# ("Cannot send a request, as the client has been closed").
_client_lock = threading.Lock()

_genai_client: genai.Client | None = None
_openai_clients: dict[str, object] = {}

_OPENAI_PROVIDERS = {
    "groq":       ("https://api.groq.com/openai/v1", "groq_api_key"),
    "openrouter": ("https://openrouter.ai/api/v1",   "openrouter_api_key"),
}


def split_entry(entry: str) -> tuple[str, str]:
    """'provider:model' → (provider, model); a bare name defaults to gemini."""
    if ":" in entry:
        provider, _, model = entry.partition(":")
        return provider, model
    return "gemini", entry


def gemini_client() -> genai.Client:
    global _genai_client
    if _genai_client is None:
        if not settings.google_api_key:
            raise HTTPException(status_code=503, detail="GOOGLE_API_KEY is not configured")
        with _client_lock:
            if _genai_client is None:
                _genai_client = genai.Client(api_key=settings.google_api_key)
    return _genai_client


def openai_client(provider: str):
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


def gemini_models() -> list[str]:
    """Bare Gemini model names from the chain — for Gemini-only paths (agent mode)."""
    out: list[str] = []
    for entry in settings.model_chain:
        provider, model = split_entry(entry)
        if provider == "gemini":
            out.append(model)
    return out
