import type { RequestOptions, Result, TransportConfig } from "../http";
import { invalidInput, send, unexpectedResponse } from "../http";
import type { Fields } from "./fields";
import { creditsField, isRecord, textField } from "./fields";
import type { WireRequests } from "./wire";
import { paths } from "./wire";

export interface CompanyFundingInput {
  domain?: string;
  name?: string;
}

export interface FundingRound {
  /** The amount as reported by the data source. Null for an undisclosed amount. */
  amount: string | null;
  date: string;
  investors: string[];
  round: string;
}

interface CompanyNewsItem {
  date?: string;
  source?: string;
  title?: string;
}

export interface CompanyFunding {
  acquisitions?: {
    companyName?: string;
    acquisitionDate?: string;
    description?: string;
    source?: string;
  }[];
  basicInfo: {
    companyName: string | null;
    primaryDomain?: string | null;
    shortName?: string | null;
    headquarters?: {
      city?: string | null;
      state?: string | null;
      country?: string | null;
      fullAddress?: string | null;
    };
    phone?: string | null;
    status?: string | null;
    followers?: string | number | null;
    ownership?: string | null;
    description?: string | null;
    founded?: string | number | null;
    [field: string]: unknown;
  };
  companySize?: {
    employees?: string | number;
    employeeRange?: string;
    employeeGrowth?: string | number;
  };
  financialInfo: {
    totalFunding?: number | string | null;
    formattedFunding?: string | null;
    revenue?: number | string | null;
    formattedRevenue?: string | null;
    lastFundingRound: FundingRound | null;
    fundingHistory: FundingRound[];
    [field: string]: unknown;
  };
  industryAndSectors?: {
    industrySectors?: string[];
    industries?: string[];
    technologyStack?: string | string[];
  };
  keyHighlights?: {
    type?: string;
    text?: string;
    date?: string;
    src?: string;
    source?: string;
  }[];
  leadership?: {
    ceo?: {
      firstName?: string;
      lastName?: string;
      designation?: string;
      linkedIn?: string;
      b2b_profile?: string;
      twitter?: string;
    } | null;
  };
  news?: CompanyNewsItem[];
  pressReleases?: CompanyNewsItem[];
  socialMedia?: { platform?: string; url?: string }[];
  summarySection?: string;
  topCompetitors?: {
    name?: string;
    revenue?: string;
    employees?: string;
    totalFunding?: string;
    website?: string;
    founded?: string;
    ownership?: string;
    headquarters?: CompanyFunding["basicInfo"]["headquarters"];
  }[];
  [field: string]: unknown;
}

export type CompanyFundingLookup = (
  | { found: true; funding: CompanyFunding }
  | { found: false; funding: null }
) & { credits_consumed: number; message?: string };

export type GetCompanyFundingResult = Result<CompanyFundingLookup>;

function fundingRound(raw: unknown): FundingRound | undefined {
  if (
    !isRecord(raw) ||
    typeof raw.round !== "string" ||
    typeof raw.date !== "string"
  ) {
    return;
  }
  const { amount } = raw;
  if (
    amount !== null &&
    typeof amount !== "number" &&
    typeof amount !== "string"
  ) {
    return;
  }
  const investors: unknown = raw.investors ?? [];
  if (
    !(
      Array.isArray(investors) &&
      investors.every((value): value is string => typeof value === "string")
    )
  ) {
    return;
  }
  return {
    round: raw.round,
    date: raw.date,
    amount: amount === null ? null : String(amount),
    investors,
  };
}

function fundingLookup(body: Fields): CompanyFundingLookup | undefined {
  const credits = creditsField(body.credits_consumed);
  if (credits === undefined) {
    return;
  }
  const noMatch = {
    found: false,
    funding: null,
    credits_consumed: credits,
  } as const;
  const basic = body.basicInfo;
  const financial = body.financialInfo;
  if (!(isRecord(basic) && isRecord(financial))) {
    if (
      !(basic || financial) &&
      credits === 0 &&
      typeof body.message === "string" &&
      body.message.toLowerCase().includes("not found")
    ) {
      return { ...noMatch, message: body.message };
    }
    return;
  }
  // The public Sandbox and older examples put the history at the root.
  const rawHistory = financial.fundingHistory ?? body.fundingHistory;
  if (!Array.isArray(rawHistory)) {
    return;
  }
  const history: FundingRound[] = [];
  for (const raw of rawHistory) {
    const round = fundingRound(raw);
    if (!round) {
      return;
    }
    history.push(round);
  }
  const companyName = textField(basic.companyName) ?? null;
  if (history.length === 0 && (!companyName || companyName === "N/A")) {
    return noMatch;
  }
  const latest = financial.lastFundingRound;
  const lastFundingRound =
    latest === null || latest === undefined || typeof latest === "string"
      ? null
      : fundingRound(latest);
  if (lastFundingRound === undefined) {
    return;
  }
  return {
    found: true,
    credits_consumed: credits,
    funding: {
      ...body,
      basicInfo: { ...basic, companyName },
      financialInfo: {
        ...financial,
        fundingHistory: history,
        lastFundingRound,
      },
    },
  };
}

export async function getCompanyFundingWith(
  config: TransportConfig,
  input: CompanyFundingInput | null | undefined,
  options?: RequestOptions
): Promise<GetCompanyFundingResult> {
  const domain = textField(input?.domain);
  const name = textField(input?.name);
  if (!(domain || name)) {
    return invalidInput(config, "Pass a company domain or name.", [
      "domain",
      "name",
    ]);
  }
  const result = await send<Fields>(
    config,
    "POST",
    paths.getCompanyFunding,
    {
      company_domain: domain,
      company_name: name,
    } satisfies WireRequests["getCompanyFunding"],
    options
  );
  if (result.error) {
    return result;
  }
  const data = isRecord(result.data) ? fundingLookup(result.data) : undefined;
  return data ? { ...result, data } : unexpectedResponse(result.meta);
}
