"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { API_BASE_URL } from "@/lib/api/client";
import { getOrCreateVisitorId } from "@/lib/visitor";
import { clearSession, MODEL_KEY } from "@/lib/session";
import { useStoredState } from "@/lib/hooks";
import { parseSSE } from "@/lib/sse";
import { detectNavLinks, sourcesToNavLinks, mergeNavLinks } from "./NavSuggestions";
import type { StepEvent } from "./AgentSteps";
import {
  applyStreamEvent,
  buildChatRequest,
  EMPTY_STREAM,
  WELCOME,
  type Message,
  type PersonaId,
  type StreamEvent,
} from "./conversation";
import { saveConversation } from "./useChatSession";

export type BackendStatus = "checking" | "ready" | "warming";

const BOOK_PROMPT = "I'd like to book a 30-minute call with Jaya, what times work?";

function getGeminiResetInfo(): { time: string; countdown: string } {
  // Gemini free-tier daily quota resets at midnight Pacific Time.
  const now = new Date();
  const ptStr = now.toLocaleString("en-US", { timeZone: "America/Los_Angeles" });
  const ptNow = new Date(ptStr);
  const ptMidnight = new Date(ptNow);
  ptMidnight.setDate(ptMidnight.getDate() + 1);
  ptMidnight.setHours(0, 0, 0, 0);
  const resetAt = new Date(now.getTime() + (ptMidnight.getTime() - ptNow.getTime()));

  const time = resetAt.toLocaleTimeString(undefined, {
    hour: "numeric",
    minute: "2-digit",
    timeZoneName: "short",
  });

  const diffMs = resetAt.getTime() - now.getTime();
  const diffMins = Math.ceil(diffMs / 60000);
  const h = Math.floor(diffMins / 60);
  const m = diffMins % 60;
  const countdown = h > 0
    ? `${h}h ${m > 0 ? `${m}m` : ""}`.trim()
    : `${m}m`;

  return { time, countdown };
}

/**
 * The transport for one /chat conversation: sends a turn, reads its SSE stream
 * into the transcript, and owns the guards around it. Every way to send goes
 * through `send`; `sendBlocked` is the one guard the input and both Book
 * buttons obey, and Clear aborts the in-flight stream so it cannot write the
 * cleared chat back.
 */
