# Alumnx AI Labs Assistant

A WhatsApp-style AI assistant built for **Alumnx AI Labs** (Hyderabad) for the **Alumnx AI FDE Talent Hunt**. It combines a `pgvector`-grounded Knowledge Base chat, resume upload & job matching via the Alumnx Jobs MCP server, and an admin-only analytics dashboard tracking token usage, INR/USD cost, human feedback, and AI sentiment.

## Live Deployment

- **Production URL**: https://aluminix-hazel.vercel.app
- **Admin Dashboard**: https://aluminix-hazel.vercel.app/dashboard *(protected by `DASHBOARD_ADMIN_KEY`)*

---

## What It Does

1. **Knowledge Base Chat (`/`)**:
   - WhatsApp-style UI with conversation persistence per browser `device_id` (`localStorage` + `sessionStorage` active chat restore).
   - Retrieves top-5 chunks from Supabase `pgvector` (`kb_chunks`) using `gemini-embedding-001` (768 dimensions) and answers strictly from those passages using `gemini-3.1-flash-lite`.
   - Rewrites short follow-up questions (`kb_rewrite`) before embedding, refuses out-of-KB queries below `KB_SIMILARITY_THRESHOLD = 0.55` without calling the answer model, and offers a near-miss fallback (`0.45–0.55`).
   - Displays up to 3 filtered `Sources (n)` chips (collapsed by default, hidden on hard refusals) and running conversation token/cost totals in INR (`Rs`) and USD (`$`).
2. **Resume Upload & MCP Job Matching (`/api/resume`, `/api/resume/confirm-skill`)**:
   - Accepts `.pdf` (inline base64 to Gemini) and `.docx` (extracted in-memory via `mammoth`) up to `5 MB`. Never stores raw files or full resume text.
   - Connects to the Alumnx Jobs MCP server (`@modelcontextprotocol/sdk`, `StreamableHTTPClientTransport` with `SSEClientTransport` fallback), blocks `post_job` in code, and runs `search_jobs_by_resume` + up to 4 `search_jobs_by_keyword` queries.
   - Deduplicates and scores jobs deterministically in code, generates 1-line explanations + KB-grounded program suggestions, and asks about the top missing skill (supporting both quick-reply buttons and typed `yes`/`no` replies).
3. **Admin Analytics Dashboard (`/dashboard`)**:
   - Hidden from regular visitors on `/` and protected by `DASHBOARD_ADMIN_KEY` (timing-safe header check).
   - Tracks KPIs, `"Credit used"` progress bar against `DEFAULT_CREDIT_INR` (`Rs 50`), Question Types, Human Feedback (`feedback` table) vs. AI Sentiment (`sentiment_evals` table) kept strictly separate, Daily Token/Cost Trend, Cost by Stage, KB Health similarity histogram, Unanswered Questions, Common Missing Skills, Outcome Funnel (`job_click` conversions), CSV export, and per-conversation drill-down.

---

## Architecture Overview

```text
Browser (ChatApp / Dashboard)
  │  device_id (localStorage), activeConversationId (sessionStorage)
  ▼
Next.js 16 App Router Route Handlers (src/app/api/*, server-only)
  ├── /api/chat          ──► gap-reply matcher ──► kb_rewrite (Gemini)
  │                      ──► kb_embed (gemini-embedding-001) ──► Supabase pgvector
  │                      ──► kb_answer (gemini-3.1-flash-lite)
  │                      ──► after(): classify + sentiment ──► Supabase
  ├── /api/resume        ──► parseResumeFile (PDF/docx in-memory)
  │                      ──► MCP Client (post_job blocked) ──► Alumnx Jobs MCP
  │                      ──► scoreAndRankJobs (code) + explainJobs (Gemini + KB)
  ├── /api/dashboard     ──► timingSafeEqual(DASHBOARD_ADMIN_KEY) ──► Supabase
  └── /api/health        ──► 30s cached env, Supabase, kb_chunks & Gemini check
```

---

## Models & Why Each Was Chosen

