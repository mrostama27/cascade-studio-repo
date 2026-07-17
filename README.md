# Cascade Studio

**An AI-generated classroom simulation engine, built on a pedagogical framework validated in a live business law course.**

Cascade Studio takes a one-line brief — discipline, doctrine, session length — and generates a complete active-learning classroom session: a misconception trap, a doctrine check, a multi-team debate, and an integration question. Built with Claude's API.

---

## The problem

Active learning outperforms lecture. Professors mostly know this. What stops most classes from using it is time: building one well-engineered session — a misconception trap that primes the right confusion, a fact pattern with exactly one load-bearing debate round, an integration question that ties the frames together — takes 3–4 hours of prep. Most professors don't have that time every week, so most classes default to lecture.

## What it does

Cascade Studio generates that session from a brief in about 30 seconds, following a four-phase framework I engineered and piloted in a live undergraduate business law course before generalizing it into this generation engine:

1. **SII Warm-Up** — the instructor (or TA) defends a plausible-but-wrong rule, fully committed. Students pressure-test it through Socratic questioning. A scripted reveal names the correct rule and plants the specific fact the debate later turns on.
2. **Doctrine Check** — commit-before-reveal questions that lock in the abstract rule before students have to apply it under pressure.
3. **Multi-Team Debate** — 2–3 rounds argued on one engineered fact pattern. Exactly one round is *load-bearing*: the round where the intuitive answer is weaker than the correct one, and reaching for intuition costs you the debate.
4. **Quantitative + Integration** — a computation task with a counterintuitive twist, followed by a question that forces students to synthesize what the separate frames reveal about one set of facts.

The sequencing is the actual design work. The misconception trap in Phase 0 exists to plant the exact confusion that Phase 2's load-bearing round is built to correct — miss that connection and the debate runs on the wrong theory. This is what the generation engine has to reproduce, not just "write a debate about X."

## Why this isn't just "ask a chatbot for a lesson plan"

Anyone can ask Claude for a case study. What's harder to replicate is the framework itself: knowing *which* round in a debate should be load-bearing, *what* misconception to prime for it, and *how* to sequence doctrine-check questions so they set up specific later rounds instead of testing recall in isolation. That structure came from designing and running these sessions by hand first — the AI didn't invent the pedagogy, it encodes it.

## Architecture

```
React frontend  →  Node.js/Express backend  →  Claude API
  (the brief)        (holds the API key,          (generates the
                       never exposed to              structured
                       the browser)                  cascade as JSON)
```

The backend constructs a detailed prompt encoding the framework's structure and schema, sends it to Claude, and validates/repairs the JSON response before returning it to the frontend for rendering.

## Status — read this before the rest

This is a working prototype, not a finished product. Being specific about what's true:

- **Generation works.** The brief → cascade pipeline runs end to end on Claude's API, with JSON validation and an automatic retry on malformed output.
- **The framework was piloted, not formally validated.** I ran an early version of this framework across roughly seven weeks in a live BUS207 (Business Law) classroom with 120+ students, informally, before this generation engine existed. It informed the design. It is not a controlled study, and I'm not reporting statistics from it here — a proper transfer-of-learning validation study is planned for a future semester.
- **File upload (course materials → cascade) is UI-complete, not functionally wired.** The interface accepts and validates a PDF/DOCX, but text extraction and prompt injection from the file aren't built yet.
- **Not deployed publicly.** This runs locally against a personal Anthropic API key. There's no hosted demo, no user accounts, no persistent database — cascades are saved to browser local storage.

I'd rather submit something modest and accurate than something impressive and wrong.

## Screenshots
<img width="1479" height="812" alt="image" src="https://github.com/user-attachments/assets/a737a13a-c238-4846-a3de-cb830b1cc6be" />

<img width="952" height="1285" alt="image" src="https://github.com/user-attachments/assets/4e962af4-a5fe-4c08-b4a5-92079dd686e4" />

## Tech stack

- **Frontend:** React, no framework beyond that — custom CSS-in-JS design system
- **Backend:** Node.js, Express
- **AI:** Claude API (Anthropic)
- **Storage:** Browser local storage (prototype-stage; no database yet)

## Running it locally

```bash
# Backend
cd backend
npm install
# Add your own Anthropic API key to a .env file:
#   ANTHROPIC_API_KEY=your-key-here
#   PORT=3001
node cascade-backend.js

# Frontend (separate terminal)
cd frontend
npm install
npm start
```

Visit `http://localhost:3000`.

## Background

Built while working as a Business Law Teaching Associate under Professor David Wu at Cal Poly's Orfalea College of Business, where the underlying pedagogical framework — misconception trap, doctrine lock, load-bearing debate, integration — was developed and run by hand across a full semester before being generalized into this generation engine.
