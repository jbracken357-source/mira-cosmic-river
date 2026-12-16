import type { MutableRefObject } from 'react';
import { useEffect, useRef, useMemo } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { COLORS, PHYSICS } from '../../constants';
import type { OrbitPositions } from '../../types';
import { useReducedMotion } from 'framer-motion';
import { advanceTime } from '../../lib/captureMode';
import { streamClump } from '../../lib/binaryLighting';

export type OrbitPositionsRef = MutableRefObject<OrbitPositions>;

interface MaterialStreamProps {
  positionsRef: OrbitPositionsRef;
  particleCount: number;
  turbulence: number;
  ribbon?: boolean;
  bridgeRevealRef?: MutableRefObject<number>;
}

const STREAM_HDR_GAIN = 2.35;
const RIBBON_SEGMENTS = 40;

// Deterministic pseudo-random function seeded by index
function seededRandom(seed: number): number {
  const x = Math.sin(seed * 12.9898) * 43758.5453;
  return x - Math.floor(x);
}

// Soft circular glowing HDR plasma motes (fixes bare square pixels of untextured PointsMaterial).
const particleVertexShader = `
  attribute float size;
  varying vec3 vColor;

  void main() {
    vColor = color;
    vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mvPosition;
    gl_PointSize = clamp(size * (160.0 / max(-mvPosition.z, 0.5)), 1.5, 16.0);
  }
`;

