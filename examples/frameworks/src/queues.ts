import type { BulkClient } from "@leadmagic/sdk/bulk";
import { handleCallback } from "@vercel/queue";

interface Job {
  jobId: string;
  workspaceId: string;
}

/** Resolve credentials from trusted storage after checking the job belongs to the workspace. */
export function makeQueueConsumer(
  clientForJob: (job: Job) => Promise<BulkClient | null>,
  upsertSummary: (
    summary: Job & { rows: number; status: string }
  ) => Promise<void>
) {
  return handleCallback(async (job: Job) => {
    const client = await clientForJob(job);
    if (!client) {
      return;
    }
    const result = await client.get(job.jobId);
    if (result.error) {
      throw new Error(result.error.code);
    }
    await upsertSummary({
      workspaceId: job.workspaceId,
      jobId: job.jobId,
      rows: result.data.total_rows,
      status: result.data.status,
    });
  });
}
