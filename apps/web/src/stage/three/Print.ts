import { DoubleSide, MathUtils, Mesh, PlaneGeometry, ShaderMaterial } from "three";
import { play } from "@/jaw/sound";
import { Photo } from "@/jaw/three/photo";

/** An instant photo, in the jaw's millimetres. The top border is wide, because that's what the teeth hold on to. */
const WIDE = 44;
const TALL = 60;
const BORDER = { top: 13, side: 2.8 };
const PICTURE = WIDE - 2 * BORDER.side;
/** Where it leaves the mouth: between the front teeth. */
const LIPS = { y: -0.1, z: 25 };
/** How much of it stays between the teeth. */
const HELD = 5;
/** Seconds it takes to come out, and to turn from grey into a picture. */
const OUT = 1.7;
const DEVELOP = 2.6;
/** By then a print that was let go has left the stage. */
const FALLEN = 1.1;

/**
 * The jaw as an instant camera: a print slides out between the teeth, bends under its own weight while the
 * picture appears, and hangs there until the jaw has something else to do. Then it drops.
 */
export class Print {
  /** Belongs to the upper jaw. */
  readonly mesh: Mesh<PlaneGeometry, ShaderMaterial>;
  private readonly photo: Photo;
  private readonly uniforms;
  /** Seconds since it started to come out. Null while there's no print. */
  private t: number | null = null;
  private falling = 0;
  private turned = 0;
  private readonly twist = { at: 0, speed: 0 };

  constructor(loaded: () => void) {
    this.photo = new Photo(loaded);
    this.uniforms = { uOut: { value: 0 }, uBend: { value: 0 }, uTwist: { value: 0 }, uShown: { value: 0 }, uPhoto: this.photo.uPhoto, uFit: this.photo.uFit };
    const paper = new PlaneGeometry(WIDE, TALL, 14, 48).translate(0, TALL / 2, 0); // y counts up from the edge that comes out first
    this.mesh = new Mesh(paper, new ShaderMaterial({ uniforms: this.uniforms, side: DoubleSide, toneMapped: false, vertexShader, fragmentShader }));
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
  }

  /** Call after the jaw itself has been updated. `turned` is which way the jaw faces. Tells whether anything still moves. */
  update(on: boolean, photo: string | null, turned: number, dt: number, time: number, calm: boolean): boolean {
    const { mesh, uniforms, twist } = this;
    this.photo.show(photo);
    if (on && this.photo.ready && this.t === null) {
      this.t = calm ? OUT + DEVELOP : 0;
      this.falling = twist.at = twist.speed = 0;
      if (!calm) play.print();
    }
    if (this.t === null) return false;
    if (!on || this.falling) {
      if (!this.falling) play.card();
      this.falling += dt; // once it's let go, there's no catching it
    }
    mesh.visible = this.falling < FALLEN && !(calm && this.falling);
    if (!mesh.visible) {
      this.t = null;
      return on;
    }
    if (!calm) this.t += dt;

    const out = MathUtils.smoothstep(this.t, 0, OUT);
    const rattle = out > 0 && out < 1 ? Math.sin(this.t * 90) * 0.12 : 0;
    uniforms.uOut.value = out * (TALL - HELD) + rattle + this.falling * 70;
    // Short it sticks out like a tongue, long it hangs.
    uniforms.uBend.value = MathUtils.lerp(0.3, 1.4, MathUtils.smoothstep(out, 0.1, 0.85)) + (calm ? 0 : Math.sin(time * 1.25) * 0.035);
    uniforms.uShown.value = MathUtils.clamp((this.t - OUT * 0.7) / DEVELOP, 0, 1);

    // It lags behind when the jaw turns, and swings out.
    const speed = dt > 0 ? (turned - this.turned) / dt : 0;
    this.turned = turned;
    twist.speed += (MathUtils.clamp(-speed * 0.32, -0.9, 0.9) - twist.at) * 80 * dt;
    twist.speed *= Math.exp(-dt * 5);
    twist.at += twist.speed * dt;
    uniforms.uTwist.value = calm ? 0 : twist.at;

    const f = this.falling;
    mesh.position.set(Math.sin(f * 7) * 5 * f, LIPS.y - 260 * f * f, LIPS.z + 14 * f);
    mesh.rotation.set(-f * 0.5, 0, Math.sin(f * 6) * 0.3 * f);
    return f > 0 || this.t < OUT + DEVELOP || Math.abs(twist.at) + Math.abs(twist.speed) * 0.1 > 0.004;
  }

