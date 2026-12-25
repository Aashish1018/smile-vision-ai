import { useEffect } from "react";
import { Link } from "react-router-dom";
import { Gummy } from "@/components/Gummy";
import { Button } from "@/components/ui/button";
import type { Scan } from "@/lib/api";
import { unstopped } from "@/lib/labels";
import { setStage } from "@/stage/store";

/** Something hurts, bleeds or doesn't heal: nothing to try on, no prices, only how to get seen. */
export function DentistFirst({ scan, onBack }: { scan?: Scan; onBack?: () => void }) {
  useEffect(() => {
    setStage({ act: "hello", serious: true });
    return () => setStage({ serious: false });
  }, []);
  return (
    <div className="steady">
      <Gummy as="h1" lines={["See a dentist first,", "looks can wait"]} className="verdict" />
      {scan && (
        <p role="alert" className="mt-7 rounded-3xl bg-primary p-5 text-lg font-semibold leading-snug text-primary-foreground">
          {unstopped(scan.triage.reasons[0])}
        </p>
      )}
      <ul className="mt-7 grid gap-4 text-lg leading-snug">
        <li>Book a check-up, and say what you noticed, where it is and since when</li>
        <li>A sore, a patch or a lump that lasts more than two weeks should always be looked at, and most turn out to be harmless</li>
        <li className="font-semibold">
          Go to a hospital's emergency department if swelling reaches your eye or neck, or makes it hard to breathe, swallow or speak
        </li>
      </ul>
      <div className="mt-8 flex flex-wrap gap-3">
        {scan && (
          <Button asChild size="lg">
            <Link to={`/app/scans/${scan.id}`}>See what was noticed</Link>
          </Button>
        )}
        {onBack && (
          <Button size="lg" variant="secondary" onClick={onBack}>
            Go back
          </Button>
        )}
      </div>
    </div>
  );
}
