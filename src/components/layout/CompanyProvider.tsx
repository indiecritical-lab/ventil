"use client";

import { createContext, useContext, type ReactNode } from "react";
import type { LegalForm } from "@/lib/legal-forms";

export interface CompanyInfo {
  id: number;
  name: string;
  legalForm: LegalForm;
}

interface CompanyContextValue {
  companies: CompanyInfo[];
  current: number;
  /** The current company has a logo (shown in the switcher). */
  logo: boolean;
}

const CompanyContext = createContext<CompanyContextValue>({ companies: [], current: 1, logo: false });

/** The companies and the current one, read on the server by each page. */
export function CompanyProvider({ value, children }: { value: CompanyContextValue; children: ReactNode }) {
  return <CompanyContext.Provider value={value}>{children}</CompanyContext.Provider>;
}

export function useCompany() {
  return useContext(CompanyContext);
}

/**
 * Browser storage key for the current company: the first company keeps the key used before
 * companies existed (so its saved values stay), the others get their own.
 */
export function useStorageKey(base: string): string {
  const { current } = useCompany();
  return current === 1 ? base : `${base}.c${current}`;
}
