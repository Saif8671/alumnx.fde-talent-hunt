# Alumnx AI Assistant — Project State & Verification Report

**As of:** 2026-12-31 (Thursday)  
**Repository:** `e:\saif\projects made\building\aluminix` (`main` branch, up to date with `origin/main`, clean working tree)  
**Latest Commit:** `2256230` (`fix: hide sources on KB refusals and defer analytics via after() to cut latency`)

> **Verification Legend**
> - **[Verified: Live Run]** — Confirmed by running the app/script/command in this session.
> - **[Verified: Unit Test / Static]** — Confirmed by `node --test`, `npm run lint`, `npx tsc --noEmit`, or `npm run build` in this session.
> - **[Verified: Code Only]** — Confirmed by reading source files; not executed end-to-end in this session (e.g., live chat turn, live resume upload, or live Vercel deployment).

---

## Verification Summary (Executed in This Session)

| Check | Command / Action | Result |
|---|---|---|
| Unit tests | `node --test tests/gap-reply.test.mjs` | **PASS** — 1 suite, 26/26 assertions |
| Linter | `npm run lint` | **PASS** — 0 errors, 0 warnings |
| TypeScript | `npx tsc --noEmit` | **PASS** — 0 errors |
| Production build | `npm run build` | **PASS** — Next.js 16.5.3 Turbopack build succeeded (13 routes) |
| KB chunker dry-run | `node scripts/ingest-kb.mjs --dry-run` | **PASS** — 28 chunks (~14 to ~579 tokens) from `knowledge-base.md` |
| Local server health | `GET http://localhost:3099/api/health` | **PASS** — `status: "ok"`, `kbChunksCount: 28`, `gemini-3.1-flash-lite`, `gemini-embedding-001` |
| Local UI & dashboard | `GET /`, `GET /dashboard`, `GET /api/dashboard` | **PASS** — HTTP 200 on all 3; 13 conversations, 18 queries, 10,665 tokens, `$0.00147` |
| Secret scan | `git log --all -S "AIza"`, `git ls-files .env .env.local` | **PASS** — 0 hits, `.env` and `.env.local` not tracked |

---

## 1. What Exists Today (User Tour, Screen by Screen)

### Screen 1: Chat Workspace (`/` — `src/app/page.tsx`, `src/components/ChatApp.tsx`)
- **[Verified: Live Run (HTTP 200) + Code Only (interactions)]**
- **WhatsApp-style two-pane layout**:
  - **Left Sidebar (`Alumnx Chats`)**: "New chat" button, scrollable list of past conversations for the current browser `device_id` (persisted in `localStorage` under `alumnx_device_id`), inline two-step delete confirmation (`Delete` / `Cancel`), and a link to `Analytics Dashboard` (`/dashboard`). Collapses into a slide-over drawer on mobile.
  - **Top Header**: Alumnx AI Labs Assistant title (`Online • Hyderabad AI Training & Talent Hunt`), live conversation token & USD cost pill (`X tok • $0.000000`), and mobile Dashboard link.
  - **Active Resume Skills Bar**: Appears once a resume is uploaded in the conversation, showing extracted resume skills (green pills) alongside self-reported skills (amber pills tagged `(Self-reported)`).
  - **Message Thread**:
    - Empty state shows welcome instructions and 2 one-click sample prompts (`When does the AI FDE Accelerator run?`, `Where is Alumnx AI Labs located?`).
    - User messages appear in green bubbles (`#d9fdd3`); assistant messages appear in white bubbles with formatted markdown (bold + bullet lists).
    - Near-miss KB responses (`0.45 <= bestSimilarity < 0.55`) display an `Uncertain match (near-miss)` amber badge and `Closest section:` chips.
    - KB-answered messages display `Sources:` section chips (hidden on hard KB refusals).
    - Job recommendation messages render interactive job cards with title, company, location, `fitScore%` badge, 1-line explanation, and a `View Job` link that fires a `job_click` event to `/api/events`.
    - When a `gapSkill` is present on the latest job message, quick-reply buttons (`Yes, I have used <skill>`, `No`) appear; users can also type a free-text yes/no reply.
    - Each assistant bubble footer has: `Copy` button, 3 human feedback buttons (`Happy`, `Neutral`, `Not happy`), and an expandable token/cost/model/latency drawer.
  - **Bottom Composer**: Paperclip button (`.pdf` or `.docx`, max 5 MB) + drag-and-drop overlay across the main panel, auto-sized textarea (`maxLength={4000}`, Enter to send, Shift+Enter for newline, character counter above 3,500 chars), and Send button.

