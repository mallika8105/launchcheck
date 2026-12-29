import { DEMO_WEBHOOK_SECRET } from "@/lib/demo";
import { SIGNATURE_HEADER, verifyWebhookSignature } from "@/lib/checks/apiProbe";

/** A stand-in for a customer's webhook endpoint that verifies LaunchCheck's signature. */
export async function POST(request: Request) {
  const body = await request.text();
  if (!verifyWebhookSignature(DEMO_WEBHOOK_SECRET, body, request.headers.get(SIGNATURE_HEADER))) {
    return Response.json({ error: "invalid_signature" }, { status: 401 });
  }
  return Response.json({ received: true });
}
