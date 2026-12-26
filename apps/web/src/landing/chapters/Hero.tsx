import { Link } from "react-router-dom";
import { useChapter } from "../scroll";
import { useLanding } from "../store";
import { Gummy } from "@/components/Gummy";
import { ChapterLink } from "../ui/Nav";
import { Room } from "../ui/Room";

export function Hero() {
  const ref = useChapter("top");
  const ready = useLanding((s) => s.ready);
  return (
    <section ref={ref} id="top" className="l-hero" data-fade="">
      <Room id="top" />
      <div className="l-hero-copy">
        <Gummy as="h1" lines={["See your", "next smile."]} className="l-mega" />
        <p className="l-lead">
          Scan your smile. Try each treatment on your own teeth. Know the price before you sit in the chair.
        </p>
        <div className="l-actions">
          <Link to="/app/scan" className="l-btn">
            Try it yourself
          </Link>
          <ChapterLink id="scan" className="l-btn l-btn-soft">
            See how it works
          </ChapterLink>
        </div>
        <p className="l-fine">A screening. Not a diagnosis.</p>
      </div>
      <p className="l-hint" data-show={ready || undefined} aria-hidden="true">
        <svg viewBox="0 0 60 44" width="46" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round">
          <path d="M54 40C40 40 16 34 8 8" />
          <path d="M2 17 8 7l10 5" />
        </svg>
        Spin it. Tap a tooth. Sound on, it's a piano.
      </p>
    </section>
  );
}
