"use client";

import { useEffect, useRef, useState } from "react";
import { MOTHER_DAUGHTER_RATES, TMI_OPTIONS, TVA_RATES, URSSAF_PRESETS, type Settings } from "@/lib/pockets";
import { eur, pct } from "@/lib/format";
import { SHARE_PRESETS, sharePreset, type SharePreset } from "@/lib/planning/balances";
import { ASSIMILE_RATES, LEGAL_FORMS, rulesOf, socialDefaults, type LegalForm } from "@/lib/legal-forms";
import { CompanyFields } from "./CompanyFields";
import { AmountField, RateField } from "./NumberFields";
import type { SaveState } from "./useSettingsAutosave";
import { useCompany } from "../layout/CompanyProvider";
import { DeleteCompany } from "./DeleteCompany";
import { SignOutEverywhere } from "./SignOutEverywhere";
import { QontoKeysFields } from "./QontoKeysFields";
import { useLang, useT } from "../layout/LangProvider";
import { DateInput, MonthInput } from "../DateInput";
import { DATE_FORMATS, datePattern } from "@/lib/date-format";
import { Help, Label, Segmented, Toggle, cx, linkButtonClass } from "../ui";

const tvaOptions = TVA_RATES.map((r) => ({ value: r as number, label: pct(r) }));

/**
 * Settings, in a panel that slides in from the right (full screen on a phone), opened by the gear
 * at the top right of the header. Changes apply at once and are saved by the page.
 */
