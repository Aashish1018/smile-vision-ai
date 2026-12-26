import { useEffect, useId, useState } from "react";
import { ReactCompareSlider, ReactCompareSliderImage } from "react-compare-slider";
import { Link } from "react-router-dom";
import { Gummy } from "@/components/Gummy";
import { Handle } from "@/components/scan/BeforeAfter";
import { inWords, priceOf } from "@/components/solutions/options";
import { Button } from "@/components/ui/button";
import { aiHeaders, aiReady, useAiChoice } from "@/lib/ai";
import { api, ApiError, type Clinic, type PaintedLook, type Treatment } from "@/lib/api";
import { partOf, printOf } from "./cut";
import { forget, keep, paintingsOf, type Painting } from "./kept";
import "@/components/capture/capture.css";
import "@/components/tryon/tryon.css";

/** What one costs with today's model: 4.3 to 4.5 US cents, measured in December 2026. */
const PRICE = "about ₹4";

/** Every look, the treatments in the catalogue that lead to it, and what those can't do. */
const LOOKS: Record<PaintedLook, { name: string; codes: string[]; but: string }> = {
  cleaned: { name: "Cleaned", codes: ["CLEAN"], but: "It doesn't move your teeth, or change the colour they have by themselves" },
  straight: { name: "Straight", codes: ["BRACES", "ALIGNERS"], but: "It doesn't change their colour or mend a chip, and a retainer has to keep them there" },
  closed: { name: "Gap closed", codes: ["BONDING"], but: "Composite chips and stains more easily than porcelain, and lasts 3 to 10 years" },
  veneers: { name: "Veneers", codes: ["VENEER"], but: "This can't be undone. Some enamel comes off for good, and every 10 to 15 years they need replacing" },
  whiter: { name: "Whiter", codes: ["WHITEN_HOME", "WHITEN_OFFICE"], but: "It doesn't move your teeth, and crowns, veneers and fillings keep their colour" },
};
const NAMES = Object.keys(LOOKS) as PaintedLook[];

interface Props {
  photo: HTMLCanvasElement;
  /** The person's own, and not one of the people we made up. */
  own: boolean;
  /** Nothing while another clinic's prices are on their way. */
  treatments?: Treatment[];
  clinic?: Clinic;
}

/**
 * A look that an AI paints on the teeth, for whoever has a key for one that can. Today that's Google's (services/api painting/painter.py),
 * and the page doesn't name it, because that may change. It's the only part of the try-on that sends
 * a photo anywhere, and that costs money. So it takes a press every time, never tries again by itself, and keeps what it gets.
 */
