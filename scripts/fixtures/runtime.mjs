import { createClient } from "@leadmagic/sdk";
import { createBulkClient } from "@leadmagic/sdk/bulk";
import { checkEmail } from "@leadmagic/sdk/forms";
import { signWebhook, verifyWebhook } from "@leadmagic/sdk/webhooks";

// Runs as a plain ESM consumer, including inside workerd without Node compatibility.
export async function checkRuntime() {
  const email = "ada@example.com";
  const responses = {
    "/v1/people/email-validation": {
      email,
      email_status: "valid",
      credits_consumed: 0,
      message: "Email is valid.",
    },
    "/v1/people/email-finder": {
      email,
      status: "valid",
      credits_consumed: 0,
      message: "Email found.",
    },
    "/v3/companies/search": {
      companies: [{ company_domain: "example.com" }],
      credits_consumed: 0,
    },
    "/v1/companies/company-funding": {
      basicInfo: { companyName: "Example" },
      financialInfo: {
        fundingHistory: [{ round: "Seed", date: "2025-01-01", amount: null }],
      },
      credits_consumed: 0,
    },
    "/v1/credits": { credits_available: 12.25 },
  };
  const options = {
    baseUrl: "https://sandbox.example",
    sandbox: true,
    fetch: (url) => {
      if (String(url).endsWith("/bulk/jobs/demo/download")) {
        return new Response("email\nada@example.com\n");
      }
      const path = new URL(url).pathname;
      return path in responses
        ? Response.json(responses[path])
        : new Response("Unexpected fixture path", { status: 404 });
    },
  };
  const client = createClient(options);
  const company = { domain: "example.com" };
  const validation = await client.validateEmail(email);
  if (validation.data?.verdict !== "deliverable") {
    throw new Error("Email validation");
  }
  const contact = await client.findEmail({
    ...company,
    fullName: "Ada Example",
  });
  if (!contact.data?.found || contact.data.email !== email) {
    throw new Error("Email finder");
  }
  const account = await client.enrichCompany(company);
  if (
    !account.data?.found ||
    account.data.company?.company_domain !== company.domain
  ) {
    throw new Error("Company enrichment");
  }
  const funding = await client.getCompanyFunding(company);
  if (
    !funding.data?.found ||
    funding.data.funding.financialInfo.fundingHistory[0]?.round !== "Seed"
  ) {
    throw new Error("Company funding");
  }
  const credits = await client.getCredits();
  if (credits.data?.available !== 12.25) {
    throw new Error("Credit balance");
  }
  const file = await createBulkClient(options).download("demo");
  if (
    file.error ||
    !(await new Response(file.data).text()).includes("ada@example.com")
  ) {
    throw new Error("Bulk download");
  }
  const form = await checkEmail(email, {
    fetch: () => Response.json({ verdict: "unknown", roleBased: false }),
  });
  if (form.verdict !== "unknown") {
    throw new Error("Form response");
  }
  const body = JSON.stringify({ event: "job.completed", jobId: "demo" });
  const signature = await signWebhook(body, "fixture-signing-secret");
  const verified = await verifyWebhook({
    body,
    secret: "fixture-signing-secret",
    headers: { "x-leadmagic-signature": signature },
  });
  if (!verified) {
    throw new Error("Webhook signature");
  }
}
