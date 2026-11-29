import { describe, expect, expectTypeOf, it } from "vitest";
import type {
  BulkJobId,
  BulkProductOutputs,
  BulkStreamMessage,
} from "../src/bulk";
import { createBulkClient } from "../src/bulk";
import { mockFetch } from "./helpers";

const jobId = "job-abc";
const accepted = { jobId, status: "uploaded", totalRows: 1 };
const makeClient = (fetch: typeof globalThis.fetch) =>
  createBulkClient({ apiKey: "test_key", fetch });
describe("bulk queue", () => {
  it("keeps server credentials out of a serialized client", () => {
    const client = createBulkClient({
      apiKey: "fixture_key",
      headers: { authorization: "fixture_header" },
    });
    expect(JSON.stringify(client)).toBe("{}");
  });

  it("requires the requested snapshot ID and credential-free remote URLs", async () => {
    const mock = mockFetch({
      body: { job_id: "different-job", status: "running" },
    });
    const client = makeClient(mock.fetch);
    expect((await client.get(jobId)).error?.code).toBe("unexpected_response");
    const input = {
      product: "company_finder" as const,
      rows: [{ company_domain: "example.com" }],
    };
    const url = "https://reader@example.com/input.csv";
    expect(
      (await client.validate({ ...input, callback: { url } })).error?.code
    ).toBe("invalid_input");
    expect(
      (await client.submit({ product: input.product, fileUrl: url })).error
        ?.code
    ).toBe("invalid_input");
    expect(mock.calls).toHaveLength(1);
  });

  it("discards other jobs' frames, preserves mixed line endings and bounds an unfinished frame", async () => {
    const frame = (id: string) =>
      `data: ${JSON.stringify({ job_id: id, status: "completed", total_rows: 1 })}`;
    const chunks = [`${frame("other")}\r`, "\n\n", `${frame(jobId)}\r`, "\r"];
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        for (const chunk of chunks) {
          controller.enqueue(new TextEncoder().encode(chunk));
        }
        controller.close();
      },
    });
    const mock = mockFetch(() => new Response(stream));
    const messages: BulkStreamMessage[] = [];
    for await (const message of makeClient(mock.fetch).stream(jobId)) {
      messages.push(message);
    }
    expect(messages).toHaveLength(1);
    expect(messages[0]).toMatchObject({ type: "progress", jobId });
    let cancelled = false;
    const overLimit = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new Uint8Array(2 * 1024 * 1024 + 1).fill(65));
      },
      cancel() {
        cancelled = true;
      },
    });
    const bigMock = mockFetch(() => new Response(overLimit));
    await expect(
      makeClient(bigMock.fetch).stream(jobId).next()
    ).rejects.toThrow(/2 MiB/u);
    expect(cancelled).toBe(true);
  });

  it.each([
    { product: "email_validation", rows: [{ email: "person@example.com" }] },
    {
      product: "email_finder",
      rows: [{ profile_url: "https://example.com/in/person" }],
    },
    { product: "company_finder", rows: [{ company_domain: "example.com" }] },
    { product: "company_search", rows: [{ company_domain: "example.com" }] },
    { product: "company_funding", rows: [{ company_name: "Example" }] },
  ] as const)(
    "submits $product once with the public worker key",
    async ({ product, rows }) => {
      const mock = mockFetch({ status: 202, body: { ...accepted, product } });
      const body = { product, rows: [...rows], fileName: "run-unique" };
      const result = await makeClient(mock.fetch).submit(body);
      expect(result.data?.jobId).toBe(jobId);
      expect(mock.calls[0]).toMatchObject({
        method: "POST",
        url: "https://api.leadmagic.io/bulk/submit",
        body,
        headers: { "x-api-key": "test_key" },
      });
    }
  );
  it("carries the funding output type from the job handle into paged results", async () => {
    const mock = mockFetch(
      { body: { ...accepted, product: "company_funding" } },
      {
        body: {
          rows: [{ row_index: 0, lm_output: { fundingHistory: [] } }],
          offset: 0,
          limit: 200,
        },
      }
    );
    const bulk = makeClient(mock.fetch);
    const sub = await bulk.submit({
      product: "company_funding",
      rows: [{ domain: "example.com" }],
    });
    if (sub.error) {
      throw sub.error;
    }
    expectTypeOf(sub.data.jobId).toEqualTypeOf<BulkJobId<"company_funding">>();
    const result = await bulk.results(sub.data.jobId);
    expectTypeOf(result.data?.rows[0]?.lm_output).toEqualTypeOf<
      BulkProductOutputs["company_funding"] | null | undefined
    >();
    expect(result.data?.rows[0]?.lm_output?.fundingHistory).toEqual([]);
    const check = () =>
      // @ts-expect-error requires an email or an explicit input mapping
      bulk.submit({
        product: "email_validation",
        rows: [{ company_name: "Example" }],
      });
    expect(typeof check).toBe("function");
  });
  it("accepts mapped rows, CSV and a remote file URL", async () => {
    const mock = mockFetch(
      { body: { headers: ["Work Email"], previewRows: [], warnings: [] } },
      { body: { ...accepted, product: "email_validation" } }
    );
    const bulk = makeClient(mock.fetch);
    await bulk.validate({
      product: "email_validation",
      rows: [{ "Work Email": "a@ex.com" }],
      inputMapping: { email: { source: "column", column: "Work Email" } },
    });
    await bulk.submit({ product: "email_validation", csv: "email\na@ex.com" });
    await bulk.submit({
      product: "email_validation",
      fileUrl: "https://example.com/job.json",
      format: "json",
    });
    expect(mock.calls.map((c) => new URL(c.url).pathname)).toEqual([
      "/bulk/validate",
      "/bulk/submit",
      "/bulk/submit",
    ]);
  });
  it("uploads multipart data with a filename and metadata", async () => {
    let payload: FormData | null = null;
    let headers: Headers | undefined;
    function capture(
      _input: RequestInfo | URL,
      init?: RequestInit
    ): Promise<Response> {
      payload = init?.body as FormData;
      headers = new Headers(init?.headers);
      return Promise.resolve(Response.json(accepted, { status: 202 }));
    }
    const result = await makeClient(capture).upload({
      product: "company_finder",
      file: new Blob(["domain\nexample.com"]),
      fileName: "acme.csv",
    });
    expect(result.error).toBeNull();
    const data = payload as FormData | null;
    expect((data?.get("file") as File | undefined)?.name).toBe("acme.csv");
    expect(JSON.parse(String(data?.get("metadata")))).toEqual({
      product: "company_finder",
      fileName: "acme.csv",
    });
    expect(headers?.has("content-type")).toBe(false);
  });
  it("never replays an ambiguous submission or restart even with caller retries", async () => {
    const mock = mockFetch(new Error("lost response"));
    const bulk = makeClient(mock.fetch);
    const result = await bulk.submit(
      { product: "email_validation", rows: [{ email: "a@b.com" }] },
      { maxRetries: 8 }
    );
    expect(result.error?.code).toBe("submission_uncertain");
    expect(result.error?.retryable).toBe(false);
    expect(
      (await bulk.restart(jobId, { mode: "failed_only" }, { maxRetries: 8 }))
        .error?.code
    ).toBe("network_error");
    expect(mock.calls).toHaveLength(2);
  });
  it("sends the explicit idempotency header only to a capable queue", async () => {
    const mock = mockFetch(
      { body: { limits: {}, features: {} } },
      { body: { limits: {}, features: { idempotentJobSubmissions: true } } },
      { body: accepted },
      { body: { limits: {}, features: { idempotentJobSubmissions: true } } },
      { status: 409, body: { code: "idempotency_key_mismatch" } }
    );
    const client = makeClient(mock.fetch);
    const options = { idempotencyKey: "submission-1" };
    const input = {
      product: "email_validation" as const,
      rows: [{ email: "ada@example.com" }],
    };
    expect((await client.submit(input, options)).error?.code).toBe(
      "unsupported_feature"
    );
    expect((await client.submit(input, options)).data?.jobId).toBe(jobId);
    expect(
      (
        await client.upload(
          {
            product: input.product,
            file: new Blob(["email\nada@example.com"]),
          },
          options
        )
      ).error?.status
    ).toBe(409);
    expect(mock.calls.map((call) => call.headers["idempotency-key"])).toEqual([
      undefined,
      undefined,
      "submission-1",
      undefined,
      "submission-1",
    ]);
  });

  it("recovers a pending submission ID and rejects invalid keys before posting", async () => {
    const mock = mockFetch(
      { body: { limits: {}, features: { idempotentJobSubmissions: true } } },
      {
        status: 409,
        body: {
          code: "idempotency_in_progress",
          context: { jobId },
        },
      }
    );
    const client = makeClient(mock.fetch);
    const input = {
      product: "email_validation" as const,
      rows: [{ email: "ada@example.com" }],
    };
    expect(
      (await client.submit(input, { idempotencyKey: "bad key" })).error?.code
    ).toBe("invalid_input");
    expect(
      (await client.submit(input, { idempotencyKey: "submission-1" })).error
        ?.jobId
    ).toBe(jobId);
    expect(mock.calls).toHaveLength(2);
  });

  it("preserves request IDs on uncertain server failures and returns explicit client errors", async () => {
    const bulk = makeClient(
      mockFetch(
        {
          status: 503,
          headers: { "x-request-id": "req_submit_unconfirmed" },
          body: { code: "service_unavailable" },
        },
        { status: 402, body: { code: "insufficient_credits" } }
      ).fetch
    );
    const input = {
      product: "email_validation",
      rows: [{ email: "a@b.com" }],
    } as const;
    const first = await bulk.submit({ ...input, rows: [...input.rows] });
    expect(first.error).toMatchObject({
      code: "submission_uncertain",
      retryable: false,
      requestId: "req_submit_unconfirmed",
      status: 503,
    });
    const next = await bulk.submit({ ...input, rows: [...input.rows] });
    expect(next.error?.code).toBe("insufficient_credits");
  });
  it("validates inputs before making a request", async () => {
    const mock = mockFetch();
    const bulk = makeClient(mock.fetch);
    expect(
      (await bulk.submit({ product: "email_validation", rows: [] })).error?.code
    ).toBe("invalid_input");
    expect((await bulk.get("..")).error?.code).toBe("invalid_input");
    expect((await bulk.setPriority(jobId, 1001)).error?.code).toBe(
      "invalid_input"
    );
    expect((await bulk.list({ limit: 201 })).error?.code).toBe("invalid_input");
    expect(
      (
        await bulk.submit({
          product: "company_funding",
          fileUrl: "http://example.com",
        })
      ).error?.code
    ).toBe("invalid_input");
    expect(mock.calls).toHaveLength(0);
  });
  it("does not turn a malformed successful response into a queue job", async () => {
    const mock = mockFetch({ body: { message: "OK" } });
    const result = await makeClient(mock.fetch).submit({
      product: "email_validation",
      rows: [{ email: "a@b.com" }],
    });
    expect(result.error?.code).toBe("submission_uncertain");
    expect(result.error?.reason).toBe("unexpected_response");
  });
  it("polls to a terminal state, preserves failed jobs, and streams CSV", async () => {
    const mock = mockFetch(
      { body: { job_id: jobId, status: "running", processed_items: 0 } },
      { body: { job_id: jobId, status: "failed", processed_items: 1 } },
      () =>
        new Response("row_index,status\n0,failed", {
          headers: { "content-type": "text/csv" },
        })
    );
    const bulk = makeClient(mock.fetch);
    const progress: string[] = [];
    const done = await bulk.wait(jobId, {
      pollIntervalMs: 1,
      timeoutMs: 2000,
      onProgress: (j) => progress.push(j.status),
    });
    expect(done.data?.status).toBe("failed");
    expect(progress).toEqual(["running", "failed"]);
    const csv = await bulk.download(jobId);
    expect(await new Response(csv.data).text()).toContain("0,failed");
    expect(mock.calls.at(-1)?.headers.accept).toBe("text/csv");
  });
  it("uses one deadline for polling and allows recovery by listing jobs", async () => {
    const mock = mockFetch(
      { body: { job_id: jobId, status: "running" } },
      {
        body: {
          jobs: [{ job_id: jobId, status: "running", file_name: "run-id" }],
        },
      }
    );
    const bulk = makeClient(mock.fetch);
    const result = await bulk.wait(jobId, {
      pollIntervalMs: 500,
      timeoutMs: 15,
    });
    expect(result.error?.code).toBe("timeout");
    expect(mock.calls).toHaveLength(1);
    const recovery = await bulk.list({ product: "email_finder" });
    expect(
      recovery.data?.jobs.find((j) => j.file_name === "run-id")?.job_id
    ).toBe(jobId);
  });
  it("paginates results from the chosen offset without over-reading", async () => {
    const mock = mockFetch(
      {
        body: {
          rows: [{ row_index: 2 }, { row_index: 3 }],
          offset: 2,
          limit: 2,
        },
      },
      { body: { rows: [{ row_index: 4 }], offset: 4, limit: 1 } }
    );
    const result: number[] = [];
    for await (const row of makeClient(mock.fetch).resultsAll(jobId, {
      pageSize: 2,
      offset: 2,
      maxItems: 3,
      status: "failed",
    })) {
      result.push(row.row_index);
    }
    expect(result).toEqual([2, 3, 4]);
    expect(
      mock.calls.map((c) => new URL(c.url).searchParams.get("offset"))
    ).toEqual(["2", "4"]);
    expect(mock.calls[1]?.url).toContain("limit=1");
  });
  it("cancels through the atomic endpoint only when supported", async () => {
    const mock = mockFetch(
      { body: { limits: {}, features: {} } },
      { body: { limits: {}, features: { atomicJobCancellation: true } } },
      { body: { jobId, status: "canceled" } }
    );
    const bulk = makeClient(mock.fetch);
    expect((await bulk.cancel(jobId)).error?.code).toBe("unsupported_feature");
    expect(mock.calls).toHaveLength(1);
    expect((await bulk.cancel(jobId)).data?.status).toBe("canceled");
    expect(mock.calls.at(-1)?.url).toMatch(/\/cancel$/u);
  });
  it("accepts no-op pause/resume and reads control responses", async () => {
    const mock = mockFetch(
      { body: { jobId, paused: false, status: "paused" } },
      { body: { jobId, resumed: false, status: "running" } },
      { body: { jobId, priority: 5 } },
      { body: { jobId, mode: "from_row", restarted: true } }
    );
    const bulk = makeClient(mock.fetch);
    expect((await bulk.pause(jobId)).data?.paused).toBe(false);
    expect((await bulk.resume(jobId)).data?.resumed).toBe(false);
    expect((await bulk.setPriority(jobId, 5)).data?.priority).toBe(5);
    expect(
      (await bulk.restart(jobId, { mode: "from_row", startRowIndex: 2 })).data
        ?.restarted
    ).toBe(true);
    expect(mock.calls.map((c) => c.method)).toEqual([
      "POST",
      "POST",
      "PATCH",
      "POST",
    ]);
  });
  it("reads SSE frames and closes the response when the job finishes", async () => {
    const data =
      "event: ready\r\ndata: {}\r\n\r\nevent: progress\ndata: " +
      JSON.stringify({
        job_id: jobId,
        status: "completed",
        total_rows: 1,
        processed_items: 1,
      }) +
      "\n\n";
    const mock = mockFetch(
      () =>
        new Response(data, { headers: { "content-type": "text/event-stream" } })
    );
    const seen: string[] = [];
    for await (const message of makeClient(mock.fetch).stream(jobId)) {
      seen.push(message.type);
    }
    expect(seen).toEqual(["ready", "progress"]);
    expect(mock.calls[0]?.headers.accept).toBe("text/event-stream");
  });
  it.each([
    ["event: end\ndata: {}\n\n", "ended"],
    ['event: kill\ndata: {"reason":"budget_exceeded"}\n\n', "budget_exceeded"],
    [
      `data: {"job_id":"${jobId}","status":"completed","total_rows":1}\n`,
      "ended",
    ],
  ])("handles the final stream frame %j", async (frame, reason) => {
    const mock = mockFetch(
      () => new Response(`event: ready\ndata: {}\n\n${frame}`)
    );
    const messages: BulkStreamMessage[] = [];
    for await (const message of makeClient(mock.fetch).stream(jobId)) {
      messages.push(message);
    }
    expect(messages).toEqual([
      { type: "ready", jobId },
      { type: "closed", jobId, reason },
    ]);
  });
});

