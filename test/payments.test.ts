import assert from "node:assert/strict";
import { test } from "node:test";
import { FakeGateway, post, sign, webhookRequest } from "../demo/fake-gateway.ts";
import { catalogOf, cleanTickets, totalPaise } from "../src/catalog.ts";
import { verifyCheckout, verifyWebhook } from "../src/gateway.ts";
import { handlers } from "../src/handlers.ts";
import { Ledger, type Booking } from "../src/ledger.ts";
import { reconcile } from "../src/reconcile.ts";

const secrets = { keyId: "test", keySecret: "ks", webhookSecret: "ws" };
const quiet = (t: { mock: { method: Function } }) => t.mock.method(console, "error", () => {});

function setup() {
  const gateway = new FakeGateway();
  const ledger = new Ledger();
  const sent: Booking[] = [];
  const mail = { down: false };
  const deps = {
    gateway, ledger,
    catalog: catalogOf([{ id: "gig", name: "Gig", pricePaise: 24900 }]),
    notify: async (b: Booking) => { if (mail.down) throw new Error("mail down"); sent.push(b); },
  };
  const api = handlers(deps, secrets);
  const order = async (over = {}) => {
    const r = await api.order(post({ itemId: "gig", tickets: 1, name: "Riya", email: "riya@example.com", ...over }));
    return (await r.json()) as { orderId: string; amount: number };
  };
  const verify = (orderId: string, paymentId: string, signature = sign(`${orderId}|${paymentId}`, secrets.keySecret)) =>
    api.verify(post({ orderId, paymentId, signature }));
  return { gateway, ledger, sent, mail, deps, api, order, verify };
}

test("group price: 3+ tickets get 20% off, rounded to whole rupees", () => {
  assert.equal(totalPaise(24900, 1), 24900);
  assert.equal(totalPaise(24900, 2), 49800);
  assert.equal(totalPaise(24900, 3), 59700);
});

test("tickets must be whole numbers from 1 to 10", () => {
  assert.deepEqual([1, "4", 0, 11, 2.5, "x", "", null].map(cleanTickets), [1, 4, null, null, null, null, null, null]);
});

test("signatures: valid passes; tampered, swapped or unconfigured fails", () => {
  const s = sign("o|p", "k");
  assert.ok(verifyCheckout("o", "p", s, "k"));
  assert.ok(!verifyCheckout("o", "p2", s, "k"));
  assert.ok(!verifyCheckout("o", "p", s, ""));
  assert.ok(verifyWebhook("{}", sign("{}", "k"), "k"));
  assert.ok(!verifyWebhook("{} ", sign("{}", "k"), "k"));
});

test("the browser cannot set the price", async () => {
  const { order } = setup();
  assert.equal((await order({ amount: 100, tickets: 1 })).amount, 24900);
});

test("happy path: one booking, one confirmation", async () => {
  const { gateway, ledger, sent, order, verify } = setup();
  const { orderId } = await order();
  assert.equal((await verify(orderId, gateway.pay(orderId).id)).status, 200);
  assert.equal(ledger.all().length, 1);
  assert.equal(sent.length, 1);
});

test("forged signature records nothing", async () => {
  const { gateway, ledger, order, verify } = setup();
  const { orderId } = await order();
  assert.equal((await verify(orderId, gateway.pay(orderId).id, "0".repeat(64))).status, 400);
  assert.equal(ledger.all().length, 0);
});

test("tab closed: the webhook alone creates the booking", async () => {
  const { gateway, ledger, api, order } = setup();
  const p = gateway.pay((await order()).orderId);
  assert.equal((await api.webhook(webhookRequest(p.id, secrets.webhookSecret))).status, 200);
  assert.equal(ledger.all()[0]?.source, "webhook");
});

test("browser and repeated webhooks racing: still one booking and one confirmation", async () => {
  const { gateway, ledger, sent, api, order, verify } = setup();
  const { orderId } = await order();
  const p = gateway.pay(orderId);
  await Promise.all([verify(orderId, p.id), ...Array.from({ length: 5 }, () => api.webhook(webhookRequest(p.id, secrets.webhookSecret)))]);
  assert.equal(ledger.all().length, 1);
  assert.equal(sent.length, 1);
});

test("webhook with a bad signature is refused", async () => {
  const { api } = setup();
  assert.equal((await api.webhook(webhookRequest("pay_x", "wrong"))).status, 401);
});

test("gateway outage: webhook asks for a retry, and the retry succeeds", async (t) => {
  quiet(t);
  const { gateway, ledger, api, order } = setup();
  const p = gateway.pay((await order()).orderId);
  gateway.failNext = 1;
  assert.equal((await api.webhook(webhookRequest(p.id, secrets.webhookSecret))).status, 500);
  assert.equal((await api.webhook(webhookRequest(p.id, secrets.webhookSecret))).status, 200);
  assert.equal(ledger.all().length, 1);
});

test("authorised but not captured: customer sees pending, no booking yet", async () => {
  const { gateway, ledger, order, verify } = setup();
  const { orderId } = await order();
  assert.equal((await verify(orderId, gateway.pay(orderId, { status: "authorized" }).id)).status, 202);
  assert.equal(ledger.all().length, 0);
});

test("wrong amount paid: no booking, and it reaches the review list", async () => {
  const { gateway, ledger, deps, order, verify } = setup();
  const { orderId } = await order();
  const p = gateway.pay(orderId, { amount: 100 });
  assert.equal((await verify(orderId, p.id)).status, 409);
  const r = await reconcile(0, 1, deps);
  assert.equal(ledger.all().length, 0);
  assert.deepEqual(r.needsReview.map((x) => x.reason), ["paid amount does not match the order"]);
});

test("reconcile recovers a payment nobody told us about, once", async () => {
  const { gateway, ledger, deps, order } = setup();
  const p = gateway.pay((await order()).orderId);
  assert.deepEqual((await reconcile(0, 1, deps)).recovered, [p.id]);
  const again = await reconcile(0, 1, deps);
  assert.deepEqual([again.recovered.length, again.alreadyRecorded, ledger.all().length], [0, 1, 1]);
});

test("mail outage never loses the booking, and reconcile resends the confirmation", async (t) => {
  quiet(t);
  const { gateway, ledger, sent, mail, deps, order, verify } = setup();
  const { orderId } = await order();
  mail.down = true;
  assert.equal((await verify(orderId, gateway.pay(orderId).id)).status, 200);
  assert.equal(ledger.unnotified().length, 1);
  mail.down = false;
  assert.equal((await reconcile(0, 1, deps)).confirmationsResent, 1);
  assert.equal(sent.length, 1);
});
