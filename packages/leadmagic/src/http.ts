import type { ResolvedConfig } from "./env";
import { isBrowser } from "./env";
import type { LeadMagicError } from "./errors";
import { clientError, errorFromResponse, safeRequestId } from "./errors";
import { VERSION } from "./version";

/** Sandbox outcomes; see https://leadmagic.io/playground. */
export type SandboxOutcome =
  | "found"
  | "empty"
  | "400"
  | "401"
  | "402"
  | "404"
  | "429"
  | "500";

export interface RequestOptions {
  /** Same key on retries of one logical call; generated when omitted. */
  idempotencyKey?: string;
  /** Overrides the client's `maxRetries` for this call. */
  maxRetries?: number;
  /** Sandbox only: force an outcome to test your error handling. */
  sandboxOutcome?: SandboxOutcome;
  signal?: AbortSignal;
  /** Overall budget for this call, retries included. */
  timeoutMs?: number;
}

export interface RateLimitInfo {
  limit: number | undefined;
  remaining: number | undefined;
  /** Epoch seconds. */
  reset: number | undefined;
}

export interface ResponseMeta {
  credits: {
    /** Credits this call used. */
    consumed: number | undefined;
    /** Balance after this call, when the API reports it. */
    remaining: number | undefined;
  };
  rateLimit: RateLimitInfo;
  /** Quote this to support. */
  requestId: string | undefined;
  /** True when the answer came from the Sandbox (synthetic data). */
  sandbox: boolean;
  /** HTTP status, or 0 when no response was received. */
  status: number;
}

export type Result<T> =
  | { data: T; error: null; meta: ResponseMeta }
  | { data: null; error: LeadMagicError; meta: ResponseMeta };

export interface TransportConfig extends ResolvedConfig {
  fetch: typeof fetch;
  headers: Record<string, string>;
  maxResponseBytes: number;
  maxRetries: number;
  timeoutMs: number;
}

type Method = "GET" | "POST" | "PATCH";

const RETRY_STATUSES = new Set([429, 502, 503, 504]);
const BASE_BACKOFF_MS = 400;
const MAX_BACKOFF_MS = 4000;

function num(value: unknown): number | undefined {
  if (
    typeof value !== "number" &&
    (typeof value !== "string" || !value.trim())
  ) {
    return;
  }
  const n = Number(value);
  return Number.isFinite(n) ? n : undefined;
}

function emptyMeta(sandbox: boolean): ResponseMeta {
  return {
    status: 0,
    requestId: undefined,
    sandbox,
    credits: { consumed: undefined, remaining: undefined },
    rateLimit: { limit: undefined, remaining: undefined, reset: undefined },
  };
}

function metaFrom(
  response: Response,
  config: TransportConfig,
  body: unknown
): ResponseMeta {
  const h = response.headers;
  const bodyCredits =
    body && typeof body === "object" && "credits_consumed" in body
      ? num(body.credits_consumed)
      : undefined;
  return {
    status: response.status,
    requestId: safeRequestId(h.get("x-request-id"), config.apiKey),
    sandbox: config.sandbox || h.get("x-sandbox") === "true",
    credits: {
      consumed: num(h.get("x-credits-consumed")) ?? bodyCredits,
      remaining: num(h.get("x-credits-remaining")),
    },
    rateLimit: {
      limit: num(h.get("x-ratelimit-limit")) ?? num(h.get("ratelimit-limit")),
      remaining:
        num(h.get("x-ratelimit-remaining")) ??
        num(h.get("ratelimit-remaining")),
      reset: num(h.get("x-ratelimit-reset")) ?? num(h.get("ratelimit-reset")),
    },
  };
}

function randomId(): string {
  const c = (globalThis as { crypto?: { randomUUID?: () => string } }).crypto;
  if (c?.randomUUID) {
    return c.randomUUID();
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
}

function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal.aborted) {
      resolve();
      return;
    }
    function finish() {
      clearTimeout(timer);
      signal.removeEventListener("abort", finish);
      resolve();
    }
    const timer = setTimeout(finish, ms);
    signal.addEventListener("abort", finish, { once: true });
  });
}

function backoff(
  attempt: number,
  retryAfterSeconds: number | undefined
): number {
  if (retryAfterSeconds !== undefined && retryAfterSeconds > 0) {
    return retryAfterSeconds * 1000;
  }
  const exp = Math.min(MAX_BACKOFF_MS, BASE_BACKOFF_MS * 2 ** attempt);
  return exp / 2 + Math.random() * (exp / 2);
}

const OVERSIZE = Symbol("response_too_large");
const MAX_ERROR_BYTES = 64 * 1024;

