import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { Gummy } from "@/components/Gummy";
import { inWords, priceOf } from "@/components/solutions/options";
import { Sources } from "@/components/solutions/Sources";
import { Button } from "@/components/ui/button";
import type { Article, Clinic, Treatment } from "@/lib/api";
import { formatMoney } from "@/lib/labels";
import type { Change } from "@/tryon/straight";

/** What there is to see when the teeth go into line, and nothing that a photo can't tell. */
function intoLine(change: Change | null): string {
  if (!change) return "In this photo we can't tell one tooth from the next, so we don't guess. One from closer up, with more light, may do it";
  if (change.gap) return `Your own upper front teeth, moved into line. The gap of about ${change.gap} mm between them closes`;
  return change.little ? "Your upper front teeth already look straight, so there's little to see here" : "Your own upper front teeth, moved into line";
}

/** What each look stands for in the catalogue. Where there are two ways to get there, the shorter list comes first. */
const WAYS = { cleaned: ["CLEAN"], straight: ["BRACES", "ALIGNERS"], whiter: ["WHITEN_HOME", "WHITEN_OFFICE"] };

const SHORT: Record<string, string> = {
  CLEAN: "Professional cleaning",
  BRACES: "Fixed braces",
  ALIGNERS: "Clear aligners",
  WHITEN_HOME: "Whitening at home, with a dentist",
  WHITEN_OFFICE: "Whitening in the clinic",
};

interface Props {
  /** Null where the teeth couldn't be told apart. */
  change: Change | null;
  own: boolean;
  treatments: Treatment[];
  articles: Article[];
  clinics: Clinic[];
  clinic?: Clinic;
  /** The prices are still those of the clinic before. */
  waiting: boolean;
  /** The prices didn't arrive. The looks don't need them. */
  failed: boolean;
  onRetry: () => void;
  onClinic: (slug: string) => void;
  onAgain: () => void;
}

/** What you're looking at, one look after the other. Scrolling through this is what changes the picture. */
export function Looks({ change, own, treatments, articles, clinics, clinic, waiting, failed, onRetry, onClinic, onAgain }: Props) {
  const of = (code: string) => treatments.find((t) => t.code === code);
  const total = clinic && !waiting && sum(Object.values(WAYS).map((codes) => codes.flatMap((c) => of(c) ?? [])));
  const look = (key: keyof typeof WAYS, title: string, lead: string, cannot: string) => {
    const ways = WAYS[key].flatMap((code) => of(code) ?? []);
    const about = articles.filter((a) => ways.some((t) => t.article === a.slug));
    return (
      <Look title={title} lead={lead}>
        {failed && <p className="look-cannot font-semibold">The price didn't load</p>}
        <ul className="look-ways">
          {ways.map((t) => (
            <Way key={t.code} treatment={t} currency={clinic?.currency} waiting={waiting} />
          ))}
        </ul>
        <p className="look-cannot">{cannot}</p>
        {about[0] && <Sources of={about[0]} />}
      </Look>
    );
  };
  return (
    <>
      <Look as="h1" title={own ? "This is you, today" : "A borrowed smile"} lead="Now scroll slowly, and watch the teeth">
        {clinic && (
          <label className="pick">
            Prices at
            <select value={clinic.slug} onChange={(e) => onClinic(e.target.value)}>
              {clinics.map((c) => (
                <option key={c.slug} value={c.slug}>
                  {c.name}
                </option>
              ))}
            </select>
          </label>
        )}
        {failed && (
          <p role="alert" className="mt-5 flex flex-wrap items-center gap-4 font-semibold">
            The prices didn't load
            <Button size="sm" variant="secondary" onClick={onRetry}>
              Try again
            </Button>
          </p>
        )}
        <p className="mt-4 max-w-[46ch] text-sm text-muted-foreground">
          {own ? "Your photo stays on this device, nothing is uploaded" : "One of three people we made up on a computer"}
        </p>
      </Look>
      {look(
        "cleaned",
        "A good clean",
        "Tartar and surface stains come off. How much you see depends on how much was there",
        "It doesn't move your teeth, or change the colour they have by themselves",
      )}
      {look(
        "straight",
        "Into line",
        intoLine(change),
        "It doesn't change their colour or mend a chip, and a retainer has to keep them there. Your lower teeth stay as they are in this picture",
      )}
      {look(
        "whiter",
        "A shade whiter",
        "About as much as people got in studies, a month later. It lasts 6 months to 3 years",
        "It doesn't move your teeth, and crowns, veneers and fillings keep their colour",
      )}
      <section className="part">
        <Gummy lines={["All of it"]} className="part-title" />
        <p className="part-lead">
          {total && clinic
            ? `${formatMoney(total[0], clinic.currency)} to ${formatMoney(total[1], clinic.currency)} for all three at ${clinic.name}. Or one of them, or none: nothing here is urgent, and waiting is fine too`
            : "Or one of them, or none: nothing here is urgent, and waiting is fine too"}
        </p>
        <div className="mt-7 flex flex-wrap gap-3">
          <Button asChild size="lg">
            <Link to="/app/solutions">See how each is done</Link>
          </Button>
          <Button size="lg" variant="secondary" onClick={onAgain}>
            Try another photo
          </Button>
        </div>
        <p className="mt-5 max-w-[52ch] text-sm text-muted-foreground">
          An example, not a prediction of your result. A dentist decides what fits, and what comes first
        </p>
      </section>
    </>
  );
}

function Look({ as, title, lead, children }: { as?: "h1"; title: string; lead: string; children: ReactNode }) {
  return (
    <section className="look" data-look>
      <Gummy as={as} lines={[title]} className={as ? "verdict" : "part-title"} />
      <p className="part-lead">{lead}</p>
      {children}
    </section>
  );
}

function Way({ treatment, currency, waiting }: { treatment: Treatment; currency?: string; waiting: boolean }) {
  const price = currency && priceOf(treatment, currency);
  return (
    <li>
      <strong>{SHORT[treatment.code] ?? treatment.name}</strong>
      <span>{inWords(treatment.duration)}</span>
      <b aria-busy={waiting}>{waiting ? "…" : price ? price.range : "Price not listed"}</b>
    </li>
  );
}

/** The least and the most for one way of each kind. Nothing if a clinic doesn't name all of its prices. */
function sum(kinds: Treatment[][]): [number, number] | null {
  const lows = kinds.map((ways) => Math.min(...ways.map((t) => t.low ?? NaN)));
  const highs = kinds.map((ways) => Math.max(...ways.map((t) => t.high ?? NaN)));
  const add = (v: number[]) => v.reduce((a, b) => a + b, 0);
  return Number.isFinite(add(lows)) && Number.isFinite(add(highs)) ? [add(lows), add(highs)] : null;
}
