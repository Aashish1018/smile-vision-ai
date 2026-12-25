import { useEffect, useRef, useState, type PointerEvent } from "react";
import { ZoomIn, ZoomOut } from "lucide-react";
import { reducedMotion } from "@/lib/motion";
import { OnStage } from "@/stage/OnStage";
import type { Opening, Person } from "./person";
import { lookOf, type Way } from "./way";

const NAMES = ["Today", "Cleaned", "Straight", "Whiter"];
const LAST = NAMES.length - 1;
/** Held for longer than this, in milliseconds, a press asks for today. Shorter, it asks to come closer. */
const HOLD = 180;

/** Which part of the photo is shown: what's in the middle, and how many of the screen's pixels one of its own takes. */
interface View {
  x: number;
  y: number;
  scale: number;
}

/** The whole photo, or as much of it as fits. */
const whole = ({ photo }: Person, w: number, h: number): View => ({
  x: photo.width / 2,
  y: photo.height / 2,
  scale: Math.max(w / photo.width, h / photo.height),
});

/** The mouth, taking up this share of the width, and never more room than there is photo. */
function around({ photo, mouth }: Person, w: number, h: number, share: number): View {
  const scale = Math.max(w / photo.width, h / photo.height, (w * share) / mouth.w);
  const within = (v: number, half: number, size: number) => Math.min(size - half, Math.max(half, v));
  return {
    x: within(mouth.x + mouth.w / 2, w / scale / 2, photo.width),
    y: within(mouth.y + mouth.h / 2, h / scale / 2, photo.height),
    scale,
  };
}

const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const between = (a: View, b: View, t: number): View => ({ x: mix(a.x, b.x, t), y: mix(a.y, b.y, t), scale: a.scale * (b.scale / a.scale) ** t });
const smooth = (t: number) => t * t * (3 - 2 * t);

/** The mouth as it is this far along: the picture before, and over it as much of the next one as it takes. */
function drawMouth(paint: CanvasRenderingContext2D, { frames, mouth: { x, y, w, h } }: Person, at: number) {
  const next = Math.max(1, frames.findIndex((f) => f.at >= at));
  const [a, b] = [frames[next - 1], frames[next]];
  paint.drawImage(a.image, x, y, w, h);
  paint.globalAlpha = Math.min(1, Math.max(0, (at - a.at) / (b.at - a.at)));
  paint.drawImage(b.image, x, y, w, h);
  paint.globalAlpha = 1;
}

/** What we found, drawn over the photo like a pen would. `done` is how much of it is there already. */
function drawLines(paint: CanvasRenderingContext2D, { lines }: Person, scale: number, done: number, strength: number) {
  paint.strokeStyle = `rgb(255 247 238 / ${strength})`;
  paint.lineWidth = 2 / scale;
  paint.lineCap = paint.lineJoin = "round";
  lines.forEach((line, i) => {
    const part = Math.min(1, Math.max(0, done * (lines.length + 3) - i * 1.1));
    const points = line.slice(0, Math.ceil(part * line.length));
    if (points.length < 2) return;
    paint.beginPath();
    points.forEach(([x, y], k) => (k ? paint.lineTo(x, y) : paint.moveTo(x, y)));
    paint.stroke();
  });
}

/**
 * A person's own smile, where the jaw usually is. It follows the page: as you scroll, their teeth change. Press and hold to see
 * today, tap to come closer.
 */
export function Mirror(props: { person: Person; way: Way }) {
  return (
    <OnStage>
      <Glass {...props} />
    </OnStage>
  );
}

