"use client";

import React, { useRef, useState } from "react";
import Link from "next/link";
import type { UserAccount } from "@/lib/domain/types";
import { uploadMatterFiles } from "@/lib/client/upload-files";
import "./start.css";

interface StartIntakeFunnelProps {
  initialUser: UserAccount | null;
}

interface AttachedFileItem {
  file: File;
  relativePath: string;
}

const TOTAL_STEPS = 10;

const STATES = [
  "Arizona",
  "California",
  "Colorado",
  "Florida",
  "Georgia",
  "Illinois",
  "Maine",
  "Massachusetts",
  "Nevada",
  "New Jersey",
  "New York",
  "North Carolina",
  "Ohio",
  "Pennsylvania",
  "Texas",
  "Virginia",
  "Washington",
  "Other US state or territory",
];

function fmtSize(n: number): string {
  if (!n && n !== 0) return "";
  if (n < 1024) return `${n} B`;
  if (n < 1048576) return `${Math.round(n / 1024)} KB`;
  return `${(n / 1048576).toFixed(1)} MB`;
}

function kindOf(t: string, name: string): string {
  if (t.startsWith("image")) return "IMG";
  if (t.includes("pdf") || /\.pdf$/i.test(name)) return "PDF";
  return "DOC";
}

export function StartIntakeFunnel({ initialUser }: StartIntakeFunnelProps) {
  const [user, setUser] = useState<UserAccount | null>(initialUser);
  const [step, setStep] = useState(0);

  // Step 0 acknowledgments
  const [ack1, setAck1] = useState(false);
  const [ack2, setAck2] = useState(false);
  const [ack3, setAck3] = useState(false);

  // Steps 1-6 answers
  const [issue, setIssue] = useState("");
  const [stateVal, setStateVal] = useState("");
  const [who, setWho] = useState("");
  const [represented, setRepresented] = useState("");
  const [lawsuit, setLawsuit] = useState("");
  const [deadlines, setDeadlines] = useState("");
  const [deadlineDate, setDeadlineDate] = useState("");
  const [deadlineNote, setDeadlineNote] = useState("");

  // Step 7 files
  const [files, setFiles] = useState<AttachedFileItem[]>([]);
  const [dragOver, setDragOver] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Step 8 narrative
  const [opposingParty, setOpposingParty] = useState("");
  const [story, setStory] = useState("");

  // Step 9 auth
  const [authMode, setAuthMode] = useState<"register" | "login">("register");
  const [accName, setAccName] = useState("");
  const [accOrg, setAccOrg] = useState("");
  const [accEmail, setAccEmail] = useState("");
  const [accPass, setAccPass] = useState("");
  const [accPass2, setAccPass2] = useState("");

  // Submission
  const [submitting, setSubmitting] = useState(false);
  const [statusLabel, setStatusLabel] = useState("");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [createdMatterId, setCreatedMatterId] = useState<string | null>(null);
  const [uploadedCount, setUploadedCount] = useState(0);

  const pct = Math.min(100, Math.round((step / TOTAL_STEPS) * 100));

  const okLen = accPass.length >= 8;
  const okMix = /[A-Za-z]/.test(accPass) && /[0-9]/.test(accPass);
  const okCase = /[a-z]/.test(accPass) && /[A-Z]/.test(accPass);
  const passMatch = Boolean(accPass && accPass === accPass2);
  const registerReady =
    accName.trim().length >= 2 &&
    accEmail.trim().includes("@") &&
    okLen &&
    okMix &&
    okCase &&
    passMatch;
  const loginReady = accEmail.trim().includes("@") && accPass.length > 0;

  function addFileList(list: FileList | null) {
    if (!list) return;
    const incoming = Array.from(list).map((f) => ({
      file: f,
      relativePath:
        (f as File & { webkitRelativePath?: string }).webkitRelativePath ||
        f.name,
    }));
    setFiles((prev) => {
      const seen = new Set(prev.map((x) => `${x.relativePath}:${x.file.size}`));
      const next = [...prev];
      for (const item of incoming) {
        const key = `${item.relativePath}:${item.file.size}`;
        if (!seen.has(key)) {
          seen.add(key);
          next.push(item);
        }
      }
      return next;
    });
  }

  function openPicker(accept: string, capture?: string) {
    const input = fileInputRef.current;
    if (!input) return;
    input.accept = accept;
    if (capture) {
      input.setAttribute("capture", capture);
    } else {
      input.removeAttribute("capture");
    }
    input.click();
  }

  async function handleFinish() {
    setErrorMsg(null);
    setSubmitting(true);
    try {
      let activeUser = user;

      // 1. Authenticate or create account if needed
      if (!activeUser) {
        setStatusLabel(
          authMode === "register"
            ? "Creating your secure account..."
            : "Signing in to your account..."
        );
        const authEndpoint =
          authMode === "register" ? "/api/auth/register" : "/api/auth/login";
        const authPayload =
          authMode === "register"
            ? {
                email: accEmail.trim(),
                fullName: accName.trim(),
                password: accPass,
                organization: accOrg.trim() || undefined,
              }
            : {
                email: accEmail.trim(),
                password: accPass,
              };

        const authRes = await fetch(authEndpoint, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(authPayload),
        });
        const authData = (await authRes.json().catch(() => ({}))) as {
          user?: UserAccount;
          error?: string;
        };
        if (!authRes.ok || !authData.user) {
          setErrorMsg(
            authData.error || `Authentication failed (HTTP ${authRes.status}).`
          );
          return;
        }
        activeUser = authData.user;
        setUser(activeUser);
      }

      // 2. Create real matter record
      setStatusLabel("Creating your private matter workspace...");
      const structuredContext = [
        `Issue type: ${issue || "General dispute"}`,
        `Jurisdiction: ${stateVal || "Not specified"}`,
        `Party type: ${who || "Individual"}`,
        `Currently represented: ${represented || "Not specified"}`,
        `Lawsuit already filed: ${lawsuit || "Not specified"}`,
        `Upcoming deadlines: ${deadlines || "Not specified"}${
          deadlineDate ? ` (${deadlineDate})` : ""
        }`,
      ].join(" · ");

      const fullSummary = `${story.trim()}\n\n[Intake Details] ${structuredContext}`;
      const matterRes = await fetch("/api/matters", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          intakeFor: "self",
          clientName: activeUser.organization || activeUser.fullName,
          clientEmail: activeUser.email,
          opposingParty: opposingParty.trim() || undefined,
          jurisdiction: stateVal || "To be determined",
          disputeType: issue || "Contract or business dispute",
          hardDeadlineDate: deadlineDate || undefined,
          hardDeadlineReason:
            deadlines === "Yes"
              ? deadlineNote.trim() || "Upcoming deadline flagged during guided intake"
              : undefined,
          clientSummary: fullSummary,
          engagementAcknowledged: true,
        }),
      });
      const matterData = (await matterRes.json().catch(() => ({}))) as {
        matter?: { id: string };
        error?: string;
      };
      if (!matterRes.ok || !matterData.matter?.id) {
        setErrorMsg(
          matterData.error || `Could not create matter (HTTP ${matterRes.status}).`
        );
        return;
      }

      const matterId = matterData.matter.id;
      setCreatedMatterId(matterId);

      // 3. Upload attached documents & trigger AI/deterministic processing
      if (files.length > 0) {
        setStatusLabel(
          `Archiving ${files.length} document${files.length === 1 ? "" : "s"} and starting analysis...`
        );
        const uploadRes = await uploadMatterFiles(matterId, files, (label) =>
          setStatusLabel(label)
        );
        if (!uploadRes.ok) {
          const uploadErr = (await uploadRes.json().catch(() => ({}))) as {
            error?: string;
          };
          setErrorMsg(
            uploadErr.error ||
              "Your workspace was created, but uploading documents failed. You can upload them inside the portal."
          );
          setUploadedCount(0);
          setStep(TOTAL_STEPS);
          return;
        }
        setUploadedCount(files.length);
      }

      setStep(TOTAL_STEPS);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Network error.");
    } finally {
      setSubmitting(false);
      setStatusLabel("");
    }
  }

  return (
    <div className="ja-start">
      <header className="top">
        <Link className="brand" href="/">
          <svg viewBox="0 0 32 32" fill="none" aria-hidden="true">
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
          <span className="brand-word">
            LawOffice<span>.tech</span>
          </span>
        </Link>
        <div className="top-actions">
          <Link className="top-exit" href={user ? "/portal" : "/login"}>
            {user ? "My Workspace" : "Sign In"}
          </Link>
          <Link className="top-exit" href="/">
            Back to site
          </Link>
        </div>
      </header>

      <div className="wiz">
        <div className="progress">
          <div className="bar">
            <i style={{ width: `${pct}%` }} />
          </div>
          <span className="n">
            {step >= TOTAL_STEPS ? "100% complete" : `${pct}% complete`}
          </span>
        </div>

        {/* STEP 0: Disclosures */}
        {step === 0 && (
          <section className="step">
            <div className="kicker">Before we begin</div>
            <h1>A few things you should know.</h1>
            <p className="sub">
              lawoffice.tech provides technology and legal-information tools.
              Acknowledge each item to continue.
            </p>
            <label className="ack">
              <input
                type="checkbox"
                checked={ack1}
                onChange={(e) => setAck1(e.target.checked)}
              />
              <span>
                I understand this is <b>AI-powered self-help technology</b>, not
                a lawyer, and using it does not create an attorney-client
                relationship.
              </span>
            </label>
            <label className="ack">
              <input
                type="checkbox"
                checked={ack2}
                onChange={(e) => setAck2(e.target.checked)}
              />
              <span>
                I understand <b>AI-generated information may contain errors</b>{" "}
                and should be independently verified before reliance or filing.
              </span>
            </label>
            <label className="ack">
              <input
                type="checkbox"
                checked={ack3}
                onChange={(e) => setAck3(e.target.checked)}
              />
              <span>
                I understand attorney services, where available, are provided by{" "}
                <b>independent licensed attorneys</b> under separate engagement
                terms, and availability varies by jurisdiction.
              </span>
            </label>
            <div className="nav-row">
              <button
                type="button"
                className={`btn btn-primary${
                  ack1 && ack2 && ack3 ? "" : " off"
                }`}
                disabled={!(ack1 && ack2 && ack3)}
                onClick={() => setStep(1)}
              >
                I understand, continue
              </button>
            </div>
          </section>
        )}

        {/* STEP 1: Issue type */}
        {step === 1 && (
          <section className="step">
            <div className="kicker">Step 1 · Your situation</div>
            <h1>What type of legal issue are you dealing with?</h1>
            <div className="opts two">
              {[
                {
                  v: "Contract or business dispute",
                  s: "Vendors, customers, partners, agreements",
                },
                {
                  v: "Landlord / tenant",
                  s: "Leases, deposits, repairs, eviction",
                },
                { v: "Employment", s: "Wages, termination, workplace issues" },
                {
                  v: "Debt or collections",
                  s: "Money owed to you or claimed from you",
                },
                { v: "Civil lawsuit", s: "You are suing or being sued" },
                {
                  v: "Something else",
                  s: "We'll help you organize it either way",
                },
              ].map((opt) => (
                <button
                  key={opt.v}
                  type="button"
                  className={`opt${issue === opt.v ? " sel" : ""}`}
                  onClick={() => setIssue(opt.v)}
                >
                  <div className="t">{opt.v}</div>
                  <div className="s">{opt.s}</div>
                </button>
              ))}
            </div>
            <div className="nav-row">
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() => setStep(0)}
              >
                Back
              </button>
              <button
                type="button"
                className={`btn btn-primary${issue ? "" : " off"}`}
                disabled={!issue}
                onClick={() => setStep(2)}
              >
                Continue
              </button>
            </div>
          </section>
        )}

        {/* STEP 2: Location */}
        {step === 2 && (
          <section className="step">
            <div className="kicker">Step 2 · Location</div>
            <h1>Where are you located?</h1>
            <p className="sub">
              Feature and service availability varies by jurisdiction.
            </p>
            <div className="field">
              <label htmlFor="state">State / territory</label>
              <select
                id="state"
                value={stateVal}
                onChange={(e) => setStateVal(e.target.value)}
              >
                <option value="">Select your state...</option>
                {STATES.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </div>
            <div className="nav-row">
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() => setStep(1)}
              >
                Back
              </button>
              <button
                type="button"
                className={`btn btn-primary${stateVal ? "" : " off"}`}
                disabled={!stateVal}
                onClick={() => setStep(3)}
              >
                Continue
              </button>
            </div>
          </section>
        )}

        {/* STEP 3: Individual or business */}
        {step === 3 && (
          <section className="step">
            <div className="kicker">Step 3 · Who this is for</div>
            <h1>Are you an individual or a business?</h1>
            <div className="opts two">
              {[
                { v: "Individual", s: "This matter is personal" },
                { v: "Business", s: "This matter involves my company" },
              ].map((opt) => (
                <button
                  key={opt.v}
                  type="button"
                  className={`opt${who === opt.v ? " sel" : ""}`}
                  onClick={() => setWho(opt.v)}
                >
                  <div className="t">{opt.v}</div>
                  <div className="s">{opt.s}</div>
                </button>
              ))}
            </div>
            <div className="nav-row">
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() => setStep(2)}
              >
                Back
              </button>
              <button
                type="button"
                className={`btn btn-primary${who ? "" : " off"}`}
                disabled={!who}
                onClick={() => setStep(4)}
              >
                Continue
              </button>
            </div>
          </section>
        )}

        {/* STEP 4: Represented */}
        {step === 4 && (
          <section className="step">
            <div className="kicker">Step 4 · Representation</div>
            <h1>Are you currently represented by an attorney?</h1>
            <p className="sub">
              If you are, lawoffice.tech helps you arrive organized and make
              their time count.
            </p>
            <div className="opts two">
              {[
                { v: "No", s: "I'm handling this myself for now" },
                { v: "Yes", s: "I have an attorney on this matter" },
              ].map((opt) => (
                <button
                  key={opt.v}
                  type="button"
                  className={`opt${represented === opt.v ? " sel" : ""}`}
                  onClick={() => setRepresented(opt.v)}
                >
                  <div className="t">{opt.v}</div>
                  <div className="s">{opt.s}</div>
                </button>
              ))}
            </div>
            <div className="nav-row">
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() => setStep(3)}
              >
                Back
              </button>
              <button
                type="button"
                className={`btn btn-primary${represented ? "" : " off"}`}
                disabled={!represented}
                onClick={() => setStep(5)}
              >
                Continue
              </button>
            </div>
          </section>
        )}

        {/* STEP 5: Lawsuit filed */}
        {step === 5 && (
          <section className="step">
            <div className="kicker">Step 5 · Court status</div>
            <h1>Has a lawsuit already been filed?</h1>
            <div className="opts two">
              {[
                { v: "No", s: "Nothing filed yet" },
                { v: "Yes", s: "A case is already in court" },
                { v: "Not sure", s: "We'll help you find out" },
              ].map((opt) => (
                <button
                  key={opt.v}
                  type="button"
                  className={`opt${lawsuit === opt.v ? " sel" : ""}`}
                  onClick={() => setLawsuit(opt.v)}
                >
                  <div className="t">{opt.v}</div>
                  <div className="s">{opt.s}</div>
                </button>
              ))}
            </div>
            <div className="nav-row">
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() => setStep(4)}
              >
                Back
              </button>
              <button
                type="button"
                className={`btn btn-primary${lawsuit ? "" : " off"}`}
                disabled={!lawsuit}
                onClick={() => setStep(6)}
              >
                Continue
              </button>
            </div>
          </section>
        )}

        {/* STEP 6: Deadlines */}
        {step === 6 && (
          <section className="step">
            <div className="kicker">Step 6 · Timing</div>
            <h1>Are there upcoming deadlines?</h1>
            <p className="sub">
              Court dates, response windows, notice periods, anything with a
              date attached.
            </p>
            <div className="opts two">
              {[
                { v: "Yes", s: "Something is coming up" },
                { v: "No", s: "Nothing dated that I know of" },
                { v: "Not sure", s: "Flag it for review" },
              ].map((opt) => (
                <button
                  key={opt.v}
                  type="button"
                  className={`opt${deadlines === opt.v ? " sel" : ""}`}
                  onClick={() => setDeadlines(opt.v)}
                >
                  <div className="t">{opt.v}</div>
                  <div className="s">{opt.s}</div>
                </button>
              ))}
            </div>
            {deadlines === "Yes" && (
              <div className="field">
                <label htmlFor="deadlineDate">
                  Next deadline date &amp; reason (optional)
                </label>
                <div style={{ display: "grid", gap: 10 }}>
                  <input
                    id="deadlineDate"
                    type="date"
                    value={deadlineDate}
                    onChange={(e) => setDeadlineDate(e.target.value)}
                  />
                  <input
                    type="text"
                    placeholder="e.g. Response due, hearing, or cure period"
                    value={deadlineNote}
                    onChange={(e) => setDeadlineNote(e.target.value)}
                  />
                </div>
              </div>
            )}
            <div className="nav-row">
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() => setStep(5)}
              >
                Back
              </button>
              <button
                type="button"
                className={`btn btn-primary${deadlines ? "" : " off"}`}
                disabled={!deadlines}
                onClick={() => setStep(7)}
              >
                Continue
              </button>
            </div>
          </section>
        )}

        {/* STEP 7: Upload */}
        {step === 7 && (
          <section className="step">
            <div className="kicker">Step 7 · Documents</div>
            <h1>Upload relevant documents.</h1>
            <p className="sub">
              Contracts, correspondence, pleadings, evidence, photos. You can
              always add more later inside your workspace.
            </p>
            <div
              className={`drop${dragOver ? " over" : ""}`}
              role="button"
              tabIndex={0}
              aria-label="Add documents"
              onClick={() => openPicker("")}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  openPicker("");
                }
              }}
              onDragOver={(e) => {
                e.preventDefault();
                setDragOver(true);
              }}
              onDragEnter={(e) => {
                e.preventDefault();
                setDragOver(true);
              }}
              onDragLeave={(e) => {
                e.preventDefault();
                setDragOver(false);
              }}
              onDrop={(e) => {
                e.preventDefault();
                setDragOver(false);
                addFileList(e.dataTransfer?.files || null);
              }}
            >
              <div className="big">Drop files here</div>
              <div style={{ marginTop: 6 }}>
                or tap anywhere in this box to browse
              </div>
              <div className="chips">
                <button
                  type="button"
                  className="chip"
                  onClick={(e) => {
                    e.stopPropagation();
                    openPicker("image/*", "environment");
                  }}
                >
                  Camera
                </button>
                <button
                  type="button"
                  className="chip"
                  onClick={(e) => {
                    e.stopPropagation();
                    openPicker("image/*");
                  }}
                >
                  Photo library
                </button>
                <button
                  type="button"
                  className="chip"
                  onClick={(e) => {
                    e.stopPropagation();
                    openPicker("");
                  }}
                >
                  Files
                </button>
                <button
                  type="button"
                  className="chip"
                  onClick={(e) => {
                    e.stopPropagation();
                    openPicker("application/pdf,.pdf");
                  }}
                >
                  PDF
                </button>
              </div>
            </div>
            <input
              ref={fileInputRef}
              type="file"
              multiple
              hidden
              onChange={(e) => {
                addFileList(e.target.files);
                e.target.value = "";
              }}
            />
            {files.length > 0 && (
              <div className="file-list">
                {files.map((item, idx) => (
                  <div
                    key={`${item.relativePath}:${item.file.size}:${idx}`}
                    className="file-row"
                  >
                    <div className="file-ic">
                      {kindOf(item.file.type, item.file.name)}
                    </div>
                    <div className="fn">{item.file.name}</div>
                    <div className="fs">{fmtSize(item.file.size)}</div>
                    <button
                      type="button"
                      className="file-rm"
                      aria-label={`Remove ${item.file.name}`}
                      onClick={() =>
                        setFiles((prev) => prev.filter((_, i) => i !== idx))
                      }
                    >
                      &times;
                    </button>
                  </div>
                ))}
              </div>
            )}
            <div className="hint">
              Your documents are archived in your private matter workspace and
              scanned when you finish creating your workspace.
            </div>
            <div className="nav-row">
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() => setStep(6)}
              >
                Back
              </button>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => setStep(8)}
              >
                {files.length > 0
                  ? `Continue with ${files.length} file${
                      files.length === 1 ? "" : "s"
                    }`
                  : "Continue"}
              </button>
              <button
                type="button"
                className="skip"
                onClick={() => setStep(8)}
              >
                Skip for now
              </button>
            </div>
          </section>
        )}

        {/* STEP 8: Narrative */}
        {step === 8 && (
          <section className="step">
            <div className="kicker">Step 8 · Your story</div>
            <h1>Tell us what happened.</h1>
            <p className="sub">
              Plain language is perfect. The AI will help structure parties,
              events, and issues from what you write.
            </p>
            <div className="field">
              <label htmlFor="opposingParty">
                Other side / opposing party (optional)
              </label>
              <input
                id="opposingParty"
                type="text"
                placeholder="e.g. Northline Supply Co. or leave blank to detect from documents"
                value={opposingParty}
                onChange={(e) => setOpposingParty(e.target.value)}
              />
            </div>
            <div className="field">
              <label htmlFor="story">What happened, in your own words</label>
              <textarea
                id="story"
                placeholder="Start anywhere. Who is involved, what went wrong, what you want to happen..."
                value={story}
                onChange={(e) => setStory(e.target.value)}
              />
              <div className="hint">
                Saved directly to your private matter workspace when you finish.
              </div>
            </div>
            <div className="nav-row">
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() => setStep(7)}
              >
                Back
              </button>
              <button
                type="button"
                className={`btn btn-primary${
                  story.trim().length >= 10 ? "" : " off"
                }`}
                disabled={story.trim().length < 10}
                onClick={() => setStep(9)}
              >
                Continue
              </button>
            </div>
          </section>
        )}

        {/* STEP 9: Account */}
        {step === 9 && (
          <section className="step">
            <div className="kicker">Step 9 · Your account</div>
            {user ? (
              <>
                <h1>Confirm your workspace.</h1>
                <p className="sub">
                  You&apos;re signed in as <b>{user.fullName}</b> ({user.email}
                  ). Ready to create your private matter workspace?
                </p>
              </>
            ) : (
              <>
                <h1>
                  {authMode === "register"
                    ? "Create your account."
                    : "Sign in to your account."}
                </h1>
                <p className="sub">
                  Your matter workspace is private to you, backed by secure
                  matter-scoped access control.
                </p>

                <div className="auth-switch" role="tablist">
                  <button
                    type="button"
                    role="tab"
                    aria-selected={authMode === "register"}
                    className={`auth-tab${
                      authMode === "register" ? " active" : ""
                    }`}
                    onClick={() => {
                      setAuthMode("register");
                      setErrorMsg(null);
                    }}
                  >
                    Create Account
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={authMode === "login"}
                    className={`auth-tab${authMode === "login" ? " active" : ""}`}
                    onClick={() => {
                      setAuthMode("login");
                      setErrorMsg(null);
                    }}
                  >
                    Sign In
                  </button>
                </div>

                {authMode === "register" && (
                  <>
                    <div className="field">
                      <label htmlFor="accName">Name</label>
                      <input
                        id="accName"
                        type="text"
                        placeholder="Your name"
                        autoComplete="name"
                        value={accName}
                        onChange={(e) => setAccName(e.target.value)}
                      />
                    </div>
                    {who === "Business" && (
                      <div className="field">
                        <label htmlFor="accOrg">
                          Company / Organization (optional)
                        </label>
                        <input
                          id="accOrg"
                          type="text"
                          placeholder="e.g. Acme LLC"
                          value={accOrg}
                          onChange={(e) => setAccOrg(e.target.value)}
                        />
                      </div>
                    )}
                  </>
                )}

                <div className="field">
                  <label htmlFor="accEmail">Email</label>
                  <input
                    id="accEmail"
                    type="email"
                    placeholder="you@example.com"
                    autoComplete="email"
                    value={accEmail}
                    onChange={(e) => setAccEmail(e.target.value)}
                  />
                </div>
                <div className="field">
                  <label htmlFor="accPass">Password</label>
                  <input
                    id="accPass"
                    type="password"
                    placeholder={
                      authMode === "register"
                        ? "At least 8 characters"
                        : "Your password"
                    }
                    autoComplete={
                      authMode === "register"
                        ? "new-password"
                        : "current-password"
                    }
                    value={accPass}
                    onChange={(e) => setAccPass(e.target.value)}
                  />
                </div>

                {authMode === "register" && (
                  <>
                    <div className="req-list">
                      <span className={`req${okLen ? " met" : ""}`}>
                        8+ characters
                      </span>
                      <span className={`req${okMix ? " met" : ""}`}>
                        letters and numbers
                      </span>
                      <span className={`req${okCase ? " met" : ""}`}>
                        upper and lower case
                      </span>
                    </div>
                    <div className="field">
                      <label htmlFor="accPass2">Confirm password</label>
                      <input
                        id="accPass2"
                        type="password"
                        placeholder="Repeat your password"
                        autoComplete="new-password"
                        value={accPass2}
                        onChange={(e) => setAccPass2(e.target.value)}
                      />
                    </div>
                    {accPass2 && !passMatch && (
                      <div className="hint">Passwords don&apos;t match yet.</div>
                    )}
                  </>
                )}
              </>
            )}

            {errorMsg && <div className="err-box">{errorMsg}</div>}

            <div className="nav-row">
              <button
                type="button"
                className="btn btn-ghost"
                disabled={submitting}
                onClick={() => setStep(8)}
              >
                Back
              </button>
              <button
                type="button"
                className={`btn btn-primary${
                  submitting ||
                  (!user &&
                    (authMode === "register" ? !registerReady : !loginReady))
                    ? " off"
                    : ""
                }`}
                disabled={
                  submitting ||
                  (!user &&
                    (authMode === "register" ? !registerReady : !loginReady))
                }
                onClick={() => void handleFinish()}
              >
                {submitting
                  ? statusLabel || "Creating workspace..."
                  : user
                  ? "Create my matter workspace"
                  : authMode === "register"
                  ? "Create account & workspace"
                  : "Sign in & create workspace"}
              </button>
            </div>
          </section>
        )}

        {/* STEP 10: Done */}
        {step === TOTAL_STEPS && (
          <section className="step">
            <div className="kicker">Workspace created</div>
            <h1>Your case has a home now.</h1>
            <div className="done-card">
              <div className="m">
                {issue || "New matter"}
                {stateVal ? ` · ${stateVal}` : ""}
              </div>
              <div className="list">
                <div>Secure matter workspace created</div>
                <div>Intake answers saved to your case memory</div>
                <div>AI organization queued: parties, events, issues</div>
                {uploadedCount > 0 && (
                  <div>
                    {uploadedCount} document{uploadedCount === 1 ? "" : "s"}{" "}
                    archived &amp; queued for AI extraction
                  </div>
                )}
                <div>
                  {deadlines === "Yes"
                    ? "Deadline review flagged as urgent"
                    : "Deadline review queued"}
                </div>
              </div>
            </div>
            {errorMsg && <div className="err-box">{errorMsg}</div>}
            <div className="nav-row">
              <Link
                className="btn btn-primary"
                href={
                  createdMatterId
                    ? `/portal?matter=${encodeURIComponent(createdMatterId)}`
                    : "/portal"
                }
              >
                Open my workspace
              </Link>
              <Link className="btn btn-ghost" href="/">
                Back to site
              </Link>
            </div>
          </section>
        )}

        <p className="preview-note">
          Technology and legal-information tools, not legal advice and not a law
          firm. AI-generated material should be independently verified. Attorney
          services, where offered, come from independent licensed attorneys
          under separate engagement terms. Read our{" "}
          <Link href="/terms" style={{ color: "var(--cyan)", textDecoration: "underline" }}>
            Terms &amp; Conditions
          </Link>{" "}
          and{" "}
          <Link href="/privacy" style={{ color: "var(--cyan)", textDecoration: "underline" }}>
            Privacy Policy
          </Link>
          .
        </p>
      </div>
    </div>
  );
}
