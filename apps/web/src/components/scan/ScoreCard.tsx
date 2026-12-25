import type { ReactNode } from "react";
import type { Scan } from "@/lib/api";
import { SCORE_PARTS } from "@/lib/labels";
import { shares } from "@/lib/shares";
import type { Note } from "@/stage/store";

type Scores = NonNullable<Scan["scores"]>;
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
            <i style={{ width: `${scores[key]}%` }} />
          </dd>
          {why && <dd className="col-span-2 text-sm text-muted-foreground">{why(key)}</dd>}
        </div>
      ))}
    </dl>
  );
}

/** The smile score, and which note took which points. Both come from the same rule in the API (`vision/scoring.py`). */
export function ScoreCard({ scan: { scores, deductions }, notes }: { scan: Scan; notes: Note[] }) {
  if (!scores) return null;
  const why = (part: Part) => {
    const taken = deductions.filter((d) => d.dimension === part);
    const points = shares(taken.map((d) => d.points), 100 - scores[part]);
    if (!taken.length) return "Full marks";
    return taken.map((d, i) => (
      <span key={i} className="block">{`Note ${d.observation + 1}, ${notes[d.observation].title.toLowerCase()}: ${points[i]} off`}</span>
    ));
  };
  return <ScoreParts scores={scores} why={why} />;
}
