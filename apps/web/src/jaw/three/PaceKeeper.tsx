import { useRef } from "react";
import { useFrame } from "@react-three/fiber";
import { keepPace, LEVELS, newPace } from "./pace";

interface PaceKeeperProps {
  sharpest: number;
  onChange: (dpr: number) => void;
  giveUp: () => void;
  /** True while the scene draws slowly on purpose, which says nothing about the machine. */
  resting?: () => boolean;
}

/** Measures the frame rate and keeps the page smooth; see `keepPace`. */
export function PaceKeeper({ sharpest, onChange, giveUp, resting }: PaceKeeperProps) {
  const pace = useRef(newPace());
  const count = useRef({ time: 0, frames: 0, seconds: 0 });

  useFrame((state, dt) => {
    const c = count.current;
    if (dt > 0.5 || resting?.()) return void (c.time = c.frames = 0); // or a hidden tab, or the scene still loading
    c.time += dt;
    c.frames++;
    if (c.time < 1) return;
    const fps = c.frames / c.time;
    c.time = c.frames = 0;
    if (++c.seconds < 3) return; // shaders are still being compiled

    const { level } = pace.current;
    if (!keepPace(pace.current, fps)) return giveUp();
    if (pace.current.level === level) return;
    const dpr = sharpest * LEVELS[pace.current.level];
    state.setDpr(dpr); // at once, so this very frame is drawn at the new size
    onChange(dpr);
  });
  return null;
}
