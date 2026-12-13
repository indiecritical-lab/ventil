import type { Metadata, Viewport } from "next";
import "./globals.css";
import { GeistSans } from "geist/font/sans";
import { LangProvider } from "@/components/layout/LangProvider";
import { getDateFormat, getLang } from "@/lib/server/request";
import { headers } from "next/headers";

export const metadata: Metadata = {
  title: "Ventil",
  description: "Répartition mensuelle de la trésorerie entre les poches TVA, URSSAF et IS/CFE.",
  appleWebApp: { capable: true, title: "Ventil", statusBarStyle: "default" },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#fafafa" },
    { media: "(prefers-color-scheme: dark)", color: "#171b1a" },
  ],
};

// Applies the saved theme (or the OS preference) before paint to avoid a flash.
const themeScript = `(()=>{try{const t=localStorage.getItem("theme");const d=t?t==="dark":matchMedia("(prefers-color-scheme: dark)").matches;document.documentElement.classList.toggle("dark",d)}catch{}})()`;

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const lang = await getLang();
  const dateFormat = await getDateFormat();
  const nonce = (await headers()).get("x-nonce") ?? undefined;
  return (
    <html lang={lang} className={GeistSans.variable} suppressHydrationWarning>
      <head>
        <script nonce={nonce} dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body className="min-h-screen bg-zinc-50 text-zinc-900 antialiased dark:bg-zinc-950 dark:text-zinc-100">
        <LangProvider initialLang={lang} initialDateFormat={dateFormat}>
          {children}
        </LangProvider>
      </body>
    </html>
  );
}
