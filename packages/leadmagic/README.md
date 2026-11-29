# @leadmagic/sdk

The official JavaScript and TypeScript SDK for [LeadMagic](https://leadmagic.io). Find and validate work emails, enrich companies, retrieve funding rounds and process datasets from JavaScript or TypeScript. Types ship in the package.

Use version 0.4.0 or later for all four lookups and `@leadmagic/sdk/bulk`.

```bash
npm install "@leadmagic/sdk@^0.4.0"
```

```ts
import { validateEmail } from "@leadmagic/sdk";

const { data, error } = await validateEmail("alex@example.com");
if (data) console.log(data.verdict); // "deliverable" | "undeliverable" | "unknown"
```

Set `LEADMAGIC_API_KEY` on your server. The live client runs on the server. Keep API keys in private environment variables. No key yet? [Create an API key](https://app.leadmagic.io/settings/api).

## Server lookups

```ts
import { createClient } from "@leadmagic/sdk";

const lm = createClient({ sandbox: true });
const validation = await lm.validateEmail("ada@example.com");
const contact = await lm.findEmail({
  fullName: "Ada Example",
  domain: "example.com",
});
const account = await lm.enrichCompany({ domain: "example.com" });
const funding = await lm.getCompanyFunding({ domain: "example.com" });
if (funding.data?.found) {
  console.log(funding.data.funding.financialInfo.fundingHistory);
}
```

A missing record returns a successful lookup with `data.found === false`. Finder sets `data.retryable` when checks could not complete. A company can have a funding profile and zero recorded rounds. Read actual spend from `meta.credits.consumed`. A Finder hit includes an email address and its validation status. Check `data.status === "valid"` before treating it as verified.

For bulk, import `createBulkClient` from `@leadmagic/sdk/bulk`, submit a dataset once and persist its job ID. Use `wait` in a background worker or resume from an independent request with `get`, `results` or a streaming CSV `download`. [Bulk Queue guide](https://github.com/LeadMagic/leadmagic-sdk/blob/main/docs/bulk.md)

## Next.js forms

```ts
// app/api/leadmagic/validate-email/route.ts
import { createValidateEmailHandler } from "@leadmagic/sdk/next";

export const POST = createValidateEmailHandler();
```

```tsx
"use client";
import { useEmailValidation } from "@leadmagic/sdk/react";

export function EmailInput() {
  const email = useEmailValidation();
  return <input type="email" name="email" {...email.inputProps} />;
}
```

Or install the ready-made field: `npx shadcn@latest add https://leadmagic.io/docs/r/email-field.json`.

The route answers same-origin requests only, returns `{ verdict, roleBased }`, caches answers, caps checks per visitor and in total, and answers `unknown` when LeadMagic can't, so signups never block. Anyone who loads your page can call it, so add bot detection or a shared rate limiter with `protect`.

### Options

The hook takes options in the style of TanStack Query. Every one is optional:

```tsx
const email = useEmailValidation({
  endpoint: "/api/forms/check-email", // wherever you mounted the route
  validateOn: "change", // "blur" (default), "change" or "manual"
  staleTime: 60_000, // reuse an answer for a minute
  retry: 1,
  headers: async () => ({ "x-bot-token": await getToken() }),
  onSuccess: (result) => track("email_checked", result),
});

email.data; // { email, verdict, roleBased } | undefined
email.error; // why the last check failed, or null
email.isChecking; // also isDeliverable, isUndeliverable, isUnknown
```

- **No route?** Pass `queryFn` to call a server action or your own API instead: `useEmailValidation({ queryFn: (email) => checkEmailAction(email) })`.
- **Shared defaults:** wrap your app in `<LeadMagicProvider endpoint="…">` to set options once. Fields under it share answers, so an address is asked about once.
- **Already on TanStack Query?** `useQuery(emailValidationQueryOptions(email))` gives you its cache, retries and devtools.
- **Another framework?** Import `checkEmail` from `@leadmagic/sdk/forms`. The call `checkEmail(email, options)` is the plain function underneath.

The route has its own options too: `allowedOrigins`, `protect`, `rateLimit`, `cache`, `skip`, `failOpen`, `verificationPolicy`, `timeoutMs` and `onResult`. See the [reference](https://leadmagic.io/docs/sdk/nextjs-forms#route-options).

## Imports

| Import                    |                                                                                                                 |
| ------------------------- | --------------------------------------------------------------------------------------------------------------- |
| `@leadmagic/sdk`          | `validateEmail`, `findEmail`, `enrichCompany`, `findCompany`, `getCompanyFunding`, `getCredits`, `createClient` |
| `@leadmagic/sdk/bulk`     | `createBulkClient`, job, row and product types                                                                  |
| `@leadmagic/sdk/webhooks` | `verifyWebhook` and a signature helper for tests                                                                |
| `@leadmagic/sdk/forms`    | React-free `checkEmail` and `emailValidationQueryOptions`                                                       |
| `@leadmagic/sdk/zod`      | Input schemas for the four lookup methods, with Zod 4 as an optional peer                                       |
| `@leadmagic/sdk/next`     | `createValidateEmailHandler`                                                                                    |
| `@leadmagic/sdk/react`    | `useEmailValidation`, `LeadMagicProvider`, `checkEmail`, `emailValidationQueryOptions`                          |

Single-request SDK methods return `{ data, error, meta }` for API and network outcomes. Invalid client configuration throws at creation. Bulk async iterators throw on failed reads. Branch on `error.kind`: `config`, `auth`, `billing`, `rate_limit`, `invalid_input` or `unavailable`.

## TypeScript

Checking `error` narrows `data`, so no casts are needed:

```ts
import { validateEmail, type ValidateEmailResult } from "@leadmagic/sdk";

const result: ValidateEmailResult = await validateEmail("alex@example.com");
if (!result.error) {
  result.data.verdict; // "deliverable" | "undeliverable" | "unknown"
}
```

Every response, option and error code is exported as a type from the entry it belongs to. `error.code` autocompletes the documented codes and still accepts codes the API adds later. Full list: [Types](https://leadmagic.io/docs/sdk/reference#types).

## Security

The live client requires HTTPS for remote APIs and disables redirects. Local development servers can use loopback HTTP. The package has no runtime dependencies and no install scripts, and each version is published with [provenance](https://docs.npmjs.com/generating-provenance-statements). See [Security](https://leadmagic.io/docs/sdk/security) and the [security policy](https://github.com/LeadMagic/leadmagic-sdk/blob/main/SECURITY.md).

## Docs

- [Integrate with a coding agent](https://github.com/LeadMagic/leadmagic-sdk/blob/main/docs/coding-agents.md) · Install the project skill or point your agent at `node_modules/@leadmagic/sdk/dist/skills/leadmagic-sdk/SKILL.md`.
- [JavaScript SDK](https://leadmagic.io/docs/sdk/introduction)
- [Validate emails in Next.js forms](https://leadmagic.io/docs/sdk/nextjs-forms)
- [Errors](https://leadmagic.io/docs/sdk/errors)
- [Example app](https://github.com/LeadMagic/leadmagic-sdk/tree/main/examples/next-signup)

## License

MIT

## Other application languages

Run the same HTTP lookups and bulk workflow in Python, Go, Java, C#, PHP, Ruby, Rust, Swift and Kotlin. Each example has its own CI job. [Language examples](https://github.com/LeadMagic/leadmagic-sdk/tree/main/examples/languages)
