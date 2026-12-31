# Alumnx AI Labs Assistant

An AI assistant for Alumnx AI Labs that answers questions from a Supabase `pgvector` knowledge base, parses resumes, matches candidates with jobs through the Alumnx Jobs MCP server, and provides a protected usage dashboard.

## Features

- Knowledge-base chat with retrieval, source chips, follow-up rewriting, and out-of-scope refusal.
- In-memory PDF/DOCX resume parsing and deterministic job scoring.
- MCP job search with `post_job` blocked in application code.
- Admin dashboard for usage, cost, feedback, sentiment, retrieval health, and conversions.
- Device isolation, rate limits, PII redaction, and prompt-injection safeguards.

## Tech stack

Next.js 16 App Router, React 19, TypeScript, Tailwind CSS 4, Google Gemini, Supabase Postgres with `pgvector`, the Model Context Protocol SDK, and Recharts.

## Repository layout

```text
src/app/                 Pages and API route handlers
src/components/          Client-facing React components
src/lib/                 Server-side domain modules and integrations
scripts/                 Knowledge-base ingestion and demo-data seeding
tests/                   Node test-runner tests
supabase/migrations/     Ordered database migrations
public/                  Static assets
docs/audits/             Audit and review records
docs/project/            Submission, test, and project-state notes
docs/media/              Presentation and voice scripts
knowledge-base.md        Source content for ingestion
```

## Prerequisites

- Node.js 20 or newer
- npm
- A Supabase project with the `pgvector` extension available
- Gemini API access
- Access to the Alumnx Jobs MCP endpoint

## Setup

1. Install dependencies:

   ```bash
   npm install
   ```

2. Copy `.env.example` to `.env.local` and fill in the values:

   ```text
   GEMINI_API_KEY=
   ALUMNX_MCP_URL=
   SUPABASE_URL=
   SUPABASE_SERVICE_ROLE_KEY=
   DASHBOARD_ADMIN_KEY=
   ```

   Never commit `.env`, `.env.local`, API keys, service-role keys, or credentials.

3. Apply the migrations in `supabase/migrations/` in numeric order using the Supabase SQL Editor.

4. Ingest the knowledge base. This requires the Gemini and Supabase variables:

   ```bash
   node --env-file=.env.local scripts/ingest-kb.mjs
   ```

   Use `node scripts/ingest-kb.mjs --dry-run` to validate chunking without external services.

5. Optionally seed demo conversations:

   ```bash
   node --env-file=.env.local scripts/seed.mjs
   ```

## Run and verify

```bash
npm run dev
npm test
npm run lint
npm run type-check
npm run build
```

The application is available at `http://localhost:3000`; the dashboard is at `/dashboard` and requires `DASHBOARD_ADMIN_KEY`.

## Architecture notes

The browser UI calls route handlers under `src/app/api/`. Chat retrieval embeds the question, searches the top five `kb_chunks`, and sends only the selected context to Gemini. Resume processing keeps uploaded files in memory, extracts structured candidate data, queries the MCP server, and ranks results in `src/lib/jobs/scoring.ts`. Supabase stores structured application data and usage metrics; raw resume files are not persisted.

Pricing constants and the manual USD-to-INR conversion rate are defined in `src/lib/config/pricing.ts`. The ingestion strategy and security rationale are documented in [`docs/project/PROJECT_STATE.md`](docs/project/PROJECT_STATE.md) and [`docs/audits/FDE_AUDIT.md`](docs/audits/FDE_AUDIT.md).

## Deployment

The production deployment is currently documented at <https://aluminix-hazel.vercel.app>. Configure all environment variables in the deployment provider before running the health check at `/api/health`.

## Known limitations

- Gemini free-tier bursts can return HTTP 429 responses.
- The USD-to-INR exchange rate is a manually maintained estimate.
- Resumes are stateless and must be uploaded again for reprocessing.
- Regex-based PII redaction may not catch unusual formatting.

Additional historical test evidence and submission notes are in [`docs/project/TESTS.md`](docs/project/TESTS.md) and [`docs/project/SUBMISSION.md`](docs/project/SUBMISSION.md).
