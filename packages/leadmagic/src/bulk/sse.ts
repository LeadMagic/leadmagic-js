export interface ServerSentEvent {
  /** Parsed JSON when the data is JSON, otherwise the raw text. */
  data: unknown;
  /** The `event:` field; `message` when the server sent none. */
  event: string;
  id: string | undefined;
}

const LINE = /\r\n|\r|\n/u;
const LEADING_SPACE = /^ /u;

function parseData(raw: string): unknown {
  try {
    return JSON.parse(raw);
  } catch {
    return raw;
  }
}

/** One event from its lines, or null for a comment-only or empty block. */
function toEvent(block: string): ServerSentEvent | null {
  let event = "message";
  let id: string | undefined;
  const data: string[] = [];
  for (const line of block.split(LINE)) {
    if (!line || line.startsWith(":")) {
      continue;
    }
    const colon = line.indexOf(":");
    const field = colon === -1 ? line : line.slice(0, colon);
    const value =
      colon === -1 ? "" : line.slice(colon + 1).replace(LEADING_SPACE, "");
    if (field === "event") {
      event = value;
    } else if (field === "data") {
      data.push(value);
    } else if (field === "id") {
      id = value;
    }
  }
  if (data.length === 0) {
    return null;
  }
  return { event, id, data: parseData(data.join("\n")) };
}

// A worker progress frame holds at most 512,000 UTF-16 code units plus framing.
// Two MiB also accommodates its UTF-8 encoding when each code unit needs three bytes.
const MAX_FRAME_BYTES = 2 * 1024 * 1024;

class EventFrameReader {
  private readonly decoder = new TextDecoder();
  private frame = new Uint8Array(4096);
  private size: number;
  private skipLineFeed: boolean;

  constructor() {
    this.size = 0;
    this.skipLineFeed = false;
  }

  private finish(): ServerSentEvent | null {
    if (!this.size) {
      return null;
    }
    const raw = this.decoder.decode(this.frame.subarray(0, this.size));
    this.size = 0;
    return toEvent(raw);
  }

  private append(byte: number): void {
    if (this.size === this.frame.length) {
      if (this.size === MAX_FRAME_BYTES) {
        throw new RangeError("Bulk progress event exceeds the 2 MiB limit.");
      }
      const larger = new Uint8Array(this.frame.length * 2);
      larger.set(this.frame);
      this.frame = larger;
    }
    this.frame[this.size] = byte;
    this.size += 1;
  }

  *read(chunk: Uint8Array): Generator<ServerSentEvent, void, undefined> {
    for (const byte of chunk) {
      // Accept LF, CR and CRLF, even when a CRLF straddles chunks.
      if (this.skipLineFeed && byte === 10) {
        this.skipLineFeed = false;
        continue;
      }
      this.skipLineFeed = byte === 13;
      const newline = this.skipLineFeed || byte === 10;
      if (newline && (!this.size || this.frame[this.size - 1] === 10)) {
        const event = this.finish();
        if (event) {
          yield event;
        }
      } else {
        this.append(newline ? 10 : byte);
      }
    }
  }
}

/** Reads a `text/event-stream` body event by event. */
export async function* readEvents(
  body: ReadableStream<Uint8Array>
): AsyncGenerator<ServerSentEvent, void, undefined> {
  const reader = body.getReader();
  const frames = new EventFrameReader();
  try {
    let chunk = await reader.read();
    while (!chunk.done) {
      yield* frames.read(chunk.value);
      // biome-ignore lint/performance/noAwaitInLoops: a stream is read in order.
      chunk = await reader.read();
    }
    // An SSE event is complete only after its blank line. Drop a partial frame at EOF.
  } finally {
    // Stops the download when the caller breaks out early or a frame is invalid.
    await reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }
}
