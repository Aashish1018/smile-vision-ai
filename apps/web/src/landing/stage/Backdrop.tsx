import { useEffect, useMemo } from "react";
import { useFrame } from "@react-three/fiber";
import { CanvasTexture, RepeatWrapping, ShaderMaterial } from "three";
import { shown } from "../director";
import { reducedMotion } from "../scroll";
import { live } from "../store";
import { backdropUniforms } from "./backdropUniforms";

/** What a dentist asks you to say, as one long seamless strip. */
function aaah(): CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 2048;
  canvas.height = 384;
  const g = canvas.getContext("2d")!;
  g.fillStyle = "#000";
  g.fillRect(0, 0, canvas.width, canvas.height);
  g.fillStyle = "#fff";
  g.textBaseline = "alphabetic";
  g.font = '900 430px "Google Sans Flex Variable", system-ui, sans-serif';
  const word = "AAAAAAH";
  g.scale(1920 / g.measureText(word).width, 1);
  g.fillText(word, 0, 342);
  const texture = new CanvasTexture(canvas);
  texture.wrapS = RepeatWrapping;
  texture.anisotropy = 4;
  return texture;
}

/** Satin folds of gum pink, always filling the screen behind everything else. */
export function Backdrop() {
  const material = useMemo(
    () =>
      new ShaderMaterial({
        depthWrite: false,
        depthTest: false,
        toneMapped: false,
        uniforms: backdropUniforms,
        vertexShader: /* glsl */ `
          varying vec2 vUv;
          void main() { vUv = uv; gl_Position = vec4(position.xy, 1.0, 1.0); }`,
        fragmentShader: /* glsl */ `
          varying vec2 vUv;
          uniform float uTime, uAspect, uLamp, uSay, uDrift;
          uniform sampler2D uWords;
          uniform vec2 uGlowAt;
          uniform vec3 uBase, uLight, uDeep;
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
            if (uSay > 0.0) {
              // Printed on the satin, so the letters ripple with its folds.
              vec2 w = vec2(p.x * 0.4 + uDrift, (p.y - uGlowAt.y + 0.02) / 0.47 + 0.5) + vec2(fold, sheen) * 0.045;
              float ink = w.y > 0.0 && w.y < 1.0 ? texture2D(uWords, w).r : 0.0;
              c = mix(c, uLight + vec3(0.02, 0.05, 0.05), ink * 0.62 * uSay);
            }
            if (uLamp > 0.0) {
              vec2 q = p - vec2(uAspect * 0.5, 0.62);
              float glow = exp(-dot(q, q) * 5.0);
              float bulbs = 0.0;
              for (int i = 0; i < 6; i++) {
                vec2 at = vec2(float(i % 3) - 1.0, float(i / 3) - 0.5) * vec2(0.115, 0.12);
                bulbs += 1.0 - smoothstep(0.034, 0.05, length(q - at));
              }
              float frame = 1.0 - smoothstep(0.0, 0.012, length(max(abs(q) - vec2(0.12, 0.065), 0.0)) - 0.062);
              c = mix(c, vec3(1.0, 0.95, 0.9), uLamp * glow * 0.85);
              c = mix(c, vec3(1.0, 0.86, 0.82), uLamp * frame * 0.6);
              c = mix(c, vec3(1.0, 0.995, 0.97), uLamp * min(1.0, bulbs));
            }
            c += (fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - 0.5) * 0.012;
            gl_FragColor = vec4(c, 1.0);
            #include <colorspace_fragment>
          }`,
      }),
    [],
  );
  // Drawn once the page's own font is there, or the letters would come out in the fallback one.
  useEffect(() => {
    let texture: CanvasTexture | null = null;
    let gone = false;
    void document.fonts.load('900 100px "Google Sans Flex Variable"', "AH").then(() => {
      if (gone) return;
      backdropUniforms.uWords.value = texture = aaah();
    });
    return () => {
      gone = true;
      backdropUniforms.uWords.value = null;
      texture?.dispose();
    };
  }, []);

  const calm = useMemo(reducedMotion, []);
  useFrame(({ size }, delta) => {
    const dt = calm ? 0 : delta;
    const say = backdropUniforms.uWords.value ? shown.words : 0;
    backdropUniforms.uSay.value += (say - backdropUniforms.uSay.value) * (calm ? 1 : Math.min(1, dt * 2.5));
    backdropUniforms.uDrift.value += Math.min(dt, 0.05) * (0.018 + Math.abs(live.velocity) * 2.4);
    backdropUniforms.uTime.value += Math.min(dt, 0.05);
    backdropUniforms.uAspect.value = size.width / size.height;
  });
  return (
    <mesh material={material} renderOrder={-100} frustumCulled={false}>
      <planeGeometry args={[2, 2]} />
    </mesh>
  );
}
