/**
 * Prices as the customer sees them (plan B2): the amount from the database, in
 * riyals, always with two decimals and Western digits ("17.50 ر.س").
 *
 * Input is the NUMERIC(10,2) text that pg returns ("17.50"). The amount is
 * formatted from the string itself, never through a float, so no value is
 * rounded wrongly.
 */

export const CURRENCY = "ر.س";

const NUMERIC = /^(-?)(\d+)(?:\.(\d+))?$/;

/** "17.5" -> "17.50", "18" -> "18.00". More than two decimals rounds half away from zero. */
export function formatAmount(numeric: string): string {
  const match = NUMERIC.exec(numeric.trim());
  if (!match) throw new TypeError(`Not a NUMERIC amount: ${JSON.stringify(numeric)}`);
  const [, sign, whole, fraction = ""] = match;
  let cents = BigInt(whole + fraction.padEnd(2, "0").slice(0, 2));
  if (fraction.length > 2 && fraction[2] >= "5") cents += BigInt(1);
  const hundred = BigInt(100);
  const amount = `${cents / hundred}.${(cents % hundred).toString().padStart(2, "0")}`;
  return sign && cents > BigInt(0) ? `-${amount}` : amount;
}

/** "17.50 ر.س". */
export function formatPrice(numeric: string): string {
  return `${formatAmount(numeric)} ${CURRENCY}`;
}
