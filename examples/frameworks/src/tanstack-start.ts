import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { companyLookup } from "./lookup";

// TanStack Start: a server function the app can invoke with a company domain.
export const companyFn = createServerFn({ method: "GET" })
  .validator(z.object({ domain: z.string().min(1).max(253) }))
  .handler(async ({ data }) => {
    const { body } = await companyLookup(data.domain);
    if (body.error) {
      return { error: body.error };
    }
    return {
      found: body.found,
      name: body.company?.company_name ?? null,
      domain: body.company?.company_domain ?? null,
    };
  });
