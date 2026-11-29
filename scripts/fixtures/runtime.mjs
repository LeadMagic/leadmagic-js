import { createClient } from "leadmagic";
import { createBulkClient } from "leadmagic/bulk";
import { checkEmail } from "leadmagic/forms";
import { signWebhook, verifyWebhook } from "leadmagic/webhooks";

// Runs as a plain ESM consumer, including inside workerd without Node compatibility.
export async function checkRuntime() {
  const options = {
    sandbox: true,
    fetch: (url) => {
      if (String(url).endsWith("/bulk/jobs/demo/download")) {
        return new Response("email\nada@example.com\n");
      }
      return Response.json({ credits_available: 12.25 });
    },
  };
  const credits = await createClient(options).getCredits();
  if (credits.data?.available !== 12.25) {
    throw new Error("Credit balance");
  }
  const file = await createBulkClient(options).download("demo");
  if (
    file.error ||
    !(await new Response(file.data).text()).includes("ada@example.com")
  ) {
    throw new Error("Bulk download");
  }
  const email = await checkEmail("ada@example.com", {
    fetch: () => Response.json({ verdict: "unknown", roleBased: false }),
  });
  if (email.verdict !== "unknown") {
    throw new Error("Form response");
  }
  const body = JSON.stringify({ event: "job.completed", jobId: "demo" });
  const signature = await signWebhook(body, "fixture-signing-secret");
  const verified = await verifyWebhook({
    body,
    secret: "fixture-signing-secret",
    headers: { "x-leadmagic-signature": signature },
  });
  if (!verified) {
    throw new Error("Webhook signature");
  }
}
