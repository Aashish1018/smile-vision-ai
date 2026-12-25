import { useEffect, useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { Gummy } from "@/components/Gummy";
import { Bars } from "@/components/metrics/Bars";
import { Checks } from "@/components/metrics/Checks";
import { Waits } from "@/components/metrics/Waits";
import { agreement, asColumns, duration, idOf, inOrder, percent, sorted } from "@/components/metrics/words";
import { PageError } from "@/components/PageError";
import { count } from "@/components/scan/notes";
import { ClinicPicker } from "@/components/shell/ClinicPicker";
import { Part } from "@/components/shell/Part";
import { Skeleton } from "@/components/ui/skeleton";
import { api, EXAMPLE, type Metrics } from "@/lib/api";
import { formatDate } from "@/lib/labels";
import { clearStage } from "@/stage/store";
import { useAct } from "@/stage/useAct";
import "@/components/metrics/metrics.css";

/** How the AI is doing, in the order that matters: do dentists agree with it, how long does it take, and is it tested. */
export default function MetricsPage() {
  const { data, error, refetch } = useQuery({ queryKey: ["metrics"], queryFn: api.metrics, refetchInterval: 30_000 });
  useEffect(() => clearStage, []);
  if (error && !data) return <PageError error={error} onRetry={refetch} />;
  if (!data) return <Skeleton className="h-[60svh] rounded-[2rem]" />;
  return <Numbers data={data} />;
}

function Numbers({ data }: { data: Metrics }) {
  const { llm, triage, plans: stamped, plans_edited } = data;
  const plans = useMemo(() => agreement({ plans: stamped, plans_edited }), [stamped, plans_edited]);
  const photos = useMemo(() => sorted({ triage }), [triage]);
  const kinds = useMemo(() => inOrder(llm), [llm]);

  // One chart per part. The jaw's front teeth are the columns, so between two parts they only change their height.
  const drafts = useMemo(() => ({ columns: asColumns(plans.shares) }), [plans]);
  const showed = useMemo(() => ({ columns: asColumns(photos.shares) }), [photos]);
  const top = useAct<HTMLDivElement>(plans.all ? "chart" : "hello", plans.all ? drafts : undefined);

  return (
    <div className="roomy">
      <div ref={top}>
        <Gummy as="h1" lines={plans.lines} className="verdict" />
        <p className="part-lead">{plans.lead}</p>
        <div className="mt-5">
          <ClinicPicker />
        </div>
        {plans.all > 0 && <Bars shares={plans.shares} all={plans.all} />}
        {plans.waiting > 0 && (
          <p className="mt-5 font-semibold">
            <Link to="/clinic" className="text-mark hover:underline">
              {count(plans.waiting, "draft")} waiting for a stamp
            </Link>
          </p>
        )}
      </div>

      {kinds.length > 0 ? (
        <Waits kinds={kinds} />
      ) : (
        <Part
          id="waits"
          act="hello"
          title={EXAMPLE ? ["No AI online"] : ["No calls to the AI", `in ${data.window_days} days`]}
          lead={
            EXAMPLE ? (
              "We wrote the notes and the drafts ourselves, so there's nothing to time"
            ) : (
              <>
                <Link to="/app/scan" className="font-semibold text-mark hover:underline">
                  Screen a photo
                </Link>{" "}
                and this is where you see how long it took
              </>
            )
          }
        />
      )}

      {photos.all > 0 && (
        <Part
          id="photos"
          act="chart"
          subject={showed}
          title={photos.lines}
          lead={`Fixed rules sort them, not the AI. ${
            data.preview_rate === 1
              ? "Every one could be turned into a whitening preview"
              : `A whitening preview was possible for ${percent(data.preview_rate, 1)}%, and the rest got none rather than a bad one`
          }`}
        >
          <Bars shares={photos.shares} all={photos.all} />
        </Part>
      )}

      {data.checks && (
        <Part
          id="checks"
          act="smile"
          title={["What it has to", "get right first"]}
          lead={`${data.checks.cases} test cases run on every change to the code, and a result below its floor fails the build. These are from ${formatDate(`${data.checks.ran_on}T00:00`)}`}
        >
          <Checks results={data.checks.results} />
        </Part>
      )}

      {kinds.length > 0 && (
        <details className="mt-14">
          <summary className="cursor-pointer text-lg font-bold tracking-[-0.02em]">Every number</summary>
          <div className="numbers" role="region" aria-label="Every number" tabIndex={0}>
            <table>
              <thead>
                <tr>
                  {["Operation", "Model", "Calls", "Success", "p50", "p95", "Repairs", "Tokens in", "Tokens out"].map((h) => (
                    <th key={h} scope="col">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {kinds.map((k) => (
                  <tr key={idOf(k)}>
                    <th scope="row">{k.operation}</th>
                    <td>{k.model}</td>
                    <td>{k.calls}</td>
                    <td>{percent(k.success_rate, 1)}%</td>
                    <td>{duration(k.p50_ms)}</td>
                    <td>{duration(k.p95_ms)}</td>
                    <td>{k.avg_repairs.toFixed(2)}</td>
                    <td>{k.prompt_tokens.toLocaleString()}</td>
                    <td>{k.completion_tokens.toLocaleString()}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="max-w-[60ch] text-sm text-muted-foreground">
            From the last {data.window_days} days and all clinics, while plans and photos are only this clinic's. A repair is a second try after an answer in the wrong shape. Every
            call can also be sent on as an OpenTelemetry trace
          </p>
        </details>
      )}
    </div>
  );
}
