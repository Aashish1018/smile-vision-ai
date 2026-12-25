import { useRef, type CSSProperties } from "react";
import { play } from "@/jaw/sound";
import "./teeth.css";

/** Real crown widths and heights, from the middle of the mouth to the wisdom tooth. */
const HALF: [width: number, height: number][] = [[8.8, 1], [6.9, 0.9], [7.7, 0.97], [7.1, 0.86], [6.9, 0.83], [10.3, 0.8], [9.6, 0.77], [9, 0.74]];
const ROW = [...[...HALF].reverse(), ...HALF];

/** FDI number of a place in the row, from the left. */
const fdiAt = (jaw: "upper" | "lower", i: number) => (jaw === "upper" ? (i < 8 ? 18 - i : 13 + i) : i < 8 ? 48 - i : 23 + i);

/**
 * Sixteen squared-off teeth across the page, `--row` high. They're also piano keys. `dirt` says how much
 * plaque a tooth has, 1 to 0, and `now` which one is being brushed.
 */
export function TeethRow({ jaw, dirt, now }: { jaw: "upper" | "lower"; dirt?: (fdi: number) => number; now?: number }) {
  const row = useRef<HTMLDivElement>(null);
  const press = (i: number) => {
    play.piano((jaw === "upper" ? 12 : 0) + i);
    const el = row.current?.children[i];
    const push = jaw === "upper" ? 9 : -9;
    el?.animate([{ translate: "0 0" }, { translate: `0 ${push}px` }, { translate: `0 ${-push / 3}px` }, { translate: "0 0" }], { duration: 420, easing: "ease-out" });
  };
  return (
    <div ref={row} className="teeth" data-jaw={jaw} data-ui aria-hidden="true">
      {ROW.map(([w, h], i) => {
        const fdi = fdiAt(jaw, i);
        const style = { "--w": w, "--h": h, "--dirt": dirt?.(fdi) } as CSSProperties;
        return <span key={i} data-now={fdi === now || undefined} style={style} onPointerDown={() => press(i)} />;
      })}
    </div>
  );
}
