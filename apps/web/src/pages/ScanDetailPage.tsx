import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Printer, ScanSearch, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { AnotherAi, WhereTo } from "@/components/capture/AiSettings";
import { useScreening } from "@/components/capture/screening";
import { measure } from "@/components/capture/teeth";
import { Waiting } from "@/components/capture/Waiting";
import { Missing } from "@/components/Missing";
import { PageError } from "@/components/PageError";
import { BeforeAfter } from "@/components/scan/BeforeAfter";
import { CarePlanCard } from "@/components/scan/CarePlanCard";
import { ChatPanel } from "@/components/scan/ChatPanel";
import { NoteList } from "@/components/scan/NoteList";
import { standing, toNotes } from "@/components/scan/notes";
import { ScoreCard } from "@/components/scan/ScoreCard";
import { ShareControl } from "@/components/scan/ShareControl";
import { Standing } from "@/components/scan/Standing";
import { Verdict } from "@/components/scan/Verdict";
import { WhatIf } from "@/components/scan/WhatIf";
import { Part } from "@/components/shell/Part";
import { Button } from "@/components/ui/button";
import {
  Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger,
} from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { useApiImage } from "@/hooks/useApiImage";
import { MouthMap } from "@/jaw/MouthMap";
import { aiReady, useAiChoice } from "@/lib/ai";
import { api, ApiError, EXAMPLE, fetchPhoto, type Scan } from "@/lib/api";
import { formatDate } from "@/lib/labels";
import { scoreWith, toColumns } from "@/lib/score";
import { clearStage, setStage, usePrint } from "@/stage/store";
import { useAct } from "@/stage/useAct";

export default function ScanDetailPage() {
  const { id = "" } = useParams();
  const { data: scan, error, refetch } = useQuery({ queryKey: ["scan", id], queryFn: () => api.scan(id) });
  const { step, failed, screen, stop, rest } = useScreening();
  // A photo from before the app could measure teeth is measured now.
  const measured = async () => (scan?.teeth ? {} : { teeth: await fetchPhoto(`/api/scans/${id}/image/original`).then(measure, () => null) });
  const lookAgain = async () => (await screen(`/api/scans/${id}/look`, measured)) && rest();

  if (error instanceof ApiError && [403, 404].includes(error.status))
    return (
      <Missing what="scan" title={["This scan", "isn't here"]} lead="It doesn't exist, or you don't have access to it">
        <Button asChild size="lg" variant="secondary">
          <Link to="/app">My scans</Link>
        </Button>
      </Missing>
    );
  if (error) return <PageError error={error} onRetry={refetch} />;
  if (!scan) return <Skeleton className="h-[60svh] rounded-[2rem]" />;
  if (step) return <Waiting step={step} onStop={stop} />;
  return <Results scan={scan} failed={failed} onLookAgain={lookAgain} />;
}

