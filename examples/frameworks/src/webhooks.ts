import { verifyWebhook } from "leadmagic/webhooks";

/** applyOnce must atomically commit the effect and its unique workspace/job/event key. */
export function completionHandler(
  secret: string,
  applyOnce: (jobId: string, event: "job.completed") => Promise<void>
) {
  return async (request: Request) => {
    const event = await verifyWebhook({
      body: await request.arrayBuffer(),
      headers: request.headers,
      secret,
    });
    if (!event) {
      return new Response("Invalid signature", { status: 401 });
    }
    if ("jobId" in event && event.event === "job.completed") {
      await applyOnce(event.jobId, event.event);
    }
    return new Response(null, { status: 204 });
  };
}