  dispose() {
    this.photo.dispose();
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
    this.mesh.removeFromParent();
  }
}

const vertexShader = /* glsl */ `
  uniform float uOut, uBend, uTwist;
  varying vec2 vAt;
  varying float vPast;
  varying vec3 vNormal;
  void main() {
    vAt = position.xy;
    float past = uOut - position.y; // how far this bit of paper is out of the mouth
    vPast = past;
    const float R = 6.5;
    float a = clamp(past / R, 0.0, uBend);
    float straight = max(0.0, past - R * uBend);
    vec3 at = past < 0.0 ? vec3(position.x, 0.0, past) : vec3(position.x, -R * (1.0 - cos(a)) - straight * sin(a), R * sin(a) + straight * cos(a));
    vec3 n = vec3(0.0, cos(a), sin(a));
    float across = position.x / ${(WIDE / 2).toFixed(1)};
    float free = smoothstep(0.0, 22.0, past);
    at -= n * across * across * 1.5 * free; // paper is never quite flat
    n = normalize(n + vec3(across * 0.14 * free, 0.0, 0.0));
    float w = uTwist * free;
    at.z += at.x * sin(w);
    at.x *= cos(w);
    n = normalize(vec3(n.x * cos(w) - n.z * sin(w), n.y, n.z * cos(w) + n.x * sin(w)));
    vNormal = normalMatrix * n;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(at, 1.0);
  }`;

const fragmentShader = /* glsl */ `
  uniform sampler2D uPhoto;
  uniform vec2 uFit;
  uniform float uShown;
  varying vec2 vAt;
  varying float vPast;
  varying vec3 vNormal;
  float grain(vec2 p) { return fract(sin(dot(floor(p), vec2(12.9898, 78.233))) * 43758.5453); }
  void main() {
    vec3 paper = vec3(0.98, 0.93, 0.86);
    vec2 q = vec2(vAt.x / ${PICTURE.toFixed(1)} + 0.5, (vAt.y - ${(TALL - BORDER.top - PICTURE).toFixed(1)}) / ${PICTURE.toFixed(1)});
    vec2 soft = fwidth(q);
    vec2 inside = smoothstep(vec2(0.0), soft, q) * smoothstep(vec2(0.0), soft, 1.0 - q);
    vec3 photo = texture2D(uPhoto, 0.5 + (q - 0.5) * uFit).rgb;
    // It starts as a grey-green film. The light parts of the picture come first.
    float light = dot(photo, vec3(0.3, 0.6, 0.1));
    float shown = smoothstep(0.0, 1.0, clamp(uShown * 2.0 - (1.0 - light) * 0.8 - grain(vAt * 3.0) * 0.2, 0.0, 1.0));
    vec3 film = mix(vec3(0.07, 0.085, 0.08), vec3(light) * vec3(0.7, 0.75, 0.62) + 0.03, smoothstep(0.1, 0.6, uShown));
    vec3 c = gl_FrontFacing ? mix(paper, mix(film, photo, shown), inside.x * inside.y) : paper * 0.82;
    vec3 n = normalize(gl_FrontFacing ? vNormal : -vNormal);
    c *= 0.8 + 0.24 * max(0.0, dot(n, normalize(vec3(-0.35, 0.55, 0.8))));
    c *= mix(0.55, 1.0, smoothstep(-1.0, 7.0, vPast)); // the teeth's shadow
    gl_FragColor = vec4(c, 1.0);
    #include <colorspace_fragment>
  }`;
