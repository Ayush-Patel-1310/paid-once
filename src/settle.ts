import { cleanTickets, totalPaise, type Catalog } from "./catalog.ts";
import type { Gateway, Order, Payment } from "./gateway.ts";
import type { Booking, Ledger, Source } from "./ledger.ts";

export interface Deps {
  gateway: Gateway;
  ledger: Ledger;
  catalog: Catalog;
  /** Sends the confirmation. May throw: a failed email must never undo a paid booking. */
  notify: (b: Booking) => Promise<void>;
}

export type Outcome =
  | { state: "recorded"; booking: Booking }
  | { state: "already-recorded"; booking: Booking }
  | { state: "not-captured"; status: Payment["status"] }
  | { state: "rejected"; reason: string };

/** Rebuilds the booking from the gateway's copy of the order. Nothing the browser sends later is trusted. */
export function bookingFrom(order: Order, payment: Payment, catalog: Catalog, source: Source): Booking | string {
  const item = catalog.get(order.notes.itemId ?? "");
  const tickets = cleanTickets(order.notes.tickets);
  if (!item) return "unknown item";
  if (!tickets) return "invalid ticket count";
  if (order.currency !== "INR" || payment.currency !== "INR") return "unexpected currency";
  if (order.amount !== totalPaise(item.pricePaise, tickets)) return "order amount does not match the catalogue price";
  if (payment.amount !== order.amount) return "paid amount does not match the order";
  if (!order.notes.name || !order.notes.email) return "missing customer details";
  return {
    paymentId: payment.id, orderId: order.id, itemId: item.id, tickets,
    amountPaise: payment.amount, name: order.notes.name, email: order.notes.email, source,
  };
}

/**
 * The one path from "money moved" to "booking exists". Checkout, the webhook and reconciliation all call it,
 * in any order and any number of times.
 */
export async function settle(paymentId: string, source: Source, deps: Deps): Promise<Outcome> {
  const payment = await deps.gateway.fetchPayment(paymentId);
  if (payment.status !== "captured") return { state: "not-captured", status: payment.status };
  if (!payment.order_id) return { state: "rejected", reason: "payment has no order" };

  const booking = bookingFrom(await deps.gateway.fetchOrder(payment.order_id), payment, deps.catalog, source);
  if (typeof booking === "string") return { state: "rejected", reason: booking };

  if (!deps.ledger.record(booking)) return { state: "already-recorded", booking };
  await confirm(booking, deps);
  return { state: "recorded", booking };
}

/** Sends the confirmation and remembers that it went. Failures stay in ledger.unnotified() for the next reconcile. */
export async function confirm(booking: Booking, deps: Deps): Promise<boolean> {
  try {
    await deps.notify(booking);
    deps.ledger.markNotified(booking.paymentId);
    return true;
  } catch (err) {
    console.error("[notify]", booking.paymentId, err instanceof Error ? err.message : err);
    return false;
  }
}
