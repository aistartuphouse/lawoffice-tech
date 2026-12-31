import type { Metadata } from "next";
import Link from "next/link";
import { CookieSettingsButton } from "@/components/shell/CookieNotice";
import { PrivacyText } from "@/components/legal/PrivacyText";
import { TermsText } from "@/components/legal/TermsText";
import { GoldRule } from "@/components/ui/Brand";
import { BrandLockup } from "@/components/ui/PortalPrimitives";
import { ENGAGEMENT_NOTE, PLANS, PRICING_NOTE, SELF_HELP, RECURRING_TERMS, formatPlanPrice } from "@/lib/billing/plans";
import { getSiteContact } from "@/lib/config/site";

export const metadata: Metadata = {
  title: "Terms & Privacy Policy",
  description:
    "Terms and conditions, privacy, cookies, AI use, service limits and engagement terms for lawoffice.tech.",
};

const LAST_UPDATED = "December 30, 2026";

const PARTS = [
  { id: "terms", title: "Terms and Conditions" },
  { id: "privacy", title: "Privacy Policy" },
  { id: "cookies", title: "Cookie Policy" },
  { id: "gdpr", title: "GDPR Information" },
  { id: "ai", title: "AI Disclosures" },
  { id: "services", title: "Service Limits" },
  { id: "engagement", title: "Engagement Terms" },
];

