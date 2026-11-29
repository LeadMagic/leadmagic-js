# LeadMagic API Playground on Vercel

Run four server-side lookups, preview JSON rows, submit a single-product Bulk Queue job, inspect its status, and download its CSV. The public page always calls the keyless hosted LeadMagic Sandbox. Example inputs and results are synthetic. The playground stores the latest sandbox job ID per product in the browser so a page reload can resume it. Paste any previously saved sandbox job ID in the Bulk queue tab.

## Run locally

From the repository root, run:

```sh
pnpm install --frozen-lockfile
pnpm --filter @leadmagic/sdk build
pnpm --filter leadmagic-vercel-example dev
```

Open [localhost:3334](http://localhost:3334). The [signup example](../next-signup) runs separately on port 3333.

With the example running, use `pnpm --filter leadmagic-vercel-example smoke` to exercise all four hosted sandbox lookups and queue jobs through the local HTTP handlers. To test an accessible preview, append its HTTPS origin. CI runs the same smoke test against the production build. It checks the lookup result shapes, zero-credit metadata, job status, CSV downloads and access to the operator endpoint.

## Deploy a preview

Import this repository into a Vercel project and select **examples/vercel** as the Root Directory. Enable **Include source files outside of the Root Directory** so the project sees the SDK workspace. Choose the Next.js preset, allow access to the root pnpm lockfile, and use the build command in [vercel.json](./vercel.json). A deployment from a branch must include both this example and the new SDK entry points. The playground needs no secrets.

1. Choose each product and run a single lookup.
2. Open Bulk queue and check the example rows with **Preview rows**. If the hosted Sandbox omits the mapping response, the example identifies its local input preview.
3. Select **Submit job** and save the returned job ID. Refresh the page, select the same product and reopen Bulk queue.
4. Choose **Check status**. When the job is complete, **Download CSV** streams the export. LeadMagic runs the job independently of the Vercel Function.

## Connect an operator

The browser always uses `/api/sandbox`. The separate `/api/operator` route is for a trusted, single-workspace server caller. It uses live LeadMagic credits. Set its secrets only in the Vercel environments where operators should have access.

| Variable                   | Purpose                                                                                                                                                                            |
| -------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `LEADMAGIC_OPERATOR_TOKEN` | A strong, random bearer credential for the operator's server. Leaving it unset disables the route.                                                                                 |
| `LEADMAGIC_JOB_SECRET`     | A separate, random server-only HMAC signing key. The route issues a receipt on submission and requires it on subsequent job reads. Rotating this value invalidates prior receipts. |
| `LEADMAGIC_CONNECTOR_UID`  | The UID of a LeadMagic Vercel Connect API-key connector attached to this project and environment.                                                                                  |
| `LEADMAGIC_API_KEY`        | Server-side credential for manual setup. The route uses Connect when a UID is configured.                                                                                          |

To use Connect, create or select a [LeadMagic connector](https://vercel.com/connect/leadmagic) in the Vercel team that owns your project, supply a LeadMagic API key, attach the connector to the target project and environment, and set its actual UID. For local development link the intended project and pull its environment. The server obtains the credential at request time:

```ts
import { getToken } from "@vercel/connect";
import { createClient } from "@leadmagic/sdk";

const apiKey = await getToken(connectorUid, { subject: { type: "app" } });
const lm = createClient({ apiKey });
```

Send `Authorization: Bearer <operator token>` from your server. Use these routes:

| Method | Path                               | Input                                                                               |
| ------ | ---------------------------------- | ----------------------------------------------------------------------------------- |
| POST   | `/api/operator`                    | JSON with `action: "lookup"`, a product, and `input` in the displayed SDK format    |
| POST   | `/api/operator`                    | JSON with `action: "preview"` or `"submit"`, a product, and 1–10 sample-format rows |
| GET    | `/api/operator?jobId=…`            | Send the submission receipt in `X-LeadMagic-Job-Receipt`                            |
| GET    | `/api/operator?jobId=…&format=csv` | Same receipt header. Wait for completion before downloading.                        |

A successful submission returns HTTP 202 with `data.jobId` and `data.receipt`. Persist both on the calling server. After an ambiguous submission response, reconcile in LeadMagic before issuing another submit. For a customer-facing multi-workspace app, authenticate the application session and store the workspace, job ID and receipt together. Recheck membership and ownership when reading results. Use separate deployments or signing keys for separate workspaces.

The endpoint accepts JSON requests up to 16 KiB, with one product and up to ten rows per job. Use the SDK directly for larger inputs or custom mappings. For durable work after submission, see the [Workflow, Queues, and AI SDK recipes](../frameworks/README.md).

## Receive completion callbacks

The single-workspace operator can send signed completion events to Vercel Queues. Configure all three server-side variables in the operator deployment.

| Variable                   | Value                                                                                                             |
| -------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| `LEADMAGIC_WORKSPACE_ID`   | The workspace associated with this operator credential.                                                           |
| `LEADMAGIC_WEBHOOK_URL`    | The stable HTTPS URL of this deployment's `/api/webhooks/leadmagic` endpoint. LeadMagic must be able to reach it. |
| `LEADMAGIC_WEBHOOK_SECRET` | A dedicated random secret for verifying LeadMagic callbacks.                                                      |

Operator submissions then register the callback for completion events. The endpoint reads at most 1 MiB per delivery, verifies the signature on the original bytes, and publishes the workspace and job IDs to the `leadmagic-completed` topic. It acknowledges after Vercel accepts the message. If publishing fails, the endpoint returns 503 so the provider can retry. Use the [consumer example](../frameworks/src/queues.ts) to retrieve the job under its workspace credential and upsert the downstream result. Keep that upsert idempotent even after the publisher's deduplication window expires. The public sandbox omits callbacks.
