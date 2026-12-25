import type { ReactNode } from "react";
import type { Scan } from "@/lib/api";
import { SCORE_PARTS } from "@/lib/labels";
import type { Scores } from "@/lib/score";
import type { Note } from "@/stage/store";

type Part = (typeof SCORE_PARTS)[number]["key"];

/** The parts of the smile score, as bars. `why` says where a part's points went. */
export function ScoreParts({ scores, why }: { scores: Scores; why?: (part: Part) => ReactNode }) {
  return (
    <dl className="mt-8 space-y-5">
      {SCORE_PARTS.map(({ key, name }) => (
        <div key={key} className="grid grid-cols-[1fr_auto] items-baseline gap-x-4 gap-y-1.5">
          <dt className="font-bold tracking-[-0.02em]">{name}</dt>
          <dd className="text-xl font-bold tabular-nums">{scores[key]}</dd>
          <dd className="score-meter" aria-hidden="true">
            <i style={{ width: `${scores[key] * 10}%` }} />
          </dd>
          {why && <dd className="col-span-2 text-sm text-muted-foreground">{why(key)}</dd>}
        </div>
      ))}
    </dl>
  );
}

/** The smile score, and the note that each part lost its points to: the worst one, so that nothing counts twice. */
export function ScoreCard({ scan: { scores, deductions }, notes }: { scan: Scan; notes: Note[] }) {
  if (!scores) return null;
  const why = (part: Part) => {
    const worst = deductions.filter((d) => d.dimension === part).sort((a, b) => b.points - a.points)[0];
    // Not "fine": a photo doesn't show everything.
    return worst ? `Note ${worst.observation + 1}, ${notes[worst.observation].title.toLowerCase()}: ${worst.points} off` : "Nothing noticed";
  };
  return <ScoreParts scores={scores} why={why} />;
}
