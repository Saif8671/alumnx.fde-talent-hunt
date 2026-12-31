# Alumnx AI Assistant

A WhatsApp-style AI assistant built for **Alumnx AI Labs** (Hyderabad) for the Alumnx AI FDE Talent Hunt. It combines a pgvector-grounded Knowledge Base chat, resume analysis & job matching via the Alumnx Jobs MCP server, and an analytics dashboard tracking token usage, cost, human feedback, and AI sentiment.

## Live Deployment

- **Production URL**: https://aluminix-hazel.vercel.app

## What the App Does

1. **Knowledge Base Chat (`/`)**:
   - WhatsApp-style UI with conversation history per browser `device_id` (stored in `localStorage`, enforced server-side).
   - Retrieves top-5 relevant chunks from Supabase `pgvector` (`kb_chunks`) using `gemini-embedding-001` (768 dimensions) and answers strictly from those passages using `gemini-3.1-flash-lite` (with automatic fallback to the nearest `flash-lite` model if unavailable).
   - Rewrites short follow-up questions (`kb_rewrite`) before embedding, refuses out-of-KB queries below the similarity threshold (`0.55`) without calling the answer model, and displays source section chips under each answer.
   - Classifies each question and tracks real input/output tokens, latency, and estimated USD cost per stage (`kb_rewrite`, `kb_embed`, `kb_answer`, `classify`, `sentiment`).

2. **Resume Upload & MCP Job Matching (`/api/resume`, `/api/resume/confirm-skill`)**:
   - Accepts `.pdf` (sent as inline file data to Gemini) and `.docx` (extracted in-memory via `mammoth`) up to 5 MB.
   - Never stores raw resume files or full resume text.
   - Connects to the Alumnx Jobs MCP server via `@modelcontextprotocol/sdk`, discovers tool schemas, blocks `post_job`, and runs `search_jobs_by_resume` + 3–4 `search_jobs_by_keyword` queries.
   - Deduplicates and scores jobs deterministically in code (skill overlap, title match, seniority fit; missing info treated as unknown).
   - Queries `kb_chunks` for real skill gaps and suggests a program week only if a chunk meets the similarity threshold.

3. **Feedback, Sentiment & Analytics Dashboard (`/dashboard`)**:
   - Per-message human feedback (`Happy`, `Neutral`, `Not happy`) stored in `feedback`.
   - Automated Flash-Lite conversation sentiment evaluation stored separately in `sentiment_evals` (never merged with or overwriting human feedback).
   - Recharts dashboard with date filtering, KPIs, question category bars, sentiment donut, Human vs AI feedback split, daily token/cost trend, cost by stage, unanswered questions, common missing resume skills, and per-conversation drill-down.

## Architecture Overview

- **Frontend**: Next.js 16 (App Router, TypeScript), Tailwind CSS, Recharts, Lucide icons.
- **Backend**: Next.js Route Handlers (`src/app/api/*`) — all database, Gemini, and MCP calls are server-side only.
- **Database**: Supabase Postgres (`supabase/migrations/001_initial_schema.sql` and `supabase/migrations/002_pgvector_kb_chunks.sql`) accessed via `SUPABASE_SERVICE_ROLE_KEY`.
- **AI & Embeddings**: `@google/genai` SDK (`gemini-3.1-flash-lite` for generation, `gemini-embedding-001` for 768-d embeddings).
- **MCP**: `@modelcontextprotocol/sdk` (`StreamableHTTPClientTransport` with `SSEClientTransport` fallback).

## Setup Steps

1. **Install dependencies**:
   ```bash
   npm install
   ```
2. **Configure environment variables**:
   Copy `.env.example` to `.env.local` and fill in:
   - `GEMINI_API_KEY`
   - `ALUMNX_MCP_URL`
   - `SUPABASE_URL`
   - `SUPABASE_SERVICE_ROLE_KEY`
   - `DASHBOARD_ADMIN_KEY` *(optional)* — if set, `/api/dashboard` requires it in the `x-admin-key` header and `/dashboard` prompts for a passcode (stored in `sessionStorage`). If unset, the dashboard stays open so judges can inspect it without a login.
3. **Run the Supabase migrations in order**:
   Execute these files in your Supabase SQL Editor:
   1. `supabase/migrations/001_initial_schema.sql`
   2. `supabase/migrations/002_pgvector_kb_chunks.sql`
   3. `supabase/migrations/003_question_text.sql`
   4. `supabase/migrations/004_rate_limits.sql` (adds the `rate_limits` table and `increment_rate_limit` atomic RPC: 20 chat/min, 3 resume/10min, 60 feedback/min per device)
   5. `supabase/migrations/005_usage_estimated_flag.sql`
   6. `supabase/migrations/006_conversion_events.sql` (tracks `job_click` and `program_interest` outcome conversions)
4. **Ingest the Knowledge Base**:
   Paste the full 17-page Alumnx Knowledge Base text into `knowledge-base.md` at the project root, then run:
   ```bash
   node --env-file=.env.local scripts/ingest-kb.mjs
   ```
   (You can preview chunking without credentials using `node scripts/ingest-kb.mjs --dry-run`.)
5. **Run locally**:
   ```bash
   npm run dev
   ```

## Chunking Strategy & Why pgvector

- **Chunking Strategy (`scripts/ingest-kb.mjs`)**:
  - Splits `knowledge-base.md` by markdown headings (`#`–`####`) into complete topic chunks targeting **300–500 tokens**.
  - Keeps markdown tables (fees, plans comparison, week-by-week curriculum, prizes) intact inside a single chunk so tabular facts are never severed.
  - Preserves a **one-sentence overlap** between neighboring chunks of the same section.
  - Prefixes every chunk with its full heading hierarchy (e.g. `Programs > AI FDE Accelerator > Curriculum, Week 4`) and stores `section`, `page`, and `chunk_index` metadata.