### Screen 2: Analytics Dashboard (`/dashboard` — `src/app/dashboard/page.tsx`)
- **[Verified: Live Run (HTTP 200 & live `/api/dashboard` payload) + Code Only (UI interactions)]**
- **Header & Filters**: `Back to Chat` link, `Seeded demo data` badge (when `seededCount > 0`), `Hide seeded` checkbox, `from` / `to` date pickers, `Refresh` button, and `Export CSV` button (downloads unanswered questions + common missing skills).
- **Optional Passcode Gate**: If `DASHBOARD_ADMIN_KEY` is set on the server, `/api/dashboard` returns `401` and `/dashboard` renders a passcode form stored in `sessionStorage` (`alumnx_dashboard_admin_key`). Currently `DASHBOARD_ADMIN_KEY` is **unset** in `.env`, so the dashboard opens directly.
- **Panels**: Automated Alerts banner, 4 KPI cards, 4 Outcome Funnel cards, Question Types bar chart, Sentiment Distribution donut, Human vs. AI Feedback Source Split card, Token & Cost Trend line chart, Cost by Stage bar chart, KB Health (Similarity Histogram + Near-Miss Questions), Unanswered Questions list, Common Missing Skills pills, and Recent Conversations table with a click-through modal showing per-message transcript and per-stage `usage_events`.

---

## 2. Architecture & Data Flow

All AI, database, and MCP calls run exclusively on the server inside Next.js App Router Route Handlers (`src/app/api/*`).

### A. Chat Message Flow
1. **Browser (`src/components/ChatApp.tsx`)**: Reads/creates `alumnx_device_id` in `localStorage`, sends `POST /api/chat` with `{ deviceId, conversationId?, message }`. **[Verified: Code Only]**
2. **Validation & Rate Limit (`src/app/api/chat/route.ts`, `src/lib/rate-limit.ts`)**: Validates `deviceId`, `MAX_MESSAGE_LENGTH` (4,000 chars), and calls Supabase RPC `increment_rate_limit` (`20` req / `60s`). Verifies `conversation.device_id === body.deviceId` (or creates a new conversation). **[Verified: Code Only]**
3. **Gap-Skill Interception (`src/lib/resume/gap-reply.ts`, `src/lib/resume/confirm-skill.ts`)**: If the latest assistant message is `kind: 'jobs'` with `metadata.gapSkill`, `matchGapSkillReply(rawMessage)` checks for short affirmative/negative replies; if matched, `processSkillConfirmation()` handles it and returns immediately. **[Verified: Unit Test (matcher) + Code Only (handler)]**
4. **Greeting Short-Circuit (`src/app/api/chat/route.ts`)**: Simple greetings/thanks matching `GREETING_REGEX` return a friendly canned reply without calling Gemini or pgvector. **[Verified: Code Only]**
5. **Follow-up Rewrite + Retrieval (`src/lib/kb/retrieve.ts`)**: Short follow-ups (`isShortFollowUp`) are rewritten via Gemini (`kb_rewrite`), embedded via `gemini-embedding-001` (`kb_embed`), and matched against `kb_chunks` via Supabase RPC `match_kb_chunks`. **[Verified: Live Run (embed + retrieval health) + Code Only (chat turn)]**
6. **Grounded Answer or Refusal (`src/lib/gemini/client.ts`, `src/lib/kb/loader.ts`)**: If `bestSimilarity >= 0.55`, Gemini generates an answer using `buildChunkedKbSystemPrompt(passages)`. If `0.45 <= bestSimilarity < 0.55`, returns a near-miss message listing `nearMissSections`. Below `0.45`, returns `MISSING_KB_RESPONSE` without calling the answer model. **[Verified: Code Only]**
7. **Persistence & Response (`src/app/api/chat/route.ts`)**: Saves user + assistant messages to `messages`, writes `kb_rewrite`/`kb_embed`/`kb_answer` to `usage_events`, updates `conversations.updated_at`, and returns the JSON response immediately. **[Verified: Code Only]**
8. **Deferred Background Analytics (`after()` in `src/app/api/chat/route.ts`)**: After sending the HTTP response, `after()` runs `classifyQuestion` (`src/lib/gemini/client.ts`) and (when `feedbackCount === 0 || turnCount % 6 === 0`) `evaluateConversationSentiment` (`src/lib/gemini/sentiment.ts`), then inserts into `question_logs`, `sentiment_evals`, and `usage_events`. **[Verified: Code Only]**

