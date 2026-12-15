import { test, expect } from '@playwright/test';
import {
  AMBIENT_SOUND_KEY,
  ambientLabel,
  classifyAmbientContextError,
  initialAmbientState,
  loadAmbientPreference,
  persistAmbientPreference,
  primaryAction,
  transition,
  distanceTone,
} from '../../src/lib/ambientPreference';
import { computeNarrativeTargets } from '../../src/lib/ambientGraph';
import { TRANSLATIONS } from '../../src/constants/translations';
import type { AmbientSoundState } from '../../src/lib/ambientPreference';

// Ambient sound (#22): the pure half of the feature. The machine separates the
// viewer's DESIRED state (the remembered preference) from ACTUAL playback, so the
// UI never claims sound that is not real and a denied autoplay is never retried
// behind the viewer's back.

const OFF = initialAmbientState(false);
const PENDING = initialAmbientState(true);

function play(): AmbientSoundState {
  return transition(transition(OFF, 'toggle-on').state, 'started').state;
}

function effectTypes(state: AmbientSoundState, event: Parameters<typeof transition>[1]) {
  return transition(state, event).effects.map((effect) => effect.type);
}

test.describe('ambient sound preference', () => {
  test('defaults to silent when storage is absent or unreadable', () => {
    expect(loadAmbientPreference()).toBe(false);
  });

  test('round-trips the preference through localStorage when available', () => {
    const memory = new Map<string, string>();
    const original = globalThis.localStorage;
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      value: {
        getItem: (key: string) => memory.get(key) ?? null,
        setItem: (key: string, value: string) => void memory.set(key, value),
      },
    });
    try {
      expect(loadAmbientPreference()).toBe(false);
      persistAmbientPreference(true);
      expect(memory.get(AMBIENT_SOUND_KEY)).toBe('1');
      expect(loadAmbientPreference()).toBe(true);
      persistAmbientPreference(false);
      expect(loadAmbientPreference()).toBe(false);
    } finally {
      Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: original });
    }
  });

  test('a remembered preference starts pending a gesture, never playing', () => {
    expect(initialAmbientState(false).phase).toBe('off');
    const pending = initialAmbientState(true);
    expect(pending.phase).toBe('pending-gesture');
    expect(pending.failure).toBeNull();
  });
});

