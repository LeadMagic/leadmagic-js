import type { EmailStatus, EmailValidation } from "../resources/email";
import type { CompanyFunding, FundingRound } from "../resources/funding";

type JsonObject = Record<string, unknown>;
type Identifier<K extends string> = { [P in K]: Record<P, string> }[K];
type CompanyIdentity = Identifier<"company_domain" | "domain" | "company_name">;
type FinderIdentity =
  | { profile_url: string }
  | (Identifier<"full_name" | "first_name" | "last_name"> & CompanyIdentity);

export interface BulkProductInputs {
  company_finder: CompanyIdentity | { profile_url: string };
  company_funding: CompanyIdentity;
  company_search: CompanyIdentity | { profile_url: string };
  email_finder: FinderIdentity;
  email_validation: { email: string };
}

/** The bulk worker returns the upstream product's fields on each row. */
export interface BulkProductOutputs {
  company_finder: {
    companyName?: string | null;
    companyId?: number | null;
    employeeCount?: number | null;
    websiteUrl?: string | null;
    industry?: string | null;
    message?: string;
    credits_consumed?: number;
  } & JsonObject;
  company_funding: {
    basicInfo?: Partial<CompanyFunding["basicInfo"]> | null;
    financialInfo?: {
      totalFunding?: number | string | null;
      formattedFunding?: string | null;
      revenue?: number | string | null;
      formattedRevenue?: string | null;
      lastFundingRound?: Partial<FundingRound> | null;
      fundingHistory?: Partial<FundingRound>[] | null;
    } | null;
    fundingHistory?: Partial<FundingRound>[] | null;
    message?: string;
    credits_consumed?: number;
  } & JsonObject;
  company_search: BulkProductOutputs["company_finder"];
  email_finder: {
    email?: string | null;
    status?: EmailStatus | null;
    retryable?: boolean;
    code?: string;
    domain?: string | null;
    company_name?: string | null;
    credits_consumed?: number;
    message?: string;
  } & JsonObject;
  email_validation: Partial<Omit<EmailValidation, "verdict">> & JsonObject;
}

export type BulkProduct = keyof BulkProductInputs;
declare const jobProduct: unique symbol;
/** A returned job ID carries its row type. An ID restored from storage is also accepted. */
export type BulkJobId<P extends BulkProduct = BulkProduct> = string & {
  readonly [jobProduct]?: P;
};
export type BulkJobStatus =
  | "uploaded"
  | "ingesting"
  | "ingested"
  | "pending"
  | "queued"
  | "running"
  | "processing"
  | "pausing"
  | "paused"
  | "finalizing"
  | "completed"
  | "failed"
  | "canceled"
  | (string & Record<never, never>);
export type BulkRowStatus =
  | "pending"
  | "success"
  | "failed"
  | "skipped"
  | (string & Record<never, never>);
export type BulkColumnMapping = Record<
  string,
  { source: "column"; column: string } | { source: "static"; value: unknown }
>;
export interface BulkCallback {
  events?: ("completed" | "failed" | "canceled" | "progress" | "any")[];
  inlineResults?: boolean;
  metadata?: JsonObject;
  secret?: string;
  url: string;
}
interface SubmissionOptions<P extends BulkProduct> {
  allowDuplicate?: boolean;
  callback?: BulkCallback;
  fileName?: string;
  metadata?: JsonObject;
  presetId?: string;
  priority?: number;
  product: P;
}
type InlineSource<P extends BulkProduct> =
  | {
      rows: (BulkProductInputs[NoInfer<P>] & JsonObject)[];
      inputMapping?: never;
      csv?: never;
      fileUrl?: never;
      format?: never;
    }
  | {
      rows: JsonObject[];
      inputMapping: BulkColumnMapping;
      csv?: never;
      fileUrl?: never;
      format?: never;
    };
type FileFormat = "csv" | "json" | "jsonl";
export type BulkSubmitInput<P extends BulkProduct = BulkProduct> =
  SubmissionOptions<P> &
    (
      | InlineSource<P>
      | {
          csv: string;
          inputMapping?: BulkColumnMapping;
          rows?: never;
          fileUrl?: never;
          format?: never;
        }
      | {
          fileUrl: string;
          inputMapping?: BulkColumnMapping;
          format?: FileFormat;
          rows?: never;
          csv?: never;
        }
    );