export function useChatStream({ persona, agentMode }: { persona: PersonaId | null; agentMode: boolean }) {
  const [messages, setMessages] = useState<Message[]>([WELCOME]);
  // Always-current refs so send reads the right values even from stale closures
  // (the mount effect's ?q= send). Synced at commit, before any effect or event.
  const messagesRef = useRef<Message[]>([WELCOME]);
  const personaRef = useRef<PersonaId | null>(null);
  const agentModeRef = useRef(false);
  useLayoutEffect(() => {
    messagesRef.current = messages;
    personaRef.current = persona;
    agentModeRef.current = agentMode;
  });
  // Last model seen this session, so the badge shows straight after navigation.
  const [storedModel, setStoredModel] = useStoredState(MODEL_KEY, "", "session");
  const [backendStatus, setBackendStatus] = useState<BackendStatus>("checking");
  const [streaming, setStreaming] = useState(false);
  const [streamingContent, setStreamingContent] = useState("");
  // Live tool-call steps for the in-flight agent response
  const [liveSteps, setLiveSteps] = useState<StepEvent[]>([]);
  const [pendingRetry, setPendingRetry] = useState<string | null>(null);
  const [followUps, setFollowUps] = useState<string[]>([]);
  const [followUpsLoading, setFollowUpsLoading] = useState(false);
  const [rateLimitUntil, setRateLimitUntil] = useState<number | null>(null);
  const [rateLimitSecsLeft, setRateLimitSecsLeft] = useState(0);
  const abortRef = useRef<AbortController | null>(null);
  // One guard for every way to send: the input and both Book buttons.
  const sendBlocked = streaming || !!rateLimitUntil;

  useEffect(() => {
    const controller = new AbortController();
    fetch(`${API_BASE_URL}/health`, { signal: controller.signal })
      .then((r) => { if (r.ok) setBackendStatus("ready"); else setBackendStatus("warming"); })
      .catch(() => setBackendStatus("warming"));
    // Pre-warm the embedder + retrieval path so the first real question is hot
    fetch(`${API_BASE_URL}/ai/warmup`, { signal: controller.signal }).catch(() => {});
    return () => controller.abort();
  }, []);

  useEffect(() => {
    if (!rateLimitUntil) return;
    const tick = () => {
      const left = Math.ceil((rateLimitUntil - Date.now()) / 1000);
      if (left <= 0) { setRateLimitUntil(null); setRateLimitSecsLeft(0); }
      else setRateLimitSecsLeft(left);
    };
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [rateLimitUntil]);

  /** Show a restored conversation. The ref moves first, so a send in the
   *  same tick builds on the restored turns. */
  function restore(restored: Message[]) {
    messagesRef.current = restored;
    setMessages(restored);
  }

  async function send(text: string) {
    const request = buildChatRequest(messagesRef.current, text, personaRef.current, agentModeRef.current);
    const userMsg: Message = { role: "user", content: text };
    const nextMessages = [...messagesRef.current, userMsg];
    setMessages(nextMessages);
    setStreaming(true);
    setStreamingContent("");
    setLiveSteps([]);
    abortRef.current = new AbortController();

    setPendingRetry(null);
    setFollowUps([]);
    setFollowUpsLoading(false);
    try {
      const vid = getOrCreateVisitorId();
      const res = await fetch(`${API_BASE_URL}${request.path}`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(vid ? { "x-visitor-id": vid } : {}),
        },
        body: JSON.stringify(request.body),
        signal: abortRef.current.signal,
      });

      if (res.status === 429) {
        const retryAfter = parseInt(res.headers.get("Retry-After") ?? "60", 10);
        setRateLimitUntil(Date.now() + retryAfter * 1000);
        setRateLimitSecsLeft(retryAfter);
        setMessages((prev) => [
          ...prev,
          { role: "assistant", content: `You've sent 10 messages this minute, that's the rate limit. The countdown below will show when you can ask again.` },
        ]);
        return;
      }
      if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`);

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      let answer = EMPTY_STREAM;
      while (!answer.ended) {
        const { done, value } = await reader.read();
        buffer += done ? decoder.decode() : decoder.decode(value, { stream: true });
        const { events, rest } = parseSSE(buffer, done);
        buffer = rest;
        for (const payload of events) {
          const next = applyStreamEvent(answer, JSON.parse(payload) as StreamEvent);
          if (next.content !== answer.content) setStreamingContent(next.content);
          if (next.steps !== answer.steps) setLiveSteps(next.steps);
          answer = next;
          if (answer.ended) break;
        }
        if (done) break;
      }

      if (answer.error) {
        const { time, countdown } = getGeminiResetInfo();
        const isQuota = answer.error === "quota_exhausted";
        setMessages((prev) => [
          ...prev,
          {
            role: "assistant",
            content: isQuota
              ? "Avocado has exhausted all available Gemini AI models for today, the daily quota across the entire fallback chain has been reached.\n\n" +
                `**Quota resets at ${time}** (in ~${countdown}). After that, everything will be back to normal automatically.\n\n` +
                "In the meantime, feel free to reach Jaya directly at **sabarishreddyrj@gmail.com**."
              : "Sorry, I ran into an issue generating a response. Please try again or reach Jaya directly at **sabarishreddyrj@gmail.com**.",
          },
        ]);
        return;
      }

      if (answer.model) setStoredModel(answer.model);
      setBackendStatus("ready");
      const navLinks = mergeNavLinks(
        sourcesToNavLinks(answer.sources),
        detectNavLinks(text, answer.content),
      );
      const content = answer.content.trim() || "Sorry, I couldn't generate a response. Please try again or reach Jaya directly at sabarishreddyrj@gmail.com.";
      const assistantMsg: Message = {
        role: "assistant",
        content,
        navLinks,
        followUps: [],
        showLeadCapture: answer.leadCapture,
        trace: answer.trace.length ? answer.trace : undefined,
        traceModel: answer.model,
        latencyMs: answer.latencyMs,
        steps: answer.steps.length ? answer.steps : undefined,
        bookingCard: answer.bookingCard,
      };
      const finalMessages = [...nextMessages, assistantMsg];
      setMessages(finalMessages);
      saveConversation(finalMessages);

      // Async dynamic follow-ups — fire after message is committed
      setFollowUpsLoading(true);
      fetch(`${API_BASE_URL}/ai/followups`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: text, response: content }),
      })
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => { if (d?.followups?.length) setFollowUps(d.followups); })
        .catch(() => {})
        .finally(() => setFollowUpsLoading(false));
    } catch (err: unknown) {
      if (err instanceof Error && err.name === "AbortError") return;
      setPendingRetry(text);
      setMessages((prev) => [
        ...prev,
        {
          role: "assistant",
          content:
            backendStatus === "warming"
              ? "Avocado is still warming up (usually takes ~30 seconds on first visit). Hit **Retry** below or try again in a moment."
              : "Sorry, something went wrong. Hit **Retry** or try again.",
        },
      ]);
    } finally {
      setStreaming(false);
      setStreamingContent("");
    }
  }

  /* Book-a-call: reuse the existing chat path — a booking intent makes the
     backend emit a booking_card, which renders in-stream via <BookingCard>. */
  function book() {
    if (sendBlocked) return;
    send(BOOK_PROMPT);
  }

  function clear() {
    // Abort first: an in-flight stream would otherwise write the old chat back.
    abortRef.current?.abort();
    clearSession();
    setMessages([WELCOME]);
  }

  return {
    messages,
    activeModel: storedModel || null,
    backendStatus,
    streaming,
    streamingContent,
    liveSteps,
    pendingRetry,
    followUps,
    followUpsLoading,
    rateLimitSecsLeft,
    rateLimited: !!rateLimitUntil,
    sendBlocked,
    restore,
    send,
    book,
    clear,
  };
}
