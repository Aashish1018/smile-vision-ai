import { useRef, useState } from "react";
import { Camera as CameraIcon, ImageUp } from "lucide-react";
import { Camera } from "@/components/capture/Camera";
import { Button } from "@/components/ui/button";
import { MOUTHS, photoOf } from "@/example";
import type { Trouble } from "./person";
import "@/components/capture/capture.css";

const ACCEPTED = "image/jpeg,image/png,image/webp";
/** A phone's own camera app sees more in the dark than a page can, so there we ask that one. */
const onPhone = () => window.matchMedia("(pointer: coarse)").matches;
const hasCamera = () => Boolean(navigator.mediaDevices?.getUserMedia);

const ADVICE: Record<Trouble, [what: string, how: string]> = {
  offline: ["We couldn't load what finds your smile", "Check your connection, then try again"],
  failed: ["That didn't work", "Try once more, or with another photo"],
  broken: ["That photo doesn't open", "Another one may, as JPEG, PNG or WebP"],
  "no-face": ["We couldn't find a face", "Your whole face, from the front and the right way up"],
  turned: ["You're looking away", "Turn to the camera, so that we see both sides of your smile"],
  "no-teeth": ["We can't see your teeth", "A wide smile with your teeth showing, like for cheese"],
};

/** Whose smile it's going to be: yours, or one of the people we made up. */
export function Start({ trouble, onPhoto, onBorrow }: { trouble?: Trouble; onPhoto: (photo: Blob) => void; onBorrow: (name: string) => void }) {
  const [camera, setCamera] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const take = (file?: Blob | null) => {
    setCamera(false);
    if (file) onPhoto(file);
  };
  return (
    <>
      {trouble && (
        <p role="alert" className="mt-6 rounded-3xl bg-secondary p-5 font-semibold">
          {ADVICE[trouble][0]}
          <span className="mt-1 block font-normal">{ADVICE[trouble][1]}</span>
        </p>
      )}
      {camera ? (
        <div className="mt-7">
          <Camera guide="face" onPhoto={take} onClose={() => setCamera(false)} />
        </div>
      ) : (
        <div className="mt-7 flex flex-wrap gap-3">
          {onPhone() || !hasCamera() ? (
            <Button size="lg" asChild>
              <label className="cursor-pointer">
                <CameraIcon /> Take a photo
                <input type="file" accept={ACCEPTED} capture="user" className="sr-only" onChange={(e) => take(e.target.files?.[0])} />
              </label>
            </Button>
          ) : (
            <Button size="lg" onClick={() => setCamera(true)}>
              <CameraIcon /> Use the camera
            </Button>
          )}
          <Button size="lg" variant="outline" onClick={() => input.current?.click()}>
            <ImageUp /> Choose a photo
          </Button>
          <input ref={input} type="file" accept={ACCEPTED} className="hidden" data-testid="own-photo" onChange={(e) => take(e.target.files?.[0])} />
        </div>
      )}
      <p className="mt-4 max-w-[46ch] text-sm text-muted-foreground">
        Your photo stays on this device, nothing is uploaded. A dim room or an old camera is fine
      </p>

      <fieldset className="mouths mt-10">
        <legend className="mb-3 text-xl font-bold tracking-[-0.025em]">Or borrow a smile</legend>
        {MOUTHS.map(({ name, title }) => (
          <button key={name} type="button" className="choice" onClick={() => onBorrow(name)}>
            <img src={photoOf(name)} alt="" width={1280} height={960} />
            <strong>{title}</strong>
          </button>
        ))}
      </fieldset>
      <p className="mt-3 text-sm text-muted-foreground">Three people we made up on a computer</p>
    </>
  );
}
