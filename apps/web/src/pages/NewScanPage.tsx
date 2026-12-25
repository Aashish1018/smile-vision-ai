import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Camera as CameraIcon, ImageUp } from "lucide-react";
import { toast } from "sonner";
import { Camera } from "@/components/capture/Camera";
import { SmileDrawing } from "@/components/capture/Smile";
import { Gummy } from "@/components/Gummy";
import { PageError } from "@/components/PageError";
import { Button } from "@/components/ui/button";
import { Mouths } from "@/example/Mouths";
import { api, ApiError, EXAMPLE, streamPost, type Clinic, type Scan } from "@/lib/api";
import { formatMoney } from "@/lib/labels";
import { redraw } from "@/lib/photo";
import { advice, checkPhoto } from "@/lib/photoCheck";
import { clearStage, live, scene, setStage } from "@/stage/store";
import "@/components/capture/capture.css";

/** What the API is doing, in the order it does it, and how big the jaw's bubble is by then. */
const STEPS = [
  { key: "normalizing", label: EXAMPLE ? "Getting the photo ready" : "Taking off location data", gum: 0.3 },
  { key: "screening", label: EXAMPLE ? "Reading our notes, where an AI would look" : "A vision model looks at your teeth", gum: 0.55 },
  { key: "scoring", label: "Fixed rules work out the score", gum: 1.35 },
  { key: "preview", label: "Trying a brighter shade", gum: 1.45 },
  { key: "saving", label: EXAMPLE ? "Saving it in this browser" : "Saving it for you and your clinic", gum: 1.55 },
] as const;
/** Browsers only offer the camera on https and on this computer itself. */
const hasCamera = () => Boolean(navigator.mediaDevices?.getUserMedia);

type Step = (typeof STEPS)[number]["key"] | "uploading" | "done";

const MAX_BYTES = 10 * 1024 * 1024;
// Mirrors ALLOWED_FORMATS in services/api imaging/normalize.py; also keeps SVG out of the preview.
const ACCEPTED = ["image/jpeg", "image/png", "image/webp"];

/** Blows the bubble up step by step. The vision model takes by far the longest, so there it keeps growing slowly. */
function useGum(step: Step | null) {
  useEffect(() => {
    if (!step) return;
    const from = step === "uploading" ? 0.18 : step === "done" ? 2 : STEPS.find((s) => s.key === step)!.gum;
    const start = performance.now();
    const grow = () => {
      live.gum = from + (step === "screening" ? 0.75 * (1 - Math.exp((start - performance.now()) / 9_000)) : 0);
      scene.redraw();
    };
    grow();
    const timer = window.setInterval(grow, 200);
    return () => window.clearInterval(timer);
  }, [step]);
  useEffect(
    () => () => {
      live.gum = 0;
    },
    [],
  );
}

