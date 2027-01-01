import { readStored, writeStored } from "@/lib/hooks";

export interface StoredMessage {
  role: "user" | "assistant";
  content: string;
  // navLinks and followUps are preserved via JSON round-trip at runtime
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  navLinks?: any[];
  followUps?: string[];
}

// Messages and model live in sessionStorage (per-tab, clears when the tab closes)
const MESSAGES_KEY = "jsr_chat_messages";
export const MODEL_KEY    = "jsr_chat_model";

function readJson<T>(key: string, which: "local" | "session"): T | null {
  const raw = readStored(key, which);
  try {
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

export function saveMessages(messages: StoredMessage[]): void {
  writeStored(MESSAGES_KEY, JSON.stringify(messages), "session");
}

export function loadMessages(): StoredMessage[] | null {
  return readJson<StoredMessage[]>(MESSAGES_KEY, "session");
}

export function clearSession(): void {
  writeStored(MESSAGES_KEY, null, "session");
  writeStored(MODEL_KEY, null, "session");
}

// Last user questions — localStorage so they survive across sessions
const LAST_QUESTIONS_KEY = "jsr_last_questions";

export function saveLastQuestions(questions: string[]): void {
  writeStored(LAST_QUESTIONS_KEY, JSON.stringify(questions.slice(0, 3)));
}

export function loadLastQuestions(): string[] | null {
  return readJson<string[]>(LAST_QUESTIONS_KEY, "local");
}
