# Alumnx AI Labs Assistant — Demo Video Script (2m 40s)

**Target Runtime:** `2:40` (160 seconds)  
**Deployed URL:** https://aluminix-hazel.vercel.app

> **Before Recording (Security Checklist)**
> - Open a fresh Incognito/Private window (`Ctrl+Shift+N`), hide bookmarks (`Ctrl+Shift+B`), hide extensions, and set zoom to **110%–125%**.
> - Close all tabs/windows showing `.env`, `.env.local`, Vercel Environment Variables, Supabase API keys, `ALUMNX_MCP_URL`, or personal email.
> - Unlock `/dashboard` in a second tab **before** hitting record so the `DASHBOARD_ADMIN_KEY` passcode is never typed on camera.

---

## Shot List & Voiceover Script

### 1. The Problem & Welcome Screen (`0:00 – 0:15`, 15s)
- **Visual:** Show `https://aluminix-hazel.vercel.app` welcome screen with the greeting bubble and 3 quick-tap buttons.
- **Narration:**
  > "Prospective learners repeatedly ask about Alumnx programs, fees, and cohorts, while Talent Hunt candidates need to match their resumes to real roles. I built the Alumnx AI Labs Assistant: a pgvector-grounded Knowledge Base chat, MCP-powered job matcher, and cost-tracked analytics dashboard."

### 2. Knowledge Base Question, `Sources (n)` & INR/USD Cost (`0:15 – 0:45`, 30s)
- **Visual:**
  1. Tap `"What does the AI FDE Accelerator cost?"`
  2. When the answer appears, tap **`Sources (n)`** to expand the filtered section chips.
  3. Point to the header badge (`tok • Rs ... ($...)`) and expand the per-answer token/cost line.
- **Narration:**
  > "Every question is embedded with `gemini-embedding-001` and matched against 28 `pgvector` chunks. It answers directly from the Knowledge Base—Standard ₹20,060 and Placement Support ₹25,000. Source chips stay collapsed under `Sources` until tapped, and both the header and footer track tokens and cost in rupees and dollars."

### 3. Out-of-KB Refusal (`0:45 – 1:05`, 20s)
- **Visual:** Type `"Does Alumnx offer a PhD program in Robotics?"` and send. Show the polite refusal with zero source chips.
- **Narration:**
  > "When asked something outside the Knowledge Base—like a PhD in Robotics—it refuses cleanly with 'I could not find that in the Alumnx Knowledge Base' and shows no source chips. Queries below our 0.55 similarity threshold skip the answer model completely, saving tokens."

### 4. Resume Upload, Gap Question & Re-Ranking (`1:05 – 1:55`, 50s)
- **Visual:**
  1. Click `"Upload my resume for jobs"` (or drag-and-drop a made-up PDF resume).
  2. Show the green extracted skills bar, top 5 deterministically scored job cards (`fitScore%`, 1-line reason, `View Job` link), and the gap question.
  3. Type **`Yes, I have`** and press Enter.
  4. Show the amber `(Self-reported)` skill pill appear and the updated job scores.
- **Narration:**
  > "Uploading a PDF parses skills in-memory—raw files are never stored. It queries the Alumnx Jobs MCP server with `post_job` blocked in code, scores the top 5 roles deterministically, and asks about a missing skill. Typing 'Yes, I have' adds it as a self-reported skill and immediately re-ranks the matches."

### 5. Admin Dashboard: Human Feedback vs. AI Sentiment (`1:55 – 2:20`, 25s)
- **Visual:** Switch to the pre-unlocked `/dashboard` tab. Scroll slowly past KPIs, **`Credit used`** (`Rs 50` progress bar), **Question Types**, **Sentiment Distribution**, and **Feedback Source Split**.
- **Narration:**
  > "The analytics dashboard is hidden from regular visitors and protected by an admin key. It tracks spend against our Rs 50 credit budget, and keeps Human Provided ratings from the `feedback` table strictly separate from AI Evaluated sentiment in `sentiment_evals`."

### 6. Cost by Stage & Per-Query Breakdown (`2:20 – 2:32`, 12s)
- **Visual:** Show **Cost by Stage**, then click one row in **Recent Conversations** to open the per-query breakdown modal.
- **Narration:**
  > "Cost by Stage breaks down every Gemini and embedding call across the pipeline, and clicking any conversation opens the exact per-message tokens, latency, and cost."

### 7. Closing (`2:32 – 2:40`, 8s)
- **Visual:** Return briefly to the chat screen.
- **Narration:**
  > "Built with Next.js, Gemini 3.1 Flash-Lite, Supabase pgvector, and the Alumnx Jobs MCP server—at roughly two paise per query. Thank you."
