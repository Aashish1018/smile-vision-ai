import { useMemo } from "react";
import { useFrame } from "@react-three/fiber";
import { ShaderMaterial } from "three";
import { reducedMotion } from "@/lib/motion";
import type { SatinUniforms } from "./satinUniforms";

/**
 * Satin folds of gum pink, always filling the screen behind everything else. A page can paint more onto
 * them: `declare` goes above the shader's main(), and `extra` changes the colour `c` at the point `p`.
 */
export function Satin({ uniforms, declare = "", extra = "" }: { uniforms: SatinUniforms; declare?: string; extra?: string }) {
  const material = useMemo(
    () =>
      new ShaderMaterial({
        depthWrite: false,
        depthTest: false,
        toneMapped: false,
        uniforms,
        vertexShader: /* glsl */ `
          varying vec2 vUv;
          void main() { vUv = uv; gl_Position = vec4(position.xy, 1.0, 1.0); }`,
        fragmentShader: /* glsl */ `
          varying vec2 vUv;
          uniform float uTime, uAspect;
          uniform vec2 uGlowAt;
          uniform vec3 uBase, uLight, uDeep;
          ${declare}
          vec2 hash(vec2 p) { p = vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3))); return -1.0 + 2.0 * fract(sin(p) * 43758.5453); }
          float noise(vec2 p) {
            vec2 i = floor(p), f = fract(p), u = f * f * (3.0 - 2.0 * f);
            return mix(mix(dot(hash(i), f), dot(hash(i + vec2(1, 0)), f - vec2(1, 0)), u.x),
                       mix(dot(hash(i + vec2(0, 1)), f - vec2(0, 1)), dot(hash(i + vec2(1, 1)), f - vec2(1, 1)), u.x), u.y);
          }
          void main() {
            vec2 p = vec2(vUv.x * uAspect, vUv.y);
            float t = uTime * 0.05;
            vec2 q = p + 0.35 * vec2(noise(p * 1.1 + t), noise(p * 1.1 - t + 7.0));
            float fold = noise(q * 1.25 + vec2(t, -t * 0.6));
            float sheen = noise(q * 2.4 + vec2(-t * 0.8, t) + fold * 1.6);
            vec3 c = mix(uBase, uDeep, smoothstep(0.02, 0.55, fold) * 0.55);
            c = mix(c, uLight, smoothstep(0.0, 0.6, sheen) * 0.42);
            float d = distance(p, vec2(uGlowAt.x * uAspect, uGlowAt.y));
            c = mix(c, uLight, 0.75 * exp(-d * d * 5.5));
            ${extra}
            c += (fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - 0.5) * 0.012;
            gl_FragColor = vec4(c, 1.0);
            #include <colorspace_fragment>
          }`,
      }),
    [uniforms, declare, extra],
  );
  const calm = useMemo(reducedMotion, []);
  useFrame(({ size }, delta) => {
    if (!calm) uniforms.uTime.value += Math.min(delta, 0.05);
    uniforms.uAspect.value = size.width / size.height;
  });
  return (
    <mesh material={material} renderOrder={-100} frustumCulled={false}>
      <planeGeometry args={[2, 2]} />
    </mesh>
  );
}