/** Every legal document, on one page. The old addresses redirect here. */
export default function LegalPage() {
  const { email } = getSiteContact();
  return (
    <div className="lot-scope lg-page">
      <header className="lg-bar">
        <Link href="/" aria-label="lawoffice.tech home">
          <BrandLockup size="md" />
        </Link>
        <Link href="/portal" className="sh-link">
          My Account
        </Link>
      </header>

      <main className="lg-main">
        <h1>Terms &amp; Privacy Policy</h1>
        <GoldRule />
        <p className="lg-date">Last updated {LAST_UPDATED}</p>

        <nav aria-label="On this page" className="lg-nav">
          {PARTS.map((p) => (
            <a key={p.id} href={`#${p.id}`}>
              {p.title}
            </a>
          ))}
        </nav>

        <article id="terms">
          <h2>Terms and Conditions</h2>
          <TermsText email={email} />
        </article>

        <article id="privacy">
          <h2>Privacy Policy</h2>
          <PrivacyText email={email} />
        </article>

        <article id="cookies">
          <h2>Cookie Policy</h2>
          <p>
            These are the only cookies this site sets. Needed cookies are always on, because signing
            in depends on them. Optional ones are used only if you accept them, and are deleted if
            you decline. We set no advertising or analytics cookies.
          </p>
          <p>
            You can change your choice at any time in{" "}
            <CookieSettingsButton className="lg-inline-btn" />, here or at the bottom of every page.
          </p>
          <div className="lg-table" role="region" aria-label="Cookies this site uses" tabIndex={0}>
            <table>
              <thead>
                <tr>
                  <th scope="col">Name</th>
                  <th scope="col">Type</th>
                  <th scope="col">What it does</th>
                  <th scope="col">How long it lasts</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td>ja_session</td>
                  <td>Needed</td>
                  <td>Keeps you signed in</td>
                  <td>7 days, or 8 hours for administrators</td>
                </tr>
                <tr>
                  <td>ja_oauth_tx</td>
                  <td>Needed</td>
                  <td>Protects sign-in through another company, such as Google</td>
                  <td>10 minutes</td>
                </tr>
                <tr>
                  <td>ja_oauth_name</td>
                  <td>Needed</td>
                  <td>Carries your name from Apple while you create an account that way</td>
                  <td>5 minutes</td>
                </tr>
                <tr>
                  <td>ja_cookie_choice</td>
                  <td>Needed</td>
                  <td>Remembers whether you accepted optional cookies</td>
                  <td>180 days</td>
                </tr>
                <tr>
                  <td>ja_last_signin</td>
                  <td>Optional</td>
                  <td>Remembers how you signed in last time, such as Google or email</td>
                  <td>90 days</td>
                </tr>
              </tbody>
            </table>
          </div>
          <p>
            Your browser also keeps two small notes on your own device: the size you gave Steve&apos;s
            window (steve-size), if you change it, and whether he has already greeted you
            (steve-sign-in), until you close the tab.
          </p>
          <p>
            If you accept optional cookies, your browser stores your calendar display choices on
            your own device, under the name ja_calendar_prefs_v1, until you decline or clear them. You
            can delete cookies and stored choices in your browser settings.
            Deleting them signs you out.
          </p>
          <p>
            If you pay online, you do so on Stripe&apos;s website, which sets its own cookies under
            its own policy.
          </p>
        </article>

        <article id="gdpr">
          <h2>GDPR Information</h2>
          <p>
            If the EU or UK General Data Protection Regulation applies to how we handle your personal
            data, you may have the right to:
          </p>
          <ul>
            <li>ask for a copy of your personal data, or have it moved to another service</li>
            <li>have it corrected or deleted</li>
            <li>limit or object to how it is used</li>
            <li>withdraw consent you gave earlier</li>
            <li>complain to your local data protection authority</li>
          </ul>
          <p>
            To use any of these rights, email <a href={`mailto:${email}`}>{email}</a> from the
            address on your account. The <a href="#privacy">Privacy Policy</a> lists the data we hold,
            why we hold it, and which providers process it.
          </p>
        </article>

        <article id="ai">
          <h2>AI Disclosures</h2>
          <p>
            Steve is an AI case assistant. Steve is not a lawyer or a person. Case summaries, key
            facts, case strength, the likelihood estimate, timelines and draft documents are prepared
            with AI from what you provide.
          </p>
          <ul>
            <li>AI can misread a document, leave something out or get a date wrong.</li>
            <li>
              Case strength describes how well your own evidence supports your case so far. It does
              not predict whether you will win.
            </li>
            <li>
              Likelihood of Success is Steve&apos;s estimate from the files so far, unless it names the
              attorney who reviewed it. His estimate has not been tested against real results, can be wrong, and is
              not legal advice or a promise.
            </li>
            <li>
              What you tell Steve is treated as your statement, not as proof. He uses it in chat and to
              suggest records that would help. It does not count toward the likelihood estimate.
            </li>
            <li>Check facts, deadlines and legal citations before you rely on them or file anything.</li>
            <li>Messages from your attorney or legal team always come from a person, under Messages.</li>
          </ul>
        </article>

        <article id="services">
          <h2>Service Limits</h2>
          <p>
            lawoffice.tech provides technology and legal information. It is not a law firm, and using
            it does not create an attorney-client relationship. Nothing on this site guarantees an
            outcome.
          </p>
          <p>
            Services vary by jurisdiction and are offered only where legally permissible. Legal
            services are provided by independent licensed attorneys, subject to jurisdiction,
            conflicts checks, availability, professional rules and the attorney&apos;s agreement to
            take the case. Some courts require a business to be represented by an attorney.
          </p>
          <p>
            If something on this site does not work with your device or assistive technology, tell us
            at <a href={`mailto:${email}`}>{email}</a>.
          </p>
        </article>

        <article id="engagement">
          <h2>Engagement Terms</h2>
          <p>Hiring an attorney needs your explicit confirmation. {ENGAGEMENT_NOTE}</p>
          <section>
            <h3>
              Level {SELF_HELP.level}: {SELF_HELP.name}, {SELF_HELP.price.toLowerCase()}
            </h3>
            <ul>
              {SELF_HELP.included.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
            <p>{SELF_HELP.note}</p>
          </section>
          {PLANS.map((plan) => (
            <section key={plan.id}>
              <h3>
                Level {plan.level}: {plan.name}, {formatPlanPrice(plan)} per month
              </h3>
              <p>{plan.summary}</p>
              <ul>
                {plan.included.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
              {plan.notIncluded && <p>{plan.notIncluded}</p>}
            </section>
          ))}
          <p>{PRICING_NOTE}</p>
          <p>{RECURRING_TERMS}</p>
        </article>

        <p className="lg-date">
          The cookie, GDPR, AI, service limit and engagement sections are summaries. Their full text
          is pending review by counsel.
        </p>
      </main>
    </div>
  );
}
