import { DatabaseSync } from "node:sqlite";

export type Source = "checkout" | "webhook" | "reconcile";

export interface Booking {
  paymentId: string;
  orderId: string;
  itemId: string;
  tickets: number;
  amountPaise: number;
  name: string;
  email: string;
  source: Source;
}

/** One row per payment. The primary key makes that true, not an "if exists" check that two requests can race past. */
export class Ledger {
  private db: DatabaseSync;

  constructor(path = ":memory:") {
    this.db = new DatabaseSync(path);
    this.db.exec(`CREATE TABLE IF NOT EXISTS bookings (
      payment_id   TEXT PRIMARY KEY,
      order_id     TEXT NOT NULL,
      item_id      TEXT NOT NULL,
      tickets      INTEGER NOT NULL,
      amount_paise INTEGER NOT NULL,
      name         TEXT NOT NULL,
      email        TEXT NOT NULL,
      source       TEXT NOT NULL,
      created_at   TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      notified_at  TEXT
    ) STRICT`);
  }

  /** True if this call created the row; false if the payment was already recorded. */
  record(b: Booking): boolean {
    const r = this.db
      .prepare(`INSERT INTO bookings (payment_id, order_id, item_id, tickets, amount_paise, name, email, source)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT (payment_id) DO NOTHING`)
      .run(b.paymentId, b.orderId, b.itemId, b.tickets, b.amountPaise, b.name, b.email, b.source);
    return Number(r.changes) === 1;
  }

  has(paymentId: string): boolean {
    return !!this.db.prepare("SELECT 1 FROM bookings WHERE payment_id = ?").get(paymentId);
  }

  markNotified(paymentId: string): void {
    this.db.prepare("UPDATE bookings SET notified_at = CURRENT_TIMESTAMP WHERE payment_id = ?").run(paymentId);
  }

  /** Paid and recorded, but the confirmation never went out. */
  unnotified(): Booking[] {
    return this.select("WHERE notified_at IS NULL");
  }

  all(): Booking[] {
    return this.select("");
  }

  private select(where: string): Booking[] {
    return this.db
      .prepare(`SELECT payment_id AS paymentId, order_id AS orderId, item_id AS itemId, tickets,
                amount_paise AS amountPaise, name, email, source FROM bookings ${where} ORDER BY rowid`)
      .all() as unknown as Booking[];
  }
}
