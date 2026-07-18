import { useState, useEffect, useCallback, useMemo } from "react";
import { loadLibrary, addToLibrary, deleteFromLibrary, clearLibrary } from "./storage";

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
.cs-advanced-toggle { background: none; border: none; padding: 0; cursor: pointer; font-family: 'IBM Plex Mono', monospace; }
@keyframes cs-pulse { 0%,100% { opacity:.35 } 50% { opacity:1 } }
.cs-pulse { animation: cs-pulse 1.4s ease-in-out infinite; }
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
// server-side secrets from leaking into client code). Falls back to the
// local dev default when the variable isn't set, so `npm start` still
// works with zero configuration.
const BACKEND_URL = process.env.REACT_APP_API_URL || "http://localhost:3001";

/* ---------- framework metadata (drives phase selection + warnings + loading copy) ---------- */
const PHASES = [
  { key: "sii", label: "SII Warm-Up", blurb: "Instructor defends a plausible wrong rule, then reveals the correct one and plants the fact the debate turns on.", loadingLine: "Building the misconception trap…" },
  { key: "doctrineCheck", label: "Doctrine Check", blurb: "Commit-before-reveal questions. Each one loads a specific later round.", loadingLine: "Locking the doctrine…" },
  { key: "debate", label: "Multi-Team Debate", blurb: "2–3 rounds on one fact pattern. Exactly one round is load-bearing.", loadingLine: "Engineering the fact pattern & assigning teams…" },
  { key: "integration", label: "Quantitative + Integration", blurb: "A computation, then a synthesis question tying the frames together.", loadingLine: "Setting the load-bearing round & integration…" },
];
const DEFAULT_PHASES = { sii: true, doctrineCheck: true, debate: true, integration: true };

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

/* ---------- file upload (stub: captures + validates the file, no parsing yet) ---------- */
/* ---------- file upload — not yet implemented ----------
   Earlier drafts had a working drag-and-drop file picker here that
   validated type/size client-side but never sent the file anywhere —
   the label said "parsed for content when generation runs" while no
   code did that parsing. Rather than leave a control that *looks*
   functional, this is now a plain, inert placeholder. Building real
   upload means text extraction on the backend (pdf-parse / mammoth)
   and threading that text into buildPrompt() — not done yet. */
function NotImplementedNotice({ label, detail }) {
  return (
    <div style={{ marginTop: 4, marginBottom: 16 }}>
      <span className="cs-mono" style={{ display: "block", fontSize: 11, letterSpacing: "0.08em", textTransform: "uppercase", color: T.inkSoft, marginBottom: 5 }}>
        {label}
      </span>
      <div style={{ border: `1.5px dashed ${T.rule}`, padding: "14px", textAlign: "center", fontSize: 13, color: T.inkSoft, opacity: 0.6 }}>
        Not yet implemented — {detail}
      </div>
    </div>
  );
}

