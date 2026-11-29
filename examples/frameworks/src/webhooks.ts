import { verifiedDelivery } from "../../vercel/lib/verified-delivery";

/** applyOnce must atomically commit the effect and its unique workspace/job/event key. */
export function completionHandler(
  secret: string,
  applyOnce: (jobId: string, event: "job.completed") => Promise<void>
) {
  return async (request: Request) => {
    const event = await verifiedDelivery(request, secret);
    if (event instanceof Response) {
      return event;
    }
    if ("jobId" in event && event.event === "job.completed") {
      await applyOnce(event.jobId, event.event);
    }
    return new Response(null, { status: 204 });
  };
}
