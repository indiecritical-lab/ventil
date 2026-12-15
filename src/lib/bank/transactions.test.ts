import { describe, expect, it } from "vitest";
import {
  classify,
  defaultVatRate,
  isCca,
  mainAccountTest,
  markOwnTransfers,
  paidFromMainOfLines,
  toApply,
  totals,
  type BankTx,
  type Classification,
  type RowChoice,
} from "./transactions";
import { parseAmount, parseDate, parseQontoCsv } from "./qonto-csv";

const tx = (p: Partial<BankTx>): BankTx => ({
  id: p.id ?? Math.random().toString(36),
  date: "2026-12-03",
  side: "debit",
  amount: 100,
  counterparty: "Acme",
  category: "online_service",
  method: "card",
  vatAmount: null,
  note: null,
  reference: null,
  account: null,
  ...p,
});

describe("classify", () => {
  it("suggests revenue for a sales credit and expense for a categorized debit", () => {
    expect(classify(tx({ side: "credit", category: "sales" }))).toMatchObject({ suggestion: "revenue", flags: [] });
    expect(classify(tx({ vatAmount: 20 }))).toMatchObject({ suggestion: "expense", flags: [] });
  });
  it("flags missing VAT and missing category", () => {
    expect(classify(tx({ category: null })).flags).toEqual(["uncategorized", "missingVat"]);
    expect(classify(tx({ side: "credit", category: null })).flags).toEqual(["uncategorized"]);
  });
  it("excludes URSSAF, tax, salary and internal transfers", () => {
    expect(classify(tx({ counterparty: "URSSAF Ile-de-France", category: null }))).toMatchObject({ suggestion: "exclude", kind: "urssaf" });
    expect(classify(tx({ counterparty: "DGFIP", category: null }))).toMatchObject({ suggestion: "exclude", kind: "tax" });
    expect(classify(tx({ category: "Impôts & taxes" }))).toMatchObject({ kind: "tax" });
    expect(classify(tx({ category: "salary" }))).toMatchObject({ suggestion: "exclude", kind: "salary" });
    expect(classify(tx({ category: "treasury_and_interco" }))).toMatchObject({ kind: "internal" });
    expect(classify(tx({ ownAccount: true, category: null }))).toMatchObject({ kind: "internal" });
    expect(classify(tx({ side: "credit", category: "Apport en capital" }))).toMatchObject({ kind: "financing" });
  });
  it("does not mistake a taxi for a tax", () => {
    expect(classify(tx({ counterparty: "Taxi G7", category: "transport", vatAmount: 1 })).kind).toBe("normal");
  });
  it("sends a refund received to expenses", () => {
    expect(classify(tx({ side: "credit", category: "refund" }))).toMatchObject({ suggestion: "expense", kind: "refund" });
  });
});

describe("totals and toApply", () => {
  const list = [
    tx({ id: "a", side: "credit", amount: 12_000, category: "sales" }),
    tx({ id: "b", amount: 1_200, vatAmount: 200 }),
    tx({ id: "c", amount: 50, category: "fees" }), // bank fee, no VAT
    tx({ id: "d", amount: 120, side: "credit", category: "refund", vatAmount: 20 }),
    tx({ id: "e", amount: 900, counterparty: "URSSAF", category: null }),
  ];
  const classes: Record<string, Classification> = Object.fromEntries(list.map((t) => [t.id, classify(t)]));
  const choices: Record<string, RowChoice> = Object.fromEntries(
    list.map((t) => [t.id, { assignment: classes[t.id].suggestion, vatRate: 0.2 }]),
  );
  choices.c.vatRate = 0;

  it("sums by assignment with refunds subtracting", () => {
    const s = totals(list, choices, classes);
    expect(s.revenue).toEqual({ ttc: 12_000, ht: 10_000, vat: 2_000, count: 1 });
    expect(s.expenses).toEqual({ ttc: 1_130, ht: 950, vat: 180, count: 3 });
    expect(s.urssafPaid).toBe(900);
  });
  it("keeps TTC when VAT matches the settings rate, else HT with an effective rate", () => {
    const s = totals(list, choices, classes);
    expect(toApply(s.revenue, 0.2)).toEqual({ amount: 12_000, basis: "TTC" });
    const e = toApply(s.expenses, 0.2);
    expect(e.basis).toBe("HT");
    expect(e.amount).toBe(950);
    expect(Math.round(950 * e.tvaRate! * 100) / 100).toBe(180);
  });
});

