import { useChapter } from "../scroll";
import { Gummy } from "@/components/Gummy";
import { Room } from "../ui/Room";
import { useStep } from "../ui/hooks";

/** What a photo can sort out before a visit, and what still needs the dentist: behind the teeth, with a mirror. */
export function Visit() {
  const ref = useChapter("visit");
  // 0 not here yet, 1 outside, 2 flying in, 3 inside, 4 flying out
  const step = useStep("visit", [0, 0.157, 0.412, 0.726]);
  return (
    <section ref={ref} id="visit" className="l-chapter" style={{ height: "480vh" }} aria-label="Look inside">
      <div data-fade="pin" className="l-pin l-visit">
        <div className="l-split" data-show={step <= 1 || undefined}>
          <Room id="visit" />
          <div className="l-copy">
            <Gummy lines={["Small stuff,", "sorted before", "the chair."]} className="l-h2" />
            <p className="l-lead">A stain, a chip, a small gap: a smile scan sorts those from home. Your dentist gets the time for what a photo can't see.</p>
          </div>
        </div>
        <div className="l-inside" data-show={step === 3 || undefined}>
          <p>
            Where photos
            <br />
            can't reach.
          </p>
          <p>Behind the teeth it takes a dentist. That's what the visit is for.</p>
        </div>
      </div>
    </section>
  );
}
