import { useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { ApiError, EXAMPLE, streamPost, type Scan } from "@/lib/api";
import { live, scene } from "@/stage/store";

/** What the API is doing, in the order it does it, and how big the jaw's bubble is by then. */
export const STEPS = [
  ...(EXAMPLE ? [] : [{ key: "measuring", label: "Finding and measuring your teeth, on this device", gum: 0.12 } as const]),
  { key: "normalizing", label: EXAMPLE ? "Getting the photo ready" : "Taking off location data", gum: 0.3 },
  { key: "screening", label: EXAMPLE ? "Reading our notes, where an AI would look" : "A vision model looks at your teeth", gum: 0.55 },
  { key: "scoring", label: "Fixed rules work out the score", gum: 1.35 },
  { key: "preview", label: "Trying a brighter shade", gum: 1.45 },
  { key: "saving", label: EXAMPLE ? "Saving it in this browser" : "Saving it for you and your clinic", gum: 1.55 },
] as const;
export type Step = (typeof STEPS)[number]["key"] | "uploading" | "done";

/** Blows the bubble up step by step. The vision model takes by far the longest, so there it keeps growing slowly. */
function useGum(step: Step | null) {
  useEffect(() => {
    if (!step) return;
    const from = step === "uploading" ? 0.18 : step === "done" ? 2 : STEPS.find((s) => s.key === step)!.gum;
    const start = performance.now();
    const grow = () => {
      live.gum = from + (step === "screening" ? 0.75 * (1 - Math.exp((start - performance.now()) / 9_000)) : 0);
      scene.redraw();
    };
    grow();
    const timer = window.setInterval(grow, 200);
    return () => window.clearInterval(timer);
  }, [step]);
  useEffect(
    () => () => {
      live.gum = 0;
    },
    [],
  );
}

/** Has a photo looked at, and says how far that is. While `step` is set, show `Waiting`. */
export function useScreening() {
  const qc = useQueryClient();
  const [step, setStep] = useState<Step | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const request = useRef<AbortController | null>(null);
  useGum(step);
  useEffect(() => () => request.current?.abort(), []);

  /** The scan, once its bubble has burst. Nothing if it failed or was stopped. What to send may take a moment to get ready. */
  const screen = async (path: string, ready: () => Promise<FormData | object>): Promise<Scan | undefined> => {
    const abort = (request.current = new AbortController());
    setFailed(null);
    setStep(STEPS[0].key);
    window.scrollTo({ top: 0 });
    try {
      let scan: Scan | undefined;
      const body = await ready();
      if (abort.signal.aborted) return setStep(null) as undefined;
      setStep("uploading");
      await streamPost(
        path,
        body,
        (event, data) => {
          if (event === "stage") setStep((data as { stage: Step }).stage);
          if (event === "scan") scan = data as Scan;
        },
        abort.signal,
      );
      if (!scan) throw new Error("No result returned");
      qc.setQueryData(["scan", scan.id], scan);
      void qc.invalidateQueries({ queryKey: ["scans"] });
      setStep("done");
      await new Promise((r) => setTimeout(r, 750)); // time for the bubble to burst
      if (!abort.signal.aborted) return scan;
    } catch (e) {
      setStep(null);
      live.gum = 0;
      if (abort.signal.aborted) return;
      setFailed(e instanceof ApiError ? e.message : "Something went wrong on our side");
      if (e instanceof ApiError && e.code?.startsWith("ai_")) void qc.invalidateQueries({ queryKey: ["models"] }); // is the key still good?
    }
  };

  return { step, failed, screen, stop: () => request.current?.abort(), rest: () => setStep(null), forgive: () => setFailed(null) };
}
