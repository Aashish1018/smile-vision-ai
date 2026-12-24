import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { ArrowUpRight } from "lucide-react";
import gsap from "gsap";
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
const WORTH = { start: 9000, max: 60000, step: 500 };

/** The next round number above a value, so the tallest bar always has a little headroom. */
function ceiling(v: number): number {
  if (v <= 0) return 1;
  const power = 10 ** Math.floor(Math.log10(v));
  return [1, 1.5, 2, 3, 5, 7.5, 10].find((m) => m * power >= v)! * power;
}

function Clinic() {
  const [asks, setAsks] = useState(60);
  const [now, setNow] = useState(25);
  const [then, setThen] = useState(35);
  const [worth, setWorth] = useState(WORTH.start);
  const more = Math.max(0, (asks * (then - now)) / 100);
  const year = more * worth * 12;

  // Month by month, the running total. The teeth stand on these.
  useEffect(() => {
    const top = ceiling(year);
    const to = Object.fromEntries(live.bars.map((_, i) => [i, (year * (i + 1)) / 12 / top]));
    const tween = gsap.to(live.bars, { ...to, duration: reducedMotion() ? 0 : 0.7, ease: "back.out(1.6)", overwrite: true });
    return () => void tween.kill();
  }, [year]);

  return (
    <View title="Do your own sums." line="We won't quote you a made-up growth number. Put yours in and the teeth stack up, month by month.">
      <div className="l-sums">
        <Dial label="People who ask each month" value={asks} min={5} max={300} step={5} onChange={setAsks} />
        <Dial label="How many book now" value={now} min={5} max={90} step={1} unit="%" onChange={(v) => (setNow(v), setThen(Math.max(then, v)))} />
        <Dial label="If clearer answers made it" value={then} min={5} max={90} step={1} unit="%" onChange={(v) => setThen(Math.max(v, now))} />
        <Dial label="A new patient's first year" value={worth} min={WORTH.step} max={WORTH.max} step={WORTH.step} show={rupees(worth)} onChange={setWorth} />
      </div>
      <p className="l-total" aria-live="polite">
        <b>{rupees(Math.round(year))}</b> more a year, from {more % 1 ? more.toFixed(1) : more} extra patients a month
      </p>
      <p className="l-fine">Arithmetic on your numbers, not a promise. We have no customer results to show yet.</p>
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
  ["0.974", "Recall@5 on 32 questions"],
  ["0.959", "MRR with a reranker"],
  ["100%", "safety gate in CI"],
  ["92%", "coverage, 66 backend tests"],
];
const PIPE = ["Photo", "Vision model", "Safety rules", "Plan agent", "Dentist"];

function Engineer() {
  return (
    <View title="The model drafts. Code decides." line="An early AI draft priced one small gap at up to ₹272,000. A rule kept the gentlest fix, up to ₹43,000, and a test guards it.">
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
