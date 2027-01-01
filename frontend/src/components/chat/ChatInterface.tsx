"use client";

import { useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useStoredState } from "@/lib/hooks";
import { timeGreeting } from "@/lib/greeting";
import ChatInput from "./ChatInput";
import ChatLanding from "./ChatLanding";
import ChatToolbar from "./ChatToolbar";
import ChatModeToggle from "./ChatModeToggle";
import ChatBanners from "./ChatBanners";
import ChatTranscript from "./ChatTranscript";
import ExperienceRating from "./ExperienceRating";
import type { PersonaId } from "./conversation";
import { useChatStream } from "./useChatStream";
import { useChatSession } from "./useChatSession";
import starterPrompts from "@/data/chat/starter_prompts.json";

// Starter prompts are shared with the backend, which pre-warms their answers.
// Edit backend/data/chat/starter_prompts.json; this copy is synced.
const PROMPTS = starterPrompts.default;

// ── Audience personas ─────────────────────────────────────────────────────────
const PERSONAS: { id: PersonaId; label: string; hint: string }[] = [
  { id: "recruiter", label: "Recruiter", hint: "Impact & availability" },
  { id: "engineer",  label: "Engineer",  hint: "Architecture & stack" },
  { id: "founder",   label: "Founder",   hint: "Shipping & ownership" },
];

type Prompt = { label: string; full: string };

const PROMPTS_BY_PERSONA: Record<PersonaId, Prompt[]> = {
  recruiter: starterPrompts.recruiter,
  engineer: starterPrompts.engineer,
  founder: starterPrompts.founder,
};

const PERSONA_KEY = "avocado_persona";
const AGENT_MODE_KEY = "avocado_agent_mode";

export default function ChatInterface() {
  const searchParams = useSearchParams();
  // The chosen persona and agent mode are remembered across visits.
  const [personaRaw, setPersonaRaw] = useStoredState(PERSONA_KEY, "");
  const persona = personaRaw && PROMPTS_BY_PERSONA[personaRaw as PersonaId] ? (personaRaw as PersonaId) : null;
  const [agentRaw, setAgentRaw] = useStoredState(AGENT_MODE_KEY, "0");
  const agentMode = agentRaw === "1";

  const chat = useChatStream({ persona, agentMode });
  const { messages, streaming } = chat;
  const session = useChatSession(chat, searchParams.get("q"));

  const [prefill, setPrefill] = useState("");
  const bottomRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const [atBottom, setAtBottom] = useState(true);

  function choosePersona(id: PersonaId) {
    setPersonaRaw(persona === id ? null : id);
  }

  const activePrompts: Prompt[] = persona ? PROMPTS_BY_PERSONA[persona] : PROMPTS;

  /* Track whether the user is near the bottom of the scroll area */
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const onScroll = () => {
      const dist = el.scrollHeight - el.scrollTop - el.clientHeight;
      setAtBottom(dist < 120);
    };
    onScroll();
    el.addEventListener("scroll", onScroll, { passive: true });
    return () => el.removeEventListener("scroll", onScroll);
  }, []);

  /* Auto-scroll only when the user is already at the bottom — never yank
     them away from an earlier message they're reading */
  useEffect(() => {
    if (atBottom) bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, chat.streamingContent, atBottom]);

  function scrollToBottom() {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }

  const isInitial = messages.length === 1 && !streaming;

  return (
    <div className="flex flex-col h-full">

      <ChatModeToggle agentMode={agentMode} onChange={(agent) => setAgentRaw(agent ? "1" : "0")} />

      {/* Intro is now the bento <ChatLanding>, rendered inside the scroll area below. */}

      <ChatBanners
        backendStatus={chat.backendStatus}
        sessionRestored={session.sessionRestored}
        welcomeBack={session.welcomeBack}
        onDismissWelcomeBack={session.dismissWelcomeBack}
        rateLimited={chat.rateLimited}
        rateLimitSecsLeft={chat.rateLimitSecsLeft}
        streaming={streaming}
      />

      {/* Messages */}
      <div className="relative flex-1 min-h-0">
      <div ref={scrollRef} className="h-full overflow-y-auto px-3 sm:px-6 lg:px-10 py-3 sm:py-4">
        {isInitial ? (
          <ChatLanding
            personas={PERSONAS}
            persona={persona}
            onChoosePersona={(id) => choosePersona(id as PersonaId)}
            activePrompts={activePrompts}
            onPrompt={setPrefill}
            backendStatus={chat.backendStatus}
            activeModel={chat.activeModel}
            onBook={chat.book}
            greeting={timeGreeting()}
          />
        ) : (
          <ChatTranscript
            messages={messages}
            streaming={streaming}
            streamingContent={chat.streamingContent}
            liveSteps={chat.liveSteps}
            followUps={chat.followUps}
            followUpsLoading={chat.followUpsLoading}
            pendingRetry={chat.pendingRetry}
            persona={persona}
            onRetry={chat.send}
            onAsk={setPrefill}
            bottomRef={bottomRef}
          />
        )}
      </div>

        {/* Jump-to-latest — appears when scrolled up during/after a conversation */}
        {!atBottom && messages.length > 2 && (
          <button
            onClick={scrollToBottom}
            aria-label="Scroll to latest message"
            className="absolute bottom-3 left-1/2 -translate-x-1/2 z-20
                       inline-flex items-center gap-1.5 rounded-full
                       border border-border bg-surface/95 backdrop-blur-sm
                       px-3 py-1.5 text-micro font-medium text-fg-muted
                       shadow-md hover:text-fg hover:border-fg-muted
                       transition-all duration-200 animate-fade-up"
          >
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
              <path d="M12 5v14M19 12l-7 7-7-7" />
            </svg>
            Latest
          </button>
        )}
      </div>

      {/* Bottom — input + footer */}
      <div className="shrink-0 px-3 sm:px-6 lg:px-10 pt-2 pb-3 sm:pb-5">
        <div className="mx-auto max-w-2xl lg:max-w-3xl space-y-2">

          {/* Compact tray — keeps promoted tiles reachable mid-conversation */}
          {!isInitial && (
            <ChatToolbar
              personas={PERSONAS}
              persona={persona}
              onChoosePersona={(id) => choosePersona(id as PersonaId)}
              onBook={chat.book}
              bookDisabled={chat.sendBlocked}
              activeModel={chat.activeModel}
            />
          )}

          <ChatInput
            onSend={chat.send}
            disabled={chat.sendBlocked}
            prefill={prefill}
            onPrefillConsumed={() => setPrefill("")}
          />

          {/* Minimal meta row — model status · clear */}
          <div className="flex items-center justify-between px-1 min-h-[16px]">
            <span className="inline-flex items-center gap-1 text-nano text-fg-subtle">
              {chat.activeModel ? "" : "Powered by Gemini"}
            </span>
            <div className="flex items-center gap-2.5">
              {messages.length > 1 && (
                <button
                  onClick={chat.clear}
                  className="text-micro text-fg-faint hover:text-fg-muted transition-colors"
                >
                  Clear
                </button>
              )}
            </div>
          </div>

          <ExperienceRating messageCount={messages.length} />

        </div>
      </div>

    </div>
  );
}
