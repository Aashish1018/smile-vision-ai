import { useEffect } from "react";
import { Gummy } from "@/components/Gummy";
import { Button } from "@/components/ui/button";
import { EXAMPLE } from "@/lib/api";
import { setStage } from "@/stage/store";
import { STEPS, type Step } from "./screening";
import "./capture.css";

/** While the API works, the jaw blows bubble gum. When the result is there, it bursts. */
export function Waiting({ step, onStop }: { step: Step; onStop: () => void }) {
  useEffect(() => setStage({ act: "blow" }), []);
  const at = step === "done" ? STEPS.length : STEPS.findIndex((s) => s.key === step);
  return (
    <div className="steady">
      <Gummy as="h1" lines={[step === "done" ? "Pop!" : "Hold that smile"]} className="verdict" key={String(step === "done")} />
      <ol className="checks mt-8" aria-live="polite">
        {STEPS.map((s, i) => (
          <li key={s.key} data-done={i < at || undefined} data-now={i === at || undefined} aria-current={i === at ? "step" : undefined}>
            <i aria-hidden="true" />
            {s.label}
          </li>
        ))}
      </ol>
      <p className="mt-8 max-w-[44ch] text-sm text-muted-foreground">
        {EXAMPLE ? "A recording, played back about as fast as a big model works" : "A few seconds with a big model, up to a minute on a small computer"}
      </p>
      <Button variant="secondary" className="mt-5" onClick={onStop} disabled={step === "done"}>
        Stop
      </Button>
    </div>
  );
}
