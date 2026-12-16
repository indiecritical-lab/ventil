"use client";

import { rulesOf } from "@/lib/legal-forms";
import { useEffect, useMemo, useRef, useState } from "react";
import { fromMonthIndex, isoMonthIndex, monthIndex, todayIso } from "@/lib/months";
import { ccaPosition, computeMonthAfter, type Settings } from "@/lib/pockets";
import type { Entry } from "@/lib/server/db";
import { monthLabel } from "@/lib/i18n";
import { eur } from "@/lib/format";
import { round2 } from "@/lib/money";
import { cashCarryInto } from "@/lib/planning/balances";
import { invoiceEstimate, type EstimateInvoice } from "@/lib/planning/invoice-estimate";
import type { MonthLines } from "@/lib/bank/transactions";
import { categoryLabel } from "@/lib/categories";
import { api } from "../api";
import { useT } from "../layout/LangProvider";
import { AppHeader } from "../layout/AppHeader";
import { AnimatedNumber, Card, cx, numberToInput, primaryButtonClass, riseDelay } from "../ui";
import { SettingsPanel } from "../settings/SettingsPanel";
import { useSettingsAutosave } from "../settings/useSettingsAutosave";
import { ReminderBanner } from "./ReminderBanner";
import { CashCard, cashAtMonthEnd, usePocketGroups } from "./PocketCards";
import { useMonthTransfers } from "./useMonthTransfers";
import { FlowChart, monthFlow } from "./FlowChart";
import { MonthSteps, type Step } from "./MonthSteps";
import { MonthPicker } from "./MonthPicker";
import { MonthFields } from "./MonthFields";
import { LinesActions } from "./LinesActions";
import { SaveButton } from "./SaveButton";
import { CloseCard } from "./CloseCard";
import { TransferChecklist } from "./TransferChecklist";
import { UpcomingCard } from "./UpcomingCard";
import { PhoneSummaryBar } from "./PhoneSummaryBar";
import { HistoryTable } from "./HistoryTable";
import { ChangeLog } from "./ChangeLog";
import { ImportPanel, type ImportResult } from "./ImportPanel";
import { CcaCard } from "./CcaCard";
import { useMonthDrafts } from "./useMonthDrafts";
import {
  BLANK_INPUT,
  clearedFigures,
  differsFromSaved,
  formFrom,
  formWithImport,
  readForm,
  type MonthForm,
  type ShownEstimate,
} from "./month-form";

/** Month index of the first month that can be opened, or null when the business start is not set. */
const startKeyOf = (s: Pick<Settings, "businessStart">) => (s.businessStart ? isoMonthIndex(s.businessStart) : null);

