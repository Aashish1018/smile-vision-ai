import { useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { Camera as CameraIcon, ImageUp } from "lucide-react";
import { toast } from "sonner";
import { AiSettings, WhereTo } from "@/components/capture/AiSettings";
import { Camera } from "@/components/capture/Camera";
import { useScreening } from "@/components/capture/screening";
import { SmileDrawing } from "@/components/capture/Smile";
import { aboutTeeth, useTeeth } from "@/components/capture/teeth";
import { Waiting } from "@/components/capture/Waiting";
import { Gummy } from "@/components/Gummy";
import { Outlines } from "@/components/Outlines";
import { PageError } from "@/components/PageError";
import { Button } from "@/components/ui/button";
import { aiReady, useAiChoice } from "@/lib/ai";
import { api, EXAMPLE, type Clinic, type Measured } from "@/lib/api";
import { formatMoney } from "@/lib/labels";
import { redraw } from "@/lib/photo";
import { advice, checkPhoto } from "@/lib/photoCheck";
import { clearStage, live, setStage } from "@/stage/store";
import "@/components/capture/capture.css";

/** Browsers only offer the camera on https and on this computer itself. */
const hasCamera = () => Boolean(navigator.mediaDevices?.getUserMedia);

const MAX_BYTES = 10 * 1024 * 1024;
// Mirrors ALLOWED_FORMATS in services/api imaging/normalize.py; also keeps SVG out of the preview.
const ACCEPTED = ["image/jpeg", "image/png", "image/webp"];

export default function NewScanPage() {
  const navigate = useNavigate();
  const clinics = useQuery({ queryKey: ["clinics"], queryFn: api.clinics, staleTime: Infinity });
  const [chosen, setChosen] = useState<string>();
  const [photo, setPhoto] = useState<{ file: File; url: string } | null>(null);
  const [camera, setCamera] = useState(false);
  const { step, failed, screen, stop, forgive } = useScreening();
  const teeth = useTeeth(photo?.file);
  const ready = aiReady(useAiChoice());
  const clinic = chosen ?? clinics.data?.[0]?.slug;
  const busy = step !== null;

  useEffect(() => {
    if (!busy) setStage({ act: photo ? "smile" : "pose" });
  }, [busy, photo]);
  useEffect(() => {
    void import("./ScanDetailPage"); // so the result is there the moment the bubble bursts
    live.before = 0.45; // as it grew, neither stained nor whitened
    return () => {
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
    forgive();
    try {
      const clean = await redraw(file);
      setPhoto({ file: clean, url: URL.createObjectURL(clean) });
    } catch {
      toast.error("That photo doesn't open, so please try another one");
    }
  };

  const submit = async () => {
    if (!photo || !clinic) return;
    const scan = await screen("/api/scans", async () => {
      const form = new FormData();
      form.append("image", photo.file);
      form.append("clinic", clinic);
      const measured = await teeth.wait();
      if (measured) form.append("teeth", JSON.stringify(measured));
      return form;
    });
    if (scan) navigate(`/app/scans/${scan.id}`);
  };

  if (clinics.error) return <PageError error={clinics.error} onRetry={clinics.refetch} />;
  if (step) return <Waiting step={step} onStop={stop} />;

  return (
    <div className="steady">
      <Gummy as="h1" lines={["Show us your smile"]} className="verdict" />
      <p className="part-lead">One photo, straight on, teeth showing</p>

      <div className="mt-7">
        {camera ? (
          <Camera onPhoto={take} onClose={() => setCamera(false)} />
        ) : photo ? (
          <Chosen url={photo.url} teeth={teeth.found} onRemove={() => setPhoto(null)} />
        ) : (
          <Picker onPhoto={take} onCamera={() => setCamera(true)} />
        )}
      </div>

      {EXAMPLE ? (
        <NoServer photo={photo?.file} />
      ) : (
        <>
          <fieldset className="mt-7">
            <legend className="mb-3 text-xl font-bold tracking-[-0.025em]">Which clinic?</legend>
            <div className="choices">
              {clinics.data?.map((c) => (
                <ClinicChoice key={c.slug} clinic={c} checked={clinic === c.slug} onChange={() => setChosen(c.slug)} />
              ))}
            </div>
          </fieldset>

          <div className="mt-8">
            <AiSettings />
          </div>

          {failed && (
            <p role="alert" className="mt-6 rounded-3xl bg-secondary p-5 font-semibold">
              {failed}
              <span className="mt-1 block font-normal">Your photo is still here, so just try again</span>
            </p>
          )}
          <div className="mt-7 flex flex-wrap items-center gap-x-6 gap-y-3">
            <Button size="lg" onClick={submit} disabled={!photo || !clinic || !ready}>
              Screen my photo
            </Button>
            <p className="max-w-[40ch] text-sm text-muted-foreground">
              Nothing is sent until you press this, and location data never leaves your device
              <WhereTo />
              <span className="mt-1 block">A screening, not a diagnosis</span>
            </p>
          </div>
        </>
      )}
    </div>
  );
}

/** Notes and scores come from the server. The try-on doesn't need one, so the photo isn't for nothing. */
function NoServer({ photo }: { photo?: File }) {
  return (
    <div className="mt-7 flex flex-wrap items-center gap-x-6 gap-y-3">
      <Button size="lg" disabled={!photo} asChild={!!photo}>
        {photo ? (
          <Link to="/app/try" state={{ photo }}>
            Try treatments on it
          </Link>
        ) : (
          "Try treatments on it"
        )}
      </Button>
      <p className="max-w-[40ch] text-sm text-muted-foreground">Your photo stays on this device. Notes, a score and a plan need our server, which isn't connected here yet</p>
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

/** With this many teeth in sight, a photo that's a bit dark or blurry is still good enough. */
const PLENTY = 6;

function Chosen({ url, teeth, onRemove }: { url: string; teeth: Measured | null | undefined; onRemove: () => void }) {
  const [seen, setSeen] = useState<{ warning: string | null; ratio: number } | null>(null);
  const enough = (teeth?.teeth.length ?? 0) >= PLENTY;
  return (
    <div className="photo-panel photo-chosen">
      <img src={url} alt="" className="photo-behind" />
      <img
        src={url}
        alt="The photo you chose"
        onLoad={({ currentTarget: img }) => setSeen({ warning: advice(checkPhoto(img)), ratio: img.naturalWidth / img.naturalHeight })}
      />
      {teeth && seen && <Outlines teeth={teeth.teeth} ratio={seen.ratio} />}
      <div className="photo-word">
        <p role="status">{(!enough && seen?.warning) || (aboutTeeth(teeth) ?? "Looks clear")}</p>
        <Button variant="secondary" onClick={onRemove}>
          Choose another
        </Button>
      </div>
    </div>
  );
}
