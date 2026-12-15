// Shared imperative pointer-wake state for interactive stardust trails and river
// fluid ripples. Written from pointer events / useFrame without React churn.
// Always zeroed under captureMode() or reducedMotion so baselines stay deterministic.

export const WAKE_TRAIL_POINTS = 6;

export interface PointerWakeState {
  // Current NDC [-1, 1] pointer position and smoothed velocity.
  ndcX: number;
  ndcY: number;
  velX: number;
  velY: number;
  activity: number;
  // Ring-smoothed recent trail positions in NDC (index 0 = newest).
  trailX: Float32Array;
  trailY: Float32Array;
  trailStrength: Float32Array;
  // Expanding concentric click ripple in NDC.
  rippleX: number;
  rippleY: number;
  rippleAge: number;
  rippleStrength: number;
}

export const pointerWake: PointerWakeState = {
  ndcX: 0,
  ndcY: 0,
  velX: 0,
  velY: 0,
  activity: 0,
  trailX: new Float32Array(WAKE_TRAIL_POINTS),
  trailY: new Float32Array(WAKE_TRAIL_POINTS),
  trailStrength: new Float32Array(WAKE_TRAIL_POINTS),
  rippleX: 0,
  rippleY: 0,
  rippleAge: 10,
  rippleStrength: 0,
};

export function resetPointerWake() {
  pointerWake.velX = 0;
  pointerWake.velY = 0;
  pointerWake.activity = 0;
  pointerWake.trailStrength.fill(0);
  pointerWake.rippleStrength = 0;
  pointerWake.rippleAge = 10;
}
