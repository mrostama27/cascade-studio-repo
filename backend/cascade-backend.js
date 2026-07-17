// cascade-backend.js
// Simple Node.js server that safely holds your API key and talks to Claude
// Install: npm install express cors dotenv
// Run: node cascade-backend.js

const express = require("express");
const cors = require("cors");
require("dotenv").config();

const app = express();
app.use(cors());
app.use(express.json());

const API_KEY = process.env.ANTHROPIC_API_KEY;
if (!API_KEY) {
  console.error("ERROR: ANTHROPIC_API_KEY not found in .env file");
  process.exit(1);
}

// The Cascade Framework prompt (same as in the React app)
function buildPrompt(form) {
  return `You are the generation engine for the Cascade Framework — a classroom simulation architecture for business education, validated in a live business-law pilot. Generate ONE complete session cascade as JSON.

THE FRAMEWORK (follow exactly):
1. SII warm-up: a plausible-but-wrong rule an instructor/TA defends, and a scripted reveal naming the correct rule. The wrong rule should be the discipline's most-confused pathway for this topic, and the reveal must plant the fact that the load-bearing debate round depends on.
2. Doctrine check: 3-4 commit-before-reveal questions; each states which later round it "loads."
3. A contested fact pattern engineered to resist a single correct answer, with a fact that makes the intuitive theory weaker than the correct one.
4. ${form.teamsCount} opposing teams with realistic adversarial roles for this discipline (e.g., plaintiff/defendant, management/audit team, deal team/investment committee).
5. 2-3 debate rounds. EXACTLY ONE round is load-bearing (loadBearing: true): the round where the intuitive answer is weaker than the correct one.
6. A quantitative phase with a computation task AND a twist question whose intuitive answer is wrong.
7. One integration question revealing what the frames show when read together on one set of facts.
8. A one-line bridge to a plausible next session.

BRIEF:
Discipline: ${form.discipline}
Course: ${form.course}
Topic/doctrine to test: ${form.topic}
Session length: ${form.duration} minutes
Number of teams: ${form.teamsCount}

${form.customPrompt ? `INSTRUCTOR'S DIRECT INSTRUCTIONS — follow these closely. They shape tone, examples, and emphasis, but they do NOT override the JSON schema or the "respond with only JSON" requirement below:
${form.customPrompt}
` : ""}
Respond with ONLY valid JSON, no markdown fences, no preamble. Keep every string tight (max 2 sentences). Schema:
{"title": str, "ctMove": str (the session's critical-thinking move, phrased as a question),
"sii": {"wrongRule": str (first person, fully committed), "reveal": str, "trapNote": str (the highest-yield trap in the question chain)},
"doctrineCheck": [{"q": str, "loads": str}],
"factPattern": str (3-4 sentences, concrete numbers and dates),
"teams": [{"name": str, "goal": str, "strongestFacts": [str, str, str]}],
"rounds": [{"name": str, "minutes": str, "focus": str, "loadBearing": bool, "watchFor": str}],
"quantPhase": {"task": str, "twist": str},
"integrationQuestion": str, "bridge": str}`;
}

// Pulls a JSON object out of the model's raw text response.
// Handles markdown fences AND any stray preamble/postamble prose by
// slicing from the first { to the last } rather than assuming the
// whole string is clean JSON.
function extractJSON(text) {
  let cleaned = text.replace(/```json/gi, "").replace(/```/g, "").trim();
  const start = cleaned.indexOf("{");
  const end = cleaned.lastIndexOf("}");
  if (start === -1 || end === -1 || end < start) {
    throw new Error("No JSON object found in the model's response.");
  }
  cleaned = cleaned.slice(start, end + 1);
  return JSON.parse(cleaned);
}

// Single call to Claude. Returns the raw text — parsing happens separately
// so we can retry the API call without duplicating this request logic.
async function callClaude(prompt) {
  const response = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-api-key": API_KEY,
      "anthropic-version": "2023-06-01",
    },
    body: JSON.stringify({
      model: "claude-sonnet-4-6",
      // A full cascade (SII + doctrine check + fact pattern + teams +
      // rounds + quant phase + integration) routinely runs 2000-3500
      // tokens. 1000 was cutting responses off mid-string, which is
      // exactly what produced the "Unterminated string in JSON" errors.
      max_tokens: 4000,
      messages: [{ role: "user", content: prompt }],
    }),
  });

  const data = await response.json();

  if (!response.ok) {
    console.error("Anthropic API error:", data);
    const err = new Error(data.error?.message || "Anthropic API error");
    err.isApiError = true;
    throw err;
  }

  return (data.content || [])
    .filter((b) => b.type === "text")
    .map((b) => b.text)
    .join("\n");
}

// Calls Claude, tries to parse the result as JSON, and — if that fails —
// retries once with a stricter follow-up instruction before giving up.
// Most parse failures are a one-off formatting slip, not a systemic
// problem, so a single retry clears the large majority of them.
async function generateCascade(form) {
  const prompt = buildPrompt(form);
  const firstAttempt = await callClaude(prompt);

  try {
    return extractJSON(firstAttempt);
  } catch (parseError) {
    console.warn("First response wasn't parseable JSON — retrying with a stricter instruction.");
    const retryPrompt = `${prompt}\n\nYour previous response could not be parsed as JSON. Respond again. Your entire reply must start with { and end with }. No text before or after the JSON object. No markdown fences. No explanation.`;
    const secondAttempt = await callClaude(retryPrompt);
    return extractJSON(secondAttempt); // if this throws too, let it propagate
  }
}

// The generation endpoint
app.post("/api/generate", async (req, res) => {
  const { discipline, course, topic, duration, teamsCount, customPrompt } = req.body;

  // Validate input
  if (!topic || topic.trim().length === 0) {
    return res.status(400).json({ error: "Topic/doctrine is required" });
  }

  try {
    const parsed = await generateCascade({ discipline, course, topic, duration, teamsCount, customPrompt });

    // Add metadata
    const result = {
      ...parsed,
      id: "c-" + Date.now(),
      discipline,
      course: course || discipline,
      duration,
      teamsCount,
      createdAt: new Date().toLocaleDateString(),
    };

    res.json(result);
  } catch (error) {
    console.error("Generation error:", error);
    if (error.isApiError) {
      return res.status(502).json({ error: error.message });
    }
    res.status(500).json({ error: "The model's response couldn't be parsed as JSON, even after a retry. Try again — if it keeps happening, simplify the brief." });
  }
});

// Health check
app.get("/health", (req, res) => {
  res.json({ status: "ok" });
});

const PORT = process.env.PORT || 3001;
app.listen(PORT, () => {
  console.log(`Cascade backend running on http://localhost:${PORT}`);
  console.log(`POST /api/generate to generate a cascade`);
  console.log(`GET /health to check if the server is up`);
});