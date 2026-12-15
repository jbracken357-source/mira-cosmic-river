import { useEffect, useRef, useMemo } from 'react';
import type { MutableRefObject } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { createTailMaterial } from '../../shaders/tail';
import { useReducedMotion } from 'framer-motion';
import RiverVeil from './RiverVeil';
import { advanceTime, captureMode } from '../../lib/captureMode';
import { dailySkyCoupling, tailBaseOpacity, TAIL_BEAD_FRACTION, TAIL_BEAD_OPACITY, TAIL_BEAD_SPREAD } from '../../lib/riverLighting';
import { tailCenterline, tailSpread, PORTRAIT_FAR_FADE_SCALE } from '../../lib/tailPath';
import { useBinaryStar } from '../../hooks';
import { WAKE_TRAIL_POINTS, pointerWake } from '../../lib/pointerWake';
import type { QualityTier } from '../../constants';

interface MiraTailProps {
  opacityRef: React.MutableRefObject<number>;
  revealRef: React.MutableRefObject<number>;
  particleCount?: number;
  tailLength?: number;
  miraARef: MutableRefObject<THREE.Group | null>;
  miraBRef: MutableRefObject<THREE.Group | null>;
  // 竖屏长卷 (#92 review): in the tall frame the far fade eases later so the
  // mist reaches the road's far end; landscape binds the identity, bit-exact.
  portrait: boolean;
  // The governed tier, not the load-time sniff: the veil must follow the same
  // descent as the tail points (#26 / #50).
  tier: QualityTier;
}

// Generate tail particle positions - curved stream behind the pair
// Based on real Mira bow shock geometry: matter flowing away from orbital motion.
// t = 0 is the root (根, #91): the tail springs from between the pair, not from
// inside the giant — tailCenterline owns that bend.
function generateTailData(count: number, length: number) {
  const positions = new Float32Array(count * 3);
  const seeds = new Float32Array(count);
  const sizes = new Float32Array(count);
  const lengths = new Float32Array(count);
  const spreads = new Float32Array(count);
  const beads = new Float32Array(count);

  // Stable particles keep reloads and quality comparisons visually reproducible.
  let seed = 17;
  const random = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  for (let i = 0; i < count; i++) {
    const t = i / count; // 0 = the root between the pair, 1 = far end
    const [cx, cy, cz] = tailCenterline(t, length);
    const spread = tailSpread(t);
    // Ordered baroque streamlines: 65% of particles braid along 5 harmonic helical
    // filaments that twist gracefully down the river, while 35% fill the soft outer mist.
    const rawAngle = random() * Math.PI * 2;
    const rawRadius = Math.sqrt(random()) * spread;
    const isStreamline = (i % 20) < 13;
    const strandIdx = i % 5;
    const strandPhase = (strandIdx / 5) * Math.PI * 2 + t * 11.5;
    const strandRadius = spread * (0.22 + 0.42 * (strandIdx / 4));
    const jitter = (random() - 0.5) * spread * 0.24;

    const angle = isStreamline ? strandPhase + (random() - 0.5) * 0.35 : rawAngle;
    const radius = isStreamline ? Math.max(0.05, strandRadius + jitter) : rawRadius;

    positions[i * 3] = cx;
    positions[i * 3 + 1] = Math.cos(angle) * radius + cy;
    positions[i * 3 + 2] = Math.sin(angle) * radius + cz;

    seeds[i] = random();
    sizes[i] = 0.5 + random() * 1.5;
    lengths[i] = t;
    spreads[i] = isStreamline ? 0.35 + random() * 0.65 : 0.5 + random() * 1.5;
    // Drawn last, so the dust keeps the exact sequence it always had; beads ride the
    // glowing braided twin-helix spine all the way down the 13-light-year river.
    if (random() < TAIL_BEAD_FRACTION) {
      beads[i] = 1;
      const helixAngle = (i % 2 === 0 ? 0 : Math.PI) + t * 13.0 + (random() - 0.5) * 0.5;
      const beadR = rawRadius * TAIL_BEAD_SPREAD * 0.72;
      positions[i * 3 + 1] = Math.cos(helixAngle) * beadR + cy;
      positions[i * 3 + 2] = Math.sin(helixAngle) * beadR + cz;
    }
  }

  return { positions, seeds, sizes, lengths, spreads, beads };
}

