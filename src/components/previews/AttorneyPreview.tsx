"use client";

import React, { useState } from "react";
import Link from "next/link";
import "./attorney-preview.css";

type AttorneyViewId =
  | "dashboard"
  | "requests"
  | "intake"
  | "clients"
  | "packets"
  | "issues"
  | "documents"
  | "messages";

export function AttorneyPreview({ isSignedIn }: { isSignedIn: boolean }) {
  const [view, setView] = useState<AttorneyViewId>("dashboard");
  const [sbOpen, setSbOpen] = useState(false);

  function go(next: AttorneyViewId) {
    setView(next);
    setSbOpen(false);
    window.scrollTo(0, 0);
  }

  return (
    <div className="ja-attorney-preview">
      <div className="shell">
        <header className="topbar">
          <button
            type="button"
            className="menu-btn"
            aria-label="Toggle navigation"
            onClick={() => setSbOpen((p) => !p)}
          >
            <span />
            <span />
            <span />
          </button>
          <Link className="brand" href="/" title="Back to lawoffice.tech">
            <svg viewBox="0 0 32 32" fill="none" aria-hidden="true">
              <path d="M16 3v22" stroke="#087CFF" strokeWidth="2" />
              <path d="M6 8h20" stroke="#087CFF" strokeWidth="2" />
              <path d="M6 8l-3.5 8a4.5 4.5 0 0 0 9 0L8 8" stroke="#00A8FF" strokeWidth="1.6" fill="none" />
              <path d="M26 8l-3.5 8a4.5 4.5 0 0 0 9 0L28 8" stroke="#00A8FF" strokeWidth="1.6" fill="none" />
              <path d="M11 28h10" stroke="#C9A45C" strokeWidth="2" />
            </svg>
            <span className="brand-word">
              LawOffice<span>.tech</span>
            </span>
          </Link>
          <span className="pro-tag">PRO</span>
          <span className="env-badge">Preview · Demo Data</span>
          <div className="top-actions">
            <div className="user-chip">
              <span>A. Counsel, Esq. (sample)</span>
              <div className="avatar">AC</div>
            </div>
            <Link
              className="btn btn-gold"
              style={{ padding: "7px 14px", fontSize: "11px" }}
              href={isSignedIn ? "/portal" : "/login"}
            >
              {isSignedIn ? "Open Live Workspace" : "Sign In"}
            </Link>
          </div>
        </header>

        <nav className={`sidebar${sbOpen ? " open" : ""}`} aria-label="Attorney portal navigation">
          <div className="nav-sec">Practice</div>
          <button type="button" className={`nav-item${view === "dashboard" ? " active" : ""}`} onClick={() => go("dashboard")}>Dashboard</button>
          <button type="button" className={`nav-item${view === "requests" ? " active" : ""}`} onClick={() => go("requests")}>Review Requests <span className="n">4</span></button>
          <button type="button" className={`nav-item${view === "intake" ? " active" : ""}`} onClick={() => go("intake")}>Intake Queue <span className="n">3</span></button>
          <button type="button" className={`nav-item${view === "clients" ? " active" : ""}`} onClick={() => go("clients")}>Client Matters <span className="n">5</span></button>
          <div className="nav-sec">Casework</div>
          <button type="button" className={`nav-item${view === "packets" ? " active" : ""}`} onClick={() => go("packets")}>Case Packets <span className="n">2</span></button>
          <button type="button" className={`nav-item${view === "issues" ? " active" : ""}`} onClick={() => go("issues")}>Issue Spotting</button>
          <button type="button" className={`nav-item${view === "documents" ? " active" : ""}`} onClick={() => go("documents")}>Documents</button>
          <div className="nav-sec">Firm</div>
          <button type="button" className={`nav-item${view === "messages" ? " active" : ""}`} onClick={() => go("messages")}>Messages <span className="n">2</span></button>
          <div className="sidebar-foot">
            Independent attorneys. Engagements under your own terms, conflicts process, and professional rules.{" "}
            <Link href="/privacy">Privacy</Link> · <Link href="/terms">Terms</Link> · <Link href="/#legal">Disclosures</Link> · <Link href="/">lawoffice.tech</Link>
          </div>
        </nav>

        <main className="main">
          {view === "dashboard" && (
            <section>
              <div className="view-head">
                <div>
                  <h1 className="view-title">Your clients arrive prepared.</h1>
                  <p className="view-sub">Sample firm workspace · all names and matters on this screen are fictional demo content.</p>
                </div>
                <button type="button" className="btn btn-gold" onClick={() => go("requests")}>Open review queue</button>
              </div>
              <div className="stat-row">
                <div className="stat"><div className="v">4</div><div className="l">Review requests awaiting response</div></div>
                <div className="stat"><div className="v">3</div><div className="l">New intakes pending conflicts check</div></div>
                <div className="stat blue"><div className="v">2</div><div className="l">Case packets ready to open</div></div>
                <div className="stat blue"><div className="v">5</div><div className="l">Active client matters</div></div>
              </div>
              <div className="grid-2">
                <div className="panel">
                  <div className="panel-head"><span className="panel-title">Newest review requests</span><button type="button" className="btn btn-ghost" style={{ padding: "6px 12px" }} onClick={() => go("requests")}>View all</button></div>
                  <div className="tbl-wrap"><table>
                    <thead><tr><th>Matter</th><th>Scope</th><th>Prep</th><th>Requested</th></tr></thead>
                    <tbody>
                      <tr><td className="wrap"><b>Vendor contract dispute</b><br /><span style={{ fontSize: "11.5px", color: "var(--dim)" }}>Client: D. User (sample)</span></td><td>Document review</td><td><span className="prep"><span className="prep-bar"><i style={{ width: "70%" }} /></span><span className="num">70%</span></span></td><td className="num">Today</td></tr>
                      <tr><td className="wrap"><b>Unpaid invoices, small business</b><br /><span style={{ fontSize: "11.5px", color: "var(--dim)" }}>Client: R. Sample LLC</span></td><td>Strategy session</td><td><span className="prep"><span className="prep-bar"><i style={{ width: "92%" }} /></span><span className="num">92%</span></span></td><td className="num">Yesterday</td></tr>
                      <tr><td className="wrap"><b>Lease termination question</b><br /><span style={{ fontSize: "11.5px", color: "var(--dim)" }}>Client: P. Demo (sample)</span></td><td>Document review</td><td><span className="prep"><span className="prep-bar"><i style={{ width: "55%" }} /></span><span className="num">55%</span></span></td><td className="num">Oct 24</td></tr>
                    </tbody>
                  </table></div>
                </div>
                <div style={{ display: "grid", gap: 16, alignContent: "start" }}>
                  <div className="panel">
                    <div className="panel-head"><span className="panel-title">Why packets matter</span></div>
                    <div className="panel-body">
                      <div style={{ display: "flex", alignItems: "baseline", gap: 12 }}>
                        <span style={{ fontFamily: "var(--display)", fontWeight: 800, fontSize: 42, color: "var(--gold)", lineHeight: 1 }}>&darr; ramp-up</span>
                      </div>
                      <p style={{ marginTop: 10, fontSize: "12.5px", color: "var(--dim)", lineHeight: 1.6 }}>Every request arrives with an executive summary, chronology, evidence map, issue list, and linked documents. Your hours go to strategy, judgment, negotiation, and advocacy, not to assembling the file.</p>
                    </div>
                  </div>
                  <div className="panel">
                    <div className="panel-head"><span className="panel-title">Conflicts discipline</span><span className="chip warn">3 pending</span></div>
                    <div className="panel-body list">
                      <div className="row"><div className="grow"><div className="t">Run conflicts: Northline Supply Co. (sample)</div><div className="s">Party list extracted from intake, ready for your system</div></div><span className="chip warn">Pending</span></div>
                      <div className="row"><div className="grow"><div className="t">Run conflicts: R. Sample LLC parties</div><div className="s">4 named parties</div></div><span className="chip warn">Pending</span></div>
                      <div className="row"><div className="grow"><div className="t">Conflicts cleared: P. Demo matter</div><div className="s">Cleared Oct 24 in your records</div></div><span className="chip ok">Cleared</span></div>
                    </div>
                  </div>
                </div>
              </div>
              <p className="foot-note">lawoffice.tech Pro provides client-preparation technology. You remain the lawyer: engagements form only under your own terms after your own conflicts process. AI-generated summaries and issue flags are drafting aids to verify, never a substitute for professional judgment.</p>
            </section>
          )}

          {view === "requests" && (
            <section>
              <div className="view-head"><div><h1 className="view-title">Review Requests</h1><p className="view-sub">Users requesting independent attorney help. Accepting opens your engagement workflow; nothing forms until you say so.</p></div></div>
              <div className="panel"><div className="tbl-wrap"><table>
                <thead><tr><th>Matter</th><th>Scope requested</th><th>Jurisdiction</th><th>Prep</th><th>Conflicts</th><th /></tr></thead>
                <tbody>
                  <tr><td className="wrap"><b>Vendor contract dispute</b><br /><span style={{ fontSize: "11.5px", color: "var(--dim)" }}>D. User (sample) · packet: summary, 57-event chronology, 24 docs</span></td><td>Document review</td><td>Sample State</td><td><span className="prep"><span className="prep-bar"><i style={{ width: "70%" }} /></span><span className="num">70%</span></span></td><td><span className="chip warn">Run check</span></td><td><button type="button" className="btn btn-gold" style={{ padding: "8px 14px" }} onClick={() => go("packets")}>Open packet</button></td></tr>
                  <tr><td className="wrap"><b>Unpaid invoices, small business</b><br /><span style={{ fontSize: "11.5px", color: "var(--dim)" }}>R. Sample LLC · packet complete, 3 demand letters drafted</span></td><td>Strategy session</td><td>Sample State</td><td><span className="prep"><span className="prep-bar"><i style={{ width: "92%" }} /></span><span className="num">92%</span></span></td><td><span className="chip warn">Run check</span></td><td><button type="button" className="btn btn-gold" style={{ padding: "8px 14px" }} onClick={() => go("packets")}>Open packet</button></td></tr>
                  <tr><td className="wrap"><b>Lease termination question</b><br /><span style={{ fontSize: "11.5px", color: "var(--dim)" }}>P. Demo (sample) · packet partially verified by client</span></td><td>Document review</td><td>Sample State</td><td><span className="prep"><span className="prep-bar"><i style={{ width: "55%" }} /></span><span className="num">55%</span></span></td><td><span className="chip ok">Cleared</span></td><td><button type="button" className="btn btn-ghost" style={{ padding: "8px 14px" }} onClick={() => go("packets")}>Open packet</button></td></tr>
                  <tr><td className="wrap"><b>Employment documentation review</b><br /><span style={{ fontSize: "11.5px", color: "var(--dim)" }}>T. Example (sample) · limited-scope inquiry</span></td><td>Limited scope</td><td>Other state</td><td><span className="prep"><span className="prep-bar"><i style={{ width: "35%" }} /></span><span className="num">35%</span></span></td><td><span className="chip">Out of jurisdiction</span></td><td><button type="button" className="btn btn-ghost" style={{ padding: "8px 14px" }}>Decline</button></td></tr>
                </tbody>
              </table></div></div>
            </section>
          )}

          {view === "intake" && (
            <section>
              <div className="view-head"><div><h1 className="view-title">Intake Queue</h1><p className="view-sub">Structured client intake, extracted and normalized by AI, with parties listed for your conflicts system.</p></div></div>
              <div className="issue"><div className="head"><div className="t">Vendor contract dispute · D. User (sample)</div><span className="chip ai">AI-structured</span></div><div className="s">Parties: D. User; Northline Supply Co. (fictional); 2 individual contacts. Claim themes: nonconforming goods, refund refusal, limitation clause. Requested: document review.</div><div className="tags"><span className="chip">Parties: 4</span><span className="chip">Docs: 24</span><span className="chip warn">Conflicts pending</span></div></div>
              <div className="issue"><div className="head"><div className="t">Unpaid invoices · R. Sample LLC</div><span className="chip ai">AI-structured</span></div><div className="s">Parties: R. Sample LLC; 3 customer entities (fictional). Claim themes: collections, demand strategy. Requested: strategy session.</div><div className="tags"><span className="chip">Parties: 4</span><span className="chip">Docs: 11</span><span className="chip warn">Conflicts pending</span></div></div>
              <div className="issue"><div className="head"><div className="t">Lease termination · P. Demo (sample)</div><span className="chip ok">Conflicts cleared</span></div><div className="s">Parties: P. Demo; Sample Property Mgmt (fictional). Claim themes: early termination, deposit. Requested: document review.</div><div className="tags"><span className="chip">Parties: 2</span><span className="chip">Docs: 7</span><span className="chip ok">Ready to accept</span></div></div>
            </section>
          )}

          {view === "clients" && (
            <section>
              <div className="view-head"><div><h1 className="view-title">Client Matters</h1><p className="view-sub">Matters where your engagement is active. Clients keep organizing; you keep lawyering.</p></div></div>
              <div className="panel"><div className="tbl-wrap"><table>
                <thead><tr><th>Client / Matter</th><th>Engagement</th><th>Last client activity</th><th>Packet</th><th>Next date</th></tr></thead>
                <tbody>
                  <tr><td className="wrap"><b>M. Example · contract negotiation</b></td><td>Limited scope</td><td className="num">Today</td><td><span className="chip ok">Current</span></td><td className="num">Nov 03</td></tr>
                  <tr><td className="wrap"><b>K. Demo LLC · vendor dispute</b></td><td>Document review</td><td className="num">Oct 24</td><td><span className="chip ok">Current</span></td><td className="num">Nov 07</td></tr>
                  <tr><td className="wrap"><b>J. Placeholder · civil matter</b></td><td>Full representation</td><td className="num">Oct 23</td><td><span className="chip warn">2 new uploads</span></td><td className="num">Nov 12</td></tr>
                  <tr><td className="wrap"><b>S. Fictional · demand letter</b></td><td>Limited scope</td><td className="num">Oct 19</td><td><span className="chip ok">Current</span></td><td className="num">None</td></tr>
                  <tr><td className="wrap"><b>B. Sample · settlement talks</b></td><td>Strategy counsel</td><td className="num">Oct 15</td><td><span className="chip ok">Current</span></td><td className="num">Nov 20</td></tr>
                </tbody>
              </table></div></div>
            </section>
          )}

          {view === "packets" && (
            <section>
              <div className="view-head"><div><h1 className="view-title">Case Packets</h1><p className="view-sub">Concise, structured case files designed to reduce ramp-up time. Open one and start at the summary, not the shoebox.</p></div></div>
              <div style={{ display: "grid", gap: 16 }}>
                <div className="packet">
                  <h3>Unpaid invoices · R. Sample LLC</h3>
                  <div className="meta">PACKET v4 · GENERATED OCT 25 · CLIENT-VERIFIED 92% · ALL CONTENT FICTIONAL DEMO DATA</div>
                  <div className="packet-secs">
                    <div className="packet-sec"><span className="ok-dot" />Executive summary · 2 pages</div>
                    <div className="packet-sec"><span className="ok-dot" />Chronology · 38 events, client-verified</div>
                    <div className="packet-sec"><span className="ok-dot" />Evidence map · 19 items linked to issues</div>
                    <div className="packet-sec"><span className="ok-dot" />Issue list · 4 issues with record cites</div>
                    <div className="packet-sec"><span className="ok-dot" />Key documents · 11, bookmarked</div>
                    <div className="packet-sec"><span className="ok-dot" />Open questions · 3 flagged for counsel</div>
                  </div>
                  <div className="btns"><Link className="btn btn-gold" href={isSignedIn ? "/portal" : "/login"}>Open live workspace</Link></div>
                </div>
                <div className="packet" style={{ borderColor: "var(--line)" }}>
                  <h3>Vendor contract dispute · D. User</h3>
                  <div className="meta">PACKET v2 · GENERATED TODAY · CLIENT-VERIFIED 70% · ALL CONTENT FICTIONAL DEMO DATA</div>
                  <div className="packet-secs">
                    <div className="packet-sec"><span className="ok-dot" />Executive summary · 2 pages</div>
                    <div className="packet-sec"><span className="warn-dot" />Chronology · 57 events, 1 date conflict open</div>
                    <div className="packet-sec"><span className="ok-dot" />Evidence map · 31 items</div>
                    <div className="packet-sec"><span className="warn-dot" />Issue list · 2 quotes pending client verification</div>
                    <div className="packet-sec"><span className="ok-dot" />Key documents · 24, bookmarked</div>
                    <div className="packet-sec"><span className="ok-dot" />Open questions · 2 flagged for counsel</div>
                  </div>
                </div>
              </div>
            </section>
          )}

          {view === "issues" && (
            <section>
              <div className="view-head"><div><h1 className="view-title">Issue Spotting</h1><p className="view-sub">AI-flagged issues with record citations. Drafting aids for your judgment, not conclusions.</p></div></div>
              <div className="issue"><div className="head"><div className="t">Limitation-of-remedy clause may be contested · vendor dispute</div><span className="chip ai">AI-flagged</span></div><div className="s">Contract §7 caps refunds; client&apos;s facts include repeated nonconforming deliveries with photographic support.</div><div className="tags"><span className="chip">Record: §7, Events 14 to 34</span><span className="chip gold">Counsel judgment</span></div></div>
              <div className="issue"><div className="head"><div className="t">Notice timing question · vendor dispute</div><span className="chip ai">AI-flagged</span></div><div className="s">§9 requires written notice within a set window. Client&apos;s first written notice is Event 14; whether earlier verbal notice matters is flagged as an open question.</div><div className="tags"><span className="chip">Record: §9, Event 14</span><span className="chip warn">Client verifying dates</span></div></div>
              <div className="issue"><div className="head"><div className="t">Statute-of-limitations check · collections matter</div><span className="chip ai">AI-flagged</span></div><div className="s">Oldest unpaid invoice dates to 2024 in the sample data. Flagged for a limitations review in your jurisdiction before demand strategy is set.</div><div className="tags"><span className="chip">Record: invoices 1 to 3</span><span className="chip gold">Counsel judgment</span></div></div>
            </section>
          )}

          {view === "documents" && (
            <section>
              <div className="view-head"><div><h1 className="view-title">Documents</h1><p className="view-sub">Client uploads, AI summaries, and your work product, kept separate and labeled.</p></div></div>
              <div className="panel"><div className="tbl-wrap"><table>
                <thead><tr><th>Document</th><th>Matter</th><th>Source</th><th>Summary</th><th>Added</th></tr></thead>
                <tbody>
                  <tr><td className="wrap"><b>Master supply agreement.pdf</b></td><td>Vendor dispute</td><td><span className="chip">Client upload</span></td><td><span className="chip ai">AI summary ready</span></td><td className="num">Sep 18</td></tr>
                  <tr><td className="wrap"><b>Chronology export v2.pdf</b></td><td>Vendor dispute</td><td><span className="chip ai">Generated</span></td><td><span className="chip warn">1 conflict open</span></td><td className="num">Today</td></tr>
                  <tr><td className="wrap"><b>Demand letter set (3).docx</b></td><td>Collections</td><td><span className="chip ai">Client draft</span></td><td><span className="chip ai">AI summary ready</span></td><td className="num">Oct 22</td></tr>
                  <tr><td className="wrap"><b>Counsel notes.docx</b></td><td>Collections</td><td><span className="chip gold">Your work product</span></td><td><span className="chip">Private</span></td><td className="num">Oct 25</td></tr>
                </tbody>
              </table></div></div>
            </section>
          )}

          {view === "messages" && (
            <section>
              <div className="view-head"><div><h1 className="view-title">Messages</h1><p className="view-sub">Client communication, clearly separated from AI notifications.</p></div></div>
              <div className="panel"><div className="panel-body list">
                <div className="row"><div className="avatar" style={{ background: "var(--bg2)", border: "1px solid var(--line-strong)", color: "var(--muted)" }}>MD</div><div className="grow"><div className="t">M. Example: &ldquo;Uploaded the signed addendum, thank you&rdquo;</div><div className="s">Contract negotiation · today</div></div><span className="chip ok">Client</span></div>
                <div className="row"><div className="avatar" style={{ background: "var(--bg2)", border: "1px solid rgba(0,168,255,0.4)", color: "var(--cyan)" }}>AI</div><div className="grow"><div className="t">Packet updated: J. Placeholder added 2 documents</div><div className="s">System notification · Oct 23</div></div><span className="chip ai">System</span></div>
              </div></div>
            </section>
          )}
        </main>
      </div>
    </div>
  );
}
