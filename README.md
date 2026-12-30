# Alumnx AI Assistant

A WhatsApp-style AI assistant built for **Alumnx AI Labs** (Hyderabad) for the Alumnx AI FDE Talent Hunt. It combines a strictly grounded Knowledge Base chat, resume analysis & job matching via the Alumnx Jobs MCP server, and an analytics dashboard tracking token usage, cost, human feedback, and AI sentiment.

## Live Deployment

- **Production URL**: https://aluminix-hazel.vercel.app

## What the App Does

1. **Knowledge Base Chat (`/`)**:
   - WhatsApp-style UI with conversation history per browser `device_id` (stored in `localStorage`, enforced server-side).
   - Answers strictly from `knowledge-base.md` using Gemini (`gemini-2.5-flash`), and replies `"I could not find that in the Alumnx Knowledge Base."` when information is absent.
   - Classifies each question (`Programs and Courses`, `Job Opportunities`, `Admission and Cohorts`, `Career Guidance`, `Talent Hunt`, `Others`) and flags `answered_from_kb` using `gemini-2.5-flash-lite`.
   - Tracks real input/output tokens, latency, and estimated USD cost per message and per conversation.

2. **Resume Upload & MCP Job Matching (`/api/resume`, `/api/resume/confirm-skill`)**:
   - Accepts `.pdf` (sent as inline file data to Gemini) and `.docx` (extracted in-memory via `mammoth`) up to 5 MB.
   - Never stores raw resume files or full resume text.
   - Connects to the Alumnx Jobs MCP server via `@modelcontextprotocol/sdk`, discovers tool schemas, blocks `post_job`, and runs `search_jobs_by_resume` + 3–4 `search_jobs_by_keyword` queries.
   - Deduplicates and scores jobs deterministically in code (skill overlap, title match, seniority fit; missing info treated as unknown).
   - Asks targeted gap questions; confirming a skill adds it to `self_reported_skills` (labelled separately from resume-backed skills) and re-ranks jobs.

3. **Feedback, Sentiment & Analytics Dashboard (`/dashboard`)**:
   - Per-message human feedback (`Happy`, `Neutral`, `Not happy`) stored in `feedback`.
   - Automated `gemini-2.5-flash-lite` conversation sentiment evaluation stored separately in `sentiment_evals` (never merged with or overwriting human feedback).
   - Recharts dashboard with date filtering, KPIs, question category bars, sentiment donut, Human vs AI feedback split, daily token/cost trend, cost by stage, unanswered questions, common missing resume skills, and per-conversation drill-down.

## Architecture Overview

- **Frontend**: Next.js 16 (App Router, TypeScript), Tailwind CSS, Recharts, Lucide icons.
- **Backend**: Next.js Route Handlers (`src/app/api/*`) — all database, Gemini, and MCP calls are server-side only.
- **Database**: Supabase Postgres (`supabase/migrations/001_initial_schema.sql`) accessed via `SUPABASE_SERVICE_ROLE_KEY`.
- **AI**: `@google/genai` SDK (`gemini-2.5-flash` for chat/resume/explanations, `gemini-2.5-flash-lite` for classification & sentiment).
- **MCP**: `@modelcontextprotocol/sdk` (`StreamableHTTPClientTransport` with `SSEClientTransport` fallback).

## Setup Steps

1. **Install dependencies**:
   ```bash
   npm install
   ```
2. **Configure environment variables**:
   Copy `.env.example` to `.env.local` and fill in the values (never commit `.env.local`):
   - `GEMINI_API_KEY`
   - `ALUMNX_MCP_URL`
   - `SUPABASE_URL`
   - `SUPABASE_SERVICE_ROLE_KEY`
3. **Add the Knowledge Base**:
   Paste the full 17-page Alumnx Knowledge Base text into `knowledge-base.md` at the project root.
4. **Run the Supabase migration**:
   Execute `supabase/migrations/001_initial_schema.sql` in your Supabase SQL Editor.
5. **Run locally**:
   ```bash
   npm run dev
   ```

## How to Run the Seed Script

Populate realistic demo data (marked with `is_seeded = true`):
```bash
node --env-file=.env.local scripts/seed.mjs
```
To remove all seeded rows:
```bash
node --env-file=.env.local scripts/seed.mjs --clean
```

## How to Run Tests

See [`TESTS.md`](./TESTS.md) for the 25 Knowledge Base / guardrail questions and 3 resume test cases (including prompt-injection testing).

- **Static checks (typecheck & build)**:
  ```bash
  npx tsc --noEmit
  npm run build
  ```
- **Live E2E tests**: Once `.env.local` and `knowledge-base.md` are populated, run the queries and resume uploads listed in `TESTS.md` against `http://localhost:3000` (or the Vercel deployment) and record `PASS` / `FAIL`.

## Design Decisions & Token Cost Tracking

- **Full-document system prompt vs. vector RAG**: At ~17 pages, the Knowledge Base fits comfortably inside Gemini's context window, avoiding chunking boundary errors and keeping answers strictly grounded.
- **Deterministic job scoring**: Job ranking is computed in TypeScript (`src/lib/jobs/scoring.ts`) rather than by an LLM, making scores reproducible and transparent while reserving Gemini for structured resume extraction and 1-line explanations.
- **Centralized pricing table**: All model rates live in `src/lib/config/pricing.ts`. Every Gemini call logs `input_tokens`, `output_tokens`, `cost_usd`, `latency_ms`, and `stage` to `usage_events` using `usageMetadata` from the API response.
- **Strict data separation**: Human ratings (`feedback`) and AI sentiment (`sentiment_evals`) are stored in separate tables and displayed separately on `/dashboard`.
