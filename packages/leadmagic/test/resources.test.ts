import { describe, expect, it, vi } from "vitest";
import { createClient } from "../src/index";
import { hangingReply, mockFetch, VALID_EMAIL_BODY } from "./helpers";

const apiKey = "lm_live_test";

describe("validateEmail", () => {
  it.each([
    ["valid", "deliverable"],
    ["invalid", "undeliverable"],
    ["unknown", "unknown"],
    ["catch_all", "unknown"],
    ["not_found", "unknown"],
  ])("maps email_status %s to %s", async (status, verdict) => {
    const mock = mockFetch({
      body: { ...VALID_EMAIL_BODY, email_status: status },
    });
    const { data } = await createClient({
      apiKey,
      fetch: mock.fetch,
    }).validateEmail("ada@stripe.com");
    expect(data?.verdict).toBe(verdict);
    expect(["valid", "invalid", "unknown"]).toContain(data?.email_status);
  });

  it("rejects non-addresses locally without spending a request", async () => {
    const mock = mockFetch({ body: VALID_EMAIL_BODY });
    const { error, meta } = await createClient({
      apiKey,
      fetch: mock.fetch,
    }).validateEmail("not an email");
    expect(error?.code).toBe("invalid_input");
    expect(error?.kind).toBe("invalid_input");
    expect(meta.credits.consumed).toBe(0);
    expect(mock.calls).toHaveLength(0);
  });

  it("sends the optional flags with API names", async () => {
    const mock = mockFetch({ body: VALID_EMAIL_BODY });
    await createClient({ apiKey, fetch: mock.fetch }).validateEmail(
      " ada@stripe.com ",
      {
        verificationPolicy: "strict",
        includeExtendedInfo: true,
        includeVerificationDetails: true,
      }
    );
    expect(mock.calls[0]?.body).toEqual({
      email: "ada@stripe.com",
      verification_policy: "strict",
      include_extended_info: true,
      include_verification_details: true,
    });
  });
});

describe("findCompany", () => {
  it("reads the single-lookup shape", async () => {
    const company = { company_domain: "stripe.com", company_name: "Stripe" };
    const mock = mockFetch({
      body: { found: true, company, companies: [company], credits_consumed: 1 },
    });
    const { data } = await createClient({
      apiKey,
      fetch: mock.fetch,
    }).findCompany({ domain: "stripe.com" });
    expect(data).toEqual({ found: true, company, credits_consumed: 1 });
    expect(mock.calls[0]?.url).toBe(
      "https://api.leadmagic.io/v3/companies/search"
    );
    expect(mock.calls[0]?.body).toEqual({ company_domain: "stripe.com" });
  });

  it("reads the list shape", async () => {
    const mock = mockFetch({
      body: {
        message: "Companies found",
        companies: [{ company_name: "Stripe" }],
      },
    });
    const { data } = await createClient({
      apiKey,
      fetch: mock.fetch,
    }).findCompany({ name: "Stripe" });
    expect(data?.found).toBe(true);
    expect(data?.company?.company_name).toBe("Stripe");
  });

  it("reports not found without an error", async () => {
    const mock = mockFetch({
      body: { found: false, company: null, credits_consumed: 0 },
    });
    const { data, error } = await createClient({
      apiKey,
      fetch: mock.fetch,
    }).findCompany({ domain: "nope.invalid" });
    expect(error).toBeNull();
    expect(data).toEqual({ found: false, company: null, credits_consumed: 0 });
  });

  it("needs at least one identifier", async () => {
    const mock = mockFetch({ body: {} });
    const { error } = await createClient({
      apiKey,
      fetch: mock.fetch,
    }).findCompany({});
    expect(error?.code).toBe("invalid_input");
    expect(mock.calls).toHaveLength(0);
  });
});

