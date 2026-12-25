import { useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Gummy } from "@/components/Gummy";
import { PageError } from "@/components/PageError";
import { Prose } from "@/components/Prose";
import { ChatPanel } from "@/components/scan/ChatPanel";
import { Part } from "@/components/shell/Part";
import { FixGroup, type Shelf } from "@/components/solutions/FixGroup";
import { GoBrush } from "@/components/solutions/GoBrush";
import { lastWord } from "@/components/scan/notes";
import { solutionLines, sortOut } from "@/components/solutions/options";
import { Sources } from "@/components/solutions/Sources";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useBrushTimer } from "@/hooks/useBrushTimer";
import { api, EXAMPLE, type Article, type Clinic, type Scan, type Treatment } from "@/lib/api";
import { formatDate, unstopped } from "@/lib/labels";
import { reducedMotion } from "@/lib/motion";
import { lift } from "@/lib/score";
import { clearStage, setStage } from "@/stage/store";
import "@/components/solutions/solutions.css";

/** What can be done about it: the clinic's catalog, sorted by what a photo showed and acted out by the jaw. */
export default function SolutionsPage() {
  const [params] = useSearchParams();
  const [chosen, setChosen] = useState<string>();
  const scans = useQuery({ queryKey: ["scans"], queryFn: api.scans });
  const clinics = useQuery({ queryKey: ["clinics"], queryFn: api.clinics, staleTime: Infinity });
  const articles = useQuery({ queryKey: ["articles"], queryFn: api.articles, staleTime: Infinity });
  const scan = scans.data && (lastWord(scans.data.filter((s) => s.id === params.get("scan"))) ?? lastWord(scans.data));
  const clinic = clinics.data && (clinics.data.find((c) => c.slug === (chosen ?? scan?.clinic)) ?? clinics.data[0]);
  const treatments = useQuery({
    queryKey: ["treatments", clinic?.slug],
    queryFn: () => api.treatments(clinic?.slug),
    enabled: Boolean(clinic),
    staleTime: Infinity,
    placeholderData: keepPreviousData,
  });
  useEffect(() => clearStage, []);

  const failed = [scans, clinics, articles, treatments].find((q) => q.error);
  if (failed) return <PageError error={failed.error} onRetry={failed.refetch} />;
  if (!scans.data || !clinics.data || !clinic || !articles.data || !treatments.data) return <Skeleton className="h-[60svh] rounded-[2rem]" />;
  return (
    <Solutions
      key={scan?.id}
      scan={scan}
      treatments={treatments.data}
      articles={articles.data}
      clinics={clinics.data}
      clinic={clinic}
      waiting={treatments.isPlaceholderData}
      onClinic={setChosen}
    />
  );
}

function Solutions({ scan, treatments, articles, clinics, clinic, waiting, onClinic }: {
  scan?: Scan;
  treatments: Treatment[];
  articles: Article[];
  clinics: Clinic[];
  clinic: Clinic;
  /** The prices are still those of the clinic before. */
  waiting: boolean;
  onClinic: (slug: string) => void;
}) {
  const timer = useBrushTimer();
  const [browsing, setBrowsing] = useState(false);
  const { groups, rest } = useMemo(() => sortOut(treatments, scan), [treatments, scan]);
  const serious = scan?.triage.level === "see_dentist";
  const shelf = useMemo<Shelf>(() => {
    const steps = scan?.plan?.draft?.steps;
    return {
      articles,
      currency: serious || waiting ? null : clinic.currency,
      lift: (code) => (scan?.scores ? lift(scan.deductions, code) : 0),
      planned: steps ? { codes: steps.map((s) => s.code), label: scan.plan!.status === "approved" ? "In your plan" : "In your draft plan" } : null,
    };
  }, [articles, clinic.currency, scan, serious, waiting]);
  const care = articles.find((a) => a.slug === "prevention-and-aftercare");
  useEffect(() => setStage({ serious }), [serious]);

  const brush = () => {
    timer.start();
    document.getElementById("brush")!.scrollIntoView({ behavior: reducedMotion() ? "instant" : "smooth" });
  };

  const [first, ...others] = groups;
  return (
    <div className="roomy">
      <FixGroup
        group={first}
        shelf={shelf}
        top={
          <header>
            {scan && (
              <p className="mb-6 text-sm font-semibold text-muted-foreground">
                From your photo of{" "}
                <Link to={`/app/scans/${scan.id}`} className="underline underline-offset-4 hover:text-mark">
                  {formatDate(scan.created_at)}
                </Link>
              </p>
            )}
            <Gummy as="h1" lines={solutionLines(scan, groups)} className="verdict" />
            {serious && (
              <p role="alert" className="mt-7 rounded-3xl bg-primary p-5 text-lg font-semibold leading-snug text-primary-foreground">
                {unstopped(scan.triage.reasons[0])}
              </p>
            )}
            <p className="part-lead">
              {serious
                ? "A visit comes before anything cosmetic. Press one to see what happens there"
                : scan
                  ? "Gentlest first. Press one to see how it's done"
                  : "Press one to see how it's done. With a photo, the ones for you come first"}
            </p>
            <div className="mt-6 flex flex-wrap items-center gap-3">
              {!scan && (
                <Button asChild size="lg">
                  <Link to="/app/scan">{EXAMPLE ? "Borrow a smile" : "Take a photo"}</Link>
                </Button>
              )}
              <Button size="lg" variant="secondary" onClick={brush}>
                Brush with me, 2:00
              </Button>
              {!serious && (
                <label className="pick">
                  Prices at
                  <select value={clinic.slug} onChange={(e) => onClinic(e.target.value)}>
                    {clinics.map((c) => (
                      <option key={c.slug} value={c.slug}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </label>
              )}
            </div>
            <p className="mt-4 text-sm text-muted-foreground">An example, not a prediction of your result. A dentist decides what fits</p>
          </header>
        }
      />
      {others.map((group) => (
        <FixGroup key={group.key} group={group} shelf={shelf} />
      ))}
      {serious && (
        <Part id="later" act="hello" title={["On hold for now"]} lead="We suggest nothing cosmetic and show no prices until a dentist has had a look. You can still read up on it">
          {!browsing && (
            <Button size="lg" variant="secondary" className="mt-6" onClick={() => setBrowsing(true)}>
              See the other treatments
            </Button>
          )}
        </Part>
      )}
      {(!serious || browsing) &&
        rest.map((group) => <FixGroup key={group.key} group={group} shelf={shelf} lead={serious ? undefined : "Not about your notes, but you may hear of them"} />)}

      <GoBrush timer={timer} onStart={brush} />

      {care && (
        <Part id="care" act="smile" title={[serious ? "Meanwhile" : "Keep it that way"]}>
          <div className="mt-7 grid gap-6">
            {care.sections.map((s) => (
              <section key={s.heading}>
                <h3 className="mb-1.5 text-xl font-bold tracking-[-0.025em]">{s.heading}</h3>
                <Prose text={s.text} className="prose" />
              </section>
            ))}
            <Sources of={care} />
          </div>
        </Part>
      )}

      <Part
        id="ask"
        act="talk"
        title={["Not sure yet?"]}
        lead={EXAMPLE ? "Pick a question, and our cited dental library answers it word for word" : "Ask about any of them. Answers come only from our cited dental library"}
      >
        <div className="mt-8">
          <ChatPanel scanId={scan?.id} serious={serious} />
        </div>
      </Part>
    </div>
  );
}
