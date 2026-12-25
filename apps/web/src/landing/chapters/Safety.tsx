import { useChapter } from "../scroll";

/** The one section with no jokes and no movement. Follows mouth-cancer-warning-signs.md and vision/triage.py. */
export function Safety() {
  const ref = useChapter("safety");
  return (
    <section ref={ref} id="safety" className="l-chapter" style={{ height: "200vh" }} aria-label="Safety">
      <div data-fade="pin" data-slide="" className="l-pin l-safety">
        <div>
          <h2 className="l-h2">When it's serious, we stop.</h2>
          <p className="l-lead">No upsell. No guesswork. Straight to a dentist.</p>
        </div>
        <div className="l-signs">
          <h3>Two weeks and still there? Get it checked.</h3>
          <ul>
            <li>A sore that won't heal</li>
            <li>A red or white patch</li>
            <li>A lump in the mouth or neck</li>
            <li>Bleeding, numbness, trouble swallowing</li>
          </ul>
          <p>Usually harmless. Always worth a look.</p>
          <p className="l-plain">No photo or AI can rule out cancer.</p>
        </div>
      </div>
    </section>
  );
}
