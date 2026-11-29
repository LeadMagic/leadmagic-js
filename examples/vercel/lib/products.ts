export const products = {
  email_validation: {
    title: "Email Validation",
    method: "validateEmail",
    path: "/v1/people/email-validation",
    description: "Check whether a work email can receive mail.",
    sample: { email: "ada@example.com" },
    rows: [{ email: "ada@example.com" }, { email: "grace@example.org" }],
  },
  email_finder: {
    title: "Email Finder",
    method: "findEmail",
    path: "/v1/people/email-finder",
    description: "Find a professional email from a name and employer.",
    sample: { fullName: "Ada Example", domain: "example.com" },
    rows: [
      { full_name: "Ada Example", domain: "example.com" },
      { full_name: "Grace Example", domain: "example.org" },
    ],
  },
  company_finder: {
    title: "Company Enrichment",
    method: "enrichCompany",
    path: "/v3/companies/search",
    description: "Look up a company profile by its domain.",
    sample: { domain: "example.com" },
    rows: [
      { company_domain: "example.com" },
      { company_domain: "example.org" },
    ],
  },
  company_funding: {
    title: "Company Funding",
    method: "getCompanyFunding",
    path: "/v1/companies/company-funding",
    description: "Look up funding history, rounds, and investors.",
    sample: { domain: "example.com" },
    rows: [
      { company_domain: "example.com" },
      { company_domain: "example.org" },
    ],
  },
} as const;

export type Product = keyof typeof products;

export function isProduct(value: unknown): value is Product {
  return typeof value === "string" && Object.hasOwn(products, value);
}
