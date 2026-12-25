import {
  AlwaysStencilFunc,
  Color,
  DoubleSide,
  MeshPhysicalMaterial,
  NotEqualStencilFunc,
  ReplaceStencilOp,
  ShaderChunk,
  ShaderMaterial,
  Vector2,
  Vector3,
  type IUniform,
} from "three";

/** Uniforms every jaw material shares. Mutated once a frame; the shaders just read them. */
export const jawUniforms = {
  uTime: { value: 0 } as IUniform<number>,
  /** 0 is the glossy 3D jaw, 1 the flat mouth map from the original sketch. */
  uFlat: { value: 0 } as IUniform<number>,
  /** Jelly wobble in millimetres. */
  uWobble: { value: 0 } as IUniform<number>,
  /** 0 is normal, 1 the X-ray look. */
  uXray: { value: 0 } as IUniform<number>,
  /** Tooth colour: 1 is stained, 0 as it grew, -1 whitened. */
  uShade: { value: 0 } as IUniform<number>,
  /** The part of an arch to keep: a spot in it (x and z) and how far around it, in millimetres. */
  uKeep: { value: new Vector3(0, 0, 1000) } as IUniform<Vector3>,
};

const flat = {
  ring: new Color("#e08074"),
  palate: new Color("#f9c3b7"),
  tooth: new Color("#fbf1df"),
};

/** See-through, lip-gloss gums. */
export function createGumMaterial() {
  const material = new MeshPhysicalMaterial({
    color: "#ffd9d6",
    roughness: 0.16,
    metalness: 0,
    transmission: 1,
    thickness: 1.5,
    ior: 1.36,
    attenuationColor: new Color("#fb7f86"),
    attenuationDistance: 2.1,
    clearcoat: 1,
    clearcoatRoughness: 0.07,
    specularIntensity: 1,
  });
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, jawUniforms, {
      uRing: { value: flat.ring },
      uPalate: { value: flat.palate },
      uGlow: { value: new Color("#ff8f86") },
    });
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        `#include <common>
        attribute vec4 aShade;
        varying vec3 vShade;
        varying vec2 vFloor;
        varying float vRise;
        uniform float uTime, uWobble;`,
      )
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
        vShade = aShade.xyz;
        vFloor = position.xz;
        vRise = clamp((position.y + 23.0) / 15.0, 0.0, 1.0);
        transformed += normal * uWobble * sin(position.x * 0.16 + uTime * 7.0) * sin(position.z * 0.13 - uTime * 5.0) * sin(position.y * 0.2 + uTime * 6.0);`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
        varying vec3 vShade;
        varying vec2 vFloor;
        varying float vRise;
        uniform float uFlat, uXray;
        uniform vec3 uRing, uPalate, uGlow, uKeep;`,
      )
      .replace(
        "#include <clipping_planes_fragment>",
        `#include <clipping_planes_fragment>
        if (distance(vFloor, uKeep.xy) > uKeep.z) discard;`,
      )
      .replace(
        "#include <transmission_fragment>",
        // The gel is deepest around the teeth and clears towards the base, like tinted serum in glass.
        ShaderChunk.transmission_fragment
          .replace(
            "material.attenuationColor = attenuationColor;",
            "float tint = smoothstep(0.0, 0.85, vRise); material.attenuationColor = mix(vec3(1.0, 0.84, 0.83), attenuationColor, tint);",
          )
          .replace(
            "material.attenuationDistance = attenuationDistance;",
            "material.attenuationDistance = mix(4.5, attenuationDistance, smoothstep(0.0, 0.85, vRise));",
          ),
      )
      .replace(
        "#include <opaque_fragment>",
        `
        float facing = saturate(dot(normalize(vViewPosition), normal));
        float crevice = mix(0.62, 1.0, vShade.x);
        outgoingLight *= vec3(mix(0.82, 1.0, crevice), crevice, crevice);
        outgoingLight += uGlow * pow(1.0 - facing, 2.2) * 0.34 * vShade.x;
        outgoingLight += uGlow * vShade.y * 0.1;
        outgoingLight = max(outgoingLight, vec3(0.62, 0.2, 0.2)); // silhouettes never go black
        #include <opaque_fragment>`,
      )
      .replace(
        "#include <dithering_fragment>",
        `#include <dithering_fragment>
        vec3 mapColor = mix(uRing, uPalate, smoothstep(0.35, 0.65, vShade.z));
        gl_FragColor.rgb = mix(gl_FragColor.rgb, linearToOutputTexel(vec4(mapColor, 1.0)).rgb, uFlat);
        vec3 ray = linearToOutputTexel(vec4(transmitted.rgb, 1.0)).rgb * 0.92 + vec3(0.3, 0.55, 1.0) * (0.03 + 0.62 * pow(1.0 - facing, 2.0));
        gl_FragColor.rgb = mix(gl_FragColor.rgb, ray, uXray);`,
      );
  };
  return material;
}

