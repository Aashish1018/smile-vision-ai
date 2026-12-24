import { Color, type IUniform } from "three";

export interface SatinUniforms {
  [name: string]: IUniform;
  uTime: IUniform<number>;
  uAspect: IUniform<number>;
  /** Where the glow behind the jaw sits, in screen space (0..1). */
  uGlowAt: IUniform<[number, number]>;
  uBase: IUniform<Color>;
  uLight: IUniform<Color>;
  uDeep: IUniform<Color>;
}

export const satinUniforms = (): SatinUniforms => ({
  uTime: { value: 0 },
  uAspect: { value: 1.6 },
  uGlowAt: { value: [0.68, 0.52] },
  uBase: { value: new Color("#f4a49f") },
  uLight: { value: new Color("#fdd3ca") },
  uDeep: { value: new Color("#ee8f8b") },
});
