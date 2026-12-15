// The ambient sound itself (#22, ADR-0004): original procedural synthesis, no
// audio files and no third-party material, so provenance is trivial.
//
// Spacious stereo soundscape, still zero external media:
//
//   reverb       3.8s procedural stereo velvet-noise ConvolverNode (~4ms startup)
//   noise bed    looped stereo filtered dust -> distance-mapped lowpass
//                -> slow swell (LFO on gain) -------------------> master + reverb
//   drag breeze  same dust source -> velocity-driven bandpass + pan -> master + reverb
//   warm drone   detuned 54 Hz pair + 81 Hz fifth + 108 Hz warm triangle
//                -> pulsation-synced lowpass -------------------> master + reverb
//   fifth bloom  162.18 / 243.27 Hz L1-bridge ignition bloom ------> reverb
//   glass air    three binaurally panned Lydian harmonics (324 / 487 / 608 Hz)
//                with slow asynchronous swells -----------------> reverb
//   star tones   resonant bowl (Mira A), sapphire harmonic (Mira B), arpeggio (Tail)
//   river chime  whisper-soft crystalline overtones triggered when sweeping
//                through the river's spine ---------------------> pan -> reverb
//
// Written against BaseAudioContext so OfflineAudioContext renders build the same graph.

import { distanceTone, type AmbientTone } from './ambientPreference';

export const AMBIENT_BASE_LEVEL = 0.18;

const CHIME_SCALE_HZ = [324.4, 364.9, 432.5, 486.6, 540.7, 648.8, 729.9] as const;
const CHIME_MIN_INTERVAL_MS = 280;
const STAR_TONE_MIN_INTERVAL_MS = 180;

export type StarToneKind = 'miraA' | 'miraB' | 'tail';

export interface AmbientNarrativeState {
  openingTimeSec: number | null;
  bridgeReveal01: number;
  riverReveal01: number;
  dragVelocity01: number;
  dragPan: number;
  epilogueActive: boolean;
}

export interface NarrativeTargets {
  droneGain: number;
  droneCutoffHz: number;
  fifthBloomGain: number;
  noiseGain: number;
  noiseCutoffHz: number;
  shimmerGain: number;
  wetGain: number;
  dragBreezeGain: number;
  dragBandpassHz: number;
  dragPan: number;
}

export interface AmbientGraph {
  master: GainNode;
  start: () => void;
  stop: () => void;
  setTone: (tone: AmbientTone) => void;
  setPulse: (heartbeat01: number, brightness01: number) => void;
  setNarrative: (
    narrative: AmbientNarrativeState,
    baseCutoffHz: number,
    heartbeat01: number,
    brightness01: number,
  ) => void;
  triggerRiverChime: (ndcX: number, ndcY: number) => void;
  triggerStarTone: (star: StarToneKind) => void;
}

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp01((x - edge0) / Math.max(1e-5, edge1 - edge0));
  return t * t * (3 - 2 * t);
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * clamp01(t);
}