async function readBody(
  response: Response,
  config: TransportConfig
): Promise<unknown> {
  if (!response.body) {
    return;
  }
  const limit = response.ok
    ? config.maxResponseBytes
    : Math.min(config.maxResponseBytes, MAX_ERROR_BYTES);
  const reader = response.body.getReader();
  let size = 0;
  let raw = "";
  const decoder = new TextDecoder();
  try {
    let chunk = await reader.read();
    while (!chunk.done) {
      size += chunk.value.byteLength;
      if (size > limit) {
        void reader.cancel().catch(() => undefined);
        return OVERSIZE;
      }
      raw += decoder.decode(chunk.value, { stream: true });
      // biome-ignore lint/performance/noAwaitInLoops: Read and bound the response sequentially.
      chunk = await reader.read();
    }
    raw += decoder.decode();
  } finally {
    reader.releaseLock();
  }
  try {
    const secret = config.apiKey;
    return JSON.parse(
      raw,
      !response.ok && secret
        ? (_key, value: unknown) =>
            typeof value === "string"
              ? value.replaceAll(secret, "[api key]")
              : value
        : undefined
    );
  } catch {
    // Empty and non-JSON replies use the HTTP status or unexpected_response.
  }
}

/** Combines the caller's signal with the overall deadline. */
function deadlineSignal(timeoutMs: number, signal: AbortSignal | undefined) {
  const controller = new AbortController();
  const timer = setTimeout(
    () => controller.abort(new DOMException("timeout", "TimeoutError")),
    timeoutMs
  );
  const onAbort = () => controller.abort(signal?.reason);
  if (signal?.aborted) {
    controller.abort(signal.reason);
  } else {
    signal?.addEventListener("abort", onAbort, { once: true });
  }
  return {
    signal: controller.signal,
    connected: () => clearTimeout(timer),
    timedOut: () =>
      controller.signal.reason instanceof DOMException &&
      controller.signal.reason.name === "TimeoutError",
    done: () => {
      clearTimeout(timer);
      signal?.removeEventListener("abort", onAbort);
    },
  };
}

function buildHeaders(
  config: TransportConfig,
  path: string,
  method: Method,
  body: unknown,
  options: RequestOptions
): Headers {
  const headers = new Headers(config.headers);
  if (!headers.has("accept")) {
    headers.set("accept", "application/json");
  }
  if (body instanceof FormData) {
    headers.delete("content-type");
  } else if (body !== undefined) {
    headers.set("content-type", "application/json");
  }
  if (config.sandbox) {
    headers.delete("x-api-key");
    headers.delete("authorization");
    headers.delete("cookie");
    headers.delete("proxy-authorization");
  } else if (config.apiKey) {
    headers.set("x-api-key", config.apiKey);
  }
  if (!isBrowser()) {
    headers.set("user-agent", `leadmagic-sdk/${VERSION}`);
    if (path === "/bulk/submit" && options.idempotencyKey) {
      headers.set("idempotency-key", options.idempotencyKey);
    } else if (
      method === "POST" &&
      !config.sandbox &&
      path !== "/bulk/submit"
    ) {
      headers.set("x-idempotency-key", options.idempotencyKey ?? randomId());
    }
  }
  if (config.sandbox && options.sandboxOutcome) {
    headers.set("x-sandbox-outcome", options.sandboxOutcome);
  }
  return headers;
}

function fetchError(
  timedOut: boolean,
  cancelled: boolean,
  timeoutMs: number
): LeadMagicError {
  if (timedOut) {
    return clientError(
      "timeout",
      `LeadMagic did not answer within ${timeoutMs} ms.`
    );
  }
  if (cancelled) {
    return clientError("network_error", "The request was cancelled.");
  }
  return clientError("network_error", "Could not reach LeadMagic.");
}

export function unexpectedResponse<T>(meta: ResponseMeta): Result<T> {
  return {
    data: null,
    error: clientError(
      "unexpected_response",
      "LeadMagic returned a response the SDK could not read.",
      { status: meta.status, requestId: meta.requestId }
    ),
    meta,
  };
}

export function invalidInput<T>(
  config: TransportConfig,
  message: string,
  param: string[]
): Result<T> {
  const meta = emptyMeta(config.sandbox);
  meta.credits.consumed = 0;
  return {
    data: null,
    error: clientError("invalid_input", message, { param }),
    meta,
  };
}

type Deadline = ReturnType<typeof deadlineSignal>;

/** Read only on demand. Canceling the consumer also releases the HTTP request. */
function streamBody(
  body: ReadableStream<Uint8Array>,
  deadline: Deadline
): ReadableStream<Uint8Array> {
  const reader = body.getReader();
  let finished = false;
  let abort: () => void;
  const finish = () => {
    finished = true;
    deadline.signal.removeEventListener("abort", abort);
    deadline.done();
  };
  return new ReadableStream(
    {
      start(controller) {
        abort = () => {
          controller.error(deadline.signal.reason);
          finish();
          void reader.cancel(deadline.signal.reason).catch(() => undefined);
        };
        deadline.signal.addEventListener("abort", abort, { once: true });
        if (deadline.signal.aborted) {
          abort();
        }
      },
      async pull(controller) {
        try {
          const chunk = await reader.read();
          if (finished) {
            return;
          }
          if (chunk.done) {
            finish();
            controller.close();
          } else {
            controller.enqueue(chunk.value);
          }
        } catch (cause) {
          if (!finished) {
            finish();
            controller.error(cause);
          }
        }
      },
      cancel(reason) {
        finish();
        return reader.cancel(reason);
      },
    },
    { highWaterMark: 0 }
  );
}

