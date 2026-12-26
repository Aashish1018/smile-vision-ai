import { useEffect, useId, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import { Gummy } from "@/components/Gummy";
import { Prose } from "@/components/Prose";
import type { Article, Treatment } from "@/lib/api";
import { formatMoney } from "@/lib/labels";
import { reducedMotion } from "@/lib/motion";
import { cn } from "@/lib/utils";
import { SHOWS, type Show } from "@/stage/fixes";
import { setStage, useStage } from "@/stage/store";
import { useAct } from "@/stage/useAct";
import { inWords, priceOf, type Group, type Option } from "./options";
import { Sources } from "./Sources";

/** What the page knows and every row needs. */
export interface Shelf {
  articles: Article[];
  /** Null when prices have to wait, because a dentist should look first. */
  currency: string | null;
  /** Codes in this patient's plan, and what to call that plan. */
  planned: { codes: string[]; label: string } | null;
  /** By how much a treatment would lift the score of the photo. */
  lift: (code: string) => number;
}

/** Time for the camera to travel, on top of the act itself. */
const TRAVEL = 1.4;
/** Pointing at something for this long is meant. */
const POINTED = 130;

/**
 * One kind of thing, and what helps with it. While it's in the middle of the screen the jaw acts its options out,
 * one after another, and the row it's at lights up. Point at a row, or press it, and the jaw stays with that one.
 */
export function FixGroup({ group, shelf, lead, top }: { group: Group; shelf: Shelf; lead?: string; top?: ReactNode }) {
  const { options } = group;
  const acted = useMemo(() => options.filter((o) => SHOWS[o.fix.code]), [options]);
  const [turn, setTurn] = useState(0);
  const [held, setHeld] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const wait = useRef(0);
  const pointed = useRef<Option | null>(null);

  const current = acted[turn % acted.length] as Option | undefined;
  const subject = useMemo(() => ({ fix: current?.fix ?? null }), [current]);
  const ref = useAct<HTMLElement>(current ? "fix" : "hello", subject);
  const onStage = useStage((s) => (s.act === "fix" ? s.fix?.key : undefined));
  const here = current !== undefined && onStage === current.fix.key;

  useEffect(() => {
    if (!here || held || acted.length < 2 || reducedMotion()) return;
    const timer = window.setTimeout(() => setTurn((t) => (t + 1) % acted.length), (SHOWS[current.fix.code].length + TRAVEL) * 1000);
    return () => window.clearTimeout(timer);
  }, [here, held, acted, current]);
  useEffect(() => () => window.clearTimeout(wait.current), []);

  const hold = (option: Option, after = 0) => {
    window.clearTimeout(wait.current);
    wait.current = window.setTimeout(() => {
      setHeld(true);
      const at = acted.indexOf(option);
      if (at < 0) return;
      setTurn(at);
      setStage({ act: "fix", fix: option.fix, hinted: null });
    }, after);
  };
  // Only for a pointer that moves by itself. Rows also slide under a resting one while the page scrolls.
  const point = (option: Option) => {
    if (pointed.current === option) return;
    pointed.current = option;
    hold(option, POINTED);
  };
  /** Back to the open row, or on with the next one. If the page has moved on to another part, the jaw stays there. */
  const release = () => {
    pointed.current = null;
    window.clearTimeout(wait.current);
    const at = acted.findIndex((o) => o.fix.key === open);
    setHeld(at >= 0);
    if (at >= 0) setTurn(at);
  };
  const press = (option: Option) => {
    const opening = open !== option.fix.key;
    setOpen(opening ? option.fix.key : null);
    if (opening) hold(option);
    else setHeld(false);
  };

  return (
    <section ref={ref} className={cn(!top && "part")}>
      {top}
      <div className={cn("flex flex-wrap items-center gap-x-3 gap-y-1", top && "mt-12")}>
        {group.notes.map((n) => (
          <span key={n} className="note-n">
            <span className="sr-only">Note </span>
            {n}
          </span>
        ))}
        {top ? <h2 className="text-2xl font-bold">{group.title}</h2> : <Gummy lines={[group.title]} className="part-title" />}
      </div>
      {lead && <p className="part-lead">{lead}</p>}
      <ul className={cn("space-y-2", top ? "mt-4" : "mt-7")} onPointerLeave={(e) => e.pointerType === "mouse" && release()}>
        {options.map((option) => (
          <FixRow
            key={option.fix.key}
            option={option}
            shelf={shelf}
            on={onStage === option.fix.key}
            open={open === option.fix.key}
            onPress={() => press(option)}
            onPoint={() => point(option)}
          />
        ))}
      </ul>
    </section>
  );
}

function FixRow({ option: { treatment, fix }, shelf, on, open, onPress, onPoint }: {
  option: Option;
  shelf: Shelf;
  on: boolean;
  open: boolean;
  onPress: () => void;
  onPoint: () => void;
}) {
  const id = useId();
  const price = shelf.currency && priceOf(treatment, shelf.currency);
  const up = shelf.lift(treatment.code);
  const tags = [up > 0 && `+${up} ${up === 1 ? "point" : "points"}`, shelf.planned?.codes.includes(treatment.code) && shelf.planned.label, treatment.requires_exam && "Exam first"].filter(Boolean);
  return (
    <li className="fix" data-on={on || undefined}>
      <h3>
        <button type="button" className="fix-head" aria-expanded={open} aria-controls={id} onClick={onPress} onPointerMove={(e) => e.pointerType === "mouse" && onPoint()}>
          <span className="min-w-0">
            <strong>{fix.name}</strong>
            <span className="fix-soft">
              {inWords(treatment.duration)}
              {tags.map((tag) => (
                <span key={String(tag)} className="fix-tag">
                  {tag}
                </span>
              ))}
            </span>
          </span>
          {price && (
            <span className="fix-price">
              {price.range}
              <span className="fix-soft">
                {price.per}
                {price.kind && <span className="block">{price.kind}</span>}
              </span>
            </span>
          )}
          <ChevronDown className="fix-chevron" aria-hidden="true" />
        </button>
      </h3>
      <div id={id} hidden={!open}>
        {open && <FixDetails option={{ treatment, fix }} article={shelf.articles.find((a) => a.slug === treatment.article)} currency={shelf.currency ?? undefined} />}
      </div>
    </li>
  );
}

/** What there is to choose from, cheapest first. Nothing if there's only one kind. */
export function Kinds({ treatment: { kinds = [] }, currency }: { treatment: Treatment; currency: string }) {
  if (kinds.length < 2) return null;
  return (
    <ul className="kinds" aria-label="What you can spend">
      {[...kinds].sort((a, b) => a.low - b.low).map((k) => (
        <li key={k.name}>
          <span>{k.name}</span>
          <b>
            {formatMoney(k.low, currency)} to {formatMoney(k.high, currency)}
          </b>
        </li>
      ))}
    </ul>
  );
}

/** Worth reading before anything else, in this order. The rest of the article is one press further. */
const FIRST = ["Timeline and results", "Risks and side effects", "Warning signs to get checked", "How screening works"];

function FixDetails({ option: { treatment, fix }, article, currency }: { option: Option; article?: Article; currency?: string }) {
  const show = SHOWS[fix.code] as Show | undefined;
  const find = (heading: string) => article?.sections.find((s) => s.heading === heading);
  // The article behind a check-up is about everyday care, so only its own section belongs here.
  const about = treatment.code === "EXAM" ? find("Check-ups") : find("What it is");
  const first = about?.heading === "What it is" ? FIRST.flatMap((heading) => find(heading) ?? []) : [];
  const rest = about?.heading === "What it is" ? article!.sections.filter((s) => s !== about && !first.includes(s)) : [];
  return (
    <div className="fix-more">
      {currency && <Kinds treatment={treatment} currency={currency} />}
      {about && <Prose text={about.text} className="prose" />}
      {show && <Steps show={show} fix={fix.key} />}
      {treatment.first.length > 0 && (
        <section>
          <h4>What comes first</h4>
          <Prose text={treatment.first.map((q) => `- ${q.text}`).join("\n")} className="prose" />
        </section>
      )}
      {first.length > 0 && (
        <div className="grid gap-x-8 gap-y-5 sm:grid-cols-2">
          {first.map((s) => (
            <section key={s.heading}>
              <h4>{s.heading}</h4>
              <Prose text={s.text} className="prose" />
            </section>
          ))}
        </div>
      )}
      {rest.length > 0 && (
        <details>
          <summary>More on this</summary>
          {rest.map((s) => (
            <section key={s.heading} className="mt-4">
              <h4>{s.heading}</h4>
              <Prose text={s.text} className="prose" />
            </section>
          ))}
        </details>
      )}
      {article && <Sources of={article} />}
    </div>
  );
}

/** What the jaw is doing, as one bar per step that fills while the step is on. */
function Steps({ show, fix }: { show: Show; fix: string }) {
  const step = useStage((s) => (s.act === "fix" && s.fix?.key === fix ? s.step : null));
  return (
    <ol className="fix-steps">
      {show.steps.map(([at, words], i) => (
        <li
          key={at}
          data-state={step === null ? undefined : i < step ? "done" : i === step ? "now" : "next"}
          aria-current={i === step ? "step" : undefined}
          style={{ "--lasts": `${(show.steps[i + 1]?.[0] ?? show.length) - at}s` } as CSSProperties}
        >
          {words}
        </li>
      ))}
    </ol>
  );
}
