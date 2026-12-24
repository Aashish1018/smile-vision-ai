import { useRef, type CSSProperties } from "react";
import { play } from "@/jaw/sound";

/** Real crown widths and heights, from the middle of the mouth to the wisdom tooth. */
const HALF: [width: number, height: number][] = [[8.8, 1], [6.9, 0.9], [7.7, 0.97], [7.1, 0.86], [6.9, 0.83], [10.3, 0.8], [9.6, 0.77], [9, 0.74]];
const ROW = [...[...HALF].reverse(), ...HALF];

/**
 * Sixteen squared-off teeth across the page. They're also piano keys, and get polished one by one
 * while the brushing timer runs: along the top from the left, then back along the bottom.
 */
export function TeethRow({ jaw, done }: { jaw: "upper" | "lower"; done?: number }) {
  const row = useRef<HTMLDivElement>(null);
  const at = done === undefined ? -1 : done * 32;
  const press = (i: number) => {
    play.piano((jaw === "upper" ? 12 : 0) + i);
    const el = row.current?.children[i];
    const push = jaw === "upper" ? 9 : -9;
    el?.animate([{ translate: "0 0" }, { translate: `0 ${push}px` }, { translate: `0 ${-push / 3}px` }, { translate: "0 0" }], { duration: 420, easing: "ease-out" });
  };
  return (
    <div ref={row} className="l-teeth" data-jaw={jaw} data-brushing={done !== undefined && done < 1 ? "" : undefined} data-ui aria-hidden="true">
      {ROW.map(([w, h], i) => {
        const turn = jaw === "upper" ? i : 31 - i;
        const state = at < 0 ? undefined : turn < Math.floor(at) || at >= 32 ? "clean" : turn === Math.floor(at) ? "now" : "todo";
        return <span key={i} data-state={state} style={{ "--w": w, "--h": h } as CSSProperties} onPointerDown={() => press(i)} />;
      })}
    </div>
  );
}
