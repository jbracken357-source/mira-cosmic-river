import { useEffect, useMemo, useRef } from 'react';
import type { MutableRefObject } from 'react';
import { useFrame } from '@react-three/fiber';
import { useReducedMotion } from 'framer-motion';
import * as THREE from 'three';
import { PHYSICS } from '../../constants';
import { useBinaryStar } from '../../hooks';
import { advanceTime } from '../../lib/captureMode';
import { tailHeading } from '../../lib/tailPath';
import { PULSE_RATE } from '../../shaders/miraA';

interface BowShockProps {
  miraARef: MutableRefObject<THREE.Group | null>;
  opacityRef: MutableRefObject<number>;
  revealRef: MutableRefObject<number>;
}

// Ordered 3D hydrodynamic bow-shock streamlines & peeling coronal plasma curtains.
// 16 camera-facing ribbons originate around Mira A's leading hemisphere, sweep smoothly
// around the giant along curved potential-flow arcs, and braid straight into the river
// root — eliminating any geometric dome outline while fusing star and river seamlessly.
const STREAM_COUNT = 16;
const SEGMENTS = 44;

const vertexShader = `
  attribute vec3 aTangent;
  attribute float aSide;
  attribute float aStreamSeed;
  varying vec2 vUv;
  varying float vSeed;
  varying float vFacing;

  void main() {
    vUv = uv;
    vSeed = aStreamSeed;
    vec4 mvCenter = modelViewMatrix * vec4(position, 1.0);
    vec3 tangent = normalize(mat3(modelViewMatrix) * aTangent);
    vec3 side = cross(normalize(-mvCenter.xyz), tangent);
    float len = length(side);
    vFacing = len;
    side = len > 0.001 ? side / len : vec3(0.0, 1.0, 0.0);
    mvCenter.xyz += side * aSide;
    gl_Position = projectionMatrix * mvCenter;
  }
`;

