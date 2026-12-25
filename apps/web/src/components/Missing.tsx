import { useEffect, type ReactNode } from "react";
import { Gummy } from "@/components/Gummy";
import { Button } from "@/components/ui/button";
import { clearStage, setStage, useStage } from "@/stage/store";
import { useAct } from "@/stage/useAct";

/** Shown in place of something that isn't there. The jaw has lost something too, but that can be put back. */
export function Missing({ what, title, lead, children }: { what: "page" | "scan" | "link"; title: string[]; lead: string; children?: ReactNode }) {
  const found = useStage((s) => s.found);
  const top = useAct<HTMLDivElement>(found ? "smile" : "lost");
  useEffect(() => clearStage, []);
  // Tall enough to reach the middle of the screen, which is where the stage takes its cue from.
  return (
    <div ref={top} className="roomy min-h-[70svh]">
      <Gummy key={String(found)} as="h1" lines={found ? ["The tooth is back,", `the ${what} isn't`] : title} className="verdict" />
      <p className="part-lead">{lead}</p>
      <div className="mt-8 flex flex-wrap gap-2">
        <Button size="lg" onClick={() => setStage({ found: !found })}>
          {found ? "Knock it out again" : "Put the tooth back"}
        </Button>
        {children}
      </div>
    </div>
  );
}