export default function MiraTail({
  opacityRef,
  revealRef,
  particleCount = 10000,
  tailLength = 25,
  miraARef,
  miraBRef,
  portrait,
  tier,
}: MiraTailProps) {
  const textureReadyRef = useRef(false);
  const pointsRef = useRef<THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial>>(null);
  const bWorldPos = useRef(new THREE.Vector3());
  const aWorldPos = useRef(new THREE.Vector3());
  const reduceMotion = Boolean(useReducedMotion());
  const capture = captureMode();
  const skyState = useBinaryStar((state) => state.sky);
  // The daily coupling (#27): one deterministic sky drives the river's gain (a small lift
  // over the plain coupling), warmth, and the density of its material — all re-derived
  // only when the sky itself is refreshed, never per frame.
  const coupling = useMemo(() => dailySkyCoupling(skyState), [skyState]);

  const geometry = useMemo(() => {
    const { positions, seeds, sizes, lengths, spreads, beads } =
      generateTailData(particleCount, tailLength);

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 1));
    geo.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
    geo.setAttribute('aLength', new THREE.BufferAttribute(lengths, 1));
    geo.setAttribute('aSpread', new THREE.BufferAttribute(spreads, 1));
    geo.setAttribute('aBead', new THREE.BufferAttribute(beads, 1));
    return geo;
  }, [particleCount, tailLength]);

  const material = useMemo(() => createTailMaterial(), []);

  useEffect(() => () => { geometry.dispose(); }, [geometry]);
  useEffect(() => () => { material.dispose(); }, [material]);

  useFrame((_, delta) => {
    // Update the material actually mounted on the points (the old ref was never bound).
    const mat = pointsRef.current?.material;
    if (!mat) return;
    const interactive = !reduceMotion && !capture.active;

    mat.uniforms.uTime.value = advanceTime(mat.uniforms.uTime.value, delta, { reduceMotion });
    mat.uniforms.uOpacity.value = opacityRef.current * tailBaseOpacity(textureReadyRef.current, particleCount, coupling.density);
    mat.uniforms.uSkyGain.value = coupling.gain;
    mat.uniforms.uSkyWarmth.value = coupling.warmth;
    mat.uniforms.uSkyPhase.value = skyState.pulsationPhase;
    mat.uniforms.uBeadOpacity.value = opacityRef.current * TAIL_BEAD_OPACITY * coupling.density;
    mat.uniforms.uSparkle.value = coupling.sparkle;
    mat.uniforms.uRevealFront.value = revealRef.current;
    // 竖屏长卷 (#92 review): the far fade eases later in the tall frame; landscape
    // binds the identity 1, bit-exact. Written with the rest so a rotation flips it.
    mat.uniforms.uFarFade.value = portrait ? PORTRAIT_FAR_FADE_SCALE : 1;
    if (miraARef.current) {
      miraARef.current.getWorldPosition(aWorldPos.current);
      mat.uniforms.uMiraAPos.value.copy(aWorldPos.current);
    }
    if (miraBRef.current) {
      miraBRef.current.getWorldPosition(bWorldPos.current);
      mat.uniforms.uMiraBPos.value.copy(bWorldPos.current);
    }
    mat.uniforms.uMouse.value.set(pointerWake.ndcX, pointerWake.ndcY);
    mat.uniforms.uMouseVel.value.set(interactive ? pointerWake.velX : 0, interactive ? pointerWake.velY : 0);
    // Capture mode zeroes the wake along with every other time-varying input.
    mat.uniforms.uMouseInfluence.value = interactive ? pointerWake.activity * 0.95 : 0;

    const trailArr = mat.uniforms.uTrail.value as THREE.Vector3[];
    for (let k = 0; k < WAKE_TRAIL_POINTS; k++) {
      trailArr[k].set(
        pointerWake.trailX[k],
        pointerWake.trailY[k],
        interactive ? pointerWake.trailStrength[k] : 0,
      );
    }
    (mat.uniforms.uRipple.value as THREE.Vector4).set(
      pointerWake.rippleX,
      pointerWake.rippleY,
      pointerWake.rippleAge,
      interactive ? pointerWake.rippleStrength : 0,
    );
  });

  return (
    <group>
      <points ref={pointsRef} geometry={geometry} material={material} raycast={() => {}} />
      <RiverVeil opacityRef={opacityRef} revealRef={revealRef} readyRef={textureReadyRef} length={tailLength} reduceMotion={reduceMotion} miraARef={miraARef} miraBRef={miraBRef} sky={coupling} skyPhase={skyState.pulsationPhase} tier={tier} portrait={portrait} />
    </group>
  );
}