describe("getCredits", () => {
  it("prefers credits_available and reports frozen", async () => {
    const mock = mockFetch({
      body: { credits: 120, credits_available: 100, is_frozen: true },
    });
    const { data } = await createClient({
      apiKey,
      fetch: mock.fetch,
    }).getCredits();
    expect(data?.available).toBe(100);
    expect(data?.frozen).toBe(true);
    expect(mock.calls[0]?.method).toBe("GET");
    expect(mock.calls[0]?.headers["x-idempotency-key"]).toBeUndefined();
  });

  it("distinguishes a zero balance from a malformed response", async () => {
    const mock = mockFetch(
      { body: { credits: "0" } },
      { body: { message: "OK" } }
    );
    const client = createClient({ apiKey, fetch: mock.fetch });
    expect((await client.getCredits()).data?.available).toBe(0);
    expect((await client.getCredits()).error?.code).toBe("unexpected_response");
  });

  it("falls back to credits", async () => {
    const mock = mockFetch({ body: { credits: 2200 } });
    const { data } = await createClient({
      apiKey,
      fetch: mock.fetch,
    }).getCredits();
    expect(data?.available).toBe(2200);
  });
});

describe("findEmail", () => {
  const found = {
    email: "ada@example.com",
    status: "valid",
    credits_consumed: 1,
    message: "Email found.",
    requested_domain: "example.com",
    domain_mismatch: false,
  };

  it("sends a last name and employer, and preserves the actual cost", async () => {
    const mock = mockFetch({ body: found });
    const { data } = await createClient({
      apiKey,
      fetch: mock.fetch,
    }).findEmail({
      lastName: " Lovelace ",
      domain: "example.com",
      allowDomainMismatch: false,
    });
    expect(data).toMatchObject({ ...found, found: true });
    expect(mock.calls[0]).toMatchObject({
      url: "https://api.leadmagic.io/v1/people/email-finder",
      body: {
        last_name: "Lovelace",
        domain: "example.com",
        allow_domain_mismatch: false,
      },
    });
  });

  it.each([
    [null, false, null],
    ["not_found", false, null],
    ["unknown", true, "unknown"],
  ] as const)(
    "distinguishes a %s outcome",
    async (status, retryable, expectedStatus) => {
      const mock = mockFetch({
        body: {
          email: null,
          status,
          retryable,
          message: "No address.",
          credits_consumed: 0,
        },
      });
      const { data, error } = await createClient({
        apiKey,
        fetch: mock.fetch,
      }).findEmail({ profileUrl: "https://www.linkedin.com/in/sample" });
      expect(error).toBeNull();
      expect(data).toMatchObject({
        found: false,
        email: null,
        status: expectedStatus,
        retryable,
        credits_consumed: 0,
      });
      expect(mock.calls).toHaveLength(1);
    }
  );

  it.each([
    [undefined, undefined, 35_000],
    [200, undefined, 200],
    [200, 150, 150],
  ] as const)(
    "uses the right Finder timeout for client %s and call %s",
    async (clientTimeout, callTimeout, expected) => {
      vi.useFakeTimers();
      try {
        const mock = mockFetch(hangingReply);
        const client = createClient({
          apiKey,
          fetch: mock.fetch,
          maxRetries: 0,
          timeoutMs: clientTimeout,
        });
        const request = client.findEmail(
          { fullName: "Ada Example", domain: "example.com" },
          { timeoutMs: callTimeout }
        );
        await vi.advanceTimersByTimeAsync(expected);
        const result = await request;
        expect(result.error?.code).toBe("timeout");
        expect(result.error?.message).toContain(String(expected));
        expect(mock.calls).toHaveLength(1);
      } finally {
        vi.useRealTimers();
      }
    }
  );

  it("requires an employer for name-only lookups", async () => {
    const mock = mockFetch({ body: found });
    const { error } = await createClient({
      apiKey,
      fetch: mock.fetch,
    }).findEmail({ firstName: "Ada" });
    expect(error?.code).toBe("invalid_input");
    expect(mock.calls).toHaveLength(0);
  });
});

