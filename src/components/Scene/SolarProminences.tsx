import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { useReducedMotion } from 'framer-motion';
import * as THREE from 'three';
import { useBinaryStar } from '../../hooks';
import { advanceTime } from '../../lib/captureMode';
import { MIRA_A_PULSE_AMPLITUDE } from '../../lib/binaryLighting';
import { PULSE_RATE } from '../../shaders/miraA';

interface SolarProminencesProps {
  radius: number;
}

// 3D magnetic solar prominence loops erupting out of Mira A's photosphere and curving
// gracefully back in, breaking the star's circular silhouette with living fiery arches
// (matching docs/visual-direction/wayfinder/no-plastic-target-v1.png).
const LOOP_COUNT = 8;
const LOOP_SEGMENTS = 32;

const vertexShader = `
  attribute vec3 aTangent;
  attribute float aSide;
  attribute float aSeed;
  uniform float uTime;
  varying vec2 vUv;
  varying float vSeed;
  varying float vFacing;
  varying float vLimb;

  void main() {
    vUv = uv;
    vSeed = aSeed;
    float radiusPulse = 1.0 + ${MIRA_A_PULSE_AMPLITUDE} * sin(uTime * ${PULSE_RATE});
    vec3 pos = position * radiusPulse;
    float apex = sin(uv.x * 3.14159265);
    pos += normalize(position) * (sin(uTime * (0.45 + aSeed * 0.5) + aSeed * 19.0) * 0.06 * apex);

    vec4 mvCenter = modelViewMatrix * vec4(pos, 1.0);
    // Limb-only visibility: prominences glow only when arching off Mira A's outer silhouette,
    // never cutting as bright straps across the front disc of the star.
    vec3 radialView = normalize(mat3(modelViewMatrix) * normalize(position));
    float centerFacing = abs(dot(radialView, normalize(-mvCenter.xyz)));
    vLimb = smoothstep(0.58, 0.14, centerFacing);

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
  varying vec2 vUv;
  varying float vSeed;
  varying float vFacing;
  varying float vLimb;

  void main() {
    if (vLimb <= 0.01) discard;
    float t = vUv.x;
    float y = (vUv.y - 0.5) * 2.0;

    float stream = sin(t * 14.0 - uTime * (1.2 + vSeed * 0.9) + vSeed * 25.0) * 0.5 + 0.5;
    float braid = sin(t * 9.0 + uTime * 0.6 + vSeed * 13.0) * 0.2;
    float core = exp(-pow((y - braid) * 3.0, 2.0));
    float aura = exp(-y * y * 1.4) * 0.35;

    float endFade = smoothstep(0.0, 0.18, t) * (1.0 - smoothstep(0.82, 1.0, t));
    float sideFade = 1.0 - smoothstep(0.62, 1.0, abs(y));
    float apexBoost = 0.55 + 0.65 * sin(t * 3.14159265);

    vec3 ember = vec3(1.15, 0.24, 0.03);
    vec3 gold = vec3(1.38, 0.62, 0.14);
    vec3 col = mix(ember, gold, core * (0.4 + 0.6 * stream));

    float pulse = 0.84 + 0.22 * (sin(uTime * ${PULSE_RATE}) * 0.5 + 0.5);
    float gain = (0.62 + 0.50 * uBrightness) * pulse;
    float alpha = clamp((core * (0.55 + 0.55 * stream) + aura) * endFade * sideFade * apexBoost * smoothstep(0.1, 0.42, vFacing) * vLimb * 0.56, 0.0, 0.78);

    gl_FragColor = vec4(col * gain, alpha);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

function buildProminenceGeometry(radius: number): THREE.BufferGeometry {
  const positions: number[] = [];
  const tangents: number[] = [];
  const sides: number[] = [];
  const seeds: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  // Deterministic placement around the limb (strongest visibility from explore & near angles).
  const loopDefs: Array<{ theta: number; phi: number; tilt: number; span: number; height: number; width: number }> = [
    { theta: 0.45, phi: 0.18, tilt: 0.4, span: 0.42, height: 0.34, width: 0.26 },
    { theta: 1.35, phi: -0.25, tilt: -0.6, span: 0.38, height: 0.29, width: 0.22 },
    { theta: 2.15, phi: 0.32, tilt: 0.8, span: 0.46, height: 0.38, width: 0.28 },
    { theta: 2.95, phi: -0.14, tilt: -0.35, span: 0.44, height: 0.35, width: 0.25 },
    { theta: 3.78, phi: 0.28, tilt: 0.55, span: 0.40, height: 0.32, width: 0.24 },
    { theta: 4.55, phi: -0.35, tilt: -0.75, span: 0.48, height: 0.40, width: 0.28 },
    { theta: 5.32, phi: 0.12, tilt: 0.25, span: 0.36, height: 0.28, width: 0.21 },
    { theta: 5.98, phi: -0.22, tilt: -0.45, span: 0.42, height: 0.33, width: 0.24 },
  ];

  let vertOffset = 0;
  for (let l = 0; l < LOOP_COUNT; l++) {
    const def = loopDefs[l];
    const seed = (l + 0.5) / LOOP_COUNT;

    // Local tangent frame on the sphere surface at (theta, phi).
    const centerDir = new THREE.Vector3(
      Math.cos(def.phi) * Math.cos(def.theta),
      Math.sin(def.phi),
      Math.cos(def.phi) * Math.sin(def.theta),
    ).normalize();
    const refUp = Math.abs(centerDir.y) > 0.9 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0);
    const tangentA = new THREE.Vector3().crossVectors(refUp, centerDir).normalize();
    const tangentB = new THREE.Vector3().crossVectors(centerDir, tangentA).normalize();
    const archDir = tangentA.clone().multiplyScalar(Math.cos(def.tilt)).addScaledVector(tangentB, Math.sin(def.tilt));
    const archLean = tangentA.clone().multiplyScalar(-Math.sin(def.tilt)).addScaledVector(tangentB, Math.cos(def.tilt));

    const pts: THREE.Vector3[] = [];
    for (let j = 0; j <= LOOP_SEGMENTS; j++) {
      const t = j / LOOP_SEGMENTS;
      const u = (t - 0.5) * 2; // -1..1
      const archSin = Math.sin(t * Math.PI);
      // Dipole-like magnetic arch lifting cleanly above the photosphere and dipping inside at feet.
      const dir = centerDir
        .clone()
        .addScaledVector(archDir, u * def.span)
        .addScaledVector(archLean, Math.sin(t * Math.PI * 2) * 0.06)
        .normalize();
      const r = radius * (0.95 + archSin * archSin * def.height);
      pts.push(dir.multiplyScalar(r));
    }

    for (let j = 0; j <= LOOP_SEGMENTS; j++) {
      const t = j / LOOP_SEGMENTS;
      const p = pts[j];
      const prev = pts[Math.max(0, j - 1)];
      const next = pts[Math.min(LOOP_SEGMENTS, j + 1)];
      const tan = next.clone().sub(prev).normalize();
      const w = radius * def.width * (0.45 + 0.55 * Math.sin(t * Math.PI));

      for (let edge = 0; edge < 2; edge++) {
        positions.push(p.x, p.y, p.z);
        tangents.push(tan.x, tan.y, tan.z);
        sides.push((edge - 0.5) * w);
        seeds.push(seed);
        uvs.push(t, edge);
      }
    }

    for (let j = 0; j < LOOP_SEGMENTS; j++) {
      const a = vertOffset + j * 2;
      indices.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
    }
    vertOffset += (LOOP_SEGMENTS + 1) * 2;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('aTangent', new THREE.Float32BufferAttribute(tangents, 3));
  geo.setAttribute('aSide', new THREE.Float32BufferAttribute(sides, 1));
  geo.setAttribute('aSeed', new THREE.Float32BufferAttribute(seeds, 1));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  return geo;
}

export default function SolarProminences({ radius }: SolarProminencesProps) {
  const groupRef = useRef<THREE.Group>(null);
  const materialRef = useRef<THREE.ShaderMaterial>(null);
  const timeRef = useRef(0);
  const reduceMotion = Boolean(useReducedMotion());
  const brightness = useBinaryStar((state) => state.sky.brightness);

  const geometry = useMemo(() => buildProminenceGeometry(radius), [radius]);
  const uniforms = useMemo(
    () => ({
      uTime: { value: 0 },
      uBrightness: { value: 0.5 },
    }),
    [],
  );

  useEffect(() => () => { geometry.dispose(); }, [geometry]);

  useFrame((_, delta) => {
    timeRef.current = advanceTime(timeRef.current, delta, { reduceMotion });
    if (materialRef.current) {
      materialRef.current.uniforms.uTime.value = timeRef.current;
      materialRef.current.uniforms.uBrightness.value = brightness;
    }
    if (groupRef.current) {
      groupRef.current.rotation.y = timeRef.current * 0.02;
      groupRef.current.rotation.z = timeRef.current * 0.01;
    }
  });

  return (
    <group ref={groupRef}>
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
