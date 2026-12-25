import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { Gummy } from "@/components/Gummy";
import { PageError } from "@/components/PageError";
import { lastWord, toNotes } from "@/components/scan/notes";
import { Changes } from "@/components/scans/Changes";
import { ScanCard } from "@/components/scans/ScanCard";
import { comparable, summary } from "@/components/scans/trend";
import { Part } from "@/components/shell/Part";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { MOST_COLUMNS } from "@/jaw/three/chart";
import { api, EXAMPLE, type Scan } from "@/lib/api";
import { formatDay } from "@/lib/labels";
import { toColumns } from "@/lib/score";
import { isTall } from "@/lib/screen";
import { clearStage, setStage } from "@/stage/store";
import { useAct } from "@/stage/useAct";
import "@/components/scans/scans.css";

/** How many scans the page lists before you ask for the rest. */
const FIRST = 4;

export default function ScansPage() {
  const { data: scans, error, refetch } = useQuery({ queryKey: ["scans"], queryFn: api.scans });
  useEffect(() => clearStage, []);

  if (error) return <PageError error={error} onRetry={refetch} />;
  if (!scans) return <Skeleton className="h-[60svh] rounded-[2rem]" />;
  if (!scans.length) return <NoScans />;
  return <Scans scans={scans} />;
}

function NoScans() {
  return (
    <div className="steady">
      <Gummy as="h1" lines={["No scans yet"]} className="verdict" />
      <p className="part-lead">{EXAMPLE ? "Borrow a smile and see what happens to it" : "One photo starts it, and it takes about a minute"}</p>
      <Button asChild size="lg" className="mt-8">
        <Link to="/app/scan">{EXAMPLE ? "Pick a smile" : "Take the first photo"}</Link>
      </Button>
    </div>
  );
}

function Scans({ scans }: { scans: Scan[] }) {
  const clinics = useQuery({ queryKey: ["clinics"], queryFn: api.clinics, staleTime: Infinity });
  const [all, setAll] = useState(false);
  const { lines, lead } = summary(scans);
  const withScores = useMemo(() => comparable(scans), [scans]);
  const [now, before] = withScores;
  const last = lastWord(scans);
  const serious = last?.triage.level === "see_dentist";

  // Every scored scan is a tooth, as tall as its score. With just one there's nothing to compare, so its notes are shown.
  const overTime = useMemo(
    () => ({
      columns: withScores.slice(0, MOST_COLUMNS).reverse()
        .map((s) => ({ name: formatDay(s.created_at), value: s.scores.overall * 10, label: String(s.scores.overall), to: `/app/scans/${s.id}` })),
    }),
    [withScores],
  );
  const newest = useMemo(() => ({ notes: toNotes(scans[0].findings) }), [scans]);
  const parts = useMemo(() => ({ columns: now ? toColumns(now.scores) : [] }), [now]);
  const top = useAct<HTMLDivElement>(before ? "chart" : "map", before ? overTime : newest);
  useEffect(() => setStage({ serious }), [serious]);

  return (
    <div className="roomy">
      <div ref={isTall() ? undefined : top}>
        <header ref={isTall() ? top : undefined} className="scans-top">
          <Gummy as="h1" lines={lines} className="verdict" />
          <p className="part-lead">{lead}</p>
          <Button asChild size="lg" className="mt-7">
            {serious ? <Link to={`/app/scans/${last.id}`}>See why</Link>
            : scans[0].triage.level === "unseen" ? <Link to={`/app/scans/${scans[0].id}`}>Open the scan</Link>
            : <Link to="/app/scan">New scan</Link>}
          </Button>
        </header>
        <section className="mt-12">
          <h2 className="mb-4 text-2xl font-bold">Every scan</h2>
          <ul className="space-y-2.5" onPointerLeave={() => setStage({ peek: null })} onBlur={() => setStage({ peek: null })}>
            {scans.slice(0, all ? undefined : FIRST).map((scan) => (
              <ScanCard key={scan.id} scan={scan} clinic={clinics.data?.find((c) => c.slug === scan.clinic)?.name} />
            ))}
          </ul>
          {!all && scans.length > FIRST && (
            <Button variant="secondary" className="mt-3" onClick={() => setAll(true)}>
              Show all {scans.length}
            </Button>
          )}
        </section>
      </div>
      {before && (
        <Part id="changes" act="chart" subject={parts} title={["What changed"]} lead="Your last two scored photos, next to each other">
          <Changes now={now} before={before} />
        </Part>
      )}
    </div>
  );
}
