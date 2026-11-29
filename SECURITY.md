# Security policy

## Report a vulnerability

Please do not open a public issue, discussion or pull request for a security problem.

1. **GitHub** (preferred): use [Report a vulnerability](https://github.com/LeadMagic/leadmagic-sdk/security/advisories/new) on the Security tab.
2. **Email**: security@leadmagic.io.

Include the affected version, steps to reproduce and the impact you expect. We aim to acknowledge reports within 48 hours and to give a first assessment within 5 business days.

If you think your LeadMagic API key has leaked, rotate it now at [app.leadmagic.io/settings/api](https://app.leadmagic.io/settings/api); you do not need to wait for us.

## Supported versions

The latest release on npm.

## How the package protects you

**Your API key**

- The live SDK rejects browser execution. It checks common public environment prefixes during server initialization and warns in production when it detects a public key variable.
- The key is sent to `https` only (plain `http` is allowed for localhost), and never follows a redirect to another host.
- The transport redacts the configured API key from network errors and API error bodies. The Sandbox strips authentication headers.

**The form route (`@leadmagic/sdk/next`)**

- Answers same-origin JSON requests only, with a 2 kB body limit.
- Returns `{ verdict, roleBased }` and nothing else from the API.
- Shares concurrent lookups for the same email and maintains a separate total per server instance. A public website can receive requests from any visitor. For a live form, use the `protect` hook for authentication or bot checks and a shared spending limit across instances. The included signup example uses only synthetic data.

**Bulk Queue and callbacks**

- Keep signed job URLs, job tokens and webhook secrets in server-side storage scoped to the caller’s workspace.
- Verify callback signatures against the original request bytes before reading the event. Deduplicate deliveries before performing downstream work.
- A missing submission acknowledgement requires reconciliation with the job list before resubmission.

**Workspace access**

- Keep the live API key, custom transport configuration and Connect credentials on the server. Bind a user’s authenticated session to its authorized workspace before selecting a credential. The LeadMagic API enforces permissions and credit limits for each request. Configure a workspace budget for metered usage.
- When using a trusted proxy, set its origin in the server environment with `LEADMAGIC_BASE_URL`. Supply an explicit API key if explicitly selecting a different trusted origin.

**The package itself**

- No runtime dependencies and no install scripts.
- Published from GitHub Actions with npm trusted publishing and [provenance](https://docs.npmjs.com/generating-provenance-statements), so each version links to the commit and workflow that built it. Check it with `npm audit signatures`.
