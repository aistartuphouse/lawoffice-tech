"use client";

import React, { useState } from "react";
import Link from "next/link";
import "./admin-preview.css";

type AdminRole = "admin" | "sales" | "support";
type AdminViewId =
  | "overview"
  | "users"
  | "roles"
  | "purchases"
  | "sales"
  | "support"
  | "network"
  | "audit";

const ROLE_NAMES: Record<AdminRole, string> = {
  admin: "Business Admin",
  sales: "Sales Rep",
  support: "Customer Service Rep",
};

const NAV_ITEMS: {
  id: AdminViewId;
  label: string;
  count?: string;
  roles: AdminRole[];
  section?: string;
}[] = [
  { id: "overview", label: "Overview", roles: ["admin", "sales", "support"], section: "Operations" },
  { id: "users", label: "Users", count: "1,284", roles: ["admin", "sales", "support"] },
  { id: "roles", label: "Roles & Access", roles: ["admin"] },
  { id: "purchases", label: "Purchases", count: "96", roles: ["admin", "support"], section: "Revenue" },
  { id: "sales", label: "Sales Pipeline", count: "18", roles: ["admin", "sales"] },
  { id: "support", label: "Support", count: "12", roles: ["admin", "support"], section: "Service" },
  { id: "network", label: "Attorney Network", count: "23", roles: ["admin"] },
  { id: "audit", label: "Audit Log", roles: ["admin"], section: "Governance" },
];

