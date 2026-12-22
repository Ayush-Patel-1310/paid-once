# paid-once

**Every captured payment becomes exactly one booking, even when the browser, the webhook or the network fails.**

A customer pays by UPI, the money leaves their account, and they close the tab before the page confirms. The gateway says *paid*. Your system says *nothing happened*. The customer has lost money and trust, and someone has to find the payment by hand.

I met this problem running paid community events at [spolos.in](https://spolos.in), where the checkout uses Razorpay. This repo takes the payment core of that site, makes it generic, and adds the part a growing business needs next: reconciliation.

## See it in 5 seconds

Needs Node 24+. No install, no keys, no network.

```bash
npm run demo   # the same failures against three designs
npm test       # 14 checks on the money path
```

```text
10000 synthetic customers. Assumed: 8% close the tab, 3% of webhooks lost, 10% repeated.

┌─────────────────┬───────┬────────┬──────────────────┬────────────┬──────────────────┐
│ (index)         │ paid  │ booked │ paid, no booking │ ₹ stranded │ duplicate emails │
├─────────────────┼───────┼────────┼──────────────────┼────────────┼──────────────────┤
│ 1. Browser only │ 10000 │ 9193   │ 807              │ 430542     │ 0                │
│ 2. + webhook    │ 10000 │ 9977   │ 23               │ 12542      │ 0                │
│ 3. + reconcile  │ 10000 │ 10000  │ 0                │ 0          │ 0                │
└─────────────────┴───────┴────────┴──────────────────┴────────────┴──────────────────┘
```

These are **synthetic customers with assumed failure rates**, not production data. The rates are constants at the top of [`demo/simulate.ts`](demo/simulate.ts): change them and rerun.

## How it works

```mermaid
flowchart LR
  A[Customer pays] --> B[Browser confirms]
  A --> C[Gateway webhook]
  A --> D[Scheduled reconcile]
  B --> S{settle}
  C --> S
  D --> S
  S -->|first time| L[(One booking per payment)]
  S -->|seen before| N[Do nothing]
  S -->|doesn't add up| R[Review list for a person]
```

Three independent routes lead to one function, [`settle`](src/settle.ts). It is safe to call in any order, any number of times.

| Promise | How it is kept |
|---|---|
| Never charge a price the browser chose | The server prices the order from its own catalogue |
| Never trust a "success" message | Signature check, then the payment is read back from the gateway |
| Never book twice | The payment ID is the primary key, so racing requests can't both win |
| Never lose a paid customer | Webhook retries, then reconciliation |
| Never hide a mismatch | It goes to a review list with a reason |
| Never tell a paying customer "failed" | They see "payment received, still confirming" and a reference |

## Read next

- [Product brief](docs/product-brief.md): users, scope, metrics, what I left out
- [Failure modes](docs/failure-modes.md): what breaks, what the customer sees, what recovers it
- [Decisions](docs/decisions.md): the trade-offs, including the ones that could be wrong

## Limits

- The live site stores bookings in a Google Sheet. The SQLite ledger, batch reconcile, review list and simulator were written for this repo and have not run in production.
- Refunds, partial captures, disputes and settlement-to-bank matching are out of scope.
- Reconcile has been tested against a fake gateway, not Razorpay's live list endpoint.

Built by [Ayush Patel](https://ayushpatel.co.in) with Claude Code.
