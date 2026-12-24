import { useRef } from "react";
import { MUMBAI, rupees, type TreatmentId } from "../data/prices";
import { isTall, progressOf, useChapter } from "../scroll";
import { ceiling, platforms } from "../stage/shared";
import { Gummy } from "@/components/Gummy";
import { useStep, useTick } from "../ui/hooks";

interface Treatment {
  code: TreatmentId;
  title: string;
  badge: string;
  line: string;
  unit: string;
  facts: [string, string][];
}

// Only fixes for things the photo screening reports: "Photo spots" is each treatment's `addresses` in
// services/api/knowledge/catalog.yaml. Other facts come from knowledge/articles; the order is INVASIVENESS
// in agents/care_plan.py.
const TREATMENTS: Treatment[] = [
  {
    code: "BONDING",
    title: "Bonding",
    badge: "Gentlest",
    line: "Tooth-coloured resin. Shaped by hand.",
    unit: "a tooth",
    facts: [
      ["Photo spots", "Chips and small gaps"],
      ["Takes", "1 visit"],
      ["Lasts", "3 to 10 years"],
    ],
  },
  {
    code: "ALIGNERS",
    title: "Clear aligners",
    badge: "Slowest",
    line: "Clear trays. Small moves. Your own teeth.",
    unit: "a course",
    facts: [
      ["Photo spots", "Gaps and crowding"],
      ["Takes", "6 to 18 months"],
      ["Worn", "20 to 22 hours a day"],
    ],
  },
  {
    code: "VENEER",
    title: "Veneers",
    badge: "Can't be undone",
    line: "Thin porcelain. A whole new front.",
    unit: "a tooth",
    facts: [
      ["Photo spots", "Worn or stained fronts"],
      ["Takes", "2 to 3 visits"],
      ["Lasts", "10 to 15 years"],
    ],
  },
];

export function Treatments() {
  const ref = useChapter("treatments");
  const step = useStep("treatments", [0, 0.1, 0.2]);
  const track = useRef<HTMLOListElement>(null);

  // On narrow screens the cards sit side by side and slide past as you scroll.
  useTick(() => {
    const el = track.current;
    if (!el) return;
    const room = el.scrollWidth - el.clientWidth;
    const p = Math.min(1, Math.max(0, (progressOf("treatments") - 0.2) / 0.7));
    el.style.transform = room > 8 && isTall() ? `translateX(${-room * p}px)` : "";
  });

  return (
    <section ref={ref} id="treatments" className="l-chapter" style={{ height: "340vh" }} aria-label="Treatments">
      <div data-fade="pin" className="l-pin l-treatments">
        <div className="l-treatments-head" ref={(el) => void (ceiling.el = el)}>
          <Gummy lines={["Spotted in a photo.", "Fixed in a chair."]} className="l-h3" />
          <p className="l-lead">Gentlest first. Always.</p>
        </div>
        <ol className="l-cards" ref={track}>
          {TREATMENTS.map((t, i) => (
            <li key={t.code} className="l-card" data-in={step > i || undefined} data-ui ref={(el) => void (platforms[i] = el)}>
              <span className="l-badge">{t.badge}</span>
              <h3>{t.title}</h3>
              <p>{t.line}</p>
              <dl>
                {t.facts.map(([k, v]) => (
                  <div key={k}>
                    <dt>{k}</dt>
                    <dd>{v}</dd>
                  </div>
                ))}
              </dl>
              <p className="l-price">
                From {rupees(MUMBAI[t.code][0])} {t.unit} in Mumbai
              </p>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}