export default function NewScanPage() {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const clinics = useQuery({ queryKey: ["clinics"], queryFn: api.clinics, staleTime: Infinity });
  const [chosen, setChosen] = useState<string>();
  const [photo, setPhoto] = useState<{ file: File; url: string } | null>(null);
  const [camera, setCamera] = useState(false);
  const [step, setStep] = useState<Step | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const request = useRef<AbortController | null>(null);
  const clinic = chosen ?? clinics.data?.[0]?.slug;
  const busy = step !== null;

  useGum(step);
  useEffect(() => setStage({ act: busy ? "blow" : photo ? "smile" : "pose" }), [busy, photo]);
  useEffect(() => {
    void import("./ScanDetailPage"); // so the result is there the moment the bubble bursts
    live.before = 0.45; // as it grew, neither stained nor whitened
    return () => {
      request.current?.abort();
      live.photo = null;
      clearStage();
    };
  }, []);
  useEffect(() => {
    live.photo = photo?.url ?? null;
    return () => {
      if (photo) URL.revokeObjectURL(photo.url);
    };
  }, [photo]);

  const take = async (file: File | undefined) => {
    setCamera(false);
    if (!file) return;
    if (!ACCEPTED.includes(file.type)) return toast.error("Please choose a JPEG, PNG or WebP photo");
    if (file.size > MAX_BYTES) return toast.error("Photos must be under 10 MB");
    setFailed(null);
    try {
      const clean = await redraw(file);
      setPhoto({ file: clean, url: URL.createObjectURL(clean) });
    } catch {
      toast.error("That photo doesn't open, so please try another one");
    }
  };

  const submit = async () => {
    if (!photo || !clinic) return;
    const form = new FormData();
    form.append("image", photo.file);
    form.append("clinic", clinic);
    const abort = (request.current = new AbortController());
    setFailed(null);
    setStep("uploading");
    window.scrollTo({ top: 0 });
    try {
      let scan: Scan | undefined;
      await streamPost(
        "/api/scans",
        form,
        (event, data) => {
          if (event === "stage") setStep((data as { stage: Step }).stage);
          if (event === "scan") scan = data as Scan;
        },
        abort.signal,
      );
      if (!scan) throw new Error("No result returned");
      qc.setQueryData(["scan", scan.id], scan);
      void qc.invalidateQueries({ queryKey: ["scans"] });
      setStep("done");
      await new Promise((r) => setTimeout(r, 750)); // time for the bubble to burst
      if (!abort.signal.aborted) navigate(`/app/scans/${scan.id}`);
    } catch (e) {
      setStep(null);
      live.gum = 0;
      if (!abort.signal.aborted) setFailed(e instanceof ApiError ? e.message : "Something went wrong on our side");
    }
  };

  if (clinics.error) return <PageError error={clinics.error} onRetry={clinics.refetch} />;
  if (step) return <Waiting step={step} onStop={() => request.current?.abort()} />;

  return (
    <div className="steady">
      <Gummy as="h1" lines={[EXAMPLE ? "Borrow a smile" : "Show us your smile"]} className="verdict" />
      <p className="part-lead">
        {EXAMPLE ? "Online there's no server that could look at yours, so here are three people we made up" : "One photo, straight on, teeth showing"}
      </p>

      <div className="mt-7">
        {EXAMPLE ? (
          <Mouths chosen={photo?.url} onChoose={setPhoto} />
        ) : camera ? (
          <Camera onPhoto={take} onClose={() => setCamera(false)} />
        ) : photo ? (
          <Chosen url={photo.url} onRemove={() => setPhoto(null)} />
        ) : (
          <Picker onPhoto={take} onCamera={() => setCamera(true)} />
        )}
      </div>

      <fieldset className="mt-7">
        <legend className="mb-3 text-xl font-bold tracking-[-0.025em]">Which clinic?</legend>
        <div className="choices">
          {clinics.data?.map((c) => (
            <ClinicChoice key={c.slug} clinic={c} checked={clinic === c.slug} onChange={() => setChosen(c.slug)} />
          ))}
        </div>
      </fieldset>

      {failed && (
        <p role="alert" className="mt-6 rounded-3xl bg-secondary p-5 font-semibold">
          {failed}
          <span className="mt-1 block font-normal">Your photo is still here, so just try again</span>
        </p>
      )}
      <div className="mt-7 flex flex-wrap items-center gap-x-6 gap-y-3">
        <Button size="lg" onClick={submit} disabled={!photo || !clinic}>
          {EXAMPLE ? "Screen this smile" : "Screen my photo"}
        </Button>
        <p className="max-w-[40ch] text-sm text-muted-foreground">
          {EXAMPLE ? "Nothing leaves this browser" : "Nothing is sent until you press this, and location data never leaves your device"}
          <span className="mt-1 block">A screening, not a diagnosis</span>
        </p>
      </div>
    </div>
  );
}

