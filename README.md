# LeadMagic SDK for JavaScript and TypeScript

[![npm](https://img.shields.io/npm/v/@leadmagic/sdk)](https://www.npmjs.com/package/@leadmagic/sdk)
[![CI](https://github.com/LeadMagic/leadmagic-sdk/actions/workflows/ci.yml/badge.svg)](https://github.com/LeadMagic/leadmagic-sdk/actions/workflows/ci.yml)

Find and validate work emails, enrich company profiles, and retrieve funding rounds. Run one lookup from your server or submit a dataset to the Bulk Queue.

Use version 0.4.0 or later for all four lookups and the Bulk Queue.

```sh
npm install "@leadmagic/sdk@^0.4.0"
```

Migrating from `leadmagic@0.4.0`? Install `@leadmagic/sdk` and change the import prefix from `leadmagic` to `@leadmagic/sdk`, including subpaths such as `@leadmagic/sdk/bulk`. Both packages expose the same 0.4.0 API.

```ts
import { createClient } from "@leadmagic/sdk";

const lm = createClient({ sandbox: true });
const { data, error, meta } = await lm.findEmail({
  fullName: "Ada Example",
  domain: "example.com",
});

if (error) {
  console.error(error.code, meta.requestId);
} else if (data.found) {
  console.log(data.email);
} else if (data.retryable) {
  console.log("Try this lookup later.");
}
```

Sandbox calls return synthetic data and consume zero credits. For live requests, call `createClient()` on your server and set `LEADMAGIC_API_KEY`. On Vercel you can also obtain the credential through Connect. [Create an API key](https://app.leadmagic.io/settings/api) · [LeadMagic on Vercel Connect](https://vercel.com/connect/leadmagic)

| Product            | Single lookup                     | Bulk product       |
| ------------------ | --------------------------------- | ------------------ |
| Email Validation   | `validateEmail(email)`            | `email_validation` |
| Email Finder       | `findEmail({ fullName, domain })` | `email_finder`     |
| Company Enrichment | `enrichCompany({ domain })`       | `company_finder`   |
| Company Funding    | `getCompanyFunding({ domain })`   | `company_funding`  |

Each method is available on the client and as a named import. `findCompany` remains an alias of `enrichCompany`. Read actual per-request spend from `meta.credits.consumed` and the workspace balance with `getCredits()`.

## Choose an entry point

| Import                    | Use                                                                   |
| ------------------------- | --------------------------------------------------------------------- |
| `@leadmagic/sdk`          | Server-side lookups and credit balance                                |
| `@leadmagic/sdk/bulk`     | Validate, submit, monitor and download jobs                           |
| `@leadmagic/sdk/webhooks` | Verify signed callbacks with Web Crypto                               |
| `@leadmagic/sdk/forms`    | Browser validation and TanStack Query options using Fetch             |
| `@leadmagic/sdk/react`    | React hook, provider and form helpers                                 |
| `@leadmagic/sdk/next`     | Email validation handler for Next.js and Web Request/Response servers |
| `@leadmagic/sdk/zod`      | Optional input schemas for Zod 4                                      |

## Run the examples

- [Coding agents](docs/coding-agents.md) · Give your agent a project-local skill for adding the SDK to an existing application.
- [Vercel playground](examples/vercel) · Try all four lookups, submit a sandbox job, and download its results. Includes Vercel Connect setup.
- [Bulk Queue guide](docs/bulk.md) · Submit one job, save its ID and recover results after a restart.
- [Framework and runtime guide](docs/frameworks.md) · Choose a server boundary, package manager and client integration.
- [Examples in nine other languages](examples/languages) · Run the four HTTP lookups and a complete bulk job in Python, Go, Java, C#, PHP, Ruby, Rust, Swift or Kotlin.
- [Next.js signup form](examples/next-signup) · Use a React hook or the installable shadcn email field.
- [SDK reference and result types](packages/leadmagic/README.md) · Handle misses, errors and credits.

## Implementation and release

The [implementation plan](docs/implementation-plan.md) tracks API contracts, runtime coverage, queue rollout, Vercel onboarding and release checks.

## Development

Run `pnpm install --frozen-lockfile` and `pnpm check`. The networked `pnpm test:contract` command uses the public Sandbox. [Contributing](CONTRIBUTING.md) · [Security](SECURITY.md) · [MIT license](LICENSE)
