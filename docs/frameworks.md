# Runtime and framework guide

The examples use the 0.4 SDK. Choose the install command for your package manager.

| Package manager | Command                               |
| --------------- | ------------------------------------- |
| npm             | `npm install "@leadmagic/sdk@^0.4.0"` |
| pnpm            | `pnpm add "@leadmagic/sdk@^0.4.0"`    |
| Yarn            | `yarn add "@leadmagic/sdk@^0.4.0"`    |
| Bun             | `bun add "@leadmagic/sdk@^0.4.0"`     |

All examples use ESM. A CommonJS application can call `await import("@leadmagic/sdk")`. TypeScript supports NodeNext and Bundler module resolution.

| Target                                                 | Integration                                                                                                                    | Verification                                                                                                                                                                                                      |
| ------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Node.js 20+, Bun                                       | Pass the workspace API key on the server. CommonJS applications can use dynamic import.                                        | SDK unit suite on supported Node lines. Packed npm, pnpm, Yarn and Bun consumer fixtures exercise supported imports.                                                                                              |
| Deno                                                   | Import from `npm:@leadmagic/sdk` and read the server key through `Deno.env.get`.                                               | Packed SDK exercised in Deno with a local HTTP fixture.                                                                                                                                                           |
| Cloudflare Workers                                     | In the fetch handler, pass `{ apiKey: env.LEADMAGIC_API_KEY }`.                                                                | Packed SDK in local `workerd` with Web APIs and no Node compatibility layer.                                                                                                                                      |
| Next.js App Router / Vercel                            | Use a Route Handler or server action. The [playground](../examples/vercel) uses a private operator route and a public sandbox. | Production builds of both Next examples. HTTP smoke covers all four public sandbox lookups, job submission, recovery and CSV download.                                                                            |
| Express, Fastify, NestJS, Hono, Elysia, tRPC           | Supply the workspace client on the server.                                                                                     | Framework HTTP servers, injection APIs or Fetch handlers with a transport fixture.                                                                                                                                |
| SvelteKit, Astro, React Router / Remix, Nuxt / Nitro   | Use the framework's server endpoint, loader or H3 server route.                                                                | Typechecked handlers. The smoke invokes SvelteKit and Astro handlers, a React Router resource loader and the H3 application.                                                                                      |
| TanStack Start                                         | Call the server function in a Start app with its build plugin.                                                                 | Typechecked recipe.                                                                                                                                                                                               |
| Vercel Connect, AI SDK, Workflow, Queues               | Load an app-scoped credential, supply tools to a model, resume a stored job, or deliver its completion.                        | Typechecked recipes. Local webhook fixtures exercise signature verification, repeated delivery and a queue publishing failure. Live credentials, queue delivery and workflow execution require a configured host. |
| AWS Lambda, Netlify Functions, Supabase Edge Functions | Use their Node or Deno runtime and server-side secrets. Persist the submitted job ID across invocations.                       | Deployment recipes for the corresponding tested runtimes.                                                                                                                                                         |
| React                                                  | Use the SSR-safe provider, hook or shadcn field against an application route.                                                  | React hook tests and the Next.js signup build.                                                                                                                                                                    |
| Vue, Svelte, Angular, Solid, Vite, React Native / Expo | Use the shared Fetch form client. On mobile, supply an absolute HTTPS endpoint.                                                | Framework-neutral recipe.                                                                                                                                                                                         |

The [framework examples](../examples/frameworks) include commands to run the typechecks and local fixtures. The [Vercel example](../examples/vercel) includes a separate HTTP smoke against the hosted synthetic Sandbox.

## Browsers and mobile

React, Vue, Svelte, Angular, Solid, Vite applications and React Native/Expo can call an application-owned endpoint with `checkEmail`. Supply the absolute HTTPS route on mobile. Use `@leadmagic/sdk/react` for the React hook and provider.

```ts
import { checkEmail, emailValidationQueryOptions } from "@leadmagic/sdk/forms";

const check = await checkEmail("ada@example.com", {
  endpoint: "/api/leadmagic/validate-email",
});
console.log(check.verdict);
const options = emailValidationQueryOptions("ada@example.com");
```

Pass `options` to TanStack Query with your framework's query adapter. For React Hook Form, call `checkEmail` from an async field validator and decide how your form handles an unknown verdict. For example, a React Hook Form field can allow a signup to proceed after a temporary verification failure and reject a confirmed undeliverable address:

```ts
register("email", {
  required: "Enter your email.",
  validate: async (email: string) => {
    try {
      const { verdict } = await checkEmail(email);
      return verdict !== "undeliverable" || "Check this email address.";
    } catch {
      return true;
    }
  },
});
```

For other products, a client can call a session-authenticated application route with standard Fetch. The server resolves the user's workspace and uses its own LeadMagic credentials.

## Vercel Connect

Create or select the LeadMagic connector, attach it to the project and environment, and set the actual connector UID as server configuration. Request credentials at use time.

```ts
import { getToken } from "@vercel/connect";
import { createClient } from "@leadmagic/sdk";

const apiKey = await getToken(connectorUid, { subject: { type: "app" } });
const lm = createClient({ apiKey });
```

Use a separate connector for an environment that needs an isolated credential. The example's public playground uses the keyless Sandbox. [LeadMagic connector](https://vercel.com/connect/leadmagic) · [Connect SDK reference](https://vercel.com/docs/connect/ts-sdk-reference)

## Hosted tools for AI clients

For an OAuth-enabled MCP client, connect to `https://mcp.leadmagic.io/mcp`. The enrichment tools include `validate_work_email`, `find_work_email`, `enrich_company` and `find_company_funding`. For bulk work, use `preview_cost` to estimate spend, then follow the confirmation flow from `submit_detected_bulk_job`. Use `get_bulk_job_status` and `get_bulk_job_rows` to retrieve results. Focused connections expose subsets of this catalog. [LeadMagic MCP setup](https://app.leadmagic.io/mcp) · [Tool reference](https://leadmagic.io/docs/mcp/tools)

## Other application languages

Python, Go, Java, C#, PHP, Ruby, Rust, Swift and Kotlin each have a runnable HTTP example and a CI job covering the four lookups, bulk submission, status polling and CSV download. [Language examples](../examples/languages)
