# Watching federal dockets: PACER, PACER Monitor and alternatives

Checked December 30, 2026. Prices are from each company's own page unless marked otherwise. Nothing was bought, no account was opened and no live court data was retrieved.

## Recommendation

Start with **court notices (NEF) plus PACER's own site**, and use one attorney seat of a docket-alert service while case numbers are small. For the automated intake described below, ask Free Law Project for a commercial agreement and PACER Monitor for an API quote, then compare both with the volumes in this note.

- When the firm is counsel of record, the court emails a notice of each filing with **one free copy**. That already covers most opposing filings in the firm's own cases.
- Turn on a paid service for cases the firm watches but hasn't appeared in.
- **The quoted $250 a month, or $3,000 a year, is not verified.** PACER Monitor's page lists $49, $99 and $499 a month and says to contact sales for API access. No published source for $250 was found. Ask for it in writing.
- **Federal fees go up on January 1, 2027**, two days after this note. Budgets below use the new rates.

## PACER fees

| | Until December 31, 2026 | From January 1, 2027 |
| --- | --- | --- |
| Per page | $0.10 | $0.12 |
| Most one document can cost | $3.00 | $3.60 |
| Quarterly charges waived up to | $30 | $40 |

The cap doesn't cover searches, reports that aren't about one case, or transcripts. Audio is $2.40 a file on the current schedule. A search with no matches still costs money. The increase is described as temporary, for five years. [PACER pricing][1], [PACER Case Locator notice][2], [fee schedule][3]

The waiver is all or nothing: an account that goes over the quarterly amount owes the whole quarter, not just the excess.

## Comparison

| | Courts | API and documents | Alerts | Price | PACER fees |
| --- | --- | --- | --- | --- | --- |
| **PACER** | All federal courts that use it | Case Locator search API and sign-in API. The guides found cover searching for cases, not a documented feed of new filings. [4] | Email notices to counsel of record | Per page, above | This is the source |
| **PACER Monitor** | Federal | API by quote only | 5 custom alerts on Plus, 20 on Professional, unlimited on Enterprise | $49 or $99 a month for one user, $499 a month for 15. Documents 15¢ a page (Plus) or 10¢ (Professional). [5] | Needs your PACER login. The page doesn't say how fees are passed on |
| **CourtListener / RECAP** (Free Law Project) | Federal PACER data that users have contributed, plus the Supreme Court | REST API. The RECAP Fetch API buys documents with your own PACER login | Docket alerts, with webhooks that push new entries | Free, or $10 to $100 a month. **Those plans don't cover this product**, see below | Your own PACER bill for anything fetched |
| **Docket Alarm** | Federal and state dockets | API is an add-on, price by quote. Flat plan excludes it [6] | $2 a day per tracked case on pay-as-you-go; unlimited on the flat plan | $39.99 a month plus use ($4 a document), or $99 per user a month | Passed through at cost on the flat plan |
| **CourtDrive** | Federal; says state coverage is growing (third-party review) | API add-on through CourtAPI, price not shown | On Pro and Elite | $35, $70 or $140 a month per firm of up to 3 users on yearly billing. 250 uploads a month, then 15¢ each [7] | Not explained on the page. Firms spending over $5,000 a year on PACER need a quote |
| **DocketBird** | Federal | API terms not found | Yes | $35 or $40 per user a month, 20 active cases each, then 75¢ a case. Its sign-up page shows $31.24, so confirm [8] | Not included |
| **UniCourt** | State and federal | Strongest published API offer. Search, case, download and update calls are billed | Webhooks included | Its page blocked our reader. Third-party listings show API plans from **$2,250 a month**; treat as unconfirmed [9] | Confirm in the quote |

### Licensing matters more than price

Free Law Project's membership API is for personal, educational, research and journalistic use, and for firms with **five or fewer attorneys**. It may not power a product that earns revenue, and internal tools count as commercial. [Its terms][10] point commercial users to a separate agreement. lawoffice.tech is a paid product, so a $10 to $100 plan would not be allowed.

This also affects the published-opinion search already in the app (`COURTLISTENER_API_TOKEN`). Confirm the terms before that token is used in production.

For every vendor, get these in writing: whether documents may be stored and shown to clients, whether they may be sent to an AI model, how long they may be kept, and what happens to them after cancellation. None of the pricing pages answered all four.

### State courts

PACER is federal only. Most contract disputes are filed in state court, where each court differs. For example, Nevada's Clark County District Court takes filings through Odyssey File & Serve, emails parties a link when they are served, and limits remote document access to parties and counsel of record. No public API was found. [11] For state cases, plan on **forwarding service emails** rather than a docket API.

## What it would cost

Assumptions, which are ours and not vendor figures: 12 pages for an average document, a 6-page docket sheet, 2027 fees, and all documents bought rather than received free.

