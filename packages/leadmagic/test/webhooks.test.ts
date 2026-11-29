import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { signWebhook, verifyWebhook } from "../src/webhooks";

const secret = "whsec_test_123";
const body = JSON.stringify({
  jobId: "6b09a269-0002-4000-8d74-de3a0fe9da1d",
  event: "job.completed",
  timestamp: "2026-11-27T15:32:02.200Z",
  summary: { status: "completed", totalRows: 2 },
});
// What the worker does: hex HMAC-SHA256 of the raw body, keyed with the trimmed secret.
const signature = createHmac("sha256", secret).update(body).digest("hex");

describe("webhooks", () => {
  it("signs the way the worker does", async () => {
    expect(await signWebhook(body, ` ${secret} `)).toBe(signature);
  });

  it("returns the body for a valid signature, from Headers or Node headers", async () => {
    const fromHeaders = await verifyWebhook({
      body,
      secret,
      headers: new Headers({ "X-LeadMagic-Signature": signature }),
    });
    expect(fromHeaders).toMatchObject({ event: "job.completed" });
    const fromNode = await verifyWebhook({
      body: new TextEncoder().encode(body),
      secret,
      headers: { "x-leadmagic-signature": [signature] },
    });
    expect(fromNode).toMatchObject({
      jobId: "6b09a269-0002-4000-8d74-de3a0fe9da1d",
    });
  });

  it("reads a batch client webhook, signed with a sha256= prefix", async () => {
    const batchBody = JSON.stringify({ batchId: "b_1", status: "succeeded" });
    const sig = createHmac("sha256", secret).update(batchBody).digest("hex");
    const event = await verifyWebhook({
      body: batchBody,
      secret,
      headers: { "x-leadmagic-signature": `sha256=${sig}` },
    });
    expect(event).toMatchObject({ batchId: "b_1", status: "succeeded" });
  });

  it("verifies and parses the original byte view, including a Node Buffer", async () => {
    const original = Buffer.from(body);
    const verification = verifyWebhook({
      body: original,
      secret,
      headers: { "x-leadmagic-signature": signature },
    });
    original.fill(0);
    expect(await verification).toMatchObject({ event: "job.completed" });
  });

  it.each([
    { jobId: "", event: "job.completed" },
    { jobId: "first", batchId: "second", event: "job.completed" },
    { batchId: "batch", status: null },
    { jobId: "job", event: "unknown" },
  ])("rejects a signed, malformed event envelope", async (payload) => {
    const raw = JSON.stringify(payload);
    expect(
      await verifyWebhook({
        body: raw,
        secret,
        headers: { "x-leadmagic-signature": await signWebhook(raw, secret) },
      })
    ).toBeNull();
  });

  it.each([
    ["a changed body", { body: body.replace("completed", "failed") }],
    ["the wrong secret", { secret: "other" }],
    ["no signature", { headers: {} }],
    [
      "multiple signature values",
      { headers: { "x-leadmagic-signature": [signature, signature] } },
    ],
    [
      "multiple signature names",
      {
        headers: {
          "x-leadmagic-signature": signature,
          "X-LeadMagic-Signature": signature,
        },
      },
    ],
    ["a malformed signature", { headers: { "x-leadmagic-signature": "abc" } }],
    ["an empty secret", { secret: " " }],
  ])("rejects %s", async (_name, change) => {
    const result = await verifyWebhook({
      body,
      secret,
      headers: { "x-leadmagic-signature": signature },
      ...change,
    });
    expect(result).toBeNull();
  });
});
