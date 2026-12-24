import type { useBrushTimer } from "@/hooks/useBrushTimer";

const PARTS = ["Upper right", "Upper left", "Lower left", "Lower right"];

export function BrushTimer({ timer }: { timer: ReturnType<typeof useBrushTimer> }) {
  const { left, done = 0, start, stop } = timer;
  if (left === null)
    return (
      <button type="button" className="l-btn l-btn-cream" onClick={start}>
        Brush with me, 2:00
      </button>
    );
  if (left === 0)
    return (
      <p className="l-timer" role="status">
        <b>Done.</b> Spit. Don't rinse.
      </p>
    );
  return (
    <p className="l-timer">
      <b role="timer">
        {Math.floor(left / 60)}:{String(left % 60).padStart(2, "0")}
      </b>
      <span aria-live="polite">{PARTS[Math.floor(done * PARTS.length)]}</span>
      <button type="button" className="l-text-link" onClick={stop}>
        Stop
      </button>
    </p>
  );
}
