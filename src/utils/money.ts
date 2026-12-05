/**
 * Money convention: every monetary value is stored as an integer number of cents
 * (fields end in `Cents`) — no floating-point drift, and it is what Stripe expects.
 * The public API speaks decimal currency units; convert only at that boundary.
 */
export const CURRENCY = "usd" as const;

/** 12.34 -> 1234. Rounds to the nearest cent. */
export function toCents(amount: number): number {
  return Math.round(amount * 100);
}

/** 1234 -> 12.34 */
export function fromCents(cents: number): number {
  return cents / 100;
}

export function isValidCents(value: unknown): value is number {
  return Number.isSafeInteger(value) && (value as number) >= 0;
}