describe("Qonto CSV", () => {
  it("parses French and English number and date formats", () => {
    expect(parseAmount("-1 234,56")).toBe(-1234.56);
    expect(parseAmount("1,234.56")).toBe(1234.56);
    expect(parseAmount("")).toBeNull();
    expect(parseDate("03-12-2026 10:22:11")).toBe("2026-12-03");
    expect(parseDate("2026-12-03")).toBe("2026-12-03");
    expect(parseDate("2026-11-30 23:30:00", true)).toBe("2026-12-01");
  });

  it("reads the English full export and keeps only the month", () => {
    const csv = [
      "Status;Transaction ID;Operation date (UTC);Operation date (local);Settlement date (UTC);Settlement date (local);Counterparty name;Payment method;Initiator;Category;Reference;Note;Total amount (incl. VAT);Currency;Total amount (incl. VAT) (local);Currency (local);Total VAT amount;Attachment",
      "settled;t1;;;;03-12-2026 09:00:00;Client SA;transfer;;Sales;FAC-12;;12000,00;EUR;12000,00;EUR;;",
      'settled;t2;;;;05-12-2026 09:00:00;"Figma, Inc.";card;Jean Dupont;Online service;;;-24,00;EUR;-24,00;EUR;4,00;fig.pdf',
      "settled;t3;;;;28-11-2026 09:00:00;Old;card;;;;;-10,00;EUR;-10,00;EUR;;",
      "declined;t4;;;;06-12-2026 09:00:00;Nope;card;;;;;-5,00;EUR;-5,00;EUR;;",
    ].join("\r\n");
    const r = parseQontoCsv("﻿" + csv, 2026, 12);
    expect(r.transactions.map((t) => [t.id, t.side, t.amount, t.vatAmount, t.counterparty])).toEqual([
      ["t1", "credit", 12000, null, "Client SA"],
      ["t2", "debit", 24, 4, "Figma, Inc."],
    ]);
    expect(r.outsideMonth).toBe(1);
    expect(r.skipped).toBe(1);
    expect(r.columns.amount).toBe("Total amount (incl. VAT)");
  });

  it("reads a French export with debit/credit columns (guessed layout)", () => {
    const csv =
      "Date de l'opération;Nom de la contrepartie;Catégorie;Débit;Crédit;Montant de la TVA\n02/12/2026;URSSAF;;900,00;;\n04/12/2026;Client;Ventes;;6000,00;1000,00\n";
    const r = parseQontoCsv(csv, 2026, 12);
    expect(r.transactions.map((t) => [t.side, t.amount, t.vatAmount])).toEqual([
      ["debit", 900, null],
      ["credit", 6000, 1000],
    ]);
  });

  it("reads the real French full export layout (anonymised)", () => {
    const header =
      "Statut;Date de la valeur (UTC);Date de la valeur (local);Date de l'opération (UTC);Date de l'opération (local);Montant total (TTC);Débit;Crédit;Solde;Devise;Montant total (TTC) (local);Devise (local);Montant total de la TVA;Montant total (HT);Montant de la TVA (0.0\u00a0%);Montant (0.0\u00a0% HT);Montant de la TVA (20.0\u00a0%);Montant (20.0\u00a0% HT);Nom du compte;IBAN du compte;Nom de la contrepartie;IBAN de la contrepartie;Méthode de paiement;Nom de la carte;Initiateur;Adresse email de l'initiateur;Équipe;Justificatif;Justificatif requis;Justificatif perdu;Identifiant de transaction;Référence;Note;Banque;ID du compte;Catégorie de trésorerie;Sous-catégorie de trésorerie";
    const row = (o: Record<string, string>) =>
      header
        .split(";")
        .map((h) => o[h] ?? "")
        .join(";");
    const base = { Statut: "Exécuté", "Nom du compte": "Compte principal", "IBAN du compte": "FR7600000000000000000000001", Devise: "EUR" };
    const csv = [
      header,
      row({
        ...base,
        "Date de la valeur (local)": "27-11-2026 10:00:00",
        "Montant total (TTC)": "1200,00",
        Crédit: "1200,00",
        "Montant total de la TVA": "200,00",
        "Nom de la contrepartie": "CLIENT A",
        "Méthode de paiement": "Transférer",
        "Identifiant de transaction": "r1",
        "Catégorie de trésorerie": "Chiffre d'affaires",
      }),
      row({
        ...base,
        "Date de la valeur (local)": "27-11-2026 10:00:00",
        "Montant total (TTC)": "-200,00",
        Débit: "200,00",
        "Nom de la contrepartie": "TVA",
        "Méthode de paiement": "Transférer",
        "Identifiant de transaction": "r2",
        "Catégorie de trésorerie": "Impôts et taxes",
        "Sous-catégorie de trésorerie": "Paiements de la TVA",
      }),
      row({
        ...base,
        "Date de la valeur (local)": "23-11-2026 10:00:00",
        "Montant total (TTC)": "-2600,00",
        Débit: "2600,00",
        "Nom de la contrepartie": "Jean Dupont",
        "Méthode de paiement": "Transférer",
        "Identifiant de transaction": "r3",
        Référence: "Remboursement CCA",
        "Catégorie de trésorerie": "Frais bancaires",
        "Sous-catégorie de trésorerie": "Remboursements de prêts",
      }),
      row({
        ...base,
        "Date de la valeur (local)": "19-11-2026 10:00:00",
        "Montant total (TTC)": "2781,24",
        Crédit: "2781,24",
        "Nom de la contrepartie": "Jean Dupont",
        "Méthode de paiement": "Transférer",
        "Identifiant de transaction": "r4",
        Référence: "Apport Personnel (AE URSSAF Octobre)",
        "Catégorie de trésorerie": "Subventions et aides",
      }),
      row({
        ...base,
        "Date de la valeur (local)": "19-11-2026 10:00:00",
        "Montant total (TTC)": "3,84",
        Crédit: "3,84",
        "Montant total de la TVA": "0,64",
        "Nom de la contrepartie": "Qonto",
        "Méthode de paiement": "Frais d'abonnement",
        "Identifiant de transaction": "r5",
        Référence: "qonto-credit-note.x",
        "Catégorie de trésorerie": "Frais bancaires",
        "Sous-catégorie de trésorerie": "Frais d'abonnement",
      }),
      row({
        ...base,
        "Date de la valeur (local)": "23-11-2026 10:00:00",
        "Montant total (TTC)": "-54,10",
        Débit: "54,10",
        "Nom de la contrepartie": "ASSUREUR",
        "Méthode de paiement": "Prélèvement",
        "Identifiant de transaction": "r6",
      }),
      row({
        ...base,
        Statut: "En cours",
        "Date de l'opération (local)": "25-11-2026 10:00:00",
        "Montant total (TTC)": "0,00",
        "Nom de la contrepartie": "HOLD",
        "Méthode de paiement": "Carte",
        "Identifiant de transaction": "r7",
      }),
      row({
        ...base,
        "Date de la valeur (local)": "01-12-2026 10:00:00",
        "Montant total (TTC)": "-27,60",
        Débit: "27,60",
        "Montant total de la TVA": "-4,60",
        "Nom de la contrepartie": "Qonto",
        "Identifiant de transaction": "r8",
      }),
    ].join("\n");
    const r = parseQontoCsv(csv, 2026, 11);
    expect(r.outsideMonth).toBe(1);
    expect(r.skipped).toBe(0);
    const got = Object.fromEntries(
      r.transactions.map((t) => [t.id, [t.side, t.amount, t.vatAmount, classify(t).suggestion, classify(t).kind]]),
    );
    expect(got).toEqual({
      r1: ["credit", 1200, 200, "revenue", "normal"],
      r2: ["debit", 200, null, "exclude", "tax"],
      r3: ["debit", 2600, null, "exclude", "financing"],
      r4: ["credit", 2781.24, null, "exclude", "financing"],
      r5: ["credit", 3.84, 0.64, "expense", "refund"],
      r6: ["debit", 54.1, null, "expense", "normal"],
    });
    expect(r.transactions.find((t) => t.id === "r2")?.category).toBe("Impôts et taxes / Paiements de la TVA");
    expect(r.transactions[0].account).toBeNull();

    // CCA rows feed the CCA fields; nothing else does.
    const classes = Object.fromEntries(r.transactions.map((t) => [t.id, classify(t)]));
    const choices = Object.fromEntries(r.transactions.map((t) => [t.id, { assignment: classes[t.id].suggestion, vatRate: 0.2 }]));
    const sum = totals(r.transactions, choices, classes);
    expect([sum.ccaIn, sum.ccaOut, sum.ccaCount]).toEqual([2781.24, 2600, 2]);
  });

  it("does not treat a capital contribution or a bank loan as CCA", () => {
    expect(isCca(tx({ side: "credit", category: "Apport en capital" }))).toBe(false);
    expect(isCca(tx({ reference: "Remboursement de prêt BPI" }))).toBe(false);
    expect(isCca(tx({ reference: "Remboursement compte courant" }))).toBe(true);
  });
});

