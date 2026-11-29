---
name: leadmagic-sdk
description: Integrate LeadMagic email validation, email finding, company enrichment, funding, and bulk jobs into an application. Use when implementing or testing a LeadMagic integration, including server routes, browser forms, or Vercel deployments.
---

# Integrate LeadMagic into an application

Identify the requested product, the application's server entry point, its package manager, and the workspace that owns the credential. Keep the integration inside the application's existing authentication and data-access boundaries.

## Choose the client

The npm package is `@leadmagic/sdk`. The four-product API and Bulk Queue require SDK 0.4.0 or later. Check the installed version or run `npm view @leadmagic/sdk version` before using a new entry point. For Python, Go, Java, C#, PHP, Ruby, Rust, Swift and Kotlin, adapt the server-side HTTP example for that language. [Language examples](https://github.com/LeadMagic/leadmagic-sdk/tree/main/examples/languages)

Start with `createClient({ sandbox: true })` and synthetic inputs. For live Node.js requests use `createClient()` with a server-side `LEADMAGIC_API_KEY`. In an edge runtime, pass the server's secret binding as `apiKey`. On Vercel, an app-scoped Connect token can supply the credential. For multi-tenant apps, resolve credentials from the authenticated user's authorized workspace. [Framework and Vercel recipes](https://github.com/LeadMagic/leadmagic-sdk/blob/main/docs/frameworks.md)

| Product            | Single lookup                     | Bulk product       |
| ------------------ | --------------------------------- | ------------------ |
| Email Validation   | `validateEmail(email)`            | `email_validation` |
| Email Finder       | `findEmail({ fullName, domain })` | `email_finder`     |
| Company Enrichment | `enrichCompany({ domain })`       | `company_finder`   |
| Company Funding    | `getCompanyFunding({ domain })`   | `company_funding`  |

## Wire one lookup

```js
import { createClient } from "@leadmagic/sdk";

const client = createClient({ sandbox: true });
const { data, error, meta } = await client.findEmail({
  fullName: "Ada Example",
  domain: "example.com",
});
if (error) throw error;
if (data.found) {
  console.log("Validation status of the address", data.status);
} else if (data.retryable) {
  console.log("Verification is temporarily unavailable");
} else {
  console.log("No address found");
}
console.log("Credits consumed", meta.credits.consumed);
```

Return the fields the caller needs. Check `error` before reading `data`. Validation returns a `verdict`; keep `unknown` distinct from an undeliverable address. Company and funding lookups expose `found`. A funding hit can have an empty round history. Preserve the request ID for support without logging input records or credentials.

For a signup form, mount `createValidateEmailHandler` from `@leadmagic/sdk/next` on a server route. Point `useEmailValidation` from `@leadmagic/sdk/react` or `checkEmail` from `@leadmagic/sdk/forms` at that route. Keep keys off the client. For a live public form, apply the application's abuse controls and shared spending limits. [Form example](https://github.com/LeadMagic/leadmagic-sdk/tree/main/examples/next-signup)

## Run a dataset

Use `createBulkClient` from `@leadmagic/sdk/bulk`. Single lookups use camelCase options; bulk rows use the product's wire column names. For example, a company enrichment row uses `company_domain`. Preview with `validate`, submit once, and persist the returned `jobId` with the workspace and a unique submission reference. A web route can return HTTP 202 and poll by ID on later requests.

On `submission_uncertain`, reconcile the original submission against the job list before retrying. When supported, reuse the same idempotency key and input. A stream disconnect or a local timeout can leave the job running. Resume with `get` or `wait`, then consume `resultsAll` or stream the CSV from `download`. For callbacks, verify the original request bytes with `verifyWebhook` from `@leadmagic/sdk/webhooks` and deduplicate before downstream writes. [Bulk inputs, recovery and callbacks](https://github.com/LeadMagic/leadmagic-sdk/blob/main/docs/bulk.md)

## Verify in the consuming app

Exercise the application's real route or worker with a sandbox lookup. Check a success, a miss or unknown outcome, and an upstream error using the SDK's injectable `fetch` for deterministic tests. For a queue integration, persist an ID, reopen the job in a fresh invocation and read a result. Check the client bundle contains no API key and the sandbox response reports zero credits before enabling live requests.
