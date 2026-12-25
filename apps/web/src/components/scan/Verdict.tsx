import { Gummy } from "@/components/Gummy";
import type { Scan } from "@/lib/api";
import { DISCLAIMER, unstopped } from "@/lib/labels";
import { cn } from "@/lib/utils";
import { headline } from "./notes";
import { Ten } from "./Ten";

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
            <li key={reason}>{unstopped(reason)}</li>
          ))}
        </ul>
      )}
      {triage.level !== "retake" && findings.summary && <p className="part-lead">{unstopped(findings.summary)}</p>}
      {scan.scores && (
        <a href="#score" className="verdict-score">
          <span>
            <b>{scan.scores.overall}</b>
            <small>out of 10</small>
          </span>
          <Ten now={scan.scores.overall} />
        </a>
      )}
      <p className="mt-4 max-w-[58ch] text-sm text-muted-foreground">{DISCLAIMER}</p>
    </header>
  );
}
