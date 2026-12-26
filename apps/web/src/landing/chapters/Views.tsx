import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { ArrowUpRight } from "lucide-react";
import gsap from "gsap";
import { freed, plain } from "../data/chair";
import { MUMBAI, rupees } from "../data/prices";
import { reducedMotion } from "@/lib/motion";
import { goTo, progressOf, useChapter } from "../scroll";
import { live, useLanding, viewAt, VIEWS, type ViewId } from "../store";
import { useTick } from "../ui/hooks";
import { Room } from "../ui/Room";

export const REPO = "https://github.com/Aashish1018/smile-vision-ai";

const TABS: Record<ViewId, string> = { patient: "Patient", clinic: "Clinic", engineer: "Engineer" };

/* ---- Patient ------------------------------------------------------------------------------------- */
function Patient() {
  const [answer, setAnswer] = useState<"" | "Approved" | "Sent back">("");
  const [low, high] = MUMBAI.BONDING;
  return (
    <View title="Nothing starts without a dentist." line="Every step. Every source. Every rupee.">
      <div className="l-draft" data-answer={answer || undefined}>
        <div>
          <small>Example plan</small>
          <strong>Composite bonding, 2 teeth</strong>
          <span>
            {rupees(low * 2)} to {rupees(high * 2)}, on the clinic's sheet
          </span>
          <span>{answer ? "Stamped. You can read why." : "You be the dentist."}</span>
        </div>
        {answer ? (
          <button type="button" className="l-stamp" onClick={() => setAnswer("")} aria-label={`${answer}. Undo`}>
            {answer}
          </button>
        ) : (
          <div className="l-draft-buttons">
            <button type="button" className="l-btn l-btn-small" onClick={() => setAnswer("Approved")}>
              Approve
            </button>
            <button type="button" className="l-btn l-btn-small l-btn-soft" onClick={() => setAnswer("Sent back")}>
              Send back
            </button>
          </div>
        )}
      </div>
      <Link to="/app" className="l-text-link l-arrow">
        Open the patient app <ArrowUpRight size={18} aria-hidden="true" />
      </Link>
    </View>
  );
}

/* ---- Clinic -------------------------------------------------------------------------------------- */
/** What a year comes to when nothing has been moved yet. The tallest column is then half as high as it can get. */
const USUAL = 432000;

function Clinic() {
  const [visits, setVisits] = useState(120);
  const [small, setSmall] = useState(30);
  const [minutes, setMinutes] = useState(20);
  const [worth, setWorth] = useState(3000);
  const { sorted, hours, month, year } = freed(visits, small, minutes, worth);

  // Month by month, the running total. The teeth stand on these.
  useEffect(() => {
    const height = year / (year + USUAL); // more is always taller, and it never leaves the screen
    const to = Object.fromEntries(live.bars.map((_, i) => [i, (height * (i + 1)) / 12]));
    const tween = gsap.to(live.bars, { ...to, duration: reducedMotion() ? 0 : 0.7, ease: "back.out(1.6)", overwrite: true });
    return () => void tween.kill();
  }, [year]);

  return (
    <View title="Get your chair time back." line="Small questions get sorted from a scan, before they take a slot. Put in your own numbers and the hours add up, month by month.">
      <div className="l-sums">
        <Dial label="Visits each month" value={visits} min={10} max={600} step={10} onChange={setVisits} />
        <Dial label="Small ones a scan could sort" value={small} min={0} max={80} step={5} unit="%" onChange={setSmall} />
        <Dial label="Minutes each takes today" value={minutes} min={5} max={60} step={5} onChange={setMinutes} />
        <Dial label="An hour in the chair earns" value={worth} min={500} max={15000} step={500} show={rupees(worth)} onChange={setWorth} />
      </div>
      <p className="l-total" aria-live="polite">
        <b>{plain(hours)} hours</b> free each month, worth {rupees(year)} a year
      </p>
      <p className="l-fine">
        {plain(sorted)} small visits × {minutes} min = {plain(hours)} hours. × {rupees(worth)} = {rupees(month)} a month, if you fill them. Your numbers, not a promise.
      </p>
    </View>
  );
}

