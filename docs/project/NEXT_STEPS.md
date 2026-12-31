# Alumnx AI Assistant — Next-Steps Plan (Dec 31 – Jan 3)

**Current Date:** Thursday, 31 December 2026 (11:25 IST)  
**Final Deadline:** Sunday, 3 January 2027, 23:59:59 IST  
**Target Submission Window:** Sunday, 3 January 2027, 18:00 IST (6-hour buffer before deadline)

---

## Day 1: Thursday, 31 December — Stabilize, Verify Deployed Env & Fix P0 Gaps

| # | Task | Owner | Est. Time | Done Criteria |
|---|---|---|---|---|
| 1.1 | Verify Supabase migrations `001`–`006` are all applied on the live Supabase project (especially `006_conversion_events.sql` and `004_rate_limits.sql`). | Owner + Agent | 15 min | `GET /api/dashboard` returns `outcomes` & `kbHealth` without errors; `conversion_events` table exists. |
| 1.2 | Add `export const maxDuration = 60;` to `src/app/api/resume/route.ts` and `src/app/api/chat/route.ts` (and optionally log `embedMetrics` in `resume/route.ts`) to prevent Vercel 10s serverless timeouts on resume upload. | Agent | 20 min | `npm run build` passes; `maxDuration` exported on heavy routes. |
| 1.3 | Re-run static checks (`npm run lint`, `npx tsc --noEmit`, `npm run build`, `node --test tests/gap-reply.test.mjs`) and verify `after()` analytics writes to `question_logs` and `sentiment_evals` locally. | Agent | 20 min | All static/unit checks pass; a test chat turn creates rows in `question_logs` and `usage_events`. |
| 1.4 | Check git history & repo for any leaked secrets (`git log -p` scan for keys/URLs). | Agent | 10 min | Zero secrets, API keys, or `ALUMNX_MCP_URL` found in repo or git history. |
| 1.5 | Push latest commits to GitHub (`git push origin main`) and deploy to Vercel (`npx vercel --yes --prod`) with all env vars set (`GEMINI_API_KEY`, `ALUMNX_MCP_URL`, `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`). | Owner + Agent | 25 min | `https://aluminix-hazel.vercel.app/api/health` returns HTTP 200 with `status: "ok"` and `kbChunksCount: 28`. |

---

## Day 2: Friday, 1 January — Live Production E2E Testing & Measurement

| # | Task | Owner | Est. Time | Done Criteria |
|---|---|---|---|---|
| 2.1 | Run live E2E tests on the **deployed Vercel URL**: KB facts, KB refusal (off-topic), near-miss query, greeting, follow-up rewrite, and `Q14`/`Q15` from `TESTS.md`. | Agent / Owner | 30 min | All tested queries behave as expected on production; `after()` populates `question_logs` and `sentiment_evals`. |
| 2.2 | Run live **resume upload** on the deployed Vercel URL (`.pdf` and `.docx`), verify MCP jobs appear with `fitScore%` and explanations, click `View Job` (`job_click`), and type both `yes` and `no` to the gap question. | Owner + Agent | 30 min | Resume uploads without timeout; typed `yes` updates `self_reported_skills` and re-ranks jobs; `job_click` increments on `/dashboard`. |
| 2.3 | Verify `/dashboard` on the deployed URL: check KPIs, Human vs. AI Feedback split, Cost by Stage, KB Health histogram, CSV export, and per-conversation modal. Clean up noisy test data if `unansweredRatePct > 30%` triggers an unwanted warning banner, or run balanced KB queries. | Owner + Agent | 25 min | `/dashboard` loads cleanly on desktop & mobile with accurate live numbers and no misleading warning banners. |
| 2.4 | Record **measured** test results and **measured** cost per query (from live `usage_events` in Supabase) and update `README.md` & `TESTS.md`. | Agent | 25 min | `README.md` includes exact setup steps, architecture, measured test results, and measured cost per query. |

---

## Day 3: Saturday, 2 January — Reply to Vijender & Record Explanation Video