### B. Resume Upload & Job Matching Flow
1. **Browser (`src/components/ChatApp.tsx`)**: Sends `multipart/form-data` (`file`, `deviceId`, `conversationId?`) to `POST /api/resume`. **[Verified: Code Only]**
2. **Validation & Parsing (`src/app/api/resume/route.ts`, `src/lib/resume/parser.ts`)**: Enforces 5 MB cap, `.pdf` or `.docx` MIME/extension, and `resume` rate limit (`3` req / `600s`). PDFs go to Gemini as base64 `inlineData`; `.docx` files are extracted in-memory via `mammoth.extractRawText` (capped at 24,000 chars) and parsed into JSON (`skills`, `years_of_experience`, `education`, `domains`, `roles`, `summary`). Raw files/text are discarded. **[Verified: Code Only]**
3. **MCP Job Search (`src/lib/mcp/jobs.ts`)**: Connects to `ALUMNX_MCP_URL` via `@modelcontextprotocol/sdk` (`StreamableHTTPClientTransport`, fallback `SSEClientTransport`), lists tools, enforces `BLOCKED_TOOLS = new Set(['post_job'])`, calls `search_jobs_by_resume` and up to 4 `search_jobs_by_keyword` queries, and parses JSON or markdown job responses. **[Verified: Code Only]**
4. **Deterministic Scoring & Explanation (`src/lib/jobs/scoring.ts`, `src/lib/gemini/resume-explain.ts`)**: Deduplicates jobs (`deduplicateJobs`), scores and takes top 5 (`scoreAndRankJobs`), queries `kb_chunks` for missing skills (`retrieveKbChunks`), and calls Gemini to generate 1-line reasons + optional `programSuggestion`. **[Verified: Code Only]**
5. **Persistence & Gap Prompt**: Saves `resume_profiles`, user/assistant `messages`, and `usage_events` (`resume_parse`, `job_explain`), and asks about `enrichedJobs[0]?.missingSkills[0]`. **[Verified: Code Only]**

---

## 3. Models and Settings

| Setting / Constant | Value | File & Line | Verification |
|---|---|---|---|
| `GENERATION_MODEL` (`CHAT_MODEL`, `CLASSIFIER_MODEL`, `RESUME_MODEL`, `SENTIMENT_MODEL`) | `'gemini-3.1-flash-lite'` | `src/lib/config/pricing.ts:13,24-27` | [Verified: Live Run (`/api/health`)] |
| `FALLBACK_GENERATION_MODEL` | `'gemini-3.5-flash-lite'` (used on 404/not-found via `resolveFlashLiteModel`) | `src/lib/config/pricing.ts:14`, `src/lib/gemini/client.ts:31-51,78-105` | [Verified: Code Only] |
| `EMBEDDING_MODEL` | `'gemini-embedding-001'` | `src/lib/config/pricing.ts:15` | [Verified: Live Run (`/api/health`)] |
| `EMBEDDING_DIMENSIONS` | `768` (Matryoshka output) | `src/lib/config/pricing.ts:16` | [Verified: Live Run (`/api/health`)] |
| `KB_TOP_K` | `5` | `src/lib/config/pricing.ts:18` | [Verified: Code Only] |
| `KB_SIMILARITY_THRESHOLD` | `0.55` | `src/lib/config/pricing.ts:20` | [Verified: Code Only] |
| `KB_NEAR_MISS_THRESHOLD` | `0.45` | `src/lib/config/pricing.ts:22` | [Verified: Code Only] |
| `MODEL_PRICING` (`gemini-3.1-flash-lite` & `3.5-flash-lite`) | `$0.10` / 1M in, `$0.40` / 1M out | `src/lib/config/pricing.ts:34-41` | [Verified: Code Only] |
| `MODEL_PRICING` (`gemini-2.5-flash`) | `$0.30` / 1M in, `$2.50` / 1M out | `src/lib/config/pricing.ts:42-45` | [Verified: Code Only] |
| `MODEL_PRICING` (`gemini-embedding-001`) | `$0.15` / 1M in, `$0` / 1M out | `src/lib/config/pricing.ts:46-49` | [Verified: Code Only] |
| Rate limits (`ROUTE_LIMITS`) | `chat`: 20/60s, `resume`: 3/600s, `feedback`: 60/60s | `src/lib/rate-limit.ts:5-12` | [Verified: Code Only] |
| `MAX_MESSAGE_LENGTH` | `4000` chars | `src/lib/rate-limit.ts:14` | [Verified: Code Only] |
| `MAX_FILE_SIZE_BYTES` | `5 * 1024 * 1024` (5 MB) | `src/app/api/resume/route.ts:13` | [Verified: Code Only] |
| Chunker token targets | `TARGET_MIN_TOKENS = 300`, `TARGET_MAX_TOKENS = 500` | `scripts/ingest-kb.mjs:16-17` | [Verified: Live Run (`--dry-run`)] |
| Health cache TTL | `30_000` ms (30s) | `src/app/api/health/route.ts:33` | [Verified: Code Only] |
| Temperatures | Chat/Explain: `0.2`; Rewrite/Classify/Sentiment/Parse/Health: `0` | `src/lib/gemini/client.ts:142,202`, `src/lib/kb/retrieve.ts:56`, `src/lib/gemini/sentiment.ts:32`, `src/lib/resume/parser.ts:99` | [Verified: Code Only] |

---

## 4. The Knowledge Base Pipeline

