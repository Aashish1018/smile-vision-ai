import { useMemo, useRef } from "react";
import { reducedMotion } from "@/lib/motion";
import { progressOf, useChapter } from "../scroll";
import { play } from "@/jaw/sound";
import { jaw } from "../stage/shared";
import { useLanding } from "../store";
import { Gummy } from "@/components/Gummy";
import { useTick } from "../ui/hooks";

/** Kinds of product, and what their public pages say. Named notes and sources: docs/landing-page.md. */
const OTHERS = ["AI for clinics", "Smile simulators", "Quote checkers"];

const QUESTIONS: { ask: string; us: string; them: [string, string, string] }[] = [
  { ask: "Is it made for me?", us: "Yes. You scan, you choose, and your dentist checks it.", them: ["No, for clinics", "No, for clinics", "Yes"] },
  { ask: "Will I see the price?", us: "Yes. From the clinic's own price list.", them: ["No", "No", "Yes, without naming the source"] },
  { ask: "Does it tell me how sure it is?", us: "Yes. Next to everything it finds.", them: ["Not mentioned", "Not mentioned", "It reads no photos"] },
  { ask: "Will a dentist look at my plan?", us: "Yes. Nothing is final until one approves it.", them: ["Yes, they use it", "Yes, they use it", "Not mentioned"] },
  { ask: "What if it spots something serious?", us: "No treatments, no prices. It tells you to see a dentist first.", them: ["Not mentioned", "Not mentioned", "Not mentioned"] },
];
const TILT = [-1.6, 1.3, -0.9, 1.7, -0.5];
const COUNT = QUESTIONS.length;

const Tooth = () => (
  <svg viewBox="0 0 24 26" width="26" height="28" aria-hidden="true">
    <path
      d="M12 4.2C9.6 2.6 3.2 1.4 2.4 7.6c-.6 4.6 1.9 6.6 2.7 10.3.6 2.9.9 6.5 2.7 6.5 2.3 0 1.5-7 4.2-7s1.9 7 4.2 7c1.8 0 2.1-3.6 2.7-6.5.8-3.7 3.3-5.7 2.7-10.3C20.8 1.4 14.4 2.6 12 4.2Z"
      fill="currentColor"
    />
  </svg>
);

/** Five questions to ask any dental app, with our answer and what others say, dealt one card at a time onto a pile. */
export function Compare() {
  const ref = useChapter("compare");
  const deck = useRef<HTMLOListElement>(null);
  const top = useRef(0);
  const calm = useMemo(reducedMotion, []);

  useTick(() => {
    if (!deck.current) return;
    // The last card lands a little before the end, so there's time to read it.
    const p = Math.min(COUNT - 1, progressOf("compare") * (COUNT - 1) * 1.14);
    Array.from(deck.current.children).forEach((el, i) => {
      const t = Math.min(1, Math.max(0, (p - i + 1) / 0.72));
      const landed = i === 0 ? 1 : calm ? Math.round(t) : 1 - (1 - t) ** 3;
      const under = Math.max(0, p - i); // cards lying on top of this one
      (el as HTMLElement).style.transform = `translateY(calc(${((1 - landed) * 105).toFixed(2)}vh - ${under.toFixed(3)} * var(--peek))) rotate(${(TILT[i] + (1 - landed) * 10).toFixed(2)}deg) scale(${(1 - under * 0.042).toFixed(4)})`;
    });
    const now = Math.min(COUNT - 1, Math.floor(p + 0.12));
    if (now === top.current) return;
    if (now > top.current && useLanding.getState().chapter === "compare") {
      play.card();
      if (!calm) jaw.model?.chomp();
    }
    top.current = now;
  });

  return (
    <section ref={ref} id="compare" className="l-chapter" style={{ height: "430vh" }} aria-label="Why SmileOS">
      <div data-fade="pin" className="l-pin l-compare">
        <div className="l-compare-head">
          <Gummy lines={["Five things", "to ask any", "dental app."]} className="l-h3" />
          <p className="l-lead">Our answer on top. What others say on their own websites below.</p>
        </div>
        <ol className="l-deck" ref={deck}>
          {QUESTIONS.map((q, i) => (
            <li key={q.ask}>
              <h3>
                <small>
                  {i + 1} of {COUNT}
                </small>
                {q.ask}
              </h3>
              <p className="l-us">
                <Tooth />
                <span>
                  <small>SmileOS</small>
                  {q.us}
                </span>
              </p>
              <dl>
                {OTHERS.map((kind, k) => (
                  <div key={kind}>
                    <dt>{kind}</dt>
                    <dd>{q.them[k]}</dd>
                  </div>
                ))}
              </dl>
            </li>
          ))}
        </ol>
        <p className="l-source">From the public pages of six products, read in December 2026</p>
      </div>
    </section>
  );
}
