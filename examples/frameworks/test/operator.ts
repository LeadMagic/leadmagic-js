import assert from "node:assert/strict";
import { handle } from "../../vercel/lib/server";

// Run in a separate process with the same server-only imports as a Next.js route.
const token = "fixture-operator";
const apiKey = "fixture-api-key";
const job = "fixture-job";
const privateValue = "fixture-private-data";
const originalFetch = globalThis.fetch;
delete process.env.LEADMAGIC_OPERATOR_TOKEN;
delete process.env.LEADMAGIC_CONNECTOR_UID;
delete process.env.LEADMAGIC_WEBHOOK_URL;
delete process.env.LEADMAGIC_WEBHOOK_SECRET;
delete process.env.LEADMAGIC_WORKSPACE_ID;
process.env.LEADMAGIC_API_KEY = apiKey;
process.env.LEADMAGIC_JOB_SECRET = "fixture-receipts";

const input = {
  product: "email_validation",
  rows: [{ email: "ada@example.com" }],
};
function post(action: string, authorization = token) {
  return new Request("http://localhost/api/operator", {
    method: "POST",
    headers: {
      authorization: `Bearer ${authorization}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({ action, ...input }),
  });
}
function read(jobId: string, receipt: string) {
  return new Request(`http://localhost/api/operator?jobId=${jobId}`, {
    headers: {
      authorization: `Bearer ${token}`,
      "x-leadmagic-job-receipt": receipt,
    },
  });
}

let fetches = 0;
globalThis.fetch = (url, init) => {
  const request = new Request(url, init);
  fetches += 1;
  const endpoint = new URL(request.url);
  if (endpoint.origin === "https://leadmagic.io") {
    assert.equal(request.headers.get("x-api-key"), null);
    assert.equal(request.headers.get("authorization"), null);
    assert.equal(endpoint.pathname, "/playground/api/sandbox/bulk/submit");
    return Promise.resolve(
      Response.json({ jobId: job, status: "queued", privateValue })
    );
  }
  assert.equal(endpoint.origin, "https://api.leadmagic.io");
  assert.equal(request.headers.get("x-api-key"), apiKey);
  switch (endpoint.pathname) {
    case "/bulk/submit":
      return Promise.resolve(
        Response.json({ jobId: job, status: "queued", privateValue })
      );
    case "/bulk/validate":
      return Promise.resolve(
        Response.json({
          headers: ["email"],
          previewRows: input.rows,
          totalRows: 1,
          warnings: [],
          privateValue,
        })
      );
    case `/bulk/jobs/${job}`:
      return Promise.resolve(
        Response.json({
          job_id: job,
          status: "completed",
          links: { downloadUrl: privateValue },
          callback: { secret: privateValue },
        })
      );
    default:
      return Promise.resolve(
        Response.json(
          { code: "invalid_parameter", message: privateValue },
          { status: 422 }
        )
      );
  }
};

try {
  assert.equal((await handle(post("submit"), "operator")).status, 404);
  process.env.LEADMAGIC_OPERATOR_TOKEN = token;
  assert.equal(
    (await handle(post("submit", "wrong-credential"), "operator")).status,
    401
  );
  assert.equal(
    (await handle(read(job, "wrong-receipt"), "operator")).status,
    403
  );
  const tooLarge = new Request("http://localhost/api/operator", {
    method: "POST",
    headers: {
      authorization: `Bearer ${token}`,
      "content-type": "application/json",
    },
    body: new Uint8Array(16 * 1024 + 1),
  });
  assert.equal((await handle(tooLarge, "operator")).status, 413);
  assert.equal(fetches, 0);
  const accepted = await handle(post("submit"), "operator");
  assert.equal(accepted.status, 202);
  const submission = await accepted.json();
  assert.equal(submission.data.jobId, job);
  assert.equal(typeof submission.data.receipt, "string");
  assert.deepEqual(Object.keys(submission.data).sort(), ["jobId", "receipt"]);

  const status = await handle(read(job, submission.data.receipt), "operator");
  assert.equal(status.status, 200);
  assert.deepEqual((await status.json()).data, {
    status: "completed",
    jobId: job,
  });
  assert.equal(
    (await handle(read("another-job", submission.data.receipt), "operator"))
      .status,
    403
  );
  const preview = await handle(post("preview"), "operator");
  assert.equal(preview.status, 200);
  assert.ok(!(await preview.text()).includes(privateValue));

  const sandbox = await handle(post("submit"), "sandbox");
  assert.equal(sandbox.status, 202);
  assert.deepEqual((await sandbox.json()).data, { jobId: job });
  const lookup = new Request("http://localhost/api/operator", {
    method: "POST",
    headers: {
      authorization: `Bearer ${token}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({
      action: "lookup",
      product: "email_validation",
      input: input.rows[0],
    }),
  });
  const failure = await handle(lookup, "operator");
  assert.equal(failure.status, 422);
  const error = await failure.json();
  assert.equal(error.code, "invalid_parameter");
  assert.ok(!JSON.stringify(error).includes(privateValue));
  console.log(
    "Verified operator authorization, per-job receipts, bounded input and credential-free sandbox requests."
  );
} finally {
  globalThis.fetch = originalFetch;
}
