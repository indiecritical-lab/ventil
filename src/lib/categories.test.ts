import { describe, expect, it } from "vitest";
import {
  categoryBreakdown,
  cleanCategories,
  guessCategory,
  labelKeys,
  looksLikeEquipment,
  qontoCategory,
  suggestCategory,
} from "./categories";

const tx = (counterparty: string, category: string | null = null, note: string | null = null) => ({
  counterparty,
  category,
  note,
  reference: null,
});

describe("guessCategory", () => {
  it("reads the Qonto category and the counterparty", () => {
    expect(guessCategory(tx("GITHUB, INC."))).toBe("software");
    expect(guessCategory(tx("SNCF VOYAGEURS"))).toBe("travel");
    expect(guessCategory(tx("UBER EATS"))).toBe("meals");
    expect(guessCategory(tx("UBER BV"))).toBe("travel");
    expect(guessCategory(tx("Le Petit Zinc", "Restaurants et bars"))).toBe("meals");
    expect(guessCategory(tx("Cabinet Dupont", "Honoraires comptables"))).toBe("fees");
    expect(guessCategory(tx("Free Mobile"))).toBe("telecom");
    expect(guessCategory(tx("Qonto", "Frais bancaires"))).toBe("bank");
    expect(guessCategory(tx("Acme", "online_service"))).toBe("software");
    expect(guessCategory(tx("Shell", "gas_station"))).toBe("travel");
    expect(guessCategory(tx("Mystery shop"))).toBe("other");
  });
});

describe("cleanCategories", () => {
  it("keeps any named category, merges trimmed names, drops zero amounts", () => {
    expect(cleanCategories({ software: 10.005, travel: 0, " Logiciels ": 5, Logiciels: 1, "": 3, bad: "x" })).toEqual({
      Logiciels: 6,
      software: 10.01,
    });
    expect(cleanCategories({ travel: 0 })).toBeNull();
  });
});

describe("categoryBreakdown", () => {
  it("sums by category and keeps the rest as uncategorized", () => {
    const rows = [
      { year: 2026, month: 1, expenses: { ht: 1000 }, input: { categories: { software: 300, travel: 200 } } },
      { year: 2026, month: 2, expenses: { ht: 500 }, input: {} },
      { year: 2026, month: 3, expenses: { ht: 400 }, input: { categories: { software: 400 } } },
      { year: 2025, month: 3, expenses: { ht: 999 }, input: { categories: { software: 999 } } },
    ];
    const b = categoryBreakdown(rows, 2026);
    expect(b.total).toBe(1900);
    expect(b.lines.map((l) => [l.key, l.total])).toEqual(
      [
        ["software", 700],
        ["uncategorized", 1000],
        ["travel", 200],
      ].sort((a, b) => (b[1] as number) - (a[1] as number)),
    );
    expect(b.lines.find((l) => l.key === "software")!.months.slice(0, 3)).toEqual([300, 0, 400]);
    expect(b.lines.find((l) => l.key === "uncategorized")!.share).toBeCloseTo(1000 / 1900);
  });
});

describe("Qonto categories", () => {
  it("uses Qonto's top-level cashflow category, else a guess", () => {
    expect(qontoCategory({ category: "Logiciels / Abonnements" })).toBe("Logiciels");
    expect(qontoCategory({ category: "online_service" })).toBeNull();
    expect(qontoCategory({ category: "Autre" })).toBeNull();
    expect(qontoCategory({ category: null })).toBeNull();
    expect(suggestCategory(tx("GitHub", "Logiciels / Abonnements"))).toBe("Logiciels");
    expect(suggestCategory(tx("GITHUB, INC.", "online_service"))).toBe("software");
  });

  it("spots equipment and maps built-in keys to labels", () => {
    expect(looksLikeEquipment(tx("LDLC.com"))).toBe(true);
    expect(looksLikeEquipment(tx("Boutique", "Matériel / Informatique"))).toBe(true);
    expect(looksLikeEquipment(tx("Malt", "Sous-traitance"))).toBe(false);
    expect(labelKeys({ software: 10, Logiciels: 5 }, { software: "Logiciels" })).toEqual({ Logiciels: 15 });
  });
});