| # | Task | Owner | Est. Time | Done Criteria |
|---|---|---|---|---|
| 3.1 | Draft and send the reply to **Vijender's email** covering: model (`gemini-3.1-flash-lite` + `gemini-3.5-flash-lite` fallback), system prompt (`ALUMNX_SYSTEM_PROMPT`), retrieval (`top-5`, `0.55` threshold, `0.45–0.55` near-miss), chunking (`300–500` tokens, table-preserving, 28 chunks), vector DB (Supabase `pgvector` HNSW `768`-d `gemini-embedding-001`), and measured cost per query (`~$0.0003/turn`). | Owner (Agent drafts) | 30 min | Email reply sent to Vijender with accurate numbers matching `PROJECT_STATE.md` and `README.md`. |
| 3.2 | Finalize the **2 to 3 minute explanation video script & shot list** (see below) and do a dry-run timing check. | Agent + Owner | 20 min | Script times cleanly between 2:15 and 2:45; no `.env` or keys visible in any browser tab/terminal. |
| 3.3 | Record the 2–3 minute video showing: (1) KB answer + source chips, (2) KB refusal, (3) resume upload + typed `yes`/`no` gap question + job re-rank, (4) `/dashboard` Human vs. AI feedback split + cost by stage. | Owner | 60 min | Clear 1080p MP4/Loom/YouTube unlisted link ready; zero secrets visible. |
| 3.4 | Add the video link to `README.md`, commit, and push to GitHub. | Agent + Owner | 15 min | Video link is live and clickable in GitHub `README.md`. |

### Video Script & Shot List (Target: 2m 30s)
- **0:00–0:25 — Intro & Architecture (Slide or `README.md` / App Home)**: State name, Alumnx AI Assistant for the FDE Talent Hunt, stack (Next.js 16, Gemini `3.1-flash-lite` + `gemini-embedding-001`, Supabase `pgvector`, Alumnx Jobs MCP).
- **0:25–0:55 — KB Chat, Grounding & Refusal (`/`)**: Ask *"When does the AI FDE Accelerator run?"* → show grounded answer, `Sources:` chips, and token/cost pill. Then ask *"Does Alumnx offer a PhD in Robotics?"* → show strict refusal with no hallucination and no source chips.
- **0:55–1:45 — Resume Upload & Gap Question (`/`)**: Drag-and-drop a PDF resume → show extracted skills bar, top 5 deterministically scored jobs (`fitScore%` + 1-line reason), and the gap question. Type `"Yes, I have"` → show `(Self-reported)` amber pill and updated job ranking. Mention `post_job` is blocked in code and raw resumes are never stored.
- **1:45–2:25 — Analytics Dashboard (`/dashboard`)**: Show KPIs, Question Types, **Human Feedback vs. AI Sentiment** kept strictly separate, Cost by Stage (`kb_rewrite`, `kb_embed`, `kb_answer`, `classify`, `sentiment`), KB Health similarity histogram, and click one conversation to show the per-query breakdown.
- **2:25–2:35 — Closing**: Recap deployed URL, GitHub repo, and measured cost (~`$0.0003` per KB turn).

---

## Day 4: Sunday, 3 January — Final Smoke Check & Submission

| # | Task | Owner | Est. Time | Done Criteria |
|---|---|---|---|---|
| 4.1 | Run final smoke test in an **incognito browser** on `https://aluminix-hazel.vercel.app`: `/api/health`, 1 KB question, 1 refusal, `/dashboard`. | Owner | 20 min | Everything loads fast and cleanly in a fresh session with no console/server errors. |
| 4.2 | Verify GitHub repo is public/accessible, `README.md` has deployed URL + video link + setup steps + measured results, and `git status` is clean. | Owner + Agent | 10 min | Repo matches deployed Vercel build. |
| 4.3 | Submit the **final submission form** (Deployed URL, GitHub URL, Video URL). **Target: by 18:00 IST** (well before 23:59:59 IST). | Owner | 15 min | Submission confirmation received. |

---

## What to Cut If Time Runs Short (In Order)
1. **Skip `embedMetrics` logging fix** in `resume/route.ts` (minor ~15-token delta; already negligible).
2. **Skip re-running Q14/Q15** in `TESTS.md` if live Vercel smoke tests already pass KB + refusal + resume.
3. **Use Loom/single-take screen recording** instead of edited video — clarity and showing all 4 required flows matter more than video polish.

## 3 Small Improvements That Would Impress the Customer (Only If Time Allows)
1. **Export `maxDuration = 60`** on `/api/resume` and `/api/chat` (actually recommended in Day 1 as a reliability safeguard).
2. **One-click "Clear Test / Seeded Data" or "Hide Unanswered Test Rows" polish** on `/dashboard` so judges see clean production metrics without the 50% unanswered alert.
3. **Show `kb_embed` + `kb_answer` stage breakdown** directly inside the chat bubble's expandable usage drawer (currently shows combined message totals).

*(Note: Do NOT add login, payments, or multi-tenant features — they risk breaking the working product before submission.)*
