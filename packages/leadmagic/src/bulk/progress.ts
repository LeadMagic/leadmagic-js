import type { BulkJobStatus } from "./types";
import { isFinalStatus } from "./types";
import { isObject } from "./validation";

export interface BulkProgressMessage {
  completedBatches?: number;
  failedItems: number;
  /** True once the job is `completed`, `failed` or `canceled`. */
  isTerminal: boolean;
  jobId: string;
  processedItems: number;
  /** 0 to 99 while running, 100 when done. */
  progressPercent: number;
  /** Rows finished since the last message, when the job sends them. */
  results?: {
    data: unknown;
    error: string | null;
    product?: string;
    rowId: string;
    status: string;
  }[];
  stats?: {
    creditsConsumed: number;
    failedItems: number;
    processedItems: number;
    skipped: number;
    succeededItems: number;
    totalItems: number;
    totalRows: number;
  };
  status: BulkJobStatus;
  succeededItems: number;
  totalBatches?: number;
  totalItems: number;
  totalRows?: number;
  type: "progress";
}

export type BulkStreamMessage =
  | { jobId: string; type: "ready" }
  | BulkProgressMessage
  | { code?: string; jobId: string; message: string; type: "error" }
  /** The server stopped the stream; do not reopen it. */
  | {
      jobId: string;
      reason:
        | "budget_exceeded"
        | "lifetime_exceeded"
        | "backpressure"
        | "enqueue_failures"
        | "upstream_error"
        | "client_cancelled"
        /** The connection ended without a reason. */
        | "ended"
        | (string & Record<never, never>);
      type: "closed";
    };

const num = (value: unknown): number =>
  typeof value === "number" && Number.isFinite(value) ? value : 0;
const DEFAULT_CLOSE_REASON = { end: "ended", kill: "upstream_error" } as const;

/** One stream frame as a message, or null for frames to skip. */
export function toStreamMessage(
  event: string,
  data: unknown,
  jobId: string
): BulkStreamMessage | null {
  const d = isObject(data) ? data : {};
  if (
    (d.jobId !== undefined && d.jobId !== jobId) ||
    (d.job_id !== undefined && d.job_id !== jobId)
  ) {
    return null;
  }
  if (event === "ready") {
    return { type: "ready", jobId };
  }
  if (event === "kill" || event === "end") {
    return {
      type: "closed",
      jobId,
      reason:
        typeof d.reason === "string" ? d.reason : DEFAULT_CLOSE_REASON[event],
    };
  }
  if (d.type === "progress" || d.type === "error") {
    return { ...d, jobId } as unknown as BulkStreamMessage;
  }
  // A job snapshot, as the Sandbox sends: read it as progress.
  if (typeof d.status === "string" && "total_rows" in d) {
    const done = isFinalStatus(d.status);
    const total = num(d.total_rows);
    const processed = num(d.processed_items);
    return {
      type: "progress",
      jobId,
      status: d.status,
      isTerminal: done,
      processedItems: processed,
      totalItems: total,
      succeededItems: num(d.succeeded_items),
      failedItems: num(d.failed_items),
      progressPercent: done
        ? 100
        : Math.min(99, total ? Math.floor((processed / total) * 100) : 0),
    };
  }
  return null;
}
