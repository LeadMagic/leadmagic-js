import type { LeadMagicOptions } from "../client";
import { createTransport } from "../client";
import { clientError } from "../errors";
import type { RequestOptions, Result, TransportConfig } from "../http";
import { invalidInput, openStream, send, unexpectedResponse } from "../http";
import type { BulkStreamMessage } from "./progress";
import { toStreamMessage } from "./progress";
import { readEvents } from "./sse";
import type {
  BulkCapabilities,
  BulkEvent,
  BulkFailedRow,
  BulkJob,
  BulkJobId,
  BulkList,
  BulkListQuery,
  BulkPagingOptions,
  BulkProduct,
  BulkRestart,
  BulkRestartInput,
  BulkRow,
  BulkRows,
  BulkRowsQuery,
  BulkSubmission,
  BulkSubmitInput,
  BulkUploadInput,
  BulkValidation,
  BulkWaitOptions,
} from "./types";
import { isFinalStatus } from "./types";
import {
  integerIn,
  isObject,
  queryString,
  submissionProblem,
  validJobId,
} from "./validation";

export {
  type BulkWebhook,
  type VerifyWebhookInput,
  verifyWebhook,
} from "../webhooks";
export type { BulkProgressMessage, BulkStreamMessage } from "./progress";
export type * from "./types";
export { isFinalStatus } from "./types";

const IDEMPOTENCY_KEY = /^[!-~]{1,200}$/u;
type Body = Record<string, unknown>;
type Guard = (body: Body) => boolean;
const hasJob = (d: Body) =>
  typeof d.job_id === "string" &&
  validJobId(d.job_id) &&
  typeof d.status === "string";
const hasSubmission = (d: Body) =>
  typeof d.jobId === "string" &&
  validJobId(d.jobId) &&
  typeof d.status === "string";
const hasRows = (d: Body) =>
  Array.isArray(d.rows) &&
  d.rows.every((row) => isObject(row) && typeof row.row_index === "number");
function validPage(
  input: { offset?: number; limit?: number },
  maxOffset: number,
  maxLimit: number
) {
  return (
    (input.offset === undefined || integerIn(input.offset, 0, maxOffset)) &&
    (input.limit === undefined || integerIn(input.limit, 1, maxLimit))
  );
}
function delay(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal?.aborted) {
      resolve();
      return;
    }
    function finish() {
      clearTimeout(timer);
      signal?.removeEventListener("abort", finish);
      resolve();
    }
    const timer = setTimeout(finish, ms);
    signal?.addEventListener("abort", finish, { once: true });
  });
}

