import { useEffect, useMemo, useRef, useState } from "react";
import { Maximize2, RotateCcw } from "lucide-react";
import { toast } from "sonner";
import { ApiImage } from "@/components/ApiImage";
import { Grow } from "@/components/Grow";
import { Evidence } from "@/components/scan/Evidence";
import { NoteList } from "@/components/scan/NoteList";
import { toNotes } from "@/components/scan/notes";
import { fits } from "@/components/solutions/options";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { useKeys } from "@/hooks/useKeys";
import { play } from "@/jaw/sound";
import { api, ApiError, EXAMPLE, type Clinic, type Scan, type Treatment } from "@/lib/api";
import { formatDate, unstopped } from "@/lib/labels";
import { reducedMotion } from "@/lib/motion";
import { scene, setStage } from "@/stage/store";
import { DraftEditor } from "./DraftEditor";
import { isEdited, menuFor, money, MOST, totalOf } from "./edit";
import { Stamp, type Answer } from "./Stamp";

/** How long a key has to be held before the stamp lands, how long it lies there, and how long the paper takes to leave. */
const TIMES = { hold: 650, look: 1100, leave: 450 };
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));

/** What each step of the agent did (services/api/src/smileos/agents/care_plan.py). */
const DID: Record<string, string> = {
  gate: "Rules checked for red flags",
  retrieve: "The library was searched",
  draft: EXAMPLE ? "We wrote a draft, where an AI would" : "AI wrote a draft",
  validate: "Rules checked the draft",
  escalate: "Rules asked for a visit, without AI",
  estimate: "Priced from your sheet",
};

