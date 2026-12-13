import { DEFAULT_SETTINGS, type Settings } from "../../pockets";
import { cid } from "../scope";
import { getDb } from "./connection";

export function getSettings(): Settings {
  const row = getDb().prepare("SELECT data FROM settings WHERE company_id = ?").get(cid()) as { data: string } | undefined;
  if (!row) return { ...DEFAULT_SETTINGS };
  return withDefaults(JSON.parse(row.data) as Partial<Settings>);
}

/** Saved settings over the defaults, nested objects merged key by key. */
export function withDefaults(s: Partial<Settings>): Settings {
  return {
    ...DEFAULT_SETTINGS,
    ...s,
    pocketOpening: { ...DEFAULT_SETTINGS.pocketOpening, ...s.pocketOpening },
    pocketAccounts: { ...DEFAULT_SETTINGS.pocketAccounts, ...s.pocketAccounts },
    pocketShare: { ...DEFAULT_SETTINGS.pocketShare, ...s.pocketShare },
    mainOpening: { ...DEFAULT_SETTINGS.mainOpening, ...s.mainOpening },
    urssafImposed: s.urssafImposed ?? DEFAULT_SETTINGS.urssafImposed,
    urssafDebts: s.urssafDebts ?? DEFAULT_SETTINGS.urssafDebts,
  };
}

export function saveSettings(patch: Partial<Settings>): Settings {
  const cur = getSettings();
  const next = withDefaults({
    ...cur,
    ...patch,
    pocketOpening: { ...cur.pocketOpening, ...patch.pocketOpening },
    pocketAccounts: { ...cur.pocketAccounts, ...patch.pocketAccounts },
    pocketShare: { ...cur.pocketShare, ...patch.pocketShare },
    mainOpening: { ...cur.mainOpening, ...patch.mainOpening },
  });
  getDb()
    .prepare(
      `INSERT INTO settings (company_id, data) VALUES (@company, @data)
       ON CONFLICT(company_id) DO UPDATE SET data = excluded.data, updated_at = datetime('now')`,
    )
    .run({ company: cid(), data: JSON.stringify(next) });
  return next;
}
