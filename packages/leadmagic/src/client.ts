import { resolveConfig } from "./env";
import type { RequestOptions, TransportConfig } from "./http";
import type { FindCompanyInput, FindCompanyResult } from "./resources/company";
import { findCompanyWith } from "./resources/company";
import type { GetCreditsResult } from "./resources/credits";
import { getCreditsWith } from "./resources/credits";
import type {
  ValidateEmailOptions,
  ValidateEmailResult,
} from "./resources/email";
import { validateEmailWith } from "./resources/email";

import type {
  FindEmailInput,
  FindEmailOptions,
  FindEmailResult,
} from "./resources/finder";
import { findEmailWith } from "./resources/finder";
import type {
  CompanyFundingInput,
  GetCompanyFundingResult,
} from "./resources/funding";
import { getCompanyFundingWith } from "./resources/funding";

export interface LeadMagicOptions {
  /** Defaults to `process.env.LEADMAGIC_API_KEY`. Never pass a key to browser code. */
  apiKey?: string;
  /** Defaults to `https://api.leadmagic.io`, or the Sandbox when `sandbox` is on. */
  baseUrl?: string;
  /** Custom fetch, e.g. for tests or proxies. Defaults to the global `fetch`. */
  fetch?: typeof fetch;
  /** Extra headers sent with every request. */
  headers?: Record<string, string>;
  /** Maximum decoded bytes for one JSON response. Default 16 MiB. Streaming downloads are read on demand. */
  maxResponseBytes?: number;
  /** Retries for 429, 502, 503, 504 and network errors. Default 2. */
  maxRetries?: number;
  /**
   * Use the public Sandbox: synthetic data, no key, no credits. Defaults to
   * `LEADMAGIC_SANDBOX=1`.
   */
  sandbox?: boolean;
  /** Overall budget per call, retries included. Default 35000 ms for Finder and 10000 ms for other calls. */
  timeoutMs?: number;
}

export interface LeadMagicClient {
  /** Look up one company by domain, name or company profile URL. */
  enrichCompany: LeadMagicClient["findCompany"];
  /** Look up one company by domain, name or LinkedIn URL. 1 credit when found. */
  findCompany: (
    input: FindCompanyInput,
    options?: RequestOptions
  ) => Promise<FindCompanyResult>;
  /** Find one verified work address by person and employer, or by profile URL. */
  findEmail: (
    input: FindEmailInput,
    options?: FindEmailOptions
  ) => Promise<FindEmailResult>;
  /** Funding profile including investments and investors. */
  getCompanyFunding: (
    input: CompanyFundingInput,
    options?: RequestOptions
  ) => Promise<GetCompanyFundingResult>;
  /** Credit balance. Free. */
  getCredits: (options?: RequestOptions) => Promise<GetCreditsResult>;
  /** True when this client talks to the Sandbox. */
  readonly sandbox: boolean;
  /** Validate one email address. 0.25 credits for `valid` or `invalid`; `unknown` is free. */
  validateEmail: (
    email: string,
    options?: ValidateEmailOptions
  ) => Promise<ValidateEmailResult>;
}

const DEFAULT_TIMEOUT_MS = 10_000;
const FINDER_TIMEOUT_MS = 35_000;
const DEFAULT_MAX_RETRIES = 2;

export function createTransport(
  options: LeadMagicOptions = {}
): TransportConfig {
  const resolved = resolveConfig(options);
  const fetchImpl = options.fetch ?? globalThis.fetch;
  if (typeof fetchImpl !== "function") {
    throw new TypeError(
      "No fetch implementation found. Use Node 20+ or pass { fetch }."
    );
  }
  const maxResponseBytes = options.maxResponseBytes ?? 16 * 1024 * 1024;
  if (!Number.isSafeInteger(maxResponseBytes) || maxResponseBytes < 1) {
    throw new RangeError("maxResponseBytes must be a positive safe integer.");
  }
  return {
    ...resolved,
    maxResponseBytes,
    fetch: fetchImpl.bind(globalThis),
    headers: options.headers ?? {},
    maxRetries: options.maxRetries ?? DEFAULT_MAX_RETRIES,
    timeoutMs: options.timeoutMs ?? DEFAULT_TIMEOUT_MS,
  };
}

/**
 * Creates a client. Throws a `config` {@link LeadMagicError} straight away if
 * the key is missing or would be exposed to the browser; every API failure
 * after that comes back as `{ error }` instead of throwing.
 */
export function createClient(options: LeadMagicOptions = {}): LeadMagicClient {
  const config = createTransport(options);
  const finderConfig =
    options.timeoutMs === undefined
      ? { ...config, timeoutMs: FINDER_TIMEOUT_MS }
      : config;
  const enrichCompany = (input: FindCompanyInput, opts?: RequestOptions) =>
    findCompanyWith(config, input, opts);
  return {
    sandbox: config.sandbox,
    validateEmail: (email, opts) => validateEmailWith(config, email, opts),
    findCompany: enrichCompany,
    enrichCompany,
    findEmail: (input, opts) => findEmailWith(finderConfig, input, opts),
    getCompanyFunding: (input, opts) =>
      getCompanyFundingWith(config, input, opts),
    getCredits: (opts) => getCreditsWith(config, opts),
  };
}

/** Validate one email address with the key from `LEADMAGIC_API_KEY`. */
export function validateEmail(
  email: string,
  options?: ValidateEmailOptions
): Promise<ValidateEmailResult> {
  return validateEmailWith(createTransport(), email, options);
}

/** Look up one company with the key from `LEADMAGIC_API_KEY`. */
export function findCompany(
  input: FindCompanyInput,
  options?: RequestOptions
): Promise<FindCompanyResult> {
  return findCompanyWith(createTransport(), input, options);
}

/** Credit balance for the key in `LEADMAGIC_API_KEY`. */
export function getCredits(
  options?: RequestOptions
): Promise<GetCreditsResult> {
  return getCreditsWith(createTransport(), options);
}

/** Enrich one company using the configured API key. */
export const enrichCompany: typeof findCompany = findCompany;

/** Find a verified work email using the configured API key. */
export function findEmail(
  input: FindEmailInput,
  options?: FindEmailOptions
): Promise<FindEmailResult> {
  return findEmailWith(
    createTransport({ timeoutMs: FINDER_TIMEOUT_MS }),
    input,
    options
  );
}

/** Look up company funding using the configured API key. */
export function getCompanyFunding(
  input: CompanyFundingInput,
  options?: RequestOptions
): Promise<GetCompanyFundingResult> {
  return getCompanyFundingWith(createTransport(), input, options);
}
