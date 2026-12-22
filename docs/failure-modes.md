# Failure modes

| What goes wrong | Customer sees | What recovers it | Test |
|---|---|---|---|
| Tab closed after paying | Confirmation email | Webhook | `tab closed` |
| Tab closed **and** webhook lost | Confirmation email, later | Reconcile | `reconcile recovers` |
| Webhook delivered many times | One confirmation | Payment ID is the primary key | `racing` |
| Browser and webhook arrive together | One confirmation | Same | `racing` |
| Gateway times out during the check | "Payment received, still confirming" | Webhook gets a 500 and is retried | `gateway outage` |
| Bank authorised, not yet captured | "Your bank is still confirming" | Webhook on capture | `authorised but not captured` |
| Browser sends its own price | Normal price | Amount in the request is ignored | `cannot set the price` |
| Forged success message | Error, nothing booked | Signature check | `forged signature` |
| Amount paid differs from the order | "Needs a manual check" | Review list, then a person | `wrong amount paid` |
| Email provider down | Booking exists, email late | Reconcile resends | `mail outage` |

## Known gaps

- **A confirmation can be sent twice** if the process stops between sending and marking it sent. A second email is better than none.
- **A confirmation can be sent twice** if reconcile runs in the moment between a booking being saved and its email finishing.
- **Refund after booking** is not detected.
- **A price change** while someone is paying sends that payment to review. The live site handles one such case by hand.
