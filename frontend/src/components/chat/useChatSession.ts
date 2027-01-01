"use client";

import { startTransition, useEffect, useRef, useState } from "react";
import { loadLastQuestions, loadMessages, saveLastQuestions, saveMessages } from "@/lib/session";
import { lastQuestions, WELCOME, type Message } from "./conversation";

/** Keep this tab's turns (sessionStorage) and the visitor's last questions
 *  (localStorage), after each completed answer. */
export function saveConversation(messages: Message[]): void {
  saveMessages(messages.filter((m) => m !== WELCOME));
  saveLastQuestions(lastQuestions(messages));
}

/**
 * What /chat opens with. After hydration it restores this tab's conversation,
 * then sends `?q=` once, on top of the restored turns.
 */
export function useChatSession(
  { restore, send }: { restore: (messages: Message[]) => void; send: (text: string) => void },
  question: string | null,
) {
  const [sessionRestored, setSessionRestored] = useState(false);
  const [welcomeBack, setWelcomeBack] = useState<string | null>(null);
  const autoSentRef = useRef(false);

  useEffect(() => {
    const saved = loadMessages();
    const hasHistory = saved && saved.length > 0;
    const restored: Message[] = hasHistory ? [WELCOME, ...saved] : [WELCOME];
    // Welcome back: last question from a previous session (localStorage, not sessionStorage)
    const prev = hasHistory ? null : loadLastQuestions();
    const welcome = prev && prev.length > 0 ? prev[0] : null;

    // One non-urgent update after hydration: the restored conversation plus,
    // for 3s, either the "restored" pill or the welcome-back line.
    startTransition(() => {
      restore(restored);
      if (hasHistory) setSessionRestored(true);
      else if (welcome) setWelcomeBack(welcome);
    });
    let dismissTimer: ReturnType<typeof setTimeout> | undefined;
    if (hasHistory) dismissTimer = setTimeout(() => setSessionRestored(false), 3000);
    let welcomeTimer: ReturnType<typeof setTimeout> | undefined;
    if (welcome) welcomeTimer = setTimeout(() => setWelcomeBack(null), 3000);

    if (question && !autoSentRef.current) {
      autoSentRef.current = true;
      send(question);
    }

    return () => {
      if (dismissTimer) clearTimeout(dismissTimer);
      if (welcomeTimer) clearTimeout(welcomeTimer);
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return { sessionRestored, welcomeBack, dismissWelcomeBack: () => setWelcomeBack(null) };
}
