import type { Observation } from "@/lib/api";
import { unstopped } from "@/lib/labels";
import { cn } from "@/lib/utils";
import { pick, setStage, useStage, type Note } from "@/stage/store";

const sentence = (words: string) => words.charAt(0).toUpperCase() + words.slice(1);

/** The numbered notes. Point at one and it lights up on the jaw; press it and the jaw turns to show you the tooth. */
export function NoteList({ notes, observations, small }: { notes: Note[]; observations: Observation[]; small?: boolean }) {
  const picked = useStage((s) => s.picked);
  return (
    <ol className={small ? "notes-small space-y-2" : "space-y-2.5"}>
      {notes.map((note, i) => {
        const o = observations[i];
        const on = picked === note.n;
        const onMap = note.teeth.length > 0;
        return (
          <li key={note.n}>
            <button
              type="button"
              disabled={!onMap}
              aria-pressed={onMap ? on : undefined}
              onClick={() => pick(on ? null : note.n)}
              onPointerEnter={(e) => e.pointerType === "mouse" && onMap && setStage({ hinted: note.n })}
              onPointerLeave={() => setStage({ hinted: null })}
              className={cn("note", on && "note-on")}
            >
              <span className="note-n" data-off={!onMap || undefined}>
                {note.n}
              </span>
              <span className="min-w-0">
                <strong className="block text-xl font-bold leading-tight tracking-[-0.025em]">{note.title}</strong>
                <span className="note-soft block text-sm">
                  {[sentence(o.location), o.severity, !onMap && "not on the tooth map", small && note.sure].filter(Boolean).join(", ")}
                </span>
                <span className="mt-1.5 block max-w-[52ch]">{unstopped(o.evidence)}</span>
              </span>
              {!small && (
                <span className="note-sure" aria-label={note.sure}>
                  {o.measured ? (
                    <span className="note-ruler" />
                  ) : (
                    <span className="note-meter">
                      <i style={{ width: `${o.confidence * 100}%` }} />
                    </span>
                  )}
                  {note.sure}
                </span>
              )}
            </button>
          </li>
        );
      })}
    </ol>
  );
}
