# Product brief

## Problem

A payment has two truths: the gateway's and the merchant's. When they disagree, the customer finds out first.

| Who | What it feels like | What they need |
|---|---|---|
| **Customer** | "My money is gone and I have no ticket." | To know the money is safe, now |
| **Organiser or small merchant** | Searching a payments dashboard at 11 pm | Not to be the reconciliation system |
| **Support** | "Please share a screenshot" | One reference that finds everything |
| **Finance** | Bank total doesn't match sales total | A short list of exceptions with reasons |

## Goal

Every captured payment has one booking, or one named exception that a person owns.

## Metrics

Targets are proposals to test, not results.

| | Metric | Starting target |
|---|---|---|
| **North star** | Captured payments with a booking within 5 minutes | ≥ 99.9% |
| Speed | Median time from capture to confirmation | < 10 s |
| Health | Share of bookings that only reconcile found | < 0.5%; a rise means webhooks are failing |
| Operations | Age of the oldest review item | < 24 h |
| Guardrail | Duplicate bookings | 0 |
| Guardrail | Checkout conversion | No drop from added checks |

The share found by reconcile is the most useful number. The north star can look perfect while the webhook is quietly broken and reconcile is covering for it.

## Scope

**Now:** server-side pricing, signature checks, one-row-per-payment ledger, webhook, reconcile, review list, confirmation resend.

**Next, in order:**
1. Refund handling, because a refunded booking that still looks active is the next most expensive error.
2. A one-screen exceptions view for a non-technical organiser.
3. Alerts when the reconcile share rises.
4. Matching settlements to bank deposits, including fees and GST.

**Not doing:** storing card or UPI details, automatic refunds of mismatches (a wrong refund is worse than a slow one), or support for many gateways before a second one is needed.

## Open questions

- How long will a customer wait on "still confirming" before they pay again? That second payment is the costly one.
- Is a daily reconcile enough for events, where the need is before the doors open?
