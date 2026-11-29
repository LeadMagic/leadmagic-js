const MAX_TRACKED_IPS = 10_000;

type LimitReason = "route_limit_per_ip" | "route_limit_total";

/** The instance-wide budget is independent of the bounded visitor counters. */
export class WindowCounter {
  readonly #hits = new Map<string, { count: number; resets: number }>();
  readonly #windowMs: number;
  #total = 0;
  #resets = 0;

  constructor(windowMs: number) {
    this.#windowMs = windowMs;
  }

  take(
    ip: string | undefined,
    perIp: number,
    total: number
  ): LimitReason | undefined {
    const now = Date.now();
    if (now >= this.#resets) {
      this.#total = 0;
      this.#resets = now + this.#windowMs;
    }
    if (this.#total >= total) {
      return "route_limit_total";
    }
    const reason = ip ? this.#takeVisitor(ip, perIp, now) : undefined;
    if (reason) {
      return reason;
    }
    this.#total += 1;
  }
  #takeVisitor(
    ip: string,
    perIp: number,
    now: number
  ): LimitReason | undefined {
    const hit = this.#hits.get(ip);
    if (hit && hit.resets > now) {
      if (hit.count >= perIp) {
        return "route_limit_per_ip";
      }
      hit.count += 1;
    } else {
      if (perIp < 1) {
        return "route_limit_per_ip";
      }
      this.#hits.delete(ip);
      if (this.#hits.size >= MAX_TRACKED_IPS) {
        // Insertion order is also expiration order because all windows have the same duration.
        const oldest = this.#hits.entries().next().value;
        if (oldest && oldest[1].resets > now) {
          return "route_limit_total";
        }
        if (oldest) {
          this.#hits.delete(oldest[0]);
        }
      }
      this.#hits.set(ip, { count: 1, resets: now + this.#windowMs });
    }
  }
}

function firstValue(header: string | null): string | undefined {
  const ip = header?.split(",", 1)[0]?.trim();
  return ip && ip.length <= 45 ? ip : undefined;
}

/**
 * The visitor's IP as the hosting platform reports it. Best effort: where no
 * platform sets these headers a caller can forge them, which is why the
 * `total` cap exists.
 */
export function clientIp(request: Request): string | undefined {
  const { headers } = request;
  const agent = (globalThis as { navigator?: { userAgent?: string } }).navigator
    ?.userAgent;
  if (agent === "Cloudflare-Workers") {
    return firstValue(headers.get("cf-connecting-ip"));
  }
  return (
    firstValue(headers.get("x-real-ip")) ??
    firstValue(headers.get("x-forwarded-for"))
  );
}
