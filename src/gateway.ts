import { createHmac, timingSafeEqual } from "node:crypto";

export interface Order {
  id: string;
  amount: number; // paise
  currency: string;
  notes: Record<string, string>;
}

export interface Payment {
  id: string;
  order_id: string | null;
  amount: number; // paise
  currency: string;
  status: "created" | "authorized" | "captured" | "refunded" | "failed";
}

/** What this kit needs from a payment provider. Razorpay is below; the demo uses a fake. */
export interface Gateway {
  createOrder(amount: number, receipt: string, notes: Record<string, string>): Promise<Order>;
  fetchOrder(id: string): Promise<Order>;
  fetchPayment(id: string): Promise<Payment>;
  /** Payments created in [from, to], unix seconds. */
  listPayments(from: number, to: number): Promise<Payment[]>;
}

export function razorpay(keyId: string, keySecret: string): Gateway {
  const auth = "Basic " + Buffer.from(`${keyId}:${keySecret}`).toString("base64");
  async function call<T>(path: string, init?: RequestInit): Promise<T> {
    const res = await fetch("https://api.razorpay.com/v1" + path, {
      ...init,
      headers: { Authorization: auth, "Content-Type": "application/json" },
      signal: AbortSignal.timeout(10_000),
    });
    const data = (await res.json().catch(() => ({}))) as { error?: { description?: string } };
    if (!res.ok) throw new Error(`Razorpay ${res.status}: ${data.error?.description ?? res.statusText}`);
    return data as T;
  }
  return {
    createOrder: (amount, receipt, notes) =>
      call("/orders", { method: "POST", body: JSON.stringify({ amount, currency: "INR", receipt, notes }) }),
    fetchOrder: (id) => call(`/orders/${encodeURIComponent(id)}`),
    fetchPayment: (id) => call(`/payments/${encodeURIComponent(id)}`),
    async listPayments(from, to) {
      const all: Payment[] = [];
      for (;;) {
        const page = await call<{ items: Payment[] }>(`/payments?from=${from}&to=${to}&count=100&skip=${all.length}`);
        all.push(...page.items);
        if (page.items.length < 100) return all;
      }
    },
  };
}

const hmac = (data: string, secret: string) => createHmac("sha256", secret).update(data).digest("hex");

function safeEqual(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

/** Proof that Checkout succeeded: HMAC of "order|payment" with the key secret. */
export const verifyCheckout = (orderId: string, paymentId: string, signature: string, secret: string): boolean =>
  !!(orderId && paymentId && signature && secret) && safeEqual(hmac(`${orderId}|${paymentId}`, secret), signature);

/** Proof that a webhook is genuine: HMAC of the raw body. Check it before parsing. */
export const verifyWebhook = (rawBody: string, signature: string, secret: string): boolean =>
  !!(signature && secret) && safeEqual(hmac(rawBody, secret), signature);
