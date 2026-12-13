"use client";

import { useEffect, useRef, useState } from "react";
import { useT } from "../layout/LangProvider";
import { Label, cx, linkButtonClass, textInputClass } from "../ui";

interface CompanyState {
  name: string;
  siren: string;
  address: string;
  brandColor: string;
  brandLight: string;
  logo: boolean;
}

const ORIGINAL = { brandColor: "#017363", brandLight: "#7fd1c2" };
const HEX = /^#[0-9a-f]{6}$/i;

/** Company name, SIREN, address and logo for the accountant PDFs (saved separately from the pocket settings). */
export function CompanyFields() {
  const t = useT();
  const [saved, setSaved] = useState<CompanyState | null>(null);
  const [form, setForm] = useState({ name: "", siren: "", address: "", ...ORIGINAL });
  const [state, setState] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [logoMsg, setLogoMsg] = useState<string | null>(null);
  const [logoKey, setLogoKey] = useState(0);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    fetch("/api/company")
      .then((r) => (r.ok ? r.json() : null))
      .then((c: CompanyState | null) => {
        if (!c) return;
        setSaved(c);
        setForm({ name: c.name, siren: c.siren, address: c.address, brandColor: c.brandColor, brandLight: c.brandLight });
      })
      .catch(() => {});
  }, []);

  const dirty =
    !!saved &&
    (form.name.trim() !== saved.name ||
      form.siren.trim() !== saved.siren ||
      form.address.trim() !== saved.address ||
      form.brandColor.toLowerCase() !== saved.brandColor ||
      form.brandLight.toLowerCase() !== saved.brandLight);
  const colorsOk = HEX.test(form.brandColor) && HEX.test(form.brandLight);

  async function save() {
    const nameBefore = saved?.name;
    setState("saving");
    const res = await fetch("/api/company", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(form),
    }).catch(() => null);
    if (!res?.ok) return setState("error");
    const c = (await res.json()) as CompanyState;
    setSaved(c);
    setForm({ name: c.name, siren: c.siren, address: c.address, brandColor: c.brandColor, brandLight: c.brandLight });
    setState("saved");
    // The name shows in the company switcher.
    if (c.name !== nameBefore) window.location.reload();
  }

  async function upload(file: File) {
    setLogoMsg(null);
    if (file.size > 1024 * 1024) return setLogoMsg(t.companyLogoTooLarge);
    const res = await fetch("/api/company/logo", { method: "POST", body: file }).catch(() => null);
    if (!res?.ok)
      return setLogoMsg(res?.status === 413 ? t.companyLogoTooLarge : res?.status === 415 ? t.companyLogoFormat : t.companyError);
    setSaved((s) => (s ? { ...s, logo: true } : s));
    setLogoKey((k) => k + 1);
  }

  async function removeLogo() {
    const res = await fetch("/api/company/logo", { method: "DELETE" }).catch(() => null);
    if (res?.ok) setSaved((s) => (s ? { ...s, logo: false } : s));
  }

  return (
    <div className="sm:col-span-2">
      <h3 className="text-sm font-semibold">{t.company}</h3>
      <p className="mb-3 text-xs text-zinc-500">{t.companyHelp}</p>
      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <Label htmlFor="companyName">{t.companyName}</Label>
          <input
            id="companyName"
            maxLength={120}
            value={form.name}
            onChange={(e) => (setForm({ ...form, name: e.target.value }), setState("idle"))}
            className={textInputClass}
          />
        </div>
        <div>
          <Label htmlFor="companySiren">{t.companySiren}</Label>
          <input
            id="companySiren"
            inputMode="numeric"
            maxLength={40}
            value={form.siren}
            onChange={(e) => (setForm({ ...form, siren: e.target.value }), setState("idle"))}
            className={textInputClass}
          />
        </div>
        <div className="sm:col-span-2">
          <Label htmlFor="companyAddress">{t.companyAddress}</Label>
          <textarea
            id="companyAddress"
            rows={2}
            maxLength={300}
            value={form.address}
            onChange={(e) => (setForm({ ...form, address: e.target.value }), setState("idle"))}
            className={cx(textInputClass, "resize-y")}
          />
        </div>
        <div className="sm:col-span-2">
          <Label hint={t.coBrandHelp}>{t.coBrand}</Label>
          <div className="flex flex-wrap items-center gap-4">
            {(["brandColor", "brandLight"] as const).map((k) => (
              <label key={k} className="flex items-center gap-2 text-sm">
                <input
                  type="color"
                  aria-label={k === "brandColor" ? t.coBrandMain : t.coBrandLight}
                  value={HEX.test(form[k]) ? form[k] : ORIGINAL[k]}
                  onChange={(e) => (setForm({ ...form, [k]: e.target.value }), setState("idle"))}
                  className="h-8 w-10 cursor-pointer rounded border border-zinc-300 bg-white p-0.5 dark:border-zinc-700"
                />
                <span className="text-zinc-500">{k === "brandColor" ? t.coBrandMain : t.coBrandLight}</span>
                <input
                  value={form[k]}
                  maxLength={7}
                  onChange={(e) => (setForm({ ...form, [k]: e.target.value.trim() }), setState("idle"))}
                  className={cx(textInputClass, "w-24 font-mono", !HEX.test(form[k]) && "border-red-400")}
                />
              </label>
            ))}
            {(form.brandColor.toLowerCase() !== ORIGINAL.brandColor || form.brandLight.toLowerCase() !== ORIGINAL.brandLight) && (
              <button type="button" onClick={() => (setForm({ ...form, ...ORIGINAL }), setState("idle"))} className={linkButtonClass}>
                {t.coBrandReset}
              </button>
            )}
          </div>
          {/* Preview of the PDF band and a table head. */}
          <div className="mt-2 overflow-hidden rounded-lg border border-zinc-200 dark:border-zinc-700" aria-hidden>
            <div
              className="px-3 py-1.5 text-xs font-semibold text-white"
              style={{ background: HEX.test(form.brandColor) ? form.brandColor : ORIGINAL.brandColor }}
            >
              {form.name || t.coUnnamed}
            </div>
            <div className="h-1" style={{ background: HEX.test(form.brandLight) ? form.brandLight : ORIGINAL.brandLight }} />
          </div>
        </div>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={save}
          disabled={!dirty || !colorsOk || state === "saving"}
          className="rounded-xl bg-emerald-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {state === "saving" ? t.saving : t.companySave}
        </button>
        <span aria-live="polite" className={cx("text-xs", state === "error" ? "text-red-600" : "text-emerald-600 dark:text-emerald-400")}>
          {state === "saved" && !dirty ? t.companySaved : state === "error" ? t.companyError : ""}
        </span>
      </div>

      <div className="mt-4">
        <Label hint={t.companyLogoHelp}>{t.companyLogo}</Label>
        <div className="flex flex-wrap items-center gap-4">
          {saved?.logo && (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              key={logoKey}
              src={`/api/company/logo?v=${logoKey}`}
              alt={t.companyLogo}
              className="h-12 max-w-40 rounded border border-zinc-200 bg-white object-contain p-1 dark:border-zinc-700"
            />
          )}
          <input
            ref={fileRef}
            type="file"
            accept="image/png,image/jpeg"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) upload(f);
              e.target.value = "";
            }}
          />
          <button type="button" onClick={() => fileRef.current?.click()} className={linkButtonClass}>
            {t.companyLogoAdd}
          </button>
          {saved?.logo && (
            <button type="button" onClick={removeLogo} className={cx(linkButtonClass, "text-zinc-500 dark:text-zinc-400")}>
              {t.companyLogoRemove}
            </button>
          )}
        </div>
        {logoMsg && (
          <p role="status" className="mt-1 text-xs text-red-600">
            {logoMsg}
          </p>
        )}
      </div>
    </div>
  );
}
