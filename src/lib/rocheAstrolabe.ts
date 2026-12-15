// Pure Roche-lobe equipotential math for the binary astrolabe chart.
// Zero Three.js or React dependencies so unit specs run cleanly in Node.

export const ROCHE_SEGMENTS = 128;
export const ENVELOPE_SEGMENTS = 144;

// Effective Roche potential in normalized co-rotating coordinates where primary A
// sits at (-mu, 0), companion B sits at (1 - mu, 0), and mu = q / (1 + q).
function rochePotential(u: number, v: number, mu: number): number {
  const rA = Math.hypot(u + mu, v);
  const rB = Math.hypot(u - (1 - mu), v);
  return (1 - mu) / Math.max(rA, 1e-6) + mu / Math.max(rB, 1e-6) + 0.5 * (u * u + v * v);
}

// Solve the inner Lagrange point L1 fraction f_L1 in (0, 1) from Mira A toward Mira B
// for mass ratio q = M_B / M_A.
export function solveRocheL1Fraction(massRatio: number): number {
  const q = Math.max(1e-4, massRatio);
  const mu = q / (1 + q);
  const dOmegaDu = (u: number) =>
    -(1 - mu) / Math.pow(u + mu, 2) + mu / Math.pow(1 - mu - u, 2) + u;

  let lo = -mu + 1e-4;
  let hi = 1 - mu - 1e-4;
  for (let i = 0; i < 64; i++) {
    const mid = 0.5 * (lo + hi);
    if (dOmegaDu(mid) < 0) lo = mid;
    else hi = mid;
  }
  return 0.5 * (lo + hi) + mu;
}

// Solve the outer L2 position u_L2 > 1 - mu in co-rotating coordinates.
function solveRocheL2U(mu: number): number {
  const dOmegaDu = (u: number) =>
    -(1 - mu) / Math.pow(u + mu, 2) - mu / Math.pow(u - (1 - mu), 2) + u;
  let lo = 1 - mu + 1e-4;
  let hi = 2.5;
  for (let i = 0; i < 64; i++) {
    const mid = 0.5 * (lo + hi);
    if (dOmegaDu(mid) < 0) lo = mid;
    else hi = mid;
  }
  return 0.5 * (lo + hi);
}

export interface RocheNormalizedContours {
  fL1: number;
  lobeA: Array<{ angle: number; r: number }>;
  lobeB: Array<{ angle: number; r: number }>;
  envelope: Array<{ angle: number; r: number }>;
}

// Precompute exact normalized Roche-lobe figure-8 contours + common-envelope peanut
// once for the binary's mass ratio, so per-frame world mapping costs zero root solves.
export function buildNormalizedRocheContours(massRatio: number): RocheNormalizedContours {
  const q = Math.max(1e-4, massRatio);
  const mu = q / (1 + q);
  const fL1 = solveRocheL1Fraction(q);
  const uL1 = fL1 - mu;
  const omegaL1 = rochePotential(uL1, 0, mu);
  const uL2 = solveRocheL2U(mu);
  const omegaEnv = rochePotential(uL2, 0, mu) + 0.015;

  const solvePolar = (
    cx: number,
    targetOmega: number,
    angle: number,
    maxR: number,
  ): number => {
    const ca = Math.cos(angle);
    const sa = Math.sin(angle);
    let lo = 1e-4;
    let hi = maxR;
    for (let i = 0; i < 36; i++) {
      const mid = 0.5 * (lo + hi);
      const val = rochePotential(cx + mid * ca, mid * sa, mu);
      if (val > targetOmega) lo = mid;
      else hi = mid;
    }
    return 0.5 * (lo + hi);
  };

  const lobeA: Array<{ angle: number; r: number }> = [];
  for (let i = 0; i <= ROCHE_SEGMENTS; i++) {
    const angle = (i / ROCHE_SEGMENTS) * Math.PI * 2;
    const r = i === 0 || i === ROCHE_SEGMENTS ? fL1 : solvePolar(-mu, omegaL1, angle, fL1 * 1.05);
    lobeA.push({ angle, r });
  }

  const lobeB: Array<{ angle: number; r: number }> = [];
  for (let i = 0; i <= ROCHE_SEGMENTS; i++) {
    const angle = (i / ROCHE_SEGMENTS) * Math.PI * 2;
    const isL1 = i === ROCHE_SEGMENTS / 2;
    const r = isL1 ? 1 - fL1 : solvePolar(1 - mu, omegaL1, angle, (1 - fL1) * 1.05);
    lobeB.push({ angle, r });
  }

  const envelope: Array<{ angle: number; r: number }> = [];
  for (let i = 0; i <= ENVELOPE_SEGMENTS; i++) {
    const angle = (i / ENVELOPE_SEGMENTS) * Math.PI * 2;
    const ca = Math.cos(angle);
    const sa = Math.sin(angle);
    let lo = Math.abs(ca) > 0.85 ? (ca > 0 ? 1 - mu + 0.04 : mu + 0.04) : 0.04;
    let hi = 1.45;
    for (let step = 0; step < 36; step++) {
      const mid = 0.5 * (lo + hi);
      const val = rochePotential(mid * ca, mid * sa, mu);
      if (val > omegaEnv) lo = mid;
      else hi = mid;
    }
    envelope.push({ angle, r: 0.5 * (lo + hi) });
  }

  return { fL1, lobeA, lobeB, envelope };
}
