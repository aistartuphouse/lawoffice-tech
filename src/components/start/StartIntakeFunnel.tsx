"use client";

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Camera, Check, FileText, FileUp, Images, Loader2, X } from "lucide-react";
import { FileTypeIcon } from "@/components/client/UploadTray";
import { DrawnCheck, Seal } from "@/components/ui/Brand";
import { BrandMark } from "@/components/ui/PortalPrimitives";
import type { UserAccount } from "@/lib/domain/types";
import { fromFileList } from "@/lib/client/dropped-files";
import { useFileDrop } from "@/lib/client/use-file-drop";
import { uploadMatterFiles, type ClientUploadItem } from "@/lib/client/upload-files";
import "./start.css";

interface StartIntakeFunnelProps {
  initialUser: UserAccount | null;
}

/** The last page, after the nine questions. */
const TOTAL_STEPS = 10;
const QUESTIONS = TOTAL_STEPS - 1;

interface Choice {
  v: string;
  s: string;
}

const ISSUES: Choice[] = [
  { v: "Contract or business dispute", s: "Vendors, customers, partners, agreements" },
  { v: "Landlord / tenant", s: "Leases, deposits, repairs, eviction" },
  { v: "Employment", s: "Wages, termination, workplace issues" },
  { v: "Debt or collections", s: "Money owed to you or claimed from you" },
  { v: "Civil lawsuit", s: "You are suing or being sued" },
  { v: "Something else", s: "We'll help you organize it either way" },
];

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

/** One answer out of a few, as large buttons. */
function Choices({
  label,
  options,
  value,
  onChoose,
}: {
  label: string;
  options: Choice[];
  value: string;
  onChoose: (value: string) => void;
}) {
  return (
    <div className="opts two" role="group" aria-label={label}>
      {options.map((opt) => (
        <button
          key={opt.v}
          type="button"
          className="opt"
          aria-pressed={value === opt.v}
          onClick={() => onChoose(opt.v)}
        >
          <span className="t">{opt.v}</span>
          <span className="s">{opt.s}</span>
          <Check className="tick" aria-hidden="true" />
        </button>
      ))}
    </div>
  );
}

