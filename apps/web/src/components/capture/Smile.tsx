/** An open smile, seen from the front, on a 100 x 48 grid. */
export const SMILE =
  "M2 14C14 8 27 1 38 1c5 0 8 3 12 3s7-3 12-3c11 0 24 7 36 13-5 17-22 33-48 33S7 31 2 14Z";
const TEETH = "M12 15c12-3 25-4.500 38-4.5S76 12 88 15c-6 9-20 14-38 14S18 24 12 15Z";

/** The pen drawing on the photo panel. */
export function SmileDrawing({ className }: { className?: string }) {
  return (
    <svg viewBox="-3 -3 106 54" fill="none" stroke="currentColor" strokeWidth={2.6} strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
      <path d={SMILE} pathLength={1} className="draw" />
      <path d={TEETH} pathLength={1} className="draw" style={{ animationDelay: "0.35s" }} />
      {[27, 38.5, 50, 61.5, 73].map((x, i) => (
        <path key={x} d={`M${x} ${x === 50 ? 10.6 : 11 + Math.abs(x - 50) * 0.045}v${17.6 - Math.abs(x - 50) * 0.17}`} pathLength={1} className="draw" style={{ animationDelay: `${0.6 + i * 0.07}s` }} />
      ))}
    </svg>
  );
}