const particleFragmentShader = `
  uniform float uOpacity;
  varying vec3 vColor;

  void main() {
    float dist = length(gl_PointCoord - vec2(0.5));
    if (dist > 0.5) discard;
    float core = exp(-dist * dist * 32.0);
    float halo = exp(-dist * dist * 10.0) * 0.45;
    float alpha = (core + halo) * (1.0 - smoothstep(0.32, 0.5, dist)) * uOpacity;
    gl_FragColor = vec4(vColor * (0.85 + 0.55 * core), alpha);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

// Volumetric L1 tidal plasma bridge ribbon: camera-facing along its curved tangent,
// pinching through the L1 saddle and accelerating into Mira B's accretion hot spot.
const ribbonVertexShader = `
  attribute vec3 aTangent;
  attribute float aSide;
  varying vec2 vUv;
  varying float vFacing;

  void main() {
    vUv = uv;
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

const ribbonFragmentShader = `
  uniform float uTime;
  uniform float uReveal;
  uniform vec3 uColorStart;
  uniform vec3 uColorEnd;
  varying vec2 vUv;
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
    float t = vUv.x; // 0 leaving Mira A -> 1 arriving at Mira B
    float y = (vUv.y - 0.5) * 2.0; // -1..1 across the bridge

    // Opening ignition: the bridge reaches across the gap from Mira A to Mira B.
    float revealMask = smoothstep(t - 0.14, t + 0.04, uReveal * 1.15);

    // Braided triple-filament Roche-lobe plasma stream accelerating from giant to companion.
    float flow = t * 9.5 - uTime * 1.65;
    float braid1 = sin(flow * 1.4 + 0.6) * 0.26;
    float braid2 = sin(flow * 1.9 + 2.7) * 0.30;
    float braid3 = sin(flow * 2.4 + 4.8) * 0.22;
    float core = exp(-y * y * 5.2);
    float strand1 = exp(-pow((y - braid1) * 4.5, 2.0));
    float strand2 = exp(-pow((y - braid2) * 4.8, 2.0));
    float strand3 = exp(-pow((y - braid3) * 5.2, 2.0));

    float turb = vnoise(vec2(flow * 1.3, y * 3.8)) * 0.65 + vnoise(vec2(flow * 3.1, y * 7.0)) * 0.35;
    float pulse = 0.65 + 0.48 * sin(t * 15.0 - uTime * 2.6 + turb * 3.4);

    float endFade = smoothstep(0.0, 0.12, t) * (1.0 - smoothstep(0.89, 1.0, t));
    float sideFade = 1.0 - smoothstep(0.65, 1.0, abs(y));

    vec3 col = mix(uColorStart, uColorEnd, smoothstep(0.16, 0.86, t));
    col = mix(col, vec3(1.15, 1.02, 0.86), core * 0.62);
    // Bright impact flare right where the stream slams into Mira B's spiral accretion disk.
    float flare = smoothstep(0.70, 0.98, t) * core;
    col += vec3(0.95, 1.08, 1.35) * flare * 1.45;

    float body = (core * 0.62 + (strand1 + strand2 + strand3 * 0.8) * 0.36) * (0.7 + 0.68 * turb) * pulse;
    float alpha = clamp(body * endFade * sideFade * smoothstep(0.06, 0.32, vFacing) * revealMask * 0.86, 0.0, 0.95);

    gl_FragColor = vec4(col * 1.85, alpha);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

export default function MaterialStream({
  positionsRef,
  particleCount,
  turbulence,
  ribbon = true,
  bridgeRevealRef,
}: MaterialStreamProps) {
  const pointsRef = useRef<THREE.Points>(null);
  const ribbonRef = useRef<THREE.Mesh>(null);
  const timeRef = useRef(0);
  const reduceMotion = Boolean(useReducedMotion());

  const { colors, sizes } = useMemo(() => {
    const colorsArr = new Float32Array(particleCount * 3);
    const sizesArr = new Float32Array(particleCount);
    const colorStart = new THREE.Color(COLORS.STELLAR_ORANGE);
    const colorEnd = new THREE.Color(COLORS.WHITE_DWARF_BLUE);

    for (let i = 0; i < particleCount; i++) {
      const t = i / particleCount;
      const color = colorStart.clone().lerp(colorEnd, t).multiplyScalar(STREAM_HDR_GAIN);
      colorsArr[i * 3] = color.r;
      colorsArr[i * 3 + 1] = color.g;
      colorsArr[i * 3 + 2] = color.b;
      sizesArr[i] = 0.22 + 0.34 * seededRandom(i + 1000);
    }

    return { colors: colorsArr, sizes: sizesArr };
  }, [particleCount]);

  const particleGeometry = useMemo(() => {
    const positions = new Float32Array(particleCount * 3);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(colors.slice(), 3));
    geo.setAttribute('size', new THREE.BufferAttribute(sizes, 1));
    return geo;
  }, [particleCount, colors, sizes]);

  const particleMaterial = useMemo(
    () =>
      new THREE.ShaderMaterial({
        uniforms: { uOpacity: { value: 0.78 } },
        vertexShader: particleVertexShader,
        fragmentShader: particleFragmentShader,
        vertexColors: true,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
    [],
  );

  // Ribbon geometry: 2 vertices per segment (top & bottom edge of the camera-facing stream).
  const ribbonGeometry = useMemo(() => {
    const geo = new THREE.PlaneGeometry(1, 1, RIBBON_SEGMENTS, 1);
    const count = geo.attributes.position.count;
    const tangents = new Float32Array(count * 3);
    const sides = new Float32Array(count);
    const uv = geo.attributes.uv;
    for (let i = 0; i < count; i++) {
      const t = uv.getX(i);
      const ySign = uv.getY(i) - 0.5;
      // Wide fiery funnel leaving Mira A's chromosphere, pinching cleanly through L1, flaring at impact.
      const width = 0.92 * Math.pow(1 - t, 1.55) + 0.22 + 0.22 * t * t;
      sides[i] = ySign * width;
    }
    geo.setAttribute('aTangent', new THREE.BufferAttribute(tangents, 3));
    geo.setAttribute('aSide', new THREE.BufferAttribute(sides, 1));
    return geo;
  }, []);

  const ribbonMaterial = useMemo(
    () =>
      new THREE.ShaderMaterial({
        uniforms: {
          uTime: { value: 0 },
          uReveal: { value: 1.2 },
          uColorStart: { value: new THREE.Color(COLORS.STELLAR_ORANGE) },
          uColorEnd: { value: new THREE.Color('#7ec4ff') },
        },
        vertexShader: ribbonVertexShader,
        fragmentShader: ribbonFragmentShader,
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
      }),
    [],
  );

  useEffect(() => () => { particleGeometry.dispose(); }, [particleGeometry]);
  useEffect(() => () => { particleMaterial.dispose(); }, [particleMaterial]);
  useEffect(() => () => { ribbonGeometry.dispose(); }, [ribbonGeometry]);
  useEffect(() => () => { ribbonMaterial.dispose(); }, [ribbonMaterial]);

  useFrame((_, delta) => {
    const { primary, companion } = positionsRef.current;
    timeRef.current = advanceTime(timeRef.current, delta, { reduceMotion });
    const bridgeReveal = bridgeRevealRef ? bridgeRevealRef.current : 1.2;

    const dx = companion[0] - primary[0];
    const dy = companion[1] - primary[1];
    const dz = companion[2] - primary[2];
    const sep = Math.max(0.01, Math.hypot(dx, dy, dz));
    const startFraction = Math.min(0.8, (PHYSICS.MIRA_A.radius * 0.94) / sep);

    // Quadratic Bezier bow perpendicular to A->B (Coriolis deflection of Roche-lobe overflow).
    const bowY = 0.28;
    const bowZ = 0.48;

    // Update spiraling plasma motes
    const pts = pointsRef.current;
    if (pts) {
      const posAttr = pts.geometry.attributes.position;
      const colAttr = pts.geometry.attributes.color;
      const arr = posAttr.array as Float32Array;
      const carr = colAttr.array as Float32Array;

      for (let i = 0; i < particleCount; i++) {
        const t = (i / particleCount + timeRef.current * 0.055) % 1;
        const along = startFraction + t * (1 - startFraction);
        const curve = Math.sin(t * Math.PI);
        // Subtle helical twist tightening as gas accelerates toward Mira B.
        const helixAng = t * 10.0 - timeRef.current * 1.4 + seededRandom(i * 5 + 1) * Math.PI * 2;
        const helixRad = (0.14 * (1 - t * 0.65)) * turbulence;

        arr[i * 3] = primary[0] + dx * along + (seededRandom(i * 3) - 0.5) * turbulence * 0.16;
        arr[i * 3 + 1] = primary[1] + dy * along + curve * bowY + Math.cos(helixAng) * helixRad;
        arr[i * 3 + 2] = primary[2] + dz * along + curve * bowZ + Math.sin(helixAng) * helixRad;

        const revealFade = bridgeReveal >= 1.1 ? 1 : THREE.MathUtils.smoothstep(bridgeReveal * 1.15, t - 0.14, t + 0.04);
        const clump = streamClump(t, seededRandom(i * 7 + 3) * 8) * revealFade;
        carr[i * 3] = colors[i * 3] * clump;
        carr[i * 3 + 1] = colors[i * 3 + 1] * clump;
        carr[i * 3 + 2] = colors[i * 3 + 2] * clump;
      }

      posAttr.needsUpdate = true;
      colAttr.needsUpdate = true;
    }

    // Update volumetric L1 bridge ribbon along the same curve
    const rib = ribbonRef.current;
    if (ribbon && rib) {
      const posAttr = rib.geometry.attributes.position;
      const tanAttr = rib.geometry.attributes.aTangent;
      const uvAttr = rib.geometry.attributes.uv;
      const count = posAttr.count;
      const span = 1 - startFraction;

      for (let i = 0; i < count; i++) {
        const t = uvAttr.getX(i);
        const along = startFraction + t * span;
        const curve = Math.sin(t * Math.PI);
        const dCurve = Math.PI * Math.cos(t * Math.PI);

        posAttr.setXYZ(
          i,
          primary[0] + dx * along,
          primary[1] + dy * along + curve * bowY,
          primary[2] + dz * along + curve * bowZ,
        );
        tanAttr.setXYZ(
          i,
          dx * span,
          dy * span + dCurve * bowY,
          dz * span + dCurve * bowZ,
        );
      }

      posAttr.needsUpdate = true;
      tanAttr.needsUpdate = true;
      const mat = rib.material as THREE.ShaderMaterial;
      mat.uniforms.uTime.value = timeRef.current;
      mat.uniforms.uReveal.value = bridgeReveal;
    }
  });

  return (
    <group>
      {ribbon && <mesh ref={ribbonRef} geometry={ribbonGeometry} material={ribbonMaterial} frustumCulled={false} raycast={() => {}} />}
      <points ref={pointsRef} geometry={particleGeometry} material={particleMaterial} frustumCulled={false} raycast={() => {}} />
    </group>
  );
}