describe("equipment flag", () => {
  it("lists flagged expense debits as assets at their HT price, still inside expenses", () => {
    const tx = {
      id: "a",
      date: "2026-12-03",
      side: "debit" as const,
      amount: 1_440,
      counterparty: "Apple",
      category: "Matériel",
      method: "card",
      vatAmount: 240,
      note: null,
      reference: null,
      account: null,
    };
    const classes = { a: classify(tx) };
    const sum = totals([tx], { a: { assignment: "expense", vatRate: 0.2, assetYears: 3 } }, classes);
    expect(sum.expenses.ttc).toBe(1_440);
    expect(sum.assets).toEqual([{ label: "Apple", amountHt: 1_200, years: 3 }]);
    expect(totals([tx], { a: { assignment: "expense", vatRate: 0.2 } }, classes).assets).toEqual([]);
  });
});

describe("equipment flag", () => {
  it("flags debits of 500 € HT or more", () => {
    expect(classify(tx({ amount: 720, vatAmount: 120 })).flags).toContain("equipment");
    expect(classify(tx({ amount: 599, vatAmount: 99.83 })).flags).not.toContain("equipment");
  });
});

describe("excluded lines that still move the cash", () => {
  const capital = tx({
    id: "k",
    side: "debit",
    amount: 99,
    counterparty: "Temp - NORTHWIND HOLDING",
    category: "Placements / Apport Capital",
    vatAmount: null,
  });
  const apport = tx({ id: "a", side: "credit", amount: 500, counterparty: "Jean Dupont", category: "Apport Personnel", vatAmount: null });
  const fees = tx({ id: "f", side: "debit", amount: 10, counterparty: "Bank", category: "Frais bancaires", vatAmount: 0 });
  const list = [capital, apport, fees];
  const classes: Record<string, Classification> = Object.fromEntries(list.map((t) => [t.id, classify(t)]));

  it("sends a capital or placement line to other money, an apport to the CCA", () => {
    expect(classes.k.kind).toBe("financing");
    const choices: Record<string, RowChoice> = Object.fromEntries(
      list.map((t) => [t.id, { assignment: classes[t.id].suggestion, vatRate: 0.2 }]),
    );
    const s = totals(list, choices, classes);
    expect(s.otherOut).toBe(99);
    expect(s.otherCount).toBe(1);
    expect(s.ccaIn).toBe(500);
  });

  it("follows the chosen destination, also for a line excluded by hand", () => {
    const choices: Record<string, RowChoice> = {
      k: { assignment: "exclude", vatRate: 0.2, cash: "none" },
      a: { assignment: "exclude", vatRate: 0.2, cash: "other" },
      f: { assignment: "exclude", vatRate: 0.2, cash: "other" },
    };
    const s = totals(list, choices, classes);
    expect(s.otherIn).toBe(500);
    expect(s.otherOut).toBe(10);
    expect(s.ccaCount).toBe(0);
  });
});

