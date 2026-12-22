# Decisions

### 1. One settle function, three callers
The browser, webhook and reconcile share one path. Three copies of the rules would drift, and the difference would show up as money.
**Cost:** a bug in `settle` affects all three.

### 2. The database prevents duplicates, not the code
"Check, then insert" fails when two requests check at the same moment. A primary key can't.
**Cost:** the store must support a unique constraint. A plain spreadsheet needs a lock.

### 3. Read the payment back from the gateway
The signature already proves the payment is real, but the extra read confirms the amount and that the money was captured.
**Cost:** one more network call at the most sensitive moment. If it fails, the customer is told the truth and the webhook finishes the job.

### 4. Mismatches go to a person
Refunding automatically would be faster. But if our price table is wrong, automation would refund every good customer.
**Would change my mind:** enough volume to show that one reason is always safe to refund.

### 5. A rejected webhook answers 200
A retry can't fix a wrong amount. Asking for retries would only hide real outages in noise.
**Cost:** nobody sees the rejection until reconcile runs, so reconcile is not optional.

### 6. Email failure never fails the booking
The booking is the promise; the email only reports it.
