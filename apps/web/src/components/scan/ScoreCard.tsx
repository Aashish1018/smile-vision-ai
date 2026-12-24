import type { Scan } from "@/lib/api";
import { SCORE_PARTS } from "@/lib/labels";
import { shares } from "@/lib/shares";
import type { Note } from "@/stage/store";

/** The smile score, and which note took which points. Both come from the same rule in the API (`vision/scoring.py`). */
export function ScoreCard({ scan, notes }: { scan: Scan; notes: Note[] }) {
  const { scores, deductions } = scan;
  if (!scores) return null;
  return (
    <dl className="mt-8 space-y-5">
      {SCORE_PARTS.map(({ key, name }) => {
        const taken = deductions.filter((d) => d.dimension === key);
        const points = shares(taken.map((d) => d.points), 100 - scores[key]);
        return (
          <div key={key} className="grid grid-cols-[1fr_auto] items-baseline gap-x-4 gap-y-1.5">
            <dt className="font-bold tracking-[-0.02em]">{name}</dt>
            <dd className="text-xl font-bold tabular-nums">{scores[key]}</dd>
            <dd className="score-meter" aria-hidden="true">
              <i style={{ width: `${scores[key]}%` }} />
            </dd>
            <dd className="col-span-2 text-sm text-muted-foreground">
              {taken.length === 0
                ? "Full marks"
                : taken.map((d, i) => (
                    <span key={i} className="block">{`Note ${d.observation + 1}, ${notes[d.observation].title.toLowerCase()}: ${points[i]} off`}</span>
                  ))}
            </dd>
          </div>
        );
      })}
    </dl>
  );
}
