import { bent, fromLab, LINEAR, percentile, type Picture } from "./colour";
import type { Mouth } from "./mouth";

/** What a stain takes out of red, green and blue, next to each other. */
const STAIN = [0.1, 0.2, 0.3];
/** Teeth differ this much in colour without any stains. */
const SPARE = 0.1;
const COLUMNS = 40;

/** How much more red than blue a spot gives back. */
const brown = ({ data }: Picture, i: number) => Math.log((LINEAR[data[i * 4]] + 0.004) / (LINEAR[data[i * 4 + 2]] + 0.004));

/** How brown the body of each tooth is, from left to right: a tooth is only ever compared with itself and its neighbours. */
function bodies({ cut, tooth, lab, face }: Mouth): (x: number) => number {
  const reach = 3.5 * face.scale;
  const at = Float32Array.from({ length: COLUMNS + 1 }, (_, c) => {
    const middle = (c / COLUMNS) * cut.width;
    const all: number[] = [];
    for (let x = Math.max(0, Math.floor(middle - reach)); x < Math.min(cut.width, middle + reach); x += 2)
      for (let y = 0; y < cut.height; y += 2) {
        const i = y * cut.width + x;
        if (tooth[i] > 0.9 && lab[i * 3] > 45) all.push(brown(cut, i));
      }
    return all.length > 30 ? percentile(all, 0.4) : Infinity;
  });
  return (x) => {
    const c = Math.min(COLUMNS - 1, Math.floor((x / cut.width) * COLUMNS));
    const [a, b] = [at[c], at[c + 1]];
    if (a === Infinity || b === Infinity) return Math.min(a, b);
    return a + (b - a) * ((x / cut.width) * COLUMNS - c);
  };
}

/**
 * After a professional cleaning: spots that are browner than the body of their own tooth get part of the lost light back. The
 * strength comes from made-up people, photographed before and after one. It's meant to be hard to see: on real teeth a
 * cleaning changed the colour by only 1.0 (ΔE00; https://zenodo.org/record/3884147).
 */
export function cleaned(mouth: Mouth): Picture {
  const { cut, tooth } = mouth;
  const body = bodies(mouth);
  const data = new Uint8ClampedArray(cut.data);
  for (let i = 0; i < tooth.length; i++) {
    if (!tooth[i]) continue;
    const layer = Math.max(0, brown(cut, i) - body(i % cut.width) - SPARE) * tooth[i];
    if (layer) for (let c = 0; c < 3; c++) data[i * 4 + c] = Math.round(255 * bent(LINEAR[cut.data[i * 4 + c]] * Math.exp(layer * STAIN[c])));
  }
  return { ...cut, data };
}

/**
 * After whitening: lighter and less yellow, by about as much as in trials, which measured a change of 5.6 with weak gel and
 * 8.0 with strong gel a month later (ΔE; Kothari 2019, in table 3 of https://pmc.ncbi.nlm.nih.gov/articles/PMC10873745/).
 * What's in the shade stays there.
 */
export function whiter({ cut, tooth, lab, light }: Mouth): Picture {
  const data = new Uint8ClampedArray(cut.data);
  for (let i = 0; i < tooth.length; i++) {
    if (!tooth[i]) continue;
    const [l, a, b] = [lab[i * 3], lab[i * 3 + 1], lab[i * 3 + 2]];
    const k = tooth[i];
    const after = fromLab(l + (l + 16) * 0.05 * k, a - Math.max(0, a) * 0.4 * k, b - Math.max(0, Math.min(b * 0.45, 7)) * k, light);
    after.forEach((v, c) => (data[i * 4 + c] = Math.round(v)));
  }
  return { ...cut, data };
}
