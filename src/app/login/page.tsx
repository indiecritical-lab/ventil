import type { Metadata } from "next";
import { DICTS } from "@/lib/i18n";
import { getLang } from "@/lib/server/request";
import { LangToggle } from "@/components/layout/LangProvider";
import { redirect } from "next/navigation";
import { authEnabled, safeNextPath } from "@/lib/server/auth";
import LoginForm from "./LoginForm";
import { BrandMark } from "@/components/layout/BrandMark";

export async function generateMetadata(): Promise<Metadata> {
  return { title: DICTS[await getLang()].signInTitle };
}
export const dynamic = "force-dynamic";

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string | string[] }> }) {
  const params = await searchParams;
  const next = safeNextPath(Array.isArray(params.next) ? params.next[0] : params.next);
  if (!authEnabled()) redirect(next);
  const t = DICTS[await getLang()];

  return (
    <main className="relative flex min-h-screen items-center justify-center px-4">
      <div className="absolute right-4 top-4">
        <LangToggle />
      </div>
      <div className="w-full max-w-sm animate-rise rounded-xl border border-zinc-200 bg-white p-8 dark:border-zinc-800 dark:bg-zinc-900">
        <div className="mb-6 text-center">
          <BrandMark className="mx-auto mb-4 h-14 w-14 rounded-xl" />
          <h1 className="text-2xl font-semibold tracking-tight text-zinc-900 dark:text-zinc-50">Ventil</h1>
          <p className="mt-1 text-sm text-zinc-500 dark:text-zinc-400">{t.enterPassword}</p>
        </div>
        <LoginForm next={next} />
      </div>
    </main>
  );
}