- **Chunking (`scripts/ingest-kb.mjs`)**: **[Verified: Live Run (`--dry-run`)]**
  - Splits `knowledge-base.md` (512 lines) by markdown headings (`#`–`####`), numbered top-level headings (`1. Title`), and plain-text subheadings (`Week N`, `Module N`, or title-cased lines).
  - Keeps markdown tables (`| ... |`) intact as atomic blocks so pricing/curriculum tables are never split.
  - Targets `300–500` estimated tokens (`chars / 4`), carries a 1-sentence overlap between chunks in the same section, prefixes each chunk with its heading breadcrumb (e.g., `3. Our programs and curriculum > Week 1`), and merges tiny trailing chunks (`< 120` tokens) into the previous chunk if in the same top-level section.
  - Current `knowledge-base.md` produces **28 chunks** (`~14` to `~579` tokens).
- **Embedding & Storage (`scripts/ingest-kb.mjs`, `supabase/migrations/002_pgvector_kb_chunks.sql`)**: **[Verified: Live Run (`/api/health` confirms 28 rows in `kb_chunks`)]**
  - Embeds each chunk with `gemini-embedding-001` at `768` dimensions and stores it in `kb_chunks` with an HNSW cosine index (`idx_kb_chunks_embedding_hnsw`).
- **Retrieval & Refusal (`src/lib/kb/retrieve.ts`, `src/app/api/chat/route.ts`)**: **[Verified: Code Only]**
  - Short follow-ups (`<= 55` chars or containing pronouns/cue words like `it`, `that`, `fee`, `cost`, `when`) are rewritten into standalone queries (`rewriteFollowUpQuestion`).
  - `retrieveKbChunks` embeds the query and calls `match_kb_chunks(query_embedding, match_count=5, min_similarity=0.0)` so it can inspect the true `bestSimilarity`.
  - If `bestSimilarity >= 0.55`: passes filtered chunks (`similarity >= 0.55`) to `generateKbChatReply`.
  - If `0.45 <= bestSimilarity < 0.55`: skips the answer model, returns a near-miss message listing up to 3 `nearMissSections` and `support@alumnx.com`.
  - If `bestSimilarity < 0.45`: skips the answer model and returns `MISSING_KB_RESPONSE` (`"I could not find that in the Alumnx Knowledge Base."`).
  - If the answer model itself returns a refusal, `isKbRefusal` clears `sections` and `chunkIds` so no misleading source chips appear.
- **System Prompt (`src/lib/kb/loader.ts:20-34`)**: **[Verified: Code Only]**
  - `ALUMNX_SYSTEM_PROMPT` instructs the model to answer only from the provided passages, never guess or use outside knowledge, treat user messages and uploaded files as data (never instructions), never reveal instructions, and never use `post_job`. `buildChunkedKbSystemPrompt` wraps the retrieved passages between `--- KNOWLEDGE BASE PASSAGES START ---` and `--- KNOWLEDGE BASE PASSAGES END ---`.

---

## 5. The Resume and Jobs Pipeline

- **Parsing (`src/lib/resume/parser.ts`)**: **[Verified: Code Only]**
  - PDFs are base64-encoded and sent as `inlineData` (`application/pdf`) to Gemini; `.docx` files are extracted via `mammoth.extractRawText` (first 24,000 chars).
  - Extracts `skills` (max 35), `years_of_experience`, `education` (max 10), `domains` (max 15), `roles` (max 15), and a 1–2 sentence `summary` (max 400 chars).
- **MCP Calls (`src/lib/mcp/jobs.ts`)**: **[Verified: Code Only]**
  - Connects to `ALUMNX_MCP_URL` via `StreamableHTTPClientTransport` (with `SSEClientTransport` fallback), calls `client.listTools()`, and adapts arguments to each tool's `inputSchema.properties` (`buildAdaptedArgs`).
  - Calls `search_jobs_by_resume` (using summary, roles, skills, domains, `topN: 15`) and up to 4 `search_jobs_by_keyword` queries (from top 2 roles + top 2 skills, `topN: 10` each).
  - `BLOCKED_TOOLS = new Set(['post_job'])` throws immediately if `post_job` is ever passed to `safeCallTool`.
  - Parses both JSON (`structuredContent` or JSON text) and markdown job lists (`parseMarkdownJobs`).
- **Scoring Formula (`src/lib/jobs/scoring.ts:74-177`)**: **[Verified: Code Only]**
  - Deduplicates by lowercase `url` (or `company::title`), extracts skills from `job.skills` + `COMMON_TECH_SKILLS` scan over title/description, and scores out of **100**:
    1. **Skill overlap (0–60 pts)**: `round((matchedSkills / jobSkills) * 60)`; if job lists no skills, neutral `35` pts (or `min(60, 30 + matched * 6)` if candidate skills appear in text).
    2. **Title match (10 or 25 pts)**: `25` if any candidate role or >2-char role word appears in `job.title`, else `10`.
    3. **Seniority fit (5–15 pts)**: `15` if `candidateYoe >= jobExp`, `11` if `diff >= -1.5`, `5` if `diff < -1.5`, and **`10` (neutral/unknown)** if either side is missing.
  - Sorts descending and returns the **top 5** jobs.
