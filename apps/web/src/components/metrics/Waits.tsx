import { useEffect, useMemo, useRef, useState } from "react";
import { Play, Square } from "lucide-react";
import { Part } from "@/components/shell/Part";
import { live, useStage, type Act } from "@/stage/store";
import { Beats } from "./Beats";
import { duration, idOf, jobOf, percent, type Kind } from "./words";

/** Below this, there's nothing to feel. */
const LEAST = 400;

interface Replay {
  id: string;
  act: Act;
  ms: number;
}

/** Each kind of call: its latest ones, and a button to live through a typical wait. The jaw does the job for exactly as long. */
export function Waits({ kinds }: { kinds: Kind[] }) {
  const [replay, setReplay] = useState<Replay | null>(null);
  const clock = useRef<HTMLSpanElement>(null);
  const bar = useRef<HTMLElement>(null);
  const chart = useMemo(() => {
    const longest = Math.max(...kinds.map((k) => k.p50_ms), 1);
    return { columns: kinds.slice(0, 8).map((k) => ({ name: jobOf(k).short, value: percent(k.p50_ms, longest), label: duration(k.p50_ms) })) };
  }, [kinds]);

  useEffect(() => {
    if (!replay) return;
    const { act, ms } = replay;
    const began = performance.now();
    let frame = 0;
    let after = 0;
    let seen = false;
    const tick = () => {
      const onStage = useStage.getState().act === act;
      if (seen && !onStage) return setReplay(null); // you've scrolled on to something else
      seen ||= onStage;
      const passed = performance.now() - began;
      const done = Math.min(1, passed / ms);
      if (act === "blow") live.gum = done < 1 ? 0.15 + 1.35 * done : 2;
      if (act === "talk") live.talk = 0.55 + 0.45 * Math.sin(passed / 130);
      if (clock.current) clock.current.textContent = `${((done * ms) / 1000).toFixed(1)} s`;
      if (bar.current) bar.current.style.transform = `scaleX(${done})`;
      if (done < 1) frame = requestAnimationFrame(tick);
      else after = window.setTimeout(() => setReplay(null), 700);
    };
    tick();
    return () => {
      cancelAnimationFrame(frame);
      window.clearTimeout(after);
      live.gum = live.talk = 0;
    };
  }, [replay]);

  const [first] = kinds;
  return (
    <Part
      id="waits"
      act={replay?.act ?? "chart"}
      subject={replay ? undefined : chart}
      title={[jobOf(first).name, `takes ${duration(first.p50_ms)}`]}
      lead={`Every bar is one call to the AI, from any clinic, the newest on the right. The line is a typical one${
        kinds.some((k) => k.p50_ms >= LEAST) ? ", and you can press play to live through it" : ""
      }`}
    >
      <div className="kinds">
        {kinds.map((kind) => {
          const { name, act } = jobOf(kind);
          const id = idOf(kind);
          const on = replay?.id === id;
          const typical = duration(kind.p50_ms);
          return (
            <article key={id} className="kind">
              <header>
                <h3>{name}</h3>
                <code>{kind.operation}</code>
                {kind.p50_ms >= LEAST ? (
                  <button
                    type="button"
                    aria-label={on ? "Stop" : `${name}: live through a typical wait, ${typical}`}
                    onClick={() => setReplay(on ? null : { id, act, ms: kind.p50_ms })}
                  >
                    {on ? <Square /> : <Play />}
                    {on ? <span key="clock" ref={clock} /> : <span key="typical">{typical}</span>}
                  </button>
                ) : (
                  <strong>{typical}</strong>
                )}
              </header>
              <Beats kind={kind} name={name} />
              {on && <i className="kind-bar" ref={bar} />}
            </article>
          );
        })}
      </div>
    </Part>
  );
}
