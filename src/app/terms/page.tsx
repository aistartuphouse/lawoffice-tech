import type { Metadata } from "next";
import Link from "next/link";
import {
  LegalDocumentShell,
  type LegalSectionLink,
} from "@/components/legal/LegalDocumentShell";

export const metadata: Metadata = {
  title: "Terms and Conditions | lawoffice.tech",
  description:
    "Terms and Conditions governing your use of the lawoffice.tech legal-information platform, AI case workspace, and attorney network features.",
};

const EFFECTIVE_DATE = "December 23, 2026";
const LAST_UPDATED = "December 23, 2026";

const SECTIONS: LegalSectionLink[] = [
  { id: "acceptance", title: "1. Acceptance of Terms & Eligibility" },
  { id: "technology-only", title: "2. Technology Platform Only — Not Legal Advice" },
  { id: "no-attorney-client", title: "3. No Attorney-Client Relationship" },
  { id: "ai-verification", title: "4. AI Outputs & Mandatory Verification" },
  { id: "accounts-security", title: "5. Accounts, Roles & Security" },
  { id: "user-content", title: "6. Your Documents, Content & License" },
  { id: "acceptable-use", title: "7. Acceptable Use & Prohibited Conduct" },
  { id: "pricing-tiers", title: "8. Plans, Pricing & Independent Counsel" },
  { id: "intellectual-property", title: "9. Intellectual Property" },
  { id: "disclaimers-liability", title: "10. Disclaimers & Limitation of Liability" },
  { id: "termination-law-contact", title: "11. Termination, Governing Law & Contact" },
];

