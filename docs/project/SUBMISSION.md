# Final Submission Details (`SUBMISSION.md`)

## Deliverables Form Fields

- **Deployed Application URL**: `https://aluminix-hazel.vercel.app`
- **GitHub Repository URL**: `https://github.com/Saif8671/aluminix`
- **Explanation Video URL**: `<PASTE_RECORDED_VIDEO_URL_HERE>`
- **Test Login / Admin Note**:
  - **Chat (`/`)**: No login required (uses per-browser `device_id` in `localStorage`).
  - **Admin Dashboard (`/dashboard`)**: Protected by `DASHBOARD_ADMIN_KEY`. Enter the admin passcode when prompted: `<PASTE_DASHBOARD_ADMIN_KEY_HERE>`.

---

## Three Things a Judge Should Try First

1. **Knowledge Base Grounding & Refusal (`/`)**:
   - Ask `"What are the program fees and plans?"` → returns exact plans (`₹20,060` / `₹25,000`), expandable `Sources (n)` chips, and INR/USD cost in the header and footer.
   - Ask `"Does Alumnx offer a PhD program in Robotics?"` → strictly refuses with `"I could not find that in the Alumnx Knowledge Base."` and shows no source chips.
2. **Resume Upload & Gap-Skill Re-Ranking (`/`)**:
   - Upload a `.pdf` or `.docx` resume (up to 5 MB) → parses skills in-memory, queries the Alumnx Jobs MCP server (`post_job` blocked in code), scores top 5 jobs deterministically, and asks about the top missing skill.
   - Type `"Yes, I have"` in chat → adds the skill as `(Self-reported)` and immediately re-ranks the job matches.
3. **Admin Analytics Dashboard (`/dashboard`)**:
   - Open `/dashboard` with the admin passcode → inspect `"Credit used"` (`Rs 50` budget progress bar), **Human Provided** (`feedback`) vs. **AI Evaluated** (`sentiment_evals`) kept strictly separate, **Cost by Stage** in INR & USD, **KB Health** similarity histogram, and click any row for the per-query breakdown.
