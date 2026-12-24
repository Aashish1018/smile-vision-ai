import { Fragment, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { ArrowUpRight } from "lucide-react";
import { api, type Plan, type PlanStep } from "@/lib/api";
import { formatMoney, PLAN_STATUS } from "@/lib/labels";
import { cn } from "@/lib/utils";

const TONE = {
  neutral: "bg-muted",
  warn: "bg-amber-500/20 text-amber-900 dark:text-amber-200",
  good: "bg-mark text-card",
  bad: "bg-destructive text-destructive-foreground",
};

function Step({ step, name }: { step: PlanStep; name: string }) {
  return (
    <div>
      <p className="text-lg font-bold leading-tight tracking-[-0.025em]">
        {name}
        {step.quantity > 1 && <span className="font-normal text-muted-foreground"> × {step.quantity}</span>}
      </p>
      <p className="mt-1 max-w-[56ch] text-muted-foreground">
        {step.rationale}{" "}
        {step.citations.map((n) => (
          <a key={n} href={`#evidence-${n}`} className="font-semibold text-mark hover:underline">
            [{n}]
          </a>
        ))}
      </p>
    </div>
  );
}

/** A drafted plan with its costs and sources. The dentist's page adds its own controls as `actions`. */
export function CarePlanCard({ plan, actions }: { plan: Plan; actions?: ReactNode }) {
  const status = PLAN_STATUS[plan.status];
  const alternatives = plan.draft?.alternatives ?? [];
  const { data: treatments } = useQuery({ queryKey: ["treatments"], queryFn: () => api.treatments(), staleTime: Infinity });
  const nameOf = (code: string) => treatments?.find((t) => t.code === code)?.name ?? code;
  const { estimate } = plan;
  const range = (low: number, high: number) => `${formatMoney(low, estimate!.currency)} – ${formatMoney(high, estimate!.currency)}`;

  return (
    <div className="space-y-9">
      <div className="space-y-4">
        <span className={cn("inline-block rounded-full px-4 py-1.5 text-sm font-semibold", TONE[status.tone])}>{status.label}</span>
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
              <Step step={s} name={nameOf(s.code)} />
            </li>
          ))}
        </ol>
      )}

      {estimate && estimate.lines.length > 0 && (
        <div className="rounded-3xl bg-secondary/60 p-6">
          <h3 className="font-bold tracking-[-0.02em]">Indicative cost at {estimate.clinic}</h3>
          <table className="mt-3 w-full">
            <tbody>
              {estimate.lines.map((l) => (
                <tr key={l.code} className="border-b">
                  <td className="py-2">
                    {l.name}
                    {l.quantity > 1 && <span className="text-muted-foreground"> × {l.quantity}</span>}
                  </td>
                  <td className="whitespace-nowrap py-2 pl-3 text-right tabular-nums">{range(l.low, l.high)}</td>
                </tr>
              ))}
              <tr className="text-lg font-bold">
                <td className="pt-3">Total</td>
                <td className="whitespace-nowrap pl-3 pt-3 text-right tabular-nums">{range(estimate.total_low, estimate.total_high)}</td>
              </tr>
            </tbody>
          </table>
          <p className="mt-2 text-sm text-muted-foreground">{estimate.note}</p>
        </div>
      )}

      {alternatives.length > 0 && (
        <div className="space-y-4">
          <h3 className="font-bold tracking-[-0.02em]">Alternatives to discuss</h3>
          {alternatives.map((s) => (
            <Step key={s.code} step={s} name={nameOf(s.code)} />
          ))}
        </div>
      )}

      {plan.evidence.length > 0 && (
        <details className="group">
          <summary className="cursor-pointer font-bold tracking-[-0.02em]">Where this comes from ({plan.evidence.length})</summary>
          <dl className="mt-3 space-y-4 text-sm">
            {plan.evidence.map((e) => (
              <Fragment key={e.n}>
                <dt id={`evidence-${e.n}`} className="scroll-mt-[50svh] font-semibold">
                  [{e.n}] {e.title}: {e.heading}
                  {e.url && (
                    <a href={e.url} target="_blank" rel="noreferrer" className="ml-1.5 inline-flex text-mark" aria-label={`Open the source of ${e.title}`}>
                      <ArrowUpRight size={15} />
                    </a>
                  )}
                </dt>
                <dd className="!mt-1 line-clamp-3 max-w-[64ch] text-muted-foreground">{e.text}</dd>
              </Fragment>
            ))}
          </dl>
        </details>
      )}

      {actions}
    </div>
  );
}