export function SettingsPanel({
  settings,
  onChange,
  saveState,
  open,
  onOpenChange,
}: {
  settings: Settings;
  onChange: (patch: Partial<Settings>) => void;
  saveState: SaveState;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const t = useT();
  const { companies, current } = useCompany();
  // Opened from a link such as /#settings (the health check's "Change" button).
  useEffect(() => {
    const check = () => window.location.hash === "#settings" && onOpenChange(true);
    check();
    window.addEventListener("hashchange", check);
    return () => window.removeEventListener("hashchange", check);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // Kept on screen while the closing slide plays.
  const [shown, setShown] = useState(open);
  const [closing, setClosing] = useState(false);
  useEffect(() => {
    if (open) {
      setShown(true);
      setClosing(false);
    } else if (shown) {
      setClosing(true);
      const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      const id = setTimeout(
        () => {
          setShown(false);
          setClosing(false);
        },
        reduced ? 0 : 200,
      );
      return () => clearTimeout(id);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
  // Escape closes; focus goes into the panel, then back to the gear; the page behind stays still.
  const panel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const back = document.activeElement as HTMLElement | null;
    panel.current?.focus({ preventScroll: true });
    document.body.classList.add("drawer-open");
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !e.defaultPrevented && !document.querySelector("[role=tooltip]")) onOpenChange(false);
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.classList.remove("drawer-open");
      if (window.location.hash === "#settings") history.replaceState(null, "", window.location.pathname + window.location.search);
      back?.focus?.({ preventScroll: true });
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const preset =
    settings.urssafRate === URSSAF_PRESETS.acre ? "acre" : settings.urssafRate === URSSAF_PRESETS.standard ? "standard" : "custom";
  const rules = rulesOf(settings.legalForm);
  const assimile = rules.regime === "assimile";
  const assimilePreset =
    settings.urssafRate === ASSIMILE_RATES.low ? "low" : settings.urssafRate === ASSIMILE_RATES.high ? "high" : "custom";
  const ir = settings.taxRegime === "IR";
  const formHelp = settings.legalForm === "SCI" ? t.formHelp.sci : t.formHelp[rules.regime];

  const summary = [
    settings.legalForm,
    `TVA ${pct(settings.tvaRate)}`,
    `URSSAF ${pct(settings.urssafRate)}`,
    ir ? `IR ${pct(settings.tmi)}` : `IS ${pct(settings.isReducedRate)} / ${pct(settings.isNormalRate)}`,
    settings.cfeExempt ? t.cfeExemptShort : t.cfePerMonth(eur(settings.cfeMonthly)),
  ].join(" · ");

  if (!shown) return null;
  return (
    // m-0: the pages stack their blocks with space-y, which would push a fixed overlay down.
    <div className="fixed inset-0 z-40 m-0! flex justify-end">
      <div
        aria-hidden
        onClick={() => onOpenChange(false)}
        className={cx("absolute inset-0 bg-zinc-950/50", closing ? "animate-fade-out" : "animate-fade")}
      />
      <div
        ref={panel}
        id="settings"
        role="dialog"
        aria-modal="true"
        aria-labelledby="settings-title"
        tabIndex={-1}
        className={cx(
          "relative flex h-full w-full max-w-2xl flex-col bg-white shadow-2xl outline-none sm:border-l sm:border-zinc-200 dark:bg-zinc-900 dark:sm:border-zinc-800",
          closing ? "animate-drawer-out" : "animate-drawer",
        )}
      >
        <div
          className="flex items-start justify-between gap-4 border-b border-zinc-200 px-5 py-4 dark:border-zinc-800"
          style={{ paddingTop: "max(1rem, env(safe-area-inset-top))" }}
        >
          <div className="min-w-0">
            <h2 id="settings-title" className="text-lg font-semibold">
              {t.settings}
            </h2>
            <p className="truncate text-sm text-zinc-500">{summary}</p>
          </div>
          <div className="flex shrink-0 items-center gap-3">
            <span aria-live="polite" className={cx("text-xs", saveState === "error" ? "text-red-500" : "text-zinc-400")}>
              {saveState === "saving" ? t.saving : saveState === "saved" ? t.saved : saveState === "error" ? t.saveError : ""}
            </span>
            <button
              type="button"
              onClick={() => onOpenChange(false)}
              aria-label={t.close}
              className="rounded-xl p-2 text-zinc-500 transition hover:rotate-90 hover:bg-zinc-100 hover:text-zinc-900 dark:hover:bg-zinc-800 dark:hover:text-zinc-100"
            >
              <svg viewBox="0 0 20 20" fill="currentColor" className="h-5 w-5" aria-hidden>
                <path d="M6.28 5.22a.75.75 0 0 0-1.06 1.06L8.94 10l-3.72 3.72a.75.75 0 1 0 1.06 1.06L10 11.06l3.72 3.72a.75.75 0 1 0 1.06-1.06L11.06 10l3.72-3.72a.75.75 0 0 0-1.06-1.06L10 8.94 6.28 5.22Z" />
              </svg>
            </button>
          </div>
        </div>

        <div
          id="settings-body"
          className="grid flex-1 content-start gap-6 overflow-y-auto overscroll-contain px-5 py-5 sm:grid-cols-2"
          style={{ paddingBottom: "max(1.25rem, env(safe-area-inset-bottom))" }}
        >
          <div className="sm:col-span-2">
            <Label htmlFor="legalForm" info={t.formChangeNote}>
              {t.coForm}
            </Label>
            <select
              id="legalForm"
              value={settings.legalForm}
              onChange={(e) => onChange(socialDefaults(e.target.value as LegalForm))}
              className="rounded-xl border border-zinc-300 bg-white px-3 py-2 text-sm dark:border-zinc-700 dark:bg-zinc-950"
            >
              {LEGAL_FORMS.map((f) => (
                <option key={f} value={f}>
                  {t.formLabel[f]}
                </option>
              ))}
            </select>
            <Help>{formHelp}</Help>
          </div>

          <div className="sm:col-span-2">
            <Label htmlFor="businessStart" info={t.businessStartInfo}>
              {t.businessStart}
            </Label>
            <div className="w-44">
              <DateInput
                id="businessStart"
                value={settings.businessStart.length === 7 ? `${settings.businessStart}-01` : settings.businessStart}
                max={`${new Date().getFullYear() + 1}-12-31`}
                onChange={(v) => onChange({ businessStart: v })}
              />
            </div>
          </div>

          <div className="sm:col-span-2">
            <Label>{t.taxRegime}</Label>
            <Segmented
              label={t.taxRegime}
              options={[
                { value: "IS" as const, label: t.taxIs },
                { value: "IR" as const, label: t.taxIr },
              ]}
              value={settings.taxRegime}
              onChange={(v) => onChange({ taxRegime: v })}
            />
            <Help>
              {t.taxHelp[settings.taxRegime]}
              {ir && settings.legalForm === "SCI" && <> {t.taxIrSci}</>}
              {ir && rules.regime === "tns" && settings.legalForm !== "SCI" && <> {t.taxIrTns}</>}
              {ir && rules.regime === "assimile" && <> {t.taxIrSas}</>}
            </Help>
            {ir && (
              <div className="mt-3">
                <Label>{t.tmiSetting}</Label>
                <Segmented
                  label={t.tmiSetting}
                  options={TMI_OPTIONS.map((x) => ({ value: x, label: pct(x) }))}
                  value={settings.tmi}
                  onChange={(v) => onChange({ tmi: v })}
                />
              </div>
            )}
          </div>

          <div>
            <Label>{t.tvaRate}</Label>
            <Segmented label={t.tvaRate} options={tvaOptions} value={settings.tvaRate} onChange={(v) => onChange({ tvaRate: v })} />
          </div>

          <div>
            <Label info={assimile ? t.urssafHelpAssimile : t.urssafHelp}>{assimile ? t.urssafRateAssimile : t.urssafRate}</Label>
            <div className="flex flex-wrap items-center gap-2">
              {assimile ? (
                <Segmented
                  label={t.urssafPreset}
                  options={[
                    { value: "low", label: t.presetAssimileLow },
                    { value: "high", label: t.presetAssimileHigh },
                  ]}
                  value={assimilePreset === "custom" ? ("" as "low") : assimilePreset}
                  onChange={(v) => onChange({ urssafRate: ASSIMILE_RATES[v] })}
                />
              ) : (
                <Segmented
                  label={t.urssafPreset}
                  options={[
                    { value: "acre", label: t.acre },
                    { value: "standard", label: t.standard },
                  ]}
                  value={preset === "custom" ? ("" as "acre") : preset}
                  onChange={(v) => onChange({ urssafRate: URSSAF_PRESETS[v] })}
                />
              )}
            </div>
            <div className="mt-2 max-w-40">
              <RateField id="urssafRate" label={t.customRate} value={settings.urssafRate} onChange={(v) => onChange({ urssafRate: v })} />
            </div>
            <div className={cx("mt-2 max-w-56", !rules.minimumContributions && "hidden")}>
              <AmountField
                id="urssafMinAnnual"
                label={t.urssafMin}
                info={t.urssafMinInfo}
                value={settings.urssafMinAnnual}
                onChange={(v) => onChange({ urssafMinAnnual: v })}
              />
            </div>
          </div>

          {rules.regime === "tns" && settings.legalForm !== "SCI" && (
            <p className="text-sm sm:col-span-2">
              <a href="/plan#urssaf" className={linkButtonClass}>
                {t.urssafPlanLink}
              </a>
            </p>
          )}

          <div className={cx("grid grid-cols-3 gap-3 sm:col-span-2", ir && "hidden")}>
            <RateField
              id="isReducedRate"
              label={t.isReduced}
              value={settings.isReducedRate}
              onChange={(v) => onChange({ isReducedRate: v })}
            />
            <AmountField
              id="isReducedThreshold"
              label={t.isThreshold}
              value={settings.isReducedThreshold}
              onChange={(v) => onChange({ isReducedThreshold: v })}
            />
            <RateField id="isNormalRate" label={t.isNormal} value={settings.isNormalRate} onChange={(v) => onChange({ isNormalRate: v })} />
            <p className="col-span-3 text-xs text-zinc-500">{t.isHelp}</p>
          </div>

          <div className={cx("sm:col-span-2", ir && "hidden")}>
            <Toggle checked={settings.motherDaughter} onChange={(v) => onChange({ motherDaughter: v })} label={t.motherDaughter} />
            {settings.motherDaughter && (
              <div className="mt-3">
                <Label>{t.motherDaughterRate}</Label>
                <Segmented
                  label={t.motherDaughterRate}
                  options={MOTHER_DAUGHTER_RATES.map((x) => ({
                    value: x as number,
                    label: t.motherDaughterRateOption(pct(x), x === 0.01),
                  }))}
                  value={settings.motherDaughterRate}
                  onChange={(v) => onChange({ motherDaughterRate: v })}
                />
              </div>
            )}
            <Help>{settings.motherDaughter ? t.motherDaughterHelpOn : t.motherDaughterHelp}</Help>
          </div>

          <div className="sm:col-span-2">
            <div className="flex flex-wrap items-end gap-4">
              <div className="w-40">
                <AmountField
                  id="cfeMonthly"
                  label={t.cfeMonthly}
                  value={settings.cfeMonthly}
                  onChange={(v) => onChange({ cfeMonthly: v })}
                  disabled={settings.cfeExempt}
                />
              </div>
              <div className="pb-3">
                <Toggle checked={settings.cfeExempt} onChange={(v) => onChange({ cfeExempt: v })} label={t.cfeExempt} />
              </div>
            </div>
            <Help>{t.cfeHelp}</Help>
          </div>

          <div className="sm:col-span-2">
            <Label htmlFor="pocketShare" info={t.shareHelp}>
              {t.shareTitle}
            </Label>
            <select
              id="pocketShare"
              value={sharePreset(settings.pocketShare)}
              onChange={(e) => onChange({ pocketShare: { ...SHARE_PRESETS[e.target.value as SharePreset] } })}
              className="rounded-xl border border-zinc-300 bg-white px-3 py-2 text-sm dark:border-zinc-700 dark:bg-zinc-950"
            >
              {(Object.keys(SHARE_PRESETS) as SharePreset[]).map((k) => (
                <option key={k} value={k}>
                  {t.shareOptions[k]}
                </option>
              ))}
            </select>
          </div>

          <div className="sm:col-span-2">
            <div className="flex flex-wrap items-end gap-3">
              <div className="w-64">
                <AmountField
                  id="mainOpeningAmount"
                  label={t.mainOpening}
                  info={t.mainOpeningHelp}
                  value={settings.mainOpening.amount}
                  onChange={(v) => onChange({ mainOpening: { ...settings.mainOpening, amount: v } })}
                />
              </div>
              <div className="flex items-center gap-2 pb-1 text-sm text-zinc-500">
                <label htmlFor="mainOpeningMonth">{t.mainOpeningMonth}</label>
                <div className="w-36">
                  <MonthInput
                    id="mainOpeningMonth"
                    value={settings.mainOpening.month}
                    onChange={(v) => onChange({ mainOpening: { ...settings.mainOpening, month: v } })}
                  />
                </div>
              </div>
            </div>
          </div>

          <div className="sm:col-span-2">
            <Label htmlFor="fecAccountLength" info={t.fecAccountLengthInfo}>
              {t.fecAccountLength}
            </Label>
            <select
              id="fecAccountLength"
              value={settings.fecAccountLength ?? 0}
              onChange={(e) => onChange({ fecAccountLength: Number(e.target.value) })}
              className="rounded-xl border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
            >
              <option value={0}>{t.fecAccountLengthAsIs}</option>
              {[6, 7, 8, 10].map((n) => (
                <option key={n} value={n}>
                  {t.fecAccountLengthN(n)}
                </option>
              ))}
            </select>
          </div>

          <div className="max-w-56 sm:col-span-2">
            <AmountField
              id="ccaOpening"
              label={t.ccaOpening}
              info={t.ccaOpeningInfo}
              value={settings.ccaOpening}
              onChange={(v) => onChange({ ccaOpening: v })}
            />
          </div>

          <DateFormatField />

          <div className="border-t border-zinc-200 pt-5 dark:border-zinc-800 sm:col-span-2">
            <CompanyFields />
          </div>

          <div className="border-t border-zinc-200 pt-5 dark:border-zinc-800 sm:col-span-2">
            <QontoKeysFields />
          </div>

          <div className="border-t border-zinc-200 pt-5 dark:border-zinc-800 sm:col-span-2">
            <DeleteCompany name={companies.find((c) => c.id === current)?.name ?? ""} />
          </div>

          <div className="border-t border-zinc-200 pt-5 dark:border-zinc-800 sm:col-span-2">
            <SignOutEverywhere />
          </div>
        </div>
      </div>
    </div>
  );
}

/** Device-wide date format (cookie), not a company setting: saved at once, no "Enregistré" round trip. */
function DateFormatField() {
  const { t, lang, dateFormat, setDateFormat } = useLang();
  return (
    <div className="border-t border-zinc-200 pt-5 dark:border-zinc-800 sm:col-span-2">
      <Label info={t.dateFormatInfo}>{t.dateFormat}</Label>
      <Segmented
        label={t.dateFormat}
        options={DATE_FORMATS.map((f) => ({ value: f, label: datePattern(f, lang) }))}
        value={dateFormat}
        onChange={setDateFormat}
      />
    </div>
  );
}