/* ---------- advanced phase selection ---------- */
function PhasePanel({ phases, onToggle }) {
  const warnings = getPhaseWarnings(phases);
  return (
    <div style={{ border: `1px solid ${T.rule}`, background: T.bluebook + "40", padding: "14px 16px", marginBottom: 16 }}>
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
function CallSheet({ c, onSave, saved, onDelete }) {
  return (
    <div style={{ background: T.paper, border: `1px solid ${T.ink}`, boxShadow: `4px 4px 0 ${T.bluebookDeep}` }}>
      {/* masthead */}
      <div style={{ borderBottom: `2px solid ${T.ink}`, padding: "18px 22px", display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 12, flexWrap: "wrap" }}>
        <div>
          <div className="cs-mono" style={{ fontSize: 11, color: T.inkSoft, letterSpacing: "0.1em", textTransform: "uppercase" }}>
            {c.course} · {c.duration} min · {c.discipline}
          </div>
          <h2 className="cs-display" style={{ fontSize: 26, fontWeight: 700, color: T.ink, margin: "4px 0 6px" }}>{c.title}</h2>
          <div style={{ fontSize: 13, color: T.inkSoft, fontStyle: "italic", maxWidth: 560 }}>CT move: {c.ctMove}</div>
        </div>
        <div style={{ display: "flex", gap: 8, flexShrink: 0, flexWrap: "wrap", justifyContent: "flex-end" }}>
          {c.sample && <Tag tone="brass">Sample · from pilot</Tag>}
          {c.partial && <Tag tone="partial">Partial framework</Tag>}
          {onSave && !saved && (
            <button className="cs-btn" onClick={onSave} style={{ background: T.ink, color: T.paper, border: "none", padding: "8px 16px", fontSize: 13, fontWeight: 600, cursor: "pointer", fontFamily: "'Public Sans', sans-serif" }}>
              Save to library
            </button>
          )}
          {saved && <Tag tone="brass">Saved</Tag>}
          {onDelete && (
            <button className="cs-btn" onClick={onDelete} style={{ background: "transparent", color: T.red, border: `1px solid ${T.red}`, padding: "8px 14px", fontSize: 13, fontWeight: 600, cursor: "pointer", fontFamily: "'Public Sans', sans-serif" }}>
              Delete
            </button>
          )}
        </div>
      </div>

      <div style={{ padding: "20px 22px" }}>
        {c.partial && <PartialNote phasesUsed={c.phasesUsed} />}

        {/* Phase 0 */}
        {c.phasesUsed?.sii !== false && (
          <Section time="0:00" title="Phase 0 · SII Warm-Up">
            <p style={pStyle}><strong style={{ color: T.red }}>The wrong rule (fully committed):</strong> "{c.sii?.wrongRule}"</p>
            <p style={pStyle}><strong>The reveal:</strong> {c.sii?.reveal}</p>
            <p style={{ ...pStyle, marginBottom: 0 }}><Tag tone="brass">Trap note</Tag>&nbsp; {c.sii?.trapNote}</p>
          </Section>
        )}

        {/* Phase 1 */}
        {c.phasesUsed?.doctrineCheck !== false && (
          <Section time="~12:00" title="Phase 1 · Doctrine Check (commit before reveal)">
            {(c.doctrineCheck || []).map((d, i) => (
              <div key={i} style={{ display: "flex", gap: 10, alignItems: "baseline", marginBottom: 8 }}>
                <span className="cs-mono" style={{ color: T.red, fontSize: 12, fontWeight: 600, flexShrink: 0 }}>Q{i + 1}</span>
                <span style={{ fontSize: 14, color: T.ink }}>{d.q} <span className="cs-mono" style={{ fontSize: 11, color: T.brass }}>· {d.loads}</span></span>
              </div>
            ))}
          </Section>
        )}

        {/* Fact pattern + teams + rounds (debate) */}
        {c.phasesUsed?.debate !== false && (
          <>
            <Section time="~27:00" title="Phase 2 · The Fact Pattern">
              <div style={{ ...ruledLines, padding: "0 0 6px", lineHeight: "28px", fontSize: 14.5, color: T.ink }}>
                {c.factPattern}
              </div>
            </Section>

            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))", gap: 14, margin: "0 0 22px" }}>
              {(c.teams || []).map((t, i) => (
                <div key={i} style={{ border: `1px solid ${T.rule}`, background: i === 0 ? T.paper : T.bluebook + "55", padding: "14px 16px" }}>
                  <div className="cs-display" style={{ fontWeight: 700, fontSize: 17, color: T.ink }}>{t.name}</div>
                  <div style={{ fontSize: 13, color: T.inkSoft, fontStyle: "italic", margin: "3px 0 10px" }}>{t.goal}</div>
                  {(t.strongestFacts || []).map((f, j) => (
                    <div key={j} style={{ display: "flex", gap: 8, fontSize: 13.5, color: T.ink, marginBottom: 6 }}>
                      <span style={{ color: T.red, flexShrink: 0 }}>▸</span>{f}
                    </div>
                  ))}
                </div>
              ))}
            </div>

            {(c.rounds || []).map((r, i) => (
              <div key={i} style={{ display: "flex", gap: 0, borderTop: `1px solid ${T.rule}`, borderBottom: i === c.rounds.length - 1 ? `1px solid ${T.rule}` : "none" }}>
                <div className="cs-mono" style={{ width: 72, flexShrink: 0, padding: "12px 0", fontSize: 12, color: T.inkSoft, borderRight: `1px solid ${T.rule}`, textAlign: "center" }}>
                  {r.minutes} min
                </div>
                <div style={{ padding: "12px 16px", flex: 1 }}>
                  <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap", marginBottom: 4 }}>
                    <span className="cs-display" style={{ fontWeight: 600, fontSize: 16, color: T.ink }}>{r.name}</span>
                    {r.loadBearing && (
                      <span className="cs-mono" style={{ background: T.redSoft, color: T.red, border: `1.5px solid ${T.red}`, fontSize: 10, letterSpacing: "0.1em", padding: "2px 8px", fontWeight: 600, transform: "rotate(-2deg)" }}>
                        LOAD-BEARING
                      </span>
                    )}
                  </div>
                  <div style={{ fontSize: 14, color: T.ink, marginBottom: 4 }}>{r.focus}</div>
                  <div style={{ fontSize: 12.5, color: T.inkSoft }}><span className="cs-mono" style={{ fontSize: 10.5, textTransform: "uppercase", letterSpacing: "0.08em" }}>Watch:</span> {r.watchFor}</div>
                </div>
              </div>
            ))}
          </>
        )}

        {/* Phase 3 */}
        {c.phasesUsed?.integration !== false && (
          <Section time="~87:00" title="Phase 3 · Quantitative + Integration" topGap>
            <p style={pStyle}><strong>Compute:</strong> {c.quantPhase?.task}</p>
            <p style={pStyle}><strong style={{ color: T.red }}>The twist:</strong> {c.quantPhase?.twist}</p>
            <div style={{ borderLeft: `3px solid ${T.red}`, padding: "8px 14px", background: T.redSoft, fontSize: 14, color: T.ink, marginTop: 8 }}>
              <span className="cs-mono" style={{ fontSize: 10.5, textTransform: "uppercase", letterSpacing: "0.1em", color: T.red, display: "block", marginBottom: 3 }}>Integration · do not cut under time pressure</span>
              {c.integrationQuestion}
            </div>
          </Section>
        )}

        {/* Bridge */}
        <div className="cs-mono" style={{ borderTop: `2px solid ${T.ink}`, marginTop: 20, paddingTop: 12, fontSize: 12.5, color: T.inkSoft }}>
          BRIDGE → {c.bridge}
        </div>
      </div>
    </div>
  );
}

