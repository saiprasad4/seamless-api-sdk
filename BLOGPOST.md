---
title: "The 4 undocumented traps in the Seamless.AI API (and a typed SDK that handles them)"
description: "Building B2B contact enrichment on Seamless.AI taught me four things the docs don't tell you. Here's each trap, the fix, and an open-source TypeScript SDK that bakes them in."
tags: [typescript, api, b2b, sales, opensource]
canonical_url: https://inoltro.ai/blog/seamless-ai-api-traps
published: false
---

# The 4 undocumented traps in the Seamless.AI API (and a typed SDK that handles them)

I recently built a brand-outreach feature that needed to find verified marketing decision-makers at specific companies and reach out to them programmatically. [Seamless.AI](https://seamless.ai) has the contact data, so I wired up its public API.

The data is good. The API has a handful of sharp edges that the docs gloss over — each of which cost me real time to find. None are hard once you know them; all are invisible until you hit them.

So I pulled the client out of my production code, stripped everything app-specific, and published it as an open-source, zero-dependency TypeScript SDK: **[`@saiprasad4/seamless-api-sdk`](https://www.npmjs.com/package/@saiprasad4/seamless-api-sdk)**. Below are the four traps it exists to absorb.

> **Unofficial.** This is a community client over the documented public API — not affiliated with or endorsed by Seamless.AI. You bring your own key and stay within your plan.

---

## Trap #1 — it's a `Token:` header, not `Authorization: Bearer`

Almost every API you've touched authenticates with `Authorization: Bearer <key>`. Muscle memory sends that. Seamless wants a **bare `Token:` header**:

```http
POST /api/client/v1/search/contacts
Token: YOUR_API_KEY
Content-Type: application/json
```

Send `Authorization: Bearer` and you get a 401 that looks exactly like a bad key — so you go re-check your key, regenerate it, and lose twenty minutes before you question the header itself.

```ts
// what the SDK sends
headers: { Token: apiKey, 'Content-Type': 'application/json' }
```

## Trap #2 — email reveal is asynchronous and two-phase (and you pay in the middle)

Getting an email isn't one call. It's three steps, and the billable one sits in the middle:

1. **`search`** (free) → returns contacts, each with a `searchResultId`.
2. **`research`** (paid — **1 credit per contact**) → returns `requestId`s. The email is **not** in this response.
3. **poll `research/poll`** → until each contact's email actually resolves.

The trap: because you're billed at step 2 but the data arrives at step 3, any contact whose reveal fails or times out is a **credit you spent for nothing** if you don't reconcile it. You have to track partial and failed reveals deliberately.

The SDK wraps the whole dance in one call that kicks off research, polls with backoff, and returns whatever has settled by your deadline — so partial results are explicit, not lost:

```ts
const revealed = await client.researchAndWait(
  apiKey,
  page.data.results.map((c) => c.searchResultId),
  { maxWaitMs: 60_000 },
);

for (const r of revealed) {
  if (r.status === 'completed') console.log(r.email, r.phone);
  else if (r.status === 'failed') retryQueue.push(r.searchResultId); // a credit you can investigate
}
```

## Trap #3 — response shapes are inconsistent (camelCase *and* snake_case)

Across endpoints — and sometimes within one response — you'll see `firstName` next to `first_name`, and the records you want arrive under different envelope keys (`contacts`, `results`, or `data`). Bind your code directly to one spelling and you get silent `undefined`s the first time the vendor returns the other.

The fix is a defensive-reader pattern: for each field, try a list of candidate keys and take the first that's present. And critically — **never throw away the original record**. Every result the SDK returns carries a `raw` field with the untouched vendor payload, so a field the mappers don't surface yet is still reachable:

```ts
function pickString(obj, keys) {
  for (const k of keys) {
    const v = obj[k];
    if (typeof v === 'string' && v.trim()) return v.trim();
  }
  return null;
}

// firstName resolves whether the vendor sent camelCase or snake_case
firstName: pickString(r, ['firstName', 'first_name']),
// ...and the whole record is preserved:
raw: r,
```

This is a good habit for *any* third-party API whose field names you don't control: map what you need, keep everything, and degrade to `null` instead of crashing.

## Trap #4 — your credit balance and rate limits live in headers, not the body

The response body tells you about contacts. It does **not** tell you that you're three calls from running dry. That information is in the response headers:

- `X-PublicAPI-Credits` — credits remaining
- `X-RateLimit-Limit` / `X-RateLimit-Remaining` / `X-RateLimit-Reset`

If you only parse the JSON body, the first sign of trouble is a hard failure mid-batch. The SDK surfaces these on **every** call via a small envelope, so you can throttle or rotate keys *before* you hit the wall:

```ts
const res = await client.searchContacts(apiKey, filters);
res.data.results;      // the contacts
res.creditsRemaining;  // parsed from X-PublicAPI-Credits
res.rateLimit;         // { limit, remaining, reset }
```

---

## The design decision that ties it together: key-per-call

Every method takes the API key as its **first argument** instead of the client holding one:

```ts
const client = new SeamlessClient();
await client.searchContacts(key, filters);   // key passed in, not stored
```

That looks odd until you're running enrichment at volume across multiple keys. Because the client is stateless and every response hands back `creditsRemaining`, your own key pool can read the balance and rotate to a fresh key the moment one runs low — without the SDK baking in any policy:

```ts
const res = await client.searchContacts(pool.next(), filters);
if ((res.creditsRemaining ?? Infinity) < 50) pool.retire(currentKey);
```

> Use one key per account and stay within your plan's terms. The SDK ships **no** credit-multiplying behaviour — rotation policy is yours to define responsibly.

## Try it

```bash
npm install @saiprasad4/seamless-api-sdk
```

```ts
import { SeamlessClient } from '@saiprasad4/seamless-api-sdk';

const client = new SeamlessClient();
const page = await client.searchContacts(process.env.SEAMLESS_API_KEY!, {
  jobTitle: ['Head of Marketing', 'CMO'],
  contactCountry: ['India'],
  limit: 25,
});
console.log(`${page.data.results.length} contacts, ${page.creditsRemaining} credits left`);
```

Zero runtime dependencies, ships ESM + CJS + types, errors are a typed hierarchy (`SeamlessAuthError`, `SeamlessRateLimitError`, …), and transient failures retry with backoff automatically.

Repo and full README: **[github.com/saiprasad4/seamless-api-sdk](https://github.com/saiprasad4/seamless-api-sdk)**. It's `v0.x` — field names follow the public docs, the `raw` escape hatch covers the rest, and PRs adding candidate keys are welcome.

---

*Building enrichment or outreach on Seamless and want a hand? I do applied-AI and backend product work at [inoltro.ai](https://inoltro.ai) — [get in touch](https://inoltro.ai).*