/** What came of a photo. `failed` is why it couldn't be looked at again. */
function Results({ scan, failed, onLookAgain }: { scan: Scan; failed: string | null; onLookAgain: () => void }) {
  const notes = useMemo(() => toNotes(scan.findings), [scan.findings]);
  const clinics = useQuery({ queryKey: ["clinics"], queryFn: api.clinics, staleTime: Infinity });
  const clinic = clinics.data?.find((c) => c.slug === scan.clinic)?.name;
  const looked = scan.model_meta.looked as { model: string } | null | undefined;
  const ready = aiReady(useAiChoice());
  const retake = scan.triage.level === "retake";
  const unseen = scan.triage.level === "unseen";
  const serious = scan.triage.level === "see_dentist";
  const before = useApiImage(`/api/scans/${scan.id}/image/original`);
  const after = useApiImage(scan.preview_available ? `/api/scans/${scan.id}/image/preview` : null);
  usePrint(before.url);
  const top = useAct<HTMLDivElement>(notes.length ? "map" : "hello");
  /** The treatments that you ticked, to see what they'd do to the score. */
  const [picked, setPicked] = useState<string[]>([]);
  const helps = scan.scores !== null && scan.deductions.some((d) => Object.keys(d.after).length > 0);

  useEffect(() => {
    setStage({ notes, serious });
    return clearStage;
  }, [notes, serious]);
  useEffect(() => setStage({ columns: scan.scores ? toColumns(scoreWith(scan.deductions, picked)) : [] }), [scan, picked]);

  return (
    <>
      <div ref={top} className={notes.length ? undefined : "steady"}>
        <p className="mb-6 text-sm font-semibold text-muted-foreground">
          {formatDate(scan.created_at)}
          {clinic && `, ${clinic}`}
          {looked && `, looked at by ${looked.model}`}
        </p>
        <Verdict scan={scan} />
        {retake && (
          <Button asChild size="lg" className="mt-8">
            <Link to="/app/scan">Take another photo</Link>
          </Button>
        )}
        {unseen && (
          <>
            <Button size="lg" className="mt-8" onClick={onLookAgain} disabled={!ready}>
              Look again
            </Button>
            <div className="mt-3 max-w-[44ch] text-sm text-muted-foreground">
              <span role={failed ? "alert" : undefined}>{failed ?? "Your photo is saved, so there's no need for a new one"}</span>
              <WhereTo />
            </div>
            <AnotherAi className="mt-6" />
          </>
        )}
        {notes.length > 0 && (
          <section className="mt-12">
            <h2 className="mb-4 text-2xl font-bold">{unseen ? "What we measured without it" : "What the screening noticed"}</h2>
            <NoteList notes={notes} observations={scan.findings.observations ?? []} />
            <MouthMap marks={notes} label="Mouth map with the numbered notes" className="mx-auto hidden h-[11cm] print:block" />
          </section>
        )}
      </div>

      {standing(scan) && !serious && (
        <Part
          id="teeth"
          act={notes.length ? "map" : "hello"}
          title={[`${scan.teeth!.teeth.length} teeth`, "in sight"]}
          lead={
            scan.teeth!.rows.length
              ? "We laid a regular row of teeth over yours and measured the difference, on your own device. The marked ones are out of line"
              : "We can only measure how they stand in a photo from straight ahead"
          }
        >
          <div className="mt-8">
            <Standing scan={scan} photo={before} />
          </div>
        </Part>
      )}

      {scan.scores && (
        <Part
          id="score"
          act="chart"
          title={[`${scan.scores.overall} out of 10`]}
          lead="10 means that nobody would notice a thing. Each part loses the points of its worst note, and the whole loses them all. It's about looks, not a clinical measurement"
        >
          <ScoreCard scan={scan} notes={notes} />
        </Part>
      )}
      {helps && (
        <Part
          id="whatif"
          act="chart"
          title={["What would lift it"]}
          lead="Tick what you'd have done, and watch the score and the price add up. An example, not a prediction of your result"
        >
          <WhatIf scan={scan} picked={picked} onPick={setPicked} />
        </Part>
      )}

      <Part
        id="photo"
        act={scan.preview_available ? "smile" : "hello"}
        title={scan.preview_available ? ["A shade brighter"] : ["Your photo"]}
        lead={
          scan.preview_available
            ? "Drag the line and only the teeth change, as a preview and not a promise"
            : serious
              ? "No whitening preview, because something in this photo should be looked at in person first"
              : !retake && !unseen && "No whitening preview, because the teeth couldn't be separated cleanly and we don't guess"
        }
      >
        <div className="mt-8">
          <BeforeAfter before={before} after={after} />
        </div>
      </Part>

      {!retake && !unseen && <PlanPart scan={scan} />}

      <Part
        id="ask"
        act="talk"
        title={[EXAMPLE ? "Ask away" : "Ask anything"]}
        lead={
          EXAMPLE
            ? "There's no AI online to read a question of your own. These come with a passage from our cited dental library, word for word"
            : "Answers come only from our cited dental library. Personal details are removed before anything reaches the model"
        }
      >
        <div className="mt-8">
          <ChatPanel scanId={scan.id} serious={serious} />
        </div>
      </Part>

      {scan.preview_available && (
        <Part
          id="share"
          act={scan.share_token ? "print" : "hello"}
          title={["Show someone"]}
          lead={
            EXAMPLE
              ? "A link with the two photos and the score, without the notes. Online, it only opens in this browser"
              : "A public link with your two photos and the score, without the notes or your details. Switch it off any time"
          }
        >
          <div className="mt-6">
            <ShareControl scan={scan} />
          </div>
        </Part>
      )}

      <footer className="part flex flex-wrap gap-2">
        {!unseen && failed && (
          <p role="alert" className="w-full font-semibold">
            {failed}
          </p>
        )}
        {!unseen && !serious && !scan.plan && !EXAMPLE && (
          <Button variant="secondary" onClick={onLookAgain} disabled={!ready}>
            <ScanSearch /> Look again
          </Button>
        )}
        <Button variant="secondary" onClick={() => window.print()}>
          <Printer /> Print or save as PDF
        </Button>
        <DeleteScan id={scan.id} />
        {!unseen && !serious && !scan.plan && !EXAMPLE && (
          <div className="mt-4 w-full print:hidden">
            <AnotherAi />
            <div className="mt-3 text-sm">
              <WhereTo />
            </div>
          </div>
        )}
      </footer>
    </>
  );
}

