import { useCallback, useEffect } from "react";
import { Gummy } from "@/components/Gummy";
import { TeethRow } from "@/components/TeethRow";
import { Button } from "@/components/ui/button";
import type { useBrushTimer } from "@/hooks/useBrushTimer";
import { plaqueLeft, QUARTERS, SIDES, spotAt } from "@/stage/brushing";
import { live, scene } from "@/stage/store";
import { useAct } from "@/stage/useAct";

/**
 * Two minutes of brushing, together with the jaw on the stage. A mouth on the page opens around the clock, and
 * its teeth come clean in step with the brush.
 */
export function GoBrush({ timer: { left, end, done = 0, stop }, onStart }: { timer: ReturnType<typeof useBrushTimer>; onStart: () => void }) {
  const ref = useAct<HTMLElement>("brush");
  useEffect(() => {
    live.brushEnd = end;
    scene.redraw();
    return () => {
      live.brushEnd = null;
    };
  }, [end]);

  const running = left !== null && left > 0;
  const spot = running ? spotAt(done) : null;
  const now = spot ? (spot.quarter + 1) * 10 + Math.round(spot.tooth) : undefined;
  const dirt = useCallback((fdi: number) => plaqueLeft(fdi, done), [done]);

  return (
    <section ref={ref} className="part">
      <Gummy lines={["Free solutions"]} className="part-title" />
      <p className="part-lead">Brushing costs nothing and does the most. Two minutes, twice a day, half a minute a corner</p>
      <div id="brush" className="go" data-open={running || undefined}>
        <div className="go-gum">
          <p>
            {left === 0 ? "That's all, folks" : "Go brush"}
            {left === 0 && <span>Spit, don't rinse</span>}
          </p>
          {running ? (
            <Button variant="outline" className="go-stop" onClick={stop}>
              Stop
            </Button>
          ) : (
            <Button size="lg" className="go-start" onClick={onStart}>
              {left === 0 ? "Once more, 2:00" : "Brush with me, 2:00"}
            </Button>
          )}
        </div>
        <TeethRow jaw="upper" dirt={dirt} now={now} />
        <div className="go-throat">
          <div>
            {running && (
              <>
                <b role="timer">
                  {Math.floor(left / 60)}:{String(left % 60).padStart(2, "0")}
                </b>
                <p aria-live="polite">
                  {QUARTERS[spot!.quarter]}
                  <span>{SIDES[spot!.pass]}</span>
                </p>
              </>
            )}
          </div>
        </div>
        <TeethRow jaw="lower" dirt={dirt} now={now} />
        <div className="go-gum go-floor" />
      </div>
    </section>
  );
}
