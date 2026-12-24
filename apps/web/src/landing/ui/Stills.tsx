import { useRef } from "react";
import insideTall from "../assets/stills/inside-tall.webp";
import insideWide from "../assets/stills/inside-wide.webp";
import jawTall from "../assets/stills/jaw-tall.webp";
import jawWide from "../assets/stills/jaw-wide.webp";
import mapTall from "../assets/stills/map-tall.webp";
import mapWide from "../assets/stills/map-wide.webp";
import { progressOf } from "../scroll";
import { live, useLanding } from "../store";
import { useStep, useTick } from "./hooks";

const PICTURES = { jaw: [jawWide, jawTall], map: [mapWide, mapTall], inside: [insideWide, insideTall] };

/** Pictures of the 3D scene, for machines that can't draw it. `pnpm stills` makes them. */
export function Stills() {
  const chapter = useLanding((s) => s.chapter);
  const view = useLanding((s) => s.view);
  const inside = useStep("visit", [0.3, 0.8]) === 1;
  const box = useRef<HTMLDivElement>(null);
  // At the end the picture goes up into the space the footer leaves.
  useTick(() => {
    const p = progressOf("end");
    if (box.current) box.current.style.transform = p > 0 ? `translateY(${(p * -25).toFixed(2)}%) scale(${(1 - p * 0.5).toFixed(4)})` : "";
  });
  const showing =
    chapter === "scan" ? "map"
    : chapter === "visit" ? (inside ? "inside" : "jaw")
    : chapter === "top" || chapter === "end" || (chapter === "views" && view === "patient") ? "jaw"
    : null;
  return (
    <div ref={box} className="l-stills" aria-hidden="true">
      {Object.entries(PICTURES).map(([name, [wide, tall]]) => (
        <picture key={name} data-on={showing === name || undefined}>
          <source media="(max-aspect-ratio: 9/10)" srcSet={tall} />
          <img src={wide} alt="" />
        </picture>
      ))}
      {chapter === "views" && view === "clinic" && <FlatBars />}
    </div>
  );
}

/** The clinic's chart without the teeth on top. */
function FlatBars() {
  const box = useRef<HTMLDivElement>(null);
  useTick(() => {
    live.bars.forEach((v, i) => {
      const bar = box.current?.children[i] as HTMLElement | undefined;
      if (bar) bar.style.height = `${(v * 100).toFixed(1)}%`;
    });
  });
  return (
    <div ref={box} className="l-flat-bars">
      {live.bars.map((_, i) => (
        <span key={i} />
      ))}
    </div>
  );
}
