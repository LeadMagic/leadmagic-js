import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import { createClient } from "@leadmagic/sdk";
import { signWebhook } from "@leadmagic/sdk/webhooks";
import { fetchRequestHandler } from "@trpc/server/adapters/fetch";
import { H3 } from "h3";
import { createStaticHandler } from "react-router";
import { receiveCompletion } from "../../vercel/lib/completions";
import { completionHandler } from "../src/webhooks";

const destination =
  "https://leadmagic.io/playground/api/sandbox/v3/companies/search";
const fixture = { company_domain: "example.com", company_name: "Example" };
const nativeFetch = globalThis.fetch;
const fixtureFetch: typeof fetch = async (input, init) => {
  const request = new Request(input, init);
  if (request.url !== destination) {
    assert.equal(new URL(request.url).hostname, "127.0.0.1");
    return nativeFetch(request);
  }
  assert.equal(request.method, "POST");
  assert.deepEqual(await request.json(), { company_domain: "example.com" });
  assert.equal(request.headers.get("x-api-key"), null);
  return Response.json({ companies: [fixture], credits_consumed: 0 });
};

globalThis.fetch = fixtureFetch;
try {
  const client = createClient({ sandbox: true, fetch: fixtureFetch });
  const { expressApp, fastifyApp, honoApp, nestApp, elysiaApp, router } =
    await import("../src/services");
  const { astroGET, svelteKitGET, nuxtHandler, loader } = await import(
    "../src/fullstack"
  );
  const request = () =>
    new Request("http://localhost/company?domain=example.com");
  async function assertResponse(response: Response) {
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { found: true, company: fixture });
  }
  const express = expressApp(client).listen(0, "127.0.0.1");
  try {
    await new Promise<void>((resolve) => express.once("listening", resolve));
    const { port } = express.address() as AddressInfo;
    await assertResponse(
      await fetch(`http://127.0.0.1:${port}/company?domain=example.com`)
    );
  } finally {
    await new Promise<void>((resolve, reject) =>
      express.close((e) => (e ? reject(e) : resolve()))
    );
  }
  const app = fastifyApp(client);
  try {
    const response = await app.inject({
      method: "GET",
      url: "/company?domain=example.com",
    });
    assert.equal(response.statusCode, 200);
    assert.deepEqual(response.json(), { found: true, company: fixture });
  } finally {
    await app.close();
  }
  const nest = await nestApp(client);
  try {
    await nest.listen(0, "127.0.0.1");
    const url = await nest.getUrl();
    await assertResponse(await fetch(`${url}/company?domain=example.com`));
  } finally {
    await nest.close();
  }
  await assertResponse(await honoApp(client).request(request()));
  await assertResponse(await elysiaApp(client).handle(request()));
  await assertResponse(
    await new H3().get("/company", nuxtHandler).fetch(request())
  );
  await assertResponse(await svelteKitGET({ request: request() }));
  await assertResponse(await astroGET({ request: request() }));
  const handler = createStaticHandler([
    { id: "company", path: "/company", loader },
  ]);
  const routeResponse = await handler.queryRoute(request(), {
    routeId: "company",
  });
  assert.ok(routeResponse instanceof Response);
  await assertResponse(routeResponse);
  const trpc = await fetchRequestHandler({
    endpoint: "/trpc",
    router,
    createContext: () => ({ client }),
    req: new Request(
      "http://localhost/trpc/company?input=" +
        encodeURIComponent(JSON.stringify({ domain: "example.com" }))
    ),
  });
  assert.equal(trpc.status, 200);
  assert.deepEqual((await trpc.json()).result.data.body, {
    found: true,
    company: fixture,
  });

  const body = JSON.stringify({ jobId: "example-job", event: "job.completed" });
  const secret = "test-only";
  const signature = await signWebhook(body, secret);
  const saved = new Set<string>();
  const callback = completionHandler(secret, (id, event) => {
    saved.add(`${id}:${event}`);
    return Promise.resolve();
  });
  const delivery = () =>
    new Request("http://localhost/webhook", {
      method: "POST",
      headers: { "x-leadmagic-signature": signature },
      body,
    });
  assert.equal((await callback(delivery())).status, 204);
  assert.equal((await callback(delivery())).status, 204);
  assert.equal(saved.size, 1);
  assert.equal(
    (
      await callback(
        new Request("http://localhost/webhook", { method: "POST", body })
      )
    ).status,
    401
  );
  const webhookConfig = { workspaceId: "example-workspace", secret };
  const effects = new Set<string>();
  const queue = (job: { workspaceId: string; jobId: string }) => {
    effects.add(JSON.stringify(job));
    return Promise.resolve();
  };
  assert.equal(
    (await receiveCompletion(delivery(), webhookConfig, queue)).status,
    204
  );
  assert.equal(
    (await receiveCompletion(delivery(), webhookConfig, queue)).status,
    204
  );
  assert.deepEqual(
    [...effects],
    [JSON.stringify({ workspaceId: "example-workspace", jobId: "example-job" })]
  );
  const completionRoutes = [
    callback,
    (incoming: Request) => receiveCompletion(incoming, webhookConfig, queue),
  ];
  for (const route of completionRoutes) {
    const bytes = new TextEncoder().encode(body);
    const chunked = new Request("http://localhost/webhook", {
      method: "POST",
      headers: { "x-leadmagic-signature": signature },
      body: new ReadableStream({
        start(controller) {
          controller.enqueue(bytes.subarray(0, 10));
          controller.enqueue(bytes.subarray(10));
          controller.close();
        },
      }),
      duplex: "half",
    } as RequestInit);
    // biome-ignore lint/performance/noAwaitInLoops: Verify each handler using a fresh stream.
    assert.equal((await route(chunked)).status, 204);
    const oversize = new Request("http://localhost/webhook", {
      method: "POST",
      headers: {
        "x-leadmagic-signature": signature,
        "content-length": "1048577",
      },
      body,
    });
    assert.equal((await route(oversize)).status, 413);
    assert.equal(oversize.bodyUsed, false);
    const tooManyBytes = new Request("http://localhost/webhook", {
      method: "POST",
      headers: { "x-leadmagic-signature": signature },
      body: new Uint8Array(1024 * 1024 + 1),
    });
    assert.equal((await route(tooManyBytes)).status, 413);
  }
  const invalid = new Request("http://localhost/webhook", {
    method: "POST",
    body,
    headers: { "x-leadmagic-signature": "wrong" },
  });
  assert.equal(
    (await receiveCompletion(invalid, webhookConfig, queue)).status,
    401
  );
  assert.equal(
    (
      await receiveCompletion(delivery(), webhookConfig, () =>
        Promise.reject(new Error("Queue unavailable"))
      )
    ).status,
    503
  );
  console.log(
    "Passed Express, Fastify, NestJS, Hono, Elysia, H3, SvelteKit handler, Astro handler, React Router, tRPC and signed webhook delivery."
  );
} finally {
  globalThis.fetch = nativeFetch;
}
