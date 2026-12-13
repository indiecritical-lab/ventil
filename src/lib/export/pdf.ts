import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import type { Cell, ExportTable } from "./accountant";
import type { Company, Logo } from "../server/company";
import type { Lang } from "../i18n";
import { round2 } from "../money";

/**
 * Shared branded PDF layout for the accountant files: A4 landscape, a thin brand strip and a
 * letterhead on the first page (running header after), numbered sections, KPI tiles, tables with a
 * tinted head, light zebra and ruled totals, page footer with the Ventil mark. Kept sober so it
 * prints well in black and white. Standard Helvetica (WinAnsi), so no font file to ship.
 */

export const W = 842;
export const H = 595;
export const M = 36;
const hex = (h: string) => rgb(parseInt(h.slice(1, 3), 16) / 255, parseInt(h.slice(3, 5), 16) / 255, parseInt(h.slice(5, 7), 16) / 255);
const INK = hex("#1c2b29");
const GREY = hex("#5f6f6c");
/** Dashes for empty amounts and other quiet marks. */
const FAINT = hex("#a3afac");
/** Background of the intro box. */
const PAPER = hex("#f5f7f6");
const WHITE = rgb(1, 1, 1);

/** `light` mixed with white, `share` of it (0..1). */
const tint = (light: string, share: number) => {
  const c = (i: number) => Math.round(255 - (255 - parseInt(light.slice(i, i + 2), 16)) * share);
  return rgb(c(1) / 255, c(3) / 255, c(5) / 255);
};

/**
 * PDF colours from the company's brand colours (main and light, #rrggbb): the main one for bands,
 * headings and table heads, the light one for thin rules, and tints of it for fills. The defaults
 * are Ventil's original green #017363 and light green #7fd1c2, whose hand-picked tints are kept.
 */
export function palette(brand = "#017363", light = "#7fd1c2") {
  const original = brand.toLowerCase() === "#017363" && light.toLowerCase() === "#7fd1c2";
  return {
    BRAND: hex(brand),
    LIGHT: hex(light),
    TINT: original ? hex("#e5f6f2") : tint(light, 0.2),
    ZEBRA: original ? hex("#f4fbf9") : tint(light, 0.08),
    LINE: original ? hex("#d5ebe6") : tint(light, 0.33),
    INK,
    GREY,
    FAINT,
    PAPER,
    WHITE,
  };
}
export type Palette = ReturnType<typeof palette>;

/** Characters Helvetica (WinAnsi) cannot draw, replaced. */
export function clean(s: string): string {
  return s
    .replace(/[\u00a0\u202f\u2009]/g, " ")
    .replace(/[−‐‑]/g, "-")
    .replace(/[^\x20-\x7e\u00a0-\u00ff€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ]/g, "?");
}

export function money(n: number, lang: Lang): string {
  const neg = n < 0;
  const [int, dec] = Math.abs(round2(n)).toFixed(2).split(".");
  const grouped = int.replace(/\B(?=(\d{3})+(?!\d))/g, lang === "fr" ? " " : ",");
  return `${neg ? "-" : ""}${grouped}${lang === "fr" ? "," : "."}${dec} €`;
}

function fmt(v: Cell, col: number, tbl: ExportTable, lang: Lang): string {
  if (v === null || v === "") return "";
  if (typeof v === "number") {
    if (tbl.percent?.includes(col)) return `${(v * 100).toFixed(1).replace(".", lang === "fr" ? "," : ".")} %`;
    if (tbl.money.includes(col)) return v === 0 && tbl.head.length > 2 ? "—" : money(v, lang);
    return String(v);
  }
  // ISO dates as dd/mm/yyyy in French.
  if (lang === "fr" && /^\d{4}-\d{2}-\d{2}$/.test(v)) return `${v.slice(8, 10)}/${v.slice(5, 7)}/${v.slice(0, 4)}`;
  return v;
}

function fit(text: string, font: PDFFont, size: number, width: number): string {
  if (font.widthOfTextAtSize(text, size) <= width) return text;
  let s = text;
  while (s.length > 1 && font.widthOfTextAtSize(`${s}…`, size) > width) s = s.slice(0, -1);
  return `${s}…`;
}

