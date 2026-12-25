import { BufferAttribute, BufferGeometry, Color, DoubleSide, FrontSide, ShaderMaterial, type IUniform } from "three";
import { Arch, type PlacedTooth } from "../anatomy";
import { toothGeometry } from "./geometry";

/** Shapes and light for the treatment holograms: see-through teeth, and the solid thing each treatment adds. */

const upper = new Arch("upper", true).teeth;
export const frontTooth = (fdi: number): PlacedTooth => upper.find((t) => t.fdi === fdi)!;

const smooth = (t: number) => {
  const k = Math.min(1, Math.max(0, t));
  return k * k * (3 - 2 * k);
};

/** Moves every vertex by a rule, and recomputes how light falls on it. */
function reshape(tooth: PlacedTooth, move: (x: number, y: number, z: number, h: number) => [number, number, number]): BufferGeometry {
  const geo = toothGeometry({ ...tooth, chipped: false }); // each hologram brings its own damage
  const pos = geo.getAttribute("position");
  const height = geo.getAttribute("aHeight");
  for (let i = 0; i < pos.count; i++) pos.setXYZ(i, ...move(pos.getX(i), pos.getY(i), pos.getZ(i), height.getX(i)));
  geo.computeVertexNormals();
  return geo;
}

export const plainTooth = (tooth: PlacedTooth) => reshape(tooth, (x, y, z) => [x, y, z]);

/** A tooth whose biting edge has worn down unevenly. */
export const wornTooth = (tooth: PlacedTooth, by: number, jagged = 0.35) =>
  reshape(tooth, (x, y, z, h) => [x, y - smooth((h - 0.35) / 0.6) * (by + jagged * Math.sin(x * 2.1 + by * 9)), z]);

/** A broken corner, and the resin that rebuilds it: its vertices grow from the break to the full shape. */
export function chippedTooth(tooth: PlacedTooth): { broken: BufferGeometry; resin: BufferGeometry } {
  const missing = (x: number, h: number) => {
    const away = (x * tooth.distal) / (tooth.width / 2);
    const corner = smooth((away + 0.05) / 0.62);
    return corner * smooth((h - 0.42) / 0.5) * (3.3 + 0.32 * Math.sin(x * 5.3) + 0.2 * Math.sin(x * 11 + 1));
  };
  const broken = reshape(tooth, (x, y, z, h) => [x, y - missing(x, h), z]);
  const resin = plainTooth(tooth);
  const full = resin.getAttribute("position");
  const height = resin.getAttribute("aHeight");
  const depth = new Float32Array(full.count);
  for (let i = 0; i < full.count; i++) depth[i] = missing(full.getX(i), height.getX(i));
  resin.setAttribute("aFrom", broken.getAttribute("position").clone());
  resin.setAttribute("aDepth", new BufferAttribute(depth, 1));
  return { broken, resin };
}

/** The crown blown up by a hair: one bump of an aligner tray. Side by side, they make the whole tray. */
export function trayBump(tooth: PlacedTooth, by = 0.62): BufferGeometry {
  const geo = plainTooth(tooth);
  const pos = geo.getAttribute("position");
  const normal = geo.getAttribute("normal");
  for (let i = 0; i < pos.count; i++)
    pos.setXYZ(i, pos.getX(i) + normal.getX(i) * by, pos.getY(i) + normal.getY(i) * by, pos.getZ(i) + normal.getZ(i) * by);
  return geo;
}

/** Drops the triangles that `keep` doesn't want, by vertex. */
function cut(geo: BufferGeometry, keep: (vertex: number) => boolean): BufferGeometry {
  const index = geo.getIndex()!;
  const kept: number[] = [];
  for (let i = 0; i < index.count; i += 3) {
    const corners = [index.getX(i), index.getX(i + 1), index.getX(i + 2)];
    if (corners.every(keep)) kept.push(...corners);
  }
  geo.setIndex(kept);
  return geo;
}

