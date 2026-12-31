# Projects that stay separate

| | lawoffice.tech | alglaw.ai (AI Law Group) | Grupo Vec chatbot (`grupovecbot`) |
| --- | --- | --- | --- |
| For | Business litigation | Wills, trusts and estates | Its own business |
| Can Steve write documents directly for the client? | **No**, for anything going to a court or the other side | Yes, as planned | Not applicable |
| Attorney review | Required, by two people | To be decided by that firm | Not applicable |
| Code, database, keys, domain | This repository | Its own | Its own |

Nothing from either project was found in this repository. Nothing has to be taken out.

## Why the line matters

alglaw.ai lets Steve write a will for a client. Here, the same request goes to counsel. If both ran from one codebase with a switch, one wrong setting would let a client download a demand letter. **So the limits here aren't a setting.** They are in `src/lib/domain/responsibilities.ts`, and no environment variable turns them off.

## If alglaw.ai starts from this code

1. Copy these into a new repository: the design system, sign-in, file upload and reading, evidence checks and Steve's window.
2. Leave out: drafting for litigation, court packets, the likelihood meter, and plans.
3. Write its own document rules there. Witness and signing rules for wills differ by state, so a licensed attorney has to set them.
4. Use a new database, file store, Anthropic key, Stripe account and domain. Never point both at the same database.
5. Don't copy any case data.

The Grupo Vec chatbot shares nothing with this app. Its repository wasn't found on this computer, so nothing was checked there.

## Before anyone builds either

Who owns each project, which firm is responsible for alglaw.ai, and which states it serves.