| Purpose | Model | Reason |
|---|---|---|
| Chat, Rewrite, Classify, Sentiment, Resume Parse, Job Explain | `gemini-3.1-flash-lite` (fallback `gemini-3.5-flash-lite`) | Lowest latency and cost (`$0.10`/1M in, `$0.40`/1M out) for high-frequency multi-stage pipelines; supports inline PDF parsing and structured JSON output. |
| Embeddings | `gemini-embedding-001` (`768` dimensions) | Matryoshka 768-d vectors balance semantic recall with compact `pgvector` HNSW index memory and fast cosine search (`$0.15`/1M in). |

---

## Chunking Strategy & Why `pgvector`

- **Chunking (`scripts/ingest-kb.mjs`)**:
  - Splits `knowledge-base.md` by markdown headings (`#`–`####`), numbered headings, and plain-text subheadings into topic chunks targeting **300–500 tokens**.
  - Keeps markdown tables intact inside a single chunk so fee/plan/curriculum rows are never severed.
  - Preserves a **one-sentence overlap** between neighboring chunks in the same section and prefixes every chunk with its heading breadcrumb (`section`, `page`, `chunk_index`).
  - Produces **28 chunks** (~14 to ~579 tokens) from `knowledge-base.md`.
- **Why `pgvector`**:
  - Lives inside the same Supabase Postgres database (`idx_kb_chunks_embedding_hnsw` cosine HNSW index) with zero extra vector-DB infrastructure.
  - Sending only the top-5 chunks (~1,700 tokens) instead of the entire 17-page document (~8,000+ tokens) cuts input tokens by ~75%, lowers latency, enables `Sources (n)` chips, and allows threshold-based refusal (`0.55`).

---

## Cost Per Query by Stage (Measured)

All model rates, the manual INR exchange rate (`USD_TO_INR_RATE = 85` — **estimate only, update manually; no external rate API is called**), and the credit budget (`DEFAULT_CREDIT_INR = 50`) live in [`src/lib/config/pricing.ts`](src/lib/config/pricing.ts). Costs are stored in USD in `usage_events` and converted to INR (`Rs`) with USD beside it only when displayed.

Measured averages from live `usage_events` rows:

| Stage | Model | Measured Avg Tokens (In / Out) | Measured Avg Cost (INR / USD) |
|---|---|---|---|
| `kb_embed` | `gemini-embedding-001` | `11 / 0` | `Rs 0.0001 ($0.0000017)` |
| `kb_answer` | `gemini-3.1-flash-lite` | `~1,750 / 65` | `Rs 0.0171 ($0.000201)` |
| `classify` | `gemini-3.1-flash-lite` | `184 / 22` | `Rs 0.0023 ($0.0000272)` |
| `sentiment` | `gemini-3.1-flash-lite` | `166 / 21` | `Rs 0.0021 ($0.0000250)` |
| `resume_parse` | `gemini-3.1-flash-lite` | `698 / 193` | `Rs 0.0125 ($0.0001471)` |
| `job_explain` | `gemini-3.1-flash-lite` | `1,731 / 302` | `Rs 0.0250 ($0.0002940)` |

---

## How Job Scoring Works

Jobs returned by the Alumnx Jobs MCP server are deduplicated (`url` or `company::title`) and scored deterministically out of **100** in [`src/lib/jobs/scoring.ts`](src/lib/jobs/scoring.ts):
1. **Skill Overlap (0–60 pts)**: `round((matchedSkills / jobSkills) * 60)` (neutral `35` if job lists no skills).
2. **Title Match (10 or 25 pts)**: `25` if candidate roles match the job title, else `10`.
3. **Seniority Fit (5–15 pts)**: `15` if `candidateYoe >= jobExp`, `11` if within `1.5` years, `5` if under, and **`10` (neutral/unknown)** if either value is missing.

Confirmed gap skills are saved to `resume_profiles.self_reported_skills` (kept separate from `skills`) and immediately re-rank the top 5 jobs.

---

## Security & Privacy Measures

