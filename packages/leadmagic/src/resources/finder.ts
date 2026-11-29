import type { RequestOptions, Result, TransportConfig } from "../http";
import { invalidInput, send, unexpectedResponse } from "../http";
import type { EmailCompanyLocation, EmailStatus } from "./email";
import { creditsField, isRecord, textField } from "./fields";
import type { WireRequests } from "./wire";
import { paths } from "./wire";

export interface FindEmailInput {
  /** Include an address at a different employer domain when the API can verify it. */
  allowDomainMismatch?: boolean;
  companyName?: string;
  domain?: string;
  firstName?: string;
  fullName?: string;
  lastName?: string;
  /** A person's public LinkedIn profile is sufficient on its own. */
  profileUrl?: string;
}

export type FindEmailOptions = RequestOptions;

interface FinderDetails {
  code?: string;
  company_facebook_url?: string | null;
  company_founded?: number | null;
  company_industry?: string | null;
  company_linkedin_id?: string | null;
  company_linkedin_url?: string | null;
  company_location?: EmailCompanyLocation | null;
  company_name?: string | null;
  company_profile_id?: string | null;
  company_profile_url?: string | null;
  company_size?: string | null;
  company_twitter_url?: string | null;
  company_type?: string | null;
  credits_consumed: number;
  domain?: string | null;
  domain_mismatch?: boolean;
  employment_verified?: boolean | null;
  extended_info?: Record<string, unknown>;
  first_name?: string | null;
  has_mx?: boolean;
  last_name?: string | null;
  message: string;
  mx_gateway?: string | null;
  mx_gateway_type?: string | null;
  mx_provider?: string | null;
  mx_record?: string | null;
  mx_records_full?: { priority: number; exchange: string }[];
  mx_security_gateway?: boolean;
  mx_status?: "present" | "absent" | "unknown";
  pipeline_version?: string;
  processed_at?: string;
  requested_domain?: string | null;
  validation_path_code?: string;
  verification?: Record<string, unknown>;
  [field: string]: unknown;
}

export type EmailLookup = FinderDetails &
  (
    | { found: true; email: string; status: EmailStatus; retryable?: false }
    | {
        found: false;
        email: null;
        status: null | "unknown";
        retryable?: boolean;
      }
  );
export type FindEmailResult = Result<EmailLookup>;

export function hasFinderIdentity(
  input: FindEmailInput | null | undefined
): boolean {
  return Boolean(
    textField(input?.profileUrl) ||
      ((textField(input?.firstName) ||
        textField(input?.lastName) ||
        textField(input?.fullName)) &&
        (textField(input?.domain) || textField(input?.companyName)))
  );
}

export async function findEmailWith(
  config: TransportConfig,
  input: FindEmailInput,
  options: FindEmailOptions = {}
): Promise<FindEmailResult> {
  if (!hasFinderIdentity(input)) {
    return invalidInput(
      config,
      "Pass a profileUrl, or a name with a domain or companyName.",
      [
        "profileUrl",
        "firstName",
        "lastName",
        "fullName",
        "domain",
        "companyName",
      ]
    );
  }
  const result = await send<Record<string, unknown>>(
    config,
    "POST",
    paths.findEmail,
    {
      first_name: textField(input.firstName),
      last_name: textField(input.lastName),
      full_name: textField(input.fullName),
      profile_url: textField(input.profileUrl),
      domain: textField(input.domain),
      company_name: textField(input.companyName),
      allow_domain_mismatch: input.allowDomainMismatch,
    } satisfies WireRequests["findEmail"],
    options
  );
  if (result.error) {
    return result;
  }
  const body = result.data;
  if (!isRecord(body) || typeof body.message !== "string") {
    return unexpectedResponse(result.meta);
  }
  const credits = creditsField(body.credits_consumed);
  if (credits === undefined) {
    return unexpectedResponse(result.meta);
  }
  const details = { ...body, credits_consumed: credits, message: body.message };
  const email = textField(body.email);
  if (email && typeof body.status === "string") {
    return {
      ...result,
      data: {
        ...details,
        found: true,
        email,
        status:
          body.status === "valid" || body.status === "invalid"
            ? body.status
            : "unknown",
      },
    };
  }
  if (
    body.email !== null ||
    !(
      body.status === null ||
      body.status === "not_found" ||
      body.status === "unknown"
    )
  ) {
    return unexpectedResponse(result.meta);
  }
  return {
    ...result,
    data: {
      ...details,
      found: false,
      email: null,
      status: body.status === "unknown" ? "unknown" : null,
      retryable: body.retryable === true,
    },
  };
}
