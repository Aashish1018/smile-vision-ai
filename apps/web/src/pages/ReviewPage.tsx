import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { ApiImage } from "@/components/ApiImage";
import { Gummy } from "@/components/Gummy";
import { PageError } from "@/components/PageError";
import { Case } from "@/components/review/Case";
import { count } from "@/components/scan/notes";
import { ClinicPicker } from "@/components/shell/ClinicPicker";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useKeys } from "@/hooks/useKeys";
import { api, type Scan } from "@/lib/api";
import { formatDay } from "@/lib/labels";
import { clearStage, pick, setStage, useStage } from "@/stage/store";
import "@/components/review/review.css";

const isUrgent = (scan: Scan) => scan.triage.level === "see_dentist";

/** The dentist's desk: a pile of drafted plans, one on top, waiting for a stamp. */
export default function ReviewPage() {
  const qc = useQueryClient();
  const [chosen, setChosen] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const desk = useRef<HTMLDivElement>(null);
  const clinics = useQuery({ queryKey: ["clinics"], queryFn: api.clinics, staleTime: Infinity });
  const reviews = useQuery({ queryKey: ["reviews"], queryFn: api.reviewQueue, refetchInterval: busy ? false : 20_000, refetchOnWindowFocus: !busy });
  // The oldest first, but whoever should see a dentist soon goes before everyone else.
  const queue = useMemo(() => reviews.data?.filter((s) => s.plan?.draft).sort((a, b) => Number(isUrgent(b)) - Number(isUrgent(a))), [reviews.data]);
  const at = Math.max(0, queue?.findIndex((s) => s.id === chosen) ?? 0);
  const scan = queue?.[at];
  // The case on top stays on top, even if something more urgent comes in while you're writing.
  if (scan && scan.id !== chosen) setChosen(scan.id);
  const clinic = clinics.data?.find((c) => c.slug === scan?.clinic);
  const treatments = useQuery({
    queryKey: ["treatments", clinic?.slug],
    queryFn: () => api.treatments(clinic?.slug),
    enabled: Boolean(clinic),
    staleTime: Infinity,
  });

  const empty = queue?.length === 0;
  useEffect(() => clearStage, []);
  useEffect(() => {
    if (empty) setStage({ act: "smile", notes: [], serious: false, picked: null });
  }, [empty]);
  useKeys({
    press: (key) => {
      if (busy || !queue?.length) return;
      if (key === "j" || key === "k") setChosen(queue[(at + (key === "j" ? 1 : -1) + queue.length) % queue.length].id);
      const note = useStage.getState().notes.find((n) => String(n.n) === key && n.teeth.length);
      if (note) pick(useStage.getState().picked === note.n ? null : note.n);
      if (key === "escape") pick(null);
    },
  });

  const failed = [reviews, clinics, treatments].find((q) => q.error && !q.data);
  if (failed) return <PageError error={failed.error} onRetry={failed.refetch} />;
  if (!queue || !clinics.data || (scan && !treatments.data)) return <Skeleton className="h-[60svh] rounded-[2rem]" />;

  return (
    <div className="desk steady" ref={desk} tabIndex={-1}>
      <div className="desk-top">
        <Gummy key={queue.length} as="h1" lines={empty ? ["All caught up"] : [count(queue.length, "plan"), "to sign off"]} className="verdict" />
        <p className="part-lead !mt-0">{empty ? "A plan lands here whenever a patient asks for one" : "Each one stays a draft until you stamp it"}</p>
        <ClinicPicker />
      </div>
      {queue.length > 1 && (
        <ul className="prints" aria-label="Waiting">
          {queue.map((s) => (
            <li key={s.id}>
              <button type="button" data-testid={`queue-${s.id}`} aria-pressed={s === scan} disabled={busy} onClick={() => setChosen(s.id)}>
                <ApiImage path={`/api/scans/${s.id}/image/original`} alt="" className="size-full" />
                <span>{isUrgent(s) ? "Visit first" : formatDay(s.created_at)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {empty && (
        <Button asChild size="lg" className="mt-7">
          <Link to="/app/scan">Send one in as a patient</Link>
        </Button>
      )}
      {scan && clinic && treatments.data && (
        <div className="pile" data-under={Math.min(2, queue.length - 1)}>
          <Case
            key={scan.id}
            scan={scan}
            clinic={clinic}
            treatments={treatments.data}
            onBusy={setBusy}
            onDone={() => {
              setChosen(queue[at + 1]?.id ?? null);
              qc.setQueryData<Scan[]>(["reviews"], (all) => all?.filter((s) => s.id !== scan.id));
              window.scrollTo({ top: 0, behavior: "instant" });
              desk.current!.focus({ preventScroll: true });
              void qc.invalidateQueries({ queryKey: ["reviews"] });
            }}
          />
        </div>
      )}
      {scan && (
        <p className="keys">
          Hold <kbd>A</kbd> to approve, <kbd>S</kbd> to send back. <kbd>J</kbd> <kbd>K</kbd> for the next plan, <kbd>1</kbd> to <kbd>9</kbd> for a closer look at a note
        </p>
      )}
    </div>
  );
}
