// The ambient sound itself (#22, ADR-0004): original procedural synthesis, no
// audio files and no third-party material, so provenance is trivial.
//
// Spacious stereo soundscape, still zero external media:
//
//   reverb       3.8s procedural stereo velvet-noise ConvolverNode (~4ms startup)
//   noise bed    looped stereo filtered dust -> distance-mapped lowpass
//                -> slow swell (LFO on gain) -------------------> master + reverb
//   warm drone   detuned 54 Hz pair + 81 Hz fifth + 108 Hz warm triangle
//                -> pulsation-synced lowpass -------------------> master + reverb
//   glass air    three binaurally panned Lydian harmonics (324 / 487 / 608 Hz)
//                with slow asynchronous swells -----------------> reverb
//   river chime  whisper-soft crystalline overtones triggered when sweeping
//                through the river's spine ---------------------> pan -> reverb
//
// Written against BaseAudioContext so OfflineAudioContext renders build the same graph.

import { distanceTone, type AmbientTone } from './ambientPreference';

export const AMBIENT_BASE_LEVEL = 0.18;

const CHIME_SCALE_HZ = [324.4, 364.9, 432.5, 486.6, 540.7, 648.8, 729.9] as const;
const CHIME_MIN_INTERVAL_MS = 280;

export interface AmbientGraph {
  master: GainNode;
  start: () => void;
  stop: () => void;
  setTone: (tone: AmbientTone) => void;
  setPulse: (heartbeat01: number, brightness01: number) => void;
  triggerRiverChime: (ndcX: number, ndcY: number) => void;
}

// Deterministic PRNG so offline renders and stereo reverb IRs stay reproducible.
function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Procedural stereo pink-ish cosmic dust buffer (no recorded material).
function makeNoiseBuffer(context: BaseAudioContext, seconds = 4): AudioBuffer {
  const length = Math.floor(context.sampleRate * seconds);
  const buffer = context.createBuffer(2, length, context.sampleRate);
  const rand = mulberry32(0x4d1a01);
  for (let ch = 0; ch < 2; ch++) {
    const data = buffer.getChannelData(ch);
    let smoothed = 0;
    for (let i = 0; i < length; i++) {
      const white = rand() * 2 - 1;
      smoothed += 0.028 * (white - smoothed);
      data[i] = smoothed * 2.8;
    }
  }
  return buffer;
}

// 3.8-second stereo velvet-noise impulse response: turns pure sines and filtered
// noise into an expansive deep-space cathedral without any audio assets.
function makeReverbImpulse(context: BaseAudioContext, seconds = 3.8): AudioBuffer {
  const sr = context.sampleRate;
  const length = Math.floor(sr * seconds);
  const buffer = context.createBuffer(2, length, sr);
  const rand = mulberry32(0x52e7b2);
  const attackSamples = Math.max(1, Math.floor(sr * 0.045));
  for (let ch = 0; ch < 2; ch++) {
    const data = buffer.getChannelData(ch);
    let prev = 0;
    for (let i = 0; i < length; i++) {
      const decay = Math.pow(1 - i / length, 2.75);
      const attack = Math.min(1, i / attackSamples);
      const raw = (rand() * 2 - 1) * decay * attack;
      // Gentle one-pole damping keeps reverb tails velvety rather than metallic.
      prev += 0.24 * (raw - prev);
      data[i] = prev * 0.62;
    }
  }
  return buffer;
}

function swell(context: BaseAudioContext, param: AudioParam, hz: number, depth: number): OscillatorNode {
  const lfo = context.createOscillator();
  lfo.type = 'sine';
  lfo.frequency.value = hz;
  const lfoGain = context.createGain();
  lfoGain.gain.value = depth;
  lfo.connect(lfoGain).connect(param);
  return lfo;
}

function connectPanned(context: BaseAudioContext, source: AudioNode, dest: AudioNode, pan: number) {
  if (typeof context.createStereoPanner === 'function') {
    const panner = context.createStereoPanner();
    panner.pan.value = Math.max(-0.9, Math.min(0.9, pan));
    source.connect(panner).connect(dest);
    return panner;
  }
  source.connect(dest);
  return null;
}

