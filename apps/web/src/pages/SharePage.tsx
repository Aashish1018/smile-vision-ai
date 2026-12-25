import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link, useParams } from "react-router-dom";
import { Gummy } from "@/components/Gummy";
import { Missing } from "@/components/Missing";
import { PageError } from "@/components/PageError";
import { BeforeAfter } from "@/components/scan/BeforeAfter";
import { ScoreParts } from "@/components/scan/ScoreCard";
import { Part } from "@/components/shell/Part";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useApiImage } from "@/hooks/useApiImage";
import { api, ApiError, EXAMPLE, type SharedScan } from "@/lib/api";
import { formatDate, SCORE_PARTS } from "@/lib/labels";
import { clearStage, usePrint } from "@/stage/store";
import { useAct } from "@/stage/useAct";

/** What somebody sees who was sent a link: two photos and the score, but no notes. The jaw hands them over. */
export default function SharePage() {
  const { token = "" } = useParams();
  const { data, error, refetch } = useQuery({ queryKey: ["shared", token], queryFn: () => api.shared(token) });

  // Whoever has the link may look, but it's nothing for search engines.
  useEffect(() => {
    const robots = Object.assign(document.createElement("meta"), { name: "robots", content: "noindex" });
    document.head.append(robots);
    return () => robots.remove();
  }, []);

  if (error instanceof ApiError && error.status === 404)
    return (
      <Missing
        what="link"
        title={["This link", "is switched off"]}
        lead={EXAMPLE ? "Online, a link only opens in the browser that made it" : "Whoever sent it may have stopped sharing, or a letter got lost on the way"}
      >
        <TryIt variant="secondary" />
      </Missing>
    );
  if (error) return <PageError error={error} onRetry={refetch} />;
  if (!data) return <Skeleton className="h-[60svh] rounded-[2rem]" />;
  return <Smile shared={data} from={`/api/public/share/${token}/image`} />;
}

function Smile({ shared: { scores, clinic_name, created_at }, from }: { shared: SharedScan; from: string }) {
  const before = useApiImage(`${from}/original`, { auth: false });
  const after = useApiImage(`${from}/preview`, { auth: false });
  const [taken, setTaken] = useState(false);
  const top = useAct<HTMLDivElement>(taken ? "smile" : "print");
  const chart = useMemo(() => ({ columns: scores ? SCORE_PARTS.map(({ key, name }) => ({ name, value: scores[key] })) : [] }), [scores]);
  usePrint(before.url);
  useEffect(() => clearStage, []);

  return (
    <div className="roomy">
      <div ref={top}>
        <Gummy as="h1" lines={["Someone sent", "you a smile"]} className="verdict" />
        <p className="part-lead">
          From a screening on {formatDate(created_at)} at {clinic_name}, and they said yes to showing you
        </p>
        {/* Once you take the photo's line, the jaw drops its print and whitens along. */}
        <div className="mt-8" onPointerDown={() => setTaken(true)} onKeyDown={() => setTaken(true)}>
          <BeforeAfter before={before} after={after} name="Their photo" />
        </div>
        <p className="part-lead">Drag the line and only the teeth change, as a preview and not a promise</p>
      </div>
      {scores && (
        <Part
          id="score"
          act="chart"
          subject={chart}
          title={[`${scores.overall} out of 100`]}
          lead="A cosmetic summary, not a clinical measurement. The notes behind it stay with them"
        >
          <ScoreParts scores={scores} />
        </Part>
      )}
      <Part id="you" act="pose" title={["Now you"]} lead={EXAMPLE ? "Borrow a smile, there's no account to make" : "One photo from your phone is enough, and there's no account to make"}>
        <div className="mt-8">
          <TryIt />
        </div>
      </Part>
    </div>
  );
}

function TryIt({ variant }: { variant?: "secondary" }) {
  return (
    <Button asChild size="lg" variant={variant}>
      <Link to="/app/scan">Try a screening</Link>
    </Button>
  );
}
