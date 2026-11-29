import {
  verifyWebhook,
  WEBHOOK_SIGNATURE_HEADER,
} from "@leadmagic/sdk/webhooks";
import { readRequestBytes } from "./request-body";

// These completion handlers receive summaries, with inlineResults disabled.
const MAX_DELIVERY_BYTES = 1024 * 1024;

export async function verifiedDelivery(request: Request, secret: string) {
  if (!request.headers.has(WEBHOOK_SIGNATURE_HEADER)) {
    return new Response(null, { status: 401 });
  }
  const body = await readRequestBytes(request, MAX_DELIVERY_BYTES);
  if (body instanceof Response) {
    return body;
  }
  const event = await verifyWebhook({ body, headers: request.headers, secret });
  return event ?? new Response(null, { status: 401 });
}
