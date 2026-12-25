import { useEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { play } from "@/jaw/sound";
import { advice, checkPhoto } from "@/lib/photoCheck";
import { cn } from "@/lib/utils";
import { SMILE } from "./Smile";

const TROUBLE = {
  blocked: "Your browser is blocking the camera. Allow it in the address bar, or choose a photo",
  missing: "No camera found, choose a photo instead",
};

/** What has to fit in the picture: the smile on its own, or the whole face around it. */
const GUIDES = {
  smile: { box: "0 0 100 48", line: SMILE, hint: "Fit your smile in the outline" },
  face: { box: "0 0 100 130", line: "M50 2C78 2 95 24 95 56s-18 72-45 72S5 88 5 56 22 2 50 2Z", hint: "Fit your face in the outline, and show your teeth" },
};

/** The camera with an outline to fit in. It fills the screen on phones. Nothing leaves the device from here. */
export function Camera({ guide = "smile", onPhoto, onClose }: { guide?: keyof typeof GUIDES; onPhoto: (photo: File) => void; onClose: () => void }) {
  const { box: viewBox, line, hint: first } = GUIDES[guide];
  const box = useRef<HTMLDialogElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const shutter = useRef<HTMLButtonElement>(null);
  const [on, setOn] = useState(false);
  const [trouble, setTrouble] = useState<keyof typeof TROUBLE | null>(null);
  const [hint, setHint] = useState<string | null>(first);

  // On small screens it fills the screen, above everything else.
  useEffect(() => {
    if (box.current!.open) return;
    if (window.matchMedia("(max-aspect-ratio: 9/10), (max-height: 34rem)").matches) box.current!.showModal();
    else box.current!.show();
  }, []);

  useEffect(() => {
    let stream: MediaStream | undefined;
    let closed = false;
    const stop = () => stream?.getTracks().forEach((track) => track.stop());
    navigator.mediaDevices.getUserMedia({ video: { facingMode: "user", width: { ideal: 1920 }, height: { ideal: 1440 } } }).then(
      (s) => {
        stream = s;
        if (closed) stop();
        else video.current!.srcObject = s;
      },
      (e: DOMException) => !closed && setTrouble(e.name === "NotAllowedError" ? "blocked" : "missing"),
    );
    return () => {
      closed = true;
      stop();
    };
  }, []);

  // One hint at a time, from what the camera sees right now.
  useEffect(() => {
    if (!on) return;
    shutter.current?.focus({ preventScroll: true });
    const timer = window.setInterval(() => setHint(advice({ ...checkPhoto(video.current!), big: true })), 700);
    return () => window.clearInterval(timer);
  }, [on]);

  useEffect(() => {
    const key = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [onClose]);

  const take = () => {
    play.shutter();
    const v = video.current!;
    // Only the part of the picture you can see, unless that's tiny. Not mirrored: this is how a dentist sees you.
    const zoom = Math.max(v.clientWidth / v.videoWidth, v.clientHeight / v.videoHeight);
    const canvas = document.createElement("canvas");
    canvas.width = Math.min(v.videoWidth, Math.max(512, Math.round(v.clientWidth / zoom)));
    canvas.height = Math.min(v.videoHeight, Math.max(512, Math.round(v.clientHeight / zoom)));
    canvas.getContext("2d")!.drawImage(v, (canvas.width - v.videoWidth) / 2, (canvas.height - v.videoHeight) / 2);
    canvas.toBlob((blob) => blob && onPhoto(new File([blob], "smile.jpg", { type: "image/jpeg" })), "image/jpeg", 0.92);
  };

  return (
    <dialog ref={box} className="camera" aria-label="Camera" onCancel={onClose}>
      <video ref={video} autoPlay muted playsInline onLoadedData={() => setOn(true)} data-on={on || undefined} />
      {on && (
        <svg className={cn("camera-guide", guide === "face" && "camera-guide-face")} viewBox={viewBox} aria-hidden="true">
          <path className="camera-shade" fillRule="evenodd" d={`M-500-500H600V648H-500Z${line}`} />
          <path className={cn("camera-line", !hint && "camera-line-good")} d={line} />
        </svg>
      )}
      <p className="camera-hint" role="status">
        {trouble ? TROUBLE[trouble] : on ? (hint ?? "Good, take it") : "Starting the camera"}
      </p>
      <Button variant="secondary" size="icon" className="camera-close" onClick={onClose} aria-label="Close the camera">
        <X />
      </Button>
      {on && <button ref={shutter} type="button" className="shutter" onClick={take} aria-label="Take the photo" />}
    </dialog>
  );
}
