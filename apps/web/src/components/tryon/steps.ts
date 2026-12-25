import type { Change, Step } from "@/tryon/change";

const PLACE = ["front tooth", "second tooth", "canine"];
const rowOf = (fdi: number) => (fdi < 30 ? "upper" : "lower");
const placeOf = (fdi: number) => `${PLACE[(fdi % 10) - 1]} (${fdi})`;
/** A front tooth in plain words, with its number. Left and right are the patient's, not the picture's. */
export const nameOf = (fdi: number) => `${rowOf(fdi)} ${fdi > 20 && fdi < 40 ? "left" : "right"} ${placeOf(fdi)}`;

const MOVES = {
  down: (by: number) => `comes down about ${by} mm`,
  up: (by: number) => `goes up about ${by} mm`,
  out: (by: number) => `comes out from behind its neighbour, by about ${by} mm`,
  upright: (by: number) => `straightens up by about ${by} degrees`,
};

/** One thing that you see when the teeth go into line. */
export function inWords({ kind, upper, teeth, by }: Step): string {
  if (kind !== "gap") return `${teeth ? `The ${nameOf(teeth[0])}` : `A tooth in the ${upper ? "upper" : "lower"} row`} ${MOVES[kind](by)}`;
  if (!teeth) return `A gap of about ${by} mm in the ${upper ? "upper" : "lower"} row closes`;
  const [a, b] = teeth;
  const middle = a % 10 === 1 && b % 10 === 1;
  const who = middle ? `the two ${rowOf(a)} front teeth (${a} and ${b})` : `the ${nameOf(a % 10 < b % 10 ? a : b)} and the ${placeOf(a % 10 < b % 10 ? b : a)}`;
  return `The gap of about ${by} mm between ${who} closes`;
}

/** More than this is a list that nobody reads. */
const MOST = 5;

/** What happens on the way into line: one sentence for all of it, the steps by themselves, and what stays as it is. Nothing that a photo can't tell. */
export function intoLine(change: Change | null): { lead: string; steps: string[]; stays?: string } {
  if (!change) return { lead: "In this photo we can't tell where each tooth would go, so we don't guess. One from the front and from closer up may do it", steps: [] };
  const { steps, unseen } = change;
  const [last, ...others] = unseen.map((fdi) => `the ${nameOf(fdi)}`).reverse();
  return {
    lead: steps.length ? "The same teeth, moved into line" : "The front teeth already look straight, so there's little to see here",
    steps: [...steps.slice(0, MOST).map(inWords), ...(steps.length > MOST ? [`And ${steps.length - MOST} smaller ${steps.length - MOST > 1 ? "moves" : "move"}`] : [])],
    stays: last && `Not seen clearly in this photo, so nothing happens to ${others.length ? `${others.reverse().join(", ")} or ${last}` : last}`,
  };
}