export interface Report {
  /** Current vertical position (top of the next element). */
  y: number;
  newPage(): void;
  title(text: string, intro: string[]): void;
  kpis(tiles: [string, number][]): void;
  heading(name: string): void;
  /** Heading + table; a new page first when `fresh` or when little room is left. */
  section(tbl: ExportTable, fresh?: boolean): void;
  table(tbl: ExportTable, opts?: { maxWidth?: number; x?: number }): void;
  /** A table split into two side-by-side halves under one heading. */
  twoColumns(tbl: ExportTable): void;
  /** A grey paragraph (italic unless `plain`). */
  note(text: string, plain?: boolean): void;
  /** A new page first when less than `height` points are left. */
  ensure(height: number): void;
  /** Space before a block: `gap` points, or a new page when `height` more would not fit. */
  space(gap: number, height: number): void;
  /** Footer on the pages so far (call before appending other pages). */
  finish(footer: string): void;
  save(footer?: string): Promise<Uint8Array>;
  doc: PDFDocument;
  colors: Palette;
  fonts: { font: PDFFont; bold: PDFFont; oblique: PDFFont };
}

/** Company shown at the top of the first page (and its name in the band of every page). */
export type ReportCompany =
  | (Omit<Company, "brandColor" | "brandLight"> & Partial<Pick<Company, "brandColor" | "brandLight">> & { logo?: Logo | null })
  | null
  | undefined;

/** SVG path of a rectangle with rounded corners, drawn from its top-left corner (drawSvgPath's origin). */
function roundRect(w: number, h: number, rad: number): string {
  const r = Math.min(rad, w / 2, h / 2);
  return `M ${r} 0 H ${w - r} A ${r} ${r} 0 0 1 ${w} ${r} V ${h - r} A ${r} ${r} 0 0 1 ${w - r} ${h} H ${r} A ${r} ${r} 0 0 1 0 ${h - r} V ${r} A ${r} ${r} 0 0 1 ${r} 0 Z`;
}

/** The slices of the Ventil coin (docs/logo.svg), in the logo's 256 × 256 box before its inner transform. */
const COIN_SLICES = [
  "M24 128.00 A104 104 0 0 1 100 27.84 L100 228.16 A104 104 0 0 1 24 128.00 Z",
  "M112 45.24 A104 104 0 0 1 152 46.81 L152 249.19 A104 104 0 0 1 112 250.76 Z",
  "M164 50.43 A104 104 0 0 1 196 69.31 L196 226.69 A104 104 0 0 1 164 245.57 Z",
  "M208 81.55 A104 104 0 0 1 232 148.00 L232 148.00 A104 104 0 0 1 208 214.45 Z",
];
const VENTIL_GREEN = hex("#017363");

/** The Ventil mark, `size` points wide, its top-left corner at (x, top). */
function drawMark(page: PDFPage, x: number, top: number, size: number) {
  const s = size / 256;
  page.drawSvgPath(roundRect(256, 256, 56), { x, y: top, scale: s, color: VENTIL_GREEN });
  // The logo's <g transform="translate(128 124) scale(0.68) translate(-128 -138)">, folded into x, y and scale.
  for (const d of COIN_SLICES) page.drawSvgPath(d, { x: x + s * 40.96, y: top - s * 30.16, scale: s * 0.68, color: WHITE });
}

