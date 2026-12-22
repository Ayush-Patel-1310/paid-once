// npm run demo — the same synthetic customers and the same failures, against three designs.
import { catalogOf } from "../src/catalog.ts";
import { handlers } from "../src/handlers.ts";
import { Ledger } from "../src/ledger.ts";
import { reconcile } from "../src/reconcile.ts";
import { FakeGateway, post, sign, webhookRequest } from "./fake-gateway.ts";

// Assumptions, not measurements. Change them and rerun.
const CUSTOMERS = 10_000;
const TAB_CLOSED = 0.08; // pays, then closes the tab before the page confirms
const WEBHOOK_LOST = 0.03; // never arrives, even after retries
const WEBHOOK_REPEATED = 0.1; // delivered twice

// Seeded, so every run prints the same table.
let seed = 42;
const random = () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const customers = Array.from({ length: CUSTOMERS }, () => ({
  tickets: 1 + Math.floor(random() * 4),
  tabClosed: random() < TAB_CLOSED,
  webhookLost: random() < WEBHOOK_LOST,
  webhookRepeated: random() < WEBHOOK_REPEATED,
}));

const secrets = { keyId: "test", keySecret: "key-secret", webhookSecret: "webhook-secret" };
const catalog = catalogOf([{ id: "night-01", name: "Community night", pricePaise: 24900 }]);

async function run(design: { webhook: boolean; reconcile: boolean }) {
  const gateway = new FakeGateway();
  const ledger = new Ledger();
  let emails = 0;
  const deps = { gateway, ledger, catalog, notify: async () => { emails++; } };
  const api = handlers(deps, secrets);

  for (const [i, c] of customers.entries()) {
    const res = await api.order(post({ itemId: "night-01", tickets: c.tickets, name: `Customer ${i}`, email: `c${i}@example.com` }));
    const { orderId } = (await res.json()) as { orderId: string };
    const { id } = gateway.pay(orderId);
    const calls: Promise<Response>[] = [];
    if (!c.tabClosed) calls.push(api.verify(post({ orderId, paymentId: id, signature: sign(`${orderId}|${id}`, secrets.keySecret) })));
    if (design.webhook && !c.webhookLost) {
      calls.push(api.webhook(webhookRequest(id, secrets.webhookSecret)));
      if (c.webhookRepeated) calls.push(api.webhook(webhookRequest(id, secrets.webhookSecret)));
    }
    await Promise.all(calls); // browser and webhook race each other, as they do in production
  }
  if (design.reconcile) await reconcile(0, Date.now(), deps);

  const booked = new Set(ledger.all().map((b) => b.paymentId));
  const lost = [...gateway.payments.values()].filter((p) => !booked.has(p.id));
  return {
    "paid": gateway.payments.size,
    "booked": booked.size,
    "paid, no booking": lost.length,
    "₹ stranded": lost.reduce((s, p) => s + p.amount, 0) / 100,
    "duplicate emails": emails - booked.size,
  };
}

console.log(`${CUSTOMERS} synthetic customers. Assumed: ${TAB_CLOSED * 100}% close the tab, ${WEBHOOK_LOST * 100}% of webhooks lost, ${WEBHOOK_REPEATED * 100}% repeated.\n`);
console.table({
  "1. Browser only": await run({ webhook: false, reconcile: false }),
  "2. + webhook": await run({ webhook: true, reconcile: false }),
  "3. + reconcile": await run({ webhook: true, reconcile: true }),
});
