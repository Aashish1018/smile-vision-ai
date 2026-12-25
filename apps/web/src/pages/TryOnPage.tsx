import { useEffect, useRef, useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Gummy } from "@/components/Gummy";
import { newestReadable } from "@/components/solutions/options";
import { DentistFirst } from "@/components/tryon/DentistFirst";
import { Looks } from "@/components/tryon/Looks";
import { Looking, Mirror } from "@/components/tryon/Mirror";
import { borrow, meet, type Person, type Trouble } from "@/components/tryon/person";
import { Start } from "@/components/tryon/Start";
import { useWay } from "@/components/tryon/way";
import { Button } from "@/components/ui/button";
import { api, EXAMPLE } from "@/lib/api";
import { clearStage, setStage } from "@/stage/store";
import "@/components/tryon/tryon.css";

type Step =
  | { name: "start"; trouble?: Trouble }
  /** While we look for the smile, the person answers one question. */
  | { name: "ask"; url: string; person: Promise<Person | Trouble> }
  | { name: "look"; url?: string }
  | { name: "dentist" }
  | { name: "mirror"; person: Person; own: boolean };

/** See treatments on your own smile. The photo never leaves the device: everything on this page happens in the browser. */
export default function TryOnPage() {
  const [step, setStep] = useState<Step>({ name: "start" });
  const scans = useQuery({ queryKey: ["scans"], queryFn: api.scans });
  const url = "url" in step ? step.url : undefined;
  // Online, every scan is of somebody we made up, so it says nothing about the person who's here.
  const newest = !EXAMPLE && scans.data ? newestReadable(scans.data) : undefined;
  const serious = newest?.triage.level === "see_dentist" ? newest : undefined;
  const current = useRef(0);

  useEffect(() => {
    void import("@/tryon/finder").then((finder) => finder.getReady()).catch(() => {}); // so it's there when it's needed
    return () => {
      current.current = -1;
      clearStage();
    };
  }, []);
  useEffect(() => {
    if (!serious && step.name !== "dentist") setStage({ act: step.name === "start" ? "smile" : "mirror" });
    window.scrollTo({ top: 0 });
  }, [step, serious]);
  useEffect(() => () => void (url && URL.revokeObjectURL(url)), [url]);

  const show = async (person: Promise<Person | Trouble>, own: boolean) => {
    const turn = ++current.current;
    const who = await person;
    if (turn !== current.current) return; // somebody else is in front of the mirror by now
    setStep(typeof who === "string" ? { name: "start", trouble: who } : { name: "mirror", person: who, own });
  };

  if (serious) return <DentistFirst scan={serious} />;
  switch (step.name) {
    case "start":
      return (
        <div className="steady">
          <Gummy as="h1" lines={["Try on", "your next smile"]} className="verdict" />
          <p className="part-lead">Cleaned, straight, whiter: see it on your own teeth, with what it costs and how long it takes</p>
          <Start
            trouble={step.trouble}
            onPhoto={(photo) => setStep({ name: "ask", url: URL.createObjectURL(photo), person: meet(photo) })}
            onBorrow={(name) => {
              if (name === "urgent") return setStep({ name: "dentist" });
              setStep({ name: "look" });
              void show(borrow(name as "gap"), false);
            }}
          />
        </div>
      );
    case "ask":
      return (
        <div className="roomy">
          <Looking url={step.url} />
          <Gummy as="h1" lines={["One question", "before we start"]} className="verdict" />
          <p className="part-lead">Is anything in your mouth sore, swollen or bleeding, or has a patch or a lump been there for two weeks?</p>
          <div className="mt-7 flex flex-wrap gap-3">
            <Button
              size="lg"
              onClick={() => {
                void show(step.person, true);
                setStep({ name: "look", url: step.url });
              }}
            >
              No, all fine
            </Button>
            <Button size="lg" variant="secondary" onClick={() => setStep({ name: "dentist" })}>
              Yes
            </Button>
          </div>
        </div>
      );
    case "look":
      return (
        <div className="roomy" aria-live="polite">
          {step.url && <Looking url={step.url} />}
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
        failed={failed.length > 0}
        onRetry={() => failed.forEach((q) => void q.refetch())}
        onClinic={setChosen}
        onAgain={onAgain}
      />
    </div>
  );
}