/** Starts a branded document; `band` is the document name shown at the top right of every page. */
export async function createReport(docTitle: string, band: string, lang: Lang, none: string, company?: ReportCompany): Promise<Report> {
  const doc = await PDFDocument.create();
  doc.setTitle(clean(docTitle));
  doc.setCreator("Ventil");
  if (company?.name) doc.setAuthor(clean(company.name));
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const oblique = await doc.embedFont(StandardFonts.HelveticaOblique);
  const STRIP = 5;
  const BOTTOM = M + 16;
  const colors = palette(company?.brandColor, company?.brandLight);
  const { BRAND, LIGHT, TINT, ZEBRA, LINE } = colors;
  const companyName = clean(company?.name || "Ventil");
  const bandText = clean(band);

  let page!: PDFPage;
  let sectionNo = 0;
  const r = { y: 0, colors } as Report;
  const draw = (s: string, x: number, yy: number, size: number, fnt: PDFFont = font, color = INK) =>
    page.drawText(clean(s), { x, y: yy, size, font: fnt, color });
  const drawRight = (s: string, right: number, yy: number, size: number, fnt: PDFFont = font, color = INK) => {
    const t = clean(s);
    page.drawText(t, { x: right - fnt.widthOfTextAtSize(t, size), y: yy, size, font: fnt, color });
  };
  /** Text with extra space between letters (small capitals look). */
  const tracked = (s: string, x: number, yy: number, size: number, fnt: PDFFont, color: typeof INK, track: number) => {
    let cx = x;
    for (const ch of clean(s)) {
      page.drawText(ch, { x: cx, y: yy, size, font: fnt, color });
      cx += fnt.widthOfTextAtSize(ch, size) + track;
    }
    return cx - x - track;
  };
  const hairline = (x1: number, x2: number, yy: number, color = LINE, thickness = 0.6) =>
    page.drawLine({ start: { x: x1, y: yy }, end: { x: x2, y: yy }, thickness, color });

  // A thin brand strip on every page; the running header (company left, document right) from page 2.
  const addPage = (first: boolean) => {
    page = doc.addPage([W, H]);
    page.drawRectangle({ x: 0, y: H - STRIP, width: W, height: STRIP, color: BRAND });
    if (first) {
      r.y = H - STRIP - 22;
      return;
    }
    const base = H - STRIP - 22;
    draw(fit(companyName, bold, 9, W / 2), M, base, 9, bold, INK);
    drawRight(fit(bandText, font, 8.5, W / 2 - M), W - M, base, 8.5, font, GREY);
    hairline(M, W - M, base - 9);
    r.y = base - 9 - 22;
  };
  r.newPage = () => addPage(false);
  r.ensure = (height) => {
    if (r.y - height < BOTTOM) r.newPage();
  };
  /** `gap` of space then room for `height`, or a new page (no gap at its top). */
  const space = (gap: number, height: number, fresh = false) => {
    if (fresh || r.y - gap - height < BOTTOM) r.newPage();
    else r.y -= gap;
  };
  r.space = (gap, height) => space(gap, height);

  // Letterhead on the first page: logo, company name, SIREN and address on the left, document on the right.
  const letterhead = async () => {
    const top = r.y;
    let logoW = 0;
    let logoH = 0;
    if (company?.logo) {
      try {
        const img = company.logo.type === "image/png" ? await doc.embedPng(company.logo.bytes) : await doc.embedJpg(company.logo.bytes);
        const scale = Math.min(140 / img.width, 42 / img.height);
        logoW = img.width * scale;
        logoH = img.height * scale;
        page.drawImage(img, { x: M, y: top - logoH, width: logoW, height: logoH });
      } catch {
        /* unreadable logo: text only */
      }
    }
    const x = M + (logoW ? logoW + 14 : 0);
    const sub = company
      ? [company.siren && `SIREN ${company.siren}`, ...(company.address ?? "").split(/\n+/).map((l) => l.trim())]
          .filter(Boolean)
          .join("  ·  ")
      : "";
    const textH = 15 + (sub ? 13 : 0);
    let ty = top - Math.max(0, (logoH - textH) / 2) - 12;
    draw(fit(companyName, bold, 13, W / 2 - x + M), x, ty, 13, bold, INK);
    if (sub) {
      ty -= 14;
      draw(fit(clean(sub), font, 8, W / 2 - x + M), x, ty, 8, font, GREY);
    }
    drawRight(fit(bandText, font, 8.5, W / 2 - M), W - M, top - 11, 8.5, font, GREY);
    r.y = top - Math.max(logoH, textH) - 12;
    hairline(M, W - M, r.y);
    r.y -= 22;
  };

  r.title = (text, intro) => {
    // "Relevé mensuel · Novembre 2026": the kind of document as a small label above the period.
    const parts = clean(text).split(" · ");
    if (parts.length > 1) {
      tracked(parts[0].toUpperCase(), M, r.y - 8, 8, bold, BRAND, 1.2);
      r.y -= 14;
    }
    draw(parts.slice(parts.length > 1 ? 1 : 0).join(" · "), M, r.y - 20, 24, bold, INK);
    r.y -= 33;
    if (intro.length) {
      const lineH = 11;
      const boxH = intro.length * lineH + 12;
      page.drawSvgPath(roundRect(W - 2 * M, boxH, 4), { x: M, y: r.y, color: colors.PAPER });
      intro.forEach((line, i) => {
        const yy = r.y - 6 - (i + 1) * lineH + 3;
        page.drawCircle({ x: M + 12, y: yy + 2.6, size: 1.3, color: FAINT });
        draw(fit(clean(line), font, 8, W - 2 * M - 34), M + 20, yy, 8, font, GREY);
      });
      r.y -= boxH;
    }
    r.y -= 14;
  };

  r.kpis = (tiles) => {
    const gap = 10;
    const tileW = (W - 2 * M - gap * (tiles.length - 1)) / tiles.length;
    const tileH = 54;
    tiles.forEach(([label, value], i) => {
      const x = M + i * (tileW + gap);
      // The last tile (cash left or year-end cash) is the headline: filled with the brand colour.
      const lead = i === tiles.length - 1;
      page.drawSvgPath(roundRect(tileW, tileH, 5), {
        x,
        y: r.y,
        color: lead ? BRAND : WHITE,
        borderColor: lead ? BRAND : LINE,
        borderWidth: 0.8,
      });
      draw(fit(clean(label), font, 8, tileW - 28), x + 14, r.y - 18, 8, font, lead ? WHITE : GREY);
      draw(money(value, lang), x + 14, r.y - 40, 17, bold, lead ? WHITE : INK);
    });
    r.y -= tileH + 20;
  };

  r.note = (text, plain = false) => {
    r.y -= 6;
    const fnt = plain ? font : oblique;
    const size = plain ? 9 : 8;
    const words = clean(text).split(" ");
    let line = "";
    const flush = () => {
      if (!line) return;
      if (r.y < BOTTOM + 8) r.newPage();
      draw(line, M, r.y - size - 1, size, fnt, plain ? INK : GREY);
      r.y -= size * 1.5;
      line = "";
    };
    for (const w of words) {
      if (fnt.widthOfTextAtSize(`${line} ${w}`.trim(), size) > W - 2 * M) flush();
      line = `${line} ${w}`.trim();
    }
    flush();
    r.y -= 4;
  };

  r.table = (tbl, opts = {}) => {
    const X = opts.x ?? M;
    // Two- and three-column tables (item, amount) stay half the page wide, so the amount sits near its label.
    const avail = opts.maxWidth ?? (tbl.head.length <= 3 ? (W - 2 * M - 28) / 2 : W - 2 * M);
    const cells = tbl.rows.map((row) => row.map((v, i) => clean(fmt(v, i, tbl, lang))));
    const head = tbl.head.map(clean);
    const numeric = (i: number) =>
      tbl.money.includes(i) || !!tbl.percent?.includes(i) || tbl.rows.some((row) => typeof row[i] === "number");
    // Natural column widths at a given size, then shrink the font until the table fits.
    let size = 8;
    const PAD = 7;
    const natural = (sz: number) =>
      head.map((h, i) => {
        const capText = tbl.textLast && i === head.length - 1 ? 160 : i === 0 ? 190 : Infinity;
        // A header may wrap between words, never inside one.
        const word = Math.max(...h.split(" ").map((x) => bold.widthOfTextAtSize(x, sz - 0.5)));
        const w = Math.max(
          word,
          bold.widthOfTextAtSize(h, sz - 0.5) * (numeric(i) ? 0.6 : 1),
          ...cells.map((row, ri) =>
            row[i] ? ((tbl.total && ri === cells.length - 1) || i === tbl.totalCol ? bold : font).widthOfTextAtSize(row[i], sz) + 2 : 0,
          ),
        );
        // Padding on both sides, and a hair so a word measured at its exact width is not cut by rounding.
        return Math.min(capText, w) + 2 * PAD + 0.01;
      });
    let widths = natural(size);
    while (widths.reduce((a, b) => a + b, 0) > avail && size > 6) widths = natural((size -= 0.5));
    const total = widths.reduce((a, b) => a + b, 0);
    if (total > avail) widths = widths.map((w) => (w * avail) / total);
    else widths[tbl.stretch ?? 0] += avail - total; // stretch the label column to the full width
    const headSize = size - 0.5;
    const rowH = size * 2;
    const tableW = widths.reduce((a, b) => a + b, 0);
    const xs = widths.map((_, i) => X + widths.slice(0, i).reduce((a, b) => a + b, 0));
    const cellX = (i: number, s: string, fnt: PDFFont, sz = size) =>
      i > 0 && numeric(i) ? xs[i] + widths[i] - PAD - fnt.widthOfTextAtSize(s, sz) : xs[i] + PAD;

    let zebra = 0;
    const drawRow = (values: string[], style: "body" | "total") => {
      const isTotal = style === "total";
      if (isTotal) {
        page.drawRectangle({ x: X, y: r.y - rowH, width: tableW, height: rowH, color: TINT });
        hairline(X, X + tableW, r.y, INK, 0.9);
      } else if (zebra++ % 2 === 1) page.drawRectangle({ x: X, y: r.y - rowH, width: tableW, height: rowH, color: ZEBRA });
      const tc = tbl.totalCol;
      if (tc !== undefined && !isTotal)
        page.drawRectangle({ x: xs[tc], y: r.y - rowH, width: widths[tc], height: rowH, color: TINT, opacity: 0.7 });
      values.forEach((v, i) => {
        const fnt = isTotal || i === tc ? bold : font;
        const s = fit(v, fnt, size, widths[i] - 2 * PAD);
        page.drawText(s, {
          x: cellX(i, s, fnt),
          y: r.y - rowH / 2 - size * 0.35,
          size,
          font: fnt,
          color: s === "—" ? FAINT : INK,
        });
      });
      r.y -= rowH;
    };

    // Header row on a light tint with a brand rule under it, wrapped to two lines when a label is wider than its column.
    const drawHead = () => {
      zebra = 0;
      const split = head.map((h, i) => {
        const w = widths[i] - 2 * PAD;
        if (bold.widthOfTextAtSize(h, headSize) <= w) return [h];
        const words = h.split(" ");
        let l1 = "";
        while (words.length && bold.widthOfTextAtSize(`${l1} ${words[0]}`.trim(), headSize) <= w) l1 = `${l1} ${words.shift()}`.trim();
        if (!l1) l1 = words.shift() ?? "";
        return [l1, words.join(" ")].filter(Boolean).map((l) => fit(l, bold, headSize, w));
      });
      const lines = Math.max(...split.map((l) => l.length));
      const hh = rowH + 2 + (lines - 1) * headSize * 1.15;
      page.drawRectangle({ x: X, y: r.y - hh, width: tableW, height: hh, color: TINT });
      hairline(X, X + tableW, r.y - hh, BRAND, 1.2);
      split.forEach((ls, i) =>
        ls.forEach((l, li) => {
          // Bottom-align the labels so one-line and two-line headers share a baseline.
          const yy = r.y - hh + headSize * 0.95 + (ls.length - 1 - li) * headSize * 1.15;
          page.drawText(l, { x: cellX(i, l, bold, headSize), y: yy, size: headSize, font: bold, color: BRAND });
        }),
      );
      r.y -= hh;
    };

    drawHead();
    cells.forEach((row, ri) => {
      if (r.y - rowH < BOTTOM) {
        r.newPage();
        drawHead();
      }
      drawRow(row, tbl.total && ri === cells.length - 1 ? "total" : "body");
    });
    if (!cells.length) {
      draw(tbl.empty ?? none, X + PAD, r.y - rowH / 2 - size * 0.35, size, oblique, GREY);
      r.y -= rowH;
    }
    hairline(X, X + tableW, r.y, LINE, 0.6);
  };

  r.heading = (name) => {
    sectionNo++;
    const no = String(sectionNo).padStart(2, "0");
    const base = r.y - 13;
    draw(no, M, base, 10, bold, BRAND);
    draw(name, M + bold.widthOfTextAtSize(no, 10) + 9, base, 13, bold, INK);
    hairline(M, W - M, base - 8, LIGHT, 0.8);
    r.y -= 30;
  };

  r.section = (tbl, fresh = false) => {
    // Keep short tables whole and never leave a heading with fewer than ~5 rows under it.
    space(18, 30 + 24 + Math.min(Math.max(tbl.rows.length, 1), 6) * 16, fresh);
    r.heading(tbl.name);
    r.table(tbl);
  };

  r.twoColumns = (tbl) => {
    // Both halves side by side on one page: move to a new page when they would not fit.
    const half = Math.ceil(tbl.rows.length / 2);
    r.ensure(30 + 20 + half * 16);
    r.heading(tbl.name);
    const gap = 28;
    const colW = (W - 2 * M - gap) / 2;
    const top = r.y;
    r.table({ ...tbl, rows: tbl.rows.slice(0, half) }, { maxWidth: colW });
    const left = r.y;
    r.y = top;
    r.table({ ...tbl, rows: tbl.rows.slice(half) }, { maxWidth: colW, x: M + colW + gap });
    r.y = Math.min(left, r.y);
  };

  let finished = false;
  r.finish = (footer) => {
    if (finished) return;
    finished = true;
    const pages = doc.getPages();
    pages.forEach((p, i) => {
      page = p;
      hairline(M, W - M, M - 6);
      drawMark(p, M, M - 13, 9);
      const right = clean(lang === "fr" ? `Page ${i + 1} / ${pages.length}` : `Page ${i + 1} of ${pages.length}`);
      drawRight(right, W - M, M - 20, 7.5, bold, INK);
      p.drawText(fit(clean(footer), font, 6.5, W - 2 * M - 90), { x: M + 14, y: M - 20, size: 6.5, font, color: GREY });
    });
  };

  r.save = async (footer) => {
    if (footer !== undefined) r.finish(footer);
    return doc.save();
  };
  r.doc = doc;
  r.fonts = { font, bold, oblique };

  addPage(true);
  await letterhead();
  return r;
}
