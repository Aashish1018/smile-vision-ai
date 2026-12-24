import { Color, type Texture } from "three";

/** What the backdrop paints. The jaw's director changes these every frame. */
export const backdropUniforms = {
  uWords: { value: null as Texture | null },
  /** Strength of the letters, and how far they have drifted. */
  uSay: { value: 0 },
  uDrift: { value: 0 },
  uTime: { value: 0 },
  uAspect: { value: 1.6 },
  /** Where the glow behind the jaw sits, in screen space (0..1). */
  uGlowAt: { value: [0.68, 0.52] as [number, number] },
  /** The dentist's lamp, seen from inside the mouth. */
  uLamp: { value: 0 },
  uBase: { value: new Color("#f4a49f") },
  uLight: { value: new Color("#fdd3ca") },
  uDeep: { value: new Color("#ee8f8b") },
};
