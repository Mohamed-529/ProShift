import Decimal from "decimal.js";
import { DomainError, type CurrencyCode } from "./types.js";

// Configure high-precision Decimal.js globally for deterministic math
Decimal.set({
  precision: 40,
  rounding: Decimal.ROUND_HALF_UP,
});

export function d(value: Decimal.Value): Decimal {
  const num = new Decimal(value);
  if (!num.isFinite()) {
    throw new DomainError("INVALID_NUMBER", `Expected finite decimal value, received ${String(value)}.`);
  }
  return num;
}

export function nonNegative(value: Decimal.Value, fieldName: string): Decimal {
  const num = d(value);
  if (num.isNegative()) {
    throw new DomainError("NEGATIVE_VALUE", `${fieldName} cannot be negative (received ${num.toString()}).`);
  }
  return num;
}

export function positive(value: Decimal.Value, fieldName: string): Decimal {
  const num = d(value);
  if (num.lte(0)) {
    throw new DomainError("NON_POSITIVE_VALUE", `${fieldName} must be greater than zero (received ${num.toString()}).`);
  }
  return num;
}

export function roundMoney(value: Decimal.Value): Decimal {
  return d(value).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
}

export function assertSameCurrency(a: CurrencyCode, b: CurrencyCode, context: string): void {
  if (a !== b) {
    throw new DomainError(
      "CURRENCY_MISMATCH",
      `Currency mismatch in ${context}: expected ${a}, received ${b}.`
    );
  }
}

export function formatMoney(value: Decimal.Value): string {
  return roundMoney(value).toFixed(2);
}

export { Decimal };