/** Server-side operations for one product per queue job. All writes run once. */
export class BulkClient {
  readonly #config: TransportConfig;
  constructor(options: LeadMagicOptions = {}) {
    this.#config = createTransport(options);
  }
  private async request<T>(
    method: "GET" | "POST" | "PATCH",
    path: string,
    body: unknown,
    guard: Guard,
    options?: RequestOptions
  ): Promise<Result<T>> {
    const result = await send<Body>(this.#config, method, path, body, options);
    if (result.error) {
      return result;
    }
    if (!(isObject(result.data) && guard(result.data))) {
      return unexpectedResponse(result.meta);
    }
    return { ...result, data: result.data as T };
  }
  private forJob<T>(
    id: string,
    run: (path: string) => Promise<Result<T>>
  ): Promise<Result<T>> {
    if (!validJobId(id)) {
      return Promise.resolve(
        invalidInput(this.#config, "Pass a job ID.", ["jobId"])
      );
    }
    return run(`/bulk/jobs/${id}`);
  }
  capabilities(options?: RequestOptions): Promise<Result<BulkCapabilities>> {
    return this.request(
      "GET",
      "/bulk/capabilities",
      undefined,
      (d) => isObject(d.limits) && isObject(d.features),
      options
    );
  }
  private async requireFeature(
    feature: "idempotentJobSubmissions" | "atomicJobCancellation",
    options?: RequestOptions
  ): Promise<Extract<Result<never>, { data: null }> | undefined> {
    const caps = await this.capabilities(options);
    if (caps.error) {
      return caps;
    }
    if (caps.data.features[feature] !== true) {
      return {
        data: null,
        meta: caps.meta,
        error: clientError(
          "unsupported_feature",
          `The bulk API does not advertise ${feature}.`,
          { requestId: caps.meta.requestId }
        ),
      };
    }
  }
  validate<P extends BulkProduct>(
    input: BulkSubmitInput<P>,
    options?: RequestOptions
  ): Promise<Result<BulkValidation>> {
    const issue = submissionProblem(input);
    if (issue) {
      return Promise.resolve(invalidInput(this.#config, issue, ["input"]));
    }
    return this.request(
      "POST",
      "/bulk/validate",
      input,
      (d) => Array.isArray(d.previewRows) && Array.isArray(d.headers),
      options
    );
  }
  private async submitOnce<P extends BulkProduct>(
    body: unknown,
    options?: RequestOptions
  ): Promise<Result<BulkSubmission<P>>> {
    if (options?.idempotencyKey !== undefined) {
      if (
        typeof options.idempotencyKey !== "string" ||
        !IDEMPOTENCY_KEY.test(options.idempotencyKey)
      ) {
        return invalidInput(
          this.#config,
          "Pass 1–200 visible ASCII characters without spaces for idempotencyKey.",
          ["idempotencyKey"]
        );
      }
      const unsupported = await this.requireFeature(
        "idempotentJobSubmissions",
        options
      );
      if (unsupported) {
        return unsupported;
      }
    }
    const result = await this.request<BulkSubmission<P>>(
      "POST",
      "/bulk/submit",
      body,
      hasSubmission,
      { ...options, maxRetries: 0 }
    );
    const { error, meta } = result;
    if (
      !error ||
      (error.status > 0 &&
        error.status < 500 &&
        error.code !== "unexpected_response") ||
      error.code === "invalid_input"
    ) {
      return result;
    }
    return {
      data: null,
      meta,
      error: clientError(
        "submission_uncertain",
        "The bulk job may have started. Check list() for the original file name and product before submitting again.",
        {
          status: meta.status,
          requestId: error.requestId ?? meta.requestId,
          reason: error.code,
        }
      ),
    };
  }
  /** Submits once. A caller-supplied idempotencyKey requires server support. */
  submit<P extends BulkProduct>(
    input: BulkSubmitInput<P>,
    options?: RequestOptions
  ): Promise<Result<BulkSubmission<P>>> {
    const issue = submissionProblem(input);
    if (issue) {
      return Promise.resolve(invalidInput(this.#config, issue, ["input"]));
    }
    return this.submitOnce(input, options);
  }
  /** Upload CSV, JSON or JSONL without embedding the file contents in JSON. */
  upload<P extends BulkProduct>(
    input: BulkUploadInput<P>,
    options?: RequestOptions
  ): Promise<Result<BulkSubmission<P>>> {
    const issue = submissionProblem(input, true);
    if (issue) {
      return Promise.resolve(invalidInput(this.#config, issue, ["input"]));
    }
    const { file, ...metadata } = input;
    const form = new FormData();
    const originalName =
      "name" in file && typeof file.name === "string"
        ? file.name
        : `upload.${input.format ?? "csv"}`;
    form.append("file", file, input.fileName ?? originalName);
    form.append("metadata", JSON.stringify(metadata));
    return this.submitOnce(form, options);
  }
  list(
    input: BulkListQuery = {},
    options?: RequestOptions
  ): Promise<Result<BulkList>> {
    if (!validPage(input, 10_000, 200)) {
      return Promise.resolve(
        invalidInput(
          this.#config,
          "Pass a limit of 1–200 and an offset of 0–10,000.",
          ["limit", "offset"]
        )
      );
    }
    const q = queryString({
      product: input.product,
      status: input.status,
      limit: input.limit,
      offset: input.offset,
    });
    return this.request(
      "GET",
      `/bulk/jobs${q}`,
      undefined,
      (d) =>
        Array.isArray(d.jobs) && d.jobs.every((j) => isObject(j) && hasJob(j)),
      options
    );
  }
  get(jobId: string, options?: RequestOptions): Promise<Result<BulkJob>> {
    return this.forJob(jobId, (path) =>
      this.request(
        "GET",
        path,
        undefined,
        (d) => hasJob(d) && d.job_id === jobId,
        options
      )
    );
  }
  async wait(
    jobId: string,
    options: BulkWaitOptions = {}
  ): Promise<Result<BulkJob>> {
    const timeout = options.timeoutMs ?? 1_800_000;
    const interval = options.pollIntervalMs ?? 2000;
    if (
      !(
        integerIn(timeout, 1, 2_147_483_647) &&
        integerIn(interval, 1, 2_147_483_647)
      )
    ) {
      return invalidInput(
        this.#config,
        "Pass positive integer timeoutMs and pollIntervalMs values.",
        ["timeoutMs", "pollIntervalMs"]
      );
    }
    const deadline = Date.now() + timeout;
    let result: Result<BulkJob>;
    do {
      // biome-ignore lint/performance/noAwaitInLoops: poll the same job sequentially.
      result = await this.get(jobId, {
        signal: options.signal,
        timeoutMs: Math.min(
          this.#config.timeoutMs,
          Math.max(1, deadline - Date.now())
        ),
      });
      if (result.error) {
        return result;
      }
      options.onProgress?.(result.data);
      if (isFinalStatus(result.data.status)) {
        return result;
      }
      const remaining = Math.max(0, deadline - Date.now());
      const pollAfter = Math.max(500, interval);
      await delay(Math.min(pollAfter, remaining), options.signal);
      if (options.signal?.aborted) {
        return {
          ...result,
          data: null,
          error: clientError(
            "network_error",
            "Waiting for the job was canceled."
          ),
        };
      }
      // A timer may wake just before the deadline. Do not start another request
      // when the next scheduled poll was already outside the remaining budget.
      if (pollAfter >= remaining) {
        break;
      }
    } while (Date.now() < deadline);
    return {
      ...result,
      data: null,
      error: clientError(
        "timeout",
        `Job ${jobId} was still ${result.data.status} at the polling deadline. Call get() or wait() to continue.`
      ),
    };
  }
  results<P extends BulkProduct = BulkProduct>(
    jobId: BulkJobId<P>,
    input: BulkRowsQuery = {},
    options?: RequestOptions
  ): Promise<Result<BulkRows<BulkRow<P>>>> {
    if (!validPage(input, 1_000_000, 1000)) {
      return Promise.resolve(
        invalidInput(
          this.#config,
          "Pass a limit of 1–1000 and an offset of 0–1,000,000.",
          ["limit", "offset"]
        )
      );
    }
    const q = queryString({
      limit: input.limit,
      offset: input.offset,
      status: input.status,
    });
    return this.forJob(jobId, (path) =>
      this.request("GET", `${path}/results${q}`, undefined, hasRows, options)
    );
  }
  async *resultsAll<P extends BulkProduct = BulkProduct>(
    jobId: BulkJobId<P>,
    options: BulkPagingOptions = {}
  ): AsyncGenerator<BulkRow<P>, void, undefined> {
    const size = options.pageSize ?? 200;
    const maximum = options.maxItems ?? Number.POSITIVE_INFINITY;
    let offset = options.offset ?? 0;
    if (
      !(
        validJobId(jobId) && validPage({ limit: size, offset }, 1_000_000, 1000)
      ) ||
      (options.maxItems !== undefined &&
        !integerIn(maximum, 0, Number.MAX_SAFE_INTEGER))
    ) {
      throw clientError(
        "invalid_input",
        "Pass a valid job ID, page size, offset and maxItems."
      );
    }
    let remaining = maximum;
    while (remaining > 0) {
      const limit = Math.min(size, remaining);
      // biome-ignore lint/performance/noAwaitInLoops: an offset depends on the previous page.
      const result = await this.results(
        jobId,
        { offset, limit, status: options.status },
        { signal: options.signal }
      );
      if (result.error) {
        throw result.error;
      }
      const { rows } = result.data;
      for (const row of rows) {
        if (remaining <= 0) {
          return;
        }
        yield row;
        remaining -= 1;
      }
      if (rows.length < limit) {
        return;
      }
      offset += rows.length;
    }
  }
  errors(
    jobId: string,
    input: Omit<BulkRowsQuery, "status"> = {},
    options?: RequestOptions
  ): Promise<Result<BulkRows<BulkFailedRow>>> {
    if (!validPage(input, 1_000_000, 1000)) {
      return Promise.resolve(
        invalidInput(this.#config, "Pass a valid page limit and offset.", [
          "limit",
          "offset",
        ])
      );
    }
    return this.forJob(jobId, (path) =>
      this.request(
        "GET",
        `${path}/errors${queryString({ ...input })}`,
        undefined,
        hasRows,
        options
      )
    );
  }
  events(
    jobId: string,
    input: { limit?: number } = {},
    options?: RequestOptions
  ): Promise<Result<{ events: BulkEvent[]; limit: number }>> {
    if (!validPage(input, 0, 2000)) {
      return Promise.resolve(
        invalidInput(this.#config, "Pass an event limit of 1–2000.", ["limit"])
      );
    }
    return this.forJob(jobId, (path) =>
      this.request(
        "GET",
        `${path}/events${queryString({ ...input })}`,
        undefined,
        (d) => Array.isArray(d.events),
        options
      )
    );
  }
  download(
    jobId: string,
    options?: RequestOptions
  ): Promise<Result<ReadableStream<Uint8Array>>> {
    return this.forJob(jobId, (path) =>
      this.open(`${path}/download`, "text/csv", options)
    );
  }
  private open(
    path: string,
    accept: string,
    options?: RequestOptions
  ): Promise<Result<ReadableStream<Uint8Array>>> {
    return openStream(
      { ...this.#config, headers: { ...this.#config.headers, accept } },
      "GET",
      path,
      undefined,
      options
    );
  }
  /** Stops on a terminal status or closed connection. Call wait() to resume polling. */
  async *stream(
    jobId: string,
    options?: RequestOptions
  ): AsyncGenerator<BulkStreamMessage, void, undefined> {
    const result = await this.forJob(jobId, (path) =>
      this.open(`${path}/stream`, "text/event-stream", options)
    );
    if (result.error) {
      throw result.error;
    }
    for await (const frame of readEvents(result.data)) {
      const message = toStreamMessage(frame.event, frame.data, jobId);
      if (!message) {
        continue;
      }
      yield message;
      if (
        message.type === "closed" ||
        (message.type === "progress" && message.isTerminal)
      ) {
        return;
      }
    }
    yield { type: "closed", jobId, reason: "ended" };
  }
  /** Cancels only when the gateway advertises its atomic cancel operation. Completed rows and their credits are retained. */
  async cancel(
    jobId: string,
    options?: RequestOptions
  ): Promise<Result<{ jobId: string; status: "canceled" }>> {
    if (!validJobId(jobId)) {
      return invalidInput(this.#config, "Pass a job ID.", ["jobId"]);
    }
    const unsupported = await this.requireFeature(
      "atomicJobCancellation",
      options
    );
    if (unsupported) {
      return unsupported;
    }
    return this.request(
      "POST",
      `/bulk/jobs/${jobId}/cancel`,
      undefined,
      (d) => d.jobId === jobId && d.status === "canceled",
      { ...options, maxRetries: 0 }
    );
  }
  /** Check paused: false for a no-op transition. */
  pause(
    jobId: string,
    options?: RequestOptions
  ): Promise<Result<{ jobId: string; paused: boolean; status: string }>> {
    return this.forJob(jobId, (path) =>
      this.request(
        "POST",
        `${path}/pause`,
        undefined,
        (d) => typeof d.paused === "boolean",
        { ...options, maxRetries: 0 }
      )
    );
  }
  /** Check resumed: false for a no-op transition. */
  resume(
    jobId: string,
    options?: RequestOptions
  ): Promise<Result<{ jobId: string; resumed: boolean; status: string }>> {
    return this.forJob(jobId, (path) =>
      this.request(
        "POST",
        `${path}/resume`,
        undefined,
        (d) => typeof d.resumed === "boolean",
        { ...options, maxRetries: 0 }
      )
    );
  }
  restart(
    jobId: string,
    input: BulkRestartInput,
    options?: RequestOptions
  ): Promise<Result<BulkRestart>> {
    if (
      !(
        input &&
        ["failed_only", "unstick", "full", "from_shard", "from_row"].includes(
          input.mode
        )
      ) ||
      (input.mode === "from_row" &&
        !integerIn(input.startRowIndex, 0, Number.MAX_SAFE_INTEGER)) ||
      (input.mode === "from_shard" &&
        !integerIn(input.startShardIndex, 0, Number.MAX_SAFE_INTEGER))
    ) {
      return Promise.resolve(
        invalidInput(
          this.#config,
          "Pass a restart mode and its required starting position.",
          ["mode"]
        )
      );
    }
    return this.forJob(jobId, (path) =>
      this.request(
        "POST",
        `${path}/restart`,
        input,
        (d) => typeof d.restarted === "boolean",
        { ...options, maxRetries: 0 }
      )
    );
  }
  setPriority(
    jobId: string,
    priority: number,
    options?: RequestOptions
  ): Promise<Result<{ jobId: string; priority: number }>> {
    if (!integerIn(priority, -1000, 1000)) {
      return Promise.resolve(
        invalidInput(this.#config, "Pass a priority between -1000 and 1000.", [
          "priority",
        ])
      );
    }
    return this.forJob(jobId, (path) =>
      this.request(
        "PATCH",
        `${path}/priority`,
        { priority },
        (d) => typeof d.priority === "number",
        { ...options, maxRetries: 0 }
      )
    );
  }
}
export function createBulkClient(options: LeadMagicOptions = {}): BulkClient {
  return new BulkClient(options);
}
