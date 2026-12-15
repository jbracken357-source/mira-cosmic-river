import { test, expect } from '@playwright/test';
import {
  buildNormalizedRocheContours,
  solveRocheL1Fraction,
} from '../../src/lib/rocheAstrolabe';

test.describe('CelestialAstrolabe Roche math', () => {
  test('solves L1 accurately for q = 0.5 and symmetric q = 1', () => {
    const fHalf = solveRocheL1Fraction(0.5);
    expect(fHalf).toBeGreaterThan(0.56);
    expect(fHalf).toBeLessThan(0.58);

    const fEqual = solveRocheL1Fraction(1);
    expect(fEqual).toBeCloseTo(0.5, 6);
  });

  test('builds closed figure-8 Roche lobes meeting precisely at L1', () => {
    const contours = buildNormalizedRocheContours(0.5);
    expect(contours.lobeA.length).toBeGreaterThan(32);
    expect(contours.lobeB.length).toBe(contours.lobeA.length);
    expect(contours.envelope.length).toBeGreaterThan(32);

    // Lobe A at angle = 0 points directly along +u to L1.
    expect(contours.lobeA[0].r).toBeCloseTo(contours.fL1, 6);
    expect(contours.lobeA[contours.lobeA.length - 1].r).toBeCloseTo(contours.lobeA[0].r, 6);

    // Lobe B at angle = PI points directly along -u to L1 (distance 1 - fL1 from B).
    const midIdx = (contours.lobeB.length - 1) / 2;
    expect(contours.lobeB[midIdx].r).toBeCloseTo(1 - contours.fL1, 6);

    // Upper/lower lobe symmetry across the binary axis.
    const qIdx = Math.floor((contours.lobeA.length - 1) / 4);
    expect(contours.lobeA[qIdx].r).toBeCloseTo(contours.lobeA[contours.lobeA.length - 1 - qIdx].r, 5);
    expect(contours.lobeB[qIdx].r).toBeCloseTo(contours.lobeB[contours.lobeB.length - 1 - qIdx].r, 5);

    // Outer common-envelope peanut stays bounded and encloses both stars.
    for (const pt of contours.envelope) {
      expect(Number.isFinite(pt.r)).toBe(true);
      expect(pt.r).toBeGreaterThan(0.25);
      expect(pt.r).toBeLessThan(1.4);
    }
    expect(contours.envelope[0].r).toBeGreaterThan(2 / 3);
    expect(contours.envelope[(contours.envelope.length - 1) / 2].r).toBeGreaterThan(1 / 3);
  });
});
