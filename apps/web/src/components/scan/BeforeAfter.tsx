import { ReactCompareSlider, ReactCompareSliderImage } from "react-compare-slider";
import { useApiImage } from "@/hooks/useApiImage";
import type { Scan } from "@/lib/api";
import { live, scene } from "@/stage/store";

const TOOTH =
  "M12 4.2C9.6 2.6 3.2 1.4 2.4 7.6c-.6 4.6 1.9 6.6 2.7 10.3.6 2.9.9 6.5 2.7 6.5 2.3 0 1.5-7 4.2-7s1.9 7 4.2 7c1.8 0 2.1-3.6 2.7-6.5.8-3.7 3.3-5.7 2.7-10.3C20.8 1.4 14.4 2.6 12 4.2Z";

/** A tooth on a stick, half before and half after, like the shade guides dentists hold up to a smile. */
function Handle() {
  return (
    <span className="grid h-full w-[3px] place-content-center bg-[#fff7ee]" aria-hidden="true">
      <svg viewBox="-6 -5.5 36 36" className="size-16 drop-shadow-lg">
        <circle cx={12} cy={12.5} r={17} fill="#2a0c12" />
        <path d={TOOTH} fill="#fffdf8" />
        <path d={TOOTH} fill="#ecd08f" clipPath="inset(0 50% 0 0)" />
      </svg>
    </span>
  );
}

/** The photo, and the same photo with whitened teeth. The jaw on the stage whitens along. */
export function BeforeAfter({ scan }: { scan: Scan }) {
  const original = useApiImage(`/api/scans/${scan.id}/image/original`);
  const preview = useApiImage(scan.preview_available ? `/api/scans/${scan.id}/image/preview` : null);

  if (!original.url) return <div className="aspect-square animate-pulse rounded-[2rem] bg-muted" />;
  if (!preview.url) return <img src={original.url} alt="Your photo" className="w-full rounded-[2rem]" />;
  return (
    <ReactCompareSlider
      className="rounded-[2rem]"
      onPositionChange={(position) => {
        live.before = position / 100;
        scene.redraw();
      }}
      handle={<Handle />}
      itemOne={<ReactCompareSliderImage src={original.url} alt="Your photo" />}
      itemTwo={<ReactCompareSliderImage src={preview.url} alt="Whitening preview" />}
    />
  );
}
