import type { Texture } from "three";
import { satinUniforms } from "@/jaw/three/satinUniforms";

/** What the backdrop paints. The jaw's director changes these every frame. */
export const backdropUniforms = {
  ...satinUniforms(),
  uWords: { value: null as Texture | null },
  /** Strength of the letters, and how far they have drifted. */
  uSay: { value: 0 },
  uDrift: { value: 0 },
  /** The dentist's lamp, seen from inside the mouth. */
  uLamp: { value: 0 },
};