/** A new crown: the whole tooth above the gum, a hair bigger than the old one. */
export function crownCap(tooth: PlacedTooth, by = 0.3): BufferGeometry {
  const geo = trayBump(tooth, by);
  const height = geo.getAttribute("aHeight");
  return cut(geo, (i) => height.getX(i) > 0.02);
}

/** What's left of a tooth that's been made ready for a crown. */
export const preparedTooth = (tooth: PlacedTooth) =>
  reshape(tooth, (x, y, z, h) => {
    const k = smooth(h / 0.16);
    return [x * (1 - 0.26 * k), y - smooth((h - 0.3) / 0.7) * tooth.crown * 0.26, z * (1 - 0.24 * k)];
  });

/** A veneer: only the front of the crown, floating a third of a millimetre proud of it. */
export function veneerShell(tooth: PlacedTooth): BufferGeometry {
  const geo = trayBump(tooth, 0.36);
  const height = geo.getAttribute("aHeight");
  // Teeth are built from rings of 36 points; the second half of each ring faces the lips.
  return cut(geo, (i) => height.getX(i) > 0.05 && ((i - 1) % 36 === 0 || (i - 1) % 36 >= 18));
}

export type Look = "light" | "resin" | "tray" | "shell";

export interface HoloUniforms {
  uTime: IUniform<number>;
  /** 0 off, 1 fully lit. */
  uPower: IUniform<number>;
  /** Resin: how far it has grown. Light: how worn the tooth looks. */
  uGrow: IUniform<number>;
  /** A flash of the curing lamp. */
  uFlash: IUniform<number>;
}

