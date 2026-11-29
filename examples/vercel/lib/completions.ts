import { createHash } from "node:crypto";
import type { BulkCallback } from "@leadmagic/sdk/bulk";
import { send } from "@vercel/queue";
import { verifiedDelivery } from "./verified-delivery";

export interface Completion {
  jobId: string;
  workspaceId: string;
}

/** Configure one callback URL and signing key for this deployment's operator workspace. */
export function completionConfig() {
  const url = process.env.LEADMAGIC_WEBHOOK_URL;
  const secret = process.env.LEADMAGIC_WEBHOOK_SECRET;
  const workspaceId = process.env.LEADMAGIC_WORKSPACE_ID;
  if (!(url || secret || workspaceId)) {
    return null;
  }
  if (!(url && secret?.trim() && workspaceId?.trim())) {
    throw new Error("Incomplete webhook configuration");
  }
  const target = new URL(url);
  if (
    target.protocol !== "https:" ||
    target.username ||
    target.password ||
    target.search ||
    target.hash ||
    target.pathname !== "/api/webhooks/leadmagic"
  ) {
    throw new Error("Expected an HTTPS LeadMagic webhook route");
  }
  const callback: BulkCallback = {
    url: target.href,
    secret,
    events: ["completed"],
    inlineResults: false,
  };
  return { callback, secret, workspaceId };
}

async function publishCompletion(message: Completion) {
  const key = createHash("sha256")
    .update(
      JSON.stringify([message.workspaceId, message.jobId, "job.completed"])
    )
    .digest("hex");
  await send("leadmagic-completed", message, { idempotencyKey: key });
}

export async function receiveCompletion(
  request: Request,
  config: { secret: string; workspaceId: string },
  publish = publishCompletion
): Promise<Response> {
  const event = await verifiedDelivery(request, config.secret);
  if (event instanceof Response) {
    return event;
  }
  if ("jobId" in event && event.event === "job.completed") {
    if (typeof event.jobId !== "string" || !event.jobId.trim()) {
      return new Response(null, { status: 400 });
    }
    try {
      await publish({ workspaceId: config.workspaceId, jobId: event.jobId });
    } catch {
      return new Response(null, { status: 503 });
    }
  }
  return new Response(null, { status: 204 });
}