function PlanPart({ scan }: { scan: Scan }) {
  const qc = useQueryClient();
  const serious = scan.triage.level === "see_dentist";
  const now = scoreWith(scan.deductions).overall;
  const after = scoreWith(scan.deductions, scan.plan?.draft?.steps.map((s) => s.code)).overall;
  const draft = useMutation({
    mutationFn: () => api.createPlan(scan.id),
    onSuccess: (plan) => qc.setQueryData<Scan>(["scan", scan.id], (s) => s && { ...s, plan }),
    onError: (e) => toast.error(e instanceof ApiError ? e.message : "Couldn't draft a plan"),
  });
  return (
    <Part
      id="plan"
      act={draft.isPending ? "think" : "hello"}
      title={[serious ? "The visit comes first" : "What could help"]}
      lead={
        serious
          ? "Treatments and prices wait until a dentist has looked"
          : scan.plan
            ? after > now && `All of it could take your score from ${now} to ${after} out of 10. An example, not a prediction of your result`
            : EXAMPLE
              ? "We wrote the steps where an AI would, and the prices are the clinic's own. The last word is yours if you switch to the dentist's side"
              : "AI drafts the steps, the prices are your clinic's own, and a dentist has the last word"
      }
    >
      {scan.plan && (
        <div className="mt-8">
          <CarePlanCard plan={scan.plan} />
        </div>
      )}
      <div className="mt-8 flex flex-wrap gap-3 print:hidden">
        {!scan.plan && (
          <Button size="lg" onClick={() => draft.mutate()} disabled={draft.isPending}>
            {draft.isPending ? "Chewing on it" : serious ? "Ask for an examination" : "Draft my plan"}
          </Button>
        )}
        {!serious && (
          <Button asChild size="lg" variant="secondary">
            <Link to={`/app/solutions?scan=${scan.id}`}>See every option</Link>
          </Button>
        )}
      </div>
    </Part>
  );
}

function DeleteScan({ id }: { id: string }) {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const remove = useMutation({
    mutationFn: () => api.deleteScan(id),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ["scans"] });
      toast.success("Scan deleted");
      navigate("/app");
    },
    onError: (e) => toast.error(e instanceof ApiError ? e.message : "Couldn't delete this scan"),
  });
  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button variant="ghost">
          <Trash2 /> Delete this scan
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Delete this scan?</DialogTitle>
          <DialogDescription>The photos, the notes and the plan all go. This can't be undone</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <DialogClose asChild>
            <Button variant="secondary">Keep it</Button>
          </DialogClose>
          <Button variant="destructive" onClick={() => remove.mutate()} disabled={remove.isPending}>
            Delete
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
