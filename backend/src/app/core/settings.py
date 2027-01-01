from pydantic import AliasChoices, Field
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    app_env: str = "dev"
    frontend_origin: str = "http://localhost:3000,http://127.0.0.1:3000,https://jayaremala.com,https://www.jayaremala.com,https://gradevitian.jayaremala.com"
    google_api_key: str = ""
    # 2.0-flash is faster to first token than 2.5-flash; since answers are grounded
    # in retrieved context the quality gap is minimal. 2.5-flash stays as a fallback.
    gemini_model: str = "gemini-2.0-flash"
    # Comma-separated fallback chain tried in order when primary hits 503/429
    gemini_fallback_models: str = "gemini-2.5-flash,gemini-2.0-flash-lite,gemini-flash-latest"

    # Extra free providers appended to the fallback chain (OpenAI-compatible APIs).
    # Each is included only when its API key is set, so behaviour is unchanged otherwise.
    # Stacking these free tiers behind Gemini keeps the chatbot answering after
    # Gemini's daily quota is exhausted.
    groq_api_key: str = ""
    groq_models: str = "llama-3.3-70b-versatile,llama-3.1-8b-instant"
    openrouter_api_key: str = ""
    openrouter_models: str = "deepseek/deepseek-chat-v3-0324:free,meta-llama/llama-3.3-70b-instruct:free"
    # Persistent DB paths — set to absolute paths on the Lightsail volume (/data/)
    analytics_db_path: str = "./chroma_db/analytics.db"
    content_db_path: str = "./chroma_db/content.db"
    chroma_db_path: str = "./chroma_db"
    # Files the backend writes at runtime (knowledge JSON regenerated from
    # content.db, the Drive resume, the inbox digest). Kept out of the committed
    # data/knowledge/, which stays read-only. Set to /data/runtime in prod.
    runtime_data_dir: str = "./runtime"
    # Avocado answer cache — first-turn answers reused until the knowledge base
    # changes, so repeat questions (and the starter prompts) cost no LLM call.
    # Empty = beside the vector store (CHROMA_DB_PATH/answer_cache.db), so prod
    # lands on the /data volume without a new env var and survives deploys.
    answer_cache_db_path: str = ""
    # Cosine floor for reusing an answer to a *differently worded* question.
    # bge-base scores unrelated questions ~0.6–0.8, so 0.95 means "same question".
    answer_cache_threshold: float = 0.95
    # Upper bound on an answer's age; covers the weekly recruiter market signals.
    answer_cache_ttl_days: int = 7
    answer_cache_max_entries: int = 500
    # Generate the starter-prompt answers after each ingest that changes content.
    answer_cache_prewarm: bool = True
    # gradeVITian student-tools app (gradevitian.jayaremala.com)
    gv_db_path: str = "./chroma_db/gradevitian.db"
    # Secret for signing gradeVITian auth tokens. Set GV_JWT_SECRET in prod;
    # empty falls back to an ephemeral per-process dev secret.
    gv_jwt_secret: str = ""
    # Public base URL of the gradeVITian site — used to build password-reset links so
    # they point at the SAME environment that created the token. Override locally
    # (e.g. http://localhost:3000/gradevitian) when testing the reset flow.
    gv_base_url: str = "https://gradevitian.jayaremala.com"
    # Google Sign-In for gradeVITian (Google Identity Services ID-token flow).
    # The *Web application* OAuth client ID whose Authorized JavaScript origins
    # include the gradeVITian site. The same value is baked into the frontend as
    # NEXT_PUBLIC_GOOGLE_CLIENT_ID — the backend verifies that incoming ID tokens
    # carry it as their audience. Empty falls back to GOOGLE_OAUTH_CLIENT_ID, and
    # if that is empty too, POST /gv/auth/google returns 503.
    gv_google_client_id: str = ""
    # Second-pass LLM moderation for feedback comments (catches nuanced abuse the
    # keyword filter misses). Set false to rely on keywords only.
    gv_llm_moderation: bool = True
    # Static admin credential — a machine/break-glass token for curl and scripts.
    # Humans sign in to /admin with Google instead (see admin_emails below).
    # Empty string closes this path; if Google sign-in is also unconfigured the
    # admin endpoints report themselves disabled.
    admin_token: str = ""
    # Comma-separated allow-list of Google accounts that may sign in to /admin.
    # A Google ID token only opens the desk if its verified email is listed here.
    # No default on purpose: an environment that forgets to set it admits nobody
    # rather than quietly admitting whoever the default named.
    admin_emails: str = ""
    # Signs admin session tokens. Falls back to GV_JWT_SECRET, then to an ephemeral
    # per-process secret (dev only — sessions reset on restart).
    admin_jwt_secret: str = ""

    # Google OAuth2 — obtained from Google Cloud Console
    google_oauth_token_path: str = "/data/google_oauth_token.json"
    google_oauth_client_id: str = ""
    google_oauth_client_secret: str = ""

    # Gmail digest recipient (Jaya's email for weekly digest + lead-capture intros)
    gmail_digest_recipient: str = "venkatphanindra5@gmail.com"

    # Google Calendar settings
    calendar_id: str = "primary"
    calendar_tz: str = "America/Chicago"

    # Deploy identity for the /system dashboard. Railway injects RAILWAY_GIT_COMMIT_SHA;
    # alias lets either DEPLOY_SHA or that var populate it.
    deploy_sha: str = Field(default="", validation_alias=AliasChoices("DEPLOY_SHA", "RAILWAY_GIT_COMMIT_SHA"))

    @property
    def model_chain(self) -> list[str]:
        """Cross-provider fallback chain as `provider:model` entries, in priority
        order: Gemini first, then Groq, then OpenRouter (each included only when its
        key is set). Bare Gemini model names are auto-prefixed `gemini:`. Deduped,
        order preserved."""
        entries: list[str] = []
        # Gemini (always — keyed by google_api_key elsewhere)
        for m in [self.gemini_model, *self.gemini_fallback_models.split(",")]:
            m = m.strip()
            if m:
                entries.append(m if ":" in m else f"gemini:{m}")
        # Groq + OpenRouter free tiers — only if configured
        if self.groq_api_key:
            entries += [f"groq:{m.strip()}" for m in self.groq_models.split(",") if m.strip()]
        if self.openrouter_api_key:
            entries += [f"openrouter:{m.strip()}" for m in self.openrouter_models.split(",") if m.strip()]

        seen: set[str] = set()
        chain: list[str] = []
        for e in entries:
            if e not in seen:
                seen.add(e)
                chain.append(e)
        return chain


settings = Settings()


# Per-model token prices in USD per 1K tokens, for the /system cost estimate.
# Keyed by both `provider:model` and the bare model name (get_token_cost_summary
# tries both). Free tiers (Groq / OpenRouter ":free") and unknown models cost 0.
# Update these as provider pricing changes — public Gemini Flash list prices shown.
MODEL_PRICES: dict[str, dict[str, float]] = {
    "gemini-2.0-flash":      {"in": 0.0001,  "out": 0.0004},
    "gemini-2.0-flash-lite": {"in": 0.000075, "out": 0.0003},
    "gemini-2.5-flash":      {"in": 0.0003,  "out": 0.0025},
    "gemini-flash-latest":   {"in": 0.0003,  "out": 0.0025},
}