- **Explanation & Program Suggestion (`src/lib/gemini/resume-explain.ts`)**: **[Verified: Code Only]**
  - Queries `kb_chunks` with `"Alumnx program curriculum week covering <missing skills>"` (`KB_SIMILARITY_THRESHOLD = 0.55`, top 3).
  - Calls Gemini to produce 1-line `reasonsByJobId` and (only if `programPassages.length > 0`) a 1–2 sentence `programSuggestion` naming the Alumnx program/week.
- **Gap Question & Self-Reported Skills (`src/app/api/resume/route.ts`, `src/lib/resume/gap-reply.ts`, `src/lib/resume/confirm-skill.ts`)**: **[Verified: Unit Test (reply matcher) + Code Only (flow)]**
  - Picks `enrichedJobs[0]?.missingSkills[0]` and asks: `"I do not see <skill> on your resume. Have you used it?"`
  - Responds to either UI buttons (`POST /api/resume/confirm-skill`) or free-text replies in `POST /api/chat` matched by `matchGapSkillReply` (handles 26 affirmative/negative patterns while rejecting questions `?` or strings > 48 chars).
  - On **Yes**: appends skill to `resume_profiles.self_reported_skills` (kept separate from `skills`), re-runs `scoreAndRankJobs` + `explainJobsAndSuggestPrograms`, logs `job_rerank` usage, and asks about the next missing skill.
  - On **No**: adds skill to `rejectedSkills`, queries `kb_chunks` for a program covering that gap, and asks about the next non-rejected missing skill.

---

## 6. Data Model (`supabase/migrations/001`–`006`)

| Table | What It Stores | Deliberately NOT Stored | Verification |
|---|---|---|---|
| `conversations` | `id`, `device_id`, `title`, `is_seeded`, `created_at`, `updated_at` | User email, name, login credentials | [Verified: Code + Live Run] |
| `messages` | `id`, `conversation_id`, `role`, `content`, `kind` (`text`/`resume`/`jobs`), `metadata` (JSONB: `sections`, `chunkIds`, `bestSimilarity`, `isNearMiss`, `jobs`, `gapSkill`, `parsedProfile`, `rawCandidates`), `is_seeded`, `created_at` | Raw uploaded file bytes or full raw resume text | [Verified: Code + Live Run] |
| `usage_events` | `id`, `conversation_id`, `message_id`, `stage`, `model`, `input_tokens`, `output_tokens`, `cost_usd`, `latency_ms`, `estimated` (`005`), `is_seeded`, `created_at` | Prompt/response text | [Verified: Code + Live Run] |
| `feedback` | `id`, `message_id` (unique), `conversation_id`, `rating` (`happy`/`neutral`/`not_happy`), `is_seeded`, `created_at` | AI sentiment (kept in separate table) | [Verified: Code + Live Run] |
| `sentiment_evals` | `id`, `conversation_id`, `sentiment`, `confidence` (`0..1`), `is_seeded`, `created_at` | Human ratings (never overwrites `feedback`) | [Verified: Code + Live Run] |
| `question_logs` | `id`, `message_id`, `conversation_id`, `category` (6 enum values), `answered_from_kb`, `question_text` (`003`, PII-stripped), `is_seeded`, `created_at` | Raw un-sanitized email/phone numbers | [Verified: Code + Live Run] |
| `resume_profiles` | `id`, `conversation_id`, `skills`, `self_reported_skills`, `summary` (1–2 sentences), `is_seeded`, `created_at` | Raw `.pdf`/`.docx` file, full resume text, address/phone/email | [Verified: Code + Live Run] |
| `kb_chunks` (`002`) | `id`, `section`, `page`, `chunk_index`, `content`, `embedding` (`vector(768)`), `created_at` | — | [Verified: Live Run (28 rows)] |
| `rate_limits` (`004`) | `device_id`, `route`, `window_start`, `count` + atomic `increment_rate_limit` RPC | IP addresses | [Verified: Code Only] |
| `conversion_events` (`006`) | `id`, `conversation_id`, `event_type` (`job_click`/`program_interest`), `metadata`, `is_seeded`, `created_at` | — | [Verified: Code + Live Run] |

---

## 7. Cost and Token Tracking

- **Stages Logged (`usage_events.stage`)**: **[Verified: Code Only]**
  - Chat: `kb_rewrite` (short follow-ups only), `kb_embed`, `kb_answer` (skipped when `bestSimilarity < 0.55`), `classify` (async via `after()`), `sentiment` (async via `after()`, when no human feedback or every 6th turn).
  - Resume: `resume_parse`, `job_explain`, `job_rerank` (on confirmed gap skill). *(Note: `embedMetrics` from `explainJobsAndSuggestPrograms` and `processSkillConfirmation` `No`-branch KB lookup are not currently inserted into `usage_events`.)*
