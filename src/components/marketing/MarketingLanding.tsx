"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { ENGAGEMENT_NOTE, PLANS, PRICING_NOTE, SELF_HELP, formatPlanPrice } from "@/lib/billing/plans";
import { BrandMark } from "@/components/ui/PortalPrimitives";
import "./marketing.css";

/** What a case is made of, around the scales. The last stop, in gold, is a person. */
const CASE_MAP: Array<{ label: string; x: number; y: number; icon: string }> = [
  { label: "Your case", x: 230, y: 63, icon: "M-11 9V-7h8l3 3h11V9zM-11 -1h22" },
  { label: "Timeline", x: 392, y: 156, icon: "M-12 0h24M-7 0v-6M0 0v6M7 0v-6" },
  { label: "Research", x: 392, y: 344, icon: "M4 4l7 7M-2 -10a8 8 0 1 0 .01 0z" },
  { label: "Attorney review", x: 230, y: 437, icon: "M0 -10a5 5 0 1 0 .01 0zM-10 11a10 9 0 0 1 20 0" },
  { label: "Evidence", x: 68, y: 344, icon: "M-9 0l6 6L9 -7" },
  { label: "Documents", x: 68, y: 156, icon: "M-8 -11H3l5 5v17H-8zM-4 1h8M-4 6h8" },
];

function CaseMap() {
  return (
    <svg viewBox="0 0 460 500" fill="none">
      {CASE_MAP.map(({ label, x, y }, i) => {
        const length = Math.hypot(x - 230, y - 250);
        const at = (r: number) => [230 + ((x - 230) * r) / length, 250 + ((y - 250) * r) / length];
        const [x1, y1] = at(72);
        const [x2, y2] = at(length - 28);
        return (
          <line
            key={label}
            className="map-line"
            style={{ "--i": i } as React.CSSProperties}
            pathLength={1}
            {...{ x1, y1, x2, y2 }}
          />
        );
      })}
      <circle
        cx="230"
        cy="250"
        r="68"
        fill="color-mix(in srgb, var(--ja-blue) 12%, var(--ja-bg0))"
        stroke="color-mix(in srgb, var(--ja-gold) 60%, transparent)"
        strokeWidth="1.4"
      />
      <g className="map-scales" transform="translate(230 250)">
        <path d="M0 -34v62M-32 -24h64M-15 32h30" />
        <path d="M-32 -24l-10 24a10.6 10.6 0 0 0 20 0zM32 -24l-10 24a10.6 10.6 0 0 0 20 0z" />
      </g>
      {CASE_MAP.map(({ label, x, y, icon }, i) => (
        <g
          key={label}
          className={`map-node${label === "Attorney review" ? " person" : ""}`}
          style={{ "--i": i } as React.CSSProperties}
        >
          <circle cx={x} cy={y} r="27" />
          <path d={icon} transform={`translate(${x} ${y})`} />
          <text x={x} y={y < 100 ? y - 40 : y + 50} textAnchor="middle">
            {label}
          </text>
        </g>
      ))}
    </svg>
  );
}

/** The disclosures used to be on this page. Old links go to where each one is now. */
const MOVED_LEGAL: Record<string, string> = {
  "#legal": "",
  "#legal-terms": "#terms",
  "#legal-privacy": "#privacy",
  "#legal-ai": "#ai",
  "#legal-attorney": "#services",
  "#legal-disclaimer": "#services",
  "#legal-jurisdictions": "#services",
  "#legal-accessibility": "#services",
  "#legal-security": "#security-measures",
};

interface MarketingLandingProps {
  isSignedIn: boolean;
  userName?: string;
}

