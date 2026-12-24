import { useLayoutEffect } from "react";
import { useThree } from "@react-three/fiber";
import { BackSide, Color, CubeCamera, HalfFloatType, Mesh, Scene, ShaderMaterial, SphereGeometry, WebGLCubeRenderTarget } from "three";

/**
 * The photo studio the jaw reflects: a pink room with a few soft lamps, painted by a shader. Lamps
 * drawn this way have feathered edges, so gloss reads as lip gloss and not as window panes. It also
 * means no HDR file to download.
 */
const fragment = /* glsl */ `
  varying vec3 vDir;
  uniform vec3 uFloor, uWall, uSky;
  // A lamp: a soft-edged ellipse around a direction, w wide and h tall (radians).
  float lamp(vec3 d, vec3 at, float w, float h, float soft) {
    vec3 f = normalize(at);
    vec3 r = normalize(cross(vec3(0.0, 1.0, 0.0), f));
    vec3 u = cross(f, r);
    if (dot(d, f) <= 0.0) return 0.0;
    vec2 p = vec2(atan(dot(d, r), dot(d, f)) / w, atan(dot(d, u), dot(d, f)) / h);
    return 1.0 - smoothstep(1.0 - soft, 1.0 + soft, length(p));
  }
  void main() {
    vec3 d = normalize(vDir);
    vec3 c = mix(uFloor, uWall, smoothstep(-0.9, 0.1, d.y));
    c = mix(c, uSky, smoothstep(0.0, 0.95, d.y));
    c += vec3(1.0, 0.97, 0.94) * 7.5 * lamp(d, vec3(-0.35, 0.95, 0.75), 0.62, 0.2, 0.45);
    c += vec3(1.0, 0.95, 0.92) * 3.2 * lamp(d, vec3(-1.0, 0.2, 0.55), 0.16, 0.62, 0.6);
    c += vec3(1.0, 0.88, 0.85) * 2.2 * lamp(d, vec3(1.0, 0.1, 0.35), 0.24, 0.7, 0.7);
    c += vec3(1.0, 0.98, 0.96) * 5.0 * lamp(d, vec3(0.55, 0.62, 1.0), 0.09, 0.09, 0.5);
    // A window with one bar, low enough that front teeth catch it on their faces.
    c += vec3(1.0) * 34.0 * lamp(d, vec3(-0.5, 0.06, 1.0), 0.075, 0.17, 0.4);
    c += vec3(1.0) * 18.0 * lamp(d, vec3(-0.3, 0.06, 1.0), 0.03, 0.17, 0.4);
    c += vec3(1.0) * 9.0 * lamp(d, vec3(-0.44, 0.5, 1.0), 0.1, 0.12, 0.6);
    c += vec3(1.0, 0.55, 0.5) * 0.7 * lamp(d, vec3(0.0, -1.0, 0.5), 0.9, 0.5, 0.8);
    gl_FragColor = vec4(c, 1.0);
  }`;

export function Studio() {
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);
  useLayoutEffect(() => {
    const walls = new Mesh(
      new SphereGeometry(50, 48, 32),
      new ShaderMaterial({
        side: BackSide,
        depthWrite: false,
        uniforms: {
          uFloor: { value: new Color("#b9605c") },
          uWall: { value: new Color("#dd9a93") },
          uSky: { value: new Color("#f7d3cb") },
        },
        vertexShader: /* glsl */ `
          varying vec3 vDir;
          void main() { vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
        fragmentShader: fragment,
      }),
    );
    const photo = new WebGLCubeRenderTarget(256, { type: HalfFloatType });
    new CubeCamera(0.1, 100, photo).update(gl, new Scene().add(walls));
    walls.geometry.dispose();
    walls.material.dispose();
    scene.environment = photo.texture;
    return () => {
      scene.environment = null;
      photo.dispose();
    };
  }, [gl, scene]);
  return null;
}
