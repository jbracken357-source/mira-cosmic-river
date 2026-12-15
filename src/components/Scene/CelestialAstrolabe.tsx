import { useEffect, useMemo, useRef } from 'react';
import type { MutableRefObject } from 'react';
import { useFrame } from '@react-three/fiber';
import { useReducedMotion } from 'framer-motion';
import * as THREE from 'three';
import { PHYSICS } from '../../constants';
import { advanceTime, captureMode } from '../../lib/captureMode';
import {
  ENVELOPE_SEGMENTS,
  ROCHE_SEGMENTS,
  buildNormalizedRocheContours,
} from '../../lib/rocheAstrolabe';
import type { OrbitPositions } from '../../types';
import type { StarName } from '../UI/InfoCards';

interface CelestialAstrolabeProps {
  positionsRef: MutableRefObject<OrbitPositions>;
  orbitOriginRef: MutableRefObject<[number, number, number]>;
  bridgeRevealRef: MutableRefObject<number>;
  hoveredStarRef: MutableRefObject<StarName | null>;
  selectedStar: StarName | null;
}

const ORBIT_SEGMENTS = 160;
const DIAL_SEGMENTS = 160;
const DIAL_TICK_COUNT = 72;

function smoothMax(a: number, b: number, k: number): number {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.max(a, b) + h * h * k * 0.25;
}

// Camera-facing hairline shader: anti-aliased HDR core + soft halo + starlight shimmer
// + radial focus spotlight when hovering or selecting a star.
const ribbonVertexShader = `
  attribute vec3 aTangent;
  attribute float aSide;
  attribute float aKind;
  varying vec2 vUv;
  varying float vKind;
  varying vec3 vWorldPos;

  void main() {
    vUv = uv;
    vKind = aKind;
    vec4 worldPos = modelMatrix * vec4(position, 1.0);
    vWorldPos = worldPos.xyz;
    vec4 mvCenter = modelViewMatrix * vec4(position, 1.0);
    vec3 tangent = normalize(mat3(modelViewMatrix) * aTangent);
    vec3 side = cross(normalize(-mvCenter.xyz), tangent);
    float len = length(side);
    side = len > 0.001 ? side / len : vec3(0.0, 1.0, 0.0);
    mvCenter.xyz += side * aSide;
    gl_Position = projectionMatrix * mvCenter;
  }
`;

