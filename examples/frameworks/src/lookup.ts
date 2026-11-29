import type { LeadMagicClient } from "@leadmagic/sdk";
import { createClient } from "@leadmagic/sdk";

/** These recipes use keyless synthetic data. Inject an authorized workspace client for live requests. */
export const sandbox = createClient({
  sandbox: true,
  baseUrl: "https://leadmagic.io/playground/api/sandbox",
});

export async function companyLookup(
  domain: unknown,
  client: LeadMagicClient = sandbox
) {
  if (typeof domain !== "string" || !domain.trim() || domain.length > 253) {
    return { status: 400, body: { error: "A company domain is required." } };
  }
  const { data, error, meta } = await client.enrichCompany({ domain });
  return error
    ? { status: 502, body: { error: error.code, requestId: meta.requestId } }
    : { status: 200, body: { found: data.found, company: data.company } };
}

export async function webLookup(
  request: Request,
  client: LeadMagicClient = sandbox
) {
  const { status, body } = await companyLookup(
    new URL(request.url).searchParams.get("domain"),
    client
  );
  return Response.json(body, {
    status,
    headers: { "cache-control": "no-store" },
  });
}
