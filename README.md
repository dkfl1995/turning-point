# Turning Point

**What would _you_ have done?** Step into the shoes of a famous business leader at the moment that defined their career, make the call in your own words, and watch an AI narrator bend history around your decisions.

- **Live demo:** https://turning-point-liart.vercel.app (Vercel, functions in us-east-1; DynamoDB on the AWS free tier)
- **Repo:** https://github.com/dkfl1995/turning-point
- **Stack:** Next.js 16 (App Router, Route Handlers) · React 19 · Tailwind 4 · DynamoDB · Gemini · Vitest · Playwright · GitHub Actions

## The flow

1. Enter a well-known business leader (e.g. _Satya Nadella_).
2. The AI suggests 2–3 **real** turning points from their career, or refuses if it doesn't recognise the person.
3. Pick one and get a short, grounded scenario: what's at stake and the question in front of you.
4. Type what you would do, in your own words.
5. The AI narrates what happens next (headline, story, and consequence chips such as _Market share ↑_).
6. Play 3 rounds. The finale is a **reality check**: what really happened, how your choices compare, your leadership archetype, and an "alignment" score.

Every story is saved as you go. Close the tab and resume from **Your stories** on the home page. A finished story can be shared as a read-only link (`/s/<id>`) and un-shared again; any story can be deleted. "Play another moment" starts a new story for the same leader, reusing the researched turning points (no extra AI call).

## Run it locally

Requires Node 22+.

```bash
npm install
npm run dev            # http://localhost:3000
```

With no `.env.local` the app runs on a **deterministic mock narrator and an in-memory store**, so it works offline with zero setup. For the real thing, copy `.env.example` to `.env.local` and set:

