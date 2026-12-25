import { Fragment } from "react";
import { ArrowUpRight } from "lucide-react";
import type { Evidence as Passage } from "@/lib/api";

/** Passages of the dental library, by the number that a plan cites them with. */
export function Evidence({ passages }: { passages: Passage[] }) {
  return (
    <dl className="mt-3 space-y-4 text-sm">
      {passages.map((e) => (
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
  );
}

/** Links to those passages. */
export function Cites({ numbers }: { numbers: number[] }) {
  return numbers.map((n) => (
    <a key={n} href={`#evidence-${n}`} className="font-semibold text-mark hover:underline">
      [{n}]
    </a>
  ));
}
