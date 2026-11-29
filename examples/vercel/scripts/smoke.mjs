import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";

const origin = new URL(process.argv[2] ?? "http://localhost:3334");
const api = new URL("/api/sandbox", origin);
const cases = [
  [
    "email_validation",
    { email: "ada@example.com" },
    { email: "ada@example.com" },
    "verdict",
  ],
  [
    "email_finder",
    { fullName: "Ada Example", domain: "example.com" },
    { full_name: "Ada Example", domain: "example.com" },
    "email",
  ],
  [
    "company_finder",
    { domain: "example.com" },
    { company_domain: "example.com" },
    "company",
  ],
  [
    "company_funding",
    { domain: "example.com" },
    { company_domain: "example.com" },
    "funding",
  ],
];

async function post(body, status) {
  const response = await fetch(api, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(25_000),
  });
  const result = await response.json();
  assert.equal(response.status, status, JSON.stringify(result));
  assert.equal(result.meta.sandbox, true);
  return result;
}

async function lifecycle([product, input, row, resultField]) {
  const lookup = await post({ product, action: "lookup", input }, 200);
  assert.ok(Object.hasOwn(lookup.data, resultField), `${product} lookup shape`);
  assert.equal(lookup.meta.credits.consumed, 0);
  const preview = await post({ product, action: "preview", rows: [row] }, 200);
  assert.ok(
    Array.isArray(preview.data.previewRows) ||
      (preview.data.source === "local" && Array.isArray(preview.data.rows))
  );
  const accepted = await post({ product, action: "submit", rows: [row] }, 202);
  const statusUrl = new URL(api);
  statusUrl.searchParams.set("jobId", accepted.data.jobId);
  const deadline = Date.now() + 90_000;
  let state = "queued";
  while (Date.now() < deadline) {
    // biome-ignore lint/performance/noAwaitInLoops: Poll only this job until a terminal state.
    const response = await fetch(statusUrl, {
      signal: AbortSignal.timeout(15_000),
    });
    assert.equal(response.status, 200);
    const result = await response.json();
    assert.equal(result.meta.sandbox, true);
    assert.equal(result.data.jobId, accepted.data.jobId);
    state = result.data.status;
    if (["completed", "failed", "canceled"].includes(state)) {
      break;
    }
    await delay(2000);
  }
  assert.equal(state, "completed");
  statusUrl.searchParams.set("format", "csv");
  const download = await fetch(statusUrl, {
    signal: AbortSignal.timeout(15_000),
  });
  assert.equal(download.status, 200);
  assert.ok(download.headers.get("content-type")?.includes("text/csv"));
  const csv = await download.text();
  assert.ok(csv.includes("row_index"));
  assert.ok(csv.trim().split("\n").length >= 2);
  console.log(
    `${product}: lookup, preview (${preview.data.source ?? "upstream"}), submit, completed job, streamed CSV`
  );
}

const denied = await fetch(new URL("/api/operator?jobId=example", origin));
assert.ok(
  [401, 404].includes(denied.status),
  "The operator API should require authorization."
);
await Promise.all(cases.map(lifecycle));
