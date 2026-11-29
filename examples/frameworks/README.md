# Framework and Vercel recipes

These server examples share one company lookup and a keyless Sandbox client. Run them on Node 24 from the repository root.

```sh
pnpm install --frozen-lockfile
pnpm --filter @leadmagic/sdk build
pnpm --filter leadmagic-framework-examples typecheck
pnpm --filter leadmagic-framework-examples smoke
```

| Integration                                           | Entry                                      | What to wire                                                                                                                                                                                                                                                                                             |
| ----------------------------------------------------- | ------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Express, Fastify, Hono, Elysia                        | [services.ts](src/services.ts)             | Mount the company route on your server. Hono uses Fetch and runs on Workers or Node. The Elysia example exercises its Fetch handler.                                                                                                                                                                     |
| NestJS                                                | [services.ts](src/services.ts)             | The app obtains its workspace client from a Nest provider.                                                                                                                                                                                                                                               |
| tRPC                                                  | [services.ts](src/services.ts)             | Supply the authorized client through the request context.                                                                                                                                                                                                                                                |
| SvelteKit, Astro, React Router, Nuxt/Nitro with H3 v2 | [fullstack.ts](src/fullstack.ts)           | Export the corresponding handler from the framework’s server route. Use server-rendered output for the Astro endpoint.                                                                                                                                                                                   |
| TanStack Start                                        | [tanstack-start.ts](src/tanstack-start.ts) | Call the server function from a Start app using its normal build plugin.                                                                                                                                                                                                                                 |
| Signed webhook                                        | [webhooks.ts](src/webhooks.ts)             | Pass the raw request and have `applyOnce` commit the workspace, job, event and its effect in one transaction.                                                                                                                                                                                            |
| Vercel AI SDK                                         | [ai-tools.ts](src/ai-tools.ts)             | Pass `sandboxTools()` as the tools option of an AI SDK request, or inject the authorized user’s clients and workspace-scoped storage into `leadMagicTools`. Bulk submission uses AI SDK approval. Preserve the initial submission receipt if the server response was lost.                               |
| Vercel Workflow                                       | [workflow.ts](src/workflow.ts)             | Configure `withWorkflow` in the host app and `start(followLeadMagicJob, [jobId])` from `workflow/api` after the job ID has been saved. Each read is a retryable step. Durable sleeps separate status reads.                                                                                              |
| Vercel Queues                                         | [queues.ts](src/queues.ts)                 | The [webhook producer](../vercel/lib/completions.ts) enqueues the workspace and job IDs. Export `POST = makeQueueConsumer(clientForJob, upsertSummary)` from the consumer route. Resolve the stored workspace/job association before loading its client. Upsert by both IDs because delivery can repeat. |

The smoke suite exercises the frameworks' HTTP or handler entry points with a local transport fixture. It checks signed callback delivery, repeated notifications, rejection of invalid signatures and a retryable response when publishing fails. No credentials, credits, LLM or infrastructure are needed. The TanStack Start, AI SDK, Workflow and Queues files are typechecked integration recipes. Running a real model or using deployed Workflow and Queue infrastructure needs the corresponding host configuration.

For a Next.js queue consumer at `app/api/jobs/route.ts`, use this function trigger in the host project's `vercel.json`:

```json
{
  "functions": {
    "app/api/jobs/route.ts": {
      "experimentalTriggers": [
        { "type": "queue/v2beta", "topic": "leadmagic-completed" }
      ]
    }
  }
}
```

Use the [complete Vercel playground](../vercel/README.md) for the four lookup methods and interactive submission, status and CSV download. [Vercel Workflow](https://useworkflow.dev/) · [Vercel Queues](https://vercel.com/docs/queues) · [AI SDK tool](https://ai-sdk.dev/docs/reference/ai-sdk-core/tool)
