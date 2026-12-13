import type { ReceiptFile } from "../bank/receipts";
import { receiptKind } from "./receipt-image";

/**
 * Name of a receipt file in the month ZIP: the entry number, then Qonto's own file name made safe for
 * accounting software (ASCII letters, digits, "-" and "_", 50 characters at most), so the file can be
 * found both from the FEC/CSV (BQ000012) and from Qonto or the PDF ("facture-figma").
 * e.g. BQ000012_Facture-Figma-novembre.pdf, BQ000012_2_photo.jpg for a second file.
 */
export function zipReceiptName(entryNum: string, index: number, file: Pick<ReceiptFile, "name" | "bytes">): string {
  const kind = receiptKind(file.bytes);
  const m = /\.([A-Za-z0-9]{1,5})$/.exec(file.name);
  const ext = kind !== "other" ? kind : m ? m[1].toLowerCase() : "bin";
  const prefix = `${entryNum}${index ? `_${index + 1}` : ""}`;
  const stem = file.name
    .replace(/\.[A-Za-z0-9]{1,5}$/, "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^A-Za-z0-9_-]+/g, "-")
    .replace(/-{2,}/g, "-")
    .replace(/^[-_]+|[-_]+$/g, "")
    .slice(0, Math.max(0, 50 - prefix.length - ext.length - 2))
    .replace(/[-_]+$/, "");
  return `${prefix}${stem ? `_${stem}` : ""}.${ext}`;
}