export type BulkUploadInput<P extends BulkProduct = BulkProduct> =
  SubmissionOptions<P> & {
    file: Blob;
    inputMapping?: BulkColumnMapping;
    format?: FileFormat;
  };

export interface BulkJobLinks {
  downloadUrl: string;
  errorsUrl: string;
  eventsUrl: string;
  exp: number;
  progressUrl: string;
  resultsUrl: string;
  statusUrl: string;
  streamUrl: string;
  token: string;
  wsUrl: string;
}
export interface BulkSubmission<P extends BulkProduct = BulkProduct>
  extends BulkJobLinks {
  endpoint: string | null;
  jobId: BulkJobId<P>;
  product: P;
  queue: { position: number; started: boolean; queuedAt: string };
  status: BulkJobStatus;
  totalRows: number;
}
export interface BulkValidation {
  endpoint: string | null;
  format: string | null;
  headers: string[];
  inputMapping: BulkColumnMapping;
  presetId: string | null;
  previewRows: JsonObject[];
  product: string;
  totalRows: number;
  warnings: {
    code: string;
    message: string;
    product: string;
    affectedRows: number;
    totalRows: number;
  }[];
}
export interface BulkJobSummary {
  completed_at: string | null;
  created_at: string;
  failed_items: number;
  file_name: string | null;
  job_id: string;
  last_progress_at: string | null;
  processed_items: number;
  products: string[] | null;
  started_at: string | null;
  status: BulkJobStatus;
  submission_endpoint: string | null;
  submission_product: string | null;
  succeeded_items: number;
  total_credits_consumed: string | null;
  total_rows: number;
}
export interface BulkJob extends BulkJobSummary {
  execution_mode: string | null;
  links: BulkJobLinks;
  priority: number | null;
  skipped_items: number;
  total_duration_ms: number | null;
}
export interface BulkList {
  jobs: BulkJobSummary[];
  limit: number;
  offset: number;
}
export interface BulkRow<P extends BulkProduct = BulkProduct> {
  completed_at: string | null;
  credits_consumed: string | null;
  error_message: string | null;
  http_status_code: number | null;
  id: string;
  lm_input: (BulkProductInputs[P] & JsonObject) | null;
  lm_output: BulkProductOutputs[P] | null;
  response_time_ms: number | null;
  row_index: number;
  status: BulkRowStatus;
}
export type BulkFailedRow = Pick<
  BulkRow,
  | "id"
  | "row_index"
  | "lm_input"
  | "error_message"
  | "http_status_code"
  | "completed_at"
>;
export interface BulkRows<T> {
  limit: number;
  offset: number;
  rows: T[];
}
export interface BulkEvent {
  created_at: string;
  event_type: string;
  id: string;
  level: string | null;
  message: string | null;
  payload?: unknown;
}
export interface BulkListQuery {
  limit?: number;
  offset?: number;
  product?: string;
  status?: BulkJobStatus;
}
export interface BulkRowsQuery {
  limit?: number;
  offset?: number;
  status?: BulkRowStatus;
}
export type BulkRestartInput =
  | { mode: "full" | "failed_only" | "unstick"; recheckUnverified?: boolean }
  | { mode: "from_row"; startRowIndex: number; recheckUnverified?: boolean }
  | {
      mode: "from_shard";
      startShardIndex: number;
      recheckUnverified?: boolean;
    };
export interface BulkWaitOptions {
  onProgress?: (job: BulkJob) => void;
  pollIntervalMs?: number;
  signal?: AbortSignal;
  timeoutMs?: number;
}
export interface BulkPagingOptions {
  maxItems?: number;
  offset?: number;
  pageSize?: number;
  signal?: AbortSignal;
  status?: BulkRowStatus;
}
export interface BulkCapabilities {
  features: Record<string, boolean>;
  limits: {
    maxInlineRows: number;
    maxSourceBytes: number;
    defaultShardSize: number;
    maxShardSize: number;
  };
  submission: {
    routes: Record<string, string>;
    executionModes: string[];
    callbackEvents: string[];
  };
  version: string;
}
export interface BulkRestart {
  jobId: string;
  mode: BulkRestartInput["mode"];
  resetRowCount: number;
  restarted: boolean;
  started: boolean;
}
export function isFinalStatus(status: string): boolean {
  return status === "completed" || status === "failed" || status === "canceled";
}
