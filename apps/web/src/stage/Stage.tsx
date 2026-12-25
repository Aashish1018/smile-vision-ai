import { lazy, Suspense, useEffect, useLayoutEffect, useRef, useState, type PointerEvent, type ReactNode } from "react";
import { IfItFails } from "@/components/IfItFails";
import { MouthMap } from "@/jaw/MouthMap";
import { canDraw3D } from "@/jaw/support";
import { SHOWS } from "./fixes";
import { ColumnNames, Pins } from "./Pins";
import { actOf, letGo, live, LOST, notesOf, pick, scene, setStage, useStage } from "./store";
import "./stage.css";

// The 3D scene is a separate download, so the page's own words never wait for it.
const Scene3D = lazy(() => import("./three/Scene3D"));

/**
 * Where the jaw lives on the app's screens. It stays put while pages change, so the jaw simply turns
 * to its next job. Without a graphics card it's a drawing of the mouth map instead.
 */
export function Stage({ children }: { children?: ReactNode }) {
  const [live3D, setLive3D] = useState(canDraw3D);
  const ready = useStage((s) => s.ready);
  const view = useRef<HTMLDivElement>(null);
  const room = useRef<HTMLDivElement>(null);
  const press = useRef<{ x: number; y: number } | null>(null);

  useLayoutEffect(() => {
    const measure = () => {
      const all = view.current!.getBoundingClientRect();
      const free = room.current!.getBoundingClientRect();
      Object.assign(live.room, { x: free.left - all.left, y: free.top - all.top, w: Math.max(1, free.width), h: Math.max(1, free.height) });
      scene.redraw();
    };
    const resized = new ResizeObserver(measure);
    resized.observe(view.current!);
    resized.observe(room.current!);
    measure();
    return () => resized.disconnect();
  }, []);
  useEffect(() => () => setStage({ ready: false }), []);

  // Only once the scrolling has settled: right after a jump, the store still names the part you came from.
  useEffect(() => {
    let timer = 0;
    const settle = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(letGo, 150);
    };
    window.addEventListener("scroll", settle, { passive: true });
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("scroll", settle);
    };
  }, []);

  const point = (e: PointerEvent) => {
    const box = view.current!.getBoundingClientRect();
    live.pointer.x = ((e.clientX - box.left) / box.width) * 2 - 1;
    live.pointer.y = 1 - ((e.clientY - box.top) / box.height) * 2;
    live.pointer.on = !(e.target as Element).closest("a, button, input, [data-ui]");
    scene.redraw();
  };
  const move = (e: PointerEvent) => {
    const from = press.current;
    if (from) {
      const [dx, dy] = [e.clientX - from.x, e.clientY - from.y];
      if (!live.drag.on && Math.hypot(dx, dy) > 6) live.drag.on = true;
      if (live.drag.on) {
        live.drag.x += dx;
        live.drag.y += e.pointerType === "touch" ? 0 : dy; // on phones, up and down is for scrolling
        press.current = { x: e.clientX, y: e.clientY };
      }
    }
    point(e);
  };
  const release = (e: PointerEvent) => {
    if (press.current && !live.drag.on) scene.tap();
    press.current = null;
    live.drag.on = false;
    if (e.pointerType === "touch") live.pointer.on = false;
    scene.redraw();
  };

  return (
    <div
      className="stage"
      data-ready={ready || !live3D || undefined}
      onPointerDown={(e) => {
        point(e);
        if (live.pointer.on && e.button === 0) press.current = { x: e.clientX, y: e.clientY };
      }}
      onPointerMove={move}
      onPointerUp={release}
      onPointerCancel={release}
      onPointerLeave={() => {
        press.current = null;
        live.drag.on = live.pointer.on = false;
        scene.redraw();
      }}
    >
      <div className="stage-view" ref={view}>
        {live3D ? (
          <IfItFails tell={() => setLive3D(false)}>
            <Suspense fallback={null}>
              <Scene3D onTooSlow={() => setLive3D(false)} />
            </Suspense>
            <Pins />
            <ColumnNames />
          </IfItFails>
        ) : null}
      </div>
      <div className="stage-room" ref={room}>
        {live3D ? (
          <>
            <Finder />
            <Caption />
          </>
        ) : (
          <DrawnMap />
        )}
      </div>
      {children}
    </div>
  );
}

/** A camera's frame around the jaw while it shows how to stand. The page says the same in words. */
function Finder() {
  return (
    <div className="finder" aria-hidden="true">
      <i />
      <i />
      <i />
      <i />
      <p>
        <span>Like this</span>
        <span>Not like this</span>
      </p>
    </div>
  );
}

/** What's being done to the teeth, step by step. The page has the same words in its list. */
function Caption() {
  const fix = useStage((s) => (actOf(s) === "fix" ? s.fix : null));
  const step = useStage((s) => s.step);
  const words = fix && step !== null ? SHOWS[fix.code]?.steps[step]?.[1] : undefined;
  return (
    <p className="caption" aria-hidden="true">
      {words && (
        <span>
          <strong>{fix!.name}</strong>
          <span key={words}>{words}</span>
        </span>
      )}
    </p>
  );
}

/** The stage for computers without a graphics card. */
function DrawnMap() {
  const stage = useStage();
  const { picked, hinted } = stage;
  const act = actOf(stage);
  return (
    <MouthMap
      marks={act === "map" ? notesOf(stage) : []}
      circled={act === "fix" ? stage.fix?.teeth : act === "lost" ? [LOST] : []}
      picked={picked ?? hinted}
      onPick={(n) => pick(picked === n ? null : n)}
      label="Mouth map"
      className="size-full"
    />
  );
}
