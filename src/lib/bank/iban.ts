/** An IBAN without spaces, upper case. */
export const cleanIban = (s: string | null | undefined) => (s ?? "").replace(/\s+/g, "").toUpperCase();