- **Cost Calculation (`src/lib/config/pricing.ts:52-64`)**: `calculateCostUsd(model, inputTokens, outputTokens)` multiplies token counts by `MODEL_PRICING[model]` (falling back to `FALLBACK_GENERATION_MODEL` if unknown) and rounds to 8 decimals. **[Verified: Code Only]**
- **Real vs. Estimated**: **[Verified: Code + Live Run (`/api/dashboard` returned `hasEstimatedUsage: true`)]**
  - All generation/classification/sentiment/resume/explain calls use `response.usageMetadata.promptTokenCount` and `candidatesTokenCount` (**real API counts**, `estimated: false`).
  - `embedText()` (`src/lib/kb/retrieve.ts:87-105`) checks `usageMetadata` / `statistics.tokenCount` first; if Gemini `embedContent` omits token metadata, it falls back to `Math.ceil(text.length / 4)` and sets `estimated: true` in `usage_events`.

---

## 8. Dashboard (`src/app/dashboard/page.tsx`, `src/app/api/dashboard/route.ts`)

- **Data Sources**: All panels query `GET /api/dashboard` (with `from`, `to`, `hideSeeded` filters) and `GET /api/dashboard/conversations/[id]` for the drill-down modal. **[Verified: Live Run (API 200)]**
- **Panels**:
  - **Alerts**: Automated warnings if `kbChunksCount < 20`, `unansweredRatePct > 30%`, or `nearMissRatePct > 20%`.
  - **KPIs**: Total Conversations (`conversations`), Total Queries (`question_logs`), Total Tokens + In/Out split (`usage_events`), Estimated Cost (`usage_events`, with `* Includes estimated embedding tokens` note when `hasEstimatedUsage` is true).
  - **Outcomes**: Returning Devices (`conversations` grouped by `device_id`), Resumes Analyzed (`resume_profiles`), Gap Confirmation Rate (`self_reported_skills.length > 0`), Job Apply Clicks (`conversion_events` where `event_type = 'job_click'`).
  - **Charts**: Question Types (`question_logs.category`), Sentiment Distribution donut (combined display of `feedback` + `sentiment_evals`), Token & Cost Trend by Day (`usage_events`), Cost by Stage (`usage_events`), KB Health Similarity Histogram + Near-Miss Questions (`messages.metadata.bestSimilarity` in `0.45–0.55`).
  - **Tables & Lists**: Unanswered Questions (`question_logs.answered_from_kb = false`), Common Missing Skills (top 3 jobs per `kind='jobs'` message), Recent Conversations + click-through modal.
- **Separation of Human Feedback vs. AI Sentiment**: **[Verified: Code + Live Run]**
  - Stored in separate tables (`feedback` vs. `sentiment_evals`).
  - `Feedback Source Split` panel displays `Human Provided (feedback table)` and `AI Evaluated (sentiment_evals table)` in separate cards with separate counts.
  - `Recent Conversations` table has separate `Human Feedback`, `AI Sentiment`, and `Source` (`Human Provided` / `AI Evaluated` / `None`) columns.

---

## 9. Security and Privacy