function Dial(p: { label: string; value: number; min: number; max: number; step: number; unit?: string; show?: string; onChange: (v: number) => void }) {
  const id = useId();
  return (
    <div>
      <label htmlFor={id}>
        {p.label} <output>{p.show ?? `${p.value}${p.unit ?? ""}`}</output>
      </label>
      <input id={id} type="range" min={p.min} max={p.max} step={p.step} value={p.value} onChange={(e) => p.onChange(+e.target.value)} />
    </div>
  );
}

/* ---- Engineer ------------------------------------------------------------------------------------ */
// From the Evaluation and Highlights sections of the README.
const PROOF: [string, string][] = [
  ["97%", "of the right sources in the top 5, over 32 questions"],
  ["0.96", "mean reciprocal rank, with a reranker"],
  ["30 of 30", "safety cases pass, or CI blocks the merge"],
  ["440", "backend tests, 96% coverage"],
];
/** The dearest and the gentlest way to close one small gap, from the same price sheets as the rest of the page. */
const GAP = { aligners: MUMBAI.ALIGNERS[1], bonding: MUMBAI.BONDING[1] * 2 };
const PIPE = ["Photo", "Vision model", "Safety rules", "Plan agent", "Dentist"];

function Engineer() {
  return (
    <View title="The model drafts. Code decides." line={`For one small gap, a model may suggest aligners for up to ${rupees(GAP.aligners)}. Bonding two teeth closes it for ${rupees(GAP.bonding)} at most. A rule picks the gentler fix, and a test guards it.`}>
      <ol className="l-pipe">
        {PIPE.map((p) => (
          <li key={p}>{p}</li>
        ))}
      </ol>
      <dl className="l-proof">
        {PROOF.map(([n, what]) => (
          <div key={what}>
            <dt>{n}</dt>
            <dd>{what}</dd>
          </div>
        ))}
      </dl>
      <div className="l-stack">
        <p className="l-fine">FastAPI, LangGraph, pgvector, React, three.js. Every tooth here is grown by code.</p>
        <a href={REPO} className="l-text-link l-arrow" target="_blank" rel="noreferrer">
          Read the code <ArrowUpRight size={18} aria-hidden="true" />
        </a>
      </div>
    </View>
  );
}

/* ---- The switch ---------------------------------------------------------------------------------- */
function View({ title, line, children }: { title: string; line: string; children: ReactNode }) {
  return (
    <>
      <h3 className="l-h2">{title}</h3>
      <p className="l-lead">{line}</p>
      <div className="l-toy" data-ui>
        {children}
      </div>
    </>
  );
}

const PANELS: Record<ViewId, () => ReactNode> = { patient: Patient, clinic: Clinic, engineer: Engineer };

export function Views() {
  const ref = useChapter("views");
  const view = useLanding((s) => s.view);
  const here = useLanding((s) => s.chapter === "views");
  const set = useLanding((s) => s.set);
  const tabs = useRef<HTMLDivElement>(null);

  // Scrolling walks through the views; the tabs scroll to them. One source of truth.
  useTick(() => {
    const next = VIEWS[Math.min(VIEWS.length - 1, Math.floor(progressOf("views") * VIEWS.length))];
    if (here && next !== useLanding.getState().view) set({ view: next });
  });

  const Panel = PANELS[view];
  return (
    <section ref={ref} id="views" className="l-chapter" style={{ height: "400vh" }} aria-label="Three ways to look at it">
      <div data-fade="pin" data-slide={VIEWS.length} className="l-pin l-views" data-view={view}>
        <h2 className="l-tabs-title">One jaw, three ways to look at it</h2>
        <div className="l-tabs" role="group" aria-label="Who's looking?" data-ui ref={tabs}>
          {VIEWS.map((id) => (
            <button key={id} type="button" aria-pressed={view === id} onClick={() => goTo("views", viewAt(id))}>
              {TABS[id]}
            </button>
          ))}
        </div>
        <Room id="views" />
        <div className="l-view" key={view}>
          <Panel />
        </div>
      </div>
    </section>
  );
}
