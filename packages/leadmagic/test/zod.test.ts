import { describe, expect, it } from "vitest";
import {
  companyFundingInputSchema,
  enrichCompanyInputSchema,
  findEmailInputSchema,
  validateEmailInputSchema,
} from "../src/zod";

describe("optional Zod product inputs", () => {
  it("validates and trims addresses", () => {
    expect(validateEmailInputSchema.parse(" ada@example.com ")).toBe(
      "ada@example.com"
    );
    expect(validateEmailInputSchema.safeParse("not-an-address").success).toBe(
      false
    );
  });
  it("requires a person profile or a name with an employer", () => {
    expect(
      findEmailInputSchema.safeParse({ companyName: "Example" }).success
    ).toBe(false);
    expect(
      findEmailInputSchema.parse({
        lastName: " Lovelace ",
        domain: "example.com",
      }).lastName
    ).toBe("Lovelace");
    expect(
      findEmailInputSchema.safeParse({
        profileUrl: "https://linkedin.com/in/sample",
      }).success
    ).toBe(true);
  });
  it("distinguishes company enrichment and funding identifiers", () => {
    expect(
      enrichCompanyInputSchema.safeParse({
        linkedinUrl: "https://linkedin.com/company/example",
      }).success
    ).toBe(true);
    expect(
      companyFundingInputSchema.safeParse({
        linkedinUrl: "https://linkedin.com/company/example",
      }).success
    ).toBe(false);
    expect(companyFundingInputSchema.parse({ name: " Example " })).toEqual({
      name: "Example",
    });
  });
});
