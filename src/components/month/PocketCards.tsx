"use client";

import { Fragment } from "react";
import { rulesOf } from "@/lib/legal-forms";
import { pocketGroups, type CashCarry, type Pocket as PocketKey } from "@/lib/planning/balances";
import { RENTAL_SOCIAL_LEVIES, type MonthResult, type Settings } from "@/lib/pockets";
import { monthLabel } from "@/lib/i18n";
import { eur, pct, transferNote } from "@/lib/format";
import { useDateFormat, useT } from "../layout/LangProvider";
import { formatDate } from "@/lib/date-format";
import { AnimatedNumber, Card, cx } from "../ui";
import { round2, toCents, toEuros } from "@/lib/money";

export interface PocketProps {
  name: string;
  description: string;
  note: string;
  amount: number;
  /** Tailwind background class of the pocket's colour (bg-tva, bg-urssaf, bg-iscfe). */
  accent: string;
  detail: React.ReactNode;
  warning?: string;
  badge?: string;
}

/** The props of a <Pocket> element (kept as JSX below so the details read like the card they describe). */
const props = (el: React.ReactElement<PocketProps>): PocketProps => el.props;
function Pocket(_: PocketProps) {
  return null;
}

/** One transfer: a sub-account and the pockets it holds (several when pockets share a sub-account). */
export interface PocketGroup {
  holder: PocketKey;
  name: string;
  /** What to transfer: the positive amounts of its pockets (a TVA credit sets nothing aside). */
  amount: number;
  note: string;
  members: PocketProps[];
}