const pStyle = { fontSize: 14, color: T.ink, margin: "0 0 8px", lineHeight: 1.55 };

function Section({ time, title, children, topGap }) {
  return (
    <div style={{ marginBottom: 22, marginTop: topGap ? 22 : 0 }}>
      <div style={{ display: "flex", alignItems: "baseline", gap: 10, marginBottom: 10 }}>
        <span className="cs-mono" style={{ fontSize: 11, color: T.red, fontWeight: 600 }}>{time}</span>
        <h3 className="cs-display" style={{ fontSize: 15, fontWeight: 700, color: T.ink, margin: 0, textTransform: "uppercase", letterSpacing: "0.04em" }}>{title}</h3>
        <div style={{ flex: 1, borderBottom: `1px solid ${T.rule}` }} />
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
      className="cs-mono"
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
  const [phases, setPhases] = useState(DEFAULT_PHASES);
  const [advancedOpen, setAdvancedOpen] = useState(false);

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null); // { type: 'server' | 'thin', message }
  const [result, setResult] = useState(null);
  const [resultSaved, setResultSaved] = useState(false);
  const [isDevPreview, setIsDevPreview] = useState(false); // true only when a dev control set `result`, not a real generation
  const [attempt, setAttempt] = useState(0); // increments per generate() call, forces LoadingPanel to reset

  const [library, setLibrary] = useState([]);
  const [libLoaded, setLibLoaded] = useState(false);
  const [openItem, setOpenItem] = useState(null);
  const [serverOnline, setServerOnline] = useState(null);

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

  const activeLoadingLines = useMemo(() => {
    const lines = PHASES.filter((p) => phases[p.key]).map((p) => p.loadingLine);
    return lines.length ? lines : ["Building your cascade…"];
  }, [phases]);

  async function generate() {
    const topic = form.topic.trim();
    if (!topic) { setError({ type: "thin", message: "Name the doctrine or concept to test — that's the seed of the whole cascade." }); return; }
    if (serverOnline === false) { setError({ type: "server", message: "Backend server is not running. Start it, then retry." }); return; }

    setBusy(true); setError(null); setResult(null); setResultSaved(false); setIsDevPreview(false);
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
      setResult({ ...parsed, partial: isPartial(parsed.phasesUsed || phases) });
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
    setBusy(false); setError(null); setResultSaved(false);
    if (stateKey === "live") { setIsDevPreview(false); return; }
    setIsDevPreview(true);
    if (stateKey === "loading") { setResult(null); setBusy(true); setAttempt((a) => a + 1); }
    else if (stateKey === "success") { setResult({ ...SAMPLE, partial: false, phasesUsed: DEFAULT_PHASES }); }
    else if (stateKey === "partial") { setResult({ ...SAMPLE, partial: true, phasesUsed: { ...DEFAULT_PHASES, sii: false } }); }
    else if (stateKey === "server-error") { setResult(null); setError({ type: "server", message: "The model didn't return a session we could parse. This is on us, not your brief." }); }
  }

  function saveResult() {
    const next = addToLibrary(result);
    if (next) { setLibrary(next); setResultSaved(true); }
    else setError({ type: "server", message: "Couldn't save to the library — your browser's storage may be full or disabled." });
  }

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
      <header style={{ borderBottom: `2px solid ${T.ink}`, background: T.bluebook }}>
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
              <span><strong>Backend server offline.</strong> Run <span className="cs-mono">node cascade-backend.js</span> in the terminal to start it — this rechecks automatically every few seconds.</span>
              <button className="cs-btn" onClick={checkHealth} style={{ background: "transparent", border: `1px solid ${T.red}`, color: T.red, padding: "5px 12px", fontSize: 12, fontWeight: 600, cursor: "pointer", fontFamily: "'Public Sans', sans-serif", flexShrink: 0 }}>
                Retry now
              </button>
            </div>
          )}
        </div>
      </header>

      <main style={{ maxWidth: 1180, margin: "0 auto", padding: "26px 20px 60px" }}>
        {view === "generate" && (
          <div>
            {/* ---- full-width brief band ---- */}
            <div style={{ background: T.paper, border: `1px solid ${T.ink}`, boxShadow: `4px 4px 0 ${T.bluebookDeep}`, padding: "20px 22px 18px", marginBottom: 24 }}>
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

              <NotImplementedNotice
                label="Or build from your materials (PDF, DOCX)"
                detail="course-material upload isn't wired to the generator yet."
              />

              <div style={{ display: "grid", gridTemplateColumns: "150px 150px", gap: 18, alignItems: "start" }}>
                <div>
                  <Field label="Length">
                    <select className="cs-input" style={inputStyle} value={form.duration} onChange={set("duration")}>
                      <option value="50">50 min</option><option value="75">75 min</option><option value="110">110 min</option>
                    </select>
                  </Field>
                  <button type="button" className="cs-advanced-toggle" onClick={() => setAdvancedOpen((o) => !o)} style={{ fontSize: 11, color: T.inkSoft, letterSpacing: "0.05em", marginTop: -8 }}>
                    {advancedOpen ? "▾" : "▸"} Advanced
                  </button>
                </div>
                <Field label="Teams">
                  <select className="cs-input" style={inputStyle} value={form.teamsCount} onChange={set("teamsCount")}>
                    <option value="2">2 sides</option><option value="3">3 sides</option>
                  </select>
                </Field>
              </div>

              {advancedOpen && <PhasePanel phases={phases} onToggle={togglePhase} />}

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
                <button className="cs-btn" onClick={generate} disabled={busy || serverOnline === false}
                  style={{ background: (busy || serverOnline === false) ? T.inkSoft : T.red, color: T.paper, border: "none", padding: "12px 28px", fontSize: 15, fontWeight: 700, cursor: (busy || serverOnline === false) ? "not-allowed" : "pointer", fontFamily: "'Public Sans', sans-serif", flexShrink: 0 }}>
                  {busy ? "Generating…" : serverOnline === false ? "Server offline" : "Generate cascade"}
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
                  <CallSheet c={result} onSave={isDevPreview ? null : saveResult} saved={resultSaved} />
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
            <button className="cs-btn" onClick={() => setOpenItem(null)}
              style={{ background: "transparent", border: `1px solid ${T.ink}`, color: T.ink, padding: "7px 16px", fontSize: 13, fontWeight: 600, cursor: "pointer", marginBottom: 16, fontFamily: "'Public Sans', sans-serif" }}>
              ← Back to library
            </button>
            <CallSheet c={openItem} onDelete={openItem.sample ? null : () => deleteItem(openItem.id)} />
          </div>
        )}
      </main>
    </div>
  );
}
