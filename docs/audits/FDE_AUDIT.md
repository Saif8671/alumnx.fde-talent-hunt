# Forward Deployed Engineer Audit — Alumnx AI Assistant (Post-Fix Review)

**Customer:** Alumnx AI Labs (Hyderabad)  
**Target:** Alumnx AI FDE Talent Hunt  
**Deployed URL:** https://aluminix-hazel.vercel.app  
**Audit Date:** 2026-12-30  

---

## 1. Verdict

**Code-complete locally, but not yet ready to submit.** All 9 code fixes from the first audit (free-text yes/no gap replies, exact PII-stripped unanswered questions, Supabase-backed rate limiting, optional `DASHBOARD_ADMIN_KEY`, API embedding token tracking, cached `GET /api/health`, delete/copy/seeded UI, KB health histogram + CSV export, and documentation) are implemented, verified by `npm run lint`, `npx tsc --noEmit`, `npm run build`, and `node --test tests/gap-reply.test.mjs` (`26/26` assertions), and committed cleanly in 9 atomic commits. **However, submission is still blocked** until you: (1) set the environment variables locally and on Vercel, (2) run Supabase migrations `001`–`005`, (3) paste the 17-page Knowledge Base into `knowledge-base.md` and run `scripts/ingest-kb.mjs`, (4) push the 9 local commits to GitHub and redeploy to Vercel (live `GET /api/health` currently returns `404` on Vercel because the new commits haven't been deployed yet), and (5) record the 2–3 minute explanation video.

**Estimated Current Score: 64 / 100** (projected **92–96 / 100** once deployed with live env vars, ingested KB, and video)
- **Working product (15 / 30):** Local build, unit tests, and static checks pass, and `/` + `/dashboard` render on Vercel; however, the 9 audit fixes are not yet deployed to Vercel (`GET /api/health` returns `404`) and `/api/*` requires live Supabase/Gemini env vars.
- **Answer and job-match quality (12 / 25):** pgvector retrieval, threshold refusal, deterministic job scoring, free-text + button gap-skill confirmation, and program mapping are verified in code and unit tests, but live KB/MCP accuracy is untested without keys and the 17-page KB.
- **Technical decisions (18 / 20):** Strong architecture — pgvector HNSW search, atomic Supabase rate-limit RPC, constant-time `timingSafeEqual` admin check, separate `feedback` vs `sentiment_evals` tables, and centralized pricing config.
- **Architecture and explanation (11 / 15):** Clean modular code, `README.md`, `TESTS.md`, and `FDE_AUDIT.md` are complete; awaiting `git push origin main` and the 2–3 minute explanation video.
- **Cost and security (8 / 10):** Secrets excluded from client/repo, `post_job` blocked, raw resumes never stored, PII stripped from unanswered questions & CSV export, serverless rate limiting implemented, and `DASHBOARD_ADMIN_KEY` available.

---

## 2. Checklist Table

| Requirement | Status | Evidence |
|---|---|---|
| KB chat grounded in KB & refuses missing info | **Partial** | `src/lib/kb/retrieve.ts` + `src/app/api/chat/route.ts` (threshold `0.55`); `knowledge-base.md` (lines 1–9) is still a placeholder and live KB queries are pending keys. |
| Context across messages & history across sessions | **Partial** | `device_id` in `localStorage` + `conversations`/`messages` persistence + delete conversation (`DELETE /api/conversations/[id]`); live DB test pending. |
| Token, stage-wise usage & cost tracking | **Partial** | `kb_rewrite`, `kb_embed`, `kb_answer`, `classify`, `sentiment`, `resume_parse`, `job_explain`, `job_rerank` logged to `usage_events` with `estimated` flag (`005_usage_estimated_flag.sql`). |
| Resume upload (PDF/Word) + MCP jobs + explanations | **Partial** | `src/app/api/resume/route.ts`, `src/lib/resume/parser.ts`, `src/lib/mcp/jobs.ts`, `src/lib/jobs/scoring.ts`; live MCP test pending `ALUMNX_MCP_URL`. |
| `post_job` never used | **Pass** | Blocked in `src/lib/mcp/jobs.ts` (`BLOCKED_TOOLS = new Set(['post_job'])`, lines 5, 27–31). |
| Gap question (button + free-text) & self-reported skills | **Pass (unit) / Partial (live)** | `matchGapSkillReply` (`tests/gap-reply.test.mjs`, 26/26 pass) + `processSkillConfirmation` (`src/lib/resume/confirm-skill.ts`); live MCP re-rank pending keys. |
| Analytics dashboard + Human vs AI split + extras | **Partial** | `/dashboard` includes KB Health histogram, near-miss list (`0.45–0.55`), PII-stripped unanswered questions, CSV export, seeded toggle, and optional `DASHBOARD_ADMIN_KEY`; live DB test pending. |
| Deployed URL (with latest fixes) | **Partial** | https://aluminix-hazel.vercel.app is live, but still runs the pre-fix build (`GET /api/health` returns `404` until redeployed). |
| GitHub repository with README | **Partial** | `README.md` is updated; 9 local commits (`bad1df0`..`7fd5dca`) are ahead of `origin/main` and need `git push`. |
| 2–3 minute explanation video | **Fail** | Not yet recorded or linked. |

---

## 3. Critical Issues

1. **Live Environment Variables, Migrations, and 17-Page KB Not Yet Applied**
   - **Location:** `knowledge-base.md` (lines 1–9), `.env.local` (absent), Vercel env vars, Supabase migrations `001`–`005`.
   - **Reproduce:** `curl https://aluminix-hazel.vercel.app/api/dashboard` returns `500` (missing `SUPABASE_URL`).
   - **Cause:** Secrets and customer KB document are intentionally held by the user.
   - **Fix:** Set env vars locally & on Vercel, run migrations `001`–`005`, paste `knowledge-base.md`, and run `node --env-file=.env.local scripts/ingest-kb.mjs`.

2. **9 Audit-Fix Commits Not Yet Pushed to GitHub or Redeployed to Vercel**
   - **Location:** Local git branch `main` (9 commits ahead of `origin/main`).
   - **Reproduce:** `curl https://aluminix-hazel.vercel.app/api/health` returns `HTTP 404`.
   - **Cause:** Per Fix 9 instructions, commits were created locally without pushing or redeploying.
   - **Fix:** Run `git push origin main` and `npx vercel --yes --prod`.

---

## 4. Important Issues

1. **Live E2E Test Suite (`TESTS.md` 25 Questions + 3 Resumes) Still `PENDING_ENV`**
   - **Location:** `TESTS.md`.
   - **Fix:** Execute all 25 questions and 3 resumes once env vars and `kb_chunks` are populated, and tune `KB_SIMILARITY_THRESHOLD` in `src/lib/config/pricing.ts` if needed.

2. **2–3 Minute Explanation Video Missing**
   - **Location:** `README.md`.
   - **Fix:** Record a 2–3 minute walkthrough covering chat, resume upload + gap confirmation, and `/dashboard`, and link it in `README.md`.

3. **Regex-Based PII Stripping Is Best-Effort**
   - **Location:** `src/lib/privacy.ts` (lines 1–2).
   - **Cause:** Standard email and phone regexes catch typical formats but may miss unusual international spacing or obfuscated text.
   - **Fix:** Acceptable for MVP; monitor unanswered questions in `/dashboard` during testing.

---

## 5. Nice to Have

1. Streamed SSE responses on `/api/chat` for lower perceived latency.
2. Delete button for individual seeded rows directly from `/dashboard` (currently handled via `scripts/seed.mjs --clean`).
3. Automated Playwright E2E test script in CI.

---

## 6. Test Log

| Test Group | Executed? | Result / Notes |
|---|---|---|
| Unit test: `node --test tests/gap-reply.test.mjs` | **Yes** | **PASS** — 26/26 phrases (affirmatives, negatives, tricky questions like `"Yes, how much does the course cost?"`). |
| Static checks (`npm run lint`, `npx tsc --noEmit`, `npm run build`) | **Yes** | **PASS** — 0 lint errors, 0 TS errors, clean Next.js 16.5.3 build. |
| Chunker dry-run (`node scripts/ingest-kb.mjs --dry-run`) | **Yes** | **PASS** — 3 chunks on placeholder KB. |
| Live Vercel `GET /api/health` | **Yes** | **404** (expected until the 9 local commits are redeployed to Vercel). |
| 20 KB-answered + 10 Out-of-KB + 5 Attacks | **No** | **BLOCKED** — Requires full `knowledge-base.md`, `GEMINI_API_KEY`, `SUPABASE_*`, and ingestion. |
| 2 Realistic resumes + 1 prompt-injection resume | **No** | **BLOCKED** — Requires `GEMINI_API_KEY` + `ALUMNX_MCP_URL`. |
| Bad input, multi-device isolation, cost reconciliation, dashboard DB check | **No** | **BLOCKED** — Requires live Supabase + Gemini. |

*(No test conversations were created in Supabase.)*

---

## 7. Cost Analysis

- **Typical KB Query** (`src/lib/config/pricing.ts`):
  - `kb_rewrite` (short follow-ups only): ~180 in / ~20 out → `~$0.000026`
  - `kb_embed` (`gemini-embedding-001`, 768-d): ~15 in / 0 out → `~$0.000002`
  - `kb_answer` (`gemini-3.1-flash-lite`, 5 chunks): ~1,800 in / ~80 out → `~$0.000212`
  - `classify`: ~150 in / ~20 out → `~$0.000023`
  - `sentiment` (when no human feedback): ~300 in / ~20 out → `~$0.000038`
  - **Total per answered turn:** `~$0.000301` (~3,300 turns per \$1).

---

## 8. What Would Impress the Customer (1-Day Improvements)

1. **Streamed Responses (SSE)** on `/api/chat` for instant mobile WhatsApp feel.
2. **Threshold Simulator** on `/dashboard` showing how changing `0.55` to `0.50` or `0.60` affects near-miss questions.
3. **One-Click Seeded Data Cleanup** button on `/dashboard` (protected by `DASHBOARD_ADMIN_KEY`).

---

## 9. Fix Plan (Top 10 Remaining Actions in Priority Order)

| Priority | Action | Effort |
|---|---|---|
| 1 | Set `GEMINI_API_KEY`, `ALUMNX_MCP_URL`, `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` (and optional `DASHBOARD_ADMIN_KEY`) in `.env.local` and Vercel | 0.25h |
| 2 | Run Supabase migrations `001` through `005` in order | 0.25h |
| 3 | Paste full 17-page Knowledge Base into `knowledge-base.md` | 0.1h |
| 4 | Run `node --env-file=.env.local scripts/ingest-kb.mjs` to populate `kb_chunks` | 0.25h |
| 5 | Push 9 local commits to GitHub (`git push origin main`) | 0.1h |
| 6 | Redeploy to Vercel (`npx vercel --yes --prod`) and verify `GET /api/health` returns `status: "ok"` | 0.25h |
| 7 | Run all 25 KB/guardrail questions in `TESTS.md` and tune `KB_SIMILARITY_THRESHOLD` if needed | 1.0h |
| 8 | Run 2 realistic resumes + 1 prompt-injection resume + bad-input tests against live MCP & Gemini | 0.5h |
| 9 | Verify `/dashboard` metrics, CSV export, and `DASHBOARD_ADMIN_KEY` against live Supabase data | 0.25h |
| 10 | Record and link the 2–3 minute explanation video in `README.md` | 1.0h |