/** The month's transfers to the pocket sub-accounts, with each pocket's amount and how it was found. */
export function usePocketGroups(result: MonthResult, settings: Settings, year: number, month: number): PocketGroup[] {
  const t = useT();
  const dateFormat = useDateFormat();
  const r = result;
  const isRate =
    r.isNormalPart > 0 && r.isReducedPart > 0
      ? `${pct(settings.isReducedRate)} / ${pct(settings.isNormalRate)}`
      : r.isNormalPart > 0
        ? pct(settings.isNormalRate)
        : pct(settings.isReducedRate);
  const ir = settings.taxRegime === "IR";
  const tax = ir ? "IR" : "IS";
  const cards: Record<"tva" | "urssaf" | "isCfe", PocketProps> = {
    tva: props(
      <Pocket
        name="TVA"
        description={t.tvaDesc}
        note={transferNote("TVA", year, month)}
        amount={r.tvaPocket}
        accent="bg-tva"
        detail={t.tvaDetail(eur(r.revenue.tva), eur(r.expenses.tva))}
        warning={r.tvaPocket < 0 ? t.tvaCredit(eur(-r.tvaPocket)) : undefined}
      />,
    ),
    urssaf: props(
      <Pocket
        name="URSSAF"
        description={
          settings.legalForm === "SCI"
            ? t.urssafDescSci
            : rulesOf(settings.legalForm).regime === "assimile"
              ? t.urssafDescAssimile
              : t.urssafDesc
        }
        note={transferNote("URSSAF", year, month)}
        amount={r.urssafPocket}
        accent="bg-urssaf"
        detail={
          <>
            {settings.taxRegime === "IR" && rulesOf(settings.legalForm).regime === "tns" && settings.legalForm !== "SCI"
              ? t.urssafOnProfit(eur(Math.max(0, r.isBase + r.urssafOwed)), pct(settings.urssafRate))
              : `${eur(r.netRemuneration)} net × ${pct(settings.urssafRate)}`}
            {r.urssafFloorTopUp > 0 ? (
              <>
                <br />
                {t.urssafFloorDetail(eur(r.urssafFloorTopUp), eur(r.urssafMinYtd), r.urssafPriorYtd > 0 ? eur(r.urssafPriorYtd) : null)}
              </>
            ) : (
              r.urssafMinYtd > 0 && (
                <>
                  <br />
                  {t.urssafFloorCovered(eur(r.urssafMinYtd))}
                </>
              )
            )}
            {r.urssafImposed && r.urssafSkipped === 0 && (
              <>
                <br />
                {r.urssafImposed.topUp > 0
                  ? t.imposedDetail(
                      eur(r.urssafImposed.topUp),
                      eur(Math.max(0, r.urssafImposed.target - r.urssafImposed.saved)),
                      r.urssafImposed.monthsLeft,
                    )
                  : t.imposedCovered()}
              </>
            )}
            {r.urssafDebt && r.urssafDebt.part > 0 && (
              <>
                <br />
                {t.debtDetail(eur(r.urssafDebt.part), eur(Math.max(0, r.urssafDebt.target - r.urssafDebt.saved)), r.urssafDebt.monthsLeft)}
              </>
            )}
            {r.urssafDebt?.next && (
              <>
                <br />
                {t.debtNext(r.urssafDebt.next.label, eur(r.urssafDebt.next.amount), formatDate(r.urssafDebt.next.due, dateFormat))}
              </>
            )}
            {r.urssafImposed?.next && (
              <>
                <br />
                {t.imposedNext(
                  eur(r.urssafImposed.next.amount),
                  settings.urssafSchedule === "monthly20" ? 20 : 5,
                  t.months[r.urssafImposed.next.month - 1],
                  r.urssafImposed.next.year,
                )}
              </>
            )}
          </>
        }
        badge={
          r.urssafSkipped > 0
            ? t.urssafSkippedBadge
            : r.urssafDebt && r.urssafDebt.part > 0
              ? t.debtBadge
              : r.urssafImposed && r.urssafImposed.topUp > 0
                ? t.imposedBadge
                : r.urssafFloorTopUp > 0
                  ? t.urssafFloorActive
                  : undefined
        }
        warning={r.urssafSkipped > 0 ? t.urssafSkippedNote(eur(r.urssafSkipped)) : undefined}
      />,
    ),
    isCfe: props(
      <Pocket
        name={ir ? t.irPocketName : "IS & CFE"}
        description={ir ? t.irPocketDesc : t.isCfeDesc}
        note={transferNote(ir ? "IR et CFE" : "IS et CFE", year, month)}
        amount={r.isCfePocket}
        accent="bg-iscfe"
        detail={
          <>
            {ir
              ? t.irDetail(
                  eur(r.isAmount),
                  pct(settings.tmi + (settings.legalForm === "SCI" ? RENTAL_SOCIAL_LEVIES : 0)),
                  eur(Math.max(0, r.isBase)),
                )
              : t.isDetail(eur(r.isAmount), isRate, eur(Math.max(0, r.isBase)))}
            {r.assetsHt > 0 && (
              <>
                <br />
                {t.assetsOutDetail(eur(r.assetsHt))}
              </>
            )}
            {r.depreciation > 0 && (
              <>
                <br />
                {t.depreciationDetail(eur(r.depreciation))}
              </>
            )}
            {r.dividendsIn > 0 && (
              <>
                <br />
                {t.dividendsTaxedLine(eur(r.dividendsIn), eur(r.dividendsTaxed))}
              </>
            )}
            {r.isCatchUp > 0 && (
              <>
                <br />
                {t.isCatchUpDetail(tax, eur(r.isCatchUp))}
              </>
            )}
            <br />+ CFE {eur(r.cfeProvision)}
            {r.isBacklog && r.isSkipped === 0 && (
              <>
                <br />
                {t.isBacklogLeft(eur(r.isBacklog.left), `${t.months[r.isBacklog.until.month - 1].toLowerCase()} ${r.isBacklog.until.year}`)}
              </>
            )}
            {!ir && r.priorProfitYtd > 0 && (
              <>
                <br />
                {t.priorProfit(eur(r.priorProfitYtd))}
              </>
            )}
          </>
        }
        badge={r.isSkipped > 0 ? t.urssafSkippedBadge : r.isCatchUp > 0 ? t.isCatchUpBadge : undefined}
        warning={
          r.isSkipped > 0 && r.isBacklog
            ? t.isSkippedNote(tax, eur(r.isSkipped), `${t.months[r.isBacklog.until.month - 1].toLowerCase()} ${r.isBacklog.until.year}`)
            : undefined
        }
      />,
    ),
  };
  return pocketGroups(settings.pocketShare).map((g) => {
    const members = g.members.map((p) => cards[p]);
    if (members.length === 1)
      return { holder: g.holder, name: members[0].name, amount: Math.max(0, members[0].amount), note: members[0].note, members };
    const amount = toEuros(members.reduce((s, m) => s + toCents(Math.max(0, m.amount)), 0));
    const note = transferNote(
      members.map((m) => (m.name === "IS & CFE" ? "IS et CFE" : m.name === "IR & CFE" ? "IR et CFE" : m.name)).join(", "),
      year,
      month,
    );
    return { holder: g.holder, name: members.map((m) => m.name).join(" + "), amount, note, members };
  });
}

/**
 * Main account balance at the end of the month, pockets set aside: the start balance plus the month's
 * result, following the real transfers to the pockets when they are known. Without a start balance, the
 * month's result alone.
 */
export function cashAtMonthEnd(r: MonthResult, cash?: CashCarry | null, mainToPockets?: number): number {
  if (!cash) return r.spendable;
  const realMoves = mainToPockets !== undefined ? round2(r.totalPockets - mainToPockets) : 0;
  return round2(cash.opening + r.spendable + realMoves);
}

/**
 * What is really left on the main account at the end of the month, pockets set aside, with how it is
 * reached. `narrow` stacks the two halves (side column).
 */
