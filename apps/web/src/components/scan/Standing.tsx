import { useState } from "react";
import { Outlines } from "@/components/Outlines";
import type { useApiImage } from "@/hooks/useApiImage";
import type { Scan } from "@/lib/api";
import { useStage } from "@/stage/store";

/** The photo with every tooth that was found in it. Those out of line are marked, or those of the note that's picked. */
export function Standing({ scan, photo }: { scan: Scan; photo: ReturnType<typeof useApiImage> }) {
  const [ratio, setRatio] = useState(0);
  const shown = useStage((s) => s.hinted ?? s.picked);
  const notes = scan.findings.observations ?? [];
  const picked = shown === null ? undefined : notes[shown - 1];
  const lit = (picked ? [picked] : notes.filter((o) => o.measured)).flatMap((o) => o.teeth);
  if (!photo.url) return photo.failed ? null : <div className="aspect-square animate-pulse rounded-[2rem] bg-muted" />;
  return (
    <figure className="relative overflow-hidden rounded-[2rem]">
      <img
        src={photo.url}
        alt="Your photo, with every tooth that we found outlined"
        className="w-full"
        onLoad={({ currentTarget: img }) => setRatio(img.naturalWidth / img.naturalHeight)}
      />
      {ratio > 0 && <Outlines teeth={scan.teeth!.teeth} ratio={ratio} lit={lit} />}
    </figure>
  );
}
