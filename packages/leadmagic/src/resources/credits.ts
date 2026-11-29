import type { RequestOptions, Result, TransportConfig } from "../http";
import { send, unexpectedResponse } from "../http";

import { isRecord } from "./fields";

export interface Credits {
  /** Credits you can spend now. */
  available: number;
  /** True when credits are paused (for example, a past-due subscription). */
  frozen: boolean;
  /** The API's full response. */
  raw: Record<string, unknown>;
}

/** What `getCredits` resolves to. Check `error` and `data` narrows to {@link Credits}. */
export type GetCreditsResult = Result<Credits>;

function balance(value: unknown): number | undefined {
  if (
    !(typeof value === "number" || (typeof value === "string" && value.trim()))
  ) {
    return;
  }
  const amount = Number(value);
  return Number.isFinite(amount) ? amount : undefined;
}

/** `GET /v1/credits`. Free. */
export async function getCreditsWith(
  config: TransportConfig,
  options: RequestOptions = {}
): Promise<GetCreditsResult> {
  const result = await send<Record<string, unknown>>(
    config,
    "GET",
    "/v1/credits",
    undefined,
    options
  );
  if (result.error) {
    return result;
  }
  const raw = result.data;
  if (!isRecord(raw)) {
    return unexpectedResponse(result.meta);
  }
  const available =
    balance(raw.credits_available) ??
    balance(raw.available_credits) ??
    balance(raw.credits);
  if (available === undefined) {
    return unexpectedResponse(result.meta);
  }
  return {
    ...result,
    data: { available, frozen: raw.is_frozen === true, raw },
  };
}
