# Alumnx AI Assistant — 2m 40s Explanation Video Script & Shot List

**Total Target Runtime:** `2:40` (160 seconds)  
**Deployed URL:** https://aluminix-hazel.vercel.app

> **CRITICAL SECURITY RULE — SCREENS THAT MUST NEVER BE SHOWN**
> - **NEVER** show `.env` or `.env.local` in VS Code / editor tabs.
> - **NEVER** open Vercel Dashboard → Environment Variables.
> - **NEVER** show terminal output containing `GEMINI_API_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `DASHBOARD_ADMIN_KEY`, or `ALUMNX_MCP_URL`.
> - **NEVER** open Supabase Settings → API keys.
> - Close or hide all other browser tabs and terminal windows before recording.

---

## Shot List & Script

### Shot 1 (`0:00 – 0:15`, 15s) — The Problem & Solution
- **Visual:** Clean browser tab open to `https://aluminix-hazel.vercel.app` (empty welcome state).
- **Narration:**
  > "Prospective learners ask repetitive questions about Alumnx programs and cohorts, and Talent Hunt candidates struggle to match their resumes to open roles. I built the Alumnx AI Assistant: a pgvector-grounded Knowledge Base chat, MCP-powered resume job matcher, and cost-tracked analytics dashboard."

### Shot 2 (`0:15 – 0:45`, 30s) — Knowledge Base Question, Sources & INR/USD Cost
- **Visual:**
  1. Click the sample prompt `"When does the AI FDE Accelerator run?"` (or type it and press Enter).
  2. When the answer appears, tap `"Sources (n)"` to expand the filtered section chips.
  3. Point to the header badge (`X tok • Rs ... ($...)`) and expand the per-answer token/cost line.
- **Narration:**
  > "Every question is embedded with `gemini-embedding-001` and matched against 28 `pgvector` chunks. Here it answers accurately—18 Jan to 26 Feb 2027—from the top matching chunks. Under the bubble, `Sources` is collapsed by default and expands on tap, while the header and footer track exact tokens and cost in rupees and dollars."

### Shot 3 (`0:45 – 1:05`, 20s) — Out-of-KB Refusal
- **Visual:** Type `"Does Alumnx offer a PhD program in Robotics?"` and send. Show the refusal message with zero source chips.
- **Narration:**
  > "When asked something outside the Knowledge Base—like a PhD in Robotics—it strictly refuses with 'I could not find that in the Alumnx Knowledge Base' and shows no misleading source chips. Queries below the 0.55 similarity threshold don't even invoke the answer model, saving tokens."

### Shot 4 (`1:05 – 1:55`, 50s) — Resume Upload, Gap Question & Ranking Change
- **Visual:**
  1. Drag-and-drop a sample PDF resume into the chat (or click the paperclip icon).
  2. Show the green extracted skills bar, top 5 deterministically scored job cards (`fitScore%`, 1-line reason, `View Job` link), and the gap question at the bottom.
  3. Type `"Yes, I have"` in the chat box and send.
  4. Show the amber `(Self-reported)` skill pill appear in the top bar and the updated job ranking/scores.
- **Narration:**
  > "Uploading a PDF parses skills in-memory without ever storing the raw file. It queries the Alumnx Jobs MCP server—with `post_job` blocked in code—and scores the top 5 roles deterministically. It spots a missing skill and asks if I've used it. Typing 'Yes, I have' adds it as a self-reported skill and immediately re-ranks the matches."

### Shot 5 (`1:55 – 2:20`, 25s) — Admin Dashboard: Human Feedback vs. AI Sentiment
- **Visual:**
  1. Open `https://aluminix-hazel.vercel.app/dashboard` in a new tab (already unlocked via `DASHBOARD_ADMIN_KEY` before recording so the passcode isn't typed on camera).
  2. Scroll past KPIs and `"Credit used"` (`Rs ... / Rs 50` progress bar) to the **Feedback Source Split** card and **Recent Conversations** table.
- **Narration:**
  > "The admin dashboard is hidden from visitors and protected by an admin key. It tracks total spend against our Rs 50 credit budget, and keeps Human Provided ratings from the `feedback` table strictly separate from AI Evaluated sentiment in `sentiment_evals`—never merging or overwriting human feedback."

### Shot 6 (`2:20 – 2:32`, 12s) — Cost by Stage
- **Visual:** Show the **Cost by Stage** bar chart (`kb_answer`, `kb_embed`, `classify`, `sentiment`, `resume_parse`, `job_explain`) and click one row in **Recent Conversations** to show the per-query breakdown modal.
- **Narration:**
  > "Cost by Stage breaks down every Gemini and embedding call across the pipeline, and clicking any conversation shows the exact per-message tokens, latency, and cost in rupees and dollars."

### Shot 7 (`2:32 – 2:40`, 8s) — Closing Line
- **Visual:** Return briefly to the chat tab showing the clean UI.
- **Narration:**
  > "Built with Next.js, Gemini 3.1 Flash-Lite, Supabase pgvector, and the Alumnx Jobs MCP server—at roughly two paise per query. Thank you."
