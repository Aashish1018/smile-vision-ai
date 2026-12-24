import { useMemo } from "react";
import { Link } from "react-router-dom";
import { ApiImage } from "@/components/ApiImage";
import { toNotes } from "@/components/scan/notes";
import type { Scan } from "@/lib/api";
import { formatDate, PLAN_STATUS } from "@/lib/labels";
import { isTall } from "@/lib/screen";
import { setStage } from "@/stage/store";
import { useAct } from "@/stage/useAct";
import { inShort } from "./trend";

/** One earlier scan. While you point at it, or scroll past it on a phone, the jaw shows what was noticed then. */
export function ScanCard({ scan, clinic }: { scan: Scan; clinic?: string }) {
  const subject = useMemo(() => ({ notes: toNotes(scan.findings) }), [scan.findings]);
  const ref = useAct<HTMLLIElement>("map", subject, isTall());
  const peek = () => setStage({ peek: subject.notes });
  return (
    <li ref={ref}>
      <Link to={`/app/scans/${scan.id}`} className="scan" onPointerEnter={(e) => e.pointerType === "mouse" && peek()} onFocus={() => !isTall() && peek()}>
        <ApiImage path={`/api/scans/${scan.id}/image/original`} alt="" className="scan-photo" />
        <span className="min-w-0">
          <span className="block text-sm text-muted-foreground">
            {formatDate(scan.created_at)}
            {clinic && <span className="max-sm:hidden">. {clinic}.</span>}
          </span>
          <strong className="mt-0.5 block text-xl font-bold leading-tight tracking-[-0.025em]">{inShort(scan)}</strong>
          {scan.plan && <span className="mt-1 block text-sm">{PLAN_STATUS[scan.plan.status].label}</span>}
        </span>
        {scan.scores && (
          <b className="scan-score" aria-label={`Score ${scan.scores.overall} out of 100`}>
            {scan.scores.overall}
          </b>
        )}
      </Link>
    </li>
  );
}
