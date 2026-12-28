# Legal research databases and Clio

Checked on December 27, 2026. Nothing was bought, signed up for or connected.

## Recommendation

1. **Case law: ask Free Law Project for a commercial agreement for CourtListener.** It covers opinions, federal dockets and a citation checker. Its ordinary memberships cannot be used, because they do not allow use in a paid product.
2. **Statutes and regulations: use GovInfo.** The key is free. It covers federal material only, so state law needs another source.
3. **Clio: build a private app for one firm first.** Private apps need no Clio review. Start with contacts, matters and documents, in one direction, with the firm's written consent.
4. **Westlaw, Lexis and vLex: ask for written quotes only if attorneys need them inside the app.** No public API price was found for any of them.

Until an agreement is in place, attorneys research in their own tools and the app cites only the case's own documents.

## Research databases

| Source | Covers | Price | Can we use it in a paid product? | AI use |
| --- | --- | --- | --- | --- |
| [CourtListener](https://free.law/membership/) | Over 9 million decisions, PACER dockets, citation lookup | $10 to $100 a month for individuals. Commercial price not published | Only with a [commercial agreement](https://free.law/membership/allowed-api-usage/) | Not stated on the pages read |
| [Caselaw Access Project](https://lil.law.harvard.edu/blog/2024/03/26/transitions-for-the-caselaw-access-project) | Over 6.5 million historic decisions, as bulk files. Reported to stop around 2020 | Free | Harvard says its earlier limits ended in March 2024 | Confirm the licence on the files |
| [GovInfo](https://www.govinfo.gov/features/api) | US Code, federal regulations, bills | Free key | Reuse terms not stated on the page read | Not stated |
| [Docket Alarm](https://www.docketalarm.com/api/v1.1/) (part of Clio) | Federal and some state dockets, PTAB, TTAB | $99 per user a month, plus court fees. The API is a paid add-on, priced by sales | Depends on the licence | Not stated |
| vLex (part of Clio) | Case law and secondary sources | API price not found | Quote needed | Not found |
| Westlaw, Lexis | Case law and secondary sources | By quote | Quote needed | Not found |

CourtListener's free limit is 5 requests a minute and 125 a day, which is enough for a private trial by a developer and not for customers.

## Clio

| Question | Answer |
| --- | --- |
| Cost | Developer accounts are [free to apply for](https://docs.developers.clio.com/handbook/getting-started/get-a-developer-account/). A [private app](https://docs.developers.clio.com/handbook/getting-started/building-private-apps/) needs a paid Clio account, and does not work on the EasyStart plan |
| Sign-in | Each user approves access (OAuth). US, Canada, EU and Australia are separate |
| Limits | [50 requests a minute](https://docs.developers.clio.com/api-docs/clio-manage/rate-limits/) per user at busy hours. Clio does not raise this |
| Updates | Clio can notify the app of changes. Each subscription lasts 31 days at most and must be renewed |
| Security | A public privacy policy, data removal, regional storage and an incident plan are [expected](https://docs.developers.clio.com/handbook/build-your-app/developer-security-and-data-guidelines/) |
| AI use of Clio data | Not stated on the pages read |

## Before any connection

- Counsel reads Clio's [Developer Terms](https://www.clio.com/partnerships/developers/developer-terms-service/), which were not read here, and each vendor's licence.
- Get written permission for sending retrieved text to an AI provider, and for storing it.
- Decide who pays court fees, which are $0.10 a page.
- Decide which system holds the official copy of a case.