const fragmentShader = `
  uniform float uTime;
  uniform float uBrightness;
  uniform float uOpacity;
  uniform float uReveal;
  varying vec2 vUv;
  varying float vSeed;
  varying float vFacing;

  float hash12(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
  }

  float vnoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(hash12(i), hash12(i + vec2(1.0, 0.0)), u.x),
      mix(hash12(i + vec2(0.0, 1.0)), hash12(i + vec2(1.0, 1.0)), u.x),
      u.y
    );
  }

  void main() {
    float t = vUv.x; // 0 = compressed leading edge -> 1 = swept back into river root
    float y = (vUv.y - 0.5) * 2.0; // -1..1 across ribbon

    // Continuous streaming silk filaments flowing from apex -> wake.
    float flow = t * 5.2 - uTime * (0.42 + 0.16 * vSeed) + vSeed * 19.0;
    float braid = sin(flow * 1.6 + vSeed * 6.2831) * 0.22;
    float core = exp(-pow((y - braid) * 2.7, 2.0));
    float fine1 = 1.0 - abs(vnoise(vec2(flow * 1.5, y * 2.8 + vSeed * 7.0)) * 2.0 - 1.0);
    float fine2 = 1.0 - abs(vnoise(vec2(flow * 3.1, y * 5.2 - vSeed * 11.0)) * 2.0 - 1.0);
    float silk = pow(clamp(fine1 * 0.65 + fine2 * 0.45, 0.0, 1.0), 2.2);

    float axialFade = smoothstep(0.0, 0.22, t) * (1.0 - smoothstep(0.68, 1.0, t));
    float sideFade = 1.0 - smoothstep(0.55, 1.0, abs(y));
    float revealMask = smoothstep(0.04, 0.34, uReveal);

    // Thermal-to-nebula colour progression: molten orange-amber -> pearl gold -> royal violet-blue.
    vec3 hotOrange = vec3(1.22, 0.44, 0.10);
    vec3 pearlGold = vec3(1.25, 0.88, 0.46);
    vec3 sapphireWake = vec3(0.54, 0.68, 1.15);
    vec3 col = mix(hotOrange, pearlGold, smoothstep(0.18, 0.52, t));
    col = mix(col, sapphireWake, smoothstep(0.46, 0.94, t) * 0.82);

    float pulse = 0.86 + 0.14 * (sin(uTime * ${PULSE_RATE}) * 0.5 + 0.5);
    float gain = (0.62 + 0.52 * uBrightness) * pulse;
    float body = (core * 0.38 + silk * 0.72 * core);
    // Soften near the giant's centre so no streamline ever straps across Mira A's front face.
    float alpha = clamp(body * axialFade * sideFade * smoothstep(0.12, 0.45, vFacing) * uOpacity * revealMask * 0.16, 0.0, 0.34);

    gl_FragColor = vec4(col * gain * (0.72 + 0.52 * silk), alpha);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

// Build one merged geometry containing STREAM_COUNT ordered potential-flow ribbons.
function buildStreamlineGeometry(radius: number): THREE.BufferGeometry {
  const positions: number[] = [];
  const tangents: number[] = [];
  const sides: number[] = [];
  const seeds: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  const goldenAngle = 2.39996323;
  let vertOffset = 0;

  for (let s = 0; s < STREAM_COUNT; s++) {
    const seed = (s + 0.5) / STREAM_COUNT;
    // Even azimuthal distribution with slight golden-ratio harmonic staggering.
    const phi0 = (s / STREAM_COUNT) * Math.PI * 2 + (s % 2) * 0.14;
    const twistRate = (s % 2 === 0 ? 1 : -1) * (0.45 + 0.35 * ((s * 7) % 5) / 4);
    const flareScale = 1.18 + 0.34 * Math.sin(s * goldenAngle);
    const wakeReach = radius * (3.6 + 1.1 * ((s * 3) % 4) / 3);
    const baseWidth = radius * (0.58 + 0.28 * ((s * 5) % 4) / 3);

    const pts: THREE.Vector3[] = [];
    for (let j = 0; j <= SEGMENTS; j++) {
      const t = j / SEGMENTS; // 0 = near leading apex, 1 = streaming deep into river root
      const phi = phi0 + twistRate * t * t * 1.1;
      // Start behind the leading equator and sweep outward into the wake so ribbons
      // merge as a silky gaseous shroud rather than straps crossing Mira A's face.
      const z = radius * 0.55 - t * wakeReach;
      const bowR = radius * (1.06 + 0.78 * Math.sin(Math.min(1, t * 1.25) * Math.PI * 0.5)) * flareScale;
      const funnelPinch = 1.0 - 0.14 * Math.max(0, t - 0.55);
      const r = bowR * funnelPinch;
      pts.push(new THREE.Vector3(Math.cos(phi) * r, Math.sin(phi) * r, z));
    }

    for (let j = 0; j <= SEGMENTS; j++) {
      const t = j / SEGMENTS;
      const p = pts[j];
      const prev = pts[Math.max(0, j - 1)];
      const next = pts[Math.min(SEGMENTS, j + 1)];
      const tan = next.clone().sub(prev).normalize();
      const width = baseWidth * (0.55 + 0.95 * t);

      for (let edge = 0; edge < 2; edge++) {
        const yUv = edge;
        positions.push(p.x, p.y, p.z);
        tangents.push(tan.x, tan.y, tan.z);
        sides.push((yUv - 0.5) * width);
        seeds.push(seed);
        uvs.push(t, yUv);
      }
    }

    for (let j = 0; j < SEGMENTS; j++) {
      const a = vertOffset + j * 2;
      const b = a + 1;
      const c = a + 2;
      const d = a + 3;
      indices.push(a, c, b, b, c, d);
    }
    vertOffset += (SEGMENTS + 1) * 2;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('aTangent', new THREE.Float32BufferAttribute(tangents, 3));
  geo.setAttribute('aSide', new THREE.Float32BufferAttribute(sides, 1));
  geo.setAttribute('aStreamSeed', new THREE.Float32BufferAttribute(seeds, 1));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  return geo;
}

export default function BowShock({ miraARef, opacityRef, revealRef }: BowShockProps) {
  const groupRef = useRef<THREE.Group>(null);
  const materialRef = useRef<THREE.ShaderMaterial>(null);
  const timeRef = useRef(0);
  const reduceMotion = Boolean(useReducedMotion());
  const brightness = useBinaryStar((state) => state.sky.brightness);

  const quaternion = useMemo(() => {
    const h = tailHeading(PHYSICS.TAIL.length);
    const dir = new THREE.Vector3(h[0], h[1], h[2]).normalize();
    return new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), dir);
  }, []);

  const geometry = useMemo(() => buildStreamlineGeometry(PHYSICS.MIRA_A.radius), []);
  const uniforms = useMemo(
    () => ({
      uTime: { value: 0 },
      uBrightness: { value: 0.5 },
      uOpacity: { value: 0.85 },
      uReveal: { value: 1.5 },
    }),
    [],
  );

  useEffect(() => () => { geometry.dispose(); }, [geometry]);

  useFrame((_, delta) => {
    if (miraARef.current && groupRef.current) {
      groupRef.current.position.copy(miraARef.current.position);
    }
    const mat = materialRef.current;
    if (!mat) return;
    timeRef.current = advanceTime(timeRef.current, delta, { reduceMotion });
    mat.uniforms.uTime.value = timeRef.current;
    mat.uniforms.uBrightness.value = brightness;
    mat.uniforms.uOpacity.value = Math.max(0.35, opacityRef.current);
    mat.uniforms.uReveal.value = revealRef.current;
  });

  return (
    <group ref={groupRef} quaternion={quaternion}>
      <mesh geometry={geometry} raycast={() => {}} frustumCulled={false}>
        <shaderMaterial
          ref={materialRef}
          vertexShader={vertexShader}
          fragmentShader={fragmentShader}
          uniforms={uniforms}
          transparent
          depthWrite={false}
          side={THREE.DoubleSide}
          blending={THREE.AdditiveBlending}
        />
      </mesh>
    </group>
  );
}
