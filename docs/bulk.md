# Bulk Queue

A bulk job runs one product against a dataset. The service continues processing after your application exits. Configure `createBulkClient` on the server exactly as you would `createClient`.

```ts
import { createBulkClient } from "@leadmagic/sdk/bulk";

const bulk = createBulkClient({ sandbox: true });
const request = {
  product: "email_validation" as const,
  fileName: `verification-${crypto.randomUUID()}.csv`,
  rows: [{ email: "ada@example.com" }, { email: "grace@example.com" }],
};

const job = await bulk.submit(request);
if (job.error) throw job.error;
const { jobId } = job.data; // Persist with your workspace and submission reference.
const status = await bulk.get(jobId);
if (status.error) throw status.error;
console.log(jobId, status.data.status);
```

### Inputs and validation

Use `email_validation`, `email_finder`, `company_finder` or `company_funding`. The alias `company_search` is also accepted for firmographics. A lookup uses camelCase options. Bulk row keys follow the worker's wire contract, such as `full_name`, `profile_url`, `company_domain` and `company_name`. Map custom CSV column names with `inputMapping` or a preset.

Choose one source per job: a `rows` array, inline `csv`, or an HTTPS `fileUrl` for CSV, JSON or JSONL. Use `upload({ product, file })` for a multipart upload. Use `capabilities()` to read current source and inline limits. Large files should go directly to storage or LeadMagic through your server-side upload workflow. Avoid passing a large file through a size-limited serverless route.

Call `bulk.validate(request)` to read the mapped preview and warnings before submission. A preview runs independently of submission. Integrations should handle an unavailable or incomplete preview explicitly.

### Submitting once and recovering

Persist a unique `fileName`, product and local submission record before the first call. Save the returned job ID as soon as the service acknowledges the request. If the connection drops before you receive the ID, the server may still be processing the job. Submits and uploads make a single attempt. An ambiguous acknowledgement returns `submission_uncertain`. Use `bulk.list({ product })`, page through recent jobs, and match the unique file name within the correct workspace before deciding whether to submit again.

Pass a saved key as the second argument to submit or upload, e.g. `bulk.submit(request, { idempotencyKey })`, to request server-side deduplication. The SDK checks for the `idempotentJobSubmissions` capability before sending the job. Older gateways return `unsupported_feature`. Retain the original key and identical input for a retry. Keys accept 1–200 visible ASCII characters without spaces. The companion worker retains accepted receipts for seven days. HTTP 409 with `idempotency_in_progress` can include `error.jobId` for recovery. A 409 with `idempotency_key_mismatch` means the key was previously used with different input.

For a background process, `wait(jobId, { signal, timeoutMs })` waits for a terminal state. For a web application, return HTTP 202 with the ID and fetch progress in a later request. `stream(jobId)` yields progress events. After a stream disconnect, call `get(jobId)` or resume polling. A timeout or an aborted local wait leaves the server job running. Retrieve actual job spend from `total_credits_consumed`.

### Results and control

```ts
for await (const row of bulk.resultsAll(jobId, { pageSize: 100 })) {
  console.log(row.row_index, row.status);
}

const csv = await bulk.download(jobId);
if (csv.error) throw csv.error;
return new Response(csv.data, {
  headers: { "content-type": "text/csv", "cache-control": "no-store" },
});
```

Use `results()` for one page, `errors()` for failed rows and `events()` for job events. Preserve the row index for joins. The async iterators throw on a failed page or stream. Ordinary methods return `{ data, error, meta }`. Cancel or consume a CSV or SSE stream when you finish reading it.

Use `pause`, `resume`, `setPriority` and `restart` only for jobs your application owns. A refused transition can return a false action flag. Restarting completed rows may run billable work again. `cancel(jobId)` requires the server to advertise atomic cancellation. Older gateways return `unsupported_feature`.

### Webhooks

Pass a public HTTPS callback URL and a server-generated secret in `callback`. Keep job tokens, signed URLs and signing secrets on the server. Verify the original request bytes before using a callback. The verifier returns null for an invalid signature or payload.

```ts
import { verifyWebhook } from "@leadmagic/sdk/webhooks";

const event = await verifyWebhook({
  body: await request.arrayBuffer(),
  headers: request.headers,
  secret: signingSecret,
});
if (!event || !("jobId" in event)) return new Response(null, { status: 401 });
```

Look up the stored job and workspace. Deduplicate deliveries by job and event in durable storage before updating downstream state. Use paginated results for the entire dataset. [Bulk API reference](https://leadmagic.io/docs/api-reference/bulk-jobs-submit)
