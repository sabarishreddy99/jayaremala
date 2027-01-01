/**
 * The Avocado conversation as data: the message shape, the request for one
 * turn, and how each streamed event grows the answer. Pure, no React and no
 * browser, so it is unit-tested (conversation.test.ts).
 */
import type { NavLink } from "./NavSuggestions";
import type { TraceStage } from "./AnswerTrace";
import type { StepEvent } from "./AgentSteps";
import type { BookingCardData } from "./BookingCard";

export interface Message {
  role: "user" | "assistant";
  content: string;
  navLinks?: NavLink[];
  followUps?: string[];
  showLeadCapture?: boolean;
  trace?: TraceStage[];
  traceModel?: string;
  latencyMs?: number;
  steps?: StepEvent[];
  bookingCard?: BookingCardData;
}

/** The greeting every conversation opens with. It is UI only: matched by
 *  identity, never sent as history and never saved. */
export const WELCOME: Message = {
  role: "assistant",
  content:
    "Hi! I'm Avocado, Jaya's AI assistant. Ask me anything about his background, work experience, projects, or skills.",
};

export type PersonaId = "recruiter" | "engineer" | "founder";

export interface ChatRequest {
  path: "/ai/chat/stream" | "/ai/chat/agentic";
  body: {
    messages: { role: Message["role"]; content: string }[];
    message: string;
    persona?: PersonaId;
  };
}

/** One turn's request. The backend reads `messages` as the prior turns (the
 *  last 10, without the greeting) and `message` as this question. */
export function buildChatRequest(
  prior: Message[],
  text: string,
  persona: PersonaId | null,
  agent: boolean,
): ChatRequest {
  return {
    path: agent ? "/ai/chat/agentic" : "/ai/chat/stream",
    body: {
      messages: prior
        .filter((m) => m !== WELCOME)
        .slice(-10)
        .map((m) => ({ role: m.role, content: m.content })),
      message: text,
      ...(persona ? { persona } : {}),
    },
  };
}

export function toolStepReduce(arr: StepEvent[], step: StepEvent): StepEvent[] {
  // Collapse the running→done pair for a tool into a single chip.
  if (step.status === "running") return [...arr, { tool: step.tool, status: "running" }];
  for (let i = arr.length - 1; i >= 0; i--) {
    if (arr[i].tool === step.tool && arr[i].status === "running") {
      const copy = [...arr];
      copy[i] = { tool: step.tool, status: "done", ms: step.ms };
      return copy;
    }
  }
  return [...arr, { tool: step.tool, status: "done", ms: step.ms }];
}

/** One parsed `data:` payload from /ai/chat/stream or /ai/chat/agentic. */
export interface StreamEvent {
  reset?: boolean;
  step_reset?: boolean;
  step?: StepEvent;
  token?: string;
  booking_card?: BookingCardData;
  error?: string;
  done?: boolean;
  model?: string;
  sources?: string[];
  lead_capture_prompt?: boolean;
  trace?: unknown;
  latency_ms?: unknown;
}

/** Everything one streamed answer has said so far. */
export interface StreamState {
  content: string;
  steps: StepEvent[];
  sources: string[];
  leadCapture: boolean;
  trace: TraceStage[];
  model?: string;
  latencyMs?: number;
  bookingCard?: BookingCardData;
  error: string | null;
  /** A `done` or `error` event arrived: stop reading. */
  ended: boolean;
}

export const EMPTY_STREAM: StreamState = {
  content: "",
  steps: [],
  sources: [],
  leadCapture: false,
  trace: [],
  error: null,
  ended: false,
};

/** Apply one event, in the order the backend relies on: a reset clears the
 *  answer before the same event's token lands, and an error wins over done. */
export function applyStreamEvent(s: StreamState, data: StreamEvent): StreamState {
  const next = { ...s };
  if (data.reset) next.content = "";
  if (data.step_reset) next.steps = [];
  if (data.step) next.steps = toolStepReduce(next.steps, data.step);
  if (data.token) next.content += data.token;
  if (data.booking_card) next.bookingCard = data.booking_card;
  if (data.error) return { ...next, error: data.error, ended: true };
  if (data.done) {
    if (data.model) next.model = data.model;
    if (data.sources) next.sources = data.sources;
    if (data.lead_capture_prompt) next.leadCapture = true;
    if (Array.isArray(data.trace)) next.trace = data.trace as TraceStage[];
    if (typeof data.latency_ms === "number") next.latencyMs = data.latency_ms;
    next.ended = true;
  }
  return next;
}

/** The last three questions the visitor asked, for the welcome-back line. */
export function lastQuestions(messages: Message[]): string[] {
  return messages
    .filter((m) => m.role === "user")
    .map((m) => m.content)
    .slice(-3);
}
