# The undocumented Seamless.AI API — outline for the launch post

> Goal of this post: rank for "Seamless.ai API / SDK", demonstrate deep API
> knowledge, and become the obvious person Seamless DevRel (and prospects
> building on Seamless) reach out to. Publish on the blog + cross-post to
> dev.to / Hashnode, and link from the npm README.

## Working title options
- "I reverse-engineered the Seamless.AI API so you don't have to"
- "The 4 traps in the Seamless.AI API (and a typed SDK that handles them)"
- "Building B2B contact enrichment on Seamless.AI: the parts the docs skip"

## 1. Hook (150 words)
- The real task: "find verified marketing decision-makers at Indian D2C brands and email them." That requires programmatic enrichment, not the Seamless UI.
- There's no good public SDK. Here's what shipping one in production taught me.

## 2. Trap #1 — the `Token:` header
- Everyone reaches for `Authorization: Bearer`. Seamless wants a bare `Token:` header.
- Symptom: silent 401s that look like a bad key.
- Code: the one-line fix; link to `src/internal/http.ts`.

## 3. Trap #2 — reveal is async and two-phase
- `search` (free) → `searchResultId`s. `research` (paid, 1 credit) → `requestId`s. Then **poll** `/contacts/research/poll` until the email resolves.
- Why it matters: you pay on `research`, so you must reconcile partial/failed reveals or you lose credits.
- Code: `researchAndWait()` — kick off, poll with backoff, return whatever settled by the deadline.

## 4. Trap #3 — inconsistent response shapes
- camelCase vs snake_case in the same API; records under `contacts` | `results` | `data`.
- The defensive-reader pattern (`pickString` candidate lists) + always keeping `raw`.
- Lesson: never hard-bind to a vendor's field names you don't control.

## 5. Trap #4 — credits & rate limits live in headers
- `X-PublicAPI-Credits`, `X-RateLimit-*`. The body won't tell you you're about to run dry.
- This is what makes a *stateless, key-per-call* design pay off → clean key rotation.

## 6. The design decision that matters: key-per-call, no built-in rotation
- Why the SDK takes the key as an argument instead of holding one.
- Responsible-use note: one key per account, respect plan terms; the SDK ships no credit-multiplying behavior. (Important for staying on Seamless's good side.)

## 7. Try it
- `npm install @saiprasad4/seamless-api-sdk`, 8-line quick start, link to repo.
- Soft CTA: "building enrichment/outreach on Seamless and want a hand? get in touch" → inoltro.ai.

## 8. Honest limitations
- v0.x; field names from public docs; `raw` escape hatch; PRs welcome.

---
### Distribution checklist
- [ ] npm publish (after final name check + `npm publish --dry-run`)
- [ ] GitHub repo public, topics: seamless, b2b, enrichment, typescript, sdk
- [ ] Post on blog + dev.to + Hashnode; submit to a TS-weekly newsletter
- [ ] Short LinkedIn post framed as "the API trap that cost me a day"
- [ ] Only after some traction: email Seamless DevRel offering it as the community SDK
