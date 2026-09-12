import { useState, useEffect, useCallback, useMemo, useRef, useLayoutEffect } from "react";
import { loadLibrary, addToLibrary, updateInLibrary, deleteFromLibrary, clearLibrary } from "./storage";

/* ============================================================
   CASCADE STUDIO — v2 (structure redesign, same visual identity)
   Built against the sample cascade so every UI state renders
   without a working backend. Backend/API contract unchanged.
   ============================================================ */

const T = {
  bluebook: "#D9E2EC",
  bluebookDeep: "#C3D1DF",
  paper: "#FBFAF5",
  ink: "#16233B",
  inkSoft: "#3D4E6B",
  rule: "#A9BDCF",
  red: "#A4302A", // grader's pen
  redSoft: "#F3E2E0",
  brass: "#8A6D2F", // also doubles as the "advisory" amber tone
  brassSoft: "#F0EAD8",
};

const FONTS = `
@import url('https://fonts.googleapis.com/css2?family=Zilla+Slab:wght@500;600;700&family=Public+Sans:wght@400;500;600;700&family=IBM+Plex+Mono:wght@400;500;600&display=swap');
.cs-root { font-family: 'Public Sans', system-ui, sans-serif; }
.cs-display { font-family: 'Zilla Slab', serif; }
.cs-mono { font-family: 'IBM Plex Mono', monospace; }
.cs-btn { transition: transform .12s ease, box-shadow .12s ease; }
.cs-btn:hover:not(:disabled) { transform: translateY(-1px); box-shadow: 0 3px 0 rgba(22,35,59,.25); }
.cs-btn:focus-visible, .cs-input:focus-visible, .cs-tab:focus-visible, .cs-card:focus-visible, .cs-chip:focus-visible { outline: 2px solid #16233B; outline-offset: 2px; }
.cs-card { transition: transform .12s ease, box-shadow .12s ease; }
.cs-card:hover { transform: translateY(-2px); box-shadow: 0 4px 0 rgba(22,35,59,.18); }
.cs-chip { transition: background .12s ease, border-color .12s ease; cursor: pointer; }
.cs-chip:hover { background: ${T.brassSoft}; border-color: ${T.brass}; }
.cs-dropzone { transition: border-color .15s ease, background .15s ease; cursor: pointer; }
.cs-dropzone:hover, .cs-dropzone.is-over { border-color: ${T.brass} !important; background: ${T.brassSoft} !important; }
@keyframes cs-pulse { 0%,100% { opacity:.35 } 50% { opacity:1 } }
.cs-pulse { animation: cs-pulse 1.4s ease-in-out infinite; }
/* Editable fields inherit the surrounding typography so the call sheet still
   reads as a document rather than a form. textarea does not inherit fonts by
   default, hence the explicit font/color/line-height inherit. */
.cs-editable {
  font: inherit; color: inherit; line-height: inherit; letter-spacing: inherit;
  background: transparent; border: none; border-radius: 0; padding: 1px 3px; margin: -1px -3px;
  width: calc(100% + 6px); box-sizing: border-box; display: block; resize: none; overflow: hidden;
  transition: background .12s ease, box-shadow .12s ease;
}
.cs-editable:hover { background: ${T.brassSoft}; }
.cs-editable:focus { background: #fff; outline: none; box-shadow: 0 0 0 1px ${T.rule}; }
.cs-editable::placeholder { color: ${T.inkSoft}; opacity: .5; font-style: italic; }
.cs-minutes { text-align: center; }
.cs-lb-toggle { cursor: pointer; font-family: 'IBM Plex Mono', monospace; }
@media (prefers-reduced-motion: reduce) { .cs-editable { transition: none; } }

/* Print — the browser's own dialog supplies "Save as PDF", so no library.
   Two variants off one document: the call sheet keeps everything, the
   handout drops what students must not see before they commit. */
@media print {
  .cs-noprint { display: none !important; }
  body[data-print-mode="student"] .cs-instructor-only { display: none !important; }
  @page { margin: 0.55in; }
  html, body, .cs-root { background: #fff !important; }
  .cs-root { min-height: 0 !important; }
  .cs-sheet { box-shadow: none !important; border: none !important; }
  .cs-sheet-body { padding: 0 !important; }
  .cs-masthead { padding-left: 0 !important; padding-right: 0 !important; }
  main { padding: 0 !important; max-width: none !important; }
  .cs-section, .cs-round, .cs-team { break-inside: avoid; }
  * { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
}
@media (prefers-reduced-motion: reduce) {
  .cs-btn, .cs-card, .cs-chip, .cs-dropzone { transition: none; }
  .cs-pulse { animation: none; opacity: .8; }
}
`;

const ruledLines = {
  backgroundImage: `repeating-linear-gradient(to bottom, transparent 0px, transparent 27px, ${T.rule} 27px, ${T.rule} 28px)`,
};

// CRA only exposes env vars prefixed REACT_APP_ to the client bundle —
// anything else is silently stripped, which is intentional (prevents
// server-side secrets from leaking into client code). In a production
// build the backend serves this bundle itself, so the API is same-origin
// and the URL is empty; in dev the CRA server on :3000 talks to :3001.
const BACKEND_URL = process.env.REACT_APP_API_URL ?? (process.env.NODE_ENV === "production" ? "" : "http://localhost:3001");
const IS_PROD_BUILD = process.env.NODE_ENV === "production";

/* ---------- framework metadata (drives phase selection + warnings + loading copy) ---------- */
const PHASES = [
  { key: "sii", label: "SII Warm-Up", blurb: "Instructor defends a plausible wrong rule, then reveals the correct one and plants the fact the debate turns on.", loadingLine: "Building the misconception trap…" },
  { key: "doctrineCheck", label: "Doctrine Check", blurb: "Commit-before-reveal questions. Each one loads a specific later round.", loadingLine: "Locking the doctrine…" },
  { key: "debate", label: "Multi-Team Debate", blurb: "2–3 rounds on one fact pattern. Exactly one round is load-bearing.", loadingLine: "Engineering the fact pattern & assigning teams…" },
  { key: "integration", label: "Quantitative + Integration", blurb: "A computation, then a synthesis question tying the frames together.", loadingLine: "Setting the load-bearing round & integration…" },
];
const DEFAULT_PHASES = { sii: true, doctrineCheck: true, debate: true, integration: true };

const EDIT_COALESCE_MS = 700; // typing pause that ends one undo step and starts the next
const HISTORY_LIMIT = 50;

function getPhaseWarnings(phases) {
  const w = [];
  if (!phases.sii && phases.debate) w.push({ key: "sii-debate", text: "The load-bearing round runs without its primer. Students will reach for the intuitive theory instead of the correct one." });
  if (!phases.doctrineCheck && phases.debate) w.push({ key: "doctrine-debate", text: "No abstract baseline. Transfer can't be measured — there's nothing to cross-tab the debate against." });
  if (!phases.integration) w.push({ key: "integration-off", text: "Students leave with separate rules and no synthesis. This is the phase the whole session builds toward." });
  return w;
}
const isPartial = (phases) => Object.values(phases).some((v) => !v);
const skippedLabels = (phases) => PHASES.filter((p) => phases && phases[p.key] === false).map((p) => p.label);

/* ---------- doctrine field examples ---------- */
const DOCTRINE_CHIPS = [
  { label: "Post-sale duty to warn", discipline: "Business Law" },
  { label: "Transfer of control vs. FOB terms", discipline: "Financial Accounting" },
  { label: "Scope of employment", discipline: "Business Law" },
];

/* ---------- full-brief starter templates (shown in the empty output state) ---------- */
const EXAMPLE_BRIEFS = [
  {
    discipline: "Business Law", course: "BUS207", topic: "Post-sale duty to warn",
    duration: "110", teamsCount: "2", customPrompt: "",
    blurb: "A manufacturer's own post-market data creates a duty most students don't expect.",
  },
  {
    discipline: "Financial Accounting", course: "ACC301", topic: "Transfer of control vs. FOB shipping point",
    duration: "110", teamsCount: "2", customPrompt: "",
    blurb: "FOB terms say title passed. The side letter says control never did.",
  },
  {
    discipline: "Business Law", course: "BUS207", topic: "Scope of employment",
    duration: "75", teamsCount: "2", customPrompt: "",
    blurb: "An employee's detour blurs who's actually on the hook for what happens next.",
  },
];

/* ---------- dev-only state forcer (bottom-left) ---------- */
const DEV_STATES = [
  { key: "live", label: "Live" },
  { key: "loading", label: "Loading" },
  { key: "success", label: "Success" },
  { key: "server-error", label: "Server error" },
  { key: "partial", label: "Partial framework" },
];

