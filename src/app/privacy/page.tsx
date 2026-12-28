import type { Metadata } from "next";
import Link from "next/link";
import {
  LegalDocumentShell,
  type LegalSectionLink,
} from "@/components/legal/LegalDocumentShell";

export const metadata: Metadata = {
  title: "Privacy Policy | lawoffice.tech",
  description:
    "How lawoffice.tech collects, processes, stores, and protects your account details, case intake records, and uploaded legal documents.",
};

const EFFECTIVE_DATE = "December 23, 2026";
const LAST_UPDATED = "December 23, 2026";

const SECTIONS: LegalSectionLink[] = [
  { id: "overview", title: "1. Overview & Scope" },
  { id: "information-collected", title: "2. Information We Collect" },
  { id: "how-we-use", title: "3. How We Use Information" },
  { id: "ai-and-providers", title: "4. AI Processing & Infrastructure Providers" },
  { id: "confidentiality-privilege", title: "5. Confidentiality, Access Control & Attorneys" },
  { id: "cookies-sessions", title: "6. Cookies & Session Security" },
  { id: "retention-deletion", title: "7. Data Retention & Deletion" },
  { id: "security-measures", title: "8. Technical & Organizational Security" },
  { id: "privacy-rights", title: "9. Your Privacy Rights & Choices" },
  { id: "children-changes-contact", title: "10. Children, Updates & Contact" },
];

