import { cookies } from "next/headers";
import { LANG_COOKIE, parseLang, type Lang } from "../i18n";
import { DATE_FORMAT_COOKIE, parseDateFormat, type DateFormat } from "../date-format";
import { hasLogo, listCompanies, resolveCompany } from "./company";
import { cid, COMPANY_COOKIE, inCompany } from "./scope";

/** Request-level helpers for pages and route handlers: language and current company, read from cookies. */

export async function getLang(): Promise<Lang> {
  return parseLang((await cookies()).get(LANG_COOKIE)?.value);
}

export async function getDateFormat(): Promise<DateFormat> {
  return parseDateFormat((await cookies()).get(DATE_FORMAT_COOKIE)?.value);
}

/** The company picked in the switcher. An unknown or missing cookie means the first company. */
export async function currentCompanyId(): Promise<number> {
  return resolveCompany((await cookies()).get(COMPANY_COOKIE)?.value);
}

export async function withCompany<T>(fn: () => T | Promise<T>): Promise<T> {
  return inCompany(await currentCompanyId(), fn);
}

/** Wraps a route handler so every database call in it works on the current company. */
export function scoped<A extends unknown[], R>(handler: (...args: A) => R | Promise<R>): (...args: A) => Promise<R> {
  return (...args: A) => withCompany(() => handler(...args));
}

/** What the company switcher needs, for a page already running in its company's scope. */
export function companyContext() {
  return { companies: listCompanies(), current: cid(), logo: hasLogo() };
}