export function Calculator({
  initialSettings,
  initialEntries,
  qontoEnabled = false,
}: {
  initialSettings: Settings;
  initialEntries: Entry[];
  qontoEnabled?: boolean;
}) {
  const t = useT();
  const now = new Date();
  // Never open on a month before the business started.
  const first = fromMonthIndex(Math.max(monthIndex(now.getFullYear(), now.getMonth() + 1), startKeyOf(initialSettings) ?? -Infinity));
  const [year, setYear] = useState(first.year);
  const [month, setMonth] = useState(first.month);
  const { settings, update: updateSettings, state: settingsState, flush: flushSettings } = useSettingsAutosave(initialSettings);
  const [entries, setEntries] = useState(initialEntries);
  const saved = entries.find((e) => e.year === year && e.month === month);
  const [form, setForm] = useState<MonthForm>(() => (saved ? formFrom(saved.input, saved.note, t.cat) : formFrom(BLANK_INPUT)));
  const [settingsOpen, setSettingsOpen] = useState(false);
  const { transfers, error: transferError, toggle: toggleTransfer } = useMonthTransfers(year, month);
  const [stepChoice, setStepChoice] = useState<Step | null>(null);
  // Edits made by hand (or by an import) since the month was loaded: those are kept as a draft.
  const [touched, setTouched] = useState(false);
  const [draftRestored, setDraftRestored] = useState(false);
  const drafts = useMonthDrafts();
  // Invoices tracked on the planning page, used to estimate an unsaved month's revenue.
  const [invoices, setInvoices] = useState<EstimateInvoice[] | null>(null);
  const [estimate, setEstimate] = useState<ShownEstimate | null>(null);
  const [saveMsg, setSaveMsg] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  // Imported lines applied to the form but not saved yet (undefined = nothing new to save).
  const [pendingLines, setPendingLines] = useState<MonthLines | null | undefined>(undefined);
  // Lines opened for review (null = a fresh import).
  const [reviewLines, setReviewLines] = useState<MonthLines | null>(null);
  const [linesError, setLinesError] = useState(false);
  const lineCount = pendingLines !== undefined ? (pendingLines?.txs.length ?? 0) : (saved?.lineCount ?? 0);

  useEffect(() => {
    api<EstimateInvoice[]>("/api/invoices")
      .then(setInvoices)
      .catch(() => setInvoices([]));
  }, []);

  function openImport() {
    setReviewLines(null);
    setImportOpen(true);
  }

  /**
   * Starts the month over: empties its figures, categories, equipment and lines in the form (nothing
   * is saved until "Update"), then opens a fresh import.
   */
  function resetMonth() {
    setTouched(true);
    setEstimate(null);
    setForm(clearedFigures);
    setPendingLines(null);
    setSaveMsg(null);
    openImport();
  }

  /** Opens the month's imported lines: the ones just applied, else the saved ones. */
  async function openLines() {
    setLinesError(false);
    if (pendingLines) {
      setReviewLines(pendingLines);
      setImportOpen(true);
      return;
    }
    try {
      const lines = await api<MonthLines | null>(`/api/entries/lines?year=${year}&month=${month}`);
      if (!lines) throw new Error();
      setReviewLines(lines);
      setImportOpen(true);
    } catch {
      setLinesError(true);
    }
  }

  const startKey = startKeyOf(settings);
  function selectMonth(y: number, m: number) {
    // Months before the business started don't open: go to the first one instead.
    if (startKey !== null && monthIndex(y, m) < startKey) {
      const start = fromMonthIndex(startKey);
      y = start.year;
      m = start.month;
    }
    setPendingLines(undefined);
    setLinesError(false);
    setYear(y);
    setMonth(m);
    setStepChoice(null);
    setSaveMsg(null);
    loadMonth(y, m, true);
  }
  /** Puts a month in the form: its draft if one is kept (and `useDraft`), else the saved figures, else a blank month. */
  function loadMonth(y: number, m: number, useDraft: boolean) {
    const d = useDraft ? drafts.read(y, m) : null;
    if (d) {
      // A draft kept by an older version lacks the fields added since: they start blank.
      setForm({ ...formFrom(BLANK_INPUT), ...d.form });
      setPendingLines(d.pendingLines);
      setEstimate(d.estimate ?? null);
      setTouched(true);
      setDraftRestored(true);
      return;
    }
    setTouched(false);
    setDraftRestored(false);
    const e = entries.find((x) => x.year === y && x.month === m);
    const shown = estimate;
    setEstimate(null);
    if (e) setForm(formFrom(e.input, e.note, t.cat));
    // A month not saved yet starts at 0 (nothing carried over); only the TTC/HT choices stay.
    else
      setForm((f) => ({
        ...formFrom(BLANK_INPUT),
        revenueBasis: shown ? shown.replaced.basis : f.revenueBasis,
        expensesBasis: f.expensesBasis,
      }));
  }
  /** Drops the month's unsaved edits and shows it as saved (or as new). */
  function discardDraft() {
    drafts.drop(year, month);
    setPendingLines(undefined);
    setSaveMsg(null);
    loadMonth(year, month, false);
  }

  // The first month shown: pick up its draft (browser storage is only readable after mounting).
  useEffect(() => {
    if (drafts.read(year, month)) loadMonth(year, month, true);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // A month not saved yet and not edited: show the revenue its invoices should bring in.
  useEffect(() => {
    if (!invoices || touched || saved) return;
    const est = invoiceEstimate(invoices, year, month, todayIso());
    if (!est) return;
    setForm((f) => {
      setEstimate((cur) => ({ ...est, replaced: cur?.replaced ?? { revenue: f.revenue, basis: f.revenueBasis } }));
      return { ...f, revenue: numberToInput(est.amount), revenueBasis: "TTC" };
    });
  }, [invoices, touched, !!saved, year, month]); // eslint-disable-line react-hooks/exhaustive-deps

  const { parsed, input, valid } = readForm(form, year, month);
  const result = computeMonthAfter(input, settings, entries);
  const pocketsRef = useRef<HTMLDivElement>(null);
  const assetsExceed = result.assetsHt > result.expenses.ht + 0.005;
  const others = useMemo(() => entries.filter((e) => !(e.year === year && e.month === month)), [entries, year, month]);
  const cash = useMemo(() => cashCarryInto(others, settings.mainOpening, year, month), [others, settings.mainOpening, year, month]);
  const cca = ccaPosition(others, settings.ccaOpening, year, month, input.ccaIn ?? 0, input.ccaOut ?? 0);
  const ccaUsed = settings.ccaOpening !== 0 || entries.some((e) => e.ccaIn || e.ccaOut) || !!input.ccaIn || !!input.ccaOut;

  const label = monthLabel(t, year, month);
  const dirty = !saved || pendingLines !== undefined || differsFromSaved(saved, input, form, settings, t.cat);

  // Keep hand edits as a draft, so leaving the page (or the month) loses nothing; edits undone by hand leave nothing to keep.
  useEffect(() => {
    if (!touched) return;
    if (saved && !dirty) drafts.drop(year, month);
    else drafts.write(year, month, { form, pendingLines, estimate });
  }, [touched, form, pendingLines, estimate, year, month, !!saved, dirty]); // eslint-disable-line react-hooks/exhaustive-deps

  const blocked = !valid || cca.overdrawn || assetsExceed;
  async function saveMonth() {
    if (blocked) return;
    setBusy(true);
    setSaveMsg(null);
    try {
      await flushSettings();
      const list = await api<Entry[]>("/api/entries", {
        method: "POST",
        body: JSON.stringify({ ...input, note: form.note, ...(pendingLines !== undefined ? { lines: pendingLines } : {}) }),
      });
      setEntries(list);
      setPendingLines(undefined);
      drafts.drop(year, month);
      setTouched(false);
      setDraftRestored(false);
      setEstimate(null);
      setSaveMsg({ kind: "ok", text: t.monthSavedMsg(label) });
      setStepChoice((s) => (s === 1 || s === null ? 2 : s));
    } catch (err) {
      setSaveMsg({ kind: "error", text: err instanceof Error ? err.message : t.saveFailed });
    } finally {
      setBusy(false);
    }
  }

  async function deleteMonth(y: number, m: number) {
    try {
      setEntries(await api<Entry[]>(`/api/entries?year=${y}&month=${m}`, { method: "DELETE" }));
      if (y === year && m === month) setSaveMsg(null);
    } catch (err) {
      setSaveMsg({ kind: "error", text: err instanceof Error ? err.message : t.deleteFailed });
    }
  }

  function applyImport(r: ImportResult) {
    setTouched(true);
    if (r.revenue) setEstimate(null);
    setPendingLines(r.lines);
    setForm((f) => formWithImport(f, r, t.cat));
    setSaveMsg(null);
    setImportOpen(false);
  }

  // Category names used in saved months, then the built-in ones, for the category boxes.
  const knownCategories = useMemo(
    () =>
      Array.from(
        new Set([
          ...entries.flatMap((e) => Object.keys(e.input.categories ?? {}).map((k) => categoryLabel(t.cat, k))),
          ...Object.entries(t.cat)
            .filter(([k]) => k !== "uncategorized")
            .map(([, v]) => v),
        ]),
      ).sort((a, b) => a.localeCompare(b)),
    [entries, t],
  );

  const groups = usePocketGroups(result, settings, year, month);
  const flow = monthFlow(t, result, input, groups);
  const headline = result.spendable;
  // Everything that came in (clients, CCA, dividends, loan…), not what was taken from the cash.
  const collected = round2(flow.sources.filter((x) => x.key !== "fromCash").reduce((sum, x) => sum + x.amount, 0));
  // A month that costs more than it brings in is only short if the treasury can't cover the gap.
  const cashEnd = cashAtMonthEnd(result, cash, input.mainToPockets);
  const headlineTone = headline >= 0 ? "ok" : cashEnd >= 0 && cash ? "fromCash" : "short";
  const headlineValue = headlineTone === "short" && cash ? cashEnd : headline;
  const headlineParts =
    headlineTone === "ok"
      ? t.flowHeadline(eur(collected), "")
      : headlineTone === "fromCash"
        ? t.flowHeadlineFromCash(eur(collected), "", eur(cashEnd))
        : t.flowHeadlineShort(eur(collected), "");

  // Steps: where each stands, and the one shown (picked by hand, else the first not done).
  const todoGroups = groups.filter((g) => g.amount > 0);
  const doneCount = todoGroups.filter((g) => transfers?.some((d) => d.pocket === g.holder)).length;
  const transfersDone = todoGroups.length === 0 || doneCount === todoGroups.length;
  const stepStatus = [
    { done: !!saved && !dirty, line: !saved ? t.stepEnterUnsaved : dirty ? t.stepEnterDirty : t.stepEnterSaved(eur(result.revenue.ttc)) },
    { done: !!saved && transfersDone, line: todoGroups.length ? t.stepTransferCount(doneCount, todoGroups.length) : t.stepTransferNone },
    { done: !!saved && !dirty && transfersDone, line: saved ? t.stepCloseReady : t.stepCloseWait },
  ];
  const step: Step = stepChoice ?? (!saved || dirty ? 1 : transfers && !transfersDone ? 2 : transfers ? 3 : 1);

  const set =
    <K extends keyof MonthForm>(k: K) =>
    (v: MonthForm[K]) => {
      setTouched(true);
      if (k === "revenue" || k === "revenueBasis") setEstimate(null);
      setForm((f) => ({ ...f, [k]: v }));
    };
  const years = Array.from(
    new Set([now.getFullYear() - 2, now.getFullYear() - 1, now.getFullYear(), now.getFullYear() + 1, year, ...entries.map((e) => e.year)]),
  )
    .filter((y) => startKey === null || y >= fromMonthIndex(startKey).year)
    .sort();
  const saveButton = (className?: string) => (
    <SaveButton
      label={busy ? t.saving : saved ? (dirty ? t.updateMonth(label) : t.monthSaved(label)) : t.saveMonth(label)}
      savedClean={!!saved && !dirty && !busy}
      disabled={blocked || busy || !dirty}
      onClick={saveMonth}
      className={className}
    />
  );

  return (
    <div className="mx-auto max-w-6xl space-y-6 px-4 py-6 sm:px-6 sm:py-10">
      <AppHeader active="month" onSettings={() => setSettingsOpen(true)} settingsOpen={settingsOpen} />
      <PhoneSummaryBar
        target={pocketsRef}
        tva={result.tvaPocket}
        urssaf={result.urssafPocket}
        isCfe={result.isCfePocket}
        spendable={cash ? round2(cash.opening + result.spendable) : result.spendable}
        hidden={importOpen || !valid || step !== 1}
      />
      <div className="flex animate-rise flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div className="min-w-0">
          <p className="text-xs font-medium uppercase tracking-wide text-zinc-500">{t.flowEyebrow(label)}</p>
          <h2 className="mt-1.5 max-w-3xl text-2xl font-medium tracking-tight text-balance sm:text-3xl">
            {headlineParts[0]}
            <span
              className={
                headlineTone === "short"
                  ? "text-red-600 dark:text-red-400"
                  : headlineTone === "fromCash"
                    ? "text-amber-600 dark:text-amber-400"
                    : "text-emerald-700 dark:text-emerald-400"
              }
            >
              <AnimatedNumber value={Math.abs(headlineValue)} format={eur} />
            </span>
            {headlineParts[2]}
          </h2>
        </div>
        <div className="flex flex-wrap items-center gap-2 lg:flex-nowrap">
          <MonthPicker year={year} month={month} years={years} startKey={startKey} onSelect={selectMonth} />
          {saveButton("whitespace-nowrap")}
        </div>
      </div>

      <ReminderBanner
        entries={entries}
        settings={settings}
        onOpen={(y, m, importNow) => {
          selectMonth(y, m);
          if (importNow) openImport();
        }}
      />

      <div className="animate-rise" style={riseDelay(1)}>
        <MonthSteps step={step} onStep={setStepChoice} status={stepStatus} />
      </div>

      <div id="month-step" role="tabpanel" key={step} className="animate-rise" style={riseDelay(2)}>
        {step === 1 && (
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-[22rem_minmax(0,1fr)]">
            <Card className="h-fit p-5">
              <LinesActions
                count={lineCount}
                pending={pendingLines}
                saved={!!saved}
                edited={touched}
                error={linesError}
                onImport={openImport}
                onReview={openLines}
                onReset={resetMonth}
              />
              {touched && dirty && (
                <div
                  role="status"
                  className="animate-fade mb-4 flex items-start justify-between gap-3 rounded-lg border border-zinc-200 bg-zinc-50 px-3 py-2 text-xs text-zinc-600 dark:border-zinc-800 dark:bg-zinc-950/60 dark:text-zinc-400"
                >
                  <span>{draftRestored ? t.draftRestored : t.draftKept}</span>
                  <button
                    type="button"
                    onClick={discardDraft}
                    className="shrink-0 font-medium text-zinc-700 underline-offset-2 hover:underline dark:text-zinc-200"
                  >
                    {t.draftDiscard}
                  </button>
                </div>
              )}
              <div className="space-y-4">
                <MonthFields
                  form={form}
                  parsed={parsed}
                  set={set}
                  estimate={estimate}
                  tvaRate={settings.tvaRate}
                  expensesHt={result.expenses.ht}
                  assetsExceed={assetsExceed}
                  ccaOverdrawn={cca.overdrawn}
                  knownCategories={knownCategories}
                  urssafPlan={rulesOf(settings.legalForm).regime === "tns" && settings.legalForm !== "SCI"}
                  taxName={settings.taxRegime === "IR" ? "IR" : "IS"}
                />
                {saveButton("w-full justify-center")}
                {/* Never a silently disabled button: say what blocks the save. */}
                {dirty && !busy && blocked && (
                  <p role="alert" className="text-center text-xs text-red-600 dark:text-red-400">
                    {!valid
                      ? t.saveBlockedInvalid
                      : cca.overdrawn
                        ? `${t.ccaOverdrawn(eur(Math.max(0, cca.available)))} ${t.saveBlockedCcaHint}`
                        : t.saveBlockedAssets}
                  </p>
                )}
                {saveMsg && (
                  <p
                    role="status"
                    className={cx(
                      "text-center text-xs",
                      saveMsg.kind === "error" ? "text-red-600" : "text-emerald-600 dark:text-emerald-400",
                    )}
                  >
                    {saveMsg.text}
                  </p>
                )}
              </div>
            </Card>
            <div ref={pocketsRef} className="scroll-mt-4 space-y-6">
              <Card className="p-5">
                <FlowChart sources={flow.sources} items={flow.items} />
              </Card>
              <CashCard result={result} cash={cash} mainToPockets={input.mainToPockets} />
              {ccaUsed && (
                <CcaCard
                  before={cca.before}
                  ccaIn={result.ccaIn}
                  ccaOut={result.ccaOut}
                  after={cca.after}
                  available={cca.available}
                  laterLow={cca.laterLow}
                />
              )}
              {saved && !dirty && (
                <div className="flex justify-end">
                  <button type="button" onClick={() => setStepChoice(2)} className={primaryButtonClass}>
                    {t.nextTransfers} →
                  </button>
                </div>
              )}
            </div>
          </div>
        )}

        {step === 2 && (
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
            <TransferChecklist
              groups={groups}
              done={transfers ?? []}
              onToggle={toggleTransfer}
              error={transferError}
              loading={transfers === null}
            />
            <div className="space-y-6">
              <CashCard result={result} cash={cash} narrow mainToPockets={input.mainToPockets} />
              <UpcomingCard entries={entries} settings={settings} />
            </div>
          </div>
        )}

        {step === 3 && (
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
            <div className="space-y-6">
              <CloseCard
                year={year}
                month={month}
                saved={!!saved}
                dirty={dirty}
                transfersDone={transfersDone}
                transfersLine={stepStatus[1].line}
                lineCount={lineCount}
                savedLineCount={saved?.lineCount ?? 0}
                onStep={setStepChoice}
              />
              <Card className="p-5">
                <h2 className="mb-2 font-medium">{t.flowRecap(label)}</h2>
                <FlowChart sources={flow.sources} items={flow.items} />
              </Card>
              <ChangeLog entries={entries} selected={{ year, month }} />
            </div>
            <CashCard result={result} cash={cash} narrow mainToPockets={input.mainToPockets} />
          </div>
        )}
      </div>

      <div className="animate-rise" style={riseDelay(4)}>
        <HistoryTable
          entries={entries}
          businessStart={settings.businessStart}
          ccaOpening={settings.ccaOpening}
          mainOpening={settings.mainOpening}
          selected={{ year, month }}
          onSelect={(y, m) => {
            selectMonth(y, m);
            window.scrollTo({ top: 0, behavior: "smooth" });
          }}
          onDelete={deleteMonth}
        />
      </div>

      <SettingsPanel
        settings={settings}
        onChange={updateSettings}
        saveState={settingsState}
        open={settingsOpen}
        onOpenChange={setSettingsOpen}
      />

      {importOpen && (
        <ImportPanel
          year={year}
          month={month}
          tvaRate={settings.tvaRate}
          legalForm={settings.legalForm}
          qontoEnabled={qontoEnabled}
          knownCategories={knownCategories}
          saved={reviewLines}
          onApply={applyImport}
          onClose={() => setImportOpen(false)}
        />
      )}
    </div>
  );
}
