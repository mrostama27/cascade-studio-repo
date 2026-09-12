# Cascade Studio

**An AI-generated classroom simulation engine, built on a pedagogical framework validated in a live business law course.**

Cascade Studio takes a one-line brief — discipline, doctrine, session length — and generates a complete active-learning classroom session: a misconception trap, a doctrine check, a multi-team debate, and an integration question. Built with Claude's API.

**Live: [cascade-studio.onrender.com](https://cascade-studio.onrender.com)** — no install, no sign-in. It runs on a shared monthly budget (roughly 250 generations), and the page says so when it's used up.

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

- **Generation works.** The brief → cascade pipeline runs end to end on Claude's API, with schema validation and up to three automatic repair attempts on malformed output.
- **Editing works.** Every generated cascade is saved automatically, every substantive field is editable in place, and any section can be regenerated on its own with an instruction (`POST /api/revise`) without touching the rest — so a cascade that's 90% right gets fixed, not regenerated. Undo covers both.
- **Course-material upload works.** A PDF or DOCX is text-extracted server-side (`POST /api/extract`, capped at 10 MB and ~30k characters) and passed to the generator as source material, framed as data rather than instructions.
- **Print / PDF works**, in two variants: the full instructor call sheet, and a student handout with every answer stripped (reveal, trap notes, watch-fors, which round is load-bearing).
- **The framework was piloted, not formally validated.** I ran an early version of this framework across roughly seven weeks in a live BUS207 (Business Law) classroom with 120+ students, informally, before this generation engine existed. It informed the design. It is not a controlled study, and I'm not reporting statistics from it here — a proper transfer-of-learning validation study is planned for a future semester.
- **No accounts, no database.** Cascades live in each user's browser local storage. That keeps the hosted version free of any user data, and it means libraries aren't shared between people.
- **Deployed at [cascade-studio.onrender.com](https://cascade-studio.onrender.com), open-by-link and bounded by design, not by sign-in.** Per-connection hourly rate limits slow abuse; a hard monthly spend ceiling (metered from the token counts the API returns) bounds it. When the ceiling is reached, generation and revision return 503 until the 1st; editing, printing and the library keep working. Current spend is visible at [`/health`](https://cascade-studio.onrender.com/health).

I'd rather submit something modest and accurate than something impressive and wrong.

## Screenshots
<img width="1479" height="812" alt="image" src="https://github.com/user-attachments/assets/a737a13a-c238-4846-a3de-cb830b1cc6be" />

<img width="952" height="1285" alt="image" src="https://github.com/user-attachments/assets/4e962af4-a5fe-4c08-b4a5-92079dd686e4" />

## Tech stack

- **Frontend:** React, no framework beyond that — custom CSS-in-JS design system
- **Backend:** Node.js, Express
- **AI:** Claude API (Anthropic)
- **Storage:** Browser local storage (prototype-stage; no database yet)
- **Hosting:** Render — one Node service serving the built frontend and the API (`render.yaml`)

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

Visit `http://localhost:3000`. In development the React dev server on :3000 talks to the backend on :3001 (CORS is open for that; in production it is closed, because the backend serves the frontend itself).

Optional backend environment variables, with defaults:

| Variable | Default | What it does |
|---|---|---|
| `MONTHLY_BUDGET_USD` | `10` | Hard monthly ceiling on model spend. |
| `GENERATE_PER_HOUR` / `REVISE_PER_HOUR` / `EXTRACT_PER_HOUR` | `8` / `30` / `20` | Per-connection hourly rate limits. |
| `DATA_DIR` | `backend/data` | Where the monthly usage meter (`usage.json`) is written. |
| `ALLOWED_ORIGIN` | *(none)* | Production only: one extra origin allowed to call the API cross-origin. |

## Deploying

One Node service: `npm run build` at the repo root builds the React app and copies it into `backend/public`, and `npm start` runs the backend, which serves the app and the API from a single URL.

`render.yaml` is a Render Blueprint that does exactly that; the current deployment is [cascade-studio.onrender.com](https://cascade-studio.onrender.com), and every push to `main` redeploys it. To deploy your own copy:

1. In Render: **New → Blueprint**, pick this repo. Render reads `render.yaml` and creates the service.
2. When prompted, enter `ANTHROPIC_API_KEY`. It is never stored in the repo.
3. **Also set a spend limit in the Anthropic console.** The in-app monthly ceiling is the first line; the console limit is the backstop behind it (the usage meter lives on a persistent disk, but a backstop that doesn't depend on this code is still worth having).

The service listens on Render's `PORT`, reports health at `/health`, and keeps its usage meter on a 1 GB disk mounted at `/var/data`.

## Background

Built while working as a Business Law Teaching Associate under Professor David Wu at Cal Poly's Orfalea College of Business, where the underlying pedagogical framework — misconception trap, doctrine lock, load-bearing debate, integration — was developed and run by hand across a full semester before being generalized into this generation engine.
