import { useRef } from "react";
import { Link } from "react-router-dom";
import { ArrowUp } from "lucide-react";
import { Gummy } from "@/components/Gummy";
import { TeethRow } from "@/components/TeethRow";
import { progressOf, useChapter } from "../scroll";
import { live, SECTIONS, useLanding, viewAt } from "../store";
import { useTick } from "../ui/hooks";
import { ChapterLink } from "../ui/Nav";
import { Room } from "../ui/Room";
import { REPO } from "./Views";

/** "Say cheese", and then the footer comes up as the lower jaw and pushes the words together. */
export function End() {
  const ref = useChapter("end");
  const words = useRef<HTMLDivElement>(null);
  const foot = useRef<HTMLElement>(null);
  useTick(() => {
    if (!words.current || !foot.current) return;
    const p = progressOf("end");
    const away = p > 0.45;
    if (away !== useLanding.getState().away) useLanding.getState().set({ away });
    // The words end up in the middle of what the footer leaves free, smaller if they have to be.
    const free = live.vh - foot.current.offsetHeight;
    const { offsetTop, offsetHeight, style } = words.current;
    const fit = Math.min(1, (free * 0.86) / offsetHeight);
    style.transform = p > 0 ? `translateY(${(p * (free / 2 - offsetTop - offsetHeight / 2)).toFixed(1)}px) scale(${(1 - p * (1 - fit)).toFixed(4)})` : "";
    style.opacity = p > 0 && fit < 0.5 ? (1 - p).toFixed(3) : ""; // a phone on its side has no room for them
  });

  return (
    <section ref={ref} id="end" className="l-chapter l-end" aria-label="Get started">
      <div className="l-go" data-at="0">
        <Room id="end" />
        <div ref={words} className="l-go-words">
          <Gummy lines={["Your turn.", "Say cheese."]} className="l-mega" />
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
      </div>
      <footer ref={foot} className="l-below" data-at="1">
        <TeethRow jaw="lower" />
        <div className="l-foot">
          <div className="l-foot-brand">
            <ChapterLink id="top" className="brand">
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
    </section>
  );
}
