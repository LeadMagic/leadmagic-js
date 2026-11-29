import { createBulkClient, isFinalStatus } from "@leadmagic/sdk/bulk";
import { FatalError, sleep } from "workflow";

async function readJob(jobId: string) {
  "use step";
  const result = await createBulkClient({ sandbox: true }).get(jobId);
  if (result.error) {
    throw new Error(result.error.code);
  }
  return {
    status: result.data.status,
    processed: result.data.processed_items,
    rows: result.data.total_rows,
  };
}

/** Start only after persisting the accepted job ID. Replayed steps only read that job. */
export async function followLeadMagicJob(jobId: string) {
  "use workflow";
  for (let attempt = 0; attempt < 120; attempt += 1) {
    // biome-ignore lint/performance/noAwaitInLoops: One durable read per interval.
    const job = await readJob(jobId);
    if (isFinalStatus(job.status)) {
      return job;
    }
    await sleep("30s");
  }
  throw new FatalError(
    "Polling deadline reached. The job can be resumed by ID."
  );
}