/** `body` makes a tray easier to see on real teeth than it needs to be on see-through ones. */
export function holoMaterial(look: Look, uTime: IUniform<number>, body = 0): ShaderMaterial & { uniforms: HoloUniforms } {
  return new ShaderMaterial({
    defines: { [look.toUpperCase()]: 1 },
    transparent: true,
    toneMapped: false,
    side: look === "shell" ? DoubleSide : FrontSide,
    depthWrite: look !== "tray",
    polygonOffset: look === "resin",
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -2,
    uniforms: {
      uTime,
      uPower: { value: 0 },
      uGrow: { value: 0 },
      uFlash: { value: 0 },
      uBody: { value: body },
      uInk: { value: new Color("#2536b8") },
      uSky: { value: new Color("#8fa2ff") },
      uPale: { value: new Color("#eef1ff") },
      uCream: { value: new Color("#fff6e8") },
    },
    vertexShader: /* glsl */ `
      attribute float aHeight;
      varying vec3 vNormal, vView;
      varying float vHeight, vRise;
      #ifdef RESIN
        attribute vec3 aFrom;
        attribute float aDepth;
        uniform float uGrow;
        varying float vDepth;
      #endif
      void main() {
        vec3 p = position;
        #ifdef RESIN
          p = mix(aFrom, position, uGrow);
          vDepth = aDepth;
        #endif
        vec4 at = modelViewMatrix * vec4(p, 1.0);
        vNormal = normalMatrix * normal;
        vView = -at.xyz;
        vHeight = aHeight;
        vRise = at.y;
        gl_Position = projectionMatrix * at;
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 vNormal, vView;
      varying float vHeight, vRise;
      uniform float uTime, uPower, uGrow, uFlash, uBody;
      uniform vec3 uInk, uSky, uPale, uCream;
      #ifdef RESIN
        varying float vDepth;
      #endif
      void main() {
        vec3 n = normalize(vNormal) * (gl_FrontFacing ? 1.0 : -1.0);
        vec3 v = normalize(vView);
        float facing = abs(dot(n, v));
        float rim = pow(1.0 - facing, 1.7);
        float lines = 0.5 + 0.5 * sin(vRise * 95.0 - uTime * 3.0);
        // Two lamps, so solid parts have a shape and clear ones a glint.
        float lit = 0.5 + 0.5 * dot(n, normalize(vec3(-0.4, 0.75, 0.6)));
        float glint = pow(max(0.0, dot(n, normalize(vec3(-0.45, 0.5, 1.0)))), 42.0) + 0.6 * pow(max(0.0, dot(n, normalize(vec3(0.6, 0.35, 1.0)))), 70.0);
        vec3 c;
        float a;
        #ifdef LIGHT
          // A thin slice of brighter light keeps travelling through the tooth.
          float slice = exp(-pow((vHeight - (fract(uTime * 0.16) * 2.1 - 0.7)) * 11.0, 2.0));
          vec3 soap = 0.5 + 0.5 * cos(6.283 * (facing * 0.8 + vRise * 0.25 + vec3(0.0, 0.33, 0.67)) + uTime * 0.5);
          c = mix(uPale, uSky, 0.35 + 0.4 * (1.0 - lit));
          c = mix(c, soap, 0.2);
          c = mix(c, vec3(0.86, 0.66, 0.42), uGrow * 0.55 * smoothstep(0.0, 0.5, vHeight)); // stained
          c = mix(c, uInk, rim * 0.9);
          c += glint * 0.5 + slice * 0.35;
          a = mix(0.4, 0.98, rim) * (0.76 + 0.24 * lines) + slice * 0.3 + glint * 0.4;
          a *= smoothstep(-0.8, -0.02, vHeight);
        #endif
        #ifdef RESIN
          if (vDepth < 0.1) discard;
          c = uCream * (0.72 + 0.3 * lit) + glint * 0.5;
          c = mix(c, uSky, rim * 0.5);
          c = mix(c, vec3(0.62, 0.76, 1.0), (1.0 - uGrow) * 0.6);
          c += vec3(0.35, 0.5, 1.0) * uFlash;
          a = smoothstep(0.1, 0.4, vDepth) * smoothstep(0.0, 0.12, uGrow) * 0.97;
        #endif
        #ifdef TRAY
          if (vHeight < 0.04) discard;
          float lip = 1.0 - smoothstep(0.04, 0.12, vHeight);
          c = mix(vec3(0.93, 0.96, 1.0), vec3(1.0), glint);
          c = mix(c, uSky, rim * 0.35);
          c = mix(c, vec3(0.6, 0.72, 1.0), uBody * (0.35 + 0.65 * rim) * (1.0 - glint));
          a = 0.1 + 0.72 * pow(1.0 - facing, 2.2) + glint * 0.9 + lip * 0.45 + uBody * (0.16 + 0.3 * rim);
        #endif
        #ifdef SHELL
          c = uCream * (0.74 + 0.28 * lit) + glint * 0.55;
          c = mix(c, uSky, pow(1.0 - facing, 3.0) * 0.45);
          a = 0.96;
        #endif
        gl_FragColor = vec4(c, clamp(a, 0.0, 1.0) * uPower);
        #include <colorspace_fragment>
      }`,
  }) as unknown as ShaderMaterial & { uniforms: HoloUniforms };
}

/** The beam that rises from a card's top edge: a soft fan of light, brightest at its foot. */
export function beamMaterial(uTime: IUniform<number>) {
  return new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    toneMapped: false,
    uniforms: { uTime, uPower: { value: 0 } },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */ `
      varying vec2 vUv;
      uniform float uTime, uPower;
      void main() {
        float x = (vUv.x - 0.5) * 2.0;
        float y = vUv.y;
        float width = mix(0.3, 0.98, pow(y, 0.8));
        float across = abs(x) / width;
        float fan = 1.0 - smoothstep(0.55, 1.0, across);
        float rays = 0.8 + 0.2 * sin(x / width * 26.0 + sin(uTime * 0.7) * 2.0);
        float a = fan * rays * pow(1.0 - y, 1.25) * 0.62;
        a += exp(-pow(x / 0.3, 2.0) - pow(y / 0.022, 2.0)) * 0.95; // the lens on the card's edge
        vec3 c = mix(vec3(0.75, 0.8, 1.0), vec3(1.0), smoothstep(0.0, 0.5, 1.0 - across));
        gl_FragColor = vec4(c, a * uPower);
        #include <colorspace_fragment>
      }`,
  });
}