export function Painted({ photo, own, treatments = [], clinic }: Props) {
  const painter = useAiChoice("google"); // also if another AI looks at the photos
  const [look, setLook] = useState<PaintedLook>("straight");
  const [paintings, setPaintings] = useState<Painting[]>(); // nothing until we know what there is already
  const [busy, setBusy] = useState<string>();
  const [problem, setProblem] = useState<{ look: PaintedLook; says: string; code?: string }>();
  const group = useId();

  useEffect(() => {
    let here = true;
    const before = async () => paintingsOf(printOf(photo));
    void before().catch(() => []).then((all) => here && setPaintings(all));
    return () => {
      here = false;
    };
  }, [photo]);

  const paint = async () => {
    setProblem(undefined);
    setBusy("Finding your teeth");
    try {
      const found = await import("@/teeth").then((finder) => finder.examine(photo)).catch(() => null);
      if (!found?.teeth.length) throw new Error("We couldn't find teeth in this photo, so nothing was sent");
      const part = await partOf(photo, found.teeth);
      setBusy(`AI is painting “${LOOKS[look].name}”, that takes about 10 seconds`);
      const painted = await api.paint(part.photo, part.teeth, look, aiHeaders(painter));
      const painting = { at: Date.now(), look, print: printOf(photo), before: part.photo, teeth: painted };
      await keep(painting).catch(() => {}); // it's paid for, so it shows even where a browser keeps nothing
      setPaintings((all = []) => [...all, painting]);
    } catch (error) {
      setProblem({ look, says: error instanceof Error ? error.message : "That didn't work", code: error instanceof ApiError ? error.code : undefined });
    } finally {
      setBusy(undefined);
    }
  };
  const remove = (painting: Painting) => {
    void forget(painting).catch(() => {});
    setPaintings((all) => all?.filter((one) => one !== painting));
  };

  const { codes, but } = LOOKS[look];
  const painting = paintings?.filter((one) => one.look === look).pop();
  return (
    <section className="part">
      <Gummy lines={["Painted by AI"]} className="part-title" />
      <p className="part-lead">The looks above are drawn on your device. AI can paint one that's closer to a real photo, and a closed gap or veneers too</p>
      <fieldset className="mt-6">
        <legend className="sr-only">Which look</legend>
        <div className="flex flex-wrap gap-2">
          {NAMES.map((name) => (
            <label key={name} className="choice font-bold">
              <input type="radio" name={group} checked={name === look} onChange={() => setLook(name)} />
              {LOOKS[name].name}
            </label>
          ))}
        </div>
      </fieldset>
      <ul className="look-ways">
        {treatments
          .filter((t) => codes.includes(t.code))
          .map((t) => {
            const price = clinic && priceOf(t, clinic.currency);
            return (
              <li key={t.code}>
                <strong>{t.name}</strong>
                <span>{inWords(t.duration)}</span>
                <b>{price ? `${price.range}${t.unit === "tooth" ? " a tooth" : ""}` : "Price not listed"}</b>
              </li>
            );
          })}
      </ul>
      <p className="look-cannot">{but}</p>

      {painting ? (
        <Result key={painting.at} painting={painting} own={own} onDelete={() => remove(painting)} />
      ) : !aiReady(painter) ? (
        <div className="mt-6">
          <p className="font-semibold">This needs your own AI key, with billing switched on</p>
          <Button asChild variant="secondary" className="mt-4">
            <Link to="/app/scan">Add your key</Link>
          </Button>
          <p className="mt-3 max-w-[52ch] text-sm text-muted-foreground">Add it on the scan page, where you pick the AI. The one that can paint says so there, and a picture costs you {PRICE}</p>
        </div>
      ) : (
        paintings && (
          <div className="mt-6">
            <Button size="lg" onClick={() => void paint()} disabled={!!busy}>
              Paint it for {PRICE}
            </Button>
            <p className="mt-4 max-w-[52ch] text-sm text-muted-foreground">
              The part of {own ? "your" : "this"} photo around the mouth then goes to the company your key is from, and it charges you {PRICE}. We keep
              nothing, but that company may hold on to it for a while to look for misuse. The picture stays in this browser. For adults only
            </p>
          </div>
        )
      )}
      {busy && (
        <p role="status" className="mt-5 animate-pulse font-semibold">
          {busy}
        </p>
      )}
      {problem?.look === look && (
        <p role="alert" className="mt-5 rounded-3xl bg-secondary p-5 font-semibold">
          {problem.says}
          {problem.code === "ai_key" && (
            <Link to="/app/scan" className="mt-1 block text-mark underline underline-offset-4">
              Change your key
            </Link>
          )}
        </p>
      )}
    </section>
  );
}

function Result({ painting, own, onDelete }: { painting: Painting; own: boolean; onDelete: () => void }) {
  const [before, teeth] = [useUrl(painting.before), useUrl(painting.teeth)];
  const today = own ? "Your teeth today" : "These teeth today";
  return (
    <div className="mt-6">
      <ReactCompareSlider
        className="rounded-[2rem]"
        handle={<Handle />}
        itemOne={<ReactCompareSliderImage src={before} alt={today} />}
        itemTwo={
          <div className="relative">
            <ReactCompareSliderImage src={before} alt="" />
            <img src={teeth} alt={`The same teeth, painted by AI: ${LOOKS[painting.look].name}`} className="absolute inset-0 size-full" />
          </div>
        }
      />
      <p className="mt-4 max-w-[52ch] font-semibold">An example that AI painted, not a prediction of your result. A dentist decides what fits</p>
      <p className="mt-2 flex max-w-[52ch] flex-wrap items-center gap-x-4 gap-y-2 text-sm text-muted-foreground">
        It's kept in this browser, so looking at it again costs nothing
        <Button size="sm" variant="secondary" onClick={onDelete}>
          Delete it
        </Button>
      </p>
    </div>
  );
}

/** A picture as an address that an <img> can show, for as long as it's on screen. */
function useUrl(picture: Blob) {
  const [url, setUrl] = useState<string>();
  useEffect(() => {
    const made = URL.createObjectURL(picture);
    setUrl(made);
    return () => URL.revokeObjectURL(made);
  }, [picture]);
  return url;
}