export function MarketingLanding({
  isSignedIn,
  userName,
}: MarketingLandingProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [activeNav, setActiveNav] = useState<string>("");

  useEffect(() => {
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const revealEls = Array.from(
      document.querySelectorAll<HTMLElement>(".ja-marketing .reveal")
    );

    let io: IntersectionObserver | null = null;
    if (!reduce && "IntersectionObserver" in window) {
      for (const el of revealEls) {
        if (el.getBoundingClientRect().top > window.innerHeight) el.classList.add("wait");
      }
      io = new IntersectionObserver(
        (entries) => {
          entries.forEach((entry) => {
            if (entry.isIntersecting) {
              entry.target.classList.remove("wait");
              io?.unobserve(entry.target);
            }
          });
        },
        { threshold: 0.12, rootMargin: "0px 0px -40px 0px" }
      );
      revealEls.forEach((el) => io?.observe(el));
    }

    const spyLinks = Array.from(
      document.querySelectorAll<HTMLAnchorElement>('.ja-marketing .nav-links a[href^="#"]')
    );
    const spyTargets = spyLinks
      .map((a) => {
        const href = a.getAttribute("href");
        return href ? document.querySelector<HTMLElement>(href) : null;
      })
      .filter((el): el is HTMLElement => Boolean(el));

    let spy: IntersectionObserver | null = null;
    if ("IntersectionObserver" in window && spyTargets.length > 0) {
      spy = new IntersectionObserver(
        (entries) => {
          entries.forEach((entry) => {
            if (entry.isIntersecting && entry.target.id) {
              setActiveNav(entry.target.id);
            }
          });
        },
        { rootMargin: "-30% 0px -60% 0px" }
      );
      spyTargets.forEach((t) => spy?.observe(t));
    }

    const openLegalTarget = () => {
      const moved = MOVED_LEGAL[window.location.hash];
      if (moved !== undefined) window.location.replace(`/legal${moved}`);
    };
    window.addEventListener("hashchange", openLegalTarget);
    openLegalTarget();

    return () => {
      io?.disconnect();
      spy?.disconnect();
      window.removeEventListener("hashchange", openLegalTarget);
    };
  }, []);

  return (
    <div className="ja-marketing">
      <a href="#main" className="sh-skip">
        Skip to content
      </a>
      {/* ================= NAV ================= */}
      <header className="nav">
        <div className="wrap nav-inner">
          <a className="logo" href="#top" aria-label="lawoffice.tech home">
            <BrandMark className="logo-mark" />
            <span className="logo-word">
              LawOffice<span>.tech</span>
            </span>
          </a>
          <nav className="nav-links" aria-label="Primary">
            <a href="#how" className={activeNav === "how" ? "active" : ""}>
              How It Works
            </a>
            <a
              href="#individuals"
              className={activeNav === "individuals" ? "active" : ""}
            >
              Individuals
            </a>
            <a
              href="#businesses"
              className={activeNav === "businesses" ? "active" : ""}
            >
              Businesses
            </a>
            <a
              href="#attorneys"
              className={activeNav === "attorneys" ? "active" : ""}
            >
              Attorneys
            </a>
            <a href="#story" className={activeNav === "story" ? "active" : ""}>
              ALG Story
            </a>
            <a
              href="#pricing"
              className={activeNav === "pricing" ? "active" : ""}
            >
              Pricing
            </a>
            <a href="#trust" className={activeNav === "trust" ? "active" : ""}>
              Resources
            </a>
          </nav>
          <div className="nav-actions">
            {isSignedIn ? (
              <Link
                className="btn btn-ghost"
                href="/portal"
                title={userName ? `Signed in as ${userName}` : "Open your workspace"}
              >
                Open Workspace
              </Link>
            ) : (
              <Link className="btn btn-ghost" href="/login">
                Sign In
              </Link>
            )}
            <Link className="btn btn-primary" href="/start">
              Start Your Case
            </Link>
          </div>
          <button
            type="button"
            className="nav-burger"
            aria-expanded={menuOpen}
            aria-controls="mobileMenu"
            aria-label={menuOpen ? "Close menu" : "Open menu"}
            onClick={() => setMenuOpen((prev) => !prev)}
          >
            <span />
            <span />
            <span />
          </button>
        </div>
        <div className={`mobile-menu${menuOpen ? " open" : ""}`} id="mobileMenu">
          <a href="#how" onClick={() => setMenuOpen(false)}>
            How It Works
          </a>
          <a href="#individuals" onClick={() => setMenuOpen(false)}>
            Individuals
          </a>
          <a href="#businesses" onClick={() => setMenuOpen(false)}>
            Businesses
          </a>
          <a href="#attorneys" onClick={() => setMenuOpen(false)}>
            Attorneys
          </a>
          <a href="#story" onClick={() => setMenuOpen(false)}>
            ALG Story
          </a>
          <a href="#pricing" onClick={() => setMenuOpen(false)}>
            Pricing
          </a>
          <a href="#trust" onClick={() => setMenuOpen(false)}>
            Resources
          </a>
          <Link
            href={isSignedIn ? "/portal" : "/login"}
            onClick={() => setMenuOpen(false)}
          >
            {isSignedIn ? "Open Workspace" : "Sign In"}
          </Link>
          <Link
            className="btn btn-primary"
            href="/start"
            onClick={() => setMenuOpen(false)}
          >
            Start Your Case
          </Link>
        </div>
      </header>

      <main id="main" tabIndex={-1}>
      {/* ================= HERO ================= */}
      <section className="hero" id="top">
        <div className="hero-beam" />
        <div className="hero-grid" />
        <div className="wrap hero-inner">
          <div>
            <div className="hero-tag">
              <span className="pulse" />
              AI-powered legal intelligence. Human oversight.
            </div>
            <h1 className="display">
              Your law office.<span className="amp">Upgraded.</span>
            </h1>
            <p className="hero-sub">
              Powerful AI legal tools for people and businesses who need a better
              way to navigate the legal system.{" "}
              <strong>Start with AI. Add human expertise when you need it.</strong>
            </p>
            <p className="hero-kicker">
              Justice shouldn&apos;t depend on how much money you have.
            </p>
            <div className="hero-ctas">
              <Link className="btn btn-primary" href="/start">
                Start Your Case <span className="arrow">&rarr;</span>
              </Link>
              <a className="btn btn-ghost" href="#how">
                How It Works
              </a>
              <a className="btn btn-text" href="#attorneys">
                For Attorneys <span className="arrow">&rarr;</span>
              </a>
            </div>
          </div>
          <div className="hero-visual" aria-hidden="true">
            <CaseMap />
          </div>
        </div>
      </section>

      {/* ================= STAT BAND ================= */}
      <div className="stat-band">
        <div className="wrap stat-band-inner">
          <div className="stat-cell reveal">
            <div className="stat-num">$250,000+</div>
            <div className="stat-lab">
              What complex litigation can cost under the traditional model
            </div>
          </div>
          <div className="stat-cell reveal">
            <div className="stat-num">1,200+ hrs</div>
            <div className="stat-lab">
              Invested developing and refining the AI workflows behind ALG
            </div>
          </div>
          <div className="stat-cell reveal">
            <div className="stat-num">{PLANS.length + 1} levels</div>
            <div className="stat-lab">
              Of help, from AI self-help to attorney representation where
              available
            </div>
          </div>
        </div>
      </div>

      {/* ================= PROBLEM ================= */}
      <section className="section" id="problem">
        <div className="wrap">
          <div className="eyebrow reveal">The Problem</div>
          <h2 className="display section-title reveal">
            Legal help has become <span className="hl">too expensive.</span>
          </h2>
          <div className="big-money reveal">$250,000+</div>
          <p className="lede reveal">
            Complex litigation can generate extraordinary legal expenses.
          </p>
          <div className="money-ladder reveal">
            <span>$25,000</span>
            <span>$50,000</span>
            <span>$100,000</span>
            <b style={{ color: "var(--cyan)" }}>$250,000+</b>
          </div>
          <p className="problem-q reveal">
            What happens when someone has a legitimate case but cannot afford the
            traditional model?
          </p>
          <p className="problem-a reveal">
            lawoffice.tech was built around that problem.
          </p>
        </div>
      </section>

      {/* ================= ACCESS LADDER ================= */}
      <section className="section panel" id="individuals">
        <div className="wrap">
          <div className="eyebrow reveal">The Access Ladder</div>
          <h2 className="display section-title reveal">
            Another path <span className="hl">exists.</span>
          </h2>
          <p className="lede reveal" style={{ marginTop: 24 }}>
            Organize your case with Steve, our AI case assistant. Bring in an
            independent licensed attorney when you need one.{" "}
            <strong>
              AI creates leverage. Humans provide judgment. Justice becomes more
              accessible.
            </strong>
          </p>

          <a className="btn btn-primary reveal" href="#pricing" style={{ marginTop: 32 }}>
            See Attorney Plans <span className="arrow">&rarr;</span>
          </a>
        </div>
      </section>

      {/* ================= ASYMMETRIC ADVANTAGE ================= */}
      <section className="section">
        <div className="wrap">
          <div className="eyebrow reveal">The Asymmetric Advantage</div>
          <h2 className="display section-title reveal">
            The other side has lawyers.
            <br />
            <span className="hl">Now you have technology.</span>
          </h2>

          <div className="versus">
            <div className="vs-col reveal">
              <div className="vs-head">Traditional Model</div>
              <div className="vs-chain">
                <div className="vs-node">Client</div>
                <div className="vs-link" />
                <div className="vs-node">Attorney</div>
                <div className="vs-link" />
                <div className="vs-node">Associates</div>
                <div className="vs-link" />
                <div className="vs-node">Paralegals</div>
                <div className="vs-link" />
                <div className="vs-node">Research</div>
                <div className="vs-link" />
                <div className="vs-node">Documents</div>
              </div>
              <div className="vs-verdict">High hourly cost at every layer</div>
            </div>
            <div className="vs-col amped reveal">
              <div className="vs-head">lawoffice.tech</div>
              <div className="vs-chain">
                <div className="vs-node">Client</div>
                <div className="vs-link" />
                <div className="vs-node">AI Legal Intelligence</div>
                <div className="vs-link" />
                <div className="vs-node">Structured Workflows</div>
                <div className="vs-link" />
                <div className="vs-node">Human Verification</div>
                <div className="vs-link" />
                <div className="vs-node">Attorney Review When Needed</div>
              </div>
              <div className="vs-verdict">
                Technology does the heavy lifting. Humans handle judgment.
              </div>
            </div>
          </div>
          <p className="vs-footnote reveal">
            lawoffice.tech is technology plus human professionals. The AI is
            not a lawyer and does not practice law.
          </p>
        </div>
      </section>

      {/* ================= HOW IT WORKS ================= */}
      <section className="section panel" id="how">
        <div className="wrap">
          <div className="eyebrow reveal">How It Works</div>
          <h2 className="display section-title reveal">
            From chaos to clarity <span className="hl">in six steps.</span>
          </h2>

          <div className="flow">
            <div className="flow-step reveal">
              <div className="flow-num">01</div>
              <div className="flow-body">
                <h3>Tell us what happened</h3>
                <p>
                  Guided intake helps you organize the situation in plain
                  language, at your own pace.
                </p>
              </div>
            </div>
            <div className="flow-step reveal">
              <div className="flow-num">02</div>
              <div className="flow-body">
                <h3>Upload your documents</h3>
                <p>
                  Contracts, correspondence, pleadings, evidence, timelines, and
                  other relevant materials, straight from your phone or computer.
                </p>
                <div className="flow-chips">
                  <span className="chip">Camera</span>
                  <span className="chip">Photo library</span>
                  <span className="chip">Files</span>
                  <span className="chip">PDF</span>
                </div>
              </div>
            </div>
            <div className="flow-step reveal">
              <div className="flow-num">03</div>
              <div className="flow-body">
                <h3>AI organizes the chaos</h3>
                <p>
                  The system helps structure everything into a coherent picture
                  of your matter.
                </p>
                <div className="flow-chips">
                  <span className="chip">Parties</span>
                  <span className="chip">Events</span>
                  <span className="chip">Evidence</span>
                  <span className="chip">Claims</span>
                  <span className="chip">Deadlines</span>
                  <span className="chip">Documents</span>
                  <span className="chip">Questions</span>
                  <span className="chip">Potential issues</span>
                </div>
              </div>
            </div>
            <div className="flow-step reveal">
              <div className="flow-num">04</div>
              <div className="flow-body">
                <h3>Build your case file</h3>
                <p>
                  Generate organized working materials from your verified matter
                  information.
                </p>
                <div className="flow-chips">
                  <span className="chip">Chronologies</span>
                  <span className="chip">Evidence summaries</span>
                  <span className="chip">Issue lists</span>
                  <span className="chip">Research questions</span>
                  <span className="chip">Drafting assistance</span>
                  <span className="chip">Attorney-ready summaries</span>
                </div>
              </div>
            </div>
            <div className="flow-step reveal">
              <div className="flow-num">05</div>
              <div className="flow-body">
                <h3>Verify</h3>
                <p>
                  Important facts, quotations, authorities, citations, and
                  generated materials should be independently checked before you
                  rely on them.
                </p>
              </div>
            </div>
            <div className="flow-step reveal">
              <div className="flow-num">06</div>
              <div className="flow-body">
                <h3>Escalate when necessary</h3>
                <p>
                  Request assistance from appropriately licensed attorneys where
                  available, with your organized case file ready to hand off.
                </p>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ================= AI WORKSPACE ================= */}
      <section className="section">
        <div className="wrap">
          <div className="eyebrow reveal">What AI Can Do</div>
          <h2 className="display section-title reveal">
            Your AI-powered <span className="hl">legal workspace.</span>
          </h2>

          <div className="cards">
            <div className="card reveal">
              <svg
                className="card-ic"
                viewBox="0 0 40 40"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.5"
              >
                <circle cx="20" cy="20" r="12" />
                <path d="M20 8v-4M20 36v-4M8 20H4M36 20h-4" />
                <circle cx="20" cy="20" r="4" fill="currentColor" stroke="none" />
              </svg>
              <h3>Case Intelligence</h3>
              <p>Turn large amounts of information into structured case summaries.</p>
            </div>
            <div className="card reveal">
              <svg
                className="card-ic"
                viewBox="0 0 40 40"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.5"
              >
                <path d="M10 4h14l8 8v24H10z" />
                <path d="M24 4v8h8" />
                <path d="M15 20h12M15 26h12" />
              </svg>
              <h3>Document Intelligence</h3>
              <p>
                Analyze and organize documents so nothing important stays
                buried.
              </p>
            </div>
            <div className="card reveal">
              <svg
                className="card-ic"
                viewBox="0 0 40 40"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.5"
              >
                <path d="M4 20h32" />
                <circle cx="10" cy="20" r="3" />
                <circle cx="20" cy="20" r="3" />
                <circle cx="30" cy="20" r="3" />
                <path d="M10 17v-6M20 23v6M30 17v-6" />
              </svg>
              <h3>Timeline Builder</h3>
              <p>Transform events and evidence into chronological timelines.</p>
            </div>
            <div className="card reveal">
              <svg
                className="card-ic"
                viewBox="0 0 40 40"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.5"
              >
                <circle cx="17" cy="17" r="10" />
                <path d="M24 24l10 10" />
              </svg>
              <h3>Legal Research Assistance</h3>
              <p>
                Identify relevant legal questions and research paths worth
                pursuing.
              </p>
            </div>
            <div className="card reveal">
              <svg
                className="card-ic"
                viewBox="0 0 40 40"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.5"
              >
                <path d="M8 32L28 12l4 4L12 36H8z" />
                <path d="M24 8l8 8" />
              </svg>
              <h3>Drafting Assistance</h3>
              <p>
                Working drafts and document preparation help, built from your
                matter.
              </p>
            </div>
            <div className="card reveal">
              <svg
                className="card-ic"
                viewBox="0 0 40 40"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.5"
              >
                <circle cx="10" cy="10" r="4" />
                <circle cx="30" cy="14" r="4" />
                <circle cx="14" cy="30" r="4" />
                <circle cx="32" cy="30" r="4" />
                <path d="M13 13l14 0M12 26l16 3M13 13l0 13" />
              </svg>
              <h3>Evidence Organization</h3>
              <p>
                Connect facts, documents, communications, and events into one
                map.
              </p>
            </div>
            <div className="card reveal">
              <svg
                className="card-ic"
                viewBox="0 0 40 40"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.5"
              >
                <path d="M6 10h28v24H6z" />
                <path d="M6 16h28" />
                <path d="M12 22h10M12 27h16" />
              </svg>
              <h3>Case Packet Builder</h3>
              <p>
                Turn disorganized information into materials counsel can review
                efficiently.
              </p>
            </div>
            <div className="card reveal">
              <svg
                className="card-ic"
                viewBox="0 0 40 40"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.5"
              >
                <path d="M6 20h18" />
                <path d="M18 12l8 8-8 8" />
                <circle cx="32" cy="20" r="5" />
              </svg>
              <h3>Attorney Handoff</h3>
              <p>
                Concise, structured case files designed to reduce attorney
                ramp-up time.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* ================= HUMAN IN THE LOOP ================= */}
      <section className="section panel">
        <div className="wrap">
          <div className="eyebrow reveal">Human-in-the-Loop</div>
          <h2
            className="display section-title reveal"
            style={{ textAlign: "center" }}
          >
            AI speed. <span className="hl">Human judgment.</span>
          </h2>

          <div className="loop-stack">
            <div className="loop-tier t1 reveal">
              AI Drafts<small>Fast, structured, tireless first passes</small>
            </div>
            <div className="loop-arrow reveal">&darr;</div>
            <div className="loop-tier reveal">
              Legal Support Organizes
              <small>Workflows keep every matter structured</small>
            </div>
            <div className="loop-arrow reveal">&darr;</div>
            <div className="loop-tier reveal">
              Trained Reviewers Verify
              <small>Facts, citations, and materials get checked</small>
            </div>
            <div className="loop-arrow reveal">&darr;</div>
            <div className="loop-tier t4 reveal">
              Licensed Attorneys Provide Legal Judgment When Engaged
              <small>Professional responsibility stays where it belongs</small>
            </div>
          </div>
          <p
            className="lede reveal"
            style={{ margin: "44px auto 0", textAlign: "center" }}
          >
            Technology should amplify professional judgment, not pretend to
            replace it.
          </p>
        </div>
      </section>

      {/* ================= ORIGIN ================= */}
      <section className="section" id="story">
        <div className="wrap">
          <div className="eyebrow reveal">The Origin of ALG</div>
          <h2 className="display section-title reveal">
            Built from <span className="hl">necessity.</span>
          </h2>

          <div className="origin">
            <div className="reveal">
              <div className="portrait">
                <div className="portrait-initials" aria-hidden="true">AO</div>
                <div className="portrait-cap">Amber Ostergaard, Founder</div>
              </div>
            </div>
            <div className="origin-copy reveal">
              <p>
                ALG began when <strong>Amber Ostergaard</strong> faced complex
                litigation without the resources typically required to sustain
                expensive legal representation.
              </p>
              <p>
                Rather than give up, she began developing AI-assisted workflows
                to help understand the case, organize information, research
                issues, and prepare litigation materials.
              </p>
              <div className="origin-hours">
                <div className="n">1,200+</div>
                <div className="l">
                  hours of development and experimentation followed
                </div>
              </div>
              <p>
                She used the system to help organize her case, analyze issues,
                prepare litigation materials, research arguments, and assist
                with drafting court documents. The experience demonstrated
                something important: modern AI can dramatically increase the
                capabilities of people who otherwise may not be able to afford
                extensive traditional legal representation.
              </p>
              <div className="origin-q">
                What if these capabilities could help{" "}
                <span>millions of other people?</span>
              </div>
              <a className="btn btn-ghost" href="#case-study">
                Read the ALG Story <span className="arrow">&rarr;</span>
              </a>
              <div className="verify-note" id="case-study">
                <b>Case study in verification.</b> A detailed case-study page
                with specific procedural outcomes, court documents, quotations,
                and docket references will be published after legal verification
                of the public record. No outcome claims are made here.
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ================= CHAOS TO COUNSEL ================= */}
      <section className="section panel">
        <div className="wrap">
          <div className="eyebrow reveal">From Chaos to Counsel-Ready</div>
          <h2 className="display section-title reveal">
            Make your attorney <span className="hl">more effective.</span>
          </h2>
          <p className="lede reveal" style={{ marginTop: 24 }}>
            lawoffice.tech is not anti-lawyer. The better organized the
            client, the more valuable attorney time becomes.
          </p>

          <div className="chaos">
            <div className="chaos-col messy reveal">
              <h3>Messy Case</h3>
              <ul>
                <li>Hundreds of emails</li>
                <li>Documents everywhere</li>
                <li>Conflicting timelines</li>
                <li>Unorganized evidence</li>
                <li>Hours explaining background</li>
              </ul>
            </div>
            <div className="chaos-flow reveal">&rarr;</div>
            <div className="chaos-col mid reveal">
              <h3>
                lawoffice
                <br />
                .tech
              </h3>
            </div>
            <div className="chaos-flow reveal">&rarr;</div>
            <div className="chaos-col ready reveal">
              <h3>Counsel-Ready File</h3>
              <ul>
                <li>Executive summary</li>
                <li>Chronology</li>
                <li>Key documents</li>
                <li>Evidence map</li>
                <li>Issue list</li>
                <li>Research questions</li>
                <li>Important deadlines</li>
              </ul>
            </div>
          </div>
          <div className="attorney-gain reveal">
            <span className="lab">Attorney time shifts to</span>
            <span className="gain-chip">Strategy</span>
            <span className="gain-chip">Judgment</span>
            <span className="gain-chip">Negotiation</span>
            <span className="gain-chip">Advocacy</span>
          </div>
        </div>
      </section>

      {/* ================= BUSINESSES + ATTORNEYS ================= */}
      <section className="section" id="businesses">
        <div className="wrap">
          <div className="split">
            <div className="split-card reveal">
              <div className="corner" />
              <div className="eyebrow">For Small Businesses</div>
              <h3>Legal intelligence for entrepreneurs.</h3>
              <p className="sub">
                Handle the legal side of running a business without a retainer
                you can&apos;t afford.
              </p>
              <div className="tag-grid">
                <span className="chip">Contracts</span>
                <span className="chip">Vendor disputes</span>
                <span className="chip">Customer disputes</span>
                <span className="chip">Demand letters</span>
                <span className="chip">Employment documentation</span>
                <span className="chip">Business records</span>
                <span className="chip">Corporate documents</span>
                <span className="chip">Litigation preparation</span>
                <span className="chip">Attorney handoff</span>
              </div>
              <a className="btn btn-primary" href="#pricing">
                Protect My Business <span className="arrow">&rarr;</span>
              </a>
            </div>
            <div className="split-card reveal" id="attorneys">
              <div className="corner" />
              <div className="eyebrow">lawoffice.tech Pro</div>
              <h3>Your clients arrive prepared.</h3>
              <p className="sub">
                AI-powered client preparation for modern law firms. Spend
                billable hours on judgment, not on assembling the file.
              </p>
              <div className="tag-grid">
                <span className="chip">Client intake</span>
                <span className="chip">Chronology generation</span>
                <span className="chip">Document summaries</span>
                <span className="chip">Evidence organization</span>
                <span className="chip">Issue spotting assistance</span>
                <span className="chip">Case packet generation</span>
                <span className="chip">Research assistance</span>
                <span className="chip">Draft preparation</span>
              </div>
              <a className="btn btn-ghost" href="#network">
                Join the Attorney Network <span className="arrow">&rarr;</span>
              </a>
              <Link className="btn btn-text" href="/attorney">
                Attorney sign in <span className="arrow">&rarr;</span>
              </Link>
            </div>
          </div>
        </div>
      </section>

      {/* ================= ATTORNEY NETWORK ================= */}
      <section className="section panel" id="network">
        <div className="wrap">
          <div className="eyebrow reveal">Attorney Network</div>
          <h2 className="display section-title reveal">
            Need a lawyer? <span className="hl">Add one.</span>
          </h2>
          <p className="lede reveal" style={{ marginTop: 24 }}>
            A growing network of independent attorneys you can bring into your
            matter where available. Filter by what matters to you:
          </p>
          <div className="net-filters reveal">
            <span className="chip">State</span>
            <span className="chip">Practice area</span>
            <span className="chip">Experience</span>
            <span className="chip">Consultation type</span>
            <span className="chip">Pricing model</span>
            <span className="chip">Availability</span>
          </div>
          <div className="net-levels">
            <div className="net-level reveal">
              <h3>Document Review</h3>
              <p>A licensed set of eyes on what you&apos;ve built.</p>
            </div>
            <div className="net-level reveal">
              <h3>Strategy Session</h3>
              <p>Focused consultation on direction and risk.</p>
            </div>
            <div className="net-level reveal">
              <h3>Limited-Scope Representation</h3>
              <p>An attorney handles defined parts of your matter.</p>
            </div>
            <div className="net-level reveal">
              <h3>Full Representation</h3>
              <p>Traditional engagement where offered.</p>
            </div>
          </div>
          <p className="price-fine reveal">
            Network attorneys are independent professionals, not employees or
            agents of lawoffice.tech. Engagements are subject to
            jurisdiction, conflicts checks, separate engagement agreements,
            availability, professional rules, and attorney approval.
          </p>
        </div>
      </section>

      {/* ================= PRICING ================= */}
      <section className="section" id="pricing">
        <div className="wrap">
          <div className="eyebrow reveal">Pricing</div>
          <h2 className="display section-title reveal">
            Real attorneys. <span className="hl">Clear monthly prices.</span>
          </h2>

          <div className="price-grid">
            <div className="price-card reveal">
              <p className="desc">Level {SELF_HELP.level}</p>
              <h3>{SELF_HELP.name}</h3>
              <div className="price-amount">{SELF_HELP.price}</div>
              <p className="desc">{SELF_HELP.note}</p>
              <ul className="price-list">
                {SELF_HELP.included.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
              <Link className="btn btn-ghost" href="/start">
                Start your case
              </Link>
            </div>
            {PLANS.map((plan) => (
              <div
                key={plan.id}
                className={`price-card reveal${plan.id === "attorney_assistance" ? " hot" : ""}${
                  plan.id === "full_representation" ? " gold" : ""
                }`}
              >
                <p className="desc">Level {plan.level}</p>
                <h3>{plan.name}</h3>
                <div className="price-amount">{formatPlanPrice(plan)}</div>
                <p className="desc">{plan.summary}</p>
                <ul className="price-list">
                  {plan.included.map((item) => (
                    <li key={item}>{item}</li>
                  ))}
                </ul>
                <Link
                  className={`btn ${plan.id === "attorney_assistance" ? "btn-primary" : "btn-ghost"}`}
                  href={`/portal?hire=${plan.id}`}
                >
                  {plan.attorney ? "Hire an Attorney" : "Choose this plan"}
                </Link>
                {plan.notIncluded && <p className="desc">{plan.notIncluded}</p>}
              </div>
            ))}
          </div>
          <p className="price-fine reveal">
            {PRICING_NOTE} {ENGAGEMENT_NOTE}
          </p>
        </div>
      </section>

      {/* ================= TRUST ================= */}
      <section className="section panel" id="trust">
        <div className="wrap">
          <div className="eyebrow reveal">Safety and Trust</div>
          <h2 className="display section-title reveal">
            AI is powerful. <span className="hl">Verification is essential.</span>
          </h2>

          <div className="trust-grid">
            <div className="trust-cell reveal">
              <h3>No Blind Trust in AI</h3>
              <p>Generated material should be verified before you rely on it.</p>
            </div>
            <div className="trust-cell reveal">
              <h3>Citations Checked</h3>
              <p>
                Legal authorities should be independently confirmed before
                reliance or filing.
              </p>
            </div>
            <div className="trust-cell reveal">
              <h3>Human Escalation</h3>
              <p>
                High-risk decisions should be escalated to human professionals
                appropriately.
              </p>
            </div>
            <div className="trust-cell reveal">
              <h3>Confidentiality</h3>
              <p>
                Designed for strong privacy and security practices from the
                ground up.
              </p>
            </div>
            <div className="trust-cell reveal">
              <h3>Transparency</h3>
              <p>
                You always know whether you&apos;re interacting with AI or a
                human professional.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* ================= FINAL CTA ================= */}
      <section className="final">
        <div className="final-beam" />
        <div className="wrap">
          <h2 className="display reveal">
            You shouldn&apos;t have to be rich
            <br />
            <span className="hl">to understand your rights.</span>
          </h2>
          <p className="reveal">
            Start organizing your situation with AI-powered legal technology and
            add professional human assistance when you need it.
          </p>
          <div className="hero-ctas reveal">
            <Link className="btn btn-primary" href="/start">
              Start Your Case <span className="arrow">&rarr;</span>
            </Link>
            <a className="btn btn-ghost" href="#how">
              See How It Works
            </a>
          </div>
        </div>
      </section>

      </main>

      {/* ================= FOOTER ================= */}
      <section className="foot" aria-label="About lawoffice.tech">
        <div className="wrap">
          <div className="foot-top">
            <div className="foot-brand">
              <a className="logo" href="#top">
                <BrandMark className="logo-mark" />
                <span className="logo-word">
                  LawOffice<span>.tech</span>
                </span>
              </a>
              <p>Technology that amplifies access to justice.</p>
            </div>
            <div className="foot-col">
              <h2>Product</h2>
              <a href="#individuals">Individuals</a>
              <a href="#businesses">Businesses</a>
              <a href="#attorneys">Attorneys</a>
              <a href="#pricing">Pricing</a>
              <Link href="/portal">Client Portal</Link>
              <Link href="/attorney">Attorney Portal</Link>
            </div>
            <div className="foot-col">
              <h2>Resources</h2>
              <a href="#how">How It Works</a>
              <a href="#trust">Safety and Trust</a>
              <a href="#story">The ALG Story</a>
              <a href="#network">Attorney Network</a>
            </div>
          </div>

          <div className="foot-disclaimer">
            lawoffice.tech is not a law firm, and using it does not create an
            attorney-client relationship. Attorneys on the network are
            independent and work under separate engagement terms.
          </div>

          <div className="foot-base">
            <div>&copy; 2026 lawoffice.tech. All rights reserved.</div>
          </div>
        </div>
      </section>
    </div>
  );
}
