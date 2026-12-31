export function PrivacyText({ email }: { email: string }) {
  return (
    <>
      <section id="overview">
        <h3>1. Overview &amp; Scope</h3>
        <p>
          This Privacy Policy explains how <strong>lawoffice.tech</strong>{" "}
          (&ldquo;lawoffice.tech,&rdquo; &ldquo;we,&rdquo; &ldquo;our,&rdquo; or
          &ldquo;us&rdquo;) collects, processes, stores, and shares information
          when you visit our website, complete our guided case intake funnel (
          <code>/start</code>), create an account, or use our authenticated
          client, attorney, and administrative workspaces (<code>/portal</code>),
          document-analysis pipelines, and PDF export features (collectively, the{" "}
          <strong>&ldquo;Platform&rdquo;</strong>).
        </p>
        <p>
          lawoffice.tech is a legal technology and case-preparation platform,
          not a law firm. If you choose to engage an independent licensed
          attorney through our network or share a matter workspace with outside
          counsel, that attorney&apos;s professional obligations and separate
          engagement agreement govern their representation of you.
        </p>
      </section>

      <section id="information-collected">
        <h3>2. Information We Collect</h3>
        <p>
          We collect only the information needed to authenticate your account,
          preserve your evidence, run requested case-organization workflows, and
          protect the security of the Platform.
        </p>

        <h4>A. Account &amp; Profile Information</h4>
        <ul>
          <li>
            <strong>Identity &amp; Contact Details:</strong> Full name, email
            address, and the optional company name, phone number, and postal
            address you provide when registering or updating your profile.
          </li>
          <li>
            <strong>Authentication &amp; Role Metadata:</strong> Salted{" "}
            <code>scrypt</code> password hashes (we never store plaintext
            passwords), account role (<code>client</code>,{" "}
            <code>attorney</code>, <code>staff</code>, or <code>admin</code>),
            account status, and timestamps of account creation and last login.
          </li>
          <li>
            <strong>Sign-In Through Another Company:</strong> If you sign in with a
            service such as Google, Apple, Microsoft, or LinkedIn, the name, email
            address, and account identifier it gives us. We never receive your password
            for that service.
          </li>
          <li>
            <strong>Profile Preferences:</strong> Optional profile avatar image
            and workspace preferences (such as colors, calendar display, pinned
            cases, and whether you want reminder emails).
          </li>
        </ul>

        <h4>B. Case Intake &amp; Matter Information</h4>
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
            clarification questions, conversations with Steve (the AI case
            assistant), messages with your legal team, support requests,
            deadline notes, generated drafts or case packets, and an estimated
            likelihood of success.
          </li>
        </ul>

        <h4>C. Uploaded Documents &amp; Evidence Records</h4>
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

        <h4>D. Security, Session &amp; Operational Telemetry</h4>
        <ul>
          <li>
            <strong>Session &amp; Request Data:</strong> SHA-256 hashed session
            tokens, hashed one-time password reset links, browser user-agent
            strings, and IP addresses used to limit repeated sign-in,
            registration, password reset, contact, and assistant requests. An IP
            address may be recorded in the security log when a limit is reached
            or an attempt is blocked.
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

      <section id="how-we-use">
        <h3>3. How We Use Information</h3>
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
            <a href={`mailto:${email}`}>{email}</a>
            , diagnose technical issues (only with appropriate role permissions
            or your consent), and monitor pipeline performance.
          </li>
        </ul>
        <p>
          <strong>No Sale of Personal Data:</strong> We do not sell, rent, or
          trade your personal information or uploaded legal records to data
          brokers, advertisers, or unrelated third parties.
        </p>
      </section>

      <section id="ai-and-providers">
        <h3>4. AI Processing &amp; Infrastructure Providers</h3>
        <ul>
          <li>
            <strong>Claude, by Anthropic:</strong> To read, organize, and answer
            questions about your case, we send Anthropic what the task needs, encrypted
            in transit. That can include whole files and scanned pages, extracted text,
            case details, your answers, and your messages to Steve.
          </li>
          <li>
            <strong>How Anthropic Handles It:</strong> Under its standard commercial
            terms, Anthropic deletes this data within 30 days and does not use it to
            train its models by default. It may keep data longer when the law requires
            it, or for up to 2 years when its safety systems flag a policy violation.
          </li>
          <li>
            <strong>When AI Is Unavailable:</strong> Your files are stored but not
            analyzed, Steve answers from built-in rules, and nothing is sent to an AI
            provider.
          </li>
          <li>
            <strong>Court Opinions:</strong> When you ask about case law, search words
            may be sent to <strong>CourtListener</strong>, a free database of court
            opinions. We remove the names on the case, email addresses, and numbers first.
          </li>
        </ul>
        <p>
          <strong>Storage &amp; Database Infrastructure:</strong> By default,
          matter records and archived originals reside in the deployment&apos;s
          configured database and file store (local SQLite and local disk in
          self-hosted/local deployments, or configured{" "}
          <strong>PostgreSQL / Google Cloud SQL</strong> and{" "}
          <strong>Google Cloud Storage</strong> infrastructure in cloud
          deployments). Service providers process data only under our
          instructions and applicable security commitments.
        </p>
        <p>
          <strong>Payments &amp; Email:</strong> When online payment is
          enabled, <strong>Stripe</strong> collects and stores your payment
          details on its own pages. We keep a customer reference, your plan and
          its status, and never your card number. When email is
          enabled, <strong>Resend</strong> delivers it. That covers password reset
          links, notices that something is waiting on a case, reminders you asked
          for, and copies of messages you send with the Contact form. Notices and
          reminders leave out case details. Contact form copies include what you
          wrote.
        </p>
      </section>

      <section id="confidentiality-privilege">
        <h3>5. Confidentiality, Access Control &amp; Attorneys</h3>
        <ul>
          <li>
            <strong>Matter-Scoped Isolation:</strong> Client accounts can access
            only the matters they own or have been explicitly granted access to.
            Cross-matter access attempts are blocked by server-side guards and
            recorded in security audit logs.
          </li>
          <li>
            <strong>Who Else Can See a Case:</strong> The attorneys and legal staff
            assigned to it, and anyone it is shared with. Administrators can open any
            case, and that access is logged. Support staff see only basic details of
            the cases assigned to them, such as the case name, stage, and people.
            Billing staff see plans and payment status, not case contents.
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

      <section id="cookies-sessions">
        <h3>6. Cookies &amp; Session Security</h3>
        <p>
          Some cookies are needed to sign you in. Optional ones are used only if you accept
          them, and you can change your mind at any time. Each one is listed under{" "}
          <a href="#cookies">Cookie Policy</a>.
        </p>
        <ul>
          <li>
            <strong>Cookie Attributes:</strong> Sign-in cookies are configured as{" "}
            <code>HttpOnly</code> (inaccessible to client-side JavaScript),{" "}
            <code>SameSite=Lax</code>, and <code>Secure</code> when served over
            HTTPS.
          </li>
          <li>
            <strong>Session Lifetimes:</strong> Standard user sessions expire
            after 7 days; administrator sessions expire after 8 hours. Signing
            out ends that session. Changing your password signs out your other
            devices, and resetting a forgotten password signs out all of them.
          </li>
          <li>
            <strong>No Ad Tracking Cookies:</strong> We do not use third-party
            advertising trackers, behavioral ad pixels, or cross-site marketing
            cookies.
          </li>
        </ul>
      </section>

      <section id="retention-deletion">
        <h3>7. Data Retention &amp; Deletion</h3>
        <p>
          We retain your account profile, matter workspaces, and archived
          original files for as long as your account remains active or as
          necessary to provide the Platform, preserve evidence integrity,
          resolve disputes, and satisfy legal or security audit obligations.
        </p>
        <p>
          Deleting a file takes it off the case, but the original is kept so your
          legal team can restore it. To have it erased, ask us.
        </p>
        <p>
          You may request deletion of a matter or closure of your account by
          contacting{" "}
          <a href={`mailto:${email}`}>{email}</a>
          . Please note that if you have entered into a separate representation
          agreement with an independent attorney, that attorney may have
          independent legal or ethical duties to preserve client files, and
          append-only security audit logs may be retained in minimal form to
          prevent fraud and verify system integrity.
        </p>
      </section>

      <section id="security-measures">
        <h3>8. Technical &amp; Organizational Security</h3>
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
        <p>
          No method of electronic transmission or storage is 100% immune to
          risk. You are responsible for maintaining a strong, unique password
          and safeguarding access to your email and devices.
        </p>
      </section>

      <section id="privacy-rights">
        <h3>9. Your Privacy Rights &amp; Choices</h3>
        <p>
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
            <strong>Correction:</strong> Update your name, email, phone, address,
            organization, password, and preferences at any time inside{" "}
            <strong>Account Settings</strong>, or edit matter details in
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
        <p>
          To submit a privacy request, email{" "}
          <a href={`mailto:${email}`}>{email}</a>{" "}
          from the email address associated with your account. We may verify
          your identity before fulfilling the request.
        </p>
      </section>

      <section id="children-changes-contact">
        <h3>10. Children, Updates &amp; Contact</h3>
        <p>
          <strong>Children&apos;s Privacy:</strong> The Platform is intended for
          adults (18+) and businesses and is not directed to children under 13
          (or under 16 where applicable). We do not knowingly collect personal
          information from children.
        </p>
        <p>
          <strong>Changes to This Policy:</strong> We may update this Privacy
          Policy from time to time to reflect changes in our technology,
          service providers, or legal requirements. When we make material
          updates, we will revise the &ldquo;Last updated&rdquo; date above and
          provide notice where required by law.
        </p>
        <p>
          <strong>Contact &amp; Related Terms:</strong> For privacy questions or
          requests, contact{" "}
          <a href={`mailto:${email}`}>{email}</a>
          . Please also review our{" "}
          <a href="#terms">
            Terms and Conditions
          </a>{" "}
          governing use of the Platform.
        </p>
      </section>
    </>
  );
}
