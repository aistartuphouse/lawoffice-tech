"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import "./marketing.css";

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
      io = new IntersectionObserver(
        (entries) => {
          entries.forEach((entry) => {
            if (entry.isIntersecting) {
              entry.target.classList.add("in");
              io?.unobserve(entry.target);
            }
          });
        },
        { threshold: 0.12, rootMargin: "0px 0px -40px 0px" }
      );
      revealEls.forEach((el) => io?.observe(el));
    } else {
      revealEls.forEach((el) => el.classList.add("in"));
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
      const hash = window.location.hash;
      if (hash && hash.startsWith("#legal-")) {
        const item = document.querySelector(hash);
        if (item && item.tagName === "DETAILS") {
          (item as HTMLDetailsElement).open = true;
        }
      }
    };
    window.addEventListener("hashchange", openLegalTarget);
    openLegalTarget();

    return () => {
      io?.disconnect();
      spy?.disconnect();
      window.removeEventListener("hashchange", openLegalTarget);
    };
  }, []);

  function openLegalHash(hash: string) {
    const item = document.querySelector(hash);
    if (item && item.tagName === "DETAILS") {
      (item as HTMLDetailsElement).open = true;
    }
  }

  return (
    <div className="ja-marketing">
      {/* ================= NAV ================= */}
      <header className="nav">
        <div className="wrap nav-inner">
          <a className="logo" href="#top" aria-label="lawoffice.tech home">
            <svg className="logo-mark" viewBox="0 0 32 32" fill="none" aria-hidden="true">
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
            aria-label="Open menu"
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
            <svg viewBox="0 0 460 480" fill="none">
              <g stroke="rgba(0,168,255,0.25)" strokeWidth="1">
                <line className="dash" x1="230" y1="70" x2="80" y2="180" />
                <line className="dash" x1="230" y1="70" x2="380" y2="180" />
                <line className="dash" x1="80" y1="180" x2="150" y2="330" />
                <line className="dash" x1="380" y1="180" x2="310" y2="330" />
                <line className="dash" x1="150" y1="330" x2="310" y2="330" />
                <line className="dash" x1="230" y1="70" x2="230" y2="240" />
                <line className="dash" x1="150" y1="330" x2="230" y2="240" />
                <line className="dash" x1="310" y1="330" x2="230" y2="240" />
                <line className="dash" x1="150" y1="330" x2="230" y2="430" />
                <line className="dash" x1="310" y1="330" x2="230" y2="430" />
              </g>
              <g transform="translate(230,225)">
                <circle
                  r="58"
                  fill="rgba(8,124,255,0.08)"
                  stroke="rgba(0,168,255,0.5)"
                  strokeWidth="1.2"
                />
                <circle
                  r="76"
                  fill="none"
                  stroke="rgba(0,168,255,0.18)"
                  strokeWidth="1"
                />
                <g stroke="#C9A45C" strokeWidth="1.8" fill="none">
                  <path d="M0 -30 v52" />
                  <path d="M-26 -18 h52" />
                  <path d="M-26 -18 l-9 20 a11 11 0 0 0 22 0 l-9 -20" />
                  <path d="M26 -18 l-9 20 a11 11 0 0 0 22 0 l-9 -20" />
                  <path d="M-13 26 h26" />
                </g>
              </g>
              <g>
                <circle cx="230" cy="70" r="7" fill="#087CFF" />
                <circle cx="80" cy="180" r="5.5" fill="#00A8FF" />
                <circle cx="380" cy="180" r="5.5" fill="#00A8FF" />
                <circle cx="150" cy="330" r="5.5" fill="#087CFF" />
                <circle cx="310" cy="330" r="5.5" fill="#087CFF" />
                <circle cx="230" cy="430" r="7" fill="#00A8FF" />
              </g>
              <g
                fontFamily="'IBM Plex Mono', monospace"
                fontSize="10"
                fill="#5F7398"
                letterSpacing="1.5"
              >
                <text x="230" y="48" textAnchor="middle">
                  YOUR CASE
                </text>
                <text x="80" y="163" textAnchor="middle">
                  DOCUMENTS
                </text>
                <text x="380" y="163" textAnchor="middle">
                  TIMELINE
                </text>
                <text x="150" y="358" textAnchor="middle">
                  EVIDENCE
                </text>
                <text x="310" y="358" textAnchor="middle">
                  RESEARCH
                </text>
                <text x="230" y="456" textAnchor="middle">
                  ATTORNEY REVIEW
                </text>
              </g>
            </svg>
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
            <div className="stat-num">4 levels</div>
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
            Begin with affordable AI-powered tools. Escalate to increasingly
            sophisticated human assistance when necessary.{" "}
            <strong>
              AI creates leverage. Humans provide judgment. Justice becomes more
              accessible.
            </strong>
          </p>

          <div className="ladder">
            <div className="rung reveal">
              <div className="rung-level">Level 1</div>
              <h3>AI Self-Help</h3>
              <div className="rung-price">Free / low cost</div>
              <ul>
                <li>Understand legal terminology</li>
                <li>Organize facts and documents</li>
                <li>Build timelines</li>
                <li>Summarize evidence</li>
                <li>Identify questions to investigate</li>
                <li>Generate working drafts</li>
                <li>Attorney-ready case summaries</li>
              </ul>
              <p className="rung-note">
                Legal information and self-help tools, not individualized legal
                advice.
              </p>
            </div>
            <div className="rung reveal">
              <div className="rung-level">Level 2</div>
              <h3>Guided Support</h3>
              <div className="rung-price">$295</div>
              <ul>
                <li>Case organization</li>
                <li>Document preparation assistance</li>
                <li>Litigation checklists</li>
                <li>Evidence organization</li>
                <li>AI workflow assistance</li>
                <li>Attorney-ready case packets</li>
              </ul>
              <p className="rung-note">Offered only where legally permissible.</p>
              <p className="rung-note">Billed monthly.</p>
            </div>
            <div className="rung reveal">
              <div className="rung-level">Level 3</div>
              <h3>Attorney Review</h3>
              <div className="rung-price">$395</div>
              <ul>
                <li>Document review</li>
                <li>Strategy consultation</li>
                <li>Legal advice</li>
                <li>Filing review</li>
                <li>Risk analysis</li>
                <li>Limited-scope representation</li>
              </ul>
              <p className="rung-note">
                Independent licensed attorneys, subject to jurisdiction,
                conflicts checks, engagement agreements, availability,
                professional rules, and attorney approval.
              </p>
              <p className="rung-note">Billed monthly.</p>
            </div>
            <div className="rung premium reveal">
              <div className="rung-level">Level 4</div>
              <h3>Premium Representation</h3>
              <div className="rung-price">$495</div>
              <ul>
                <li>Business litigation</li>
                <li>Contract disputes</li>
                <li>Civil litigation</li>
                <li>Negotiation</li>
                <li>Strategic counsel</li>
                <li>Limited or full representation where offered</li>
              </ul>
              <p className="rung-note">
                For matters requiring substantially greater attorney involvement.
              </p>
              <p className="rung-note">Billed monthly.</p>
            </div>
          </div>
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
                <div className="portrait-initials">AO</div>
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
                Preview the Pro dashboard <span className="arrow">&rarr;</span>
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
              <h4>Document Review</h4>
              <p>A licensed set of eyes on what you&apos;ve built.</p>
            </div>
            <div className="net-level reveal">
              <h4>Strategy Session</h4>
              <p>Focused consultation on direction and risk.</p>
            </div>
            <div className="net-level reveal">
              <h4>Limited-Scope Representation</h4>
              <p>An attorney handles defined parts of your matter.</p>
            </div>
            <div className="net-level reveal">
              <h4>Full Representation</h4>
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
            Start small. <span className="hl">Get help when you need it.</span>
          </h2>

          <div className="price-grid">
            <div className="price-card reveal">
              <div className="price-tier">Level 1</div>
              <h3>Access</h3>
              <div className="price-amount">
                Free<small>/ low cost</small>
              </div>
              <p className="desc">
                AI-powered self-help and legal-information tools. Organize your
                situation, your documents, and your questions.
              </p>
              <Link className="btn btn-ghost" href="/start">
                Start Free
              </Link>
            </div>
            <div className="price-card hot reveal">
              <div className="price-tier">Level 2</div>
              <h3>Guided</h3>
              <div className="price-amount">$295</div>
              <p className="desc">
                Structured support and case preparation where legally
                permissible, with attorney-ready packets at the end.
              </p>
              <a
                className="btn btn-primary"
                href="mailto:hello@lawoffice.tech?subject=Guided%20Support%20%C2%B7%20lawoffice.tech"
              >
                Get Guided Help
              </a>
            </div>
            <div className="price-card reveal">
              <div className="price-tier">Level 3</div>
              <h3>Attorney Review</h3>
              <div className="price-amount">$395</div>
              <p className="desc">
                Independent attorney review where available: documents,
                strategy, filings, and risk.
              </p>
              <a className="btn btn-ghost" href="#network">
                Request Attorney Review
              </a>
            </div>
            <div className="price-card gold reveal">
              <div className="price-tier">Level 4</div>
              <h3>Representation</h3>
              <div className="price-amount">$495</div>
              <p className="desc">
                Limited-scope or full representation where available, for
                matters that need substantially more attorney involvement.
              </p>
              <a className="btn btn-ghost" href="#network">
                Find an Attorney
              </a>
            </div>
          </div>
          <p className="price-fine reveal">
            Prices shown are illustrative and may vary by matter, jurisdiction,
            provider, scope, and complexity. Legal services, where offered, are
            provided only by appropriately licensed attorneys under separate
            engagement terms.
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
              <h4>No Blind Trust in AI</h4>
              <p>Generated material should be verified before you rely on it.</p>
            </div>
            <div className="trust-cell reveal">
              <h4>Citations Checked</h4>
              <p>
                Legal authorities should be independently confirmed before
                reliance or filing.
              </p>
            </div>
            <div className="trust-cell reveal">
              <h4>Human Escalation</h4>
              <p>
                High-risk decisions should be escalated to human professionals
                appropriately.
              </p>
            </div>
            <div className="trust-cell reveal">
              <h4>Confidentiality</h4>
              <p>
                Designed for strong privacy and security practices from the
                ground up.
              </p>
            </div>
            <div className="trust-cell reveal">
              <h4>Transparency</h4>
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

      {/* ================= LEGAL DISCLOSURES ================= */}
      <section className="section panel" id="legal">
        <div className="wrap">
          <div className="eyebrow reveal">Legal and Disclosures</div>
          <h2
            className="display section-title reveal"
            style={{ fontSize: "clamp(32px,4.5vw,56px)" }}
          >
            Clear terms. <span className="hl">No fine-print games.</span>
          </h2>
          <p className="lede reveal" style={{ marginTop: 22 }}>
            Summaries of each disclosure appear below. Read our full{" "}
            <Link
              href="/terms"
              style={{ color: "var(--cyan)", textDecoration: "underline" }}
            >
              Terms and Conditions
            </Link>{" "}
            and{" "}
            <Link
              href="/privacy"
              style={{ color: "var(--cyan)", textDecoration: "underline" }}
            >
              Privacy Policy
            </Link>
            ; additional jurisdiction-specific notices remain subject to review
            by qualified regulatory and professional-responsibility counsel.
          </p>

          <div className="legal-list reveal">
            <details className="legal-item" id="legal-terms">
              <summary>Terms of Service</summary>
              <div className="legal-body">
                The agreement governing your use of lawoffice.tech technology
                and legal-information tools, including acceptable use, account
                terms, AI verification requirements, and limitations of
                liability.{" "}
                <Link
                  href="/terms"
                  style={{ color: "var(--cyan)", fontWeight: 600 }}
                >
                  Read full Terms &amp; Conditions &rarr;
                </Link>
              </div>
            </details>
            <details className="legal-item" id="legal-privacy">
              <summary>Privacy Policy</summary>
              <div className="legal-body">
                How your account details, matter intake records, and uploaded
                documents are collected, processed, stored, and protected, and
                the privacy rights and choices you have.{" "}
                <Link
                  href="/privacy"
                  style={{ color: "var(--cyan)", fontWeight: 600 }}
                >
                  Read full Privacy Policy &rarr;
                </Link>
              </div>
            </details>
            <details className="legal-item" id="legal-ai">
              <summary>AI Disclosure</summary>
              <div className="legal-body">
                When you are interacting with AI versus a human professional,
                what AI-generated material is, and why it may contain errors and
                should be independently verified before reliance or filing.{" "}
                <b>Full text pending counsel review.</b>
              </div>
            </details>
            <details className="legal-item" id="legal-attorney">
              <summary>Attorney Relationship Disclosure</summary>
              <div className="legal-body">
                Use of the technology alone does not create an attorney-client
                relationship. Legal services, where offered, are provided only
                through appropriately licensed, independent attorneys under
                separate engagement terms, subject to jurisdiction, conflicts
                checks, availability, professional rules, and attorney approval.{" "}
                <b>Full text pending counsel review.</b>
              </div>
            </details>
            <details className="legal-item" id="legal-disclaimer">
              <summary>Legal Disclaimer</summary>
              <div className="legal-body">
                lawoffice.tech provides legal information and self-help
                technology, not individualized legal advice. The AI is not a
                lawyer and does not practice law. Nothing on this site is a
                guarantee of any outcome.{" "}
                <b>Full text pending counsel review.</b>
              </div>
            </details>
            <details className="legal-item" id="legal-jurisdictions">
              <summary>Jurisdictional Availability</summary>
              <div className="legal-body">
                Features and services vary by jurisdiction. Some services,
                including guided support and attorney services, are offered only
                where legally permissible.{" "}
                <b>Full text pending counsel review.</b>
              </div>
            </details>
            <details className="legal-item" id="legal-accessibility">
              <summary>Accessibility</summary>
              <div className="legal-body">
                Our commitment to an accessible experience across devices and
                assistive technologies, and how to reach us if something
                isn&apos;t working for you.{" "}
                <b>Full text pending counsel review.</b>
              </div>
            </details>
            <details className="legal-item" id="legal-security">
              <summary>Security</summary>
              <div className="legal-body">
                How the platform is designed to protect confidential matter
                information, including encryption, access controls, and secure
                document handling. <b>Full text pending counsel review.</b>
              </div>
            </details>
          </div>
        </div>
      </section>

      {/* ================= FOOTER ================= */}
      <footer>
        <div className="wrap">
          <div className="foot-top">
            <div className="foot-brand">
              <a className="logo" href="#top">
                <svg
                  className="logo-mark"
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
                <span className="logo-word">
                  LawOffice<span>.tech</span>
                </span>
              </a>
              <p>Technology that amplifies access to justice.</p>
            </div>
            <div className="foot-col">
              <h5>Product</h5>
              <a href="#individuals">Individuals</a>
              <a href="#businesses">Businesses</a>
              <a href="#attorneys">Attorneys</a>
              <a href="#pricing">Pricing</a>
              <Link href="/portal">Client Portal</Link>
              <Link href="/attorney">Attorney Portal</Link>
              <Link href="/admin">Admin Console (preview)</Link>
            </div>
            <div className="foot-col">
              <h5>Resources</h5>
              <a href="#how">How It Works</a>
              <a href="#trust">Safety and Trust</a>
              <a href="#story">The ALG Story</a>
              <a href="#network">Attorney Network</a>
            </div>
            <div className="foot-col">
              <h5>Company</h5>
              <a href="#story">About</a>
              <a href="#attorneys">lawoffice.tech Pro</a>
              <a href="mailto:hello@lawoffice.tech">Contact</a>
            </div>
            <div className="foot-col">
              <h5>Legal</h5>
              <Link href="/terms">Terms &amp; Conditions</Link>
              <Link href="/privacy">Privacy Policy</Link>
              <a href="#legal-ai" onClick={() => openLegalHash("#legal-ai")}>
                AI Disclosure
              </a>
              <a
                href="#legal-attorney"
                onClick={() => openLegalHash("#legal-attorney")}
              >
                Attorney Relationship Disclosure
              </a>
              <a
                href="#legal-disclaimer"
                onClick={() => openLegalHash("#legal-disclaimer")}
              >
                Legal Disclaimer
              </a>
              <a
                href="#legal-jurisdictions"
                onClick={() => openLegalHash("#legal-jurisdictions")}
              >
                Jurisdictional Availability
              </a>
              <a
                href="#legal-accessibility"
                onClick={() => openLegalHash("#legal-accessibility")}
              >
                Accessibility
              </a>
              <a
                href="#legal-security"
                onClick={() => openLegalHash("#legal-security")}
              >
                Security
              </a>
            </div>
          </div>

          <div className="foot-disclaimer">
            lawoffice.tech provides technology and legal-information tools.
            Use of the technology alone does not create an attorney-client
            relationship. Legal services, where offered, are provided only
            through appropriately licensed attorneys pursuant to separate
            engagement terms. Availability varies by jurisdiction. AI-generated
            information may contain errors and should be independently verified
            before reliance or filing. Nothing on this site is a guarantee of
            any outcome.
          </div>

          <div className="foot-base">
            <div>&copy; 2026 lawoffice.tech. All rights reserved.</div>
            <div className="links">
              <Link href="/terms">Terms</Link>
              <Link href="/privacy">Privacy</Link>
              <a href="#legal-ai" onClick={() => openLegalHash("#legal-ai")}>
                AI Disclosure
              </a>
              <a
                href="#legal-accessibility"
                onClick={() => openLegalHash("#legal-accessibility")}
              >
                Accessibility
              </a>
            </div>
          </div>
        </div>
      </footer>
    </div>
  );
}
