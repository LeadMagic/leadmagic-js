import type { RequestOptions, Result, TransportConfig } from "../http";
import { invalidInput, send, unexpectedResponse } from "../http";
import type { Fields } from "./fields";
import { isRecord, textField } from "./fields";
import type { WireRequests } from "./wire";
import { paths } from "./wire";

/**
 * A company record from `POST /v3/companies/search`. Field availability depends on the company.
 */
export interface Company {
  abm_tech?: string | null;
  analytics_tech?: string | null;
  app_security_tech?: string | null;
  category?: string[] | null;
  cloud_provider_tech?: string | null;
  cloud_security_tech?: string | null;
  cms_tech?: string | null;
  company_about?: string | null;
  company_domain?: string | null;
  company_entity_type?: string | null;
  company_headline?: string | null;
  company_industry_linkedin?: string | null;
  company_legal_type?: string | null;
  company_martech?: string | null;
  company_name?: string | null;
  company_phone?: string | null;
  company_website?: string | null;
  contacts_with_email?: number | null;
  contacts_with_phone?: number | null;
  conversation_intelligence_tech?: string | null;
  crm_tech?: string | null;
  development_tech?: string | null;
  domain_tld?: string | null;
  ecommerce_tech?: string | null;
  email_hosting_tech?: string | null;
  email_security_tech?: string | null;
  employee_max?: number | null;
  employee_min?: number | null;
  employee_range?: string | null;
  erp_tech?: string | null;
  founded_year?: number | null;
  funding_investor_count?: number | null;
  growth_rate?: number | null;
  has_tech_stack?: boolean | null;
  hq_city?: string | null;
  hq_continent?: string | null;
  hq_country?: string | null;
  hq_country_code?: string | null;
  hq_postcode?: string | null;
  hq_region?: string | null;
  hq_state?: string | null;
  hq_street?: string | null;
  last_funding_amount?: number | null;
  last_funding_date?: string | null;
  last_funding_type?: string | null;
  lead_investors?: string | null;
  linkedin_claimed?: boolean | null;
  linkedin_employee_count?: number | null;
  linkedin_followers?: number | null;
  linkedin_url?: string | null;
  location_city?: string | null;
  location_country_code?: string | null;
  location_region?: string | null;
  location_state_code?: string | null;
  marketing_automation_tech?: string | null;
  naics_code?: string | null;
  naics_description?: string | null;
  predicted_naics_2022_code?: string | null;
  profile_completeness_score?: number | null;
  revenue_max?: string | null;
  revenue_min?: string | null;
  revenue_range?: string | null;
  sales_automation_tech?: string | null;
  sic_code?: string | null;
  sic_description?: string | null;
  specialties?: string | null;
  total_app_reviews?: number | null;
  total_contacts?: number | null;
  total_funding?: number | null;
  valid_email_count?: number | null;
  website_active?: boolean | null;
  website_for_sale?: boolean | null;
  [field: string]: unknown;
}

export interface CompanyLookup {
  /** Null when no company matched (not billed). */
  company: Company | null;
  /** Credits reported for this lookup, including any workspace entitlement. */
  credits_consumed: number;
  found: boolean;
}

export interface FindCompanyInput {
  /** Company domain or website, e.g. `stripe.com`. Preferred. */
  domain?: string;
  /** Company LinkedIn URL. */
  linkedinUrl?: string;
  /** Company name; least precise. */
  name?: string;
}

/** What `findCompany` resolves to. Check `error` and `data` narrows to {@link CompanyLookup}. */
export type FindCompanyResult = Result<CompanyLookup>;

/** Reads the one-company and list responses, including the Sandbox empty company shell. */
function companyFrom(body: Fields): Company | null | undefined {
  if (body.companies !== undefined && !Array.isArray(body.companies)) {
    return;
  }
  const first: unknown = body.companies?.[0];
  if (first !== undefined && !isRecord(first)) {
    return;
  }
  if (isRecord(first) && Object.keys(first).length > 0) {
    return first;
  }
  if (isRecord(body.company) && Object.keys(body.company).length > 0) {
    return body.company;
  }
  if (
    body.company === null ||
    body.found === false ||
    (Array.isArray(body.companies) && body.companies.length === 0)
  ) {
    return null;
  }
}

export async function findCompanyWith(
  config: TransportConfig,
  input: FindCompanyInput | null | undefined,
  options?: RequestOptions
): Promise<FindCompanyResult> {
  const domain = textField(input?.domain);
  const name = textField(input?.name);
  const profileUrl = textField(input?.linkedinUrl);
  if (!(domain || name || profileUrl)) {
    return invalidInput(config, "Pass a domain, name or linkedinUrl.", [
      "domain",
      "name",
      "linkedinUrl",
    ]);
  }
  const result = await send<Fields>(
    config,
    "POST",
    paths.enrichCompany,
    {
      company_domain: domain,
      company_name: name,
      profile_url: profileUrl,
    } satisfies WireRequests["enrichCompany"],
    options
  );
  if (result.error) {
    return result;
  }
  const company = isRecord(result.data) ? companyFrom(result.data) : undefined;
  if (company === undefined) {
    return unexpectedResponse(result.meta);
  }
  return {
    ...result,
    data: {
      found: company !== null,
      company,
      credits_consumed: result.meta.credits.consumed ?? 0,
    },
  };
}