describe("Real moves of the main account", () => {
  const exclude: RowChoice = { assignment: "exclude", vatRate: 0.2 };
  const run = (list: BankTx[]) => {
    const classes = Object.fromEntries(list.map((t) => [t.id, classify(t)]));
    return totals(list, Object.fromEntries(list.map((t) => [t.id, exclude])), classes);
  };

  it("nets transfers to and from the pockets on the main account, plus taxes it paid", () => {
    const list = [
      tx({ id: "1", side: "debit", amount: 600, ownAccount: true, account: "Compte principal", mainAccount: true }),
      tx({ id: "2", side: "credit", amount: 600, ownAccount: true, account: "TVA", mainAccount: false }),
      tx({ id: "3", side: "credit", amount: 150, ownAccount: true, account: "Compte principal", mainAccount: true }),
      tx({ id: "4", side: "debit", amount: 80, counterparty: "URSSAF", account: "Compte principal", mainAccount: true }),
      tx({ id: "5", side: "debit", amount: 300, counterparty: "DGFIP", category: "TVA", account: "TVA", mainAccount: false }),
    ];
    expect(run(list)).toMatchObject({ mainToPockets: 530, mainToPocketsCount: 3 });
  });

  it("tells the taxes and URSSAF the main account paid itself from those paid out of a pocket", () => {
    const list = [
      tx({ id: "1", side: "debit", amount: 80, counterparty: "URSSAF", account: "Compte principal", mainAccount: true }),
      tx({ id: "2", side: "debit", amount: 400, counterparty: "DGFIP", category: "TVA", account: "Compte principal", mainAccount: true }),
      tx({ id: "3", side: "debit", amount: 300, counterparty: "DGFIP", category: "TVA", account: "TVA", mainAccount: false }),
      tx({
        id: "4",
        side: "debit",
        amount: 120,
        counterparty: "DGFIP",
        reference: "CFE 2026",
        account: "Compte principal",
        mainAccount: true,
      }),
    ];
    const s = run(list);
    expect(s).toMatchObject({ tvaPaid: 700, isCfePaid: 120, urssafPaid: 80 });
    expect(s.paidFromMain).toEqual({ tva: 400, urssaf: 80, isCfe: 120 });
    const lines = {
      source: "api" as const,
      importedAt: "2026-12-15T10:00:00Z",
      txs: list,
      choices: Object.fromEntries(list.map((t) => [t.id, exclude])),
      fill: { taxes: true, urssaf: false },
    };
    expect(paidFromMainOfLines(lines)).toEqual({ tva: 400, isCfe: 120 });
  });

  it("treats a single-account file as the main account, and gives up when accounts can't be told apart", () => {
    expect(run([tx({ id: "a", side: "debit", amount: 50, ownAccount: true })]).mainToPockets).toBe(50);
    expect(mainAccountTest([tx({ account: "Poche A" }), tx({ account: "Poche B" })])).toBeNull();
    expect(mainAccountTest([tx({ account: "Compte principal" }), tx({ account: "TVA" })])!(tx({ account: "Compte principal" }))).toBe(true);
  });
});

