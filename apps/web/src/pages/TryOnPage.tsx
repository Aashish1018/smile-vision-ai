import { useEffect, useRef, useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Gummy } from "@/components/Gummy";
import { PageError } from "@/components/PageError";
import { Painted } from "@/components/paint/Painted";
import { lastWord } from "@/components/scan/notes";
import { DentistFirst } from "@/components/tryon/DentistFirst";
import { Looks } from "@/components/tryon/Looks";
import { Looking, Mirror } from "@/components/tryon/Mirror";
import { borrow, meet, open, type Opening, type Person, type Trouble } from "@/components/tryon/person";
import { Start } from "@/components/tryon/Start";
import { useWay } from "@/components/tryon/way";
import { Skeleton } from "@/components/ui/skeleton";
import { api, EXAMPLE } from "@/lib/api";
import { clearStage, setStage } from "@/stage/store";
import "@/components/tryon/tryon.css";

type Step =
  | { name: "start"; trouble?: Trouble }
  | { name: "look"; photo?: Opening }
  | { name: "dentist" }
  | { name: "mirror"; person: Person; own: boolean };

/** See treatments on your own smile. All of it happens in the browser, and the photo stays there. Only a painted look sends it, when somebody presses for one. */
export default function TryOnPage() {
  const [step, setStep] = useState<Step>({ name: "start" });
  const scans = useQuery({ queryKey: ["scans"], queryFn: api.scans, enabled: !EXAMPLE });
  // Online, every scan is of somebody we made up, so it says nothing about the person who's here.
  const newest = scans.data && lastWord(scans.data);
  const serious = newest?.triage.level === "see_dentist" ? newest : undefined;
  const current = useRef(0);

  useEffect(() => {
    // What finds the face, and what finds the teeth in it. So they're there when they're needed.
    for (const finder of [import("@/tryon/finder"), import("@/teeth")]) finder.then((f): Promise<unknown> => f.getReady()).catch(() => {});
    return () => {
      current.current = -1;
      clearStage();
    };
  }, []);
  useEffect(() => {
    if (!serious && step.name !== "dentist") setStage({ act: step.name === "start" ? "smile" : "mirror" });
    window.scrollTo({ top: 0 });
  }, [step, serious]);

  const show = async (person: Promise<Person | Trouble>, own: boolean) => {
    const turn = ++current.current;
    const who = await person;
    if (turn !== current.current) return; // somebody else is in front of the mirror by now
    setStep(typeof who === "string" ? { name: "start", trouble: who } : { name: "mirror", person: who, own });
  };

  // Until we know that no scan was flagged, there's nothing to try on.
  if (scans.error && !scans.data) return <PageError error={scans.error} onRetry={scans.refetch} />;
  if (!EXAMPLE && !scans.data) return <Skeleton className="h-[60svh] rounded-[2rem]" />;
  if (serious) return <DentistFirst scan={serious} />;
  switch (step.name) {
    case "start":
      return (
        <div className="steady">
          <Gummy as="h1" lines={["Try on", "your next smile"]} className="verdict" />
          <p className="part-lead">Cleaned, straight, whiter: see it on your own teeth, with what it costs and how long it takes</p>
          <Start
            trouble={step.trouble}
            onPhoto={(file) => {
              const photo = open(file);
              setStep({ name: "look", photo });
              void show(meet(photo), true);
            }}
            onBorrow={(name) => {
              if (name === "urgent") return setStep({ name: "dentist" });
              setStep({ name: "look" });
              void show(borrow(name), false);
            }}
          />
        </div>
      );
    case "look":
      return (
        <div className="roomy" aria-live="polite">
          {step.photo && <Looking photo={step.photo} />}
          <Gummy as="h1" lines={["Finding your smile"]} className="verdict" />
          <p className="part-lead">The first time takes a little longer, because your device downloads what it needs for this</p>
        </div>
      );
    case "dentist":
      return <DentistFirst onBack={() => setStep({ name: "start" })} />;
    case "mirror":
      return <InTheMirror {...step} onAgain={() => setStep({ name: "start" })} />;
  }
}

function InTheMirror({ person, own, onAgain }: { person: Person; own: boolean; onAgain: () => void }) {
  const page = useRef<HTMLDivElement>(null);
  const way = useWay(page);
  const [chosen, setChosen] = useState<string>();
  const clinics = useQuery({ queryKey: ["clinics"], queryFn: api.clinics, staleTime: Infinity });
  const articles = useQuery({ queryKey: ["articles"], queryFn: api.articles, staleTime: Infinity });
  const clinic = clinics.data?.find((c) => c.slug === chosen) ?? clinics.data?.[0];
  const treatments = useQuery({
    queryKey: ["treatments", clinic?.slug],
    queryFn: () => api.treatments(clinic?.slug),
    enabled: Boolean(clinic),
    staleTime: Infinity,
    placeholderData: keepPreviousData,
  });
  const failed = [clinics, treatments].filter((q) => q.isError);
  return (
    <div className="roomy looks" ref={page}>
      <Mirror person={person} way={way} />
      <Looks
        change={person.change}
        own={own}
        treatments={treatments.data ?? []}
        articles={articles.data ?? []}
        clinics={clinics.data ?? []}
        clinic={clinic}
        waiting={treatments.isPlaceholderData}
        failed={failed.length > 0}
        onRetry={() => failed.forEach((q) => void q.refetch())}
        onClinic={setChosen}
        onAgain={onAgain}
      />
      {!EXAMPLE && <Painted photo={person.photo} own={own} treatments={treatments.isPlaceholderData ? undefined : treatments.data} clinic={clinic} />}
    </div>
  );
}