describe("getCompanyFunding", () => {
  const round = {
    round: "Series A",
    date: "2025-01-01",
    amount: null,
    investors: ["Example Ventures"],
  };
  it("preserves worker rounds and undisclosed amounts", async () => {
    const mock = mockFetch({
      body: {
        basicInfo: { companyName: "Example" },
        financialInfo: { fundingHistory: [round], lastFundingRound: round },
        credits_consumed: 3,
      },
    });
    const { data, meta } = await createClient({
      apiKey,
      fetch: mock.fetch,
    }).getCompanyFunding({ domain: " example.com " });
    expect(mock.calls[0]).toMatchObject({
      url: "https://api.leadmagic.io/v1/companies/company-funding",
      body: { company_domain: "example.com" },
    });
    expect(data?.funding?.financialInfo.fundingHistory).toEqual([round]);
    expect(data?.funding?.financialInfo.lastFundingRound).toEqual(round);
    expect(meta.credits.consumed).toBe(3);
  });

  it("reads top-level history and numeric round amounts used by the Sandbox", async () => {
    const mock = mockFetch({
      body: {
        basicInfo: { companyName: "Example" },
        financialInfo: { lastFundingRound: { ...round, amount: 100 } },
        fundingHistory: [{ ...round, amount: "$100" }],
        credits_consumed: 0,
      },
    });
    const { data } = await createClient({
      sandbox: true,
      fetch: mock.fetch,
    }).getCompanyFunding({ name: "Example" });
    expect(data?.funding?.financialInfo.fundingHistory[0]?.amount).toBe("$100");
    expect(data?.funding?.financialInfo.lastFundingRound?.amount).toBe("100");
  });

  it("keeps a matched profile with no rounds and the reported charge", async () => {
    const mock = mockFetch({
      body: {
        basicInfo: { companyName: "Example" },
        financialInfo: { fundingHistory: [], lastFundingRound: "N/A" },
        credits_consumed: 4,
      },
    });
    const { data } = await createClient({
      apiKey,
      fetch: mock.fetch,
    }).getCompanyFunding({ name: "Example" });
    expect(data).toMatchObject({
      found: true,
      credits_consumed: 4,
      funding: {
        financialInfo: { fundingHistory: [], lastFundingRound: null },
      },
    });
  });

  it.each([
    { message: "Company funding data not found", credits_consumed: 0 },
    {
      basicInfo: { companyName: null },
      financialInfo: {},
      fundingHistory: [],
      credits_consumed: 0,
    },
  ])("maps an empty result to a free miss", async (body) => {
    const mock = mockFetch({ body });
    const { data, error } = await createClient({
      sandbox: true,
      fetch: mock.fetch,
    }).getCompanyFunding({ name: "Example" });
    expect(error).toBeNull();
    expect(data).toMatchObject({
      found: false,
      funding: null,
      credits_consumed: 0,
    });
  });
});

describe("enrichment aliases and malformed responses", () => {
  it("reads an empty Sandbox company object as a miss", async () => {
    const mock = mockFetch({
      body: { found: false, companies: [], company: {}, credits_consumed: 0 },
    });
    const client = createClient({ sandbox: true, fetch: mock.fetch });
    expect(client.findCompany).toBe(client.enrichCompany);
    expect(
      (await client.enrichCompany({ domain: "example.com" })).data?.found
    ).toBe(false);
  });
  it("does not turn a malformed success into a free miss", async () => {
    const mock = mockFetch({
      body: {},
      headers: { "x-request-id": "req_malformed" },
    });
    const client = createClient({ apiKey, fetch: mock.fetch });
    const results = await Promise.all([
      client.enrichCompany({ name: "Example" }),
      client.findEmail({ fullName: "Ada Example", domain: "example.com" }),
      client.getCompanyFunding({ name: "Example" }),
      client.validateEmail("ada@example.com"),
    ]);
    for (const result of results) {
      expect(result.error?.code).toBe("unexpected_response");
      expect(result.meta.requestId).toBe("req_malformed");
    }
  });
});