describe("charges without VAT in Qonto", () => {
  it("assume 0% on money out and the settings rate on money in", () => {
    expect(defaultVatRate(tx({ side: "debit" }), 0.2)).toBe(0);
    expect(defaultVatRate(tx({ side: "credit" }), 0.2)).toBe(0.2);
  });
});

describe("dividends, loans and capital received", () => {
  const exclude: RowChoice = { assignment: "exclude", vatRate: 0.2 };
  const run = (list: BankTx[], choices: Record<string, Partial<RowChoice>> = {}) => {
    const classes = Object.fromEntries(list.map((t) => [t.id, classify(t)]));
    return totals(list, Object.fromEntries(list.map((t) => [t.id, { ...exclude, ...choices[t.id] }])), classes);
  };

  it("excludes a dividend credit from revenue instead of adding TVA to it", () => {
    const c = classify(
      tx({ side: "credit", amount: 10_000, counterparty: "Filiale SAS", note: "Distribution de dividendes 2025", category: null }),
    );
    expect(c).toMatchObject({ suggestion: "exclude", kind: "financing" });
  });

  it("sorts money in by source and keeps debits in other money out", () => {
    const list = [
      tx({ id: "d", side: "credit", amount: 10_000, counterparty: "Filiale SAS", reference: "Dividendes", category: null }),
      tx({ id: "l", side: "credit", amount: 20_000, counterparty: "Banque", reference: "Déblocage prêt", category: "financing" }),
      tx({
        id: "k",
        side: "credit",
        amount: 1_000,
        counterparty: "Camille Martin",
        reference: "Libération du capital",
        category: "financing",
      }),
      tx({ id: "r", side: "debit", amount: 400, counterparty: "Banque", reference: "Échéance prêt", category: "financing" }),
    ];
    const s = run(list);
    expect(s).toMatchObject({ dividendsIn: 10_000, loanIn: 20_000, capitalIn: 1_000, otherIn: 0, otherOut: 400, otherCount: 4 });
    // A debit set to an inflow-only destination counts as other money out.
    expect(run(list, { r: { cash: "loan" } }).otherOut).toBe(400);
    // The user can move a line to another source.
    expect(run(list, { l: { cash: "other" } })).toMatchObject({ loanIn: 0, otherIn: 20_000 });
  });
});