interface RequestSettings {
  body: unknown;
  config: TransportConfig;
  method: Method;
  options: RequestOptions;
  path: string;
}

async function jsonResult<T>(
  response: Response,
  config: TransportConfig
): Promise<Result<T>> {
  const parsed = await readBody(response, config);
  const meta = metaFrom(response, config, parsed);
  if (
    parsed === OVERSIZE &&
    (response.status < 400 || response.status >= 500 || response.status === 429)
  ) {
    // A 429 can be a workspace spending limit. An unreadable reason must not trigger a retry.
    return unexpectedResponse(meta);
  }
  if (!response.ok) {
    return {
      data: null,
      error: errorFromResponse(
        response.status,
        parsed,
        response.headers,
        config.apiKey
      ),
      meta,
    };
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return unexpectedResponse(meta);
  }
  return { data: parsed as T, error: null, meta };
}

async function attemptRequest<T>(
  settings: RequestSettings,
  streaming: boolean
): Promise<Result<T>> {
  const { config, method, path, body, options } = settings;
  const timeoutMs = options.timeoutMs ?? config.timeoutMs;
  const maxRetries = options.maxRetries ?? config.maxRetries;
  if (!Number.isSafeInteger(maxRetries) || maxRetries < 0) {
    return invalidInput(config, "Pass a nonnegative integer retry count.", [
      "maxRetries",
    ]);
  }
  if (
    !Number.isSafeInteger(timeoutMs) ||
    timeoutMs < 1 ||
    timeoutMs > 2_147_483_647
  ) {
    return invalidInput(
      config,
      "Pass a timeout between 1 and 2,147,483,647 milliseconds.",
      ["timeoutMs"]
    );
  }
  const end = Date.now() + timeoutMs;
  const deadline = deadlineSignal(timeoutMs, options.signal);
  let transferred = false;
  let meta = emptyMeta(config.sandbox);
  const failure = () => ({
    data: null,
    error: fetchError(deadline.timedOut(), deadline.signal.aborted, timeoutMs),
    meta,
  });
  const receive = async (init: RequestInit): Promise<Result<T>> => {
    meta = emptyMeta(config.sandbox);
    try {
      deadline.signal.throwIfAborted();
      const response = await config.fetch(`${config.baseUrl}${path}`, init);
      meta = metaFrom(response, config, undefined);
      if (!(streaming && response.ok)) {
        return await jsonResult<T>(response, config);
      }
      if (!response.body) {
        return unexpectedResponse(meta);
      }
      deadline.connected();
      const stream = streamBody(response.body, deadline);
      transferred = true;
      return { data: stream as T, error: null, meta };
    } catch {
      return failure();
    }
  };
  try {
    const init: RequestInit = {
      method,
      headers: buildHeaders(config, path, method, body, options),
      body: body instanceof FormData ? body : JSON.stringify(body),
      signal: deadline.signal,
      redirect: config.sandbox ? "follow" : "manual",
      credentials: "omit",
    };
    for (let attempt = 0; ; attempt += 1) {
      // biome-ignore lint/performance/noAwaitInLoops: retries run sequentially within a single deadline.
      const result = await receive(init);
      const { error } = result;
      if (
        !error?.retryable ||
        error.code === "unexpected_response" ||
        attempt >= maxRetries ||
        deadline.signal.aborted
      ) {
        return result;
      }
      if (error.code !== "network_error" && !RETRY_STATUSES.has(error.status)) {
        return result;
      }
      const wait = backoff(attempt, error.retryAfter);
      if (Date.now() + wait >= end) {
        return result;
      }
      await sleep(wait, deadline.signal);
    }
  } catch {
    return failure();
  } finally {
    if (!transferred) {
      deadline.done();
    }
  }
}

/** Return one JSON object using the same idempotency key for each attempt. */
export function send<T>(
  config: TransportConfig,
  method: Method,
  path: string,
  body: unknown,
  options: RequestOptions = {}
): Promise<Result<T>> {
  return attemptRequest<T>({ config, method, path, body, options }, false);
}

/** The timeout covers opening the stream. The caller signal applies until close. */
export function openStream(
  config: TransportConfig,
  method: Method,
  path: string,
  body: unknown,
  options: RequestOptions = {}
): Promise<Result<ReadableStream<Uint8Array>>> {
  return attemptRequest<ReadableStream<Uint8Array>>(
    { config, method, path, body, options },
    true
  );
}
