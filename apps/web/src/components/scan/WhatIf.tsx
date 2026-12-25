import { useQuery } from "@tanstack/react-query";
import { inWords } from "@/components/solutions/options";
import { api, type Scan } from "@/lib/api";
import { formatMoney } from "@/lib/labels";
import { costFor, lift, lifts, pick, scoreWith } from "@/lib/score";
import { Ten } from "./Ten";

/** Tick what you'd have done, and the score and the price add up. The clinic's own prices, for the teeth in the notes. */
export function WhatIf({ scan, picked, onPick }: { scan: Scan; picked: string[]; onPick: (codes: string[]) => void }) {
  const { data: clinics } = useQuery({ queryKey: ["clinics"], queryFn: api.clinics, staleTime: Infinity });
  const { data: treatments } = useQuery({ queryKey: ["treatments", scan.clinic], queryFn: () => api.treatments(scan.clinic), staleTime: Infinity });
  const clinic = clinics?.find((c) => c.slug === scan.clinic);
  if (!clinic || !treatments) return <div className="whatif h-64 animate-pulse rounded-[1.8rem] bg-muted" />;

  const { deductions } = scan;
  const now = scoreWith(deductions).overall;
  const then = scoreWith(deductions, picked).overall;
  const range = (low: number, high: number) => `${formatMoney(low, clinic.currency)} to ${formatMoney(high, clinic.currency)}`;
  const costs = treatments.filter((t) => picked.includes(t.code)).map((t) => costFor(t, scan));
  const known = costs.filter((c) => c !== null);
  const sum = (of: "low" | "high") => known.reduce((all, c) => all + c[of], 0);
  return (
    <div className="whatif">
      <div className="whatif-now" role="status">
        <p>
          <b>{now}</b>
          {then !== now && (
            <>
              <i>to</i>
              <b>{then}</b>
            </>
          )}
          <small>out of 10</small>
        </p>
        <Ten now={now} then={then} />
        <p className="font-semibold">
          {!picked.length ? "Tick one to see what it would do"
          : known.length ? `${range(sum("low"), sum("high"))} at ${clinic.name}${known.length < costs.length ? ", plus what has no listed price" : ""}`
          : `${clinic.name} hasn't listed a price`}
        </p>
      </div>
      <ul className="mt-3 space-y-2">
        {lifts(deductions, treatments).map(({ code, name, duration, requires_exam }, i, all) => {
          const on = picked.includes(code);
          const by = lift(deductions, code, picked.filter((c) => c !== code));
          const cost = costFor(all[i], scan);
          return (
            <li key={code}>
              <label className="whatif-row">
                <input type="checkbox" checked={on} onChange={() => onPick(pick(deductions, picked, code))} />
                <span className="min-w-0">
                  <strong>{name.replace(/\s*\(.*?\)|\s*\/.*$/g, "")}</strong>
                  <small>
                    {inWords(duration)}
                    {requires_exam && ", after an exam"}
                  </small>
                </span>
                <span className="whatif-price">
                  {cost ? range(cost.low, cost.high) : "Price not listed"}
                  {cost?.of && <small>{cost.of}</small>}
                </span>
                <span className="whatif-by">{`+${by}`}</span>
              </label>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
