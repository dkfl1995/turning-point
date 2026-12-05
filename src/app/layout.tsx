import { GeistMono } from "geist/font/mono";
import { GeistSans } from "geist/font/sans";
import type { Metadata } from "next";
import localFont from "next/font/local";
import Link from "next/link";
import "./globals.css";

// Self-hosted fonts: builds need no network access to Google Fonts.
const geistSans = GeistSans;
const geistMono = GeistMono;
const display = localFont({
  variable: "--font-display-serif",
  display: "swap",
  src: [
    { path: "./fonts/instrument-serif-latin-400-normal.woff2", weight: "400", style: "normal" },
    { path: "./fonts/instrument-serif-latin-400-italic.woff2", weight: "400", style: "italic" },
  ],
});

export const metadata: Metadata = {
  title: "Turning Point: what would you have done?",
  description:
    "Step into the shoes of a famous business leader at the moment that defined their career. Make the call and see what happens.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      className={`${geistSans.variable} ${geistMono.variable} ${display.variable} h-full antialiased`}
    >
      <body className="flex min-h-full flex-col font-sans">
        <header className="mx-auto flex w-full max-w-3xl items-center justify-between px-5 pt-6">
          <Link href="/" className="group flex items-center gap-2 text-sm text-muted hover:text-paper">
            <span
              aria-hidden
              className="grid size-7 place-items-center rounded-md bg-accent font-display text-lg leading-none text-ink"
            >
              T
            </span>
            <span className="font-medium tracking-wide">Turning Point</span>
          </Link>
        </header>
        <main className="mx-auto w-full max-w-3xl flex-1 px-5 pb-24 pt-10">{children}</main>
        <footer className="mx-auto w-full max-w-3xl px-5 pb-8 text-xs text-faint">
          AI-generated stories. Real history is summarized by a language model and may contain mistakes.
        </footer>
      </body>
    </html>
  );
}
