import { useMemo, useRef } from "react";
import { Link } from "react-router-dom";
import { ArrowUp } from "lucide-react";
import { reducedMotion } from "@/lib/motion";
import { progressOf, useChapter } from "../scroll";
import { play } from "@/jaw/sound";
import { SECTIONS, useLanding, viewAt } from "../store";
import { BrushTimer } from "../ui/BrushTimer";
import { Gummy } from "@/components/Gummy";
import { Room } from "../ui/Room";
import { ChapterLink } from "../ui/Nav";
import { TeethRow } from "../ui/TeethRow";
import { useTick } from "../ui/hooks";
import { useBrushTimer } from "@/hooks/useBrushTimer";
import { REPO } from "./Views";

const smooth = (t: number) => {
  const k = Math.min(1, Math.max(0, t));
  return k * k * (3 - 2 * k);
};

/** The page is one last open mouth: an upper jaw above, the footer as the lower jaw. Scrolling bites it shut. */
export function End() {
  const ref = useChapter("end");
  const pin = useRef<HTMLDivElement>(null);
  const go = useRef<HTMLDivElement>(null);
  const above = useRef<HTMLDivElement>(null);
  const below = useRef<HTMLElement>(null);
  const shut = useRef(false);
  const timer = useBrushTimer();
  const calm = useMemo(reducedMotion, []);

  useTick(() => {
    if (!pin.current || !go.current || !above.current || !below.current) return;
    const p = progressOf("end");
    const k = calm ? Math.round(smooth((p - 0.3) / 0.4)) : smooth((p - 0.16) / 0.68) ** 1.25;
    above.current.style.transform = `translateY(${((k - 1) * 104).toFixed(2)}%)`;
    // The lower teeth already peek over the bottom edge while the mouth is open.
    below.current.style.transform = `translateY(calc(${(1 - k).toFixed(4)} * (100% - var(--row) * 0.7)))`;
    // The words are swallowed, and the back of the mouth goes dark.
    const gulp = smooth((k - 0.45) / 0.35);
    go.current.style.opacity = (1 - gulp).toFixed(3);
    go.current.style.visibility = gulp === 1 ? "hidden" : "visible";
    pin.current.style.backgroundColor = `rgb(${150 - 76 * gulp} ${26 - 10 * gulp} ${44 - 16 * gulp} / ${smooth((k - 0.3) / 0.6).toFixed(3)})`;
    // The menu steps aside for the bite; the footer has the same links.
    const biting = k > 0.12;
    if (biting !== useLanding.getState().biting) useLanding.getState().set({ biting });
    const closed = k >= 0.999;
    if (closed && !shut.current) {
      play.chomp();
      if (!calm) pin.current.animate([{ translate: "0 0" }, { translate: "0 7px" }, { translate: "0 -4px" }, { translate: "0 0" }], { duration: 260, easing: "ease-out" });
    }
    shut.current = closed;
  });

  return (
    <section ref={ref} id="end" className="l-chapter" style={{ height: "290vh" }} aria-label="Get started">
      <div ref={pin} className="l-pin l-end">
        <div ref={go} className="l-go" data-at="0">
          <Room id="end" />
          <Gummy lines={["Go on.", "Open wide."]} className="l-mega" />
          <p className="l-lead">One photo. That's all it takes.</p>
          <div className="l-actions">
            <Link to="/app/scan" className="l-btn">
              Try a screening
            </Link>
            <Link to="/clinic" className="l-btn l-btn-soft">
              I run a clinic
            </Link>
          </div>
        </div>
        <div className="l-mouth" data-at="1">
          <div ref={above} className="l-above">
            <div className="l-bye">
              <p>
                That's all, folks. <br />
                Go brush.
              </p>
              <BrushTimer timer={timer} />
            </div>
            <TeethRow jaw="upper" done={timer.done} />
          </div>
          <footer ref={below} className="l-below">
            <TeethRow jaw="lower" done={timer.done} />
            <div className="l-foot">
              <div className="l-foot-brand">
                <ChapterLink id="top" className="l-brand">
                  SmileOS
                </ChapterLink>
                <p>One photo. Honest answers.</p>
              </div>
              <nav aria-label="Footer">
                <div>
                  <h2>Product</h2>
                  {SECTIONS.filter((i) => i.id !== "views").map((i) => (
                    <ChapterLink key={i.id} id={i.id}>
                      {i.label}
                    </ChapterLink>
                  ))}
                </div>
                <div>
                  <h2>Patients</h2>
                  <Link to="/app/scan">New screening</Link>
                  <Link to="/app">My scans</Link>
                  <ChapterLink id="views" at={viewAt("patient")}>
                    Your plan
                  </ChapterLink>
                </div>
                <div>
                  <h2>Clinics</h2>
                  <Link to="/clinic">Review queue</Link>
                  <Link to="/clinic/metrics">AI metrics</Link>
                  <ChapterLink id="views" at={viewAt("clinic")}>
                    Do the sums
                  </ChapterLink>
                </div>
                <div>
                  <h2>Engineering</h2>
                  <ChapterLink id="views" at={viewAt("engineer")}>
                    How it's built
                  </ChapterLink>
                  <a href={`${REPO}/tree/main/docs/adr`} target="_blank" rel="noreferrer">
                    Design decisions
                  </a>
                  <a href={REPO} target="_blank" rel="noreferrer">
                    Source code
                  </a>
                </div>
              </nav>
            </div>
            <div className="l-foot-bar">
              <span>© 2026 SmileOS</span>
              <span>A screening. Never a diagnosis.</span>
              <span>Demo clinics. Mumbai prices.</span>
              <ChapterLink id="top">
                Back to top <ArrowUp size={15} aria-hidden="true" />
              </ChapterLink>
            </div>
          </footer>
        </div>
      </div>
    </section>
  );
}