/** One patient's photo, notes and drafted plan on a sheet of paper. It stays until it's stamped. */
export function Case({ scan, clinic, treatments, onBusy, onDone }: {
  scan: Scan;
  clinic: Clinic;
  treatments: Treatment[];
  /** True while the stamp comes down, so that nothing changes under it. */
  onBusy: (busy: boolean) => void;
  onDone: () => void;
}) {
  const plan = scan.plan!;
  const original = plan.draft!;
  const observations = scan.findings.observations ?? [];
  const notes = useMemo(() => toNotes(scan.findings), [scan.findings]);
  const [draft, setDraft] = useState(original);
  const [words, setWords] = useState("");
  const [stamp, setStamp] = useState<{ answer: Answer; down: boolean } | null>(null);
  const [leaving, setLeaving] = useState(false);
  const field = useRef<HTMLDivElement>(null);
  const hold = useRef(0);
  const edited = isEdited(draft, original);
  const photo = `/api/scans/${scan.id}/image/original`;
  const serious = scan.triage.level === "see_dentist";

  useEffect(() => {
    setStage({ act: notes.length ? "map" : "hello", notes, serious, picked: null, hinted: null });
    return () => window.clearTimeout(hold.current);
  }, [notes, serious]);

  // Nobody should get a plan back without knowing why.
  const sayWhy = () => {
    field.current!.querySelector("textarea")!.focus();
    toast("Write a line to the patient first, so they know why");
  };

  const land = async (answer: Answer) => {
    setStamp({ answer, down: true });
    onBusy(true);
    play.stamp();
    setStage({ act: answer === "approve" ? "smile" : "hello", picked: null, hinted: null });
    if (answer === "approve") scene.cheer();
    try {
      const looked = wait(reducedMotion() ? 300 : TIMES.look);
      await api.review(plan.id, { action: answer, notes: words.trim() || null, ...(answer === "approve" && edited && { draft }) });
      toast.success(answer === "approve" ? "Plan approved and shared with the patient" : "Plan sent back to the patient");
      await looked;
      setLeaving(true);
      await wait(reducedMotion() ? 0 : TIMES.leave);
      onDone();
    } catch (e) {
      setStamp(null);
      setStage({ act: notes.length ? "map" : "hello" });
      toast.error(e instanceof ApiError ? e.message : "That didn't arrive, please try again");
    }
    onBusy(false);
  };
  const answer = (a: Answer) => (stamp?.down ? undefined : a === "reject" && !words.trim() ? sayWhy() : land(a));

  const KEYS: Record<string, Answer> = { a: "approve", s: "reject" };
  useKeys({
    press: (key) => {
      const a = KEYS[key];
      if (!a || stamp) return;
      if (a === "reject" && !words.trim()) return window.setTimeout(sayWhy); // after the key itself, or it would be typed
      setStamp({ answer: a, down: false });
      hold.current = window.setTimeout(() => void land(a), TIMES.hold);
    },
    release: (key) => {
      if (!KEYS[key] || stamp?.down) return;
      window.clearTimeout(hold.current);
      setStamp(null);
    },
  });

  return (
    <article className="case" data-stamped={stamp?.down ? stamp.answer : undefined} data-leaving={leaving || undefined} inert={stamp?.down}>
      {serious && (
        <p role="alert" className="case-flag">
          {scan.triage.reasons.map(unstopped).join(". ")}
        </p>
      )}
      <div className="case-top">
        <Dialog>
          <DialogTrigger className="case-photo" aria-label="See the whole photo">
            <ApiImage path={photo} alt="The patient's photo" className="size-full" />
            <Maximize2 aria-hidden="true" />
          </DialogTrigger>
          <DialogContent className="w-auto max-w-[94vw] p-3">
            <DialogTitle className="sr-only">The patient's photo</DialogTitle>
            <ApiImage path={photo} alt="The patient's photo" className="max-h-[86svh] min-h-40 min-w-40 rounded-[1.4rem] !object-contain" />
          </DialogContent>
        </Dialog>
        <div className="min-w-0">
          <p className="mb-2.5 text-sm font-semibold text-muted-foreground">
            {formatDate(scan.created_at)}, {scan.findings.image_quality} photo
          </p>
          {notes.length > 0 ? <NoteList notes={notes} observations={observations} small /> : <p>Nothing stood out in this photo</p>}
        </div>
      </div>

      {/* The bar at the end sticks to the bottom of the window, but only once the draft is in sight. */}
      <section>
        <div className="case-title">
          <h2>{serious ? "The rules ask for a visit" : EXAMPLE ? "Our draft" : "The AI's draft"}</h2>
          {edited && (
            <button type="button" onClick={() => setDraft(original)}>
              <RotateCcw /> Undo your changes
            </button>
          )}
        </div>
        <DraftEditor
          draft={draft}
          original={original}
          treatments={treatments}
          menu={menuFor(scan, treatments)}
          currency={serious ? null : clinic.currency}
          onChange={setDraft}
          noteFor={(t) => notes.find((_, i) => t && fits(t, observations[i]))?.n ?? null}
        />

        <div className="case-words">
          <label>
            What the patient reads
            <Grow value={draft.patient_summary} maxLength={MOST.summary} onChange={(e) => setDraft({ ...draft, patient_summary: e.target.value })} />
          </label>
          <div ref={field}>
            <label>
              And a line from you
              <Grow value={words} maxLength={2000} placeholder="Optional when you approve" onChange={(e) => setWords(e.target.value)} />
            </label>
          </div>
        </div>

        <details className="made">
          <summary>How this draft was made</summary>
          <ol>
            {plan.path.map((step, i) => (
              <li key={i}>{DID[step] ?? step}</li>
            ))}
          </ol>
          <Evidence passages={plan.evidence} />
        </details>

        <div className="case-bar">
          <p aria-live="polite">
            <strong>{serious ? "No prices before the visit" : money(totalOf(draft.steps, treatments), clinic.currency)}</strong>
            <span>
              {draft.steps.length} {draft.steps.length === 1 ? "step" : "steps"}
              {edited && ", changed by you"}
            </span>
          </p>
          <Button variant="ghost" onClick={() => answer("reject")}>
            Send back
          </Button>
          <Button onClick={() => answer("approve")}>Approve</Button>
        </div>
      </section>
      {stamp && <Stamp {...stamp} by={`${clinic.name}, ${formatDate(new Date().toISOString())}`} />}
    </article>
  );
}