function ClinicChoice({ clinic, checked, onChange }: { clinic: Clinic; checked: boolean; onChange: () => void }) {
  const { data } = useQuery({ queryKey: ["treatments", clinic.slug], queryFn: () => api.treatments(clinic.slug), staleTime: Infinity });
  const exam = data?.find((t) => t.code === "EXAM");
  return (
    <label className="choice">
      <input type="radio" name="clinic" value={clinic.slug} checked={checked} onChange={onChange} />
      <strong className="block font-bold tracking-[-0.02em]">{clinic.name}</strong>
      <span className="text-sm opacity-80">{exam?.low ? `Check-up from ${formatMoney(exam.low, clinic.currency)}` : "\u00a0"}</span>
    </label>
  );
}

function Picker({ onPhoto, onCamera }: { onPhoto: (file?: File) => void; onCamera: () => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  return (
    <div
      className="photo-panel"
      data-over={over || undefined}
      onDragOver={(e) => {
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        onPhoto(e.dataTransfer.files[0]);
      }}
    >
      <SmileDrawing className="drawing" />
      <div className="flex flex-wrap justify-center gap-2.5">
        {hasCamera() ? (
          <Button size="lg" onClick={onCamera}>
            <CameraIcon /> Use the camera
          </Button>
        ) : (
          // Without a secure address a page can't open the camera itself, but a phone can still take a picture for it.
          <Button size="lg" asChild>
            <label className="cursor-pointer md:hidden">
              <CameraIcon /> Take a photo
              <input type="file" accept={ACCEPTED.join()} capture="user" className="sr-only" onChange={(e) => onPhoto(e.target.files?.[0])} />
            </label>
          </Button>
        )}
        <Button size="lg" variant="outline" onClick={() => input.current?.click()}>
          <ImageUp /> Choose a photo
        </Button>
      </div>
      <p className="text-sm text-muted-foreground">
        <span className="[@media(pointer:coarse)]:hidden">Or drop one here: </span>JPEG, PNG or WebP, up to 10 MB
      </p>
      <input
        ref={input}
        type="file"
        accept={ACCEPTED.join()}
        className="hidden"
        data-testid="file-input"
        onChange={(e) => onPhoto(e.target.files?.[0])}
      />
    </div>
  );
}

function Chosen({ url, onRemove }: { url: string; onRemove: () => void }) {
  const [word, setWord] = useState<string | null>(null);
  return (
    <div className="photo-panel photo-chosen">
      <img src={url} alt="" className="photo-behind" />
      <img src={url} alt="The photo you chose" onLoad={(e) => setWord(advice(checkPhoto(e.currentTarget)) ?? "Looks clear")} />
      <div className="photo-word">
        <p role="status">{word ?? "Checking"}</p>
        <Button variant="secondary" onClick={onRemove}>
          Choose another
        </Button>
      </div>
    </div>
  );
}

/** While the API works, the jaw blows bubble gum. When the result is there, it bursts. */
function Waiting({ step, onStop }: { step: Step; onStop: () => void }) {
  const at = step === "done" ? STEPS.length : STEPS.findIndex((s) => s.key === step);
  return (
    <div className="steady">
      <Gummy as="h1" lines={[step === "done" ? "Pop!" : "Hold that smile"]} className="verdict" key={String(step === "done")} />
      <ol className="checks mt-8" aria-live="polite">
        {STEPS.map((s, i) => (
          <li key={s.key} data-done={i < at || undefined} data-now={i === at || undefined} aria-current={i === at ? "step" : undefined}>
            <i aria-hidden="true" />
            {s.label}
          </li>
        ))}
      </ol>
      <p className="mt-8 max-w-[44ch] text-sm text-muted-foreground">
        {EXAMPLE ? "A recording, played back about as fast as a big model works" : "A few seconds with a big model, up to a minute on a small computer"}
      </p>
      <Button variant="secondary" className="mt-5" onClick={onStop} disabled={step === "done"}>
        Stop
      </Button>
    </div>
  );
}