const SAMPLE = {
  id: "sample-meridian",
  sample: true,
  createdAt: "From the pilot course",
  title: "The Shipment That Wasn't a Sale",
  discipline: "Financial Accounting",
  course: "ACC301 · Intermediate Accounting",
  duration: "110",
  teamsCount: "2",
  ctMove: "What did the paper say, what did the substance say, and which one did the accounting follow?",
  sii: {
    wrongRule: "Revenue is recognized at shipment. Once goods leave the dock and the invoice issues, revenue is earned — returns are a collections problem, not a revenue problem.",
    reveal: "ASC 606 Step 5: revenue is recognized when control transfers — not title, not shipment, not cash. A full-return side letter means control never transferred. The company's own paper defeats the company's own recognition.",
    trapNote: "Highest-yield trap: the TA cites ASC 606 to defend delivery-based recognition — the exact standard written to kill that rule.",
  },
  doctrineCheck: [
    { q: "Consignment scenario: retailer can return unsold units, pays on sell-through. When is revenue recognized?", loads: "Loads R2 (control)" },
    { q: "Customer with doubtful ability to pay signs a contract. Is there a contract for revenue purposes?", loads: "Loads R1 (Step 1)" },
    { q: "A 3%-of-revenue misstatement converts a covenant breach into compliance. Material?", loads: "Loads R3 (SAB 99)" },
    { q: "Reverse a $2.4M sale at 40% gross margin — pretax income effect?", loads: "Loads Phase 3 math" },
  ],
  factPattern:
    "Meridian Fitness ships $2.4M of treadmills on Dec 28 (FOB shipping point) to a distributor that never ordered more than $400K — with a concealed side letter granting full return rights for 180 days, freight paid by Meridian. The controller objects in writing; the CEO replies 'Book it.' Revenue as reported: $48.0M. Covenant floor and CEO bonus both sit at $6.0M. In February, 40% comes back.",
  teams: [
    {
      name: "Management",
      goal: "Defend the Q4 recognition across all three rounds.",
      strongestFacts: ["Signed PO, invoice issued, FOB shipping point — title passed", "Pinnacle is a real customer with payment history", "Misstatement is 5% of revenue — at the conventional threshold, not above it"],
    },
    {
      name: "Engagement (Audit) Team",
      goal: "Show control never transferred and the misstatement is material.",
      strongestFacts: ["Full-return side letter, concealed from auditors and board", "Meridian pays return freight — retained risk of ownership", "Misstatement converts covenant breach into compliance and vests the bonus"],
    },
  ],
  rounds: [
    { name: "R1 · Contract Existence & Collectibility", minutes: "15", focus: "Was this a genuine contract with commercial substance, or an escape-hatch arrangement?", loadBearing: false, watchFor: "Anyone treating the signed PO as dispositive of Step 1." },
    { name: "R2 · Transfer of Control vs. Risk-of-Loss Formalism", minutes: "15", focus: "FOB terms say title passed. The control indicators say it never did. Which governs?", loadBearing: true, watchFor: "Anyone arguing FOB terms end the analysis. Probe: what did Meridian's own paper say, and who did they show it to?" },
    { name: "R3 · Materiality (SAB 99)", minutes: "15", focus: "5% of revenue, 15% of pretax income, and it flips a covenant. Quantitative vs. qualitative materiality.", loadBearing: false, watchFor: "Anyone treating 5% as a magic line." },
  ],
  quantPhase: {
    task: "Restate: revenue $48.0M → $45.6M; pretax income $6.4M → $5.44M. Covenant now breached; bonus does not vest.",
    twist: "Assume the misstatement were only 3% of revenue — immaterial? No. SAB 99: covenant flip, compensation effect, and trend-masking make it qualitatively material.",
  },
  integrationQuestion:
    "Contract substance, transfer of control, and materiality are not three separate questions — they are three lenses on one governance failure: the company that wrote the side letter showed it to no one.",
  bridge: "Next session: audit evidence & professional skepticism. Plant: channel stuffing at enterprise scale in the SEC enforcement record.",
};

/* ---------- small pieces ---------- */
function Tag({ children, tone = "ink" }) {
  const tones = {
    ink: { background: T.ink, color: T.paper },
    red: { background: T.red, color: T.paper },
    brass: { background: T.brassSoft, color: T.brass, border: `1px solid ${T.brass}` },
    ghost: { background: "transparent", color: T.inkSoft, border: `1px solid ${T.rule}` },
    partial: { background: T.paper, color: T.red, border: `1.5px dashed ${T.brass}` },
  };
  return (
    <span className="cs-mono" style={{ ...tones[tone], fontSize: 10, letterSpacing: "0.08em", textTransform: "uppercase", padding: "3px 8px", display: "inline-block" }}>
      {children}
    </span>
  );
}

function Field({ label, hint, children }) {
  return (
    <label style={{ display: "block", marginBottom: 14 }}>
      <span className="cs-mono" style={{ display: "block", fontSize: 11, letterSpacing: "0.08em", textTransform: "uppercase", color: T.inkSoft, marginBottom: 5 }}>{label}</span>
      {children}
      {hint && <span style={{ display: "block", fontSize: 12, color: T.inkSoft, marginTop: 5, lineHeight: 1.4, fontStyle: "italic" }}>{hint}</span>}
    </label>
  );
}

const inputStyle = {
  width: "100%", boxSizing: "border-box", background: T.paper, border: `1px solid ${T.rule}`,
  borderRadius: 0, padding: "9px 10px", fontSize: 14, color: T.ink, fontFamily: "'Public Sans', sans-serif",
};

/* ---------- phase clock ----------
   Start times are derived, never stored. Rounds carry real minutes; the
   rest of the session is split among the other enabled phases in the
   proportions the original 110-minute design used (12 : 15 : 15 : 23 for
   warm-up, doctrine check, fact-pattern setup, integration). Editing a
   round's minutes or the session length moves every later timestamp; a
   disabled phase hands its share to the others. */
const PHASE_WEIGHTS = { sii: 12, doctrineCheck: 15, setup: 15, integration: 23 };

function phaseStartTimes(c) {
  const duration = Number(c.duration) || 0;
  const used = c.phasesUsed || {};
  const on = (k) => used[k] !== false;
  const roundMinutes = on("debate") ? (c.rounds || []).reduce((s, r) => s + (Number(r.minutes) || 0), 0) : 0;
  const flexible = Math.max(0, duration - roundMinutes);

  const slots = [on("sii") && "sii", on("doctrineCheck") && "doctrineCheck", on("debate") && "setup", on("integration") && "integration"].filter(Boolean);
  const weightTotal = slots.reduce((s, k) => s + PHASE_WEIGHTS[k], 0) || 1;
  const minutesFor = (k) => Math.round((flexible * PHASE_WEIGHTS[k]) / weightTotal);

  let t = 0;
  const start = {};
  if (on("sii")) { start.sii = t; t += minutesFor("sii"); }
  if (on("doctrineCheck")) { start.doctrineCheck = t; t += minutesFor("doctrineCheck"); }
  if (on("debate")) { start.debate = t; t += minutesFor("setup") + roundMinutes; }
  if (on("integration")) start.integration = t;
  return start;
}

const clock = (minutes) => (minutes ? `~${minutes}:00` : "0:00");

/* ---------- immutable nested read/write, so an edit to one field never
     mutates the cascade already sitting in the library ---------- */
function getIn(obj, path) {
  return path.reduce((o, k) => (o == null ? undefined : o[k]), obj);
}
function setIn(obj, path, value) {
  if (path.length === 0) return value;
  const [key, ...rest] = path;
  const copy = Array.isArray(obj) ? [...obj] : { ...obj };
  copy[key] = setIn(obj?.[key], rest, value);
  return copy;
}

/* ---------- in-place editable field ----------
   A textarea rather than contentEditable: contentEditable fights React's
   reconciliation and drops the caret mid-word on re-render. Height is set
   from scrollHeight on every value change so the field grows with its text
   and never scrolls internally. */