test.describe('ambient sound state machine', () => {
  test('toggle-on from off starts the graph inside the gesture and remembers the choice', () => {
    const { state, effects } = transition(OFF, 'toggle-on');
    expect(state.phase).toBe('enabling');
    expect(effectTypes(OFF, 'toggle-on')).toEqual(['start', 'remember']);
    expect(effects[1]).toEqual({ type: 'remember', on: true });
  });

  test('enabling becomes playing once the graph is really running', () => {
    const enabling = transition(OFF, 'toggle-on').state;
    const { state, effects } = transition(enabling, 'started');
    expect(state.phase).toBe('playing');
    expect(state.failure).toBeNull();
    expect(effects).toEqual([]);
  });

  test('a denied resume lands in failed with the denial recorded', () => {
    const enabling = transition(OFF, 'toggle-on').state;
    const { state, effects } = transition(enabling, 'start-denied');
    expect(state.phase).toBe('failed');
    expect(state.failure).toBe('denied');
    expect(effects).toEqual([]);
  });

  test('a graph failure lands in failed as a plain error, retryable', () => {
    const enabling = transition(OFF, 'toggle-on').state;
    const { state } = transition(enabling, 'start-error');
    expect(state.phase).toBe('failed');
    expect(state.failure).toBe('error');
    expect(transition(state, 'retry').state.phase).toBe('enabling');
    expect(effectTypes(state, 'retry')).toEqual(['start']);
  });

  test('explicit off stops the graph, forgets nothing else, and never auto-resumes', () => {
    const playing = play();
    const { state, effects } = transition(playing, 'toggle-off');
    expect(state.phase).toBe('off');
    expect(effects).toEqual([{ type: 'stop' }, { type: 'remember', on: false }]);
    // A later gesture (click, key) must not bring the sound back on its own.
    const afterGesture = transition(state, 'gesture');
    expect(afterGesture.state.phase).toBe('off');
    expect(afterGesture.effects).toEqual([]);
  });

  test('a remembered preference only starts on a real gesture', () => {
    const { state, effects } = transition(PENDING, 'gesture');
    expect(state.phase).toBe('enabling');
    expect(effectTypes(PENDING, 'gesture')).toEqual(['start']);
    // The preference was remembered at the original toggle; no second write.
    expect(effects.some((effect) => effect.type === 'remember')).toBe(false);
  });

  test('pending can still be turned explicitly off', () => {
    const { state, effects } = transition(PENDING, 'toggle-off');
    expect(state.phase).toBe('off');
    expect(effects).toEqual([{ type: 'remember', on: false }]);
  });

  test('rapid retoggles never stack a second start', () => {
    const enabling = transition(OFF, 'toggle-on').state;
    // Toggle-on again mid-start: no extra start effect, still enabling.
    expect(transition(enabling, 'toggle-on').effects).toEqual([]);
    expect(transition(enabling, 'toggle-on').state.phase).toBe('enabling');
    // A gesture in playing is meaningless — the graph already exists.
    const playing = play();
    expect(transition(playing, 'gesture').effects).toEqual([]);
    expect(transition(playing, 'toggle-on').effects).toEqual([]);
  });

  test('background suspends playback; returning resumes only because it was playing', () => {
    const playing = play();
    const hidden = transition(playing, 'hidden');
    expect(hidden.effects).toEqual([{ type: 'suspend' }]);
    expect(hidden.state.phase).toBe('playing');
    expect(hidden.state.backgrounded).toBe(true);
    expect(hidden.state.resumeOnReturn).toBe(true);

    const visible = transition(hidden.state, 'visible');
    expect(visible.effects).toEqual([{ type: 'resume' }]);
    expect(visible.state.backgrounded).toBe(false);
    expect(visible.state.resumeOnReturn).toBe(false);
  });

  test('backgrounding silence stays silent: no suspend, no catch-up resume', () => {
    for (const quiet of [OFF, PENDING]) {
      const hidden = transition(quiet, 'hidden');
      expect(hidden.effects).toEqual([]);
      const visible = transition(hidden.state, 'visible');
      expect(visible.effects).toEqual([]);
    }
  });

  test('a thrown AudioContext maps onto the honest start event', () => {
    expect(classifyAmbientContextError(new DOMException('blocked', 'NotAllowedError'))).toBe('start-denied');
    expect(classifyAmbientContextError(new Error('offline'))).toBe('start-error');
    const denied = transition(transition(OFF, 'toggle-on').state, 'start-denied');
    const failed = transition(transition(OFF, 'toggle-on').state, 'start-error');
    expect(denied.state.phase).toBe('failed');
    expect(denied.state.failure).toBe('denied');
    expect(failed.state.phase).toBe('failed');
    expect(failed.state.failure).toBe('error');
    // The toggle never claims to be playing: the failed label is retry.
    expect(TRANSLATIONS.en.ambientRetry.toLowerCase()).toContain('retry');
    expect(TRANSLATIONS.ch.ambientRetry).toContain('重试');
    expect(TRANSLATIONS.en.ambientSound.toLowerCase()).not.toContain('retry');
  });

  // #151: the compact bar's row has room for a few words.
  test('the toggle says the three states in few words on the compact bar, and in full on the wide bar', () => {
    const long = {
      'pending-gesture': 'Tap to start ambient sound',
      enabling: 'Starting ambient sound…',
      failed: 'Retry ambient sound',
    } as const;
    const short = {
      'pending-gesture': 'Tap for sound',
      enabling: 'Starting…',
      failed: 'Tap to retry',
    } as const;
    for (const phase of ['pending-gesture', 'enabling', 'failed'] as const) {
      expect(ambientLabel(phase, TRANSLATIONS.en, false)).toBe(long[phase]);
      expect(ambientLabel(phase, TRANSLATIONS.en, true)).toBe(short[phase]);
    }
    // 中文 says the three states the same way on both bars. So do the resting and
    // the playing label everywhere.
    for (const phase of ['off', 'pending-gesture', 'enabling', 'playing', 'failed'] as const) {
      expect(ambientLabel(phase, TRANSLATIONS.ch, true)).toBe(ambientLabel(phase, TRANSLATIONS.ch, false));
    }
    for (const words of [TRANSLATIONS.en, TRANSLATIONS.ch]) {
      for (const phase of ['off', 'playing'] as const) {
        expect(ambientLabel(phase, words, true)).toBe(ambientLabel(phase, words, false));
      }
      expect(ambientLabel('playing', words, false)).toBe(words.ambientSound);
    }
  });

  test('a denial is never auto-retried on foreground return', () => {
    const enabling = transition(OFF, 'toggle-on').state;
    const failed = transition(enabling, 'start-denied').state;
    const hidden = transition(failed, 'hidden');
    const visible = transition(hidden.state, 'visible');
    expect(visible.effects).toEqual([]);
    expect(visible.state.phase).toBe('failed');
  });

  test('a resume the browser rejects after the fact still lands honestly in failed', () => {
    const playing = play();
    const denied = transition(playing, 'start-denied');
    expect(denied.state.phase).toBe('failed');
    expect(denied.state.failure).toBe('denied');
    // Retry remains the viewer's move.
    expect(transition(denied.state, 'retry').effects).toEqual([{ type: 'start' }]);
  });

  test('a start landing while backgrounded suspends at once and waits for the return', () => {
    // The race: toggle-on, tab hides before AudioContext.resume() resolves.
    const enabling = transition(OFF, 'toggle-on').state;
    const hidden = transition(enabling, 'hidden').state;
    expect(hidden.phase).toBe('enabling');
    expect(hidden.backgrounded).toBe(true);

    const started = transition(hidden, 'started');
    expect(started.state.phase).toBe('playing');
    expect(started.state.backgrounded).toBe(true);
    expect(started.state.resumeOnReturn).toBe(true);
    // Sound must not play in the background — suspend immediately.
    expect(started.effects).toEqual([{ type: 'suspend' }]);

    // The legitimate foreground return resumes it.
    const visible = transition(started.state, 'visible');
    expect(visible.effects).toEqual([{ type: 'resume' }]);
    expect(visible.state.phase).toBe('playing');
  });

  test('turning off mid-start stops whatever exists', () => {
    const enabling = transition(OFF, 'toggle-on').state;
    const { state, effects } = transition(enabling, 'toggle-off');
    expect(state.phase).toBe('off');
    expect(effects).toEqual([{ type: 'stop' }, { type: 'remember', on: false }]);
  });
});