describe("markOwnTransfers", () => {
  const main = (p: Partial<BankTx>) => tx({ account: "Compte principal", mainAccount: true, ...p });
  const pocket = (p: Partial<BankTx>) => tx({ account: "URSSAF", mainAccount: false, ...p });

  it("pairs a transfer to a pocket named URSSAF with its credit there, so it is not a URSSAF payment", () => {
    const list = [
      main({ id: "out", side: "debit", amount: 840, counterparty: "URSSAF", date: "2026-12-03", method: "transfer" }),
      pocket({ id: "in", side: "credit", amount: 840, counterparty: "Compte principal", date: "2026-12-03", method: "transfer" }),
    ];
    const marked = markOwnTransfers(list);
    expect(marked.map((t) => t.ownAccount)).toEqual([true, true]);
    expect(classify(marked[0]).kind).toBe("internal");
    expect(classify(list[0]).kind).toBe("urssaf");
  });

  it("does the same for any pocket: IS & CFE, TVA", () => {
    const list = [
      main({ id: "is", side: "debit", amount: 76.83, counterparty: "IS & CFE", date: "2026-12-02" }),
      tx({ id: "is-in", side: "credit", amount: 76.83, counterparty: "Compte principal", account: "IS & CFE", date: "2026-12-02" }),
      main({ id: "tva", side: "debit", amount: 1200, counterparty: "TVA", date: "2026-12-02" }),
      tx({ id: "tva-in", side: "credit", amount: 1200, counterparty: "Compte principal", account: "TVA", date: "2026-12-03" }),
    ];
    const marked = markOwnTransfers(list);
    expect(marked.every((t) => t.ownAccount)).toBe(true);
    expect(marked.map((t) => classify(t).kind)).toEqual(["internal", "internal", "internal", "internal"]);
  });

  it("leaves a real URSSAF debit alone when no pocket line matches it", () => {
    const list = [
      main({ id: "dd", side: "debit", amount: 610, counterparty: "URSSAF", date: "2026-12-05", method: "direct_debit" }),
      pocket({ id: "in", side: "credit", amount: 300, counterparty: "Compte principal", date: "2026-12-05" }),
    ];
    expect(markOwnTransfers(list)).toBe(list);
  });

  it("needs the same amount within three days, and two accounts", () => {
    const far = [
      main({ id: "a", side: "debit", amount: 50, counterparty: "URSSAF", date: "2026-12-01" }),
      pocket({ id: "b", side: "credit", amount: 50, counterparty: "Compte principal", date: "2026-12-09" }),
    ];
    expect(markOwnTransfers(far)).toBe(far);
    const single = [tx({ id: "a", side: "debit", amount: 50, counterparty: "URSSAF" })];
    expect(markOwnTransfers(single)).toBe(single);
  });
});