export interface ToothUniforms {
  /** 0..1 warm glow while the tooth is pointed at. */
  uHover: IUniform<number>;
  /** 0..1 plaque. */
  uDirt: IUniform<number>;
  /** Yellower above 0, whiter below. */
  uStain: IUniform<number>;
  /** 0..1 a dark spot in the chewing surface. */
  uDecay: IUniform<number>;
  /** 1 hides the root, for when the tooth stands on something. */
  uCrown: IUniform<number>;
}

/** Glazed porcelain. Each tooth has its own copy, so each can glow, get dirty or be marked. */
export function createToothMaterial(): { material: MeshPhysicalMaterial; uniforms: ToothUniforms } {
  const uniforms: ToothUniforms = {
    uHover: { value: 0 },
    uDirt: { value: 0 },
    uStain: { value: 0 },
    uDecay: { value: 0 },
    uCrown: { value: 0 },
  };
  const material = new MeshPhysicalMaterial({
    vertexColors: true,
    roughness: 0.34,
    clearcoat: 1,
    clearcoatRoughness: 0.06,
    ior: 1.62,
    sheen: 0.35,
    sheenColor: new Color("#ffd9cf"),
    sheenRoughness: 0.6,
  });
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, jawUniforms, uniforms, { uFlatTooth: { value: flat.tooth } });
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        `#include <common>
        attribute float aHeight;
        varying float vHeight;
        varying vec3 vLocal;`,
      )
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
        vHeight = aHeight;
        vLocal = position;`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
        varying float vHeight;
        varying vec3 vLocal;
        uniform float uFlat, uXray, uShade, uHover, uDirt, uStain, uDecay, uCrown;
        uniform vec3 uFlatTooth;
        float hash3(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
        float noise3(vec3 x) {
          vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
          return mix(mix(mix(hash3(i), hash3(i + vec3(1,0,0)), f.x), mix(hash3(i + vec3(0,1,0)), hash3(i + vec3(1,1,0)), f.x), f.y),
                     mix(mix(hash3(i + vec3(0,0,1)), hash3(i + vec3(1,0,1)), f.x), mix(hash3(i + vec3(0,1,1)), hash3(i + vec3(1,1,1)), f.x), f.y), f.z);
        }`,
      )
      .replace(
        "#include <color_fragment>",
        `#include <color_fragment>
        if (uCrown > 0.5 && vHeight < -0.04) discard;
        float shade = uShade + uStain;
        diffuseColor.rgb *= mix(vec3(1.0), vec3(0.97, 0.84, 0.58), max(shade, 0.0));
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(1.0), max(-shade, 0.0));
        if (uDecay > 0.0) {
          float away = length(vLocal.xz) + noise3(vLocal * 1.3) * 1.6;
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.16, 0.07, 0.04), uDecay * smoothstep(3.3, 2.0, away) * smoothstep(0.66, 0.8, vHeight));
        }
        float plaque = 0.0;
        if (uDirt > 0.0) {
          float grime = noise3(vLocal * 0.9) * 0.6 + noise3(vLocal * 2.3) * 0.4;
          plaque = uDirt * smoothstep(0.95, 0.05, vHeight + grime * 0.55 - 0.2);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.78, 0.56, 0.2), plaque * 0.82);
        }`,
      )
      .replace(
        "#include <roughnessmap_fragment>",
        `#include <roughnessmap_fragment>
        roughnessFactor = mix(roughnessFactor, 0.85, plaque);`,
      )
      .replace(
        "#include <opaque_fragment>",
        `
        float facing = saturate(dot(normalize(vViewPosition), normal));
        // Round the sides off into warm shadow, which also leaves room at the top for the glaze to shine.
        outgoingLight *= mix(vec3(0.76, 0.6, 0.55), vec3(0.94, 0.925, 0.9), smoothstep(0.05, 0.8, facing));
        outgoingLight += clearcoatSpecularDirect * 0.6;
        outgoingLight = max(outgoingLight, diffuseColor.rgb * vec3(0.62, 0.5, 0.46));
        outgoingLight += vec3(1.0, 0.72, 0.62) * uHover * (0.10 + 0.5 * pow(1.0 - facing, 2.0));
        #include <opaque_fragment>`,
      )
      .replace(
        "#include <dithering_fragment>",
        `#include <dithering_fragment>
        float line = smoothstep(0.62, 0.3, facing);
        vec3 drawn = mix(uFlatTooth, uFlatTooth * vec3(0.86, 0.74, 0.64), line * 0.55);
        gl_FragColor.rgb = mix(gl_FragColor.rgb, linearToOutputTexel(vec4(drawn, 1.0)).rgb, uFlat);
        vec3 ray = vec3(0.7, 0.9, 1.0) * (0.44 + 0.62 * pow(1.0 - facing, 1.5) + 0.1 * smoothstep(0.2, 0.9, vHeight));
        gl_FragColor.rgb = mix(gl_FragColor.rgb, ray, uXray);`,
      );
  };
  return { material, uniforms };
}

