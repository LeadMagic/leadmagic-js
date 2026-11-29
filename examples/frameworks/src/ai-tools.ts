import type { LeadMagicClient } from "@leadmagic/sdk";
import { createBulkClient } from "@leadmagic/sdk/bulk";
import {
  companyFundingInputSchema,
  enrichCompanyInputSchema,
  findEmailInputSchema,
  validateEmailInputSchema,
} from "@leadmagic/sdk/zod";
import { tool } from "ai";
import { z } from "zod";
import { sandbox } from "./lookup";

/** Call after authenticating the workspace and injecting its clients and job-ownership check. */
export function leadMagicTools(
  client: LeadMagicClient,
  bulk: ReturnType<typeof createBulkClient>,
  ownsJob: (id: string) => Promise<boolean>,
  rememberJob: (id: string) => Promise<void>
) {
  const inputs = z.object({
    emails: z.array(z.string().email()).min(1).max(10),
  });
  return {
    validateEmail: tool({
      description: "Validate one email.",
      inputSchema: z.object({ email: validateEmailInputSchema }),
      execute: ({ email }) => client.validateEmail(email),
    }),
    findEmail: tool({
      description: "Find a work email for a person.",
      inputSchema: findEmailInputSchema,
      execute: (input) => client.findEmail(input),
    }),
    enrichCompany: tool({
      description: "Look up a company.",
      inputSchema: enrichCompanyInputSchema,
      execute: (input) => client.enrichCompany(input),
    }),
    getCompanyFunding: tool({
      description: "Read a company's funding.",
      inputSchema: companyFundingInputSchema,
      execute: (input) => client.getCompanyFunding(input),
    }),
    previewEmailJob: tool({
      description: "Preview up to ten email-validation rows.",
      inputSchema: inputs,
      execute: ({ emails }) =>
        bulk.validate({
          product: "email_validation",
          rows: emails.map((email) => ({ email })),
        }),
    }),
    submitEmailJob: tool({
      description:
        "Submit a billable email-validation job for the listed addresses after the user approves.",
      inputSchema: inputs,
      needsApproval: true,
      execute: async ({ emails }) => {
        const result = await bulk.submit({
          product: "email_validation",
          rows: emails.map((email) => ({ email })),
        });
        if (result.error) {
          return { error: result.error.code, requestId: result.meta.requestId };
        }
        await rememberJob(result.data.jobId);
        return {
          jobId: result.data.jobId,
          product: "email_validation",
          rows: emails.length,
        };
      },
    }),
    jobStatus: tool({
      description: "Read the status of a job in the current workspace.",
      inputSchema: z.object({ jobId: z.string().min(1) }),
      execute: async ({ jobId }) => {
        if (!(await ownsJob(jobId))) {
          return { error: "unknown_job" };
        }
        const result = await bulk.get(jobId);
        return result.error
          ? { error: result.error.code }
          : {
              status: result.data.status,
              processed: result.data.processed_items,
              rows: result.data.total_rows,
            };
      },
    }),
  };
}

/** Local demo. Supply persistent workspace-scoped ownership storage in an application. */
export function sandboxTools() {
  const jobs = new Set<string>();
  return leadMagicTools(
    sandbox,
    createBulkClient({ sandbox: true }),
    (id) => Promise.resolve(jobs.has(id)),
    (id) => {
      jobs.add(id);
      return Promise.resolve();
    }
  );
}
