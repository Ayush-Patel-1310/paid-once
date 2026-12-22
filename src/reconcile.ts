import { confirm, settle, type Deps } from "./settle.ts";

export interface Report {
  captured: number;
  alreadyRecorded: number;
  /** Paid, but neither the browser nor the webhook told us. Fixed by this run. */
  recovered: string[];
  /** Paid, but no booking can be made automatically. A person must refund or fix these. */
  needsReview: { paymentId: string; amountPaise: number; reason: string }[];
  /** Confirmations that failed earlier and were sent by this run. */
  confirmationsResent: number;
}

/**
 * Compares the gateway's captured payments with our ledger and closes the gap. Safe to run as often as you like.
 * Run it on a window that overlaps the last one, so a payment captured late is still seen.
 */
export async function reconcile(from: number, to: number, deps: Deps): Promise<Report> {
  const report: Report = { captured: 0, alreadyRecorded: 0, recovered: [], needsReview: [], confirmationsResent: 0 };

  for (const b of deps.ledger.unnotified()) if (await confirm(b, deps)) report.confirmationsResent++;

  for (const p of await deps.gateway.listPayments(from, to)) {
    if (p.status !== "captured") continue;
    report.captured++;
    if (deps.ledger.has(p.id)) {
      report.alreadyRecorded++;
      continue;
    }
    let reason: string;
    try {
      const r = await settle(p.id, "reconcile", deps);
      if (r.state === "recorded") { report.recovered.push(p.id); continue; }
      if (r.state === "already-recorded") { report.alreadyRecorded++; continue; }
      reason = r.state === "rejected" ? r.reason : `status changed to ${r.status}`;
    } catch (err) {
      reason = `lookup failed: ${err instanceof Error ? err.message : "unknown"}`;
    }
    report.needsReview.push({ paymentId: p.id, amountPaise: p.amount, reason });
  }
  return report;
}
