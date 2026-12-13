import { useCallback, useEffect, useRef, useState } from "react";
import type { Settings } from "@/lib/pockets";
import { api } from "../api";

export type SaveState = "idle" | "saving" | "saved" | "error";

/**
 * Settings applied at once and saved after a short pause. Changes still waiting are sent when the tab
 * closes, and `flush` sends them right away (before saving a month, so its snapshot uses them).
 */
export function useSettingsAutosave(initial: Settings) {
  const [settings, setSettings] = useState(initial);
  const [state, setState] = useState<SaveState>("idle");
  const pending = useRef<Partial<Settings>>({});
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  const send = useCallback(async () => {
    clearTimeout(timer.current);
    const body = pending.current;
    pending.current = {};
    try {
      await api<Settings>("/api/settings", { method: "PUT", body: JSON.stringify(body) });
      setState("saved");
    } catch (err) {
      setState("error");
      throw err;
    }
  }, []);

  const update = useCallback(
    (patch: Partial<Settings>) => {
      setSettings((s) => ({ ...s, ...patch }));
      pending.current = { ...pending.current, ...patch };
      setState("saving");
      clearTimeout(timer.current);
      timer.current = setTimeout(() => send().catch(() => {}), 400);
    },
    [send],
  );

  const flush = useCallback(async () => {
    if (Object.keys(pending.current).length) await send();
  }, [send]);

  // Don't lose a change made just before closing or reloading the tab.
  useEffect(() => {
    const onHide = () => {
      if (!Object.keys(pending.current).length) return;
      clearTimeout(timer.current);
      fetch("/api/settings", {
        method: "PUT",
        keepalive: true,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(pending.current),
      });
      pending.current = {};
    };
    window.addEventListener("pagehide", onHide);
    return () => {
      window.removeEventListener("pagehide", onHide);
      onHide();
    };
  }, []);

  return { settings, update, state, flush };
}
