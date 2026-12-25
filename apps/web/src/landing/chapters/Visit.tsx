import { useChapter } from "../scroll";
import { Gummy } from "@/components/Gummy";
import { Room } from "../ui/Room";
import { useStep } from "../ui/hooks";

/** A visit to the dentist: outside the mouth, inside it, and out again. */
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
            <Gummy lines={["In the chair,", "minus the", "nerves."]} className="l-h2" />
            <p className="l-lead">Look first. Worry less. Keep scrolling.</p>
          </div>
        </div>
        <div className="l-inside" data-show={step === 3 || undefined}>
          <p>
            What your
            <br />
            dentist sees.
          </p>
          <p>Mirror. Light. No needles.</p>
        </div>
      </div>
    </section>
  );
}
