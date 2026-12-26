import { useQuery } from "@tanstack/react-query";
import { Cites, Evidence } from "@/components/scan/Evidence";
import { Prose } from "@/components/Prose";
import { api, type Plan, type PlanStep, type Treatment } from "@/lib/api";
import { formatMoney, PLAN_STATUS } from "@/lib/labels";
import { cn } from "@/lib/utils";

const TONE = {
  neutral: "bg-muted",
  warn: "bg-amber-500/20 text-amber-900 dark:text-amber-200",
  good: "bg-mark text-card",
  bad: "bg-destructive text-destructive-foreground",
};

function Step({ step, name, treatment }: { step: PlanStep; name: string; treatment?: Treatment }) {
  const known = [treatment?.for_good, treatment?.afterwards].filter((q) => q != null);
  return (
    <div>
      <p className="text-lg font-bold leading-tight tracking-[-0.025em]">
        {name}
        {step.quantity > 1 && <span className="font-normal text-muted-foreground"> × {step.quantity}</span>}
      </p>
      <p className="mt-1 max-w-[56ch] text-muted-foreground">
        {step.rationale} <Cites numbers={step.citations} />
      </p>
      {known.map((q) => (
        <Prose key={q.text} text={q.text} className="mt-1 max-w-[56ch]" />
      ))}
    </div>
  );
}

/** A drafted plan with its costs and sources, as the patient sees it. */
export function CarePlanCard({ plan }: { plan: Plan }) {
  const status = PLAN_STATUS[plan.status];
  const alternatives = plan.draft?.alternatives ?? [];
  const { data: treatments } = useQuery({ queryKey: ["treatments"], queryFn: () => api.treatments(), staleTime: Infinity });
  const about = (step: PlanStep) => {
    const treatment = treatments?.find((t) => t.code === step.code);
    return { step, treatment, name: treatment?.name ?? step.code };
  };
  // The AI was handed more than it used. A patient only needs what the plan relies on.
  const cited = new Set([...(plan.draft?.steps ?? []), ...alternatives].flatMap((s) => s.citations));
  const sources = plan.evidence.filter((e) => cited.has(e.n));
  const { estimate } = plan;
  const unpriced = estimate?.unpriced ?? [];
  const range = (low: number, high: number) => `${formatMoney(low, estimate!.currency)} – ${formatMoney(high, estimate!.currency)}`;

  return (
    <div className="space-y-9">
      <div className="space-y-4">
        <span className={cn("inline-block rounded-full px-4 py-1.5 text-sm font-semibold", TONE[status.tone])}>
          {status.label}
          {plan.edited && ", with changes"}
        </span>
        {plan.review_notes && (
          <blockquote className="rounded-3xl bg-mark p-5 text-lg text-card">
            <span className="block text-sm font-semibold opacity-80">Your dentist says</span>
            {plan.review_notes}
          </blockquote>
        )}
        {plan.draft && <p className="max-w-[58ch] text-lg">{plan.draft.patient_summary}</p>}
      </div>

      {plan.draft && (
        <ol className="plan-steps">
          {plan.draft.steps.map((s) => (
            <li key={s.code}>
              <Step {...about(s)} />
            </li>
          ))}
        </ol>
      )}

      {estimate && estimate.lines.length + unpriced.length > 0 && (
        <div className="rounded-3xl bg-secondary/60 p-6">
          <h3 className="font-bold tracking-[-0.02em]">Indicative cost at {estimate.clinic}</h3>
          <table className="mt-3 w-full">
            <tbody>
              {estimate.lines.map((l) => (
                <tr key={l.code} className="border-b">
                  <td className="py-2">
                    {l.name}
                    {l.quantity > 1 && <span className="text-muted-foreground"> × {l.quantity}</span>}
                    {l.kind && <span className="block text-sm text-muted-foreground">{l.kind}</span>}
                  </td>
                  <td className="whitespace-nowrap py-2 pl-3 text-right tabular-nums">{range(l.low, l.high)}</td>
                </tr>
              ))}
              {unpriced.map((u) => (
                <tr key={u.code} className="border-b">
                  <td className="py-2">
                    {u.name}
                    {u.quantity > 1 && <span className="text-muted-foreground"> × {u.quantity}</span>}
                  </td>
                  <td className="py-2 pl-3 text-right">Price not listed</td>
                </tr>
              ))}
              <tr className="text-lg font-bold">
                <td className="pt-3">{unpriced.length ? "Total without unlisted prices" : "Total"}</td>
                <td className="whitespace-nowrap pl-3 pt-3 text-right tabular-nums">{range(estimate.total_low, estimate.total_high)}</td>
              </tr>
            </tbody>
          </table>
          {unpriced.length > 0 && <p className="mt-2">Ask the clinic what the unlisted treatments cost, because the real total will be higher</p>}
          <p className="mt-2 text-sm text-muted-foreground">{estimate.note}</p>
        </div>
      )}

      {alternatives.length > 0 && (
        <div className="space-y-4">
          <h3 className="font-bold tracking-[-0.02em]">Alternatives to discuss</h3>
          {alternatives.map((s) => (
            <Step key={s.code} {...about(s)} />
          ))}
        </div>
      )}

      {sources.length > 0 && (
        <details className="group">
          <summary className="cursor-pointer font-bold tracking-[-0.02em]">Where this comes from ({sources.length})</summary>
          <Evidence passages={sources} />
        </details>
      )}
    </div>
  );
}