test.describe('primary action routing', () => {
  test('the toggle press means one thing per phase, decided in one place', () => {
    expect(primaryAction('off')).toBe('toggle-on');
    expect(primaryAction('pending-gesture')).toBe('gesture');
    expect(primaryAction('failed')).toBe('retry');
    expect(primaryAction('enabling')).toBe('toggle-off');
    expect(primaryAction('playing')).toBe('toggle-off');
  });
});

test.describe('distance tone', () => {
  test('stays barely-there across the whole zoom range', () => {
    for (let d = 5; d <= 40; d += 1) {
      const tone = distanceTone(d);
      expect(tone.gain).toBeGreaterThanOrEqual(0.8);
      expect(tone.gain).toBeLessThanOrEqual(1.05);
      expect(tone.cutoffHz).toBeGreaterThanOrEqual(300);
      expect(tone.cutoffHz).toBeLessThanOrEqual(900);
    }
  });

  test('farther is quieter and darker, monotonically', () => {
    let previous = distanceTone(5);
    for (let d = 6; d <= 40; d += 1) {
      const tone = distanceTone(d);
      expect(tone.gain).toBeLessThanOrEqual(previous.gain);
      expect(tone.cutoffHz).toBeLessThanOrEqual(previous.cutoffHz);
      previous = tone;
    }
  });

  test('clamps outside the zoom range instead of drifting', () => {
    expect(distanceTone(0)).toEqual(distanceTone(5));
    expect(distanceTone(1000)).toEqual(distanceTone(40));
  });
});

