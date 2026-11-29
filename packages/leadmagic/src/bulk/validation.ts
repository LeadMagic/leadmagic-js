import type { BulkProduct, BulkSubmitInput, BulkUploadInput } from "./types";

export function isObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}
const products = new Set([
  "email_finder",
  "email_validation",
  "company_finder",
  "company_search",
  "company_funding",
]);
export function integerIn(value: unknown, min: number, max: number): boolean {
  return (
    typeof value === "number" &&
    Number.isSafeInteger(value) &&
    value >= min &&
    value <= max
  );
}
function https(value: unknown): boolean {
  if (typeof value !== "string") {
    return false;
  }
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password;
  } catch {
    return false;
  }
}
export function submissionProblem<P extends BulkProduct>(
  input: BulkSubmitInput<P> | BulkUploadInput<P>,
  multipart = false
): string | undefined {
  if (!(isObject(input) && products.has(input.product))) {
    return "Pass a supported bulk product.";
  }
  if (input.priority !== undefined && !integerIn(input.priority, -1000, 1000)) {
    return "priority must be a whole number between -1000 and 1000.";
  }
  if (input.callback && !https(input.callback.url)) {
    return "callback.url must be an HTTPS URL without embedded credentials.";
  }
  const sources = ["rows", "csv", "fileUrl", "file"].filter(
    (key) => input[key] !== undefined
  );
  if (sources.length !== 1) {
    return "Pass exactly one submission source.";
  }
  if (multipart) {
    if (
      !("file" in input && input.file instanceof Blob && input.file.size > 0)
    ) {
      return "Pass a non-empty file.";
    }
    return;
  }
  if ("file" in input) {
    return "Use upload() for a file.";
  }
  if (
    input.rows !== undefined &&
    !(
      Array.isArray(input.rows) &&
      integerIn(input.rows.length, 1, 250_000) &&
      input.rows.every(isObject)
    )
  ) {
    return "Pass between 1 and 250,000 row objects.";
  }
  if (
    input.csv !== undefined &&
    !(typeof input.csv === "string" && input.csv.trim())
  ) {
    return "Pass non-empty CSV text.";
  }
  if (input.fileUrl !== undefined && !https(input.fileUrl)) {
    return "fileUrl must be an HTTPS URL without embedded credentials.";
  }
}
const ID = /^[\w-]{1,180}$/u;
export function validJobId(id: unknown): id is string {
  return typeof id === "string" && ID.test(id);
}
export function queryString(
  values: Record<string, string | number | undefined>
): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(values)) {
    if (value !== undefined) {
      params.set(key, String(value));
    }
  }
  return params.size ? `?${params}` : "";
}