// Pure narrative choreography mapping for the 15s opening score, orbital drag Doppler
// breeze, and epilogue hush — shared by the live audio graph and unit tests.
export function computeNarrativeTargets(
  state: AmbientNarrativeState,
  baseCutoffHz: number,
  heartbeat01: number,
  brightness01: number,
): NarrativeTargets {
  const h = clamp01(heartbeat01);
  const b = clamp01(brightness01);
  const steadyDroneCutoff = 115 + h * 95 + b * 55;
  const steadyShimmer = 0.032 + b * 0.042;
  const dragVel = clamp01(state.dragVelocity01);
  const dragPan = Math.max(-0.85, Math.min(0.85, state.dragPan));

  if (state.epilogueActive) {
    return {
      droneGain: 0.50,
      droneCutoffHz: 98 + h * 72 + b * 24,
      fifthBloomGain: 0,
      noiseGain: 0.18,
      noiseCutoffHz: Math.min(baseCutoffHz, 340),
      shimmerGain: 0.012,
      wetGain: 0.82,
      dragBreezeGain: dragVel * 0.03,
      dragBandpassHz: 260 + dragVel * 480,
      dragPan,
    };
  }

  if (state.openingTimeSec !== null) {
    const t = Math.max(0, state.openingTimeSec);
    // 0-2s: deep sub-swell rises gently from near-silence as Mira A glows in.
    const subSwell = smoothstep(0, 2.0, t);
    // 2-4s: ethereal fifth harmonic resonance blooms as L1 bridge ignites, resolving by 15s.
    const bridgeIn = smoothstep(0.05, 0.75, clamp01(state.bridgeReveal01));
    const settleResolve = smoothstep(12.5, 15.0, t);
    const fifthBloomGain = 0.048 * bridgeIn * (1 - settleResolve);
    // 4-12s: river unfurl widens noise cutoff and cathedral shimmer, then resolves at 12.5-15s.
    const riverUnfurl = clamp01(state.riverReveal01) * smoothstep(3.0, 11.5, t);
    const openingShimmer = lerp(0.008, 0.072, riverUnfurl);
    const openingCutoff = lerp(240, baseCutoffHz * 1.18, riverUnfurl);

    return {
      droneGain: lerp(0.06, 0.44, subSwell),
      droneCutoffHz: lerp(85, steadyDroneCutoff, smoothstep(0.2, 4.5, t)),
      fifthBloomGain,
      noiseGain: lerp(0.10, 0.34, smoothstep(1.5, 11.0, t)),
      noiseCutoffHz: lerp(openingCutoff, baseCutoffHz, settleResolve),
      shimmerGain: lerp(openingShimmer, steadyShimmer, settleResolve),
      wetGain: lerp(lerp(0.46, 0.72, riverUnfurl), 0.62, settleResolve),
      dragBreezeGain: 0,
      dragBandpassHz: 320,
      dragPan: 0,
    };
  }

  return {
    droneGain: 0.44,
    droneCutoffHz: steadyDroneCutoff,
    fifthBloomGain: 0,
    noiseGain: 0.34,
    noiseCutoffHz: baseCutoffHz,
    shimmerGain: steadyShimmer,
    wetGain: 0.62,
    dragBreezeGain: dragVel * 0.13,
    dragBandpassHz: 260 + dragVel * 680,
    dragPan,
  };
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

  // Orbital drag Doppler breeze: noise -> velocity-mapped bandpass -> stereo pan -> master + reverb.
  const dragBandpass = context.createBiquadFilter();
  dragBandpass.type = 'bandpass';
  dragBandpass.frequency.value = 320;
  dragBandpass.Q.value = 1.8;
  const dragGain = context.createGain();
  dragGain.gain.value = 0;
  const dragPanner = connectPanned(context, dragBandpass.connect(dragGain), master, 0);
  if (convolver) (dragPanner ?? dragGain).connect(reverbBus);
  noise.connect(dragBandpass);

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

  // Ethereal fifth harmonic resonance (blooms during 2-4s L1 bridge ignition).
  const fifthBloomGain = context.createGain();
  fifthBloomGain.gain.value = 0;
  fifthBloomGain.connect(reverbBus);
  const fifthOscs: OscillatorNode[] = [];
  for (const spec of [
    { freq: 162.18, gain: 0.56, pan: -0.25 },
    { freq: 243.27, gain: 0.42, pan: 0.28 },
  ]) {
    const osc = context.createOscillator();
    osc.type = 'sine';
    osc.frequency.value = spec.freq;
    const g = context.createGain();
    g.gain.value = spec.gain;
    connectPanned(context, osc.connect(g), fifthBloomGain, spec.pan);
    fifthOscs.push(osc);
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

  const sources: AudioScheduledSourceNode[] = [
    noise,
    noiseLfo,
    droneLfo,
    ...droneOscs,
    ...fifthOscs,
    ...shimmerOscs,
  ];
  lowpass.frequency.value = distanceTone(0).cutoffHz;

  let stopped = false;
  let lastChimeAt = 0;
  let lastStarToneAt = 0;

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
      fifthBloomGain.disconnect();
      dragBandpass.disconnect();
      dragGain.disconnect();
      dragPanner?.disconnect();
      droneFilter.disconnect();
      droneGain.disconnect();
      noiseGain.disconnect();
      lowpass.disconnect();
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
    setNarrative(
      narrative: AmbientNarrativeState,
      baseCutoffHz: number,
      heartbeat01: number,
      brightness01: number,
    ) {
      if (stopped) return;
      const now = context.currentTime;
      const targets = computeNarrativeTargets(narrative, baseCutoffHz, heartbeat01, brightness01);
      droneGain.gain.setTargetAtTime(targets.droneGain, now, 0.24);
      droneFilter.frequency.setTargetAtTime(targets.droneCutoffHz, now, 0.18);
      fifthBloomGain.gain.setTargetAtTime(targets.fifthBloomGain, now, 0.22);
      noiseGain.gain.setTargetAtTime(targets.noiseGain, now, 0.25);
      lowpass.frequency.setTargetAtTime(targets.noiseCutoffHz, now, 0.22);
      shimmerBus.gain.setTargetAtTime(targets.shimmerGain, now, 0.28);
      if (wetGain) wetGain.gain.setTargetAtTime(targets.wetGain, now, 0.35);
      dragGain.gain.setTargetAtTime(targets.dragBreezeGain, now, 0.09);
      dragBandpass.frequency.setTargetAtTime(targets.dragBandpassHz, now, 0.09);
      if (dragPanner) dragPanner.pan.setTargetAtTime(targets.dragPan, now, 0.09);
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
      const panner = connectPanned(context, gain, reverbBus, ndcX * 0.72);
      osc.onended = () => {
        osc.disconnect();
        gain.disconnect();
        panner?.disconnect();
      };
      osc.start(now);
      osc.stop(now + 1.95);
    },
    triggerStarTone(star: StarToneKind) {
      if (stopped) return;
      const nowMs = Date.now();
      if (nowMs - lastStarToneAt < STAR_TONE_MIN_INTERVAL_MS) return;
      lastStarToneAt = nowMs;
      const now = context.currentTime;

      if (star === 'miraA') {
        // Warm ~108 Hz resonant bowl / low cello overtone bloom through reverb
        const filter = context.createBiquadFilter();
        filter.type = 'lowpass';
        filter.frequency.value = 420;
        const env = context.createGain();
        env.gain.setValueAtTime(0.0001, now);
        env.gain.exponentialRampToValueAtTime(0.11, now + 0.14);
        env.gain.exponentialRampToValueAtTime(0.0001, now + 3.4);
        filter.connect(env);
        env.connect(reverbBus);
        env.connect(master);

        const oscs: OscillatorNode[] = [];
        const gains: GainNode[] = [];
        const partials: Array<{ freq: number; type: OscillatorType; gain: number }> = [
          { freq: 108.15, type: 'sine', gain: 0.65 },
          { freq: 162.22, type: 'sine', gain: 0.28 },
          { freq: 216.3, type: 'triangle', gain: 0.14 },
        ];
        partials.forEach((p) => {
          const osc = context.createOscillator();
          osc.type = p.type;
          osc.frequency.value = p.freq;
          const g = context.createGain();
          g.gain.value = p.gain;
          osc.connect(g).connect(filter);
          oscs.push(osc);
          gains.push(g);
        });
        oscs[0].onended = () => {
          oscs.forEach((o) => o.disconnect());
          gains.forEach((g) => g.disconnect());
          filter.disconnect();
          env.disconnect();
        };
        oscs.forEach((o) => {
          o.start(now);
          o.stop(now + 3.5);
        });
        return;
      }

      if (star === 'miraB') {
        // Crisp ~648 Hz icy sapphire glass crystalline harmonic
        const env = context.createGain();
        env.gain.setValueAtTime(0.0001, now);
        env.gain.exponentialRampToValueAtTime(0.068, now + 0.025);
        env.gain.exponentialRampToValueAtTime(0.0001, now + 2.6);
        const panner = connectPanned(context, env, reverbBus, 0.32);

        const oscs: OscillatorNode[] = [];
        const gains: GainNode[] = [];
        for (const [freq, weight] of [
          [648.8, 0.62],
          [650.4, 0.36],
          [973.2, 0.22],
        ] as const) {
          const osc = context.createOscillator();
          osc.type = 'sine';
          osc.frequency.value = freq;
          const g = context.createGain();
          g.gain.value = weight;
          osc.connect(g).connect(env);
          oscs.push(osc);
          gains.push(g);
        }
        oscs[0].onended = () => {
          oscs.forEach((o) => o.disconnect());
          gains.forEach((g) => g.disconnect());
          env.disconnect();
          panner?.disconnect();
        };
        oscs.forEach((o) => {
          o.start(now);
          o.stop(now + 2.7);
        });
        return;
      }

      // 'tail': airy pentatonic wind-chime shimmer arpeggio
      const notes = [324.4, 432.5, 540.7, 648.8];
      notes.forEach((freq, idx) => {
        const startAt = now + idx * 0.095;
        const osc = context.createOscillator();
        osc.type = 'sine';
        osc.frequency.value = freq;
        const g = context.createGain();
        g.gain.setValueAtTime(0.0001, startAt);
        g.gain.exponentialRampToValueAtTime(0.036, startAt + 0.035);
        g.gain.exponentialRampToValueAtTime(0.0001, startAt + 1.8);
        osc.connect(g);
        const panner = connectPanned(context, g, reverbBus, -0.55 + idx * 0.33);
        osc.onended = () => {
          osc.disconnect();
          g.disconnect();
          panner?.disconnect();
        };
        osc.start(startAt);
        osc.stop(startAt + 1.9);
      });
    },
  };
}
