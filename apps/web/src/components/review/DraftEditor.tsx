import { Minus, Plus, X } from "lucide-react";
import { Grow } from "@/components/Grow";
import { Cites } from "@/components/scan/Evidence";
import { EXAMPLE, type PlanDraft, type Treatment } from "@/lib/api";
import { setStage } from "@/stage/store";
import { addStep, amount, changeStep, costOf, money, MOST, removeStep } from "./edit";

/** The AI's draft, for the dentist to change: every word, every number, and what's in it at all. */
export function DraftEditor({ draft, original, treatments, menu, currency, onChange, noteFor }: {
  draft: PlanDraft;
  original: PlanDraft;
  treatments: Treatment[];
  /** The treatments that can be added. */
  menu: Treatment[];
  /** Null when there are no prices yet, because a visit comes first. */
  currency: string | null;
  onChange: (draft: PlanDraft) => void;
  /** The number of the note that a treatment is for. */
  noteFor: (treatment?: Treatment) => number | null;
}) {
  const find = (code: string) => treatments.find((t) => t.code === code);
  const add = (code: string) => onChange(addStep(draft, find(code)!, treatments, original));
  const full = draft.steps.length >= MOST.steps;
  const others = draft.alternatives ?? [];
  const inUse = [...draft.steps, ...others].map((s) => s.code);
  return (
    <>
      <ol className="steps" onPointerLeave={() => setStage({ hinted: null })}>
        {draft.steps.map((step, i) => {
          const treatment = find(step.code);
          const name = treatment?.name ?? step.code;
          const cost = costOf(step, treatments);
          return (
            <li key={step.code} onPointerEnter={(e) => e.pointerType === "mouse" && setStage({ hinted: noteFor(treatment) })}>
              <span className="steps-n">{i + 1}</span>
              <div className="min-w-0">
                <h3>{name}</h3>
                <Grow
                  aria-label={`Why: ${name}`}
                  value={step.rationale}
                  maxLength={MOST.words}
                  onChange={(e) => onChange(changeStep(draft, step.code, { rationale: e.target.value }))}
                />
                <p className="steps-money">
                  <span className="stepper">
                    <button type="button" aria-label={`Less: ${name}`} disabled={step.quantity <= 1} onClick={() => onChange(changeStep(draft, step.code, { quantity: step.quantity - 1 }))}>
                      <Minus />
                    </button>
                    <span aria-live="polite">{amount(step.quantity, treatment?.unit ?? "time")}</span>
                    <button type="button" aria-label={`More: ${name}`} disabled={step.quantity >= MOST.ofOne} onClick={() => onChange(changeStep(draft, step.code, { quantity: step.quantity + 1 }))}>
                      <Plus />
                    </button>
                  </span>
                  {currency && <span>{cost ? money(cost, currency) : "No price on your sheet"}</span>}
                  {step.citations.length > 0 && (
                    <span>
                      <Cites numbers={step.citations} />
                    </span>
                  )}
                </p>
              </div>
              <button type="button" className="steps-x" aria-label={`Remove ${name}`} disabled={draft.steps.length === 1} onClick={() => onChange(removeStep(draft, step.code, original))}>
                <X />
              </button>
            </li>
          );
        })}
      </ol>

      {others.length > 0 && (
        <div className="others">
          <h3>{EXAMPLE ? "We" : "The AI"} also thought of</h3>
          <ul>
            {others.map((step) => (
              <li key={step.code}>
                <span>
                  <strong>{find(step.code)?.name ?? step.code}</strong> {step.rationale}
                </span>
                <button type="button" disabled={full} onClick={() => add(step.code)}>
                  <Plus /> Add
                  <span className="sr-only"> {find(step.code)?.name}</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      <label className="pick mt-4">
        <span className="sr-only">Add a step</span>
        <select value="" disabled={full} onChange={(e) => add(e.target.value)}>
          <option value="">{full ? "Six steps are the most" : "Add a step"}</option>
          {menu
            .filter((t) => !inUse.includes(t.code))
            .map((t) => (
              <option key={t.code} value={t.code}>
                {t.name}
              </option>
            ))}
        </select>
      </label>
    </>
  );
}