export default function PrivacyPolicyPage() {
  return (
    <LegalDocumentShell
      activeDoc="privacy"
      eyebrow="Privacy Policy"
      title="Your data."
      titleAccent="Protected."
      subtitle="How lawoffice.tech collects, uses, preserves, and safeguards your account information, matter intake details, and uploaded documents."
      effectiveDate={EFFECTIVE_DATE}
      lastUpdated={LAST_UPDATED}
      sections={SECTIONS}
    >
      <section
        id="overview"
        className="rounded-xl border border-sky-400/15 bg-[#061329]/60 p-6 sm:p-7"
      >
        <h2>1. Overview &amp; Scope</h2>
        <p className="mt-3">
          This Privacy Policy explains how <strong>lawoffice.tech</strong>{" "}
          (&ldquo;lawoffice.tech,&rdquo; &ldquo;we,&rdquo; &ldquo;our,&rdquo; or
          &ldquo;us&rdquo;) collects, processes, stores, and shares information
          when you visit our website, complete our guided case intake funnel (
          <code>/start</code>), create an account, or use our authenticated
          client, attorney, and administrative workspaces (<code>/portal</code>),
          document-analysis pipelines, and PDF export features (collectively, the{" "}
          <strong>&ldquo;Platform&rdquo;</strong>).
        </p>
        <p className="mt-3">
          lawoffice.tech is a legal technology and case-preparation platform,
          not a law firm. If you choose to engage an independent licensed
          attorney through our network or share a matter workspace with outside
          counsel, that attorney&apos;s professional obligations and separate
          engagement agreement govern their representation of you.
        </p>
      </section>

      <section
        id="information-collected"
        className="rounded-xl border border-sky-400/15 bg-[#061329]/60 p-6 sm:p-7"
      >
        <h2>2. Information We Collect</h2>
        <p className="mt-3">
          We collect only the information needed to authenticate your account,
          preserve your evidence, run requested case-organization workflows, and
          protect the security of the Platform.
        </p>

        <h3>A. Account &amp; Profile Information</h3>
        <ul>
          <li>
            <strong>Identity &amp; Contact Details:</strong> Full name, email
            address, and optional company or organization name provided when
            registering or updating your profile.
          </li>
          <li>
            <strong>Authentication &amp; Role Metadata:</strong> Salted{" "}
            <code>scrypt</code> password hashes (we never store plaintext
            passwords), account role (<code>client</code>,{" "}
            <code>attorney</code>, <code>staff</code>, or <code>admin</code>),
            account status, and timestamps of account creation and last login.
          </li>
          <li>
            <strong>Profile Preferences:</strong> Optional profile avatar image
            and workspace display preferences (such as default PDF text-layer
            visibility and compact display mode).
          </li>
        </ul>

        <h3>B. Case Intake &amp; Matter Information</h3>
        <ul>
          <li>
            <strong>Matter Metadata:</strong> Matter title, dispute category,
            jurisdiction, claimed amount, client contact details, opposing party
            names and aliases (used for conflict screening), representation
            status, lawsuit status, and flagged deadlines or court dates.
          </li>
          <li>
            <strong>Narratives, Questions &amp; Communications:</strong>{" "}
            Plain-language descriptions of what happened, answers to
            clarification questions, matter Q&amp;A chat messages, deadline
            notes, and generated drafts or case packets.
          </li>
        </ul>

        <h3>C. Uploaded Documents &amp; Evidence Records</h3>
        <ul>
          <li>
            <strong>Files &amp; Folder Trees:</strong> Uploaded documents
            (including PDFs, images, <code>.docx</code>, <code>.eml</code>,{" "}
            <code>.csv</code>, and plain-text files), preserved relative folder
            paths, MIME types, file sizes, and cryptographic SHA-256 hashes for
            deduplication and evidence integrity.
          </li>
          <li>
            <strong>Extracted Analysis Data:</strong> Page-by-page extracted
            text, OCR/readability metadata, email headers, extracted facts,
            source-quote anchors, dispute elements, contradiction alerts,
            suggested next steps, and downloadable Intake Packet or Courtroom
            Binder PDFs.
          </li>
        </ul>

        <h3>D. Security, Session &amp; Operational Telemetry</h3>
        <ul>
          <li>
            <strong>Session &amp; Request Data:</strong> SHA-256 hashed session
            tokens, browser user-agent strings, and IP addresses used for
            per-IP login and registration rate limiting and temporary lockout
            protections against brute-force attempts.
          </li>
          <li>
            <strong>Audit &amp; Timing Logs:</strong> Matter-level activity logs
            (recording uploads, verification decisions, edits, and exports),
            security audit logs (recording authentication failures, access
            denials, role changes, and matter access grants), and workflow stage
            timing metrics.
          </li>
        </ul>
      </section>

      <section
        id="how-we-use"
        className="rounded-xl border border-sky-400/15 bg-[#061329]/60 p-6 sm:p-7"
      >
        <h2>3. How We Use Information</h2>
        <ul>
          <li>
            <strong>Case Organization &amp; Evidence Preservation:</strong> To
            create your private matter workspace, archive untouched original
            files alongside isolated working copies, index pages, build
            chronologies, flag potential contradictions and deadlines, and
            compile exportable PDF packets.
          </li>
          <li>
            <strong>Verification &amp; Collaboration:</strong> To link extracted
            facts back to source files and pages, support client clarification
            workflows, and allow authorized reviewing attorneys to verify facts,
            keep attorney-only strategy notes redacted from client views, and
            prepare legal work product.
          </li>
          <li>
            <strong>Security &amp; Access Isolation:</strong> To enforce
            matter-scoped authorization, block unauthorized cross-matter or
            privilege-escalation requests, detect suspicious authentication
            activity, and maintain an append-only audit trail.
          </li>
          <li>
            <strong>Support &amp; Platform Reliability:</strong> To respond to
            inquiries sent to{" "}
            <a
              href="mailto:hello@lawoffice.tech"
              className="text-[#00A8FF] underline-offset-2 hover:underline"
            >
              hello@lawoffice.tech
            </a>
            , diagnose technical issues (only with appropriate role permissions
            or your consent), and monitor pipeline performance.
          </li>
        </ul>
        <p className="mt-4">
          <strong>No Sale of Personal Data:</strong> We do not sell, rent, or
          trade your personal information or uploaded legal records to data
          brokers, advertisers, or unrelated third parties.
        </p>
      </section>

      <section
        id="ai-and-providers"
        className="rounded-xl border border-sky-400/15 bg-[#061329]/60 p-6 sm:p-7"
      >
        <h2>4. AI Processing &amp; Infrastructure Providers</h2>
        <p className="mt-3">
          Depending on how a lawoffice.tech environment is configured by its
          operator, document extraction, analysis, drafting, and matter Q&amp;A
          may run in one of two ways:
        </p>
        <ul>
          <li>
            <strong>Local Deterministic Mode:</strong> All parsing and analysis
            run entirely on the application server without transmitting document
            contents to any external AI provider.
          </li>
          <li>
            <strong>Configured Third-Party AI Providers:</strong> When live AI
            processing is enabled via server configuration, relevant document
            text, page excerpts, and matter prompts are transmitted securely over
            TLS to the configured model provider—specifically{" "}
            <strong>Google Gemini</strong>, <strong>OpenAI</strong>, or{" "}
            <strong>Anthropic</strong>—solely to generate your requested
            extraction, chronology, contradiction check, draft, or chat response.
          </li>
        </ul>
        <p className="mt-3">
          <strong>Storage &amp; Database Infrastructure:</strong> By default,
          matter records and archived originals reside in the deployment&apos;s
          configured database and file store (local SQLite and local disk in
          self-hosted/local deployments, or configured{" "}
          <strong>PostgreSQL / Google Cloud SQL</strong> and{" "}
          <strong>Google Cloud Storage</strong> infrastructure in cloud
          deployments). Service providers process data only under our
          instructions and applicable security commitments.
        </p>
      </section>

      <section
        id="confidentiality-privilege"
        className="rounded-xl border border-sky-400/15 bg-[#061329]/60 p-6 sm:p-7"
      >
        <h2>5. Confidentiality, Access Control &amp; Attorneys</h2>
        <ul>
          <li>
            <strong>Matter-Scoped Isolation:</strong> Client accounts can access
            only the matters they own or have been explicitly granted access to.
            Cross-matter access attempts are blocked by server-side guards and
            recorded in security audit logs.
          </li>
          <li>
            <strong>Attorney Work-Product Separation:</strong> When an attorney
            reviews a matter, internal strategy plans and attorney-only drafts or
            notes are automatically redacted from client views and client
            exports.
          </li>
          <li>
            <strong>Independent Network Attorneys:</strong> If you request
            attorney review or representation, relevant matter records are
            shared with the reviewing independent attorney only as needed for
            conflict screening, evaluation, and engagement—subject to separate
            written engagement terms and professional responsibility rules.
          </li>
          <li>
            <strong>Legal Disclosures:</strong> We may disclose information only
            if required to comply with a valid legal process (such as a subpoena
            or court order), to prevent fraud or imminent harm, or to protect the
            rights, safety, and security of our users and the Platform.
          </li>
        </ul>
      </section>

      <section
        id="cookies-sessions"
        className="rounded-xl border border-sky-400/15 bg-[#061329]/60 p-6 sm:p-7"
      >
        <h2>6. Cookies &amp; Session Security</h2>
        <p className="mt-3">
          lawoffice.tech uses a strictly necessary authentication cookie (
          <code>ja_session</code>) to keep you signed in securely across page
          requests:
        </p>
        <ul>
          <li>
            <strong>Cookie Attributes:</strong> Configured as{" "}
            <code>HttpOnly</code> (inaccessible to client-side JavaScript),{" "}
            <code>SameSite=Lax</code>, and <code>Secure</code> when served over
            HTTPS.
          </li>
          <li>
            <strong>Session Lifetimes:</strong> Standard user sessions expire
            after 7 days; administrator sessions expire after 8 hours. Signing
            out or changing your password immediately revokes active sessions.
          </li>
          <li>
            <strong>No Ad Tracking Cookies:</strong> We do not use third-party
            advertising trackers, behavioral ad pixels, or cross-site marketing
            cookies.
          </li>
        </ul>
      </section>

      <section
        id="retention-deletion"
        className="rounded-xl border border-sky-400/15 bg-[#061329]/60 p-6 sm:p-7"
      >
        <h2>7. Data Retention &amp; Deletion</h2>
        <p className="mt-3">
          We retain your account profile, matter workspaces, and archived
          original files for as long as your account remains active or as
          necessary to provide the Platform, preserve evidence integrity,
          resolve disputes, and satisfy legal or security audit obligations.
        </p>
        <p className="mt-3">
          You may request deletion of a matter or closure of your account by
          contacting{" "}
          <a
            href="mailto:hello@lawoffice.tech"
            className="text-[#00A8FF] underline-offset-2 hover:underline"
          >
            hello@lawoffice.tech
          </a>
          . Please note that if you have entered into a separate representation
          agreement with an independent attorney, that attorney may have
          independent legal or ethical duties to preserve client files, and
          append-only security audit logs may be retained in minimal form to
          prevent fraud and verify system integrity.
        </p>
      </section>

      <section
        id="security-measures"
        className="rounded-xl border border-sky-400/15 bg-[#061329]/60 p-6 sm:p-7"
      >
        <h2>8. Technical &amp; Organizational Security</h2>
        <ul>
          <li>
            <strong>Credential &amp; Session Hardening:</strong> Per-user random
            salts with <code>scrypt</code> password hashing, timing-safe hash
            verification, SHA-256 hashed session tokens, per-IP rate limiting,
            and temporary lockouts after repeated failed login attempts.
          </li>
          <li>
            <strong>Evidence Integrity:</strong> SHA-256 hashing of every
            uploaded document and separation of immutable archived originals from
            working extraction copies.
          </li>
          <li>
            <strong>HTTP &amp; Application Defenses:</strong> Strict HTTP security
            headers (<code>X-Content-Type-Options: nosniff</code>,{" "}
            <code>X-Frame-Options: DENY</code>,{" "}
            <code>Referrer-Policy: strict-origin-when-cross-origin</code>, and{" "}
            <code>Permissions-Policy</code>), server-side role verification, and
            non-escalatable public registration (restricted to{" "}
            <code>client</code> accounts).
          </li>
        </ul>
        <p className="mt-3">
          No method of electronic transmission or storage is 100% immune to
          risk. You are responsible for maintaining a strong, unique password
          and safeguarding access to your email and devices.
        </p>
      </section>

      <section
        id="privacy-rights"
        className="rounded-xl border border-sky-400/15 bg-[#061329]/60 p-6 sm:p-7"
      >
        <h2>9. Your Privacy Rights &amp; Choices</h2>
        <p className="mt-3">
          Depending on your jurisdiction (including California and other U.S.
          states with comprehensive privacy laws), you may have the right to:
        </p>
        <ul>
          <li>
            <strong>Access &amp; Export:</strong> Request confirmation of the
            personal information we hold about you and export your case packets
            and uploaded documents directly from your workspace.
          </li>
          <li>
            <strong>Correction:</strong> Update your name, organization,
            password, and preferences at any time inside{" "}
            <strong>Account &amp; Settings</strong>, or edit matter details in
            your workspace.
          </li>
          <li>
            <strong>Deletion:</strong> Request deletion of personal data we have
            collected, subject to statutory exceptions, active legal holds, or
            security audit requirements.
          </li>
          <li>
            <strong>Non-Discrimination:</strong> Exercise any of your privacy
            rights without discriminatory pricing or degraded access.
          </li>
        </ul>
        <p className="mt-3">
          To submit a privacy request, email{" "}
          <a
            href="mailto:hello@lawoffice.tech"
            className="text-[#00A8FF] underline-offset-2 hover:underline"
          >
            hello@lawoffice.tech
          </a>{" "}
          from the email address associated with your account. We may verify
          your identity before fulfilling the request.
        </p>
      </section>

      <section
        id="children-changes-contact"
        className="rounded-xl border border-sky-400/15 bg-[#061329]/60 p-6 sm:p-7"
      >
        <h2>10. Children, Updates &amp; Contact</h2>
        <p className="mt-3">
          <strong>Children&apos;s Privacy:</strong> The Platform is intended for
          adults (18+) and businesses and is not directed to children under 13
          (or under 16 where applicable). We do not knowingly collect personal
          information from children.
        </p>
        <p className="mt-3">
          <strong>Changes to This Policy:</strong> We may update this Privacy
          Policy from time to time to reflect changes in our technology,
          service providers, or legal requirements. When we make material
          updates, we will revise the &ldquo;Last Updated&rdquo; date above and
          provide notice where required by law.
        </p>
        <p className="mt-3">
          <strong>Contact &amp; Related Terms:</strong> For privacy questions or
          requests, contact{" "}
          <a
            href="mailto:hello@lawoffice.tech"
            className="text-[#00A8FF] underline-offset-2 hover:underline"
          >
            hello@lawoffice.tech
          </a>
          . Please also review our{" "}
          <Link
            href="/terms"
            className="text-[#00A8FF] underline-offset-2 hover:underline"
          >
            Terms and Conditions
          </Link>{" "}
          governing use of the Platform.
        </p>
      </section>
    </LegalDocumentShell>
  );
}
