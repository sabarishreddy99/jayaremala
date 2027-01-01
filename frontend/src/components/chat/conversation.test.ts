import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseSSE } from "../../lib/sse";
import {
  applyStreamEvent,
  buildChatRequest,
  EMPTY_STREAM,
  lastQuestions,
  WELCOME,
  type Message,
  type StreamEvent,
  type StreamState,
} from "./conversation";

const user = (content: string): Message => ({ role: "user", content });
const bot = (content: string): Message => ({ role: "assistant", content });

describe("buildChatRequest", () => {
  it("sends prior turns as messages and only this question as message", () => {
    const prior = [WELCOME, user("First question"), bot("First answer")];
    expect(buildChatRequest(prior, "Second question", null, false)).toEqual({
      path: "/ai/chat/stream",
      body: {
        messages: [
          { role: "user", content: "First question" },
          { role: "assistant", content: "First answer" },
        ],
        message: "Second question",
      },
    });
  });

  it("opens a conversation with no history, not the greeting", () => {
    expect(buildChatRequest([WELCOME], "Hi", null, false).body.messages).toEqual([]);
  });

  it("keeps the greeting out by identity, not by its text", () => {
    const echoed = bot(WELCOME.content);
    expect(buildChatRequest([WELCOME, echoed], "Hi", null, false).body.messages).toEqual([
      { role: "assistant", content: WELCOME.content },
    ]);
  });

  it("sends at most the last 10 turns, and only role and content", () => {
    const prior = [WELCOME, ...Array.from({ length: 12 }, (_, i) => ({ ...user(`q${i}`), navLinks: [] }))];
    const { messages } = buildChatRequest(prior, "now", null, false).body;
    expect(messages.map((m) => m.content)).toEqual(["q2", "q3", "q4", "q5", "q6", "q7", "q8", "q9", "q10", "q11"]);
    expect(Object.keys(messages[0])).toEqual(["role", "content"]);
  });

  it("adds the persona only when one is chosen, and routes agent mode to its endpoint", () => {
    const req = buildChatRequest([WELCOME], "Hi", "recruiter", true);
    expect(req.path).toBe("/ai/chat/agentic");
    expect(req.body.persona).toBe("recruiter");
    expect("persona" in buildChatRequest([WELCOME], "Hi", null, true).body).toBe(false);
  });
});

const run = (events: StreamEvent[], from: StreamState = EMPTY_STREAM) => events.reduce(applyStreamEvent, from);

describe("applyStreamEvent", () => {
  it("assembles a real captured /ai/chat/stream answer and its done event", () => {
    const raw = readFileSync(new URL("../../lib/sse.capture.txt", import.meta.url), "utf8");
    const { events } = parseSSE(raw, true);
    const answer = run(events.map((e) => JSON.parse(e) as StreamEvent));
    expect(answer.content).toMatch(/^Yes, Jaya is currently open to new full-time opportunities/);
    expect(answer.content).toMatch(/\[book a call with him directly\]\(https:\/\/calendar\.app\.google\/iepYLuvUV2AvAbQc9\)\.$/);
    expect(answer).toMatchObject({
      model: "gemini:gemini-2.5-flash",
      sources: ["profile:profile_availability", "faq:faq_preview_is_jaya_open_to_new_roles", "faq:faq_who", "testimonial:testimonial_keerthana_s_20220427"],
      trace: [{ stage: "cache", ms: 109.8 }],
      latencyMs: 109,
      error: null,
      ended: true,
    });
  });

  it("keeps reading until done or error", () => {
    expect(run([{ token: "a" }, { token: "b" }]).ended).toBe(false);
    expect(run([{ token: "a" }, { done: true }])).toMatchObject({ content: "a", ended: true });
  });

  it("clears the answer on reset before the same event's token lands", () => {
    expect(run([{ token: "draft " }, { reset: true, token: "final" }]).content).toBe("final");
  });

  it("lets an error win over done in the same event, with no model", () => {
    const s = run([{ token: "partial" }, { error: "quota_exhausted", done: true, model: "gemini:x" }]);
    expect(s).toMatchObject({ error: "quota_exhausted", ended: true });
    expect(s.model).toBeUndefined();
  });

  it("collapses a tool's running and done steps into one chip, and step_reset clears them", () => {
    const steps = run([
      { step: { tool: "get_profile", status: "running" } },
      { step: { tool: "search_knowledge", status: "running" } },
      { step: { tool: "get_profile", status: "done", ms: 5 } },
    ]).steps;
    expect(steps).toEqual([
      { tool: "get_profile", status: "done", ms: 5 },
      { tool: "search_knowledge", status: "running" },
    ]);
    expect(run([{ step: { tool: "get_profile", status: "running" } }, { step_reset: true }]).steps).toEqual([]);
  });

  it("keeps the booking card and the lead-capture flag", () => {
    const card = { slots: [] } as unknown as StreamEvent["booking_card"];
    expect(run([{ booking_card: card }, { done: true, lead_capture_prompt: true }])).toMatchObject({
      bookingCard: card,
      leadCapture: true,
    });
  });

  it("ignores a trace or latency of the wrong type", () => {
    const s = run([{ done: true, trace: "slow", latency_ms: "12" }]);
    expect(s.trace).toEqual([]);
    expect(s.latencyMs).toBeUndefined();
  });

  it("never changes the starting state", () => {
    run([{ token: "a" }, { step: { tool: "t", status: "running" } }, { done: true, sources: ["x"] }]);
    expect(EMPTY_STREAM).toEqual({ content: "", steps: [], sources: [], leadCapture: false, trace: [], error: null, ended: false });
  });
});

describe("lastQuestions", () => {
  it("is the visitor's last three questions, oldest first", () => {
    const turns = [WELCOME, user("a"), bot("1"), user("b"), bot("2"), user("c"), bot("3"), user("d"), bot("4")];
    expect(lastQuestions(turns)).toEqual(["b", "c", "d"]);
  });
});