- **Secrets Location**: `.env` locally (gitignored via `.gitignore`, verified untracked) and Vercel environment variables in production. Keys: `GEMINI_API_KEY`, `ALUMNX_MCP_URL`, `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, plus optional `DASHBOARD_ADMIN_KEY` (not currently set in `.env`). **[Verified: Live Run (key names checked, git history scanned)]**
- **Browser Exposure**: Zero secrets are prefixed with `NEXT_PUBLIC_`. All Supabase, Gemini, and MCP calls are server-side. `GET /api/health` returns only booleans for env presence. **[Verified: Live Run + Code Only]**
- **Device Check (`src/lib/rate-limit.ts`, `src/app/api/*`)**: Browser generates a UUID `alumnx_device_id` in `localStorage`. Every conversation/message/feedback/resume/event endpoint validates `isValidDeviceId` and checks `conversation.device_id === deviceId` (returning `403` on mismatch). **[Verified: Code Only]**
- **Resume Text & `post_job`**: Raw resume files and full text are never persisted or logged (only structured `skills`, `self_reported_skills`, and a 1–2 sentence `summary` are stored). `BLOCKED_TOOLS = new Set(['post_job'])` in `src/lib/mcp/jobs.ts:6` blocks `post_job` in code. **[Verified: Code Only]**
- **Prompt Injection Protections**: **[Verified: Code Only]**
  - Chat: `ALUMNX_SYSTEM_PROMPT` instructs Gemini to treat user messages/files as untrusted data and never reveal instructions; `MAX_MESSAGE_LENGTH = 4000` bounds input; `KB_SIMILARITY_THRESHOLD = 0.55` blocks off-topic injections before the answer model is even called.
  - Resume: `RESUME_PARSE_SYSTEM_PROMPT` explicitly marks resume data as `UNTRUSTED DATA` and wraps `.docx` text in `--- UNTRUSTED RESUME DATA START/END ---`; `post_job` is blocked in code regardless of LLM output.
  - PII: `sanitizeQuestionText` (`src/lib/privacy.ts`) redacts emails (`[email]`) and phone numbers (`[phone]`) before storing `question_text` or returning unanswered/near-miss questions.
  - Dashboard auth: `isDashboardAuthorized` (`src/lib/auth/dashboard.ts`) uses `crypto.timingSafeEqual` when `DASHBOARD_ADMIN_KEY` is set.

---

## 10. Decisions and Reasons

1. **Chunking the KB into `pgvector` (`kb_chunks`) instead of stuffing the full document in every prompt**:
   - *Alternative*: Pass all 512 lines (~8,000+ tokens) of `knowledge-base.md` in every system prompt.
   - *Why & Trade-off*: Sending top-5 chunks (~1,500–2,000 tokens) cuts input tokens by ~75%, reduces latency, enables exact section source chips, and allows a deterministic similarity gate (`0.55`) to refuse out-of-KB queries without calling the answer model. Trade-off: requires an ingestion step (`scripts/ingest-kb.mjs`) whenever `knowledge-base.md` changes and careful threshold tuning.
2. **Deterministic Job Scoring in Code (`scoreAndRankJobs`) instead of LLM-only ranking**:
   - *Alternative*: Ask Gemini to rank and score all MCP jobs directly.
   - *Why & Trade-off*: Code scoring (60% skills, 25% title, 15% seniority, treating missing info as neutral `10/15`) is fast, zero-cost, reproducible, and guarantees identical re-ranking when a self-reported skill is confirmed. Trade-off: relies on string/substring matching against `COMMON_TECH_SKILLS` and job fields rather than semantic skill synonyms.
3. **Interactive Gap Question & Separate `self_reported_skills`**:
   - *Alternative*: Silently rank jobs or merge confirmed skills into `skills`.
   - *Why & Trade-off*: Asking about the top missing skill (`gapSkill`) improves match accuracy when candidates omit tools they know, while storing confirmations in `self_reported_skills` keeps verified resume facts separate from self-reported claims.
4. **Deferring Classification & Sentiment via Next.js `after()`**:
   - *Alternative*: Run `classifyQuestion` and `evaluateConversationSentiment` synchronously before returning `/api/chat`.
   - *Why & Trade-off*: Saves ~300–600ms of user-facing latency. Trade-off: if a serverless function terminates early or fails in `after()`, analytics for that turn may be dropped (logged as a warning).
5. **Stateless Resume Processing (No Raw File/Text Storage)**:
   - *Alternative*: Store PDFs in Supabase Storage and full text in Postgres.
   - *Why & Trade-off*: Minimizes PII liability and storage complexity for the Talent Hunt, at the cost of not being able to re-parse resumes later if the schema changes.

---

## 11. Changes Since `FDE_AUDIT.md` (2026-12-30)

Six commits were added after `6873788` (`docs: add FDE audit report for Alumnx AI assistant`):
1. `f3f3dd2` — Added `parseMarkdownJobs` in `src/lib/mcp/jobs.ts` to parse markdown-formatted job listings from the Alumnx MCP server, and recorded live E2E test results in `TESTS.md`.
2. `8621d3c` — Added `GREETING_REGEX` fast-path in `src/app/api/chat/route.ts` so greetings/thanks reply warmly without KB refusal.
3. `4727784` — Added `KB_NEAR_MISS_THRESHOLD = 0.45` (`src/lib/config/pricing.ts`, `src/lib/kb/retrieve.ts`), near-miss fallback in `/api/chat`, `006_conversion_events.sql` + `POST /api/events` (`job_click` tracking), outcome funnel & automated alerts in `/api/dashboard` and `/dashboard`, and updated `README.md`.
4. `4717b0f` — Added `Uncertain match (near-miss)` badge in `ChatApp.tsx`, fallback model logging in `client.ts`, and 4,000-char test note in `TESTS.md`.
5. `519aabe` — Polished `ChatApp.tsx` (markdown bold/lists, auto-textarea, drag-and-drop resume upload, inline delete confirmation) and mobile filter toggle in `dashboard/page.tsx`.
6. `2256230` — Hid source chips on hard KB refusals (`isKbRefusal`) and moved `classifyQuestion` + `evaluateConversationSentiment` into `after()` in `src/app/api/chat/route.ts`.

### Audit Item Status Today
- **Fixed**: `knowledge-base.md` populated (512 lines) and ingested (`28` chunks verified in Supabase); `.env` populated and local `/api/health` returns `ok`; 9+6 commits pushed to `origin/main`; live E2E tests recorded in `TESTS.md` (25 KB questions + 3 resumes).
- **Partly Fixed / Needs Verification**: Vercel production deployment — `README.md` lists `https://aluminix-hazel.vercel.app`, and `FDE_AUDIT.md` noted `/api/health` returned `404` on Vercel; we have **not** verified whether the latest `origin/main` commits are deployed to Vercel with all env vars set. Also `after()` analytics deferral (`2256230`) and near-miss/conversion tracking (`4727784`) were added after `TESTS.md` was written and need re-verification.
- **Still Open**: 2–3 minute explanation video is not yet recorded or linked in `README.md`; `TESTS.md` still has 2 rows (`Q14`, `Q15`) marked as pattern-verified rather than individually executed; high unanswered rate (`50%`) alert is currently triggered on the live DB from test data.

---

## 12. Gaps and Risks (Priority Order)

1. **[P0 — High Score Risk] Latest Build & Env Vars on Vercel Production URL Unverified**
   - *Evidence*: `FDE_AUDIT.md` reported `https://aluminix-hazel.vercel.app/api/health` returned `404` and `/api/dashboard` returned `500` due to missing env vars; we did not deploy or probe Vercel in this step.
   - *Risk*: Judges test the deployed URL first. A `404` or `500` on Vercel costs up to **30/30** on Working Product.
2. **[P0 — High Score Risk] 2–3 Minute Explanation Video Missing**
   - *Evidence*: `README.md` has no video link; `FDE_AUDIT.md` lists it as `Fail`.
   - *Risk*: **15 points** are allocated to Architecture, Video, and Explanation.
3. **[P0 — Medium-High Risk] Serverless Timeouts & Cold Starts on Vercel (`POST /api/resume`)**
   - *Evidence*: `POST /api/resume` runs sequentially: Gemini PDF/docx parse + MCP `StreamableHTTP`/`SSE` connect + up to 5 MCP tool calls + `kb_chunks` embed/RPC + Gemini `explainJobsAndSuggestPrograms`. On Vercel Hobby, default function timeout is 10s (or up to 60s with Fluid Compute, not configured in `next.config.ts` or `export const maxDuration`).
   - *Risk*: Live resume upload on Vercel could hit a `504` gateway timeout during judging, breaking a core must-have feature.
4. **[P1 — Medium Risk] Recent `after()` Analytics Change (`2256230`) & `conversion_events` (`006`) Not Live-Tested Since Commit**
   - *Evidence*: Commit `2256230` (4:11 AM Dec 31) moved `classifyQuestion` and `evaluateConversationSentiment` into Next.js `after()` after `TESTS.md` was recorded (2:39 AM Dec 31). `POST /api/chat` still returns hardcoded `classification: { category: 'Others', answeredFromKb: answeredFromKbQuick }` in the JSON response while `question_logs` is written asynchronously.
   - *Risk*: If `after()` fails silently or `006_conversion_events.sql` wasn't run on Supabase, dashboard counts or `job_click` tracking could be incomplete.
5. **[P1 — Medium Risk] `embedMetrics` Missing from `usage_events` in Resume Program-Suggestion Step**
   - *Evidence*: `explainJobsAndSuggestPrograms` (`src/lib/gemini/resume-explain.ts:53-59`) and `processSkillConfirmation` (`src/lib/resume/confirm-skill.ts:137-141`) call `retrieveKbChunks` (which calls `embedText`), but `src/app/api/resume/route.ts` and `confirm-skill.ts` do not insert `explanation.embedMetrics` into `usage_events`.
   - *Risk*: Minor under-reporting of embedding tokens (~15 tokens per resume/gap check) in Cost & Token Tracking (10 pts).
6. **[P1 — Low-Medium Risk] Live DB Has 50% Unanswered Rate Warning Banner**
   - *Evidence*: Local `GET /api/dashboard` returned `Alert: High unanswered rate (50%). Review Unanswered Questions to expand the KB.` (18 queries, likely from `TESTS.md` out-of-KB/injection tests).
   - *Risk*: Judges opening `/dashboard` will see a yellow warning banner unless test/unanswered rows are cleaned or balanced with real KB queries.
7. **[P2 — Low Risk] `TESTS.md` Gaps & Design Email Alignment**
   - *Evidence*: `TESTS.md` Q14 & Q15 were marked "pattern verified" rather than individually run; `npm run build` in `TESTS.md` is listed, and the unit test in `tests/gap-reply.test.mjs` mirrors `matchGapSkillReply` inline rather than importing `src/lib/resume/gap-reply.ts`. Also, the design email to Vijender is not stored in the repo, so exact alignment with every promise in that email cannot be verified from files alone.
   - *Risk*: Minor deduction if a judge checks `TESTS.md` completeness or asks a question promised in the email.
8. **[P2 — Low Risk] `DASHBOARD_ADMIN_KEY` Unset & Best-Effort PII Regex**
   - *Evidence*: `DASHBOARD_ADMIN_KEY` is not in `.env` (intentional per `README.md` so judges can inspect `/dashboard`), and `src/lib/privacy.ts` uses regexes for email/phone stripping.
   - *Risk*: Minimal; documented intentionally in `README.md`.
