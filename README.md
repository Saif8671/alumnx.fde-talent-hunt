# Alumnx AI Labs Assistant

> An AI-powered assistant for Alumnx AI Labs that answers questions from a Supabase `pgvector` knowledge base, parses resumes in memory, matches candidates with jobs via the Alumnx Jobs MCP server, and provides a protected usage analytics dashboard.

![Next.js](https://img.shields.io/badge/Next.js-16-black?logo=next.js)
![React](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black)
![TypeScript](https://img.shields.io/badge/TypeScript-86.7%25-3178C6?logo=typescript&logoColor=white)
![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS-4-06B6D4?logo=tailwindcss&logoColor=white)
![Supabase](https://img.shields.io/badge/Supabase-pgvector-3FCF8E?logo=supabase&logoColor=white)
![Google Gemini](https://img.shields.io/badge/Google_Gemini-API-4285F4?logo=google&logoColor=white)

**Live Demo:** [aluminix-hazel.vercel.app](https://aluminix-hazel.vercel.app)  
**Demo Video:** [Watch on Google Drive](https://drive.google.com/file/d/1KzKdOPqg844rdBkuIChvUhUBLISSa6xk/view?usp=sharing)

---

## Table of Contents

- [Overview](#overview)
- [Features](#features)
- [Tech Stack](#tech-stack)
- [Architecture](#architecture)
- [Project Structure](#project-structure)

---

## Overview

**Alumnx AI Labs Assistant** combines Retrieval-Augmented Generation (RAG), stateless resume analysis, and Model Context Protocol (MCP) job matching into a single Next.js application. Built with security and observability in mind, it includes device isolation, rate limiting, PII redaction, prompt-injection safeguards, and an admin-protected analytics dashboard.

---

## Features

- **Knowledge-Base Chat (RAG):** Answers questions grounded in a Supabase `pgvector` knowledge base with retrieval, source chips, follow-up rewriting, and out-of-scope refusal.
- **In-Memory Resume Parsing:** Processes uploaded PDF and DOCX resumes completely in memory (no raw resume files persisted) and applies deterministic job scoring.
- **MCP Job Search Integration:** Connects to the Alumnx Jobs MCP server to match candidates with open roles, with `post_job` explicitly blocked in application code.
- **Protected Admin Dashboard:** Tracks usage, API costs, user feedback, sentiment, retrieval health, and conversions at `/dashboard`.
- **Security & Safeguards:** Enforces device isolation, rate limits, regex-based PII redaction, and prompt-injection protection.

---

## Tech Stack

| Layer | Technologies |
| :--- | :--- |
| **Framework** | Next.js 16 (App Router), React 19, TypeScript |
| **Styling & Charts** | Tailwind CSS 4, Recharts |
| **AI & Retrieval** | Google Gemini API, Supabase Postgres (`pgvector`) |
| **Integrations** | Model Context Protocol (MCP) SDK |

---

## Architecture

1. **Client & API Layer:** The browser UI communicates with route handlers under `src/app/api/`.
2. **RAG Chat Pipeline:** Incoming questions are embedded, matched against the top five `kb_chunks` in Supabase `pgvector`, and sent with only the selected context to Google Gemini.
3. **Resume & Job Matching:** Uploaded PDF/DOCX resumes are parsed in memory to extract structured candidate data. The app queries the Alumnx Jobs MCP server and ranks matches deterministically via `src/lib/jobs/scoring.ts`.
4. **Data & Pricing:** Supabase stores structured application data and usage metrics (never raw resume files). Model pricing constants and the manual USD-to-INR conversion rate live in `src/lib/config/pricing.ts`.

---

## Project Structure

```text
aluminix/
├── src/
│   ├── app/                  # Next.js pages and API route handlers
│   ├── components/           # Client-facing React components
│   └── lib/                  # Server-side domain modules, pricing, scoring & integrations
├── scripts/                  # Knowledge-base ingestion and demo-data seeding
├── supabase/
│   └── migrations/           # Ordered SQL database migrations
├── tests/                    # Node test-runner test suite
├── public/                   # Static assets
├── docs/
│   ├── audits/               # Audit and review records (e.g., FDE_AUDIT.md)
│   ├── project/              # Submission, test, and project-state notes
│   └── media/                # Presentation and voice scripts
└── knowledge-base.md         # Source content for ingestion
