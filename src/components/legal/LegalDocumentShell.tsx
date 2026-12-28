import React from "react";
import Link from "next/link";

export interface LegalSectionLink {
  id: string;
  title: string;
}

interface LegalDocumentShellProps {
  activeDoc: "privacy" | "terms";
  eyebrow: string;
  title: string;
  titleAccent: string;
  subtitle: string;
  effectiveDate: string;
  lastUpdated: string;
  sections: LegalSectionLink[];
  children: React.ReactNode;
}

export function LegalDocumentShell({
  activeDoc,
  eyebrow,
  title,
  titleAccent,
  subtitle,
  effectiveDate,
  lastUpdated,
  sections,
  children,
}: LegalDocumentShellProps) {
  return (
    <div className="min-h-screen bg-[#02050B] text-[#F2F6FF]">
      {/* Sticky Navigation */}
      <header className="sticky top-0 z-50 border-b border-sky-400/15 bg-[#02050B]/85 backdrop-blur-md">
        <div className="mx-auto flex h-[70px] max-w-6xl items-center justify-between gap-4 px-5 sm:px-8">
          <Link
            href="/"
            className="flex items-center gap-3"
            aria-label="lawoffice.tech home"
          >
            <svg
              className="h-[30px] w-[30px] shrink-0"
              viewBox="0 0 32 32"
              fill="none"
              aria-hidden="true"
            >
              <path d="M16 3v22" stroke="#087CFF" strokeWidth="2" />
              <path d="M6 8h20" stroke="#087CFF" strokeWidth="2" />
              <path
                d="M6 8l-3.5 8a4.5 4.5 0 0 0 9 0L8 8"
                stroke="#00A8FF"
                strokeWidth="1.6"
                fill="none"
              />
              <path
                d="M26 8l-3.5 8a4.5 4.5 0 0 0 9 0L28 8"
                stroke="#00A8FF"
                strokeWidth="1.6"
                fill="none"
              />
              <path d="M11 28h10" stroke="#C9A45C" strokeWidth="2" />
            </svg>
            <span className="font-display text-[21px] font-bold uppercase tracking-[0.06em] text-white">
              LawOffice<span className="text-[#00A8FF]">.tech</span>
            </span>
          </Link>

          <nav
            aria-label="Legal navigation"
            className="hidden items-center gap-6 text-xs font-medium text-[#93A6C7] sm:flex"
          >
            <Link
              href="/privacy"
              className={
                activeDoc === "privacy"
                  ? "text-[#00A8FF]"
                  : "transition hover:text-white"
              }
            >
              Privacy Policy
            </Link>
            <Link
              href="/terms"
              className={
                activeDoc === "terms"
                  ? "text-[#00A8FF]"
                  : "transition hover:text-white"
              }
            >
              Terms &amp; Conditions
            </Link>
            <Link href="/#legal" className="transition hover:text-white">
              All Disclosures
            </Link>
          </nav>

          <div className="flex shrink-0 items-center gap-2 sm:gap-2.5">
            <Link
              href="/portal"
              className="ja-btn whitespace-nowrap rounded border border-sky-400/25 bg-[#081C38]/50 px-2.5 py-1.5 font-mono-code text-[10px] uppercase tracking-[0.12em] text-[#F2F6FF] hover:border-[#00A8FF] hover:text-[#00A8FF] sm:px-3.5 sm:py-2 sm:text-[11px]"
            >
              Workspace
            </Link>
            <Link
              href="/start"
              className="ja-btn whitespace-nowrap rounded bg-gradient-to-r from-[#087CFF] to-[#00A8FF] px-2.5 py-1.5 font-mono-code text-[10px] uppercase tracking-[0.12em] text-white shadow sm:px-3.5 sm:py-2 sm:text-[11px]"
            >
              Start Your Case
            </Link>
          </div>
        </div>
      </header>

      {/* Hero Banner */}
      <section className="relative overflow-hidden border-b border-sky-400/15 bg-gradient-to-b from-[#061329] to-[#02050B] py-14 sm:py-20">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_700px_280px_at_50%_0%,rgba(8,124,255,0.22),transparent_70%)]"
        />
        <div className="relative mx-auto max-w-6xl px-5 sm:px-8">
          <div className="mb-4 flex items-center gap-3 font-mono-code text-xs uppercase tracking-[0.2em] text-[#00A8FF]">
            <span className="inline-block h-px w-7 bg-[#087CFF]" />
            <span>{eyebrow}</span>
          </div>
          <h1 className="font-display text-4xl font-bold uppercase leading-[0.95] tracking-wide text-white sm:text-6xl">
            {title} <span className="text-[#087CFF]">{titleAccent}</span>
          </h1>
          <p className="mt-4 max-w-3xl text-base leading-relaxed text-[#93A6C7] sm:text-lg">
            {subtitle}
          </p>
          <div className="mt-6 flex flex-wrap items-center gap-3 font-mono-code text-[11px] uppercase tracking-[0.12em] text-[#93A6C7]">
            <span className="rounded border border-sky-400/20 bg-[#081C38]/60 px-3 py-1.5">
              Effective Date: <strong className="text-white">{effectiveDate}</strong>
            </span>
            <span className="rounded border border-sky-400/20 bg-[#081C38]/60 px-3 py-1.5">
              Last Updated: <strong className="text-white">{lastUpdated}</strong>
            </span>
            <span className="rounded border border-[#C9A45C]/30 bg-[#C9A45C]/10 px-3 py-1.5 text-[#C9A45C]">
              Applies to lawoffice.tech Platform &amp; Services
            </span>
          </div>

          <div className="mt-6 flex flex-wrap gap-2 sm:hidden">
            <Link
              href="/privacy"
              className={`rounded px-3 py-1.5 font-mono-code text-[11px] uppercase tracking-wider ${
                activeDoc === "privacy"
                  ? "bg-[#087CFF] text-white"
                  : "border border-sky-400/20 text-[#93A6C7]"
              }`}
            >
              Privacy Policy
            </Link>
            <Link
              href="/terms"
              className={`rounded px-3 py-1.5 font-mono-code text-[11px] uppercase tracking-wider ${
                activeDoc === "terms"
                  ? "bg-[#087CFF] text-white"
                  : "border border-sky-400/20 text-[#93A6C7]"
              }`}
            >
              Terms &amp; Conditions
            </Link>
          </div>
        </div>
      </section>

      {/* Main Content + Sticky Table of Contents */}
      <div className="mx-auto grid max-w-6xl gap-10 px-5 py-12 sm:px-8 lg:grid-cols-12 lg:py-16">
        <aside className="lg:col-span-4">
          <div className="sticky top-24 rounded-xl border border-sky-400/20 bg-[#061329]/80 p-5">
            <div className="font-mono-code text-[11px] uppercase tracking-[0.18em] text-[#00A8FF]">
              Contents
            </div>
            <nav aria-label="Section index" className="mt-4 space-y-1.5">
              {sections.map((section) => (
                <a
                  key={section.id}
                  href={`#${section.id}`}
                  className="block rounded-md px-2.5 py-1.5 text-xs leading-snug text-[#93A6C7] transition hover:bg-[#081C38] hover:text-white"
                >
                  {section.title}
                </a>
              ))}
            </nav>

            <div className="mt-6 border-t border-sky-400/15 pt-4 text-xs text-[#93A6C7]">
              <p className="leading-relaxed">
                Questions about these terms or your data? Reach us at{" "}
                <a
                  href="mailto:hello@lawoffice.tech"
                  className="text-[#00A8FF] underline-offset-2 hover:underline"
                >
                  hello@lawoffice.tech
                </a>
                .
              </p>
              <div className="mt-3 flex flex-wrap gap-2">
                {activeDoc === "privacy" ? (
                  <Link
                    href="/terms"
                    className="font-mono-code text-[11px] uppercase tracking-wider text-[#C9A45C] hover:underline"
                  >
                    Read Terms &amp; Conditions &rarr;
                  </Link>
                ) : (
                  <Link
                    href="/privacy"
                    className="font-mono-code text-[11px] uppercase tracking-wider text-[#C9A45C] hover:underline"
                  >
                    Read Privacy Policy &rarr;
                  </Link>
                )}
              </div>
            </div>
          </div>
        </aside>

        <main className="space-y-8 lg:col-span-8">
          <div className="rounded-xl border border-[#C9A45C]/30 bg-[#C9A45C]/10 p-4 text-xs leading-relaxed text-[#F2F6FF]">
            <strong className="font-mono-code uppercase tracking-wider text-[#C9A45C]">
              Important Notice:
            </strong>{" "}
            lawoffice.tech provides technology and legal-information tools, not
            legal advice, and is not a law firm. Use of the platform alone does
            not create an attorney-client relationship. Legal services, where
            offered, are provided only by independent, licensed attorneys under
            separate written engagement terms.
          </div>

          <article className="space-y-8 text-sm leading-7 text-[#93A6C7] [&_code]:rounded [&_code]:border [&_code]:border-sky-400/20 [&_code]:bg-[#081C38]/80 [&_code]:px-1.5 [&_code]:py-0.5 [&_code]:font-mono-code [&_code]:text-[12px] [&_code]:text-[#F2F6FF] [&_h2]:scroll-mt-24 [&_h2]:font-display [&_h2]:text-2xl [&_h2]:font-bold [&_h2]:uppercase [&_h2]:tracking-wide [&_h2]:text-white [&_h3]:mt-5 [&_h3]:text-sm [&_h3]:font-semibold [&_h3]:text-[#F2F6FF] [&_strong]:font-semibold [&_strong]:text-white [&_ul]:mt-3 [&_ul]:list-disc [&_ul]:space-y-2 [&_ul]:pl-5">
            {children}
          </article>
        </main>
      </div>

      {/* Footer */}
      <footer className="border-t border-sky-400/15 bg-[#02050B] py-10">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-5 text-xs text-[#93A6C7] sm:px-8">
          <div>&copy; 2026 lawoffice.tech. All rights reserved.</div>
          <div className="flex flex-wrap items-center gap-5 font-mono-code text-[11px] uppercase tracking-wider">
            <Link href="/" className="hover:text-[#00A8FF]">
              Home
            </Link>
            <Link href="/privacy" className="hover:text-[#00A8FF]">
              Privacy Policy
            </Link>
            <Link href="/terms" className="hover:text-[#00A8FF]">
              Terms &amp; Conditions
            </Link>
            <Link href="/#legal" className="hover:text-[#00A8FF]">
              Disclosures
            </Link>
            <a href="mailto:hello@lawoffice.tech" className="hover:text-[#00A8FF]">
              Contact
            </a>
          </div>
        </div>
      </footer>
    </div>
  );
}
