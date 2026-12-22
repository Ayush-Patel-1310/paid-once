import { createHmac } from "node:crypto";
import type { Gateway, Order, Payment } from "../src/gateway.ts";

/** An in-memory stand-in for Razorpay, so tests and the demo need no keys and no network. */
export class FakeGateway implements Gateway {
  orders = new Map<string, Order>();
  payments = new Map<string, Payment>();
  /** Set to make the next N calls fail, like a gateway outage. */
  failNext = 0;
  private n = 0;

  private maybeFail() {
    if (this.failNext > 0) { this.failNext--; throw new Error("gateway timeout"); }
  }

  async createOrder(amount: number, _receipt: string, notes: Record<string, string>): Promise<Order> {
    this.maybeFail();
    const order = { id: `order_${++this.n}`, amount, currency: "INR", notes };
    this.orders.set(order.id, order);
    return order;
  }

  async fetchOrder(id: string): Promise<Order> {
    this.maybeFail();
    const o = this.orders.get(id);
    if (!o) throw new Error("order not found");
    return o;
  }

  async fetchPayment(id: string): Promise<Payment> {
    this.maybeFail();
    const p = this.payments.get(id);
    if (!p) throw new Error("payment not found");
    return { ...p };
  }

  async listPayments(): Promise<Payment[]> {
    return [...this.payments.values()].map((p) => ({ ...p }));
  }

  /** The customer pays. */
  pay(orderId: string, over: Partial<Payment> = {}): Payment {
    const order = this.orders.get(orderId)!;
    const p: Payment = { id: `pay_${++this.n}`, order_id: orderId, amount: order.amount, currency: "INR", status: "captured", ...over };
    this.payments.set(p.id, p);
    return p;
  }
}

export const sign = (data: string, secret: string) => createHmac("sha256", secret).update(data).digest("hex");

export const post = (body: unknown, headers: Record<string, string> = {}) =>
  new Request("http://localhost/", { method: "POST", headers, body: typeof body === "string" ? body : JSON.stringify(body) });

export function webhookRequest(paymentId: string, secret: string, event = "payment.captured"): Request {
  const raw = JSON.stringify({ event, payload: { payment: { entity: { id: paymentId } } } });
  return post(raw, { "x-razorpay-signature": sign(raw, secret) });
}