function Glass({ person, way }: { person: Person; way: Way }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const slider = useRef<HTMLInputElement>(null);
  const [look, setLook] = useState(0);
  const [today, setToday] = useState(false);
  const [close, setClose] = useState(false);
  const wants = useRef({ today, close });
  wants.current = { today, close };
  const draw = useRef(() => {});

  useEffect(() => {
    const el = canvas.current!;
    const paint = el.getContext("2d")!;
    const calm = reducedMotion();
    const born = performance.now();
    let near = 0; // 0 is the face, 1 is as close as it gets
    let frame = 0;
    const paintIt = () => {
      frame = 0;
      const { clientWidth: w, clientHeight: h } = el;
      if (!w || !h) return;
      const sharp = Math.min(2, window.devicePixelRatio || 1);
      if (el.width !== Math.round(w * sharp) || el.height !== Math.round(h * sharp)) [el.width, el.height] = [Math.round(w * sharp), Math.round(h * sharp)];
      const age = calm ? 99 : (performance.now() - born) / 1000;
      const goal = wants.current.close ? 1 : 0;
      near = calm || Math.abs(goal - near) < 0.004 ? goal : near + (goal - near) * 0.16;
      const face = around(person, w, h, 0.5);
      const view = between(between(whole(person, w, h), face, smooth(Math.min(1, age / 1.1))), around(person, w, h, 0.94), near);
      const k = view.scale * sharp;
      paint.setTransform(k, 0, 0, k, el.width / 2 - view.x * k, el.height / 2 - view.y * k);
      paint.imageSmoothingQuality = "high";
      paint.drawImage(person.photo, 0, 0);
      drawMouth(paint, person, wants.current.today ? 0 : way.at);
      if (age < 3) drawLines(paint, person, view.scale, smooth(Math.min(1, Math.max(0, age - 0.7) / 1.1)), Math.min(1, 3 - age) * 0.95);
      if (age < 3 || near !== goal) ask();
    };
    const ask = () => {
      frame ||= requestAnimationFrame(paintIt);
    };
    draw.current = ask;
    way.moved = () => {
      setLook(lookOf(way.at));
      slider.current!.value = String(way.at);
      ask();
    };
    way.moved();
    const resized = new ResizeObserver(ask);
    resized.observe(el);
    return () => {
      cancelAnimationFrame(frame);
      resized.disconnect();
      way.moved = () => {};
    };
  }, [person, way]);
  useEffect(() => draw.current(), [today, close]);

  const pressed = useRef(0);
  const press = (e: PointerEvent) => {
    if (e.button !== 0) return;
    window.clearTimeout(pressed.current);
    pressed.current = window.setTimeout(() => {
      pressed.current = 0;
      setToday(true);
    }, HOLD);
  };
  const letGo = (tap: boolean) => {
    if (pressed.current && tap) setClose((c) => !c);
    window.clearTimeout(pressed.current);
    pressed.current = 0;
    setToday(false);
  };
  useEffect(() => () => window.clearTimeout(pressed.current), []);

  const shown = today ? 0 : look;
  return (
    <div className="mirror" data-ui>
      <canvas
        ref={canvas}
        role="img"
        aria-label={shown ? `Your photo, with your teeth ${["", "cleaned", "cleaned and straight", "cleaned, straight and whiter"][shown]}` : "Your photo, as it is today"}
        onPointerDown={press}
        onPointerUp={() => letGo(true)}
        onPointerCancel={() => letGo(false)}
        onPointerLeave={() => letGo(false)}
        onContextMenu={(e) => e.preventDefault()}
      />
      <p className="mirror-name">
        <strong key={shown}>{NAMES[shown]}</strong>
        {shown > 0 && <span>An example, not a prediction</span>}
      </p>
      <button type="button" className="mirror-zoom" aria-label="Closer" aria-pressed={close} onClick={() => setClose((c) => !c)}>
        {close ? <ZoomOut aria-hidden="true" /> : <ZoomIn aria-hidden="true" />}
      </button>
      {look > 0 && (
        <p className="mirror-tip" aria-hidden="true">
          Press and hold to see today
        </p>
      )}
      <div className="mirror-slide">
        <span aria-hidden="true">Today</span>
        <input
          ref={slider}
          type="range"
          min={0}
          max={LAST}
          step={0.01}
          defaultValue={0}
          aria-label="From today to ideal"
          aria-valuetext={NAMES[look]}
          onChange={(e) => way.go(Number(e.target.value))}
          onKeyDown={(e) => {
            const way_ = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[e.key];
            if (!way_) return;
            e.preventDefault();
            way.go(Math.min(LAST, Math.max(0, Math.round(way.at) + way_)));
          }}
        />
        <span aria-hidden="true">Ideal</span>
      </div>
    </div>
  );
}

/** The photo on its own, while we look for the smile in it. */
export function Looking(props: { photo: Opening }) {
  return (
    <OnStage>
      <Still {...props} />
    </OnStage>
  );
}

function Still({ photo }: { photo: Opening }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    let gone = false;
    void photo.then((picture) => {
      const el = canvas.current;
      if (gone || !el || !picture) return;
      [el.width, el.height] = [picture.width, picture.height];
      el.getContext("2d")!.drawImage(picture, 0, 0);
    });
    return () => {
      gone = true;
    };
  }, [photo]);
  return (
    <div className="mirror mirror-looking">
      <canvas ref={canvas} aria-hidden="true" />
    </div>
  );
}
