import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { ArrowUpRight } from "lucide-react";
import gsap from "gsap";
import { growth, HOUR } from "../data/chair";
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
const USUAL = 2052000;

function Clinic() {
  const [asking, setAsking] = useState(30);
  const [coming, setComing] = useState(30);
  const [spend, setSpend] = useState(15000);
  const [hours, setHours] = useState(12);
  const { patients, year } = growth(asking, coming, spend, hours);

  // Month by month, the running total. The teeth stand on these.
  useEffect(() => {
    const height = year / (year + USUAL); // more is always taller, and it never leaves the screen
    const to = Object.fromEntries(live.bars.map((_, i) => [i, (height * (i + 1)) / 12]));
    const tween = gsap.to(live.bars, { ...to, duration: reducedMotion() ? 0 : 0.7, ease: "back.out(1.6)", overwrite: true });
    return () => void tween.kill();
  }, [year]);

  return (
    <View title="More patients. More money." line="People try on a smile, then look for a clinic. Join, and they find yours.">
      <div className="l-sums">
        <Dial label="People who ask you each month" value={asking} min={5} max={200} step={5} onChange={setAsking} />
        <Dial label="Who become patients" value={coming} min={0} max={80} step={5} unit="%" onChange={setComing} />
        <Dial label="What each one spends" value={spend} min={2000} max={100000} step={1000} show={rupees(spend)} onChange={setSpend} />
        <Dial label="Chair hours saved each month" value={hours} min={0} max={60} step={2} onChange={setHours} />
      </div>
      <p className="l-total" aria-live="polite">
        <b>{rupees(year)}</b> more a year, from {patients} new {patients === 1 ? "patient" : "patients"} and {hours} free hours a month
      </p>
      <p className="l-fine">
        An hour counts as {rupees(HOUR)}. Your numbers, not a promise. Joining isn't open yet.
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
  ["97%", "right sources found"],
  ["44", "safety checks, all passed"],
  ["450+", "backend tests"],
];
const PIPE = ["Photo", "Vision model", "Safety rules", "Plan agent", "Dentist"];

function Engineer() {
  return (
    <View title="The model drafts. Code decides." line="A rule picks the gentler fix. A test guards it.">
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
      <a href={REPO} className="l-text-link l-arrow" target="_blank" rel="noreferrer">
        Read the code <ArrowUpRight size={18} aria-hidden="true" />
      </a>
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