test.describe('narrative soundscape choreography', () => {
  test('15s opening score swells drone, blooms fifth at bridge ignition, widens on river reveal, and settles continuously', () => {
    const start = computeNarrativeTargets(
      { openingTimeSec: 0.2, bridgeReveal01: 0, riverReveal01: 0, dragVelocity01: 0, dragPan: 0, epilogueActive: false },
      600,
      0.5,
      0.5,
    );
    const bridge = computeNarrativeTargets(
      { openingTimeSec: 3.2, bridgeReveal01: 0.85, riverReveal01: 0.1, dragVelocity01: 0, dragPan: 0, epilogueActive: false },
      600,
      0.5,
      0.5,
    );
    const river = computeNarrativeTargets(
      { openingTimeSec: 9.5, bridgeReveal01: 1, riverReveal01: 0.9, dragVelocity01: 0, dragPan: 0, epilogueActive: false },
      600,
      0.5,
      0.5,
    );
    const settled = computeNarrativeTargets(
      { openingTimeSec: 15.0, bridgeReveal01: 1, riverReveal01: 1, dragVelocity01: 0, dragPan: 0, epilogueActive: false },
      600,
      0.5,
      0.5,
    );
    const explore = computeNarrativeTargets(
      { openingTimeSec: null, bridgeReveal01: 1, riverReveal01: 1, dragVelocity01: 0, dragPan: 0, epilogueActive: false },
      600,
      0.5,
      0.5,
    );

    expect(start.droneGain).toBeLessThan(bridge.droneGain);
    expect(bridge.fifthBloomGain).toBeGreaterThan(0.02);
    expect(river.noiseCutoffHz).toBeGreaterThan(start.noiseCutoffHz);
    expect(river.shimmerGain).toBeGreaterThan(start.shimmerGain);
    // Settled opening matches steady explore seamlessly (zero click/step at handoff)
    expect(settled.droneGain).toBeCloseTo(explore.droneGain, 5);
    expect(settled.fifthBloomGain).toBeCloseTo(0, 5);
    expect(settled.noiseCutoffHz).toBeCloseTo(explore.noiseCutoffHz, 5);
    expect(settled.shimmerGain).toBeCloseTo(explore.shimmerGain, 5);
    expect(settled.wetGain).toBeCloseTo(explore.wetGain, 5);
  });

  test('epilogue hush attenuates shimmer, deepens warm reverb, and keeps Mira A heartbeat', () => {
    const explore = computeNarrativeTargets(
      { openingTimeSec: null, bridgeReveal01: 1, riverReveal01: 1, dragVelocity01: 0, dragPan: 0, epilogueActive: false },
      650,
      0.8,
      0.6,
    );
    const epilogue = computeNarrativeTargets(
      { openingTimeSec: null, bridgeReveal01: 1, riverReveal01: 1, dragVelocity01: 0, dragPan: 0, epilogueActive: true },
      650,
      0.8,
      0.6,
    );
    expect(epilogue.shimmerGain).toBeLessThan(explore.shimmerGain);
    expect(epilogue.wetGain).toBeGreaterThan(explore.wetGain);
    expect(epilogue.droneGain).toBeGreaterThanOrEqual(explore.droneGain);
  });

  test('orbital drag Doppler breeze scales with angular drag velocity and returns to zero at rest', () => {
    const rest = computeNarrativeTargets(
      { openingTimeSec: null, bridgeReveal01: 1, riverReveal01: 1, dragVelocity01: 0, dragPan: 0, epilogueActive: false },
      600,
      0.5,
      0.5,
    );
    const orbitDrag = computeNarrativeTargets(
      { openingTimeSec: null, bridgeReveal01: 1, riverReveal01: 1, dragVelocity01: 0.75, dragPan: -0.6, epilogueActive: false },
      600,
      0.5,
      0.5,
    );
    expect(rest.dragBreezeGain).toBe(0);
    expect(orbitDrag.dragBreezeGain).toBeGreaterThan(0.05);
    expect(orbitDrag.dragBandpassHz).toBeGreaterThan(rest.dragBandpassHz);
    expect(orbitDrag.dragPan).toBeCloseTo(-0.6, 5);
  });
});
