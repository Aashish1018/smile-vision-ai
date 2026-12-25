import { create } from "zustand";

/** Silent until switched on. */
export const useSound = create<{ on: boolean }>(() => ({ on: false }));

/** Every sound is synthesised on the spot, so there are no audio files. */
let ctx: AudioContext | null = null;
let out: GainNode | null = null;
let hall: GainNode | null = null;

function audio(): { ctx: AudioContext; out: GainNode; hall: GainNode } | null {
  if (!useSound.getState().on) return null;
  if (!ctx) {
    ctx = new AudioContext();
    out = ctx.createGain();
    out.gain.value = 0.55;
    out.connect(ctx.createDynamicsCompressor()).connect(ctx.destination);
    // A small room for the piano: two seconds of fading noise makes a believable echo.
    const echo = ctx.createBuffer(2, ctx.sampleRate * 2, ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const data = echo.getChannelData(c);
      for (let i = 0; i < data.length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / data.length) ** 3.2;
    }
    const room = ctx.createConvolver();
    room.buffer = echo;
    hall = ctx.createGain();
    hall.gain.value = 0.22;
    hall.connect(room).connect(out);
  }
  if (ctx.state === "suspended") void ctx.resume();
  return { ctx, out: out!, hall: hall! };
}

function tone(freq: number, { at = 0, length = 0.5, gain = 0.3, type = "sine" as OscillatorType, bend = 1 } = {}) {
  const a = audio();
  if (!a) return;
  const t = a.ctx.currentTime + at;
  const osc = a.ctx.createOscillator();
  const env = a.ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t);
  if (bend !== 1) osc.frequency.exponentialRampToValueAtTime(freq * bend, t + length);
  env.gain.setValueAtTime(0, t);
  env.gain.linearRampToValueAtTime(gain, t + 0.006);
  env.gain.exponentialRampToValueAtTime(0.0001, t + length);
  osc.connect(env).connect(a.out);
  osc.start(t);
  osc.stop(t + length + 0.02);
}

function noise({ at = 0, length = 0.12, gain = 0.25, freq = 1800, q = 0.8 } = {}) {
  const a = audio();
  if (!a) return;
  const t = a.ctx.currentTime + at;
  const buffer = a.ctx.createBuffer(1, Math.ceil(a.ctx.sampleRate * length), a.ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / data.length) ** 2;
  const src = a.ctx.createBufferSource();
  src.buffer = buffer;
  const band = a.ctx.createBiquadFilter();
  band.type = "bandpass";
  band.frequency.value = freq;
  band.Q.value = q;
  const env = a.ctx.createGain();
  env.gain.value = gain;
  src.connect(band).connect(env).connect(a.out);
  src.start(t);
}

const WHITE_KEYS = [0, 2, 4, 5, 7, 9, 11];
/** Loudness of a piano string's overtones, from the note itself upwards. */
const OVERTONES = [1, 0.52, 0.3, 0.2, 0.11, 0.07, 0.04];

export const play = {
  /** One white key, counted up from C3. A struck string: its overtones are slightly sharp and die away first. */
  piano(key: number) {
    const a = audio();
    if (!a) return;
    const freq = 130.81 * 2 ** ((WHITE_KEYS[key % 7] + 12 * Math.floor(key / 7)) / 12);
    const t = a.ctx.currentTime;
    const ring = 3.4 - key * 0.07; // high strings stop sooner
    const felt = a.ctx.createBiquadFilter();
    felt.type = "lowpass";
    felt.frequency.setValueAtTime(Math.min(9000, freq * 9), t);
    felt.frequency.exponentialRampToValueAtTime(freq * 2.2, t + ring * 0.5);
    felt.connect(a.out);
    felt.connect(a.hall);
    OVERTONES.forEach((loud, i) => {
      const n = i + 1;
      const sharp = Math.sqrt(1 + 0.0004 * n * n);
      const length = ring / (1 + i * 0.55);
      for (const detune of n === 1 ? [-1.4, 1.4] : [0]) {
        const osc = a.ctx.createOscillator();
        const env = a.ctx.createGain();
        osc.frequency.value = freq * n * sharp;
        osc.detune.value = detune;
        env.gain.setValueAtTime(0, t);
        env.gain.linearRampToValueAtTime((loud * 0.26) / (n === 1 ? 2 : 1), t + 0.004);
        env.gain.exponentialRampToValueAtTime(loud * 0.05, t + length * 0.3);
        env.gain.exponentialRampToValueAtTime(0.00008, t + length);
        osc.connect(env).connect(felt);
        osc.start(t);
        osc.stop(t + length + 0.05);
      }
    });
    noise({ length: 0.03, gain: 0.09, freq: 1500, q: 0.6 }); // the hammer
  },
  chomp() {
    noise({ length: 0.07, gain: 0.5, freq: 950, q: 1.4 });
    tone(150, { length: 0.12, gain: 0.35, bend: 0.5 });
  },
  pop() {
    noise({ length: 0.09, gain: 0.7, freq: 1400, q: 0.5 });
    tone(520, { length: 0.1, gain: 0.3, bend: 0.3 });
  },
  shutter() {
    noise({ length: 0.035, gain: 0.5, freq: 3200, q: 0.7 });
    noise({ at: 0.09, length: 0.05, gain: 0.35, freq: 1900, q: 0.8 });
  },
  /** An instant camera pushing out a print. */
  print() {
    this.shutter();
    tone(118, { at: 0.12, length: 1.5, gain: 0.07, type: "sawtooth", bend: 0.86 });
    for (let i = 0; i < 9; i++) noise({ at: 0.14 + i * 0.16, length: 0.12, gain: 0.08, freq: 900 + (i % 2) * 260, q: 1.2 });
  },
  /** A rubber stamp coming down on paper. */
  stamp() {
    noise({ length: 0.06, gain: 0.7, freq: 420, q: 0.6 });
    tone(96, { length: 0.16, gain: 0.5, bend: 0.45 });
  },
  card() {
    noise({ length: 0.09, gain: 0.16, freq: 700, q: 0.7 });
  },
  /** One stroke of a toothbrush. */
  scrub() {
    noise({ length: 0.12, gain: 0.05, freq: 5200, q: 0.5 });
  },
  shine() {
    [0, 4, 7, 12].forEach((s, i) => tone(1046.5 * 2 ** (s / 12), { at: i * 0.05, length: 0.45, gain: 0.09 }));
  },
  fanfare() {
    [0, 4, 7, 12, 16].forEach((s, i) => tone(523.3 * 2 ** (s / 12), { at: i * 0.09, length: 0.7, gain: 0.16, type: "triangle" }));
  },
};