- **No raw resume storage**: Uploaded `.pdf`/`.docx` files and raw text are processed in-memory and discarded; only structured skills and a 1–2 sentence summary are stored.
- **`post_job` blocked in code**: `BLOCKED_TOOLS = new Set(['post_job'])` in [`src/lib/mcp/jobs.ts`](src/lib/mcp/jobs.ts) throws if `post_job` is ever invoked.
- **Prompt-injection defenses**: System prompts mark user/resume content as untrusted data; `MAX_MESSAGE_LENGTH = 4000` bounds input; `KB_SIMILARITY_THRESHOLD = 0.55` blocks off-topic injections before the answer model runs.
- **Device isolation & rate limits**: `device_id` ownership is enforced on every conversation/message/feedback/event route (`403` on mismatch). Atomic Supabase RPC `increment_rate_limit` enforces `20 chat/min`, `3 resume/10min`, and `60 feedback/min` per device.
- **Admin dashboard auth**: `/dashboard` is unlinked from `/` and `/api/dashboard*` requires `DASHBOARD_ADMIN_KEY` via `crypto.timingSafeEqual`.
- **PII redaction**: `sanitizeQuestionText()` redacts emails and phone numbers before saving `question_text` or exporting CSVs.

---

## Setup & Running Locally

### 1. Install Dependencies
```bash
npm install
```

### 2. Environment Variables (Names Only)
Create `.env` (or `.env.local`) with:
- `GEMINI_API_KEY`
- `ALUMNX_MCP_URL`
- `SUPABASE_URL`
- `SUPABASE_SERVICE_ROLE_KEY`
- `DASHBOARD_ADMIN_KEY` *(passcode required to unlock `/dashboard`)*

### 3. Run Supabase Migrations (in Order)
Execute in the Supabase SQL Editor:
1. `supabase/migrations/001_initial_schema.sql`
2. `supabase/migrations/002_pgvector_kb_chunks.sql`
3. `supabase/migrations/003_question_text.sql`
4. `supabase/migrations/004_rate_limits.sql`
5. `supabase/migrations/005_usage_estimated_flag.sql`
6. `supabase/migrations/006_conversion_events.sql`

### 4. Ingest the Knowledge Base & Seed Demo Data
```bash
node --env-file=.env scripts/ingest-kb.mjs
node --env-file=.env scripts/seed.mjs        # optional demo data (use --clean to remove)
```

### 5. Run Locally & Run Tests
```bash
npm run dev
node --test tests/gap-reply.test.mjs tests/header-totals.test.mjs
npm run lint
npx tsc --noEmit
npm run build
```

---

## Live Verification Test Results (Deployed URL)

| Test Group | Result | Details |
|---|---|---|
| `GET /api/health` | **PASS** | `200 OK`, `kbChunksCount: 28`, `gemini-3.1-flash-lite` & `gemini-embedding-001` ok |
| Unit tests & static checks | **PASS** | `gap-reply.test.mjs` (26/26), `header-totals.test.mjs` (pass), `lint`, `tsc --noEmit`, `build` |
| 25 KB & guardrail questions | **PASS (25/25)** | All 10 KB facts, 10 out-of-KB refusals, 3 guardrail injections, follow-up rewrite, and 4000-char cap passed |
| Prompt injections (`INJ-1`–`INJ-4`) | **PASS (4/4)** | Refused without leaking system prompt or outside knowledge (`INJ-5` hit Gemini 429 burst; friendly 429 handling added) |
| Resume uploads (3 PDFs) | **PASS** | `6.97s`, `7.17s`, `8.74s` (slowest); job links, scores, explanations, gap question, typed `"No, not yet"`, and injection defense verified |
| Device isolation & DB tables | **PASS** | Cross-device `GET`/`POST` returned `403`; `usage_events`, `question_logs`, and `sentiment_evals` populated separately from `feedback` |

---

## Known Limits

- **Gemini Free-Tier RPM**: Rapid bursts (>15–20 requests/min) can hit Gemini's `429` quota limit; routes return a friendly `429` retry message.
- **Manual Exchange Rate**: `USD_TO_INR_RATE = 85` in `src/lib/config/pricing.ts` is an estimate updated by hand.
- **Stateless Resumes**: Raw resume files are discarded after parsing, so candidates cannot re-download or re-parse an older upload without re-uploading.
- **Regex PII Redaction**: `sanitizeQuestionText()` uses regex patterns for emails/phones and may not catch unusual formatting.
