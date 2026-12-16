"use client";

import { useRef, useState, type ReactNode } from "react";
import type { Settings } from "@/lib/pockets";
import type { Entry } from "@/lib/server/db";
import { useT } from "../layout/LangProvider";
import { AppHeader } from "../layout/AppHeader";
import { SettingsPanel } from "../settings/SettingsPanel";
import { riseDelay } from "../ui";
import { PocketCheck } from "./PocketCheck";
import { ProjectionCard } from "./ProjectionCard";
import { DeadlineCalendar } from "./DeadlineCalendar";
import { UrssafPlanCard } from "./UrssafPlanCard";
import { rulesOf } from "@/lib/legal-forms";
import { PaySimulator } from "./PaySimulator";
import { DataCard } from "./DataCard";
import { HealthCard } from "./HealthCard";
import { InvoicesCard } from "./InvoicesCard";
import { CategoriesCard } from "./CategoriesCard";
import { ForecastCard } from "./ForecastCard";
import { todayIso } from "@/lib/months";
import type { Invoice } from "@/lib/server/invoices";

/** The planning page: pocket check, projection, calendar and simulator over the saved months. */
export function PlanView({
  initialSettings,
  entries,
  invoices: initialInvoices,
  qontoEnabled = false,
}: {
  initialSettings: Settings;
  entries: Entry[];
  invoices: Invoice[];
  qontoEnabled?: boolean;
}) {
  const t = useT();
  const [invoices, setInvoices] = useState(initialInvoices);
  const today = todayIso();
  const [settings, setSettings] = useState(initialSettings);
  const [saveState, setSaveState] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const saveError = saveState === "error";
  const [settingsOpen, setSettingsOpen] = useState(false);

  // Applied at once; saved in order, so a quick run of edits in the settings panel lands as typed.
  const queue = useRef(Promise.resolve());
  function updateSettings(patch: Partial<Settings>) {
    setSettings((s) => ({ ...s, ...patch }));
    setSaveState("saving");
    queue.current = queue.current.then(async () => {
      try {
        const res = await fetch("/api/settings", {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(patch),
        });
        if (!res.ok) throw new Error();
        setSaveState("saved");
      } catch {
        setSaveState("error");
      }
    });
  }

  // Each block slides in a moment after the one above it.
  let n = 0;
  const rise = (child: ReactNode, id?: string) => (
    <div id={id} className="animate-rise scroll-mt-4" style={riseDelay(++n)}>
      {child}
    </div>
  );

  return (
    <div className="mx-auto max-w-6xl space-y-6 px-4 py-6 sm:px-6 sm:py-10">
      <AppHeader active="plan" onSettings={() => setSettingsOpen(true)} settingsOpen={settingsOpen} />
      {rise(
        <>
          <h2 className="text-lg font-semibold">{t.planTitle}</h2>
          <p className="text-sm text-zinc-500">{t.planSubtitle}</p>
          {saveError && <p className="mt-1 text-xs text-red-600">{t.saveError}</p>}
        </>,
      )}
      {rise(<HealthCard settings={settings} onSettings={updateSettings} />)}
      {rulesOf(settings.legalForm).regime === "tns" &&
        settings.legalForm !== "SCI" &&
        rise(<UrssafPlanCard settings={settings} onSettings={updateSettings} />, "urssaf")}
      {rise(<DeadlineCalendar entries={entries} settings={settings} onSettings={updateSettings} />, "calendar")}
      {rise(<ForecastCard entries={entries} settings={settings} invoices={invoices} today={today} />)}
      {rise(<InvoicesCard invoices={invoices} onChange={setInvoices} today={today} />, "invoices")}
      {rise(<PocketCheck entries={entries} settings={settings} onSettings={updateSettings} qontoEnabled={qontoEnabled} />, "pocket-check")}
      {rise(<ProjectionCard entries={entries} settings={settings} invoices={invoices} today={today} />)}
      {rise(<CategoriesCard entries={entries} />)}
      {rise(<PaySimulator entries={entries} settings={settings} onSettings={updateSettings} />, "pay")}
      {rise(<DataCard years={Array.from(new Set(entries.map((e) => e.year))).sort((a, b) => b - a)} />, "backups")}
      <SettingsPanel
        settings={settings}
        onChange={updateSettings}
        saveState={saveState}
        open={settingsOpen}
        onOpenChange={setSettingsOpen}
      />
    </div>
  );
}