function EditableText({ value, onChange, placeholder, style, className = "" }) {
  const ref = useRef(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight}px`;
  }, [value]);
  return (
    <textarea
      ref={ref}
      rows={1}
      className={`cs-editable ${className}`}
      value={value ?? ""}
      placeholder={placeholder}
      onChange={(e) => onChange(e.target.value)}
      style={style}
    />
  );
}

/* ---------- print / save-as-PDF ----------
   Two documents out of one cascade. The split isn't cosmetic: trapNote,
   watchFor, which round is load-bearing, the SII reveal and the quant twist
   are all answers. Handing them to students before they commit is precisely
   what the framework is built to prevent. */
function PrintControl({ onPrint }) {
  const [open, setOpen] = useState(false);

  if (!open) {
    return (
      <button
        type="button"
        className="cs-mono"
        onClick={() => setOpen(true)}
        title="Print, or save as PDF"
        style={{ background: "transparent", border: `1px solid ${T.rule}`, color: T.inkSoft, fontSize: 10, letterSpacing: "0.08em", padding: "2px 8px", cursor: "pointer", flexShrink: 0 }}
      >
        ⎙ PRINT
      </button>
    );
  }

  const opt = {
    background: "transparent", border: `1px solid ${T.ink}`, color: T.ink,
    fontSize: 10, letterSpacing: "0.08em", padding: "2px 8px", cursor: "pointer", flexShrink: 0,
    fontFamily: "'IBM Plex Mono', monospace",
  };
  return (
    <span style={{ display: "inline-flex", gap: 4, alignItems: "center", flexShrink: 0 }}>
      <button type="button" style={opt} onClick={() => { setOpen(false); onPrint("instructor"); }} title="Everything, including trap notes, watch-fors and the load-bearing round">
        CALL SHEET
      </button>
      <button type="button" style={opt} onClick={() => { setOpen(false); onPrint("student"); }} title="Fact pattern, teams and rounds only — no reveals, no answers">
        HANDOUT
      </button>
      <button type="button" onClick={() => setOpen(false)} style={{ background: "transparent", border: "none", color: T.inkSoft, cursor: "pointer", fontSize: 13, padding: "0 2px" }} title="Cancel">
        ×
      </button>
    </span>
  );
}

/* ---------- per-section AI revision ----------
   Owns its own prompt/busy/error state so a revision in flight on one
   section leaves every other section interactive, and so a failure reports
   next to the thing that failed rather than at the top of the page. */
function ReviseControl({ section, onRevise }) {
  const [open, setOpen] = useState(false);
  const [instruction, setInstruction] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  async function submit() {
    const text = instruction.trim();
    if (!text || busy) return;
    setBusy(true);
    setError(null);
    const failure = await onRevise(section, text);
    setBusy(false);
    if (failure) setError(failure);
    else { setOpen(false); setInstruction(""); }
  }

  if (!open) {
    return (
      <button
        type="button"
        className="cs-mono cs-revise-btn"
        onClick={() => setOpen(true)}
        title={`Rewrite this section with AI — the rest of the cascade is left alone`}
        style={{ background: "transparent", border: `1px solid ${T.rule}`, color: T.inkSoft, fontSize: 10, letterSpacing: "0.08em", padding: "2px 8px", cursor: "pointer", flexShrink: 0 }}
      >
        ✦ REVISE
      </button>
    );
  }

  return (
    <div style={{ border: `1px solid ${T.brass}`, background: T.brassSoft, padding: "10px 12px", margin: "8px 0", width: "100%" }}>
      <textarea
        autoFocus
        className="cs-input"
        value={instruction}
        onChange={(e) => setInstruction(e.target.value)}
        onKeyDown={(e) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) submit(); }}
        placeholder={`How should this section change? e.g. "make it a family-owned business, not a public company"`}
        disabled={busy}
        style={{ width: "100%", boxSizing: "border-box", background: T.paper, border: `1px solid ${T.rule}`, borderRadius: 0, padding: "8px 10px", fontSize: 13, color: T.ink, fontFamily: "'IBM Plex Mono', monospace", minHeight: 56, resize: "vertical" }}
      />
      <div style={{ display: "flex", gap: 8, alignItems: "center", marginTop: 8, flexWrap: "wrap" }}>
        <button
          type="button"
          className="cs-btn"
          onClick={submit}
          disabled={busy || !instruction.trim()}
          style={{ background: busy || !instruction.trim() ? T.inkSoft : T.red, color: T.paper, border: "none", padding: "7px 16px", fontSize: 13, fontWeight: 600, cursor: busy || !instruction.trim() ? "not-allowed" : "pointer", fontFamily: "'Public Sans', sans-serif" }}
        >
          {busy ? "Revising…" : "Revise section"}
        </button>
        <button
          type="button"
          onClick={() => { setOpen(false); setError(null); }}
          disabled={busy}
          style={{ background: "transparent", border: `1px solid ${T.rule}`, color: T.inkSoft, padding: "7px 14px", fontSize: 13, fontWeight: 600, cursor: busy ? "not-allowed" : "pointer", fontFamily: "'Public Sans', sans-serif" }}
        >
          Cancel
        </button>
        <span className="cs-mono" style={{ fontSize: 10, color: T.brass }}>
          {busy ? "only this section is being rewritten" : "⌘/Ctrl + Enter · undoable"}
        </span>
      </div>
      {error && (
        <div className="cs-mono" style={{ marginTop: 8, fontSize: 11.5, color: T.red, background: T.redSoft, border: `1px solid ${T.red}`, padding: "6px 10px", lineHeight: 1.5 }}>
          ▲ {error}
        </div>
      )}
    </div>
  );
}

/* ---------- doctrine field with chips + soft nudge ---------- */
function DoctrineField({ value, onChange, onChipPick }) {
  const trimmed = value.trim();
  const wordCount = trimmed ? trimmed.split(/\s+/).length : 0;
  const isThin = wordCount === 1; // one word only — not blocked, just nudged

  return (
    <Field label="What should students argue about?" hint="Name a rule where the intuitive answer is wrong. The engine builds the trap around it.">
      <input
        className="cs-input"
        style={{ ...inputStyle, fontSize: 15, padding: "10px 12px" }}
        placeholder="e.g., post-sale duty to warn"
        value={value}
        onChange={onChange}
      />
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: 8 }}>
        {DOCTRINE_CHIPS.map((c) => (
          <button
            key={c.label}
            type="button"
            className="cs-chip"
            onClick={() => onChipPick(c)}
            style={{ background: "transparent", border: `1px solid ${T.rule}`, color: T.inkSoft, fontSize: 12, padding: "4px 10px", fontFamily: "'Public Sans', sans-serif" }}
          >
            {c.label}
          </button>
        ))}
      </div>
      {isThin && (
        <div className="cs-mono" style={{ marginTop: 6, fontSize: 11.5, color: T.brass, lineHeight: 1.5 }}>
          ▲ One word may be too broad — try pairing it with the specific rule, e.g. "scope of employment" rather than "employment."
        </div>
      )}
    </Field>
  );
}

/* ---------- course-material upload ----------
   The file goes to POST /api/extract and only the extracted text comes
   back; the client then sends that text with the brief. Extraction is
   kept separate from generation on purpose: a scanned PDF with no text
   layer fails here in a second, for free, instead of after a paid model
   call — and the instructor can read what was extracted before it shapes
   a cascade. The picker is the device's own (Finder, Files, Explorer). */
const MATERIAL_MAX_BYTES = 10 * 1024 * 1024;
const MATERIAL_EXTENSIONS = [".pdf", ".docx"];

function MaterialUpload({ material, onMaterial, serverOnline }) {
  const inputRef = useRef(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [over, setOver] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);
  const offline = serverOnline === false;
  const blocked = busy || offline;

  async function handleFile(file) {
    if (!file) return;
    setError(null);
    const ext = (file.name.match(/\.[^.]+$/) || [""])[0].toLowerCase();
    if (!MATERIAL_EXTENSIONS.includes(ext)) { setError("Only .pdf and .docx files are supported."); return; }
    if (file.size > MATERIAL_MAX_BYTES) { setError("That file is over the 10 MB limit."); return; }

    setBusy(true);
    try {
      const body = new FormData();
      body.append("file", file);
      const response = await fetch(`${BACKEND_URL}/api/extract`, { method: "POST", body });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || "The upload failed.");
      onMaterial(data);
      setPreviewOpen(false);
    } catch (e) {
      setError(e.message || "Couldn't reach the backend.");
    }
    setBusy(false);
    if (inputRef.current) inputRef.current.value = ""; // so re-picking the same file fires onChange again
  }

  const label = (
    <span className="cs-mono" style={{ display: "block", fontSize: 11, letterSpacing: "0.08em", textTransform: "uppercase", color: T.inkSoft, marginBottom: 5 }}>
      Or build from your materials (PDF, DOCX)
    </span>
  );
  const ghostBtn = { background: "transparent", border: `1px solid ${T.rule}`, color: T.inkSoft, fontSize: 10, letterSpacing: "0.08em", padding: "2px 8px", cursor: "pointer", fontFamily: "'IBM Plex Mono', monospace" };

  if (material) {
    return (
      <div style={{ marginTop: 4, marginBottom: 16 }}>
        {label}
        <div style={{ border: `1px solid ${T.brass}`, background: T.brassSoft, padding: "10px 14px" }}>
          <div style={{ display: "flex", gap: 10, alignItems: "baseline", flexWrap: "wrap" }}>
            <span style={{ fontWeight: 600, color: T.ink, fontSize: 13.5 }}>{material.name}</span>
            <span className="cs-mono" style={{ fontSize: 10.5, color: T.inkSoft }}>
              {material.pages ? `${material.pages} pages · ` : ""}{material.chars.toLocaleString()} characters read
            </span>
            <span style={{ flex: 1 }} />
            <button type="button" onClick={() => setPreviewOpen((o) => !o)} style={ghostBtn}>{previewOpen ? "HIDE" : "PREVIEW"}</button>
            <button type="button" onClick={() => { onMaterial(null); setPreviewOpen(false); }} style={{ ...ghostBtn, color: T.red, borderColor: T.red }}>REMOVE</button>
          </div>
          {material.empty && (
            <div className="cs-mono" style={{ marginTop: 8, fontSize: 11.5, color: T.red, background: T.redSoft, border: `1px solid ${T.red}`, padding: "6px 10px", lineHeight: 1.5 }}>
              ▲ No text could be read from this file. If it's a scanned PDF it has no text layer — it will add nothing to the brief.
            </div>
          )}
          {material.truncated && (
            <div className="cs-mono" style={{ marginTop: 8, fontSize: 11, color: T.brass, lineHeight: 1.5 }}>
              ▲ Long document — only the first {material.chars.toLocaleString()} of {material.totalChars.toLocaleString()} characters are sent. Trim the file to the chapter you want if the wrong part got cut.
            </div>
          )}
          {previewOpen && (
            <pre className="cs-mono" style={{ marginTop: 8, marginBottom: 0, maxHeight: 180, overflow: "auto", whiteSpace: "pre-wrap", fontSize: 11.5, lineHeight: 1.5, color: T.ink, background: T.paper, border: `1px solid ${T.rule}`, padding: "8px 10px" }}>
              {material.text.slice(0, 1200)}{material.text.length > 1200 ? "\n…" : ""}
            </pre>
          )}
          <div className="cs-mono" style={{ fontSize: 10.5, color: T.brass, marginTop: 6, letterSpacing: "0.04em" }}>
            → sent to Claude as source material alongside your brief. The file itself is not stored.
          </div>
        </div>
      </div>
    );
  }

  return (
    <div style={{ marginTop: 4, marginBottom: 16 }}>
      {label}
      <input
        ref={inputRef}
        type="file"
        accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
        style={{ display: "none" }}
        onChange={(e) => handleFile(e.target.files?.[0])}
      />
      <div
        role="button"
        tabIndex={0}
        aria-disabled={blocked}
        className={`cs-dropzone${over ? " is-over" : ""}`}
        onClick={() => !blocked && inputRef.current?.click()}
        onKeyDown={(e) => { if ((e.key === "Enter" || e.key === " ") && !blocked) { e.preventDefault(); inputRef.current?.click(); } }}
        onDragOver={(e) => { e.preventDefault(); if (!blocked) setOver(true); }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => { e.preventDefault(); setOver(false); if (!blocked) handleFile(e.dataTransfer.files?.[0]); }}
        style={{ border: `1.5px dashed ${T.rule}`, padding: "14px", textAlign: "center", fontSize: 13, color: T.inkSoft, opacity: offline ? 0.6 : 1, cursor: blocked ? "not-allowed" : "pointer" }}
      >
        {busy ? "Reading the file…" : offline ? "Server not responding — uploads will work once it's back." : "Drop a PDF or DOCX here, or click to choose one from this device. Up to 10 MB."}
      </div>
      {error && (
        <div className="cs-mono" style={{ marginTop: 6, fontSize: 11.5, color: T.red, lineHeight: 1.5 }}>▲ {error}</div>
      )}
    </div>
  );
}

/* ---------- advanced phase selection ---------- */
function PhasePanel({ phases, onToggle }) {
  const warnings = getPhaseWarnings(phases);
  return (
    <div style={{ border: `1px solid ${T.rule}`, background: T.bluebook + "40", padding: "14px 16px", marginBottom: 16 }}>
      <span className="cs-mono" style={{ display: "block", fontSize: 11, letterSpacing: "0.08em", textTransform: "uppercase", color: T.inkSoft, marginBottom: 10 }}>
        Framework phases
      </span>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: 10 }}>
        {PHASES.map((p) => (
          <label key={p.key} style={{ display: "flex", gap: 9, alignItems: "flex-start", cursor: "pointer", opacity: phases[p.key] ? 1 : 0.55 }}>
            <input type="checkbox" checked={phases[p.key]} onChange={() => onToggle(p.key)} style={{ marginTop: 3, flexShrink: 0 }} />
            <span>
              <span style={{ display: "block", fontSize: 13.5, fontWeight: 600, color: T.ink }}>{p.label}</span>
              <span style={{ display: "block", fontSize: 12, color: T.inkSoft, lineHeight: 1.4 }}>{p.blurb}</span>
            </span>
          </label>
        ))}
      </div>
      <div className="cs-mono" style={{ marginTop: 10, fontSize: 10.5, color: T.inkSoft }}>
        At least one phase must stay on — enforced here and re-checked by the backend before it generates anything.
      </div>
      {warnings.length > 0 && (
        <div style={{ marginTop: 12, display: "flex", flexDirection: "column", gap: 6 }}>
          {warnings.map((w) => (
            <div key={w.key} className="cs-mono" style={{ fontSize: 11.5, color: T.brass, background: T.brassSoft, border: `1px solid ${T.brass}`, padding: "6px 10px", lineHeight: 1.5 }}>
              ▲ {w.text}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/* ---------- example starter briefs (empty output state) ---------- */
function ExampleBriefGrid({ onPick }) {
  return (
    <div>
      <div className="cs-display" style={{ fontSize: 17, color: T.inkSoft, marginBottom: 4 }}>Your call sheet renders here.</div>
      <p style={{ fontSize: 13.5, color: T.inkSoft, maxWidth: 520, margin: "0 0 16px" }}>
        Name a doctrine worth arguing about above, or start from one of these and adjust it.
      </p>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))", gap: 14 }}>
        {EXAMPLE_BRIEFS.map((b) => (
          <button
            key={b.topic}
            className="cs-card"
            onClick={() => onPick(b)}
            style={{ textAlign: "left", background: T.paper, border: `1px solid ${T.rule}`, padding: "14px 16px", cursor: "pointer", fontFamily: "'Public Sans', sans-serif" }}
          >
            <div className="cs-mono" style={{ fontSize: 10.5, color: T.inkSoft, textTransform: "uppercase", letterSpacing: "0.08em", marginBottom: 5 }}>{b.discipline}</div>
            <div className="cs-display" style={{ fontSize: 15.5, fontWeight: 700, color: T.ink, marginBottom: 5 }}>{b.topic}</div>
            <div style={{ fontSize: 12.5, color: T.inkSoft, fontStyle: "italic" }}>{b.blurb}</div>
          </button>
        ))}
      </div>
    </div>
  );
}

/* ---------- loading state — narrates by whichever phases are actually enabled ---------- */
function LoadingPanel({ messages }) {
  const [idx, setIdx] = useState(0);
  useEffect(() => {
    setIdx(0);
    const id = setInterval(() => setIdx((i) => (i + 1) % messages.length), 1500);
    return () => clearInterval(id);
  }, [messages]);
  return (
    <div style={{ background: T.paper, border: `1px dashed ${T.ink}`, padding: "48px 24px", textAlign: "center" }}>
      <div className="cs-display cs-pulse" style={{ fontSize: 19, color: T.ink }}>{messages[idx]}</div>
      <div style={{ marginTop: 16, display: "flex", justifyContent: "center", gap: 6 }}>
        {messages.map((_, i) => (
          <span key={i} style={{ width: 6, height: 6, borderRadius: "50%", background: i === idx ? T.red : T.rule, display: "inline-block" }} />
        ))}
      </div>
    </div>
  );
}

/* ---------- error state — distinguishes "our fault" from thin input ---------- */
function ErrorPanel({ error, onRetry }) {
  const isServer = error?.type === "server";
  return (
    <div style={{ border: `1px solid ${T.red}`, background: T.redSoft, padding: "20px 22px" }}>
      <div className="cs-display" style={{ fontWeight: 700, fontSize: 16, color: T.ink, marginBottom: 6 }}>
        {isServer ? "Something broke on our end." : "Couldn't generate that."}
      </div>
      <div style={{ fontSize: 13.5, color: T.inkSoft, lineHeight: 1.5, marginBottom: isServer ? 14 : 0 }}>{error?.message}</div>
      {isServer && (
        <button className="cs-btn" onClick={onRetry} style={{ background: T.ink, color: T.paper, border: "none", padding: "9px 18px", fontSize: 13, fontWeight: 600, cursor: "pointer", fontFamily: "'Public Sans', sans-serif" }}>
          Retry with the same brief
        </button>
      )}
    </div>
  );
}

/* ---------- partial-framework callout inside the call sheet ---------- */
function PartialNote({ phasesUsed }) {
  const skipped = skippedLabels(phasesUsed);
  if (skipped.length === 0) return null;
  return (
    <div style={{ border: `1.5px dashed ${T.brass}`, background: T.brassSoft, padding: "10px 14px", fontSize: 13, color: T.ink, margin: "0 0 20px" }}>
      <span className="cs-mono" style={{ fontSize: 10.5, textTransform: "uppercase", letterSpacing: "0.08em", color: T.brass, display: "block", marginBottom: 3 }}>
        Partial framework · {skipped.join(", ")} skipped
      </span>
      Transfer analytics aren't meaningful without the full sequence. Treat this as a draft, not a complete framework instance.
    </div>
  );
}

/* ---------- cascade renderer (the call sheet) ---------- */
function CallSheet({ c, onSave, saved, onDelete, onChange, onUndo, undoLabel, onRevise, onPrint }) {
  const editable = !!onChange;
  const revise = (section) =>
    onRevise ? <span className="cs-noprint"><ReviseControl section={section} onRevise={onRevise} /></span> : null;

  // Called as a function, not rendered as <F/>: a component declared during
  // render is a brand-new type on every keystroke, which remounts the
  // textarea and drops the caret mid-word.
  const f = (path, style, placeholder) =>
    editable ? (
      <EditableText
        value={getIn(c, path)}
        onChange={(v) => onChange(setIn(c, path, v), { key: path.join(".") })}
        placeholder={placeholder}
        style={style}
      />
    ) : (
      <span style={style}>{getIn(c, path)}</span>
    );

  const rounds = c.rounds || [];
  const questions = c.doctrineCheck || [];
  const totalRoundMinutes = rounds.reduce((sum, r) => sum + (Number(r.minutes) || 0), 0);
  const overBudget = totalRoundMinutes > Number(c.duration || 0);
  const start = phaseStartTimes(c);

  // Setting one round load-bearing clears the rest in the same write, so the
  // backend's "exactly one" rule holds by construction rather than by warning.
  const setLoadBearing = (idx) =>
    onChange({ ...c, rounds: rounds.map((r, i) => ({ ...r, loadBearing: i === idx })) }, { discrete: true, label: "load-bearing round" });
  const addQuestion = () =>
    questions.length < 5 && onChange({ ...c, doctrineCheck: [...questions, { q: "", loads: "" }] }, { discrete: true, label: "added question" });
  const removeQuestion = (idx) =>
    questions.length > 3 && onChange({ ...c, doctrineCheck: questions.filter((_, i) => i !== idx) }, { discrete: true, label: "removed question" });

  return (
    <div className="cs-sheet" style={{ background: T.paper, border: `1px solid ${T.ink}`, boxShadow: `4px 4px 0 ${T.bluebookDeep}` }}>
      {/* masthead */}
      <div className="cs-masthead" style={{ borderBottom: `2px solid ${T.ink}`, padding: "18px 22px", display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 12, flexWrap: "wrap" }}>
        <div style={{ flex: 1, minWidth: 280 }}>
          <div className="cs-mono" style={{ fontSize: 11, color: T.inkSoft, letterSpacing: "0.1em", textTransform: "uppercase" }}>
            {c.course} ·{" "}
            {editable ? (
              <select
                value={c.duration}
                onChange={(e) => onChange({ ...c, duration: e.target.value }, { discrete: true, label: "session length" })}
                style={{ font: "inherit", color: "inherit", background: "transparent", border: `1px solid ${T.rule}`, padding: "0 2px", cursor: "pointer" }}
              >
                <option value="50">50</option><option value="75">75</option><option value="110">110</option>
              </select>
            ) : c.duration} min · {c.discipline}{c.sourceMaterial ? ` · from ${c.sourceMaterial}` : ""}
          </div>
          <h2 className="cs-display" style={{ fontSize: 26, fontWeight: 700, color: T.ink, margin: "4px 0 6px" }}>{f(["title"], undefined, "Session title")}</h2>
          <div className="cs-instructor-only" style={{ fontSize: 13, color: T.inkSoft, fontStyle: "italic", maxWidth: 560 }}>
            CT move: {f(["ctMove"], undefined, "The critical-thinking move, phrased as a question")}
          </div>
        </div>
        <div className="cs-noprint" style={{ display: "flex", gap: 8, flexShrink: 0, flexWrap: "wrap", justifyContent: "flex-end", alignItems: "center" }}>
          {c.sample && <Tag tone="brass">Sample · from pilot</Tag>}
          {c.partial && <Tag tone="partial">Partial framework</Tag>}
          {onPrint && <PrintControl onPrint={onPrint} />}
          {editable && (
            <button
              className="cs-btn"
              onClick={onUndo}
              disabled={!onUndo}
              title={onUndo ? `Undo ${undoLabel}` : "Nothing to undo"}
              style={{ background: "transparent", color: onUndo ? T.ink : T.rule, border: `1px solid ${onUndo ? T.ink : T.rule}`, padding: "8px 14px", fontSize: 13, fontWeight: 600, cursor: onUndo ? "pointer" : "not-allowed", fontFamily: "'Public Sans', sans-serif" }}
            >
              ↶ Undo
            </button>
          )}
          {onSave && !saved && (
            <button className="cs-btn" onClick={onSave} style={{ background: T.ink, color: T.paper, border: "none", padding: "8px 16px", fontSize: 13, fontWeight: 600, cursor: "pointer", fontFamily: "'Public Sans', sans-serif" }}>
              Save to library
            </button>
          )}
          {saved && <Tag tone="brass">Saved to library</Tag>}
          {onDelete && (
            <button className="cs-btn" onClick={onDelete} style={{ background: "transparent", color: T.red, border: `1px solid ${T.red}`, padding: "8px 14px", fontSize: 13, fontWeight: 600, cursor: "pointer", fontFamily: "'Public Sans', sans-serif" }}>
              Delete
            </button>
          )}
        </div>
      </div>

      <div className="cs-sheet-body" style={{ padding: "20px 22px" }}>
        {c.partial && <div className="cs-instructor-only"><PartialNote phasesUsed={c.phasesUsed} /></div>}

        {/* Phase 0 */}
        {c.phasesUsed?.sii !== false && (
          <Section time={clock(start.sii)} title="Phase 0 · SII Warm-Up" trailing={revise("sii")} className="cs-instructor-only">
            <div style={pStyle}>
              <strong style={{ color: T.red }}>The wrong rule (fully committed):</strong>
              {f(["sii", "wrongRule"], undefined, "The plausible-but-wrong rule, first person")}
            </div>
            <div style={pStyle}>
              <strong>The reveal:</strong>
              {f(["sii", "reveal"], undefined, "The correct rule, and the fact it plants")}
            </div>
            <div style={{ ...pStyle, marginBottom: 0 }}>
              <Tag tone="brass">Trap note</Tag>
              {f(["sii", "trapNote"], { marginTop: 4 }, "The highest-yield trap in the chain")}
            </div>
          </Section>
        )}

        {/* Phase 1 */}
        {c.phasesUsed?.doctrineCheck !== false && (
          <Section time={clock(start.doctrineCheck)} title="Phase 1 · Doctrine Check (commit before reveal)" trailing={revise("doctrineCheck")}>
            {questions.map((d, i) => (
              <div key={i} style={{ display: "flex", gap: 10, alignItems: "baseline", marginBottom: 8 }}>
                <span className="cs-mono" style={{ color: T.red, fontSize: 12, fontWeight: 600, flexShrink: 0 }}>Q{i + 1}</span>
                <span style={{ fontSize: 14, color: T.ink, flex: 1 }}>
                  {f(["doctrineCheck", i, "q"], undefined, "Commit-before-reveal question")}
                  <span className="cs-instructor-only">
                    {f(["doctrineCheck", i, "loads"], { fontSize: 11, color: T.brass, fontFamily: "'IBM Plex Mono', monospace", marginTop: 2 }, "Which round this loads")}
                  </span>
                </span>
                {editable && (
                  <button
                    type="button"
                    onClick={() => removeQuestion(i)}
                    disabled={questions.length <= 3}
                    title={questions.length <= 3 ? "The framework needs at least 3 questions" : "Remove this question"}
                    style={{ background: "transparent", border: "none", color: questions.length <= 3 ? T.rule : T.red, cursor: questions.length <= 3 ? "not-allowed" : "pointer", fontSize: 14, padding: "0 2px", flexShrink: 0 }}
                  >
                    ×
                  </button>
                )}
              </div>
            ))}
            {editable && (
              <div style={{ display: "flex", alignItems: "center", gap: 10, marginTop: 10 }}>
                <button
                  type="button"
                  onClick={addQuestion}
                  disabled={questions.length >= 5}
                  className="cs-mono"
                  style={{ background: "transparent", border: `1px solid ${questions.length >= 5 ? T.rule : T.ink}`, color: questions.length >= 5 ? T.rule : T.ink, padding: "4px 10px", fontSize: 11, cursor: questions.length >= 5 ? "not-allowed" : "pointer" }}
                >
                  + Add question
                </button>
                <span className="cs-mono" style={{ fontSize: 10.5, color: T.inkSoft }}>{questions.length} of 3–5</span>
              </div>
            )}
          </Section>
        )}

        {/* Fact pattern + teams + rounds (debate) */}
        {c.phasesUsed?.debate !== false && (
          <>
            <Section time={clock(start.debate)} title="Phase 2 · The Fact Pattern" trailing={revise("factPattern")}>
              <div style={{ ...ruledLines, padding: "0 0 6px", lineHeight: "28px", fontSize: 14.5, color: T.ink }}>
                {f(["factPattern"], { lineHeight: "28px" }, "3–4 sentences with concrete numbers and dates")}
              </div>
            </Section>

            {onRevise && (
              <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 8, flexWrap: "wrap" }}>
                <span className="cs-mono" style={{ fontSize: 10.5, textTransform: "uppercase", letterSpacing: "0.08em", color: T.inkSoft }}>Teams</span>
                <div style={{ flex: 1, borderBottom: `1px solid ${T.rule}`, minWidth: 20 }} />
                {revise("teams")}
              </div>
            )}
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))", gap: 14, margin: "0 0 22px" }}>
              {(c.teams || []).map((t, i) => (
                <div key={i} className="cs-team" style={{ border: `1px solid ${T.rule}`, background: i === 0 ? T.paper : T.bluebook + "55", padding: "14px 16px" }}>
                  <div className="cs-display" style={{ fontWeight: 700, fontSize: 17, color: T.ink }}>{f(["teams", i, "name"], undefined, "Team name")}</div>
                  <div style={{ fontSize: 13, color: T.inkSoft, fontStyle: "italic", margin: "3px 0 10px" }}>{f(["teams", i, "goal"], undefined, "What this side is trying to establish")}</div>
                  {(t.strongestFacts || []).map((fact, j) => (
                    <div key={j} style={{ display: "flex", gap: 8, fontSize: 13.5, color: T.ink, marginBottom: 6 }}>
                      <span style={{ color: T.red, flexShrink: 0 }}>▸</span>
                      <span style={{ flex: 1 }}>{f(["teams", i, "strongestFacts", j], undefined, "A fact this side leans on")}</span>
                    </div>
                  ))}
                </div>
              ))}
            </div>

            {onRevise && (
              <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 8, flexWrap: "wrap" }}>
                <span className="cs-mono" style={{ fontSize: 10.5, textTransform: "uppercase", letterSpacing: "0.08em", color: T.inkSoft }}>Debate rounds</span>
                <div style={{ flex: 1, borderBottom: `1px solid ${T.rule}`, minWidth: 20 }} />
                {revise("rounds")}
              </div>
            )}
            {rounds.map((r, i) => (
              <div key={i} className="cs-round" style={{ display: "flex", gap: 0, borderTop: `1px solid ${T.rule}`, borderBottom: i === rounds.length - 1 ? `1px solid ${T.rule}` : "none" }}>
                <div className="cs-mono" style={{ width: 72, flexShrink: 0, padding: "12px 0", fontSize: 12, color: T.inkSoft, borderRight: `1px solid ${T.rule}`, textAlign: "center" }}>
                  {editable ? (
                    <>
                      <EditableText className="cs-minutes" value={r.minutes} onChange={(v) => onChange(setIn(c, ["rounds", i, "minutes"], v), { key: `rounds.${i}.minutes` })} />
                      <span style={{ fontSize: 10, opacity: 0.7 }}>min</span>
                    </>
                  ) : `${r.minutes} min`}
                </div>
                <div style={{ padding: "12px 16px", flex: 1 }}>
                  <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap", marginBottom: 4 }}>
                    <span className="cs-display" style={{ fontWeight: 600, fontSize: 16, color: T.ink, flex: 1, minWidth: 180 }}>{f(["rounds", i, "name"], undefined, "Round name")}</span>
                    {r.loadBearing ? (
                      <span className="cs-mono cs-instructor-only" style={{ background: T.redSoft, color: T.red, border: `1.5px solid ${T.red}`, fontSize: 10, letterSpacing: "0.1em", padding: "2px 8px", fontWeight: 600, transform: "rotate(-2deg)", flexShrink: 0 }}>
                        LOAD-BEARING
                      </span>
                    ) : editable ? (
                      <button
                        type="button"
                        className="cs-lb-toggle"
                        onClick={() => setLoadBearing(i)}
                        title="Make this the load-bearing round — the current one is cleared"
                        style={{ background: "transparent", border: `1px dashed ${T.rule}`, color: T.inkSoft, fontSize: 10, letterSpacing: "0.1em", padding: "2px 8px", flexShrink: 0 }}
                      >
                        SET LOAD-BEARING
                      </button>
                    ) : null}
                  </div>
                  <div style={{ fontSize: 14, color: T.ink, marginBottom: 4 }}>{f(["rounds", i, "focus"], undefined, "What this round turns on")}</div>
                  <div className="cs-instructor-only" style={{ fontSize: 12.5, color: T.inkSoft }}>
                    <span className="cs-mono" style={{ fontSize: 10.5, textTransform: "uppercase", letterSpacing: "0.08em" }}>Watch:</span>
                    {f(["rounds", i, "watchFor"], undefined, "The move to watch for and how to probe it")}
                  </div>
                </div>
              </div>
            ))}

            {editable && overBudget && (
              <div className="cs-mono" style={{ marginTop: 10, fontSize: 11.5, color: T.brass, background: T.brassSoft, border: `1px solid ${T.brass}`, padding: "6px 10px", lineHeight: 1.5 }}>
                ▲ Rounds total {totalRoundMinutes} minutes, which already exceeds the {c.duration}-minute session — before the warm-up, doctrine check, or integration.
              </div>
            )}
          </>
        )}

        {/* Phase 3 */}
        {c.phasesUsed?.integration !== false && (
          <Section time={clock(start.integration)} title="Phase 3 · Quantitative + Integration" topGap trailing={revise("quantPhase")}>
            <div style={pStyle}>
              <strong>Compute:</strong>
              {f(["quantPhase", "task"], undefined, "The computation students run")}
            </div>
            <div className="cs-instructor-only" style={pStyle}>
              <strong style={{ color: T.red }}>The twist:</strong>
              {f(["quantPhase", "twist"], undefined, "A follow-up whose intuitive answer is wrong")}
            </div>
            <div className="cs-instructor-only" style={{ borderLeft: `3px solid ${T.red}`, padding: "8px 14px", background: T.redSoft, fontSize: 14, color: T.ink, marginTop: 8 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 3, flexWrap: "wrap" }}>
                <span className="cs-mono" style={{ fontSize: 10.5, textTransform: "uppercase", letterSpacing: "0.1em", color: T.red }}>Integration · do not cut under time pressure</span>
                <div style={{ flex: 1 }} />
                {revise("integrationQuestion")}
              </div>
              {f(["integrationQuestion"], undefined, "What the frames show when read together")}
            </div>
          </Section>
        )}

        {/* Bridge */}
        <div className="cs-mono cs-instructor-only" style={{ borderTop: `2px solid ${T.ink}`, marginTop: 20, paddingTop: 12, fontSize: 12.5, color: T.inkSoft, display: "flex", gap: 6, alignItems: "baseline" }}>
          <span style={{ flexShrink: 0 }}>BRIDGE →</span>
          <span style={{ flex: 1 }}>{f(["bridge"], undefined, "One line to the next session")}</span>
        </div>
      </div>
    </div>
  );
}

const pStyle = { fontSize: 14, color: T.ink, margin: "0 0 8px", lineHeight: 1.55 };

function Section({ time, title, children, topGap, trailing, className = "" }) {
  return (
    <div className={`cs-section ${className}`} style={{ marginBottom: 22, marginTop: topGap ? 22 : 0 }}>
      {/* wraps so an expanded revise panel drops to its own full-width line
          instead of crushing the heading */}
      <div style={{ display: "flex", alignItems: "baseline", gap: 10, marginBottom: 10, flexWrap: "wrap" }}>
        <span className="cs-mono" style={{ fontSize: 11, color: T.red, fontWeight: 600 }}>{time}</span>
        <h3 className="cs-display" style={{ fontSize: 15, fontWeight: 700, color: T.ink, margin: 0, textTransform: "uppercase", letterSpacing: "0.04em" }}>{title}</h3>
        <div style={{ flex: 1, borderBottom: `1px solid ${T.rule}`, minWidth: 20 }} />
        {trailing}
      </div>
      {children}
    </div>
  );
}

/* ---------- dev state forcer — lets you see every UI state without a working backend ---------- */
function DevToggle({ idx, onCycle }) {
  return (
    <button
      onClick={onCycle}
      className="cs-mono cs-noprint"
      style={{
        position: "fixed", left: 14, bottom: 14, zIndex: 50,
        background: T.ink, color: T.paper, border: "none", cursor: "pointer",
        fontSize: 10, letterSpacing: "0.08em", padding: "6px 10px", opacity: 0.55,
      }}
      onMouseEnter={(e) => (e.currentTarget.style.opacity = 1)}
      onMouseLeave={(e) => (e.currentTarget.style.opacity = 0.55)}
      title="Dev only: forces a UI state to preview without the backend"
    >
      DEV · {DEV_STATES[idx].label}
    </button>
  );
}

/* ---------- main app ---------- */
export default function CascadeStudio() {
  const [view, setView] = useState("generate");
  const [form, setForm] = useState({ discipline: "Finance", course: "", topic: "", duration: "75", teamsCount: "2", customPrompt: "" });
  const [material, setMaterial] = useState(null); // extracted course material from /api/extract, or null
  const [phases, setPhases] = useState(DEFAULT_PHASES);

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null); // { type: 'server' | 'thin', message }
  const [result, setResult] = useState(null);
  const [resultSaved, setResultSaved] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);
  const [printMode, setPrintMode] = useState(null); // 'instructor' | 'student' while a print is being prepared
  const [history, setHistory] = useState({ id: null, stack: [] }); // undo snapshots for the cascade currently open
  const lastEditRef = useRef({ key: null, at: 0 });
  const [isDevPreview, setIsDevPreview] = useState(false); // true only when a dev control set `result`, not a real generation
  const [attempt, setAttempt] = useState(0); // increments per generate() call, forces LoadingPanel to reset

  const [library, setLibrary] = useState([]);
  const [libLoaded, setLibLoaded] = useState(false);
  const [openItem, setOpenItem] = useState(null);
  const [serverOnline, setServerOnline] = useState(null);
  const [budget, setBudget] = useState(null); // { budgetUsd, spentUsd, exhausted } from /health, or null

  const [devIdx, setDevIdx] = useState(0);

  useEffect(() => {
    setLibrary(loadLibrary());
    setLibLoaded(true);
  }, []);

  // Checks the backend once immediately, then keeps checking on an
  // interval. The old version only checked once on page load — if the
  // backend wasn't up yet, or dropped briefly, `serverOnline` stayed
  // false for the rest of the session with no way to recover short of a
  // full page refresh. checkHealth is defined with useCallback so both
  // the automatic poll AND the manual "retry now" button call the exact
  // same function — one source of truth, not two copies that could drift.
  const checkHealth = useCallback(async () => {
    try {
      const r = await fetch(`${BACKEND_URL}/health`, { method: "GET" });
      setServerOnline(r.ok);
      if (r.ok) {
        const data = await r.json().catch(() => ({}));
        setBudget(data.budget || null);
      }
    } catch {
      setServerOnline(false);
    }
  }, []);

  useEffect(() => {
    checkHealth();
    const intervalId = setInterval(checkHealth, 6000);
    return () => clearInterval(intervalId);
  }, [checkHealth]);

  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });
  const togglePhase = (key) => {
    setPhases((p) => {
      const next = { ...p, [key]: !p[key] };
      const anyOn = Object.values(next).some(Boolean);
      return anyOn ? next : p; // refuse to turn off the last enabled phase
    });
  };

  function pickChip(chip) {
    setForm((f) => ({ ...f, topic: chip.label, discipline: chip.discipline || f.discipline }));
  }

  function pickExampleBrief(brief) {
    setForm({ discipline: brief.discipline, course: brief.course, topic: brief.topic, duration: brief.duration, teamsCount: brief.teamsCount, customPrompt: brief.customPrompt });
    setView("generate");
  }

  const generateBlocked = busy || serverOnline === false || !!budget?.exhausted;
  const budgetShare = budget && budget.budgetUsd > 0 ? budget.spentUsd / budget.budgetUsd : 0;

  const activeLoadingLines = useMemo(() => {
    const lines = PHASES.filter((p) => phases[p.key]).map((p) => p.loadingLine);
    if (material && !material.empty) lines.unshift("Reading your materials…");
    return lines.length ? lines : ["Building your cascade…"];
  }, [phases, material]);

  async function generate() {
    const topic = form.topic.trim();
    if (!topic) { setError({ type: "thin", message: "Name the doctrine or concept to test — that's the seed of the whole cascade." }); return; }
    if (serverOnline === false) { setError({ type: "server", message: "The server isn't responding. Give it a moment, then retry." }); return; }
    if (budget?.exhausted) { setError({ type: "server", message: "This month's shared budget is used up. It resets on the 1st." }); return; }

    setBusy(true); setError(null); setResult(null); setResultSaved(false); setSaveFailed(false); setIsDevPreview(false);
    setAttempt((a) => a + 1);
    try {
      const response = await fetch(`${BACKEND_URL}/api/generate`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          discipline: form.discipline,
          course: form.course,
          topic: form.topic,
          duration: form.duration,
          teamsCount: form.teamsCount,
          customPrompt: form.customPrompt,
          materialText: material?.text || "",
          materialName: material?.name || "",
          phases,
        }),
      });

      if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));
        throw new Error(errorData.error || "Generation failed");
      }

      const parsed = await response.json();
      // phasesUsed comes back from the backend, not from local state — it
      // reflects what was actually validated and sent to the model, which
      // is the correct source of truth for what got generated.
      const cascade = { ...parsed, partial: isPartial(parsed.phasesUsed || phases) };
      setResult(cascade);

      // Saved immediately rather than on a button click: a generated cascade
      // that lives only in React state is lost on a tab close, and editing
      // is built on the premise that every cascade is already in the library.
      // A failed write doesn't discard the cascade — it stays on screen with
      // a retry, since losing it is the exact outcome this prevents.
      const nextLibrary = addToLibrary(cascade);
      if (nextLibrary) { setLibrary(nextLibrary); setResultSaved(true); }
      else setSaveFailed(true);
    } catch (e) {
      setError({ type: "server", message: e.message || "The model didn't return a session we could parse. This is on us, not your brief." });
    }
    setBusy(false);
  }

  // Dev-only preview controls set the SAME state variables real
  // generation uses (result/busy/error), instead of a separate shadow
  // value computed just for rendering. That shadow-value approach is
  // what caused the bug this batch flagged: the UI displayed a preview
  // cascade, but Save read the real `result` state underneath it, which
  // was null — so clicking Save while previewing tried to save nothing.
  // With one source of truth, that mismatch can't happen. Preview
  // results are still flagged (isDevPreview) so Save can be disabled for
  // them specifically — saving fake preview data into a real library
  // isn't something you'd ever actually want.
  function applyDevState(stateKey) {
    setBusy(false); setError(null); setResultSaved(false); setSaveFailed(false);
    if (stateKey === "live") { setIsDevPreview(false); return; }
    setIsDevPreview(true);
    if (stateKey === "loading") { setResult(null); setBusy(true); setAttempt((a) => a + 1); }
    else if (stateKey === "success") { setResult({ ...SAMPLE, partial: false, phasesUsed: DEFAULT_PHASES }); }
    else if (stateKey === "partial") { setResult({ ...SAMPLE, partial: true, phasesUsed: { ...DEFAULT_PHASES, sii: false } }); }
    else if (stateKey === "server-error") { setResult(null); setError({ type: "server", message: "The model didn't return a session we could parse. This is on us, not your brief." }); }
  }

  // Retry path for a failed auto-save. Failure leaves `saveFailed` set
  // instead of raising `error`, because `error` replaces the call sheet in
  // the output column — which would hide the very cascade being rescued.
  function saveResult() {
    const next = addToLibrary(result);
    if (next) { setLibrary(next); setResultSaved(true); setSaveFailed(false); }
  }

  // Writes `cascade` everywhere it's currently shown, plus to storage.
  // In-memory state updates first and unconditionally, so typing stays
  // responsive even if the write fails — reverting the field under the
  // caret would read as the editor being broken. A failed write only
  // raises the banner.
  const commitCascade = useCallback((cascade) => {
    setResult((r) => (r && r.id === cascade.id ? cascade : r));
    setOpenItem((o) => (o && o.id === cascade.id ? cascade : o));
    const next = updateInLibrary(cascade);
    if (next) setLibrary(next);
    else setSaveFailed(true);
  }, []);

  // `meta.key` identifies which field an edit targets. Consecutive edits to
  // the same field within IDLE_MS collapse into one history entry, so undo
  // steps back by phrase rather than by character — the browser already
  // handles per-character undo inside a focused textarea, and duplicating
  // that here would make the button useless for the changes that matter.
  // `meta.discrete` opts out of coalescing entirely: structural changes and
  // AI revisions each get their own entry no matter how fast they land.
  function updateCascade(updated, meta = {}) {
    const prev = result?.id === updated.id ? result : openItem?.id === updated.id ? openItem : null;
    if (prev) {
      const now = Date.now();
      const last = lastEditRef.current;
      const isNewStep = meta.discrete || last.key !== meta.key || now - last.at > EDIT_COALESCE_MS;
      if (isNewStep) {
        setHistory((h) => {
          const stack = h.id === updated.id ? h.stack : [];
          return { id: updated.id, stack: [...stack, { cascade: prev, label: meta.label || "edit" }].slice(-HISTORY_LIMIT) };
        });
      }
      lastEditRef.current = { key: meta.key ?? null, at: now };
    }
    commitCascade(updated);
  }

  const undo = useCallback(() => {
    setHistory((h) => {
      if (!h.stack.length) return h;
      commitCascade(h.stack[h.stack.length - 1].cascade);
      lastEditRef.current = { key: null, at: 0 }; // the next edit starts a fresh step
      return { ...h, stack: h.stack.slice(0, -1) };
    });
  }, [commitCascade]);

  // Cmd/Ctrl+Z only outside a text field — inside one, the browser's own
  // per-character undo is the more useful behavior and shouldn't be hijacked.
  useEffect(() => {
    function onKeyDown(e) {
      const key = e.key.toLowerCase();
      if (key !== "z" || !(e.metaKey || e.ctrlKey) || e.shiftKey) return;
      const tag = e.target.tagName;
      if (tag === "TEXTAREA" || tag === "INPUT" || e.target.isContentEditable) return;
      e.preventDefault();
      undo();
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [undo]);

  // Printing waits a render: setting printMode re-renders the call sheet
  // read-only first, so fields print as flowing text. A textarea can't break
  // across a page boundary — printing them directly silently clips anything
  // that straddles one.
  useEffect(() => {
    if (!printMode) return;
    document.body.setAttribute("data-print-mode", printMode);
    const done = () => setPrintMode(null);
    window.addEventListener("afterprint", done);
    window.print();
    return () => {
      window.removeEventListener("afterprint", done);
      document.body.removeAttribute("data-print-mode");
    };
  }, [printMode]);

  // Regenerates one section and splices it back in. Returns null on success
  // or a message to show beside that section — failures stay local, because
  // a failed revision of one section says nothing about the rest of the
  // cascade, which is still on screen and still valid.
  //
  // teamsCount is derived from teams.length rather than read from the stored
  // field, so the count can never disagree with the content it describes.
  async function reviseCascadeSection(cascade, section, instruction) {
    try {
      const response = await fetch(`${BACKEND_URL}/api/revise`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          section,
          instruction,
          cascade,
          duration: cascade.duration,
          teamsCount: String((cascade.teams || []).length || 2),
          phases: cascade.phasesUsed || DEFAULT_PHASES,
        }),
      });
      if (!response.ok) {
        const data = await response.json().catch(() => ({}));
        return data.error || "The revision failed. Try again.";
      }
      const { value } = await response.json();
      updateCascade(setIn(cascade, [section], value), { discrete: true, label: `AI revision of ${section}` });
      return null;
    } catch {
      return "Couldn't reach the backend. Check that it's still running.";
    }
  }

  // Undo is scoped to the cascade on screen: opening a different one has no
  // steps of its own, and reverting a change into a cascade you're not
  // looking at would be invisible.
  const undoProps = (cascade) => {
    const available = !!cascade && history.id === cascade.id && history.stack.length > 0;
    return { onUndo: available ? undo : null, undoLabel: available ? history.stack[history.stack.length - 1].label : "" };
  };

  function deleteItem(id) {
    const next = deleteFromLibrary(id);
    if (next) { setLibrary(next); setOpenItem(null); }
  }

  function clearAllLibrary() {
    if (!window.confirm("Delete every saved cascade? This can't be undone.")) return;
    if (clearLibrary()) { setLibrary([]); setOpenItem(null); }
  }

  const allLibrary = [...library, SAMPLE];

  return (
    <div className="cs-root" style={{ minHeight: "100vh", background: T.bluebook }}>
      <style>{FONTS}</style>
      {process.env.NODE_ENV !== "production" && (
        <DevToggle
          idx={devIdx}
          onCycle={() => {
            const nextIdx = (devIdx + 1) % DEV_STATES.length;
            setDevIdx(nextIdx);
            applyDevState(DEV_STATES[nextIdx].key);
          }}
        />
      )}

      {/* header */}
      <header className="cs-noprint" style={{ borderBottom: `2px solid ${T.ink}`, background: T.bluebook }}>
        <div style={{ maxWidth: 1180, margin: "0 auto", padding: "26px 20px 0" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-end", flexWrap: "wrap", gap: 14 }}>
            <div>
              <div className="cs-mono" style={{ fontSize: 11, letterSpacing: "0.14em", textTransform: "uppercase", color: T.red, fontWeight: 600 }}>Prototype · v2 (backend)</div>
              <h1 className="cs-display" style={{ fontSize: 34, fontWeight: 700, color: T.ink, margin: "2px 0 4px" }}>Cascade Studio</h1>
              <p style={{ fontSize: 14, color: T.inkSoft, margin: 0, maxWidth: 620 }}>
                Brief in, classroom simulation out. Every cascade is a misconception trap, a doctrine lock, a multi-team debate, and an integration question — generated, then saved to your library for review.
              </p>
            </div>
            <nav style={{ display: "flex", gap: 0 }}>
              {[["generate", "Generate"], ["library", `Library (${libLoaded ? allLibrary.length : "…"})`]].map(([k, label]) => (
                <button key={k} className="cs-tab" onClick={() => { setView(k); setOpenItem(null); }}
                  style={{
                    padding: "10px 22px", fontSize: 14, fontWeight: 600, cursor: "pointer",
                    fontFamily: "'Public Sans', sans-serif",
                    background: view === k ? T.paper : "transparent",
                    color: T.ink,
                    border: `1px solid ${T.ink}`, borderBottom: view === k ? `1px solid ${T.paper}` : `1px solid ${T.ink}`,
                    marginBottom: -2, marginLeft: -1,
                  }}>
                  {label}
                </button>
              ))}
            </nav>
          </div>
          {serverOnline === false && (
            <div style={{ background: T.redSoft, border: `1px solid ${T.red}`, padding: "8px 12px", fontSize: 13, color: T.ink, marginTop: 12, marginBottom: 0, display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
              <span>
                <strong>Server not responding.</strong>{" "}
                {IS_PROD_BUILD
                  ? "It may be waking up — this rechecks automatically every few seconds."
                  : <>Run <span className="cs-mono">node cascade-backend.js</span> in the terminal to start it — this rechecks automatically every few seconds.</>}
              </span>
              <button className="cs-btn" onClick={checkHealth} style={{ background: "transparent", border: `1px solid ${T.red}`, color: T.red, padding: "5px 12px", fontSize: 12, fontWeight: 600, cursor: "pointer", fontFamily: "'Public Sans', sans-serif", flexShrink: 0 }}>
                Retry now
              </button>
            </div>
          )}
          {budget && (budget.exhausted || budgetShare >= 0.8) && (
            <div className="cs-mono" style={{ background: budget.exhausted ? T.redSoft : T.brassSoft, border: `1px solid ${budget.exhausted ? T.red : T.brass}`, color: T.ink, padding: "8px 12px", fontSize: 12, marginTop: 12, lineHeight: 1.5 }}>
              {budget.exhausted
                ? `▲ This month's shared budget ($${budget.budgetUsd}) is used up — generation and AI revision are paused until the 1st. Editing, printing and the library still work.`
                : `▲ ${Math.round(budgetShare * 100)}% of this month's shared $${budget.budgetUsd} budget is used. When it runs out, generation pauses until the 1st.`}
            </div>
          )}
        </div>
      </header>

      <main style={{ maxWidth: 1180, margin: "0 auto", padding: "26px 20px 60px" }}>
        {saveFailed && (
          <div className="cs-mono" style={{ fontSize: 11.5, color: T.red, background: T.redSoft, border: `1px solid ${T.red}`, padding: "8px 12px", marginBottom: 14, lineHeight: 1.5 }}>
            ▲ Changes aren't being saved — your browser's storage may be full or disabled. What's on screen stays until you leave the page.
          </div>
        )}
        {view === "generate" && (
          <div>
            {/* ---- full-width brief band ---- */}
            <div className="cs-noprint" style={{ background: T.paper, border: `1px solid ${T.ink}`, boxShadow: `4px 4px 0 ${T.bluebookDeep}`, padding: "20px 22px 18px", marginBottom: 24 }}>
              <h2 className="cs-display" style={{ fontSize: 17, fontWeight: 700, color: T.ink, margin: "0 0 16px", textTransform: "uppercase", letterSpacing: "0.04em" }}>Session brief</h2>

              <div style={{ display: "grid", gridTemplateColumns: "180px 200px 1fr", gap: 18, alignItems: "start" }}>
                <Field label="Discipline">
                  <select className="cs-input" style={inputStyle} value={form.discipline} onChange={set("discipline")}>
                    {["Business Law", "Financial Accounting", "Managerial Accounting", "Finance", "Marketing", "Management / Strategy", "Business Ethics", "Economics"].map((d) => <option key={d}>{d}</option>)}
                  </select>
                </Field>
                <Field label="Course (optional)">
                  <input className="cs-input" style={inputStyle} placeholder="e.g., FIN320 · Corporate Finance" value={form.course} onChange={set("course")} />
                </Field>
                <DoctrineField value={form.topic} onChange={set("topic")} onChipPick={pickChip} />
              </div>

              <MaterialUpload material={material} onMaterial={setMaterial} serverOnline={serverOnline} />

              <div style={{ display: "grid", gridTemplateColumns: "150px 150px", gap: 18, alignItems: "start" }}>
                <Field label="Length">
                  <select className="cs-input" style={inputStyle} value={form.duration} onChange={set("duration")}>
                    <option value="50">50 min</option><option value="75">75 min</option><option value="110">110 min</option>
                  </select>
                </Field>
                <Field label="Teams">
                  <select className="cs-input" style={inputStyle} value={form.teamsCount} onChange={set("teamsCount")}>
                    <option value="2">2 sides</option><option value="3">3 sides</option>
                  </select>
                </Field>
              </div>

              <PhasePanel phases={phases} onToggle={togglePhase} />

              <Field label="Prompt the generator directly (optional)" hint="Goes straight into the request sent to Claude, alongside your brief. Use it for things the form doesn't capture — tone, reading level, a fact you want included, a constraint you want respected.">
                <textarea
                  className="cs-input"
                  style={{ ...inputStyle, minHeight: 72, resize: "vertical", fontFamily: "'IBM Plex Mono', monospace", fontSize: 13 }}
                  placeholder="e.g., students already covered TVM — skip that background. Make the fact pattern involve a family-owned business, not a public company."
                  value={form.customPrompt}
                  onChange={set("customPrompt")}
                />
                <div className="cs-mono" style={{ fontSize: 10.5, color: T.brass, marginTop: 5, letterSpacing: "0.04em" }}>
                  → sent directly to Claude via your backend's API key, not stored or shown anywhere else
                </div>
              </Field>

              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 16, marginTop: 4 }}>
                <p className="cs-mono" style={{ fontSize: 10.5, color: T.inkSoft, lineHeight: 1.5, margin: 0 }}>
                  Every draft needs SME review before classroom use. Generated ≠ classroom-ready.
                </p>
                <button className="cs-btn" onClick={generate} disabled={generateBlocked}
                  style={{ background: generateBlocked ? T.inkSoft : T.red, color: T.paper, border: "none", padding: "12px 28px", fontSize: 15, fontWeight: 700, cursor: generateBlocked ? "not-allowed" : "pointer", fontFamily: "'Public Sans', sans-serif", flexShrink: 0 }}>
                  {busy ? "Generating…" : serverOnline === false ? "Server offline" : budget?.exhausted ? "Budget used up" : "Generate cascade"}
                </button>
              </div>
            </div>

            {/* ---- output, full width ---- */}
            <div>
              {busy && <LoadingPanel key={attempt} messages={activeLoadingLines} />}
              {!busy && error && <ErrorPanel error={error} onRetry={generate} />}
              {!busy && !error && !result && <ExampleBriefGrid onPick={pickExampleBrief} />}
              {!busy && !error && result && (
                <>
                  {process.env.NODE_ENV !== "production" && isDevPreview && (
                    <div className="cs-mono" style={{ fontSize: 11, color: T.brass, marginBottom: 8 }}>
                      ▲ Dev preview — not a real generation, can't be saved to the library.
                    </div>
                  )}
                  <CallSheet
                    c={result}
                    onSave={saveFailed ? saveResult : null}
                    saved={resultSaved}
                    onChange={resultSaved && !printMode ? updateCascade : null}
                    onRevise={resultSaved ? (section, instruction) => reviseCascadeSection(result, section, instruction) : null}
                    onPrint={setPrintMode}
                    {...undoProps(result)}
                  />
                </>
              )}
            </div>
          </div>
        )}

        {view === "library" && !openItem && (
          <div>
            {library.length > 0 && (
              <div style={{ display: "flex", justifyContent: "flex-end", marginBottom: 12 }}>
                <button className="cs-btn" onClick={clearAllLibrary}
                  style={{ background: "transparent", border: `1px solid ${T.rule}`, color: T.inkSoft, padding: "5px 12px", fontSize: 12, fontWeight: 600, cursor: "pointer", fontFamily: "'Public Sans', sans-serif" }}>
                  Clear library
                </button>
              </div>
            )}
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(280px, 1fr))", gap: 16 }}>
              {allLibrary.map((c) => (
                <button key={c.id} className="cs-card" onClick={() => setOpenItem(c)}
                  style={{ textAlign: "left", background: T.paper, border: `1px solid ${T.ink}`, padding: "16px 18px", cursor: "pointer", fontFamily: "'Public Sans', sans-serif" }}>
                  <div style={{ display: "flex", justifyContent: "space-between", gap: 8, marginBottom: 6, flexWrap: "wrap" }}>
                    <span className="cs-mono" style={{ fontSize: 10.5, color: T.inkSoft, textTransform: "uppercase", letterSpacing: "0.08em" }}>{c.discipline}</span>
                    <div style={{ display: "flex", gap: 6 }}>
                      {c.sample && <Tag tone="brass">Sample</Tag>}
                      {c.partial && <Tag tone="partial">Partial</Tag>}
                      {!c.sample && !c.partial && <span className="cs-mono" style={{ fontSize: 10.5, color: T.inkSoft }}>{c.createdAt}</span>}
                    </div>
                  </div>
                  <div className="cs-display" style={{ fontSize: 18, fontWeight: 700, color: T.ink, marginBottom: 6 }}>{c.title}</div>
                  <div style={{ fontSize: 13, color: T.inkSoft, fontStyle: "italic" }}>{c.ctMove}</div>
                  <div className="cs-mono" style={{ fontSize: 11, color: T.red, marginTop: 10 }}>{c.duration} min · {(c.teams || []).length} sides · {(c.rounds || []).length} rounds</div>
                </button>
              ))}
            </div>
            {libLoaded && library.length === 0 && (
              <p style={{ fontSize: 13.5, color: T.inkSoft, marginTop: 18 }}>
                The sample above is a cascade from the pilot course. Generate your first cascade and save it to start the library.
              </p>
            )}
          </div>
        )}

        {view === "library" && openItem && (
          <div>
            <button className="cs-btn cs-noprint" onClick={() => setOpenItem(null)}
              style={{ background: "transparent", border: `1px solid ${T.ink}`, color: T.ink, padding: "7px 16px", fontSize: 13, fontWeight: 600, cursor: "pointer", marginBottom: 16, fontFamily: "'Public Sans', sans-serif" }}>
              ← Back to library
            </button>
            <CallSheet
              c={openItem}
              onDelete={openItem.sample ? null : () => deleteItem(openItem.id)}
              onChange={openItem.sample || printMode ? null : updateCascade}
              onRevise={openItem.sample ? null : (section, instruction) => reviseCascadeSection(openItem, section, instruction)}
              onPrint={setPrintMode}
              {...undoProps(openItem)}
            />
          </div>
        )}
      </main>
    </div>
  );
}
