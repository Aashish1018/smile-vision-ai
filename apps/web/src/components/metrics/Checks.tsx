import { Check, X } from "lucide-react";
import type { Metrics } from "@/lib/api";
import { byKey, CHECKS, checkValue } from "./words";

type Results = NonNullable<Metrics["checks"]>["results"];

/** What the AI and the rules around it have to get right before a release: how it did, and the least it may do. */
export function Checks({ results }: { results: Results }) {
  return (
    <ul className="checks-list">
      {byKey(results, Object.keys(CHECKS), (r) => r.metric).map(({ metric, value, floor }) => {
        const [name, about] = CHECKS[metric] ?? [metric, ""];
        const passed = value >= floor;
        return (
          <li key={metric} data-missed={!passed || undefined}>
            {passed ? <Check aria-label="Passed" /> : <X aria-label="Missed" />}
            <div>
              <strong>{name}</strong>
              <span>{about}</span>
            </div>
            <p>
              <strong>{checkValue(metric, value)}</strong>
              <span>{floor >= 1 ? "nothing less" : `at least ${checkValue(metric, floor)}`}</span>
            </p>
            {floor < 1 && (
              <span className="bar">
                <i style={{ width: `${value * 100}%` }} />
                <b style={{ left: `${floor * 100}%` }} />
              </span>
            )}
          </li>
        );
      })}
    </ul>
  );
}