| | Small | Medium | Large |
| --- | --- | --- | --- |
| Federal cases watched | 10 | 50 | 200 |
| New documents per case a month | 4 | 4 | 4 |
| Documents a month | 40 | 200 | 800 |
| Document fees ($1.44 each) | $57.60 | $288 | $1,152 |
| One docket check per case, **daily** (30 a month, $0.72 each) | $216 | $1,080 | $4,320 |
| One docket check per case, **weekly** (4 a month) | $28.80 | $144 | $576 |
| **PACER total, daily checks** | **$273.60** | **$1,368** | **$5,472** |
| **PACER total, weekly checks** | **$86.40** | **$432** | **$1,728** |
| Total if alerts replace checks | $57.60 | $288 | $1,152 |

What this shows:

- **Checking dockets costs more than the documents.** Use alerts or notices, never a timer that opens every docket.
- At the small size, a month of alert-led use is $57.60, or $172.80 a quarter. That is over the $40 waiver, so it is billed.
- A $250 plan would pay for itself at about 174 documents a month, but only if it *includes* PACER fees. If fees are passed on, it saves nothing on documents.
- On PACER Monitor, 200 documents of 12 pages cost $240 on Professional (10¢ a page) plus $99, before any PACER fees passed on.

## Fee safeguards

1. **Free copy first.** File the copy that comes with the court's notice before anything else looks at it. The free link works once, so save it at that moment.
2. **Never buy twice.** Look for the same court, case, entry and attachment number, then the same file fingerprint, before paying.
3. **A monthly limit for the firm and for each case.** Warn at 80% and stop at 100%. An attorney can raise it, with a reason.
4. **Ask before a large purchase.** Anything over 30 pages without a cap, such as a transcript, needs approval.
5. **No timers on docket sheets.** Refresh only when a notice says something is new, and at most once a day.
6. **Track every charge** by case, person and document. Compare with the PACER invoice each quarter.
7. **Keep the PACER password out of the app's database.** Use a secret store and an account for this purpose. PACER requires a new password every 180 days.

## Automated intake of opposing filings

Not built. This is the design for when a source is chosen.

1. **Receive.** A signed webhook, or a dedicated mailbox for court notices. Keep the event id so a repeat delivery does nothing.
2. **Match** by court and docket number. If they don't match exactly one case, it goes to a person. Party names alone never decide.
3. **Collect** the free copy, under the limits above.
4. **Remove duplicates** by entry number, then file fingerprint. Second copies already count once in Evidence Review and in the likelihood assessment.
5. **Mark it as the other side's claim.** An opposing filing shows what they allege, not what happened. It must not raise or lower any score by itself.
6. **Read and check.** The same source checks used for uploads apply to dates and quotations.
7. **Tell counsel** with one notice per filing. A response date is only "reported" until an attorney confirms it.
8. **Client sees it** once counsel releases it.

It connects to what exists today: uploads (`src/lib/pipeline/ingest.ts`), duplicate detection, evidence checks (`src/lib/evidence/`), unconfirmed dates (`src/lib/domain/urgency.ts`) and counsel's notices.

## Still needed

| Question | Who can answer |
| --- | --- |
| Where the $250 a month or $3,000 a year came from | Whoever quoted it, and PACER Monitor sales |
| API price, document storage and AI-use rights | PACER Monitor, UniCourt, Docket Alarm, CourtAPI |
| Commercial agreement price and rate limits | Free Law Project partnerships |
| How many federal and state cases the firm expects | The firm |

## Sources

[1]: https://pacer.uscourts.gov/pacer-pricing-how-fees-work
[2]: https://pcl.uscourts.gov/
[3]: https://www.uscourts.gov/court-programs/fees/electronic-public-access-fee-schedule
[4]: https://pacer.uscourts.gov/file-case/developer-resources
[5]: https://www.pacermonitor.com/pricing
[6]: https://www.docketalarm.com/pricing
[7]: https://courtdrive.com/pricing
[8]: https://www.docketbird.com/pricing
[9]: https://unicourt.com/pricing
[10]: https://free.law/membership/allowed-api-usage/
[11]: https://www.clarkcountycourts.us/?p=6406

- [PACER pricing][1], [PACER Case Locator][2], [Electronic Public Access Fee Schedule][3], [PACER developer resources][4]
- [PACER Monitor pricing][5], [Docket Alarm pricing][6] and [flat-fee page](https://ocr.docketalarm.com/pricing), [CourtDrive pricing][7]
- [DocketBird pricing][8] and [PACER fees](https://help.docketbird.com/article/19-pricing-and-pacer-fees), [UniCourt pricing][9], [UniCourt on Capterra, third party](https://www.capterra.com/p/232162/UniCourt/)
- [Free Law Project membership](https://free.law/membership/), [API terms][10], [webhooks](https://wiki.free.law/c/courtlistener/help/api/webhooks/about), [RECAP APIs](https://www.courtlistener.com/help/api/rest/v4/recap/)
- [Clark County District Court, civil filings][11]
