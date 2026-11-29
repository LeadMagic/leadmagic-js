import "server-only";
import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import type { LeadMagicOptions, Result } from "@leadmagic/sdk";
import { createClient } from "@leadmagic/sdk";
import type { BulkProductInputs } from "@leadmagic/sdk/bulk";
import { createBulkClient } from "@leadmagic/sdk/bulk";
import { getToken } from "@vercel/connect";
import { completionConfig } from "./completions";
import type { Product } from "./products";
import { isProduct } from "./products";
import { readRequestBytes } from "./request-body";

type Mode = "sandbox" | "operator";
const MAX_ROWS = 10;
const MAX_BYTES = 16_384;
const JOB_ID = /^[a-z\d_-]{1,180}$/iu;
const noStore = { "cache-control": "no-store" };
const sandboxOptions = {
  sandbox: true,
  baseUrl: "https://leadmagic.io/playground/api/sandbox",
};
function json(value: unknown, status = 200) {
  return Response.json(value, { status, headers: noStore });
}

function object(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function equalSecret(a: string, b: string): boolean {
  const digest = (s: string) => createHash("sha256").update(s).digest();
  return timingSafeEqual(digest(a), digest(b));
}

function operatorSecret(request: Request) {
  const secret = process.env.LEADMAGIC_OPERATOR_TOKEN;
  if (!secret) {
    return json({ error: "The operator API is disabled." }, 404);
  }
  const header = request.headers.get("authorization") ?? "";
  if (!equalSecret(header, `Bearer ${secret}`)) {
    return json({ error: "Operator authorization required." }, 401);
  }
  const receiptKey = process.env.LEADMAGIC_JOB_SECRET;
  if (!receiptKey || equalSecret(secret, receiptKey)) {
    return json(
      { error: "Configure an independent signing key for job receipts." },
      503
    );
  }
  return receiptKey;
}

async function clientOptions(mode: Mode): Promise<LeadMagicOptions> {
  if (mode === "sandbox") {
    return sandboxOptions;
  }
  const connector = process.env.LEADMAGIC_CONNECTOR_UID;
  const apiKey = connector
    ? await getToken(connector, { subject: { type: "app" } })
    : process.env.LEADMAGIC_API_KEY;
  if (!apiKey) {
    throw new Error("Missing operator credential");
  }
  return { sandbox: false, apiKey, baseUrl: "https://api.leadmagic.io" };
}

function jobReceipt(jobId: string, secret: string) {
  return createHmac("sha256", secret)
    .update("leadmagic-example/job/")
    .update(jobId)
    .digest("base64url");
}

function wireResult<T>(result: Result<T>) {
  if (result.error) {
    const { code, kind } = result.error;
    const { status } = result.meta;
    return json(
      {
        error: "LeadMagic could not complete the request.",
        kind,
        code,
        meta: result.meta,
      },
      status >= 400 && status <= 599 ? status : 502
    );
  }
  return json({ data: result.data, meta: result.meta });
}

function text(input: Record<string, unknown>, key: string) {
  const value = input[key];
  return typeof value === "string" && value.trim().length <= 512
    ? value.trim()
    : "";
}

async function lookup(
  product: Product,
  input: Record<string, unknown>,
  options: LeadMagicOptions,
  signal: AbortSignal
) {
  const client = createClient(options);
  const domain = text(input, "domain");
  switch (product) {
    case "email_validation":
      return wireResult(
        await client.validateEmail(text(input, "email"), { signal })
      );
    case "email_finder":
      return wireResult(
        await client.findEmail(
          { fullName: text(input, "fullName"), domain },
          { signal }
        )
      );
    case "company_finder":
      return wireResult(await client.enrichCompany({ domain }, { signal }));
    case "company_funding":
      return wireResult(await client.getCompanyFunding({ domain }, { signal }));
    default:
      return json({ error: "Unknown product." }, 400);
  }
}

type InputRow = BulkProductInputs[Product] & Record<string, unknown>;

function readRow(
  product: Product,
  row: Record<string, unknown>
): InputRow | null {
  if (product === "email_validation") {
    const email = text(row, "email");
    return email ? { email } : null;
  }
  const company_domain = text(row, "company_domain") || text(row, "domain");
  const profile_url = text(row, "profile_url");
  if (product === "email_finder") {
    if (profile_url) {
      return { profile_url };
    }
    const full_name = text(row, "full_name");
    return full_name && company_domain
      ? { full_name, domain: company_domain }
      : null;
  }
  return company_domain ? { company_domain } : null;
}

function readRows(product: Product, value: unknown): InputRow[] | null {
  if (!Array.isArray(value) || value.length < 1 || value.length > MAX_ROWS) {
    return null;
  }
  const rows: InputRow[] = [];
  for (const row of value) {
    if (!object(row)) {
      return null;
    }
    const input = readRow(product, row);
    if (!input) {
      return null;
    }
    rows.push(input);
  }
  return rows;
}

async function submit(
  product: Product,
  value: unknown,
  mode: Mode,
  secret: string,
  preview: boolean,
  signal: AbortSignal
) {
  const rows = readRows(product, value);
  if (!rows) {
    return json(
      { error: `Supply 1–${MAX_ROWS} rows with supported fields.` },
      400
    );
  }
  const options = await clientOptions(mode);
  const bulk = createBulkClient(options);
  const input = { product, rows };
  if (preview) {
    const result = await bulk.validate(input, { signal });
    if (options.sandbox && result.error?.code === "unexpected_response") {
      return json({
        data: {
          source: "local",
          note: "The hosted sandbox did not return mapped rows. These are the input rows checked by this example.",
          rows,
        },
        meta: { sandbox: true },
      });
    }
    if (result.error) {
      return wireResult(result);
    }
    const { headers, previewRows, warnings, totalRows } = result.data;
    return json({
      data: { headers, previewRows, warnings, totalRows },
      meta: result.meta,
    });
  }
  const callback = secret ? completionConfig()?.callback : undefined;
  const result = await bulk.submit({ ...input, callback }, { signal });
  if (result.error) {
    return wireResult(result);
  }
  const { jobId } = result.data;
  return json(
    {
      data: {
        jobId,
        ...(secret ? { receipt: jobReceipt(jobId, secret) } : {}),
      },
      meta: result.meta,
    },
    202
  );
}

async function readJson(request: Request): Promise<unknown> {
  const bytes = await readRequestBytes(request, MAX_BYTES);
  if (bytes instanceof Response) {
    return json(
      {
        error:
          bytes.status === 413
            ? "Send at most 16 KiB."
            : "Could not read the request body.",
      },
      bytes.status
    );
  }
  try {
    return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  } catch {
    return null;
  }
}

const statusFields = [
  "id",
  "jobId",
  "status",
  "product",
  "total_rows",
  "totalRows",
  "processed_items",
  "processedItems",
  "processed_rows",
  "success_count",
  "failed_count",
  "succeeded_items",
  "failed_items",
  "skipped_items",
  "total_credits_consumed",
  "submission_product",
  "credits_consumed",
  "creditsConsumed",
  "created_at",
  "completed_at",
] as const;

async function readJob(request: Request, mode: Mode, secret: string) {
  const url = new URL(request.url);
  const jobId = url.searchParams.get("jobId") ?? "";
  if (!JOB_ID.test(jobId)) {
    return json({ error: "Supply a valid job ID." }, 400);
  }
  if (
    secret &&
    !equalSecret(
      request.headers.get("x-leadmagic-job-receipt") ?? "",
      jobReceipt(jobId, secret)
    )
  ) {
    return json({ error: "Invalid job receipt." }, 403);
  }
  const bulk = createBulkClient(await clientOptions(mode));
  if (url.searchParams.get("format") === "csv") {
    const result = await bulk.download(jobId, { signal: request.signal });
    if (result.error) {
      return wireResult(result);
    }
    return new Response(result.data, {
      headers: {
        ...noStore,
        "content-type": "text/csv; charset=utf-8",
        "content-disposition": `attachment; filename="leadmagic-${jobId}.csv"`,
        "x-content-type-options": "nosniff",
      },
    });
  }
  const result = await bulk.get(jobId, { signal: request.signal });
  if (result.error) {
    return wireResult(result);
  }
  const job = Object.fromEntries(
    Object.entries(result.data).filter(([key]) =>
      statusFields.some((field) => field === key)
    )
  );
  return json({ data: { ...job, jobId }, meta: result.meta });
}

export async function handle(request: Request, mode: Mode): Promise<Response> {
  const secret = mode === "operator" ? operatorSecret(request) : "";
  if (secret instanceof Response) {
    return secret;
  }
  try {
    if (request.method === "GET") {
      return await readJob(request, mode, secret);
    }
    if (
      request.headers
        .get("content-type")
        ?.split(";", 1)[0]
        ?.trim()
        .toLowerCase() !== "application/json"
    ) {
      return json({ error: "Send application/json." }, 415);
    }
    const body = await readJson(request);
    if (body instanceof Response) {
      return body;
    }
    if (!(object(body) && isProduct(body.product))) {
      return json(
        { error: "Choose a product and send a JSON request up to 16 KiB." },
        400
      );
    }
    if (body.action === "lookup" && object(body.input)) {
      return await lookup(
        body.product,
        body.input,
        await clientOptions(mode),
        request.signal
      );
    }
    if (body.action === "submit" || body.action === "preview") {
      return await submit(
        body.product,
        body.rows,
        mode,
        secret,
        body.action === "preview",
        request.signal
      );
    }
    return json({ error: "Choose lookup, preview or submit." }, 400);
  } catch {
    return json(
      {
        error:
          "The service could not complete this request. Check the server configuration.",
      },
      502
    );
  }
}
