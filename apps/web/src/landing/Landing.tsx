import { Component, lazy, Suspense, useEffect, useState, type ReactNode } from "react";
import "./landing.css";
import { Compare } from "./chapters/Compare";
import { End } from "./chapters/End";
import { Hero } from "./chapters/Hero";
import { Safety } from "./chapters/Safety";
import { Scan } from "./chapters/Scan";
import { Treatments } from "./chapters/Treatments";
import { Views } from "./chapters/Views";
import { Visit } from "./chapters/Visit";
import { usePointer, useScrollEngine } from "./scroll";
import { useLanding } from "./store";
import { canDraw3D } from "./support";
import { Nav } from "./ui/Nav";
import { Stills } from "./ui/Stills";
import { ToothCard } from "./ui/ToothCard";
import { ToothNumbers } from "./ui/ToothNumbers";

// The 3D scene is a separate download, so the words are on screen before it arrives.
const Stage = lazy(() => import("./stage/Stage"));

const BARS = { light: "#f4a49f", dark: "#3a0f19", xray: "#0c1024" };

export function Landing() {
  const chapter = useLanding((s) => s.chapter);
  const view = useLanding((s) => s.view);
  const ready = useLanding((s) => s.ready);
  const [live3D, setLive3D] = useState(canDraw3D);
  useScrollEngine();
  usePointer();

  // The page paints its own background, so the browser's overscroll area should match it.
  useEffect(() => {
    document.documentElement.classList.add("landing-open");
    return () => {
      document.documentElement.classList.remove("landing-open", "on-tooth");
      useLanding.getState().set({ ready: false });
    };
  }, []);

  // Phone browsers paint their own bars in the page's colour.
  const tone = chapter === "safety" ? "dark" : chapter === "views" && view === "engineer" ? "xray" : "light";
  useEffect(() => {
    const bar = document.querySelector('meta[name="theme-color"]');
    const before = bar?.getAttribute("content") ?? "";
    bar?.setAttribute("content", BARS[tone]);
    return () => bar?.setAttribute("content", before);
  }, [tone]);

  return (
    <div className="landing" data-tone={tone} data-chapter={chapter} data-ready={ready || undefined} data-flat={!live3D || undefined}>
      {live3D ? (
        <IfItFails tell={() => setLive3D(false)}>
          <Suspense fallback={null}>
            <Stage onTooSlow={() => setLive3D(false)} />
          </Suspense>
        </IfItFails>
      ) : (
        <Stills />
      )}
      <Nav />
      <main>
        <Hero />
        <Scan />
        <Treatments />
        <Compare />
        <Visit />
        <Safety />
        <Views />
        <End />
      </main>
      <ToothCard />
      <ToothNumbers />
    </div>
  );
}

/** If the 3D scene breaks after all, the page carries on with pictures instead of going blank. */
class IfItFails extends Component<{ tell: () => void; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch() {
    this.props.tell();
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}