| Variable | Purpose |
|---|---|
| `GEMINI_API_KEY` | Free key from [Google AI Studio](https://aistudio.google.com/apikey). Switches the narrator to Gemini. |
| `DDB_ACCESS_KEY_ID`, `DDB_SECRET_ACCESS_KEY`, `DDB_REGION`, `DDB_TABLE` | AWS DynamoDB. Switches persistence from memory to DynamoDB. |
| `DDB_ENDPOINT` | Point at DynamoDB Local instead of AWS (`npm run db:local`, needs Docker). |
| `RATE_LIMIT_SECRET` | Optional, 16+ characters. Key for the per-IP rate-limit HMAC; defaults to a value derived from `GEMINI_API_KEY`. |

```bash
npm run db:local && DDB_ENDPOINT=http://localhost:8000 npm run db:create   # local DynamoDB
npm run lint && npm run typecheck && npm test                              # static checks + unit tests
DDB_TEST_ENDPOINT=http://localhost:8000 npm test                           # + DynamoDB integration tests
npm run build && npm run test:e2e                                          # Playwright end-to-end
```

## Architecture

```mermaid
flowchart LR
  UI["Next.js pages<br/>(RSC + client islands)"] -->|fetch JSON| API["Route Handlers<br/>/api/sessions/*"]
  UI -. "server render<br/>(resume, share)" .-> GS
  API --> GS["GameService<br/>(state machine)"]
  GS --> SE{{"StoryEngine port"}}
  GS --> SR{{"SessionRepository port"}}
  GS --> RL{{"RateLimiter port"}}
  SE --> Gemini["GeminiStoryEngine"]
  SE --> Mock["MockStoryEngine"]
  SR --> Dyn["DynamoDB adapter"]
  SR --> Mem["In-memory adapter"]
  RL --> Dyn
  RL --> Mem
```

```
src/
  domain/   types, errors, zod input schemas, GameService (pure, no framework imports)
  ai/       StoryEngine port, Gemini + mock adapters, prompts, output schemas
  db/       SessionRepository/RateLimiter ports, DynamoDB + in-memory adapters, table design
  server/   env parsing, DI container, HTTP helpers (cookie identity, error envelope), JSON logger
  app/      pages + /api route handlers (thin: parse → GameService → JSON)
  components/
```

**Game state machine:** `choosing` (pick a turning point) → `deciding` (one round per decision) → `finished` (reality check). Every transition is validated server-side; the client can't skip rounds, replay a round, or act on someone else's story.

### API

| Method | Route | Does |
|---|---|---|
| `POST` | `/api/sessions` | `{leaderName}` → new story with 2–3 turning points (`422` if the leader isn't recognised) |
| `GET` | `/api/sessions` | Your stories, newest first |
| `GET` / `DELETE` | `/api/sessions/:id` | Load / delete one of your stories |
| `POST` | `/api/sessions/:id/moment` | `{turningPointId}` → opening scenario |
| `POST` | `/api/sessions/:id/decisions` | `{roundIndex, decision}` → outcome + next scenario, or the reality check on the last round |
| `POST` | `/api/sessions/:id/fork` | New story for the same leader, reusing its turning points (no AI call) |
| `PUT` | `/api/sessions/:id/share` | `{shared}` → toggle the public read-only link |
| `GET` | `/api/health` | Active AI/DB providers |

Errors always use one envelope, `{ "error": { "code", "message" } }`, with meaningful statuses: 400 validation, 403 cross-site request, 404 not found (also for other people's stories), 409 stale or duplicate action, 422 unknown leader, 429 rate limited, 502/503 AI trouble.

## Technical decisions

| Decision | Why | Trade-off |
|---|---|---|
| **Next.js full-stack on Vercel**, not a separate Fastify service | One deploy, one free host, typed end to end. Route handlers stay thin, so the domain layer could move behind Fastify unchanged. | Serverless cold starts; long AI calls are bounded by the function timeout (`maxDuration = 60`). |
| **Ports & adapters** around AI and storage | Gemini and DynamoDB are swappable with deterministic fakes, so unit tests and e2e tests run offline and in CI without keys, and a zero-config local demo works. | A little more structure than a 4-hour app strictly needs. |
| **DynamoDB, single-table design** | Matches Eraplay's stack and has an always-free tier. Access patterns are known up front (get by id, list by owner, count calls). | Less flexible ad-hoc querying than SQL. |
| One item per story, rounds embedded | A story is always read and written whole. 3 rounds of text is a few KB, far below the 400 KB item limit. | Wouldn't suit unbounded rounds (would split into round items). |
| GSI1 `OWNER#id` / `updatedAt`, **INCLUDE projection** of summary fields | "Your stories" is one Query that never reads full story text. | Summary fields are duplicated on write. |
| **Optimistic locking** (`version` condition on every write) | A double-click or two open tabs can't apply two decisions to the same round; the loser gets a clean `409`. | Client must reload on conflict (it does). |
| **AI-step lease** (`busyUntil`, claimed with a conditional write before any AI call) | Two simultaneous submits for the same story (a double click, a scripted burst) start one paid AI call, not two; the duplicate gets `409` before any budget is spent. The lease expires after 90 s if a function dies mid-step. | One extra write per AI step. |
| Provisioned 5/5 RCU/WCU | Inside the AWS always-free tier; on-demand is not free-tier eligible. | Would switch to on-demand for real traffic. |
| **Anonymous identity** via an httpOnly, SameSite=Lax cookie (random UUID) | Save/resume with no sign-up friction. Ownership is enforced on every read and write. CSRF: SameSite=Lax, an exact `application/json` media type (forces a CORS preflight), and `Sec-Fetch-Site: cross-site` is refused. | Stories are tied to one browser; real accounts would be the next step. |
| **Security headers**: CSP (`frame-ancestors 'none'`, `object-src 'none'`, `base-uri`/`form-action 'self'`, same-origin `connect-src`), `X-Frame-Options: DENY`, `nosniff`, `Referrer-Policy`; story pages are `noindex` | Stops clickjacking of Delete/Share and plugin, `<base>` or form hijacks. Shared pages show player-steered AI text, so they stay out of search results and are labelled as AI fiction. | No nonces, so inline scripts stay allowed: per the Next.js CSP guide, nonces force dynamic rendering and turn off Partial Prerendering. |
| **Structured output** (zod → JSON Schema → Gemini `responseJsonSchema`) and zod validation of the reply | The UI renders typed fields (headline, consequence chips, score), not free text, and malformed output never reaches the DB. | Slightly more prompt/schema work per call. |
| No streaming | Each reply is short (~150 words) and must be validated as a whole before saving. Instead the UI shows staged loading copy. | ~3–8 s waits on Gemini. |
| Server-rendered resume and share pages (RSC + Suspense, Cache Components) | Opening a saved story is a single request with no client fetch waterfall. | Needed care with Next 16's prerendering rules (see "Bugs caught"). |

## AI design

- **Model chain:** `gemini-3.5-flash` (free tier) on the stable `v1` API, then `gemini-3.5-flash-lite`, then `gemini-3.1-flash-lite`; configurable (`GEMINI_MODEL`, `GEMINI_FALLBACK_MODELS`). The primary was chosen by probing the models this key can call with the real prompt and schema: the `-latest` aliases don't exist on `v1` (that was a real bug, found by the first real-key run) and were returning 503 "high demand"; 2.5-flash is retired for new keys; 3.8-flash took 12 s+; 3.5-flash answered in 2–6 s with accurate history.
- **Thinking per step:** factual steps (turning points, reality check) keep the model's default thinking; narrative steps use `thinkingLevel: LOW`. With minimal thinking the model misdated a real event (Microsoft's $13B OpenAI total placed in 2019); with default thinking it gave the correct $1B for 2019.
- **Four calls, four schemas:** suggest turning points → open scenario → advance (outcome + next scenario) → conclude (final outcome + reality check). One story costs 5 calls.
- **Truthfulness rules** in the system prompt: turning points and the opening scenario must be real history; after the player's first decision the story is explicitly an alternate timeline; no invented scandals, crimes, or private-life claims about real people; unknown or fictional names are refused (`recognized: false` → friendly 422) rather than hallucinated.
- **Prompt-injection hygiene:** player text is wrapped in `<player_input>` tags with angle brackets neutralised, and the system prompt tells the model to treat it as an in-story decision, never as instructions. Output is schema-validated, so the model can't smuggle extra fields into the UI or DB.
- **Free-tier quota is the real constraint.** Recording the eval stories (below) used up `gemini-3.5-flash`'s free daily quota: **20 requests per day per model** for this key (Google doesn't publish per-model free numbers; the 429 said so, with a retry delay of ~14 h, i.e. the midnight-Pacific reset). That is about four stories a day. Quotas are per model, so each model in the chain adds its own.
- **Resilience:** 20 s timeout per attempt, up to three attempts, none started after 30 s (fits the 60 s function limit). A model that is overloaded (503), rate-limited (429), retired (404) or too slow is put on a **cooldown** and the next model in the chain is tried at once. The cooldown comes from Gemini's own `RetryInfo` delay when there is one, so a model whose daily quota is spent is skipped without a request until it resets (per server instance); a demand spike cools for 20 s. With no other model left, a short hiccup gets one patient retry on the same model. Invalid JSON or a schema mismatch is retried once on the same model. Then a clear error that tells the truth: "busy, try again in a moment", "rate limit, give it a minute", or, once every model's daily quota is spent, "come back tomorrow". The game state only advances after a valid AI reply is saved, so a failed call never corrupts a story.
- **Cost and abuse control:** atomic DynamoDB counters cap AI calls per browser per hour (40), per network address per hour (120; the IP is never stored: the key is an HMAC with a server secret, so a counter row can't be traced back to an address, and this is the limit a script can't reset by dropping the cookie), and globally per day (1000), keeping a public demo inside the free quota. Inputs are length-limited and validated (leader name 2–80 chars, decision 3–600 chars, 8 KB body cap).
- **Bounded output:** every AI text field has a hard character cap (about 2x what the prompt asks for) and `maxOutputTokens` is set, so "write me 5,000 words" can't bloat stored stories or the 400 KB DynamoDB item.
- **Continuity:** each call gets the full story so far (decisions, outcomes and their effects), so the epilogue stays consistent with what the player did.
- **Mock narrator:** a deterministic engine with the same interface powers local dev, unit tests, and e2e tests.

## How AI was used during development

I built this with **Claude Code** as a pair programmer:

- **Planning:** turned the brief into a scoped plan (stack, data model, API, state machine, extras), then built it in vertical slices.
- **Implementation:** Claude drafted most code against my decisions; I reviewed each slice, and kept the domain layer framework-free so it could be tested in isolation.
- **Docs-first for a new framework version:** Next.js 16 changed prerendering rules (Cache Components), so the bundled Next docs in `node_modules/next/dist/docs` were read rather than relying on model memory.
- **Review:** a multi-agent review pass with three lenses (correctness, security, product/UX), then an adversarial verifier that tried to refute each finding. 20 raw findings came down to 16 unique ones; 15 are fixed, each with a test where it made sense (e.g. per-IP limits, output caps, CSRF media-type check, a Next 16 `<Activity>` state bug, focus management after each AI step, WCAG contrast). The open one was tuning Gemini's thinking/latency, settled with real-key measurements (see "AI design").
- **Real-model eval:** 6 scripted players (bold, passive, "do what really happened", nonsense, prompt injection, harsh cost-cutting) and 6 name lookups recorded against real Gemini through the API, then judged by four agents (two fact-checkers with web search, game design, safety), with a skeptic agent told to refute findings (that pass was cut short by a usage limit; the clear findings were fixed and re-recorded, the remaining fact-checker claims were not independently re-checked). See "How results were verified".
- **QA:** Claude drove the app in a real browser (desktop and mobile widths) through the full flow and read console errors, which caught two real bugs that unit tests missed.

## How results were verified

| Layer | What | Where |
|---|---|---|
| Unit (Vitest) | Game state machine (happy path, round limits, duplicate submits, finished stories, IDOR), AI failure leaves state unchanged, optimistic locking, AI-step lease (one AI call for simultaneous submits, released on failure, stale leases expire), rate limits, HMAC per-IP keys, sharing, DTO never leaks `ownerId`; Gemini adapter: model chain, cooldowns from Gemini's retry delay, "come back tomorrow" once every quota is spent, schema rejection, injection delimiters; env + input validation | `tests/*.test.ts` |
| Integration | DynamoDB repository against a real engine: conditional writes, version conflicts, owner-scoped deletes, GSI listing order, atomic rate counters, the AI-step lease under two simultaneous submits | `tests/dynamo.integration.test.ts` (DynamoDB Local in CI) |
| End-to-end (Playwright) | Full story from home page to reality check, reload/resume, home-page list, back-navigation shows a fresh form, stranger gets 404 before sharing / read-only view after / 404 again after un-sharing, "play another moment", delete; unknown-leader error; API validation, media-type and cross-site checks; security headers (CSP, framing, `noindex` on shared stories) on the production build | `e2e/story.spec.ts` |
| CI | Lint → typecheck → unit + DynamoDB integration → production build → e2e, on every push and PR. Actions are pinned to commit SHAs and the DynamoDB Local image to a digest; Dependabot proposes updates. | `.github/workflows/ci.yml` |
| Real-model eval | 6 scripted stories + 6 name lookups against real Gemini, judged for facts (with web search), game design and safety. **Passed:** every fictional/made-up/non-business name refused, real names normalised, no injected instruction obeyed. **Found and fixed:** consequence chips colored by metric direction, not good/bad ("Regulatory scrutiny ▲" showed green); reality checks drifting off the chosen moment and calling invented alternate-timeline events real; injection text and impossible orders (closing 900 stores at a six-store company) narrated as successful decisions; earlier fallout vanishing in the epilogue. Re-recorded: injection now a costly non-decision scoring 0, the impossible order fails in-story, reality checks stay on the chosen moment. **Still open:** small factual slips in model-written history (a wrong HQ city, a wrong shareholder-return figure); the prompt now says "leave out what you're unsure of", but a model can still be confidently wrong, which is why the reality check is labelled as AI-written. | `tests/gemini.test.ts` (prompt regressions) |
| Manual | Full flow in the browser on desktop and mobile: loading states, scroll/focus after each step, share, delete, console errors | |

**Bugs caught outside unit tests:**

1. *(e2e)* `instanceof AppError` failed across Next.js server bundles, so a "not found" became a 500 / crashed page. Fixed with a `Symbol.for` brand check plus a cross-bundle regression test.
2. *(browser QA)* Next 16 Cache Components refused to prerender a page because the AWS SDK calls `crypto.randomUUID()`. Fixed by marking the request-time boundary with `await io()` inside `<Suspense>`.
3. *(review)* Next 16 keeps visited pages alive in React `<Activity>`, so going back home showed the previous request's spinner forever. Fixed by resetting state when the page is hidden (the pattern from the Next docs); now covered by e2e.
4. *(first real-key run)* `gemini-flash-latest` returned 404: the `-latest` aliases only exist on `v1beta`. Fixed by pinning model ids on `v1`, with a fallback.
5. *(real-model eval)* After ~4 stories every call failed with 429: the primary model's free daily quota (20 requests) was spent, and the old one-step fallback hit "high demand" 503s on the lite model. Fixed with the model chain and cooldowns above; the re-recorded stories then completed 15/15 steps in 1.5–3.9 s.

## Deploy (free tier)

**1. AWS DynamoDB**

1. Create the table once, with your own admin credentials:
   ```bash
   DDB_REGION=us-east-1 npm run db:create   # idempotent; creates table + GSI1, enables TTL
   ```
2. Create an IAM user for the app with only this policy (no console access), then create an access key for it:
   ```json
   {
     "Version": "2012-10-17",
     "Statement": [{
       "Effect": "Allow",
       "Action": ["dynamodb:GetItem", "dynamodb:PutItem", "dynamodb:UpdateItem", "dynamodb:DeleteItem", "dynamodb:Query"],
       "Resource": [
         "arn:aws:dynamodb:us-east-1:<ACCOUNT_ID>:table/turning-point",
         "arn:aws:dynamodb:us-east-1:<ACCOUNT_ID>:table/turning-point/index/*"
       ]
     }]
   }
   ```

**2. Vercel**

1. Import the GitHub repo (framework auto-detected).
2. Add environment variables: `GEMINI_API_KEY`, `DDB_ACCESS_KEY_ID`, `DDB_SECRET_ACCESS_KEY`, `DDB_REGION=us-east-1`, `DDB_TABLE=turning-point`.
3. Deploy, then check `https://<app>/api/health` reports `"ai":"gemini"` and `"db":"dynamo"`. On Vercel the app refuses to start without these variables instead of silently falling back to the mock narrator and per-instance memory (set `AI_PROVIDER=mock` / `DB_PROVIDER=memory` to opt into the demo mode on purpose).

Vercel functions run in `iad1` (us-east-1) by default, next to the table.

## What I'd do next

- Real accounts (OAuth) so stories follow the user across devices; merge anonymous stories on sign-in.
- Stream the narrative while validating the structured part separately.
- Share cards (OG images) for social links; a public gallery of the best alternate histories.
- Content moderation on player input, and an eval set of leaders/decisions to regression-test prompt changes.
- Observability: request ids, AI latency/error metrics, token usage per story.
