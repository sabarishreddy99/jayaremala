"use client";

/**
 * Mode toggle — persistent at the top: Normal ⟷ Agent. Agent mode lets
 * Avocado pick tools per question and shows its steps live; Normal is the
 * fast RAG answer. Switching applies to the next message.
 */
export default function ChatModeToggle({ agentMode, onChange }: { agentMode: boolean; onChange: (agent: boolean) => void }) {
  return (
    <div className="shrink-0 px-3 sm:px-6 lg:px-10 pt-1.5 pb-0.5">
      <div className="mx-auto flex max-w-2xl lg:max-w-3xl justify-center">
        <div
          role="group"
          aria-label="Response mode"
          className="inline-flex items-center rounded-full border border-border bg-surface/80 backdrop-blur-sm p-0.5 text-micro font-medium shadow-sm"
        >
          <button
            onClick={() => onChange(false)}
            aria-pressed={!agentMode}
            title="Normal, fast, grounded RAG answer"
            className={`rounded-full px-3 py-1 transition-colors ${
              !agentMode ? "bg-accent text-accent-fg" : "text-fg-faint hover:text-fg-muted"
            }`}
          >
            Normal
          </button>
          <button
            onClick={() => onChange(true)}
            aria-pressed={agentMode}
            title="Agent, Avocado picks tools per question and shows its steps live"
            className={`inline-flex items-center gap-1 rounded-full px-3 py-1 transition-colors ${
              agentMode ? "bg-accent text-accent-fg" : "text-fg-faint hover:text-fg-muted"
            }`}
          >
            <svg aria-hidden width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" className="inline-block align-[-1px] mr-1"><path d="M13 2 4 14h6l-1 8 9-12h-6z" /></svg>Agent
          </button>
        </div>
      </div>
    </div>
  );
}
