import { useEffect, useState } from "react";
import type { TransferDone } from "@/lib/server/db";
import { api } from "../api";
import type { PocketGroup } from "./PocketCards";

/** Transfers ticked as done for one month (null while loading), ticked and unticked optimistically. */
export function useMonthTransfers(year: number, month: number) {
  const [transfers, setTransfers] = useState<TransferDone[] | null>(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    let live = true;
    setTransfers(null);
    setError(false);
    api<TransferDone[]>(`/api/transfers?year=${year}&month=${month}`)
      .then((list) => live && setTransfers(list))
      .catch(() => live && setTransfers([]));
    return () => {
      live = false;
    };
  }, [year, month]);

  async function toggle(g: PocketGroup, done: boolean) {
    setError(false);
    const before = transfers;
    setTransfers((list) => [
      ...(list ?? []).filter((d) => d.pocket !== g.holder),
      ...(done ? [{ year, month, pocket: g.holder, amount: g.amount, doneAt: new Date().toISOString() }] : []),
    ]);
    try {
      setTransfers(
        await api<TransferDone[]>("/api/transfers", {
          method: "PUT",
          body: JSON.stringify({ year, month, pocket: g.holder, done, amount: g.amount }),
        }),
      );
    } catch {
      setTransfers(before);
      setError(true);
    }
  }

  return { transfers, error, toggle };
}
