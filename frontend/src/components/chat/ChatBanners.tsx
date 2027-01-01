"use client";

import type { BackendStatus } from "./useChatStream";

type ChatBannersProps = {
  backendStatus: BackendStatus;
  sessionRestored: boolean;
  welcomeBack: string | null;
  onDismissWelcomeBack: () => void;
  rateLimited: boolean;
  rateLimitSecsLeft: number;
  streaming: boolean;
};

/** The status lines between the mode toggle and the transcript. */
export default function ChatBanners({
  backendStatus,
  sessionRestored,
  welcomeBack,
  onDismissWelcomeBack,
  rateLimited,
  rateLimitSecsLeft,
  streaming,
}: ChatBannersProps) {
  return (
    <>
      {/* Warm-up banner */}
      {backendStatus === "warming" && (
        <div className="shrink-0 px-3 sm:px-10 pt-2">
          <div className="mx-auto max-w-2xl lg:max-w-3xl">
            <div className="flex items-center gap-2 rounded-lg border border-border bg-surface-raised px-3 py-2">
              <span className="w-1.5 h-1.5 rounded-full bg-fg-faint animate-pulse shrink-0" />
              <p className="text-micro text-fg-muted">
                Avocado is waking up, first response may take ~30 seconds.
              </p>
            </div>
          </div>
        </div>
      )}

      {/* Session restored indicator */}
      <div
        className={`shrink-0 px-3 sm:px-10 pt-2 transition-all duration-500 ${sessionRestored ? "opacity-100 max-h-12" : "opacity-0 max-h-0 overflow-hidden pointer-events-none"}`}
      >
        <div className="mx-auto max-w-2xl lg:max-w-3xl">
          <div className="flex items-center gap-2 rounded-lg border border-border bg-surface px-3 py-2">
            <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" className="text-accent shrink-0">
              <path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/>
              <path d="M3 3v5h5"/>
            </svg>
            <p className="text-micro text-fg-muted font-medium">
              Conversation restored, pick up where you left off.
            </p>
          </div>
        </div>
      </div>

      {/* Welcome back banner — shown on return visits (new session, but prior questions exist) */}
      {welcomeBack && (
        <div className="shrink-0 px-3 sm:px-10 pt-2">
          <div className="mx-auto max-w-2xl lg:max-w-3xl">
            <div className="flex items-center justify-between gap-2 rounded-lg border border-accent/25 bg-accent-light px-3 py-2">
              <div className="flex items-center gap-2 min-w-0">
                <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" className="text-accent shrink-0">
                  <path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"/>
                </svg>
                <p className="text-micro text-accent font-medium truncate">
                  Welcome back! Last time:{" "}
                  <span className="italic font-normal opacity-80 truncate">&ldquo;{welcomeBack}&rdquo;</span>
                </p>
              </div>
              <button
                onClick={onDismissWelcomeBack}
                aria-label="Dismiss"
                className="text-mini text-accent/70 hover:text-accent transition-colors shrink-0 leading-none"
              >
                ×
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Rate-limit countdown banner */}
      {rateLimited && (
        <div className="shrink-0 px-3 sm:px-10 pt-2">
          <div className="mx-auto max-w-2xl lg:max-w-3xl">
            <div className="flex items-center justify-between gap-2 rounded-lg border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 px-3 py-2">
              <div className="flex items-center gap-2 min-w-0">
                <span className="w-1.5 h-1.5 rounded-full bg-rose-400 shrink-0" />
                <p className="text-micro text-rose-700 dark:text-rose-400 truncate">
                  Rate limit reached · You can ask again in
                </p>
              </div>
              <span className="text-micro font-semibold tabular-nums text-rose-700 dark:text-rose-300 shrink-0">
                {rateLimitSecsLeft}s
              </span>
            </div>
          </div>
        </div>
      )}

      {/* Ambient status strip — live feedback on streaming / warming state */}
      <div
        aria-hidden
        className={`shrink-0 h-0.5 w-full transition-all duration-700 ${
          streaming
            ? "opacity-80 bg-accent"
            : backendStatus === "warming"
            ? "opacity-50 bg-fg-faint"
            : "opacity-0"
        }`}
      />
    </>
  );
}
