// The only place a price is defined. The browser sends an item and a quantity, never an amount.

export interface Item {
  id: string;
  name: string;
  pricePaise: number;
}

export type Catalog = ReadonlyMap<string, Item>;

export const GROUP = { minTickets: 3, discount: 0.2, maxTickets: 10 };

export const catalogOf = (items: Item[]): Catalog => new Map(items.map((i) => [i.id, i]));

/** Whole number from 1 to maxTickets, or null. */
export function cleanTickets(value: unknown): number | null {
  const n = typeof value === "string" && value.trim() !== "" ? Number(value) : value;
  return typeof n === "number" && Number.isInteger(n) && n >= 1 && n <= GROUP.maxTickets ? n : null;
}

/** Group price is rounded to whole rupees so the receipt and the bank statement read the same. */
export function totalPaise(pricePaise: number, tickets: number): number {
  const each = tickets >= GROUP.minTickets ? Math.round((pricePaise * (1 - GROUP.discount)) / 100) * 100 : pricePaise;
  return each * tickets;
}
