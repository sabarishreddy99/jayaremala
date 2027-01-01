"use client";

import type { RefObject } from "react";
import ChatMessage from "./ChatMessage";
import LoadingGame from "./LoadingGame";
import NavSuggestions from "./NavSuggestions";
import RichCards from "./RichCards";
import LeadCaptureCard from "./LeadCaptureCard";
import AnswerTrace from "./AnswerTrace";
import AgentSteps, { type StepEvent } from "./AgentSteps";
import BookingCard from "./BookingCard";
import { WELCOME, type Message, type PersonaId } from "./conversation";

type ChatTranscriptProps = {
  messages: Message[];
  streaming: boolean;
  streamingContent: string;
  liveSteps: StepEvent[];
  followUps: string[];
  followUpsLoading: boolean;
  pendingRetry: string | null;
  persona: PersonaId | null;
  onRetry: (text: string) => void;
  onAsk: (question: string) => void;
  bottomRef: RefObject<HTMLDivElement | null>;
};

/** The conversation once it has started: each turn with what the answer
 *  carried, then the in-flight answer. */
export default function ChatTranscript({
  messages,
  streaming,
  streamingContent,
  liveSteps,
  followUps,
  followUpsLoading,
  pendingRetry,
  persona,
  onRetry,
  onAsk,
  bottomRef,
}: ChatTranscriptProps) {
  return (
    <div className="mx-auto max-w-2xl lg:max-w-3xl space-y-4 sm:space-y-5">
      {messages.map((m, i) => (
        <div key={i}>
          <ChatMessage message={m} />
          {/* Inline rich cards — projects mentioned in the reply */}
          {m.role === "assistant" && m.steps && m.steps.length > 0 && m !== WELCOME && (
            <div className="ml-10">
              <AgentSteps steps={m.steps} />
            </div>
          )}
          {m.role === "assistant" && m !== WELCOME && (
            <div className="ml-10">
              <RichCards content={m.content} />
            </div>
          )}
          {m.role === "assistant" && m.bookingCard && m !== WELCOME && (
            <div className="ml-10">
              <BookingCard data={m.bookingCard} />
            </div>
          )}
          {m.role === "assistant" && m.navLinks && m.navLinks.length > 0 && m !== WELCOME && (
            <div className="ml-10">
              <NavSuggestions links={m.navLinks} />
            </div>
          )}
          {/* Glass-box: how this answer was built (per-stage RAG waterfall) */}
          {m.role === "assistant" && m.trace && m.trace.length > 0 && m !== WELCOME && (
            <div className="ml-10">
              <AnswerTrace trace={m.trace} model={m.traceModel} latencyMs={m.latencyMs} />
            </div>
          )}
          {m.role === "assistant" && m.showLeadCapture && !streaming && (
            <div className="ml-10">
              <LeadCaptureCard
                messages={messages
                  .filter((msg) => msg !== WELCOME)
                  .map((msg) => ({ role: msg.role, content: msg.content }))}
                persona={persona}
              />
            </div>
          )}
          {m.role === "assistant" && i === messages.length - 1 && !streaming &&
           (followUpsLoading || followUps.length > 0) && (
            <div className="ml-10 mt-3">
              <p className="text-pico font-semibold uppercase tracking-[0.16em] text-fg-faint mb-2">
                Ask next
              </p>
              <div className="flex flex-col items-start gap-1.5">
                {followUpsLoading && followUps.length === 0 ? (
                  <p className="text-micro text-fg-subtle" aria-live="polite">
                    Thinking of what to ask next…
                  </p>
                ) : (
                  followUps.map((q, idx) => (
                    <button
                      key={q}
                      onClick={() => onAsk(q)}
                      style={{ animationDelay: `${idx * 60}ms` }}
                      className="max-w-full self-start truncate rounded-chip border border-border
                                 bg-surface/70 px-3 py-2 text-left text-mini text-fg-muted
                                 transition-colors duration-150 hover:border-accent/50
                                 hover:bg-surface hover:text-accent
                                 opacity-0 animate-[fadeUp_0.4s_cubic-bezier(0.22,1,0.36,1)_forwards]"
                    >
                      {q}
                    </button>
                  ))
                )}
              </div>
            </div>
          )}
        </div>
      ))}

      {/* Retry button */}
      {pendingRetry && !streaming && (
        <div className="flex justify-center">
          <button
            onClick={() => onRetry(pendingRetry)}
            className="flex items-center gap-1.5 rounded-full border border-border bg-surface px-4 py-1.5 text-xs text-fg-muted hover:text-fg hover:border-fg-muted transition-colors"
          >
            <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
              <path d="M1 4v6h6M23 20v-6h-6"/>
              <path d="M20.49 9A9 9 0 0 0 5.64 5.64L1 10m22 4l-4.64 4.36A9 9 0 0 1 3.51 15"/>
            </svg>
            Retry
          </button>
        </div>
      )}

      {/* Live agent tool-call steps while the agent works */}
      {streaming && liveSteps.length > 0 && (
        <div className="ml-10">
          <AgentSteps steps={liveSteps} />
        </div>
      )}

      {streaming && !streamingContent && liveSteps.length === 0 && <LoadingGame />}

      {streaming && streamingContent && (
        <ChatMessage
          message={{ role: "assistant", content: streamingContent }}
          streaming
        />
      )}
      <div ref={bottomRef} />
    </div>
  );
}