const ribbonFragmentShader = `
  uniform float uTime;
  uniform float uOpacity;
  uniform float uReveal;
  uniform float uDash;
  uniform vec3 uFocusPos;
  uniform float uFocusStrength;
  varying vec2 vUv;
  varying float vKind;
  varying vec3 vWorldPos;

  void main() {
    float y = (vUv.y - 0.5) * 2.0;
    float core = exp(-y * y * 11.0);
    float halo = exp(-y * y * 2.4) * 0.42;
    float sideFade = 1.0 - smoothstep(0.68, 1.0, abs(y));

    // Optional delicate celestial arc dashing (zero moire).
    float dashPhase = fract(vUv.x * 48.0 - uTime * 0.05);
    float dashMask = mix(1.0, smoothstep(0.08, 0.24, dashPhase) * (1.0 - smoothstep(0.72, 0.88, dashPhase)) * 0.85 + 0.15, uDash);

    // Subtle astrolabe traveling shimmer along the lines.
    float shimmer = 0.86 + 0.14 * sin(vUv.x * 25.1327 - uTime * 0.9 + vKind * 2.1);

    // Thermal gradient by curve kind:
    // 0.0 = Roche Lobe A (molten gold -> champagne L1)
    // 0.33 = Roche Lobe B (celestial sapphire -> champagne L1)
    // 0.66 = Outer envelope (antique champagne-violet whisper)
    // 1.0 = Keplerian orbit / astrolabe dial / ticks (warm pearl-gold & cool sapphire)
    vec3 gold = vec3(1.38, 0.96, 0.44);
    vec3 champagne = vec3(1.48, 1.32, 0.96);
    vec3 sapphire = vec3(0.56, 0.84, 1.48);
    vec3 twilight = vec3(0.76, 0.72, 1.18);

    vec3 col = gold;
    float kindScale = 1.0;
    if (vKind < 0.2) {
      float cusp = pow(max(cos(vUv.x * 6.2831853) * 0.5 + 0.5, 0.0001), 2.2);
      col = mix(gold, champagne, cusp * 0.72);
    } else if (vKind < 0.5) {
      float cusp = pow(max(-cos(vUv.x * 6.2831853) * 0.5 + 0.5, 0.0001), 2.2);
      col = mix(sapphire, champagne, cusp * 0.78);
    } else if (vKind < 0.8) {
      col = mix(gold, twilight, 0.55);
      kindScale = 0.52;
    } else {
      col = mix(champagne, sapphire, 0.32 + 0.22 * sin(vUv.x * 6.2831853));
      kindScale = 0.78;
    }

    float focusDist = length(vWorldPos - uFocusPos);
    float focusBoost = 1.0 + uFocusStrength * exp(-focusDist * focusDist * 0.032) * 1.25;

    float alpha = clamp((core + halo) * sideFade * dashMask * shimmer * uOpacity * uReveal * kindScale * focusBoost, 0.0, 0.94);
    if (alpha <= 0.002) discard;

    gl_FragColor = vec4(col * (0.85 + 0.45 * core) * focusBoost, alpha);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

function createEmptyRibbonGeometry(segmentGroups: Array<{ segments: number; width: number; kind: number }>) {
  const positions: number[] = [];
  const tangents: number[] = [];
  const sides: number[] = [];
  const kinds: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  let vertOffset = 0;
  for (const group of segmentGroups) {
    for (let j = 0; j <= group.segments; j++) {
      const t = j / group.segments;
      for (let edge = 0; edge < 2; edge++) {
        positions.push(0, 0, 0);
        tangents.push(1, 0, 0);
        sides.push((edge - 0.5) * group.width);
        kinds.push(group.kind);
        uvs.push(t, edge);
      }
    }
    for (let j = 0; j < group.segments; j++) {
      const a = vertOffset + j * 2;
      const b = a + 1;
      const c = a + 2;
      const d = a + 3;
      indices.push(a, c, b, b, c, d);
    }
    vertOffset += (group.segments + 1) * 2;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('aTangent', new THREE.Float32BufferAttribute(tangents, 3));
  geo.setAttribute('aSide', new THREE.Float32BufferAttribute(sides, 1));
  geo.setAttribute('aKind', new THREE.Float32BufferAttribute(kinds, 1));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  return geo;
}

// Write a closed loop of 3D points into a ribbon geometry buffer slice starting at vertexOffset.
function writeClosedLoopToRibbon(
  posArr: Float32Array,
  tanArr: Float32Array,
  vertexOffset: number,
  pts: THREE.Vector3[],
  segments: number,
) {
  for (let j = 0; j <= segments; j++) {
    const p = pts[j];
    const prev = pts[j === 0 ? segments - 1 : j - 1];
    const next = pts[j === segments ? 1 : j + 1];
    const tx = next.x - prev.x;
    const ty = next.y - prev.y;
    const tz = next.z - prev.z;
    const len = Math.max(1e-5, Math.hypot(tx, ty, tz));
    const ux = tx / len;
    const uy = ty / len;
    const uz = tz / len;

    const v0 = (vertexOffset + j * 2) * 3;
    const v1 = v0 + 3;
    posArr[v0] = p.x;
    posArr[v0 + 1] = p.y;
    posArr[v0 + 2] = p.z;
    posArr[v1] = p.x;
    posArr[v1 + 1] = p.y;
    posArr[v1 + 2] = p.z;

    tanArr[v0] = ux;
    tanArr[v0 + 1] = uy;
    tanArr[v0 + 2] = uz;
    tanArr[v1] = ux;
    tanArr[v1 + 1] = uy;
    tanArr[v1 + 2] = uz;
  }
}

// Build static Keplerian ellipse + concentric astrolabe dial + micro-degree graduations
// in the XZ orbital plane around the focus (tilted by -ORBIT.inclination on the parent group).
function buildOrbitalDialGeometry(): THREE.BufferGeometry {
  const positions: number[] = [];
  const tangents: number[] = [];
  const sides: number[] = [];
  const kinds: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  let vertOffset = 0;

  const pushStrip = (pts: THREE.Vector3[], width: number, kind: number, closed: boolean) => {
    const count = pts.length - 1;
    for (let j = 0; j <= count; j++) {
      const t = j / count;
      const p = pts[j];
      const prev = pts[j === 0 ? (closed ? count - 1 : 0) : j - 1];
      const next = pts[j === count ? (closed ? 1 : count) : j + 1];
      const tan = next.clone().sub(prev);
      if (tan.lengthSq() < 1e-8) tan.set(1, 0, 0);
      else tan.normalize();

      for (let edge = 0; edge < 2; edge++) {
        positions.push(p.x, p.y, p.z);
        tangents.push(tan.x, tan.y, tan.z);
        sides.push((edge - 0.5) * width);
        kinds.push(kind);
        uvs.push(t, edge);
      }
    }
    for (let j = 0; j < count; j++) {
      const a = vertOffset + j * 2;
      const b = a + 1;
      const c = a + 2;
      const d = a + 3;
      indices.push(a, c, b, b, c, d);
    }
    vertOffset += (count + 1) * 2;
  };

  const { semiMajorAxis: a, eccentricity: e } = PHYSICS.ORBIT;
  const pOrbit = a * (1 - e * e);

  // 1. Keplerian orbital ellipse: r(theta) = a(1-e^2) / (1 + e*cos(theta)) in XZ plane
  const orbitPts: THREE.Vector3[] = [];
  for (let i = 0; i <= ORBIT_SEGMENTS; i++) {
    const theta = (i / ORBIT_SEGMENTS) * Math.PI * 2;
    const r = pOrbit / (1 + e * Math.cos(theta));
    orbitPts.push(new THREE.Vector3(r * Math.cos(theta), 0, r * Math.sin(theta)));
  }
  pushStrip(orbitPts, 0.042, 1.0, true);

  // 2. Periapsis / apoapsis / quadrature cardinal ticks on the Keplerian ellipse
  for (let k = 0; k < 4; k++) {
    const theta = (k * Math.PI) / 2;
    const r = pOrbit / (1 + e * Math.cos(theta));
    const cx = Math.cos(theta);
    const sz = Math.sin(theta);
    const tickHalf = k % 2 === 0 ? 0.24 : 0.16;
    pushStrip(
      [
        new THREE.Vector3((r - tickHalf) * cx, 0, (r - tickHalf) * sz),
        new THREE.Vector3((r + tickHalf) * cx, 0, (r + tickHalf) * sz),
      ],
      0.036,
      1.0,
      false,
    );
  }

  // 3. Outer concentric astrolabe dial ring centered on orbital barycenter shift (-a*e, 0, 0)
  const dialR = a * 1.28;
  const dialCenterX = -a * e;
  const dialPts: THREE.Vector3[] = [];
  for (let i = 0; i <= DIAL_SEGMENTS; i++) {
    const theta = (i / DIAL_SEGMENTS) * Math.PI * 2;
    dialPts.push(new THREE.Vector3(dialCenterX + dialR * Math.cos(theta), 0, dialR * Math.sin(theta)));
  }
  pushStrip(dialPts, 0.028, 0.7, true);

  // 4. 72 micro-degree astrolabe graduations around the dial ring (every 5°, accented every 30°)
  for (let i = 0; i < DIAL_TICK_COUNT; i++) {
    const theta = (i / DIAL_TICK_COUNT) * Math.PI * 2;
    const major = i % 6 === 0;
    const mid = i % 3 === 0;
    const tickLen = major ? 0.28 : mid ? 0.17 : 0.095;
    const cx = Math.cos(theta);
    const sz = Math.sin(theta);
    pushStrip(
      [
        new THREE.Vector3(dialCenterX + (dialR - tickLen * 0.35) * cx, 0, (dialR - tickLen * 0.35) * sz),
        new THREE.Vector3(dialCenterX + (dialR + tickLen * 0.65) * cx, 0, (dialR + tickLen * 0.65) * sz),
      ],
      major ? 0.03 : 0.02,
      major ? 1.0 : 0.7,
      false,
    );
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('aTangent', new THREE.Float32BufferAttribute(tangents, 3));
  geo.setAttribute('aSide', new THREE.Float32BufferAttribute(sides, 1));
  geo.setAttribute('aKind', new THREE.Float32BufferAttribute(kinds, 1));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  return geo;
}

// Build a delicate 4-tick L1 crosshair reticle + diamond geometry around local origin.
function buildL1ReticleGeometry(): THREE.BufferGeometry {
  const positions: number[] = [];
  const tangents: number[] = [];
  const sides: number[] = [];
  const kinds: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  let vertOffset = 0;

  const pushStrip = (pts: THREE.Vector3[], width: number) => {
    const count = pts.length - 1;
    for (let j = 0; j <= count; j++) {
      const t = j / count;
      const p = pts[j];
      const prev = pts[Math.max(0, j - 1)];
      const next = pts[Math.min(count, j + 1)];
      const tan = next.clone().sub(prev).normalize();
      for (let edge = 0; edge < 2; edge++) {
        positions.push(p.x, p.y, p.z);
        tangents.push(tan.x, tan.y, tan.z);
        sides.push((edge - 0.5) * width);
        kinds.push(0.1);
        uvs.push(t, edge);
      }
    }
    for (let j = 0; j < count; j++) {
      const a = vertOffset + j * 2;
      const b = a + 1;
      const c = a + 2;
      const d = a + 3;
      indices.push(a, c, b, b, c, d);
    }
    vertOffset += (count + 1) * 2;
  };

  const inner = 0.14;
  const outer = 0.42;
  // 4 cardinal ticks (in XY local billboard-oriented plane)
  pushStrip([new THREE.Vector3(-outer, 0, 0), new THREE.Vector3(-inner, 0, 0)], 0.042);
  pushStrip([new THREE.Vector3(inner, 0, 0), new THREE.Vector3(outer, 0, 0)], 0.042);
  pushStrip([new THREE.Vector3(0, -outer, 0), new THREE.Vector3(0, -inner, 0)], 0.042);
  pushStrip([new THREE.Vector3(0, inner, 0), new THREE.Vector3(0, outer, 0)], 0.042);

  // Tiny center diamond
  const d = 0.13;
  pushStrip(
    [
      new THREE.Vector3(0, d, 0),
      new THREE.Vector3(d, 0, 0),
      new THREE.Vector3(0, -d, 0),
      new THREE.Vector3(-d, 0, 0),
      new THREE.Vector3(0, d, 0),
    ],
    0.032,
  );

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('aTangent', new THREE.Float32BufferAttribute(tangents, 3));
  geo.setAttribute('aSide', new THREE.Float32BufferAttribute(sides, 1));
  geo.setAttribute('aKind', new THREE.Float32BufferAttribute(kinds, 1));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  return geo;
}

export default function CelestialAstrolabe({
  positionsRef,
  orbitOriginRef,
  bridgeRevealRef,
  hoveredStarRef,
  selectedStar,
}: CelestialAstrolabeProps) {
  const capture = captureMode();
  const reduceMotion = Boolean(useReducedMotion());
  const timeRef = useRef(0);
  const opacityRef = useRef(0.085);

  const rocheMeshRef = useRef<THREE.Mesh>(null);
  const dialGroupRef = useRef<THREE.Group>(null);
  const reticleGroupRef = useRef<THREE.Group>(null);

  const contours = useMemo(
    () => buildNormalizedRocheContours(PHYSICS.MIRA_B.mass / PHYSICS.MIRA_A.mass),
    [],
  );

  // Dynamic figure-8 Roche lobes + outer peanut geometry updated every frame in place (zero GC).
  const rocheGeometry = useMemo(
    () =>
      createEmptyRibbonGeometry([
        { segments: ROCHE_SEGMENTS, width: 0.088, kind: 0.0 },
        { segments: ROCHE_SEGMENTS, width: 0.076, kind: 0.35 },
        { segments: ENVELOPE_SEGMENTS, width: 0.062, kind: 0.68 },
      ]),
    [],
  );
  const dialGeometry = useMemo(() => buildOrbitalDialGeometry(), []);
  const reticleGeometry = useMemo(() => buildL1ReticleGeometry(), []);

  const rocheUniforms = useMemo(
    () => ({
      uTime: { value: 0 },
      uOpacity: { value: 0.085 },
      uReveal: { value: 0 },
      uDash: { value: 0 },
      uFocusPos: { value: new THREE.Vector3() },
      uFocusStrength: { value: 0 },
    }),
    [],
  );

  const dialUniforms = useMemo(
    () => ({
      uTime: { value: 0 },
      uOpacity: { value: 0.085 },
      uReveal: { value: 0 },
      uDash: { value: 1 },
      uFocusPos: { value: new THREE.Vector3() },
      uFocusStrength: { value: 0 },
    }),
    [],
  );

  const reticleUniforms = useMemo(
    () => ({
      uTime: { value: 0 },
      uOpacity: { value: 0.085 },
      uReveal: { value: 0 },
      uDash: { value: 0 },
      uFocusPos: { value: new THREE.Vector3() },
      uFocusStrength: { value: 0 },
    }),
    [],
  );

  const rocheMatRef = useRef<THREE.ShaderMaterial>(null);
  const dialMatRef = useRef<THREE.ShaderMaterial>(null);
  const reticleMatRef = useRef<THREE.ShaderMaterial>(null);

  // Reusable scratch points for zero-allocation per-frame updates.
  const scratch = useMemo(() => {
    const inclinationRad = (PHYSICS.ORBIT.inclination * Math.PI) / 180;
    return {
      planeNormal: new THREE.Vector3(0, Math.cos(inclinationRad), -Math.sin(inclinationRad)),
      axisU: new THREE.Vector3(),
      axisV: new THREE.Vector3(),
      l1Pos: new THREE.Vector3(),
      baryPos: new THREE.Vector3(),
      focusWorld: new THREE.Vector3(),
      lobeAPts: Array.from({ length: ROCHE_SEGMENTS + 1 }, () => new THREE.Vector3()),
      lobeBPts: Array.from({ length: ROCHE_SEGMENTS + 1 }, () => new THREE.Vector3()),
      envPts: Array.from({ length: ENVELOPE_SEGMENTS + 1 }, () => new THREE.Vector3()),
    };
  }, []);

  useEffect(
    () => () => {
      rocheGeometry.dispose();
      dialGeometry.dispose();
      reticleGeometry.dispose();
    },
    [rocheGeometry, dialGeometry, reticleGeometry],
  );

  const inclinationRad = -(PHYSICS.ORBIT.inclination * Math.PI) / 180;

  useFrame((state, delta) => {
    if (capture.active) return;
    timeRef.current = advanceTime(timeRef.current, delta, { reduceMotion });

    const { primary, companion } = positionsRef.current;
    const dx = companion[0] - primary[0];
    const dy = companion[1] - primary[1];
    const dz = companion[2] - primary[2];
    const sep = Math.max(0.1, Math.hypot(dx, dy, dz));

    const { axisU, axisV, planeNormal, l1Pos, baryPos, lobeAPts, lobeBPts, envPts } = scratch;
    axisU.set(dx / sep, dy / sep, dz / sep);
    axisV.crossVectors(planeNormal, axisU);
    if (axisV.lengthSq() < 1e-6) axisV.set(0, 0, 1);
    else axisV.normalize();

    // Anchor L1 cleanly in the glowing gap between Mira A's photosphere and Mira B.
    const dL1 = Math.min(
      sep - PHYSICS.MIRA_B.radius * 2.4,
      Math.max(sep * contours.fL1, PHYSICS.MIRA_A.radius * 1.16),
    );
    l1Pos.set(
      primary[0] + axisU.x * dL1,
      primary[1] + axisU.y * dL1,
      primary[2] + axisU.z * dL1,
    );

    const aScale = dL1 / contours.fL1;
    const bSpan = Math.max(0.4, sep - dL1);
    const bScale = bSpan / (1 - contours.fL1);
    const minClearA = PHYSICS.MIRA_A.radius * 1.26;
    const minClearB = PHYSICS.MIRA_B.radius * 2.35;

    for (let i = 0; i <= ROCHE_SEGMENTS; i++) {
      const { angle, r } = contours.lobeA[i];
      const cuspGuard = Math.pow(Math.max(1 - Math.cos(angle), 0.0001) * 0.5, 0.65);
      const rawR = r * aScale;
      const liftedR = i === 0 || i === ROCHE_SEGMENTS
        ? dL1
        : rawR + (smoothMax(rawR, minClearA, 0.35) - rawR) * cuspGuard;
      const ca = Math.cos(angle);
      const sa = Math.sin(angle);
      lobeAPts[i].set(
        primary[0] + (axisU.x * ca + axisV.x * sa) * liftedR,
        primary[1] + (axisU.y * ca + axisV.y * sa) * liftedR,
        primary[2] + (axisU.z * ca + axisV.z * sa) * liftedR,
      );
    }

    for (let i = 0; i <= ROCHE_SEGMENTS; i++) {
      const { angle, r } = contours.lobeB[i];
      const cuspGuard = Math.pow(Math.max(1 + Math.cos(angle), 0.0001) * 0.5, 0.55);
      const rawR = r * bScale;
      const liftedR = i === ROCHE_SEGMENTS / 2
        ? bSpan
        : rawR + (smoothMax(rawR, minClearB, 0.14) - rawR) * cuspGuard;
      const ca = Math.cos(angle);
      const sa = Math.sin(angle);
      lobeBPts[i].set(
        companion[0] + (axisU.x * ca + axisV.x * sa) * liftedR,
        companion[1] + (axisU.y * ca + axisV.y * sa) * liftedR,
        companion[2] + (axisU.z * ca + axisV.z * sa) * liftedR,
      );
    }

    const q = PHYSICS.MIRA_B.mass / PHYSICS.MIRA_A.mass;
    const mu = q / (1 + q);
    baryPos.set(
      primary[0] + dx * mu,
      primary[1] + dy * mu,
      primary[2] + dz * mu,
    );
    const minEnvR = PHYSICS.MIRA_A.radius * 1.32;
    for (let i = 0; i <= ENVELOPE_SEGMENTS; i++) {
      const { angle, r } = contours.envelope[i];
      const ca = Math.cos(angle);
      const sa = Math.sin(angle);
      const wx = baryPos.x + (axisU.x * ca + axisV.x * sa) * (r * sep);
      const wy = baryPos.y + (axisU.y * ca + axisV.y * sa) * (r * sep);
      const wz = baryPos.z + (axisU.z * ca + axisV.z * sa) * (r * sep);
      // Ensure common-envelope halo stays safely outside Mira A's glowing limb.
      const ox = wx - primary[0];
      const oy = wy - primary[1];
      const oz = wz - primary[2];
      const dA = Math.hypot(ox, oy, oz);
      if (dA < minEnvR && dA > 1e-4) {
        const push = smoothMax(dA, minEnvR, 0.4) / dA;
        envPts[i].set(primary[0] + ox * push, primary[1] + oy * push, primary[2] + oz * push);
      } else {
        envPts[i].set(wx, wy, wz);
      }
    }

    const rocheMesh = rocheMeshRef.current;
    if (rocheMesh) {
      const posAttr = rocheMesh.geometry.attributes.position as THREE.BufferAttribute;
      const tanAttr = rocheMesh.geometry.attributes.aTangent as THREE.BufferAttribute;
      const posArr = posAttr.array as Float32Array;
      const tanArr = tanAttr.array as Float32Array;
      writeClosedLoopToRibbon(posArr, tanArr, 0, lobeAPts, ROCHE_SEGMENTS);
      writeClosedLoopToRibbon(posArr, tanArr, (ROCHE_SEGMENTS + 1) * 2, lobeBPts, ROCHE_SEGMENTS);
      writeClosedLoopToRibbon(posArr, tanArr, (ROCHE_SEGMENTS + 1) * 4, envPts, ENVELOPE_SEGMENTS);
      posAttr.needsUpdate = true;
      tanAttr.needsUpdate = true;
    }

    if (dialGroupRef.current) {
      const origin = orbitOriginRef.current;
      dialGroupRef.current.position.set(origin[0], origin[1], origin[2]);
    }
    if (reticleGroupRef.current) {
      reticleGroupRef.current.position.copy(l1Pos);
      reticleGroupRef.current.quaternion.copy(state.camera.quaternion);
    }

    // Quiet-to-luminous presence: whisper-quiet at rest, radiant when hovering or selecting a star.
    const activeStar = hoveredStarRef.current ?? selectedStar;
    const targetOpacity = activeStar === 'miraA' || activeStar === 'miraB'
      ? 0.56
      : activeStar === 'tail'
        ? 0.24
        : 0.095;
    const k = reduceMotion ? 1 : 1 - Math.exp(-Math.min(delta, 0.05) * 4.5);
    opacityRef.current += (targetOpacity - opacityRef.current) * k;

    const revealRaw = (bridgeRevealRef.current - 0.45) / 0.7;
    const reveal = Math.max(0, Math.min(1, revealRaw));
    const revealSmooth = reveal * reveal * (3 - 2 * reveal);

    const focusStrength = activeStar === 'miraA' || activeStar === 'miraB' ? 1 : 0;
    const focusTuple = activeStar === 'miraB' ? companion : activeStar === 'miraA' ? primary : null;
    if (focusTuple) {
      scratch.focusWorld.set(focusTuple[0], focusTuple[1], focusTuple[2]);
    } else {
      scratch.focusWorld.copy(l1Pos);
    }
    if (rocheMeshRef.current) {
      rocheMeshRef.current.updateWorldMatrix(true, false);
      scratch.focusWorld.applyMatrix4(rocheMeshRef.current.matrixWorld);
    }

    for (const mat of [rocheMatRef.current, dialMatRef.current, reticleMatRef.current]) {
      if (!mat) continue;
      mat.uniforms.uTime.value = timeRef.current;
      mat.uniforms.uOpacity.value = opacityRef.current;
      mat.uniforms.uReveal.value = revealSmooth;
      mat.uniforms.uFocusStrength.value += (focusStrength - mat.uniforms.uFocusStrength.value) * k;
      mat.uniforms.uFocusPos.value.copy(scratch.focusWorld);
    }
  });

  if (capture.active) return null;

  return (
    <group>
      <mesh ref={rocheMeshRef} geometry={rocheGeometry} raycast={() => {}} frustumCulled={false}>
        <shaderMaterial
          ref={rocheMatRef}
          vertexShader={ribbonVertexShader}
          fragmentShader={ribbonFragmentShader}
          uniforms={rocheUniforms}
          transparent
          depthWrite={false}
          side={THREE.DoubleSide}
          blending={THREE.AdditiveBlending}
        />
      </mesh>

      <group ref={dialGroupRef} rotation={[inclinationRad, 0, 0]}>
        <mesh geometry={dialGeometry} raycast={() => {}} frustumCulled={false}>
          <shaderMaterial
            ref={dialMatRef}
            vertexShader={ribbonVertexShader}
            fragmentShader={ribbonFragmentShader}
            uniforms={dialUniforms}
            transparent
            depthWrite={false}
            side={THREE.DoubleSide}
            blending={THREE.AdditiveBlending}
          />
        </mesh>
      </group>

      <group ref={reticleGroupRef}>
        <mesh geometry={reticleGeometry} raycast={() => {}} frustumCulled={false}>
          <shaderMaterial
            ref={reticleMatRef}
            vertexShader={ribbonVertexShader}
            fragmentShader={ribbonFragmentShader}
            uniforms={reticleUniforms}
            transparent
            depthWrite={false}
            side={THREE.DoubleSide}
            blending={THREE.AdditiveBlending}
          />
        </mesh>
      </group>
    </group>
  );
}