function StepNav({
  onBack,
  onNext,
  ready = true,
  label = "Continue",
  children,
}: {
  onBack?: () => void;
  onNext: () => void;
  ready?: boolean;
  label?: string;
  children?: React.ReactNode;
}) {
  return (
    <div className="nav-row">
      {onBack && (
        <button type="button" className="btn btn-ghost" onClick={onBack}>
          Back
        </button>
      )}
      <button type="button" className="btn btn-primary" disabled={!ready} onClick={onNext}>
        {label}
      </button>
      {children}
    </div>
  );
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
  const [files, setFiles] = useState<ClientUploadItem[]>([]);
  const [repeats, setRepeats] = useState(0);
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

  // Each page starts at its top, with its question read out.
  const pageRef = useRef<HTMLDivElement>(null);
  const firstPage = useRef(true);
  useEffect(() => {
    if (firstPage.current) {
      firstPage.current = false;
      return;
    }
    window.scrollTo({ top: 0, behavior: "instant" });
    const heading = pageRef.current?.querySelector("h1");
    heading?.setAttribute("tabindex", "-1");
    heading?.focus({ preventScroll: true });
  }, [step]);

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

  function addFiles(incoming: ClientUploadItem[]) {
    if (incoming.length === 0) return;
    const seen = new Set(files.map((x) => `${x.relativePath}:${x.file.size}`));
    const fresh = incoming.filter((item) => {
      const key = `${item.relativePath}:${item.file.size}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
    setRepeats(incoming.length - fresh.length);
    setFiles([...files, ...fresh]);
  }
  const drop = useFileDrop(addFiles);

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
            ? "Creating your account…"
            : "Signing you in…"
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
      setStatusLabel("Creating your private workspace…");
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
          `Uploading ${files.length} document${files.length === 1 ? "" : "s"}…`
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
          <BrandMark className="brand-mark" />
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

      <main className="wiz" ref={pageRef}>
        <div className="progress">
          <div className="bar" aria-hidden="true">
            <i style={{ transform: `scaleX(${pct / 100})` }} />
          </div>
          <span className="n">
            {step === 0
              ? `${QUESTIONS} short steps`
              : step >= TOTAL_STEPS
                ? "All done"
                : `Step ${step} of ${QUESTIONS}`}
          </span>
        </div>

        {/* STEP 0: Disclosures */}
        {step === 0 && (
          <section className="step">
            <div className="kicker">
              {user ? `Welcome back, ${user.fullName.split(" ")[0]}` : "Before we begin"}
            </div>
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
            <StepNav
              onNext={() => setStep(1)}
              ready={ack1 && ack2 && ack3}
              label="I understand, continue"
            />
          </section>
        )}

        {/* STEP 1: Issue type */}
        {step === 1 && (
          <section className="step">
            <div className="kicker">Your situation</div>
            <h1>What type of legal issue are you dealing with?</h1>
            <Choices label="Type of issue" options={ISSUES} value={issue} onChoose={setIssue} />
            <StepNav onBack={() => setStep(0)} onNext={() => setStep(2)} ready={Boolean(issue)} />
          </section>
        )}

        {/* STEP 2: Location */}
        {step === 2 && (
          <section className="step">
            <div className="kicker">Location</div>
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
            <StepNav onBack={() => setStep(1)} onNext={() => setStep(3)} ready={Boolean(stateVal)} />
          </section>
        )}

        {/* STEP 3: Individual or business */}
        {step === 3 && (
          <section className="step">
            <div className="kicker">Who this is for</div>
            <h1>Are you an individual or a business?</h1>
            <Choices
              label="Who this is for"
              options={[
                { v: "Individual", s: "This matter is personal" },
                { v: "Business", s: "This matter involves my company" },
              ]}
              value={who}
              onChoose={setWho}
            />
            <StepNav onBack={() => setStep(2)} onNext={() => setStep(4)} ready={Boolean(who)} />
          </section>
        )}

        {/* STEP 4: Represented */}
        {step === 4 && (
          <section className="step">
            <div className="kicker">Representation</div>
            <h1>Are you currently represented by an attorney?</h1>
            <p className="sub">
              If you are, lawoffice.tech helps you arrive organized and make
              their time count.
            </p>
            <Choices
              label="Represented by an attorney"
              options={[
                { v: "No", s: "I'm handling this myself for now" },
                { v: "Yes", s: "I have an attorney on this matter" },
              ]}
              value={represented}
              onChoose={setRepresented}
            />
            <StepNav onBack={() => setStep(3)} onNext={() => setStep(5)} ready={Boolean(represented)} />
          </section>
        )}

        {/* STEP 5: Lawsuit filed */}
        {step === 5 && (
          <section className="step">
            <div className="kicker">Court status</div>
            <h1>Has a lawsuit already been filed?</h1>
            <Choices
              label="Lawsuit filed"
              options={[
                { v: "No", s: "Nothing filed yet" },
                { v: "Yes", s: "A case is already in court" },
                { v: "Not sure", s: "We'll help you find out" },
              ]}
              value={lawsuit}
              onChoose={setLawsuit}
            />
            <StepNav onBack={() => setStep(4)} onNext={() => setStep(6)} ready={Boolean(lawsuit)} />
          </section>
        )}

        {/* STEP 6: Deadlines */}
        {step === 6 && (
          <section className="step">
            <div className="kicker">Timing</div>
            <h1>Are there upcoming deadlines?</h1>
            <p className="sub">
              Court dates, response windows, notice periods, anything with a
              date attached.
            </p>
            <Choices
              label="Upcoming deadlines"
              options={[
                { v: "Yes", s: "Something is coming up" },
                { v: "No", s: "Nothing dated that I know of" },
                { v: "Not sure", s: "Flag it for review" },
              ]}
              value={deadlines}
              onChoose={setDeadlines}
            />
            {deadlines === "Yes" && (
              <div className="field pair">
                <div>
                  <label htmlFor="deadlineDate">Next deadline (optional)</label>
                  <input
                    id="deadlineDate"
                    type="date"
                    value={deadlineDate}
                    onChange={(e) => setDeadlineDate(e.target.value)}
                  />
                </div>
                <div>
                  <label htmlFor="deadlineNote">What it is for (optional)</label>
                  <input
                    id="deadlineNote"
                    type="text"
                    placeholder="e.g. Response due, hearing, or cure period"
                    value={deadlineNote}
                    onChange={(e) => setDeadlineNote(e.target.value)}
                  />
                </div>
              </div>
            )}
            <StepNav onBack={() => setStep(5)} onNext={() => setStep(7)} ready={Boolean(deadlines)} />
          </section>
        )}

        {/* STEP 7: Upload */}
        {step === 7 && (
          <section className="step">
            <div className="kicker">Documents</div>
            <h1>Upload relevant documents.</h1>
            <p className="sub">
              Contracts, correspondence, pleadings, evidence, photos. You can
              always add more later inside your workspace.
            </p>
            {/* A click anywhere works too. The buttons are the way in for the keyboard. */}
            <div
              className={`drop${drop.over ? " over" : ""}`}
              onClick={() => openPicker("")}
              {...drop.handlers}
            >
              <FileUp className="drop-ic" aria-hidden="true" />
              <div className="big">{drop.over ? "Drop to add" : "Drop files here"}</div>
              <div>or tap anywhere in this box to browse</div>
              <div className="chips" onClick={(e) => e.stopPropagation()}>
                <button type="button" className="chip" onClick={() => openPicker("image/*", "environment")}>
                  <Camera aria-hidden="true" /> Camera
                </button>
                <button type="button" className="chip" onClick={() => openPicker("image/*")}>
                  <Images aria-hidden="true" /> Photo library
                </button>
                <button type="button" className="chip" onClick={() => openPicker("")}>
                  <FileUp aria-hidden="true" /> Files
                </button>
                <button type="button" className="chip" onClick={() => openPicker("application/pdf,.pdf")}>
                  <FileText aria-hidden="true" /> PDF
                </button>
              </div>
            </div>
            <input
              ref={fileInputRef}
              type="file"
              multiple
              hidden
              onChange={(e) => {
                addFiles(fromFileList(e.target.files));
                e.target.value = "";
              }}
            />
            <p className="hint" role="status">
              {repeats > 0 &&
                `${repeats === 1 ? "1 file was" : `${repeats} files were`} already on your list, so we kept one copy.`}
            </p>
            {files.length > 0 && (
              <div className="file-list">
                {files.map((item, idx) => (
                  <div
                    key={`${item.relativePath}:${item.file.size}:${idx}`}
                    className="file-row"
                  >
                    <FileTypeIcon name={item.file.name} />
                    <div className="fn">{item.file.name}</div>
                    <div className="fs">{fmtSize(item.file.size)}</div>
                    <button
                      type="button"
                      className="file-rm"
                      aria-label={`Remove ${item.file.name}`}
                      onClick={() => {
                        setRepeats(0);
                        setFiles((prev) => prev.filter((_, i) => i !== idx));
                      }}
                    >
                      <X aria-hidden="true" />
                    </button>
                  </div>
                ))}
              </div>
            )}
            <div className="hint">
              Your documents are uploaded to your private workspace, and read,
              when you finish creating it.
            </div>
            <StepNav
              onBack={() => setStep(6)}
              onNext={() => setStep(8)}
              label={
                files.length > 0
                  ? `Continue with ${files.length} file${files.length === 1 ? "" : "s"}`
                  : "Continue"
              }
            >
              {files.length === 0 && (
                <button type="button" className="skip" onClick={() => setStep(8)}>
                  Skip for now
                </button>
              )}
            </StepNav>
          </section>
        )}

        {/* STEP 8: Narrative */}
        {step === 8 && (
          <section className="step">
            <div className="kicker">Your story</div>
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
                {story.trim().length < 10
                  ? "A sentence or two is enough to continue."
                  : "Saved to your private workspace when you finish."}
              </div>
            </div>
            <StepNav
              onBack={() => setStep(7)}
              onNext={() => setStep(9)}
              ready={story.trim().length >= 10}
            />
          </section>
        )}

        {/* STEP 9: Account */}
        {step === 9 && (
          <section className="step">
            <div className="kicker">Your account</div>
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

                <div className="auth-switch">
                  <button
                    type="button"
                    aria-pressed={authMode === "register"}
                    className="auth-tab"
                    onClick={() => {
                      setAuthMode("register");
                      setErrorMsg(null);
                    }}
                  >
                    Create Account
                  </button>
                  <button
                    type="button"
                    aria-pressed={authMode === "login"}
                    className="auth-tab"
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
                      <div className="hint bad" role="status">
                        Passwords don&apos;t match yet.
                      </div>
                    )}
                  </>
                )}
              </>
            )}

            {errorMsg && (
              <div className="err-box" role="alert">
                {errorMsg}
              </div>
            )}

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
                className="btn btn-primary"
                disabled={
                  submitting ||
                  (!user &&
                    (authMode === "register" ? !registerReady : !loginReady))
                }
                onClick={() => void handleFinish()}
              >
                {submitting && <Loader2 className="spin" aria-hidden="true" />}
                {submitting
                  ? statusLabel || "Creating your workspace…"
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
            <div className="done-top">
              <Seal />
              <div>
                <div className="kicker">Workspace created</div>
                <h1>Your case has a home now.</h1>
              </div>
            </div>
            <div className="done-card">
              <div className="m">
                {issue || "New matter"}
                {stateVal ? ` · ${stateVal}` : ""}
              </div>
              <ul>
                <li>
                  <DrawnCheck /> Your private workspace is ready
                </li>
                <li>
                  <DrawnCheck /> Your answers are saved to your case
                </li>
                {uploadedCount > 0 && (
                  <li>
                    <DrawnCheck /> {uploadedCount} document{uploadedCount === 1 ? "" : "s"} uploaded
                  </li>
                )}
              </ul>
              <p>
                Next, AI organizes the parties, events and issues.{" "}
                {deadlines === "Yes"
                  ? "Your deadline is marked urgent for review."
                  : "Deadlines are reviewed too."}
              </p>
            </div>
            {errorMsg && (
              <div className="err-box" role="alert">
                {errorMsg}
              </div>
            )}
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
          lawoffice.tech is not a law firm. By continuing you agree to our{" "}
          <Link href="/legal" style={{ color: "var(--cyan)", textDecoration: "underline" }}>
            Terms &amp; Privacy Policy
          </Link>
          .
        </p>
      </main>
    </div>
  );
}
