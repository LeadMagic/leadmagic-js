import type { ValidateEmailResult } from "@leadmagic/sdk";
import { createClient } from "@leadmagic/sdk";
import { createBulkClient } from "@leadmagic/sdk/bulk";
import { checkEmail } from "@leadmagic/sdk/forms";
import { createValidateEmailHandler } from "@leadmagic/sdk/next";
import { verifyWebhook } from "@leadmagic/sdk/webhooks";

export async function readFunding(domain: string) {
  const lm = createClient({ sandbox: true });
  const { data, error } = await lm.getCompanyFunding({ domain });
  if (error || !data.found) {
    return [];
  }
  return data.funding.financialInfo.fundingHistory.map((round) => round.amount);
}

// Keep the pre-existing named methods and shape usable in an isolated install.
const lm = createClient({ sandbox: true });
const validation: Promise<ValidateEmailResult> =
  lm.validateEmail("ada@example.com");
export const legacyLookup = () => lm.findCompany({ name: "Example" });
export const values = {
  validation,
  checkEmail,
  createValidateEmailHandler,
  verifyWebhook,
};

export async function queue() {
  const bulk = createBulkClient({ sandbox: true });
  const job = await bulk.submit({
    product: "email_validation",
    rows: [{ email: "ada@example.com" }],
  });
  if (job.error) {
    return;
  }
  return bulk.results(job.data.jobId);
}