export function CashCard({
  result,
  cash,
  narrow,
  className,
  mainToPockets,
}: {
  result: MonthResult;
  cash?: CashCarry | null;
  narrow?: boolean;
  className?: string;
  mainToPockets?: number;
}) {
  const t = useT();
  const r = result;
  // With the real transfers known, the main account follows them instead of the planned provisions.
  const realMoves = cash && mainToPockets !== undefined ? round2(r.totalPockets - mainToPockets) : null;
  const headline = cashAtMonthEnd(r, cash, mainToPockets);
  const transferTotal = Math.max(0, r.tvaPocket) + r.urssafPocket + r.isCfePocket;
  return (
    <Card
      className={cx(
        "flex flex-col gap-5 bg-gradient-to-b from-emerald-50/70 to-white to-60% p-5 dark:from-emerald-400/[0.05] dark:to-zinc-900",
        !narrow && "sm:flex-row sm:items-center sm:justify-between",
        className,
      )}
    >
      <div>
        <p className="text-xs font-medium uppercase tracking-wide text-emerald-700 dark:text-emerald-400">{t.spendable}</p>
        {/* With the cash carried from earlier months, the headline is what is really on the main
              account at the end of the month, pockets already set aside; the month's own result is a line below. */}
        <p
          className={cx(
            "mt-1 text-4xl font-medium tracking-tight tabular-nums transition-colors",
            headline < 0 && "text-red-600 dark:text-red-400",
          )}
        >
          <AnimatedNumber value={headline} format={eur} cents />
        </p>
        {cash && <p className="mt-0.5 text-xs text-zinc-500">{t.cashHeadlineNote}</p>}
        {headline < 0 && (
          <p className="mt-1 text-xs text-red-600 dark:text-red-400">
            {r.totalPockets > 0 ? t.spendableNegative : cash ? t.cashNegative : t.monthDeficit}
          </p>
        )}
        {cash && (
          <div
            className="mt-3 max-w-xs rounded-lg border border-zinc-200 px-3 py-2 text-sm tabular-nums dark:border-zinc-800"
            data-testid="cash-carry"
          >
            <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-0.5">
              <dt className="text-zinc-500">{t.cashOpening}</dt>
              <dd className="text-right">{eur(cash.opening)}</dd>
              <dt className="text-zinc-500">{t.cashMonth}</dt>
              <dd className="text-right">
                {r.spendable < 0 ? "−" : "+"}
                {eur(Math.abs(r.spendable))}
              </dd>
              {realMoves !== null && (
                <>
                  <dt className="text-zinc-500" title={t.cashRealMovesHelp(eur(mainToPockets!), eur(r.totalPockets))}>
                    {t.cashRealMoves(eur(mainToPockets!), eur(r.totalPockets))}
                  </dt>
                  <dd className="text-right" title={t.cashRealMovesHelp(eur(mainToPockets!), eur(r.totalPockets))}>
                    {realMoves < 0 ? "−" : "+"}
                    {eur(Math.abs(realMoves))}
                  </dd>
                </>
              )}
              <dt className="font-medium text-zinc-700 dark:text-zinc-300">{t.cashClosing}</dt>
              <dd className={cx("text-right font-semibold", headline < 0 && "text-red-600 dark:text-red-400")}>{eur(headline)}</dd>
            </dl>
            {!cash.fromSettings && (
              <p className="mt-1.5 text-xs text-zinc-500">{t.cashNoStart(monthLabel(t, cash.start.year, cash.start.month))}</p>
            )}
            {cash.gap && <p className="mt-1.5 text-xs text-amber-700 dark:text-amber-400">{t.cashUnsaved}</p>}
          </div>
        )}
      </div>
      <dl
        className={cx(
          "grid grid-cols-[1fr_auto] gap-x-6 gap-y-1 text-sm tabular-nums",
          narrow && "border-t border-zinc-200 pt-4 dark:border-zinc-800",
        )}
      >
        <dt className="text-zinc-500">{t.cashIn}</dt>
        <dd className="text-right">{eur(r.revenue.ttc)}</dd>
        <dt className="text-zinc-500">{t.expensesTtc}</dt>
        <dd className="text-right">
          {r.expenses.ttc > 0 ? "−" : ""}
          {eur(r.expenses.ttc)}
        </dd>
        <dt className="text-zinc-500">{t.netPay}</dt>
        <dd className="text-right">
          {r.netRemuneration > 0 ? "−" : ""}
          {eur(r.netRemuneration)}
        </dd>
        <dt className="text-zinc-500">{t.allPockets}</dt>
        <dd className="text-right">
          {r.totalPockets > 0 ? "−" : ""}
          {eur(r.totalPockets)}
        </dd>
        {(
          [
            ["dividendsIn", t.dividendsIn, r.dividendsIn],
            ["loanIn", t.loanIn, r.loanIn],
            ["capitalIn", t.capitalIn, r.capitalIn],
            ["other", t.otherNetLine, round2(r.otherIn - r.otherOut)],
          ] as const
        )
          .filter(([, , v]) => v !== 0)
          .map(([key, label, v]) => (
            <Fragment key={key}>
              <dt className="text-zinc-500">{label}</dt>
              <dd className="text-right">
                {v > 0 ? "+" : "−"}
                {eur(Math.abs(v))}
              </dd>
            </Fragment>
          ))}
        {r.ccaNet !== 0 && (
          <>
            <dt className="text-zinc-500">{t.ccaNetLine}</dt>
            <dd className="text-right">
              {r.ccaNet > 0 ? "+" : "−"}
              {eur(Math.abs(r.ccaNet))}
            </dd>
          </>
        )}
        <dt className="font-medium text-zinc-700 dark:text-zinc-300">{t.totalTransfer}</dt>
        <dd className="text-right font-medium">{eur(transferTotal)}</dd>
      </dl>
    </Card>
  );
}