/** Screen size in CSS pixels, so an ink line stays the same width at any distance. */
export const inkScreen = { value: new Vector2(1280, 720) };

/** Crowns that carry a pen line are first stamped into the stencil, so the line only shows around them. */
const STAMP = 1;

/** Marks where a crown is, without drawing anything. */
export const stampMaterial = new ShaderMaterial({
  side: DoubleSide,
  transparent: true, // puts it after the jaw itself, right before the line
  colorWrite: false,
  depthTest: false,
  depthWrite: false,
  stencilWrite: true,
  stencilRef: STAMP,
  stencilFunc: AlwaysStencilFunc,
  stencilZPass: ReplaceStencilOp,
  vertexShader: /* glsl */ `
    attribute float aBare;
    varying float vBare;
    void main() { vBare = aBare; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: /* glsl */ `
    varying float vBare;
    void main() { if (vBare < 0.0) discard; gl_FragColor = vec4(1.0); }`,
});

/** A pen line around a crown: the same shape drawn again, a few pixels bigger, except where a stamp is. */
export function createInkMaterial(): { material: ShaderMaterial; width: IUniform<number> } {
  const width = { value: 0 };
  const material = new ShaderMaterial({
    side: DoubleSide,
    transparent: true,
    depthTest: false,
    depthWrite: false,
    stencilWrite: true,
    stencilRef: STAMP,
    stencilFunc: NotEqualStencilFunc,
    uniforms: { uWidth: width, uScreen: inkScreen, uInk: { value: new Color("#2536b8") } },
    vertexShader: /* glsl */ `
      attribute float aBare;
      varying float vBare;
      uniform float uWidth;
      uniform vec2 uScreen;
      void main() {
        vBare = aBare;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        vec2 out2 = (normalMatrix * normal).xy;
        gl_Position.xy += normalize(out2 + 1e-5) * uWidth * 2.0 / uScreen * gl_Position.w;
      }`,
    fragmentShader: /* glsl */ `
      varying float vBare;
      uniform float uWidth;
      uniform vec3 uInk;
      void main() {
        // Along the gum there's no silhouette to widen, so the line is a strip of the same width just under it.
        // Never more than 1.5 mm: where the root turns away from you, a pixel covers a lot of it.
        if (vBare < -min(uWidth * fwidth(vBare), 1.5)) discard;
        gl_FragColor = vec4(uInk, 1.0);
        #include <colorspace_fragment>
      }`,
  });
  return { material, width };
}