export function createAmbientGraph(context: BaseAudioContext): AmbientGraph {
  const master = context.createGain();
  master.gain.value = 0; // the shell fades in
  master.connect(context.destination);

  // Stereo convolution reverb bus (falls back gracefully to master if unavailable).
  let reverbBus: AudioNode = master;
  let convolver: ConvolverNode | null = null;
  let wetGain: GainNode | null = null;
  if (typeof context.createConvolver === 'function') {
    convolver = context.createConvolver();
    convolver.buffer = makeReverbImpulse(context);
    wetGain = context.createGain();
    wetGain.gain.value = 0.62;
    convolver.connect(wetGain).connect(master);
    reverbBus = convolver;
  }

  // Stereo noise bed -> distance-mapped lowpass -> slow swell -> master + reverb.
  const noise = context.createBufferSource();
  noise.buffer = makeNoiseBuffer(context);
  noise.loop = true;
  const lowpass = context.createBiquadFilter();
  lowpass.type = 'lowpass';
  lowpass.Q.value = 0.45;
  const noiseGain = context.createGain();
  noiseGain.gain.value = 0.34;
  const noiseLfo = swell(context, noiseGain.gain, 0.055, 0.12);
  noise.connect(lowpass).connect(noiseGain);
  noiseGain.connect(master);
  if (convolver) noiseGain.connect(reverbBus);

  // Warm Mira A sub-drone: detuned 54 Hz pair + 81 Hz open fifth + soft 108 Hz triangle
  // shaped by a lowpass filter that breathes with Mira A's ~8s visual pulsation.
  const droneFilter = context.createBiquadFilter();
  droneFilter.type = 'lowpass';
  droneFilter.frequency.value = 170;
  droneFilter.Q.value = 1.0;
  const droneGain = context.createGain();
  droneGain.gain.value = 0.44;
  const droneLfo = swell(context, droneGain.gain, 0.041, 0.11);
  droneFilter.connect(droneGain);
  droneGain.connect(master);
  if (convolver) droneGain.connect(reverbBus);

  const droneSpecs: Array<{ freq: number; type: OscillatorType; gain: number }> = [
    { freq: 54, type: 'sine', gain: 0.42 },
    { freq: 54.24, type: 'sine', gain: 0.42 },
    { freq: 81.09, type: 'sine', gain: 0.19 },
    { freq: 108.15, type: 'triangle', gain: 0.06 },
  ];
  const droneOscs: OscillatorNode[] = [];
  for (const spec of droneSpecs) {
    const osc = context.createOscillator();
    osc.type = spec.type;
    osc.frequency.value = spec.freq;
    const g = context.createGain();
    g.gain.value = spec.gain;
    osc.connect(g).connect(droneFilter);
    droneOscs.push(osc);
  }

  // Binaural Lydian glass shimmer (Mira B's starlight voice, drenched in stereo reverb).
  const shimmerBus = context.createGain();
  shimmerBus.gain.value = 0.048;
  shimmerBus.connect(reverbBus);

  const shimmerSpecs = [
    { freq: 162.5, gain: 0.38, lfoHz: 0.031, lfoDepth: 0.18, pan: -0.35 },
    { freq: 324.4, gain: 0.26, lfoHz: 0.067, lfoDepth: 0.15, pan: 0.48 },
    { freq: 486.6, gain: 0.14, lfoHz: 0.093, lfoDepth: 0.09, pan: -0.58 },
    { freq: 608.2, gain: 0.08, lfoHz: 0.052, lfoDepth: 0.05, pan: 0.22 },
  ] as const;
  const shimmerOscs: OscillatorNode[] = [];
  for (const spec of shimmerSpecs) {
    const osc = context.createOscillator();
    osc.type = 'sine';
    osc.frequency.value = spec.freq;
    const g = context.createGain();
    g.gain.value = spec.gain;
    const lfo = swell(context, g.gain, spec.lfoHz, spec.lfoDepth);
    connectPanned(context, osc.connect(g), shimmerBus, spec.pan);
    shimmerOscs.push(osc, lfo);
  }

  const sources: AudioScheduledSourceNode[] = [noise, noiseLfo, droneLfo, ...droneOscs, ...shimmerOscs];
  lowpass.frequency.value = distanceTone(0).cutoffHz;

  let stopped = false;
  let lastChimeAt = 0;

  return {
    master,
    start() {
      const when = context.currentTime;
      for (const source of sources) source.start(when);
    },
    stop() {
      stopped = true;
      for (const source of sources) {
        try {
          source.stop();
        } catch {
          // Already stopped: stopping twice must never throw through the shell.
        }
        source.disconnect();
      }
      convolver?.disconnect();
      wetGain?.disconnect();
      shimmerBus.disconnect();
      droneFilter.disconnect();
      master.disconnect();
    },
    setTone(next: AmbientTone) {
      if (stopped) return;
      lowpass.frequency.setTargetAtTime(next.cutoffHz, context.currentTime, 0.2);
    },
    setPulse(heartbeat01: number, brightness01: number) {
      if (stopped) return;
      const now = context.currentTime;
      const h = Math.max(0, Math.min(1, heartbeat01));
      const b = Math.max(0, Math.min(1, brightness01));
      // Mira A's 8s breathing gently opens and closes the sub-drone filter.
      droneFilter.frequency.setTargetAtTime(115 + h * 95 + b * 55, now, 0.16);
      // Brighter nights of the 332-day cycle lift the glass shimmer slightly.
      shimmerBus.gain.setTargetAtTime(0.032 + b * 0.042, now, 0.28);
    },
    triggerRiverChime(ndcX: number, ndcY: number) {
      if (stopped) return;
      const nowMs = Date.now();
      if (nowMs - lastChimeAt < CHIME_MIN_INTERVAL_MS) return;
      lastChimeAt = nowMs;

      const idx = Math.floor(
        Math.max(0, Math.min(CHIME_SCALE_HZ.length - 1, ((ndcY + 1) * 0.5) * CHIME_SCALE_HZ.length)),
      );
      const now = context.currentTime;
      const osc = context.createOscillator();
      osc.type = 'sine';
      osc.frequency.value = CHIME_SCALE_HZ[idx];

      const gain = context.createGain();
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.exponentialRampToValueAtTime(0.042, now + 0.045);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 1.85);

      osc.connect(gain);
      connectPanned(context, gain, reverbBus, ndcX * 0.72);
      osc.start(now);
      osc.stop(now + 1.95);
    },
  };
}
