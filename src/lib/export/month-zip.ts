/**
 * The month's archive for the accountant, laid out the way EBP imports a FEC with attachments:
 *   FEC.txt                     the month's FEC (ISO 8859-15), numbered as in the whole exercise
 *   pieces_jointes/BQ000012_<Qonto name>.pdf one file per Qonto receipt: entry number (PieceRef), then its Qonto name
 *   pieces_jointes/BQ_2026-11_RELEVE.pdf Qonto's official statement of the month (one per account: _<account>
 *                               for the others), the piece for lines without a receipt of their own
 *   ecritures.csv               the same entries as a ";" CSV, with each entry's receipt file names
 *   <name>.pdf                  the month PDF, the same document as "Export PDF" (receipts appended when the box is ticked)
 */
import type { MonthReceipts, MonthStatements } from "../bank/receipts";
import { JOURNAL, fecAmount, fecFile, latin9, padAccount, type Ledger } from "./fec";
import { zipReceiptName } from "./receipt-names";
import { zip } from "./zip";

const STATUS = { attached: "joint", missing: "manquant", lost: "perdu (Qonto)", unknown: "inconnu" } as const;

const STATEMENT_PROBLEM = {
  disabled: "relevé : Qonto non configuré",
  notOver: "relevé : mois en cours",
  none: "relevé pas encore disponible",
  denied: "relevé : clé sans accès",
  error: "relevé : Qonto indisponible",
} as const;

/** File name of a month's statement: the main (or only) account's plainly, the others with their name. */
function statementName(ym: string, account: string, plain: boolean): string {
  const safe = account
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^A-Za-z0-9_-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 25);
  return `BQ_${ym}_RELEVE${plain || !safe ? "" : `_${safe}`}.pdf`;
}

const csvCell = (s: string) => (/[;"\r\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s);

export function monthZip(opts: {
  ledger: Ledger;
  accountLength: number;
  pdf: { name: string; bytes: Uint8Array };
  receipts: MonthReceipts | null;
  /** Qonto's statements of the month, and the Qonto account of each bank line (to point a line to its statement). */
  statements?: MonthStatements | null;
  ym?: string;
  txAccount?: Record<string, string | null>;
  when?: Date;
}): Uint8Array {
  const { ledger, receipts } = opts;
  const files: { name: string; data: Uint8Array }[] = [{ name: "FEC.txt", data: latin9(fecFile(ledger, opts.accountLength)) }];
  // Statements: main (or only) account first under the plain name.
  const st = opts.statements;
  const stFiles = [...(st?.files ?? [])].sort((a, b) => Number(b.main) - Number(a.main));
  const stNames = stFiles.map((f, i) => {
    const name = statementName(opts.ym ?? "", f.account, i === 0);
    files.push({ name: `pieces_jointes/${name}`, data: f.bytes });
    return { account: f.account, name };
  });
  const statementFor = (txId: string) => {
    const acc = opts.txAccount?.[txId];
    return (acc ? stNames.find((x) => x.account === acc) : undefined) ?? stNames[0];
  };
  // Receipt files and status per entry.
  const byEntry = new Map<string, { names: string[]; status: string }>();
  for (const e of ledger.entryList) {
    const lr = receipts?.byLine[e.txId];
    const names: string[] = [];
    (lr?.files ?? []).forEach((f, i) => {
      const name = zipReceiptName(e.num, i, f);
      names.push(name);
      files.push({ name: `pieces_jointes/${name}`, data: f.bytes });
    });
    const status = !receipts
      ? "non demandé"
      : receipts.problem === "disabled"
        ? "Qonto non configuré"
        : receipts.problem === "error"
          ? "Qonto indisponible"
          : lr?.failed
            ? "téléchargement impossible"
            : STATUS[lr?.status ?? "unknown"];
    // A line without a receipt of its own (bank fees, transfers, URSSAF...): the month's statement.
    if (!names.length) {
      const sn = statementFor(e.txId);
      if (sn) names.push(sn.name);
      byEntry.set(e.num, {
        names,
        status: sn ? `${status} (relevé)` : st?.problem ? `${status} ; ${STATEMENT_PROBLEM[st.problem]}` : status,
      });
      continue;
    }
    byEntry.set(e.num, { names, status });
  }
  files.push({ name: "ecritures.csv", data: new TextEncoder().encode(entriesCsv(ledger, opts.accountLength, byEntry)) });
  files.push({ name: opts.pdf.name, data: opts.pdf.bytes });
  return zip(files, opts.when);
}

/**
 * The same entries as the FEC in a ";" CSV most accounting software can map once: one row per side of
 * an entry, balanced per piece, dates JJ/MM/AAAA, comma decimals, UTF-8 with BOM. Fichier_Justificatif
 * names the entry's receipt files in pieces_jointes/ (comma-separated when there are several).
 */
function entriesCsv(ledger: Ledger, accountLength: number, byEntry: Map<string, { names: string[]; status: string }> = new Map()): string {
  const out = [
    [
      "Date",
      "Journal",
      "Compte",
      "Compte_Auxiliaire",
      "Numero_Piece",
      "Libelle",
      "Debit",
      "Credit",
      "Fichier_Justificatif",
      "Statut_Justificatif",
    ].join(";"),
  ];
  for (const r of ledger.rows) {
    const rec = byEntry.get(r.num);
    out.push(
      [
        r.date.split("-").reverse().join("/"),
        JOURNAL.code,
        padAccount(r.account, accountLength),
        "",
        r.piece,
        csvCell(r.label),
        fecAmount(r.debit),
        fecAmount(r.credit),
        csvCell(rec?.names.join(",") ?? ""),
        rec?.status ?? "",
      ].join(";"),
    );
  }
  return `\ufeff${out.join("\r\n")}\r\n`;
}
