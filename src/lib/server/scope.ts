import { AsyncLocalStorage } from "node:async_hooks";

/**
 * The company a request works on. Every query on company data filters on `cid()`, so pages and
 * route handlers run inside `inCompany` (see `withCompany` and `scoped` in request.ts). Outside a
 * scope, such as in tests and start-up jobs, it is the first company.
 */

export const COMPANY_COOKIE = "ventil_company";
export const FIRST_COMPANY = 1;

const KEY = Symbol.for("ventil.companyScope");
const g = globalThis as unknown as Record<symbol, AsyncLocalStorage<number>>;
const als: AsyncLocalStorage<number> = (g[KEY] ??= new AsyncLocalStorage<number>());

/** The current company id. */
export function cid(): number {
  return als.getStore() ?? FIRST_COMPANY;
}

/** Runs `fn` with `id` as the current company (also for everything `fn` awaits). */
export function inCompany<T>(id: number, fn: () => T): T {
  return als.run(id, fn);
}