export function AdminPreview({ isSignedIn }: { isSignedIn: boolean }) {
  const [role, setRole] = useState<AdminRole>("admin");
  const [view, setView] = useState<AdminViewId>("overview");
  const [sbOpen, setSbOpen] = useState(false);

  function changeRole(nextRole: AdminRole) {
    setRole(nextRole);
    const activeItem = NAV_ITEMS.find((i) => i.id === view);
    if (activeItem && !activeItem.roles.includes(nextRole)) {
      setView("overview");
    }
  }

  function go(next: AdminViewId) {
    const item = NAV_ITEMS.find((i) => i.id === next);
    if (item && !item.roles.includes(role)) {
      setView("overview");
    } else {
      setView(next);
    }
    setSbOpen(false);
    window.scrollTo(0, 0);
  }

  return (
    <div className="ja-admin-preview">
      <div className="shell">
        <header className="topbar">
          <button type="button" className="menu-btn" aria-label="Toggle navigation" onClick={() => setSbOpen((p) => !p)}>
            <span /><span /><span />
          </button>
          <Link className="brand" href="/" title="Back to lawoffice.tech">
            <svg viewBox="0 0 32 32" fill="none" aria-hidden="true">
              <path d="M16 3v22" stroke="#087CFF" strokeWidth="2" />
              <path d="M6 8h20" stroke="#087CFF" strokeWidth="2" />
              <path d="M6 8l-3.5 8a4.5 4.5 0 0 0 9 0L8 8" stroke="#00A8FF" strokeWidth="1.6" fill="none" />
              <path d="M26 8l-3.5 8a4.5 4.5 0 0 0 9 0L28 8" stroke="#00A8FF" strokeWidth="1.6" fill="none" />
              <path d="M11 28h10" stroke="#C9A45C" strokeWidth="2" />
            </svg>
            <span className="brand-word">LawOffice<span>.tech</span></span>
          </Link>
          <span className="admin-tag">ADMIN</span>
          <span className="env-badge">Preview · Demo Data</span>
          <div className="role-wrap">
            <label htmlFor="roleSel">Viewing as</label>
            <select
              className="role-select"
              id="roleSel"
              aria-label="Switch staff role"
              value={role}
              onChange={(e) => changeRole(e.target.value as AdminRole)}
            >
              <option value="admin">Business Admin</option>
              <option value="sales">Sales Rep</option>
              <option value="support">Customer Service Rep</option>
            </select>
            <Link
              className="btn btn-primary btn-sm"
              href={isSignedIn ? "/portal" : "/login"}
            >
              {isSignedIn ? "Live Console" : "Sign In"}
            </Link>
          </div>
        </header>

        <nav className={`sidebar${sbOpen ? " open" : ""}`} aria-label="Admin navigation">
          {NAV_ITEMS.map((item) => {
            if (!item.roles.includes(role)) return null;
            return (
              <React.Fragment key={item.id}>
                {item.section && <div className="nav-sec">{item.section}</div>}
                <button
                  type="button"
                  className={`nav-item${view === item.id ? " active" : ""}`}
                  onClick={() => go(item.id)}
                >
                  {item.label}
                  {item.count && <span className="n">{item.count}</span>}
                </button>
              </React.Fragment>
            );
          })}
          <div className="sidebar-foot">
            Internal operations console. Staff see client matter contents only where their role and the client&apos;s consent allow.{" "}
            <Link href="/privacy">Privacy</Link> · <Link href="/terms">Terms</Link> · <Link href="/">lawoffice.tech</Link>
          </div>
        </nav>

        <main className="main">
          {view === "overview" && (
            <section>
              <div className="view-head">
                <div>
                  <h1 className="view-title">Operations overview.</h1>
                  <p className="view-sub">Viewing as {ROLE_NAMES[role]} · all figures are fictional demo data.</p>
                </div>
              </div>
              <div className="stat-row">
                <div className="stat"><div className="v">1,284</div><div className="l">Total accounts</div><div className="d up">+142 this month</div></div>
                <div className="stat"><div className="v">$48.2K</div><div className="l">Revenue, October (demo)</div><div className="d up">+18% vs Sep</div></div>
                <div className="stat"><div className="v">12</div><div className="l">Open support tickets</div><div className="d down">2 past SLA</div></div>
                <div className="stat"><div className="v">31</div><div className="l">Attorney reviews in progress</div><div className="d up">9 completed this week</div></div>
              </div>
              <div className="grid-2">
                <div className="panel">
                  <div className="panel-head"><span className="panel-title">Needs attention</span></div>
                  <div className="panel-body list">
                    <div className="row"><div className="grow"><div className="t">2 support tickets past SLA</div><div className="s">Oldest: billing question, 3 days</div></div><button type="button" className="btn btn-ghost btn-sm" onClick={() => go("support")}>Open queue</button></div>
                    <div className="row"><div className="grow"><div className="t">4 attorney review requests unassigned 48h+</div><div className="s">No network attorney has accepted yet</div></div>{role === "admin" && <button type="button" className="btn btn-ghost btn-sm" onClick={() => go("network")}>Review network</button>}</div>
                    <div className="row"><div className="grow"><div className="t">3 Guided purchases awaiting jurisdiction check</div><div className="s">Permissibility review before fulfillment</div></div><button type="button" className="btn btn-ghost btn-sm" onClick={() => go("purchases")}>Open</button></div>
                    <div className="row"><div className="grow"><div className="t">New attorney application pending vetting</div><div className="s">Documentation uploaded, not yet reviewed</div></div><span className="chip warn">Pending</span></div>
                  </div>
                </div>
                <div className="panel">
                  <div className="panel-head"><span className="panel-title">Accounts by type</span></div>
                  <div className="panel-body list">
                    <div className="row"><div className="grow"><div className="t">Clients, individual</div></div><span className="num">941</span></div>
                    <div className="row"><div className="grow"><div className="t">Clients, business</div></div><span className="num">214</span></div>
                    <div className="row"><div className="grow"><div className="t">Attorneys (network)</div></div><span className="num">23</span></div>
                    <div className="row"><div className="grow"><div className="t">Staff: admin / sales / support</div></div><span className="num">3 / 4 / 5</span></div>
                    <div className="row"><div className="grow"><div className="t">Plan mix: Access / Guided / Review / Rep</div></div><span className="num">1,061 / 142 / 64 / 17</span></div>
                  </div>
                </div>
              </div>
              <p className="foot-note">Internal preview with fictional demo data. Client matter contents are privileged-sensitive: staff access is role-limited and logged in the audit trail.</p>
            </section>
          )}

          {view === "users" && (
            <section>
              <div className="view-head">
                <div><h1 className="view-title">Users</h1><p className="view-sub">Accounts, types, plans, and status. Actions are limited by your role.</p></div>
                {role === "admin" && <Link className="btn btn-primary" href={isSignedIn ? "/portal" : "/login"}>Manage Live Users</Link>}
              </div>
              <div className="panel"><div className="tbl-wrap"><table>
                <thead><tr><th>User</th><th>Account type</th><th>Plan</th><th>Matters</th><th>Status</th><th>Joined</th></tr></thead>
                <tbody>
                  <tr><td className="wrap"><b>D. User (sample)</b><br /><span style={{ fontSize: 11, color: "var(--dim)" }}>d.user@example.com</span></td><td>Client · individual</td><td><span className="chip ai">Guided</span></td><td className="num">1</td><td><span className="chip ok">Active</span></td><td className="num">Sep 12</td></tr>
                  <tr><td className="wrap"><b>R. Sample LLC</b><br /><span style={{ fontSize: 11, color: "var(--dim)" }}>ops@rsample.example</span></td><td>Client · business</td><td><span className="chip gold">Attorney Review</span></td><td className="num">2</td><td><span className="chip ok">Active</span></td><td className="num">Aug 03</td></tr>
                  <tr><td className="wrap"><b>A. Counsel, Esq. (sample)</b><br /><span style={{ fontSize: 11, color: "var(--dim)" }}>counsel@firm.example</span></td><td>Attorney · network</td><td><span className="chip gold">Pro</span></td><td className="num">5</td><td><span className="chip ok">Verified</span></td><td className="num">Jul 19</td></tr>
                </tbody>
              </table></div></div>
            </section>
          )}

          {view === "roles" && (
            <section>
              <div className="view-head"><div><h1 className="view-title">Roles &amp; Access</h1><p className="view-sub">Account types and what each can see and do. Business Admin only.</p></div></div>
              <div className="panel">
                <div className="panel-head"><span className="panel-title">Permission matrix</span><span className="chip">Demo</span></div>
                <div className="perm-grid tbl-wrap"><table>
                  <thead><tr><th>Capability</th><th>Business Admin</th><th>Sales Rep</th><th>Support Rep</th><th>Attorney</th><th>Client</th></tr></thead>
                  <tbody>
                    <tr><td className="wrap">View account list and metadata</td><td className="perm-yes">yes</td><td className="perm-yes">yes</td><td className="perm-yes">yes</td><td className="perm-no">own clients</td><td className="perm-no">self</td></tr>
                    <tr><td className="wrap">Create / suspend accounts, assign types</td><td className="perm-yes">yes</td><td className="perm-no">no</td><td className="perm-part">suspend only</td><td className="perm-no">no</td><td className="perm-no">no</td></tr>
                    <tr><td className="wrap">Client matter contents (docs, drafts, AI chat)</td><td className="perm-part">consented grant</td><td className="perm-no">never</td><td className="perm-part">consented grant</td><td className="perm-part">engaged matters</td><td className="perm-yes">own</td></tr>
                    <tr><td className="wrap">Audit log</td><td className="perm-yes">yes</td><td className="perm-no">no</td><td className="perm-no">no</td><td className="perm-no">no</td><td className="perm-no">no</td></tr>
                  </tbody>
                </table></div>
              </div>
            </section>
          )}

          {view === "purchases" && (
            <section>
              <div className="view-head"><div><h1 className="view-title">Purchases</h1><p className="view-sub">Orders, plans, and payment events. Fictional demo records.</p></div></div>
              <div className="panel"><div className="tbl-wrap"><table>
                <thead><tr><th>Order</th><th>User</th><th>Item</th><th>Amount</th><th>Status</th><th>Date</th></tr></thead>
                <tbody>
                  <tr><td className="num">#1096</td><td className="wrap"><b>D. User</b></td><td>Guided Support package</td><td className="num">$400.00</td><td><span className="chip ok">Paid</span></td><td className="num">Oct 24</td></tr>
                  <tr><td className="num">#1095</td><td className="wrap"><b>R. Sample LLC</b></td><td>Attorney Review · documents</td><td className="num">$1,200.00</td><td><span className="chip warn">Jurisdiction check</span></td><td className="num">Oct 24</td></tr>
                  <tr><td className="num">#1093</td><td className="wrap"><b>T. Example</b></td><td>Guided Support package</td><td className="num">$350.00</td><td><span className="chip bad">Refunded</span></td><td className="num">Oct 21</td></tr>
                </tbody>
              </table></div></div>
            </section>
          )}

          {view === "sales" && (
            <section>
              <div className="view-head"><div><h1 className="view-title">Sales Pipeline</h1><p className="view-sub">Leads and upgrades. Reps see metadata and plan interest, never matter contents.</p></div></div>
              <div className="pipe">
                <div className="pipe-col"><h4>New <span>6</span></h4><div className="pipe-card"><div className="t">Small business, 3-matter inquiry</div><div className="s">Source: pricing page · today</div></div></div>
                <div className="pipe-col"><h4>Qualified <span>5</span></h4><div className="pipe-card"><div className="t">Contractor dispute, Guided fit</div><div className="s">Call booked Oct 28</div></div></div>
                <div className="pipe-col"><h4>Proposal <span>4</span></h4><div className="pipe-card"><div className="t">Regional firm, Pro annual</div><div className="s">$4.8K/yr proposed (demo)</div></div></div>
                <div className="pipe-col"><h4>Won, Oct <span>3</span></h4><div className="pipe-card"><div className="t">K. Demo LLC, Review tier</div><div className="s">$1,000 · Oct 23</div></div></div>
              </div>
            </section>
          )}

          {view === "support" && (
            <section>
              <div className="view-head"><div><h1 className="view-title">Support</h1><p className="view-sub">Tickets and customer service history. Fictional demo queue.</p></div></div>
              <div className="panel"><div className="tbl-wrap"><table>
                <thead><tr><th>Ticket</th><th>User</th><th>Subject</th><th>Type</th><th>Status</th><th>Age</th></tr></thead>
                <tbody>
                  <tr><td className="num">#881</td><td className="wrap"><b>T. Example</b></td><td className="wrap">Refund request: changed my mind on Guided</td><td>Billing</td><td><span className="chip bad">Past SLA</span></td><td className="num">3d</td></tr>
                  <tr><td className="num">#884</td><td className="wrap"><b>P. Demo</b></td><td className="wrap">Can&apos;t upload photos from phone</td><td>Technical</td><td><span className="chip warn">In progress</span></td><td className="num">1d</td></tr>
                </tbody>
              </table></div></div>
            </section>
          )}

          {view === "network" && (
            <section>
              <div className="view-head"><div><h1 className="view-title">Attorney Network</h1><p className="view-sub">Roster, vetting pipeline, and assignment health. Admin only.</p></div></div>
              <div className="panel"><div className="tbl-wrap"><table>
                <thead><tr><th>Attorney</th><th>Jurisdictions</th><th>Practice areas</th><th>Vetting</th><th>Active matters</th><th>Avg response</th></tr></thead>
                <tbody>
                  <tr><td className="wrap"><b>A. Counsel, Esq. (sample)</b></td><td>Sample State</td><td>Contracts, business</td><td><span className="chip ok">Documented</span></td><td className="num">5</td><td className="num">6h</td></tr>
                  <tr><td className="wrap"><b>B. Advocate, Esq. (sample)</b></td><td>Sample State +1</td><td>Landlord / tenant</td><td><span className="chip ok">Documented</span></td><td className="num">3</td><td className="num">12h</td></tr>
                </tbody>
              </table></div></div>
            </section>
          )}

          {view === "audit" && (
            <section>
              <div className="view-head">
                <div><h1 className="view-title">Audit Log</h1><p className="view-sub">Every sensitive action, who did it, and when. Admin only, append-only.</p></div>
                <Link className="btn btn-ghost" href={isSignedIn ? "/portal" : "/login"}>View Live Audit Log</Link>
              </div>
              <div className="panel"><div className="panel-body list">
                <div className="row"><div className="avatar">JS</div><div className="grow"><div className="t">Support grant opened: ticket #884, photo-upload debug</div><div className="s">J. Staffer · client-consented · scope: upload logs only · today 14:02</div></div><span className="chip warn">Matter-adjacent</span></div>
                <div className="row"><div className="avatar">AD</div><div className="grow"><div className="t">Account type changed: counsel@firm.example to Attorney · network</div><div className="s">Admin demo · vetting documentation verified · Jul 19 11:15</div></div><span className="chip gold">Role change</span></div>
              </div></div>
            </section>
          )}
        </main>
      </div>
    </div>
  );
}
