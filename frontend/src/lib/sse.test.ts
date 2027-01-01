import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseSSE } from "./sse";

// A real /ai/chat/stream response captured with curl (a cached answer): 17 token
// events, then the done event.
const capture = readFileSync(new URL("./sse.capture.txt", import.meta.url));

const ANSWER =
  "Yes, Jaya is currently open to new full-time opportunities in AI/ML infrastructure, " +
  "distributed systems, or full-stack engineering roles. He is based in Dallas, TX and is open " +
  "to remote or hybrid positions. \n\nYou can check out his professional journey on his " +
  "[experience](/experience) page or [book a call with him directly](https://calendar.app.google/iepYLuvUV2AvAbQc9).";

/** ChatInterface's read loop: decode with stream:true, parse, carry `rest`, flush on done. */
function readStream(chunks: Uint8Array[]): string[] {
  const decoder = new TextDecoder();
  const out: string[] = [];
  let buffer = "";
  for (let i = 0; i <= chunks.length; i++) {
    const done = i === chunks.length;
    buffer += done ? decoder.decode() : decoder.decode(chunks[i], { stream: true });
    const { events, rest } = parseSSE(buffer, done);
    buffer = rest;
    out.push(...events);
  }
  return out;
}

const answerOf = (events: string[]) =>
  events.map((e) => (JSON.parse(e) as { token?: string }).token ?? "").join("");

/** Every two-read split of `bytes`, plus one read per byte. */
function expectSplitInvariant(bytes: Uint8Array) {
  const whole = readStream([bytes]);
  for (let i = 1; i < bytes.length; i++) {
    expect(readStream([bytes.subarray(0, i), bytes.subarray(i)]), `split at byte ${i}`).toEqual(whole);
  }
  expect(readStream([...bytes].map((b) => Uint8Array.of(b)))).toEqual(whole);
  return whole;
}

describe("parseSSE on a captured chat stream", () => {
  it("reads the whole answer and the done event in one read", () => {
    const events = readStream([capture]);
    expect(events).toHaveLength(18);
    expect(answerOf(events)).toBe(ANSWER);
    expect(JSON.parse(events.at(-1)!)).toMatchObject({ done: true, model: "gemini:gemini-2.5-flash", cached: true });
  });

  it("gives the same events wherever the reads split the stream", () => {
    expect(answerOf(expectSplitInvariant(capture))).toBe(ANSWER);
  });

  it("handles CRLF line endings and multi-byte UTF-8 split mid-character", () => {
    const text = capture.toString("utf8").replace(/\n/g, "\r\n").replace("Yes, Jaya is", "Yes, Jaya — café 🥑 is");
    const events = expectSplitInvariant(new TextEncoder().encode(text));
    expect(events).toHaveLength(18);
    expect(answerOf(events)).toBe(ANSWER.replace("Yes, Jaya is", "Yes, Jaya — café 🥑 is"));
  });

  it("accepts a lone CR as the line ending", () => {
    const text = capture.toString("utf8").replace(/\n/g, "\r");
    expect(answerOf(expectSplitInvariant(new TextEncoder().encode(text)))).toBe(ANSWER);
  });
});

describe("parseSSE framing", () => {
  it("keeps a multi-line event whole when a read ends between CR and LF", () => {
    const events = expectSplitInvariant(new TextEncoder().encode("data: a\r\ndata: b\r\n\r\ndata: c\r\n\r\n"));
    expect(events).toEqual(["a\nb", "c"]);
  });

  it("holds an unterminated event until the final flush", () => {
    expect(parseSSE('data: {"done": true}')).toEqual({ events: [], rest: 'data: {"done": true}' });
    expect(parseSSE('data: {"done": true}', true)).toEqual({ events: ['{"done": true}'], rest: "" });
  });

  it("joins multi-line data and skips events with no data", () => {
    expect(parseSSE("data: a\ndata: b\n\n: comment\n\nevent: ping\n\n")).toEqual({ events: ["a\nb"], rest: "" });
  });

  it("strips one optional space after data:", () => {
    expect(parseSSE("data:x\n\ndata:  y\n\n").events).toEqual(["x", " y"]);
  });
});
