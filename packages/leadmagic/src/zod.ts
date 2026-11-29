import { z } from "zod";
import type { FindCompanyInput } from "./resources/company";
import type { FindEmailInput } from "./resources/finder";
import { hasFinderIdentity } from "./resources/finder";
import type { CompanyFundingInput } from "./resources/funding";

const text = z.string().trim().min(1).optional();

/** Schema for the address passed to validateEmail. */
export const validateEmailInputSchema: z.ZodType<string> = z
  .string()
  .trim()
  .max(320)
  .pipe(z.email());

export const findEmailInputSchema: z.ZodType<FindEmailInput> = z
  .object({
    firstName: text,
    lastName: text,
    fullName: text,
    domain: text,
    companyName: text,
    profileUrl: text,
    allowDomainMismatch: z.boolean().optional(),
  })
  .refine(
    hasFinderIdentity,
    "Pass a person profile URL, or a name with a company."
  );

export const enrichCompanyInputSchema: z.ZodType<FindCompanyInput> = z
  .object({
    name: text,
    domain: text,
    linkedinUrl: text,
  })
  .refine(
    (input) => Boolean(input.name || input.domain || input.linkedinUrl),
    "Pass a company name, domain or profile URL."
  );

export const companyFundingInputSchema: z.ZodType<CompanyFundingInput> = z
  .object({
    domain: text,
    name: text,
  })
  .refine(
    (input) => Boolean(input.name || input.domain),
    "Pass a company name or domain."
  );
