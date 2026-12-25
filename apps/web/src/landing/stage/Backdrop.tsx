import { useEffect, useMemo } from "react";
import { useFrame } from "@react-three/fiber";
import { CanvasTexture, RepeatWrapping } from "three";
import { Satin } from "@/jaw/three/Satin";
import { reducedMotion } from "@/lib/motion";
import { shown } from "../director";
import { live } from "../store";
import { backdropUniforms } from "./backdropUniforms";

/** What a photographer asks you to say, as one long seamless strip. */
function cheese(): CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 2048;
  canvas.height = 384;
  const g = canvas.getContext("2d")!;
  g.fillStyle = "#000";
  g.fillRect(0, 0, canvas.width, canvas.height);
  g.fillStyle = "#fff";
  g.textBaseline = "alphabetic";
  g.font = '900 430px "Google Sans Flex Variable", system-ui, sans-serif';
  const word = "CHEEEESE";
  g.scale(1920 / g.measureText(word).width, 1);
  g.fillText(word, 0, 342);
  const texture = new CanvasTexture(canvas);
  texture.wrapS = RepeatWrapping;
  texture.anisotropy = 4;
  return texture;
}

const DECLARE = /* glsl */ `
  uniform float uLamp, uSay, uDrift;
  uniform sampler2D uWords;`;

const EXTRA = /* glsl */ `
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
  }`;

/** The satin behind the page, which can also say "CHEEEESE" or show the dentist's lamp. */
export function Backdrop() {
  // Drawn once the page's own font is there, or the letters would come out in the fallback one.
  useEffect(() => {
    let texture: CanvasTexture | null = null;
    let gone = false;
    void document.fonts.load('900 100px "Google Sans Flex Variable"', "CHES").then(() => {
      if (gone) return;
      backdropUniforms.uWords.value = texture = cheese();
    });
    return () => {
      gone = true;
      backdropUniforms.uWords.value = null;
      texture?.dispose();
    };
  }, []);

  const calm = useMemo(reducedMotion, []);
  useFrame((_, delta) => {
    const dt = calm ? 0 : delta;
    const say = backdropUniforms.uWords.value ? shown.words : 0;
    backdropUniforms.uSay.value += (say - backdropUniforms.uSay.value) * (calm ? 1 : Math.min(1, dt * 2.5));
    backdropUniforms.uDrift.value += Math.min(dt, 0.05) * (0.018 + Math.abs(live.velocity) * 2.4);
  });
  return <Satin uniforms={backdropUniforms} declare={DECLARE} extra={EXTRA} />;
}