- **Why pgvector**:
  - Keeps vector storage inside the same Supabase Postgres instance with an HNSW cosine index (`idx_kb_chunks_embedding_hnsw`), avoiding extra infrastructure.
  - Sending only the top 5 relevant passages (~1,500–2,000 tokens) instead of the entire 17-page document (~8,000+ tokens) cuts per-query input tokens by ~75%, lowers latency, and enables exact section source chips and threshold-based refusal (`KB_SIMILARITY_THRESHOLD = 0.55`).

## Measured / Estimated Cost of One Query by Stage

All model names, rates, the manual INR exchange rate (`USD_TO_INR_RATE = 85`, an estimate updated by hand without external rate APIs), and the customer credit budget (`DEFAULT_CREDIT_INR = 50`) live in `src/lib/config/pricing.ts`. Costs are stored in USD in Supabase and converted to INR (`Rs`) with USD alongside when displayed in the UI and CSV exports:
- `gemini-3.1-flash-lite`: \$0.10 / 1M input tokens, \$0.40 / 1M output tokens
- `gemini-embedding-001` (768-d): \$0.15 / 1M input tokens

Typical single KB chat turn:
| Stage | Model | Typical Tokens (In / Out) | Estimated Cost (USD) |
|-------|-------|---------------------------|----------------------|
| `kb_rewrite` (short follow-ups only) | `gemini-3.1-flash-lite` | ~180 / 20 | \$0.000026 |
| `kb_embed` | `gemini-embedding-001` | ~15 / 0 | \$0.000002 |
| `kb_answer` (skipped if < 0.55) | `gemini-3.1-flash-lite` | ~1,800 / 80 | \$0.000212 |
| `classify` | `gemini-3.1-flash-lite` | ~150 / 20 | \$0.000023 |
| `sentiment` (when no human feedback) | `gemini-3.1-flash-lite` | ~300 / 20 | \$0.000038 |
| **Total per answered turn** | | **~2,445 / 140** | **~\$0.000301** |

## How to Run the Seed Script

Populate realistic demo data (marked with `is_seeded = true`):
```bash
node --env-file=.env.local scripts/seed.mjs
```
To remove all seeded rows:
```bash
node --env-file=.env.local scripts/seed.mjs --clean
```

## Health Check Endpoint

- **`GET /api/health`**: Returns JSON with environment variable presence (`true`/`false` only, never values), Supabase connectivity, `kb_chunks` row count, embedding & generation model checks (skipped cleanly if `GEMINI_API_KEY` is unset), and app version. Results are cached for 30 seconds.

## How to Run Tests

See [`TESTS.md`](./TESTS.md) for the unit tests, 25 Knowledge Base / retrieval / guardrail questions, and 3 resume test cases.

- **Unit tests (gap-skill reply matcher)**:
  ```bash
  node --test tests/gap-reply.test.mjs
  ```
- **Static checks**:
  ```bash
  npm run lint
  npx tsc --noEmit
  npm run build
  ```
- **Dry-run KB chunker**:
  ```bash
  node scripts/ingest-kb.mjs --dry-run
  ```

## Design Decisions, Trade-offs & Limits

- **Stateless Resume Parsing (Privacy vs. Talent Pipeline)**:
  - Raw resume files and full resume text are never stored or logged — only structured skills (`skills`, `self_reported_skills`) and a 1–2 sentence summary are saved in `resume_profiles`.
  - **Trade-off**: This maximizes candidate privacy and minimizes PII exposure for the Talent Hunt, but prevents longitudinal tracking ("did a candidate's match score improve after completing an Alumnx cohort?") or proactive re-engagement. At production scale, we would add an **opt-in, consent-gated, encrypted candidate profile store**.
- **Threshold (`0.55`) & Graceful Near-Miss Fallback (`0.45–0.55`)**:
  - Live `TESTS.md` runs showed out-of-KB queries scoring `0.4762–0.5401` and in-KB queries scoring `0.6198–0.7805`, validating `KB_SIMILARITY_THRESHOLD = 0.55`.
  - To avoid a brittle hard cliff when a legitimate query is phrased differently and scores `0.45–0.55`, the assistant surfaces the closest Knowledge Base section(s) and invites rephrasing or `support@alumnx.com` instead of a blunt refusal, while still logging `answered_from_kb: false` and tracking `nearMissRatePct` on `/dashboard`.
- **Input Caps (`5 MB` Resume / `4,000 chars` Chat)**:
  - **5 MB resume cap**: Keeps base64 inline PDF payloads well within Gemini API request limits and Vercel serverless memory/timeout budgets.
  - **4,000-character message cap**: Bounds prompt-injection surface area and per-turn token cost.
- **Pinned Models**: `gemini-3.1-flash-lite` (fallback `gemini-3.5-flash-lite`) and `gemini-embedding-001` (`768`-d) are pinned and verified live in `src/lib/config/pricing.ts`.
- **Outcome Metrics & Automated Alerts**: `/dashboard` tracks returning devices, resumes analyzed, gap-confirmation rate, and `View Job` click conversions (`conversion_events`), and raises automated warning banners if `kb_chunks < 20`, `unansweredRatePct > 30%`, or `nearMissRatePct > 20%`.

## Known Limits & P0 Submission Items

- **P0 — Push to GitHub**: Run `git push origin main` so the repository matches the latest local commits.
- **P0 — Explanation Video**: Record and link the 2–3 minute walkthrough video here before final submission.
- **Embedding token counts**: If Gemini `embedContent` omits `usageMetadata`, `kb_embed` tokens fall back to a `chars / 4` estimate and are flagged with `estimated: true` in `usage_events`.
