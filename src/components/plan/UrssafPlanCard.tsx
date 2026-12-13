"use client";

import type { Settings } from "@/lib/pockets";
import { useT } from "../layout/LangProvider";
import { ImposedUrssafFields } from "../settings/ImposedUrssafFields";
import { UrssafDebtsFields } from "../settings/UrssafDebtsFields";
import { Card, Help, Toggle } from "../ui";

/** TNS only: the échéancier URSSAF sent and the debts to pay off, which the URSSAF pocket then saves for. */
export function UrssafPlanCard({ settings, onSettings }: { settings: Settings; onSettings: (patch: Partial<Settings>) => void }) {
  const t = useT();
  return (
    <Card>
      <div className="border-b border-zinc-200 px-5 py-4 dark:border-zinc-800">
        <h2 className="font-semibold">{t.urssafPlanTitle}</h2>
        <p className="text-sm text-zinc-500">{t.urssafPlanSubtitle}</p>
      </div>
      <div className="grid gap-6 px-5 py-4">
        <ImposedUrssafFields settings={settings} onChange={onSettings} />
        <UrssafDebtsFields settings={settings} onChange={onSettings} />
        {settings.urssafImposed.year > 0 && settings.urssafDebts.some((d) => d.amount > 0) && (
          <div>
            <Toggle checked={settings.urssafSmooth} onChange={(v) => onSettings({ urssafSmooth: v })} label={t.smoothToggle} />
            <Help>{t.smoothHelp}</Help>
          </div>
        )}
      </div>
    </Card>
  );
}