export default function TermsAndConditionsPage() {
  return (
    <LegalDocumentShell
      activeDoc="terms"
      eyebrow="Terms and Conditions"
      title="Clear terms."
      titleAccent="No fine-print games."
      subtitle="The Terms and Conditions (Terms of Service) governing your access to and use of lawoffice.tech software, AI case preparation workflows, and related services."
      effectiveDate={EFFECTIVE_DATE}
      lastUpdated={LAST_UPDATED}
      sections={SECTIONS}
    >
      <section
        id="acceptance"
        className="rounded-xl border border-sky-400/15 bg-[#061329]/60 p-6 sm:p-7"
      >
        <h2>1. Acceptance of Terms &amp; Eligibility</h2>
        <p className="mt-3">
          These Terms and Conditions (&ldquo;Terms&rdquo;) form a binding legal
          agreement between you and <strong>lawoffice.tech</strong>{" "}
          (&ldquo;lawoffice.tech,&rdquo; &ldquo;we,&rdquo; &ldquo;our,&rdquo; or
          &ldquo;us&rdquo;) governing your use of the lawoffice.tech website,
          guided case intake funnel (<code>/start</code>), authenticated
          workspace (<code>/portal</code>), document processing tools, drafting
          studio, and PDF exports (collectively, the{" "}
          <strong>&ldquo;Platform&rdquo;</strong>).
        </p>
        <p className="mt-3">
          By accessing the Platform, creating an account, or uploading
          documents, you agree to these Terms and acknowledge our{" "}
          <Link
            href="/privacy"
            className="text-[#00A8FF] underline-offset-2 hover:underline"
          >
            Privacy Policy
          </Link>
          . You represent that you are at least 18 years old and legally
          competent to enter into this agreement. If you use the Platform on
          behalf of a business, organization, or client, you represent that you
          have full authority to bind that entity or submit those records.
        </p>
      </section>

      <section
        id="technology-only"
        className="rounded-xl border border-sky-400/15 bg-[#061329]/60 p-6 sm:p-7"
      >
        <h2>2. Technology Platform Only — Not Legal Advice</h2>
        <ul>
          <li>
            <strong>Self-Help &amp; Legal Information Software:</strong>{" "}
            lawoffice.tech provides software tools for organizing documents,
            building chronologies, spotting potential issues, tracking
            deadlines, and preparing structured case packets.
          </li>
          <li>
            <strong>Not a Law Firm:</strong> lawoffice.tech is not a law firm,
            does not practice law, and does not provide individualized legal
            advice, legal opinions, or representation. The AI is not a lawyer.
          </li>
          <li>
            <strong>Jurisdictional Availability:</strong> Features and support
            tiers vary by jurisdiction and are offered only where legally
            permissible.
          </li>
          <li>
            <strong>No Guarantee of Outcome:</strong> Nothing on the Platform—or
            in any generated summary, element evaluation, draft, or case
            study—guarantees any legal, financial, or procedural outcome.
          </li>
        </ul>
      </section>

      <section
        id="no-attorney-client"
        className="rounded-xl border border-sky-400/15 bg-[#061329]/60 p-6 sm:p-7"
      >
        <h2>3. No Attorney-Client Relationship</h2>
        <p className="mt-3">
          Using lawoffice.tech, completing the guided intake funnel, creating an
          account, uploading documents, or generating case materials{" "}
          <strong>does not create an attorney-client relationship</strong>{" "}
          between you and lawoffice.tech or any attorney in our network.
        </p>
        <p className="mt-3">
          Legal advice and legal representation, where available, are provided
          solely by independent, appropriately licensed attorneys pursuant to
          separate written engagement agreements—and only after jurisdiction
          verification, conflicts checks, availability confirmation, and
          attorney acceptance. Network attorneys are independent professionals,
          not employees or agents of lawoffice.tech.
        </p>
      </section>

      <section
        id="ai-verification"
        className="rounded-xl border border-sky-400/15 bg-[#061329]/60 p-6 sm:p-7"
      >
        <h2>4. AI Outputs &amp; Mandatory Verification</h2>
        <p className="mt-3">
          lawoffice.tech is designed around{" "}
          <strong>Evidence Before Assertion</strong>: extracted facts and
          timelines link back to source files and pages. Even so, automated
          extraction and generative AI tools can misread scans, omit context,
          misstate dates, or produce inaccurate analysis.
        </p>
        <ul>
          <li>
            <strong>Independent Verification Required:</strong> You must
            independently verify all extracted facts, quotes, figures, legal
            authorities, citations, deadlines, and generated drafts against your
            original source documents and applicable law before relying on them,
            sending correspondence, or filing anything in court.
          </li>
          <li>
            <strong>Deadline Responsibility:</strong> Automated deadline
            detection and calendar tools are organizational aids only. You
            remain solely responsible for calculating and meeting all statutory,
            contractual, and court-imposed deadlines.
          </li>
          <li>
            <strong>Human Escalation:</strong> High-stakes legal decisions,
            filings, and court appearances should be reviewed by a qualified,
            licensed attorney.
          </li>
        </ul>
      </section>

      <section
        id="accounts-security"
        className="rounded-xl border border-sky-400/15 bg-[#061329]/60 p-6 sm:p-7"
      >
        <h2>5. Accounts, Roles &amp; Security</h2>
        <ul>
          <li>
            <strong>Client Self-Registration:</strong> Public account
            registration creates <code>client</code> accounts only.{" "}
            <code>attorney</code>, <code>staff</code>, and <code>admin</code>{" "}
            roles are provisioned and verified exclusively by authorized
            platform administrators.
          </li>
          <li>
            <strong>Credential Security:</strong> You are responsible for
            choosing a strong password, keeping your login credentials
            confidential, and all activity occurring under your account. Notify{" "}
            <a
              href="mailto:hello@lawoffice.tech"
              className="text-[#00A8FF] underline-offset-2 hover:underline"
            >
              hello@lawoffice.tech
            </a>{" "}
            immediately if you suspect unauthorized access.
          </li>
          <li>
            <strong>Protective Controls:</strong> To protect all users, the
            Platform enforces per-IP rate limits, temporary lockouts after
            repeated failed login attempts, matter-scoped access checks, and
            security audit logging.
          </li>
        </ul>
      </section>

      <section
        id="user-content"
        className="rounded-xl border border-sky-400/15 bg-[#061329]/60 p-6 sm:p-7"
      >
        <h2>6. Your Documents, Content &amp; License</h2>
        <p className="mt-3">
          <strong>You Own Your Content:</strong> You retain all ownership and
          intellectual property rights in the documents, folders, intake
          responses, narratives, and evidence you upload (&ldquo;User
          Content&rdquo;).
        </p>
        <p className="mt-3">
          <strong>Limited License to Operate the Platform:</strong> You grant
          lawoffice.tech a limited, non-exclusive, worldwide, revocable license
          to host, store, cryptographically hash, create isolated working
          copies of, parse, analyze, display, and export your User Content
          solely as necessary to provide the Platform to you and to any
          attorneys or collaborators you authorize.
        </p>
        <p className="mt-3">
          <strong>Authorization Warranty:</strong> You represent and warrant
          that you have all rights, permissions, and authority required to
          upload and process all User Content—including records belonging to a
          business, opposing party, or third party—and that doing so does not
          violate any court protective order, confidentiality obligation, or
          applicable law.
        </p>
      </section>

      <section
        id="acceptable-use"
        className="rounded-xl border border-sky-400/15 bg-[#061329]/60 p-6 sm:p-7"
      >
        <h2>7. Acceptable Use &amp; Prohibited Conduct</h2>
        <p className="mt-3">You agree not to:</p>
        <ul>
          <li>
            Attempt to gain unauthorized access to any matter, user account,
            attorney-only work product, admin console, or system resource, or
            attempt to escalate account privileges;
          </li>
          <li>
            Bypass or interfere with rate limits, authentication guards, file
            size/count limits, or security headers;
          </li>
          <li>
            Upload malware, malicious scripts, or unlawful, fraudulent,
            harassing, or infringing material;
          </li>
          <li>
            Scrape, reverse-engineer, decompile, or resell the Platform, or
            misrepresent AI-generated Platform outputs as formal legal advice
            from a licensed attorney;
          </li>
          <li>
            Use the Platform in any manner that facilitates the unauthorized
            practice of law.
          </li>
        </ul>
      </section>

      <section
        id="pricing-tiers"
        className="rounded-xl border border-sky-400/15 bg-[#061329]/60 p-6 sm:p-7"
      >
        <h2>8. Plans, Pricing &amp; Independent Counsel</h2>
        <p className="mt-3">
          Service levels and pricing displayed on lawoffice.tech (such as
          Access, Guided, Attorney Review, and Representation) are illustrative
          and may vary by matter, jurisdiction, scope, complexity, and provider
          availability. Any paid platform features or guided support packages
          are subject to the specific pricing and scope disclosed at checkout
          or in an order form.
        </p>
        <p className="mt-3">
          Fees, retainers, billing terms, and scope of work for independent
          attorney services are set solely between you and the engaged attorney
          under a separate written engagement agreement.
        </p>
      </section>

      <section
        id="intellectual-property"
        className="rounded-xl border border-sky-400/15 bg-[#061329]/60 p-6 sm:p-7"
      >
        <h2>9. Intellectual Property</h2>
        <p className="mt-3">
          Except for your User Content, all software, interface designs,
          branding, trademarks (including <code>lawoffice.tech</code>),
          workflows, documentation, and underlying technology on the Platform
          are the exclusive property of lawoffice.tech and its licensors and are
          protected by applicable intellectual property laws.
        </p>
      </section>

      <section
        id="disclaimers-liability"
        className="rounded-xl border border-sky-400/15 bg-[#061329]/60 p-6 sm:p-7"
      >
        <h2>10. Disclaimers &amp; Limitation of Liability</h2>
        <p className="mt-3">
          <strong>Disclaimer of Warranties:</strong> TO THE MAXIMUM EXTENT
          PERMITTED BY LAW, THE PLATFORM AND ALL AI-GENERATED OUTPUTS ARE
          PROVIDED &ldquo;AS IS&rdquo; AND &ldquo;AS AVAILABLE,&rdquo; WITHOUT
          WARRANTIES OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING IMPLIED
          WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE,
          NON-INFRINGEMENT, ACCURACY, OR UNINTERRUPTED AVAILABILITY.
        </p>
        <p className="mt-3">
          <strong>Limitation of Liability:</strong> TO THE MAXIMUM EXTENT
          PERMITTED BY APPLICABLE LAW, IN NO EVENT WILL LAWOFFICE.TECH OR ITS
          FOUNDERS, AFFILIATES, OR SUPPLIERS BE LIABLE FOR ANY INDIRECT,
          INCIDENTAL, SPECIAL, CONSEQUENTIAL, EXEMPLARY, OR PUNITIVE DAMAGES, OR
          ANY LOSS OF PROFITS, DATA, GOODWILL, OR LEGAL CLAIMS ARISING OUT OF OR
          RELATED TO YOUR USE OF (OR INABILITY TO USE) THE PLATFORM OR RELIANCE
          ON UNVERIFIED AI OUTPUTS, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH
          DAMAGES. TO THE EXTENT PERMITTED BY LAW, OUR TOTAL AGGREGATE LIABILITY
          FOR ANY CLAIM RELATING TO THE PLATFORM WILL NOT EXCEED THE GREATER OF
          THE AMOUNTS YOU PAID TO LAWOFFICE.TECH IN THE TWELVE (12) MONTHS
          PRECEDING THE CLAIM OR ONE HUNDRED U.S. DOLLARS ($100).
        </p>
        <p className="mt-3">
          <strong>Indemnification:</strong> You agree to indemnify and hold
          harmless lawoffice.tech from claims, losses, and expenses (including
          reasonable attorneys&apos; fees) arising from your User Content, your
          unauthorized submission of third-party records, or your breach of
          these Terms.
        </p>
      </section>

      <section
        id="termination-law-contact"
        className="rounded-xl border border-sky-400/15 bg-[#061329]/60 p-6 sm:p-7"
      >
        <h2>11. Termination, Governing Law &amp; Contact</h2>
        <p className="mt-3">
          <strong>Suspension &amp; Termination:</strong> You may stop using the
          Platform at any time. We may suspend or terminate access if you
          violate these Terms, pose a security risk, or as required by law or
          operational necessity. Sections that by their nature should survive
          termination (including ownership, disclaimers, limitations of
          liability, and indemnification) will survive.
        </p>
        <p className="mt-3">
          <strong>Governing Law &amp; Severability:</strong> These Terms are
          governed by applicable U.S. federal law and the laws of the state in
          which lawoffice.tech is organized, without regard to conflict-of-law
          principles, except where mandatory consumer protection or
          professional-responsibility laws of your jurisdiction apply. If any
          provision of these Terms is held unenforceable, the remaining
          provisions remain in full force.
        </p>
        <p className="mt-3">
          <strong>Updates &amp; Contact:</strong> We may modify these Terms from
          time to time by posting updated Terms with a revised &ldquo;Last
          Updated&rdquo; date. Continued use after updates take effect
          constitutes acceptance of the revised Terms. Questions may be directed
          to{" "}
          <a
            href="mailto:hello@lawoffice.tech"
            className="text-[#00A8FF] underline-offset-2 hover:underline"
          >
            hello@lawoffice.tech
          </a>
          .
        </p>
      </section>
    </LegalDocumentShell>
  );
}