describe.skipIf(!process.env.LEADMAGIC_CONTRACT)("public Sandbox queue", () => {
  const bulk = createBulkClient({
    sandbox: true,
    timeoutMs: 20_000,
    maxRetries: 0,
  });
  const company = {
    rows: [{ company_domain: "example.com" }],
    output: { companyName: expect.any(String) },
    csvField: "companyName",
  } as const;
  const products = [
    {
      product: "email_validation",
      rows: [{ email: "ada@example.com" }],
      output: { email_status: expect.any(String) },
      csvField: "email_status",
    },
    {
      product: "email_finder",
      rows: [{ full_name: "Ada Example", domain: "example.com" }],
      output: {
        domain: expect.any(String),
        email: expect.any(String),
        status: expect.any(String),
      },
      csvField: "domain",
    },
    { product: "company_finder", ...company },
    { product: "company_search", ...company },
    {
      product: "company_funding",
      rows: [{ company_domain: "example.com" }],
      output: {
        basicInfo: expect.any(Object),
        financialInfo: expect.any(Object),
      },
      csvField: "financialInfo",
    },
  ] as const;

  it("exposes the Sandbox bulk limits and supported features", async () => {
    const { data, error } = await bulk.capabilities();
    expect(error).toBeNull();
    expect(data?.limits.maxInlineRows).toBeGreaterThan(0);
    expect(data?.limits.maxSourceBytes).toBeGreaterThan(0);
    expect(data?.features).toEqual(expect.any(Object));
  }, 25_000);

  it.each(products)(
    "previews a $product row before submission",
    async ({ product, rows }) => {
      const { data, error } = await bulk.validate({ product, rows: [...rows] });
      expect(error).toBeNull();
      expect(data?.totalRows).toBe(1);
      expect(data?.headers).toEqual(
        expect.arrayContaining(Object.keys(rows[0]))
      );
      expect(data?.previewRows).toEqual([expect.objectContaining(rows[0])]);
    },
    25_000
  );

  it.each(products)(
    "returns $product job metadata, results and CSV after submission",
    async ({ product, rows, output, csvField }) => {
      const submitted = await bulk.submit({ product, rows: [...rows] });
      if (submitted.error) {
        throw submitted.error;
      }
      const id = submitted.data.jobId;
      expect(submitted.data.product).toBe(product);
      const done = await bulk.wait(id, {
        timeoutMs: 30_000,
        pollIntervalMs: 1000,
      });
      expect(done.error).toBeNull();
      expect(done.data).toMatchObject({
        job_id: id,
        status: "completed",
        total_rows: 1,
        succeeded_items: 1,
      });
      const persistedProduct = done.data?.products;
      if (product === "company_search" || product === "company_finder") {
        expect([["company_finder"], ["company_search"]]).toContainEqual(
          persistedProduct
        );
      } else {
        expect(persistedProduct).toEqual([product]);
      }
      const result = await bulk.results(id);
      expect(result.error).toBeNull();
      expect(result.data?.rows).toMatchObject([
        { row_index: 0, lm_output: output },
      ]);
      const csv = await bulk.download(id);
      if (csv.error) {
        throw csv.error;
      }
      const [header, record] = (await new Response(csv.data).text())
        .trim()
        .split(/\r?\n/u);
      expect(header?.split(",")).toEqual(
        expect.arrayContaining(["row_index", "status", `output.${csvField}`])
      );
      expect(record).toBeTruthy();
    },
    60_000
  );
});
