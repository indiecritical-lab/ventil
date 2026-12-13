/** Amounts are euros at the edges and integer cents inside calculations, so sums never drift. */

export const toCents = (euros: number) => Math.round(euros * 100);
export const toEuros = (cents: number) => cents / 100;

/** Rounds a euro amount to the cent, stable for values like 1.005. */
export function round2(euros: number): number {
  return Math.round((euros + Number.EPSILON) * 100) / 100;
}
