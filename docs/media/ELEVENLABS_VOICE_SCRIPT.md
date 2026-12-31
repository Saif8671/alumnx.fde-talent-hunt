# Alumnx AI Labs Assistant — ElevenLabs Voiceover Script

**Video File:** `video-clips/alumnx-demo-edited.mp4`  
**Total Runtime:** `1:58` (`117.8 seconds`, `1920x1080 @ 30fps`)  
**Recommended ElevenLabs Settings:**
- **Model:** `Eleven Multilingual v2` or `Eleven Turbo v2.5`
- **Voice Style:** Clear, confident, warm tech-founder / product-demo tone (e.g., *Adam*, *Antoni*, *Josh*, or *Rachel*)
- **Stability:** `0.45 – 0.55` | **Similarity Boost:** `0.75` | **Speed:** `1.0x`

> **Pronunciation Tip:** In ElevenLabs, acronyms and symbols read more naturally when spelled phonetically as written below (e.g., *P-G-vector*, *M-C-P*, *rupees*). Use the **One-Click Copy-Paste Script** at the bottom if you want to generate the full narration in a single ElevenLabs pass.

---

## Timestamped Segment-by-Segment Script

### 1. Intro Title Slide (`0:00 – 0:05`, 5.5s | ~13 words)
> Welcome to the Alumnx AI Labs Assistant, built for the Alumnx AI FDE Talent Hunt.

### 2. Slide: Implemented RAG & Guardrails (`0:05 – 0:11`, 6.5s | ~16 words)
> Under the hood, we implemented a P-G-vector knowledge base with topic-aware chunking, query rewriting, and strict cost guardrails.

### 3. Clip: Knowledge Base Chat, Sources & Out-of-KB Refusal (`0:11 – 0:29`, 18.0s | ~42 words)
> On the WhatsApp-style home screen, tapping a quick question embeds it with Gemini Embedding zero-zero-one and answers strictly from our twenty-eight chunks. Source chips stay collapsed until tapped, while the header and footer track tokens and cost in rupees and dollars.
>
> When asked something outside the knowledge base—like a PhD in Robotics—it refuses cleanly with zero source chips, skipping the answer model below our zero point five five threshold.

### 4. Clip: Founder Bio & Week 4 Curriculum Follow-up (`0:29 – 0:41`, 12.5s | ~27 words)
> Follow-up questions like who founded Alumnx or what is taught in week four are rewritten in context and answered in seconds at roughly two paise per query.

### 5. Slide: Implemented Resume Parse & MCP Matcher (`0:41 – 0:47`, 6.5s | ~16 words)
> Next, we implemented privacy-first resume matching: in-memory parsing, the Alumnx Jobs M-C-P client, and deterministic scoring.

### 6. Clip: Analyzing Resume & Top 5 Job Matches (`0:47 – 0:55`, 8.5s | ~20 words)
> Uploading a P-D-F parses skills in memory without storing raw files, blocks post-job in code, and ranks the top five matching roles.

### 7. Clip: Live Job Listing & Gap Skill Re-Ranking (`0:55 – 1:14`, 19.0s | ~43 words)
> Clicking View Job opens the live listing directly. Below the cards, the assistant asks about missing skills. Confirming S-Q-L adds an amber self-reported pill and immediately re-ranks the scores, while replying no keeps Go marked as a skill gap with a relevant Alumnx program tip.

### 8. Slide: Implemented Admin Analytics & Security (`1:14 – 1:20`, 6.5s | ~16 words)
> Finally, our admin analytics dashboard tracks spend, feedback, and conversions behind timing-safe key auth and atomic rate limits.

### 9. Clip: Admin Dashboard Walkthrough (`1:20 – 1:51`, 31.2s | ~72 words)
> Inside the pre-unlocked dashboard, we monitor total queries, tokens, and spend against our fifty-rupee credit budget. Human ratings from the feedback table are kept strictly separate from A-I evaluated sentiment. Cost by Stage breaks down every Gemini and embedding call, while the similarity histogram, unanswered questions, and common missing skills highlight where to expand the knowledge base—plus per-conversation breakdowns and sanitized C-S-V exports.

### 10. Outro: Metrics & Live URL (`1:51 – 1:58`, 7.0s | ~16 words)
> Built with Next.js, Gemini three point one Flash-Lite, Supabase P-G-vector, and M-C-P. Try it live today. Thank you.

---

## One-Click Copy-Paste Script (For Single-Pass ElevenLabs Generation)

```text
Welcome to the Alumnx AI Labs Assistant, built for the Alumnx AI FDE Talent Hunt. ...

Under the hood, we implemented a P-G-vector knowledge base with topic-aware chunking, query rewriting, and strict cost guardrails. ...

On the WhatsApp-style home screen, tapping a quick question embeds it with Gemini Embedding zero-zero-one and answers strictly from our twenty-eight chunks. Source chips stay collapsed until tapped, while the header and footer track tokens and cost in rupees and dollars. ...

When asked something outside the knowledge base, like a PhD in Robotics, it refuses cleanly with zero source chips, skipping the answer model below our zero point five five threshold. ...

Follow-up questions like who founded Alumnx, or what is taught in week four, are rewritten in context and answered in seconds at roughly two paise per query. ...

Next, we implemented privacy-first resume matching: in-memory parsing, the Alumnx Jobs M-C-P client, and deterministic scoring. ...

Uploading a P-D-F parses skills in memory without storing raw files, blocks post-job in code, and ranks the top five matching roles. ...

Clicking View Job opens the live listing directly. Below the cards, the assistant asks about missing skills. Confirming S-Q-L adds an amber self-reported pill and immediately re-ranks the scores, while replying no keeps Go marked as a skill gap with a relevant Alumnx program tip. ...

Finally, our admin analytics dashboard tracks spend, feedback, and conversions behind timing-safe key auth and atomic rate limits. ...

Inside the pre-unlocked dashboard, we monitor total queries, tokens, and spend against our fifty-rupee credit budget. Human ratings from the feedback table are kept strictly separate from A-I evaluated sentiment. Cost by Stage breaks down every Gemini and embedding call, while the similarity histogram, unanswered questions, and common missing skills highlight where to expand the knowledge base, plus per-conversation breakdowns and sanitized C-S-V exports. ...

Built with Next.js, Gemini three point one Flash-Lite, Supabase P-G-vector, and M-C-P. Try it live today. Thank you.
```

---

## Merging Your ElevenLabs Audio with the Video (Optional Command)

Once you download `voiceover.mp3` from ElevenLabs, you can mux it onto the edited video with a single FFmpeg command:

```powershell
ffmpeg -y -i "video-clips\alumnx-demo-edited.mp4" -i "voiceover.mp3" -c:v copy -c:a aac -b:a 192k -map 0:v:0 -map 1:a:0 -shortest "video-clips\alumnx-demo-final.mp4"
```
