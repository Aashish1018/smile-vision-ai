import { Gummy } from "@/components/Gummy";
import type { Scan } from "@/lib/api";
import { DISCLAIMER } from "@/lib/labels";
import { cn } from "@/lib/utils";
import { countNotes } from "./notes";

function headline({ triage, findings }: Scan): string[] {
  if (triage.level === "retake") return ["Let's try", "another photo."];
  if (triage.level === "see_dentist") return ["See a dentist first."];
  const notes = findings.observations?.length ?? 0;
  return notes ? ["Nothing urgent spotted.", countNotes(notes)] : ["Nothing stood out.", "Keep brushing."];
}

/** The answer first: what the screening makes of this photo, decided by rules and not by the model. */
export function Verdict({ scan }: { scan: Scan }) {
  const { triage, findings } = scan;
  return (
    <header>
      <Gummy as="h1" lines={headline(scan)} className="verdict" />
      {triage.reasons.length > 0 && (
        <ul
          role="alert"
          className={cn(
            "mt-7 space-y-2 rounded-3xl p-5 text-lg font-semibold leading-snug",
            triage.level === "see_dentist" ? "bg-primary text-primary-foreground" : "bg-secondary",
          )}
        >
          {triage.reasons.map((reason) => (
            <li key={reason}>{reason}</li>
          ))}
        </ul>
      )}
      {triage.level !== "retake" && <p className="part-lead">{findings.summary}</p>}
      <p className="mt-4 max-w-[58ch] text-sm text-muted-foreground">{DISCLAIMER}</p>
    </header>
  );
}
