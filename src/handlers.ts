import { cleanTickets, totalPaise } from "./catalog.ts";
import { verifyCheckout, verifyWebhook } from "./gateway.ts";
import { settle, type Deps } from "./settle.ts";

// Standard Request → Response handlers: they run on Node, Vercel, Cloudflare or Deno style routers.

export interface Secrets {
  keyId: string;
  keySecret: string;
  webhookSecret: string;
}

const json = (status: number, body: unknown) => Response.json(body, { status });
const read = async (req: Request) => ((await req.json().catch(() => null)) ?? {}) as Record<string, unknown>;
const text = (v: unknown) => (typeof v === "string" ? v.trim() : "");

export function handlers(deps: Deps, secrets: Secrets) {
  return {
    /** POST { itemId, tickets, name, email } → an order at the catalogue price. */
    async order(req: Request): Promise<Response> {
      const b = await read(req);
      const item = deps.catalog.get(text(b.itemId));
      const tickets = cleanTickets(b.tickets);
      const name = text(b.name);
      const email = text(b.email).toLowerCase();
      if (!item) return json(404, { error: "That item isn't on sale." });
      if (!tickets) return json(400, { error: "Choose a valid number of tickets.", field: "tickets" });
      if (!name) return json(400, { error: "Tell us your name.", field: "name" });
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return json(400, { error: "Check your email address.", field: "email" });
      try {
        const order = await deps.gateway.createOrder(totalPaise(item.pricePaise, tickets), `${item.id}-${Date.now()}`, {
          itemId: item.id, tickets: String(tickets), name, email,
        });
        return json(200, { orderId: order.id, amount: order.amount, currency: order.currency, keyId: secrets.keyId });
      } catch (err) {
        console.error("[order]", err);
        return json(502, { error: "Couldn't start the payment. You haven't been charged." });
      }
    },

    /** POST { orderId, paymentId, signature } → called by the browser when Checkout succeeds. */
    async verify(req: Request): Promise<Response> {
      const b = await read(req);
      const paymentId = text(b.paymentId);
      if (!verifyCheckout(text(b.orderId), paymentId, text(b.signature), secrets.keySecret)) {
        return json(400, { error: "We couldn't verify that payment." });
      }
      try {
        const r = await settle(paymentId, "checkout", deps);
        if (r.state === "not-captured") return json(202, { pending: true, message: "Your bank is still confirming. We'll email you.", paymentId });
        if (r.state === "rejected") return json(409, { error: "Payment received, but it needs a manual check. We'll email you.", paymentId });
        return json(200, { ok: true, paymentId });
      } catch (err) {
        // The money has moved. Say so, give a reference, and let the webhook or reconcile finish the job.
        console.error("[verify]", err);
        return json(502, { error: "Payment received. We're still confirming your booking and will email you.", paymentId });
      }
    },

    /** Called by the gateway. A non-2xx answer asks it to retry. */
    async webhook(req: Request): Promise<Response> {
      const raw = await req.text();
      if (!verifyWebhook(raw, req.headers.get("x-razorpay-signature") ?? "", secrets.webhookSecret)) {
        return json(401, { error: "Bad signature" });
      }
      let event: { event?: string; payload?: { payment?: { entity?: { id?: string } } } };
      try {
        event = JSON.parse(raw);
      } catch {
        return json(400, { error: "Bad body" });
      }
      const paymentId = event.payload?.payment?.entity?.id;
      if (event.event !== "payment.captured" || !paymentId) return json(200, { ignored: true });
      try {
        const r = await settle(paymentId, "webhook", deps);
        // A rejection is a decision, not a fault: retrying can't change it. Reconcile reports it to a person.
        return json(200, { state: r.state });
      } catch (err) {
        console.error("[webhook]", err);
        return json(500, { error: "Not saved, please retry" });
      }
    },
  };
}
