/**
 * Server-sent events framing. A `reader.read()` chunk can end anywhere, even
 * inside an event, so the caller keeps a buffer across reads: append each
 * decoded chunk, take the complete events, and carry `rest` into the next read.
 * An event ends at a blank line. Its payload is its `data:` lines joined by
 * "\n". `final` flushes the trailing event when the stream closes.
 */
export function parseSSE(buffer: string, final = false): { events: string[]; rest: string } {
  // A trailing "\r" may be the first half of a "\r\n" still in flight.
  const held = !final && buffer.endsWith("\r") ? "\r" : "";
  const text = buffer.slice(0, buffer.length - held.length).replace(/\r\n?/g, "\n");
  const blocks = text.split("\n\n");
  const rest = final ? "" : blocks.pop()! + held;

  const events: string[] = [];
  for (const block of blocks) {
    const data = block
      .split("\n")
      .filter((line) => line.startsWith("data:"))
      .map((line) => line.slice(line.startsWith("data: ") ? 6 : 5));
    if (data.length) events.push(data.join("\n"));
  }
  return { events, rest };
}
