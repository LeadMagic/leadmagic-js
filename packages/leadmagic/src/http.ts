import type { ResolvedConfig } from "./env";
import { isBrowser } from "./env";
import type { LeadMagicError } from "./errors";
import { clientError, errorFromResponse } from "./errors";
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
  sandbox: boolean,
  body: unknown
): ResponseMeta {
  const h = response.headers;
  const bodyCredits =
    body && typeof body === "object" && "credits_consumed" in body
      ? num(body.credits_consumed)
      : undefined;
  return {
    status: response.status,
    requestId: h.get("x-request-id") ?? undefined,
    sandbox: sandbox || h.get("x-sandbox") === "true",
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
  if (retryAfterSeconds !== undefined) {
    return retryAfterSeconds * 1000;
  }
  const exp = Math.min(MAX_BACKOFF_MS, BASE_BACKOFF_MS * 2 ** attempt);
  return exp / 2 + Math.random() * (exp / 2);
}

async function readBody(response: Response, secret?: string): Promise<unknown> {
  const raw = redact(await response.text(), secret);
  if (!raw) {
    return;
  }
  try {
    return JSON.parse(raw);
  } catch {
    return raw;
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
  } else if (config.apiKey) {
    headers.set("x-api-key", config.apiKey);
  }
  if (!isBrowser()) {
    headers.set("user-agent", `leadmagic-js/${VERSION}`);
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

/** Removes the key from text that came from outside the SDK, such as a fetch error. */
function redact(value: string, apiKey: string | undefined): string {
  return apiKey ? value.split(apiKey).join("[api key]") : value;
}

function fetchError(
  cause: unknown,
  timedOut: boolean,
  cancelled: boolean,
  timeoutMs: number,
  apiKey: string | undefined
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
  const reason = cause instanceof Error ? cause.message : String(cause);
  return clientError(
    "network_error",
    `Could not reach LeadMagic: ${redact(reason, apiKey)}`
  );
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
  const parsed = await readBody(
    response,
    response.ok ? undefined : config.apiKey
  );
  const meta = metaFrom(response, config.sandbox, parsed);
  if (!response.ok) {
    return {
      data: null,
      error: errorFromResponse(response.status, parsed, response.headers),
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
  const maxRetries = Math.max(0, options.maxRetries ?? config.maxRetries);
  const end = Date.now() + timeoutMs;
  const deadline = deadlineSignal(timeoutMs, options.signal);
  let transferred = false;
  let meta = emptyMeta(config.sandbox);
  const failure = (cause: unknown) => ({
    data: null,
    error: fetchError(
      cause,
      deadline.timedOut(),
      deadline.signal.aborted,
      timeoutMs,
      config.apiKey
    ),
    meta,
  });
  const receive = async (init: RequestInit): Promise<Result<T>> => {
    meta = emptyMeta(config.sandbox);
    try {
      deadline.signal.throwIfAborted();
      const response = await config.fetch(`${config.baseUrl}${path}`, init);
      meta = metaFrom(response, config.sandbox, undefined);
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
    } catch (cause) {
      return failure(cause);
    }
  };
  try {
    const init: RequestInit = {
      method,
      headers: buildHeaders(config, path, method, body, options),
      body: body instanceof FormData ? body : JSON.stringify(body),
      signal: deadline.signal,
      redirect: config.sandbox ? "follow" : "manual",
    };
    for (let attempt = 0; ; attempt += 1) {
      // biome-ignore lint/performance/noAwaitInLoops: retries run sequentially within a single deadline.
      const result = await receive(init);
      const { error } = result;
      if (
        !error?.retryable ||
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
  } catch (cause) {
    return failure(cause);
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
