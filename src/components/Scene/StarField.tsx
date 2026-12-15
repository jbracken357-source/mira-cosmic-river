import { useRef, useMemo } from 'react';
import { useFrame } from '@react-three/fiber';
import { useReducedMotion } from 'framer-motion';
import * as THREE from 'three';
import { SKY_SPECTRAL } from '../../constants/colors';
import { useBinaryStar } from '../../hooks';
import { advanceTime } from '../../lib/captureMode';
import { pulsationLighting } from '../../lib/pulsationLighting';

interface StarFieldProps {
  count?: number;
}

// Fixed seed: the sky must look the same on every render and every machine.
// Components render purely (no Math.random during render) and stable stars keep
// visual checks comparable between runs.
const STARFIELD_SEED = 0x5eed1a;

// mulberry32 - tiny deterministic PRNG, plenty for placing stars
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

// Pick one entry out of a weighted list with a single deterministic roll. The weights are read
// in order, so the caller's list has to be in the order it wants the ranges to occupy.
function pickWeighted<T extends { weight: number }>(roll: number, entries: readonly T[]): T {
  let cumulative = 0;
  for (const entry of entries) {
    cumulative += entry.weight;
    if (roll <= cumulative) return entry;
  }
  return entries[entries.length - 1];
}

// Three shells rather than one cloud. Distance does the depth work: the near shell is sparse,
// large, saturated and barely twinkles; the far shell is small, dim and reddened by the dust
// it is seen through, which is the same cue that makes a photograph of a sky look deep.
// `farShare` is deliberately not the largest share: the far shell is the haze, not the subject.
const LAYERS = {
  near: { share: 0.34, min: 42, max: 70, sizeMin: 0.55, sizeMax: 2.6, brightMin: 0.62, brightMax: 1.0, redden: 0.0 },
  mid: { share: 0.4, min: 70, max: 108, sizeMin: 0.35, sizeMax: 1.35, brightMin: 0.38, brightMax: 0.78, redden: 0.35 },
  far: { share: 0.26, min: 108, max: 158, sizeMin: 0.25, sizeMax: 0.85, brightMin: 0.16, brightMax: 0.45, redden: 1.0 },
} as const;

type LayerName = keyof typeof LAYERS;
const LAYER_LIST = (Object.keys(LAYERS) as LayerName[]).map((name) => ({
  name,
  weight: LAYERS[name].share,
}));

// Custom twinkling star field - replaces DreiStars
// Each star has its own colour temperature, depth, brightness and twinkle rhythm.
export default function StarField({ count = 5000 }: StarFieldProps) {
  const materialRef = useRef<THREE.ShaderMaterial>(null);
  const timeRef = useRef(0);
  const reduceMotion = Boolean(useReducedMotion());
  const sky = useBinaryStar((state) => state.sky);

  const { geometry } = useMemo(() => {
    const rand = mulberry32(STARFIELD_SEED);
    const positions = new Float32Array(count * 3);
    const colorsArr = new Float32Array(count * 3);
    const sizesArr = new Float32Array(count);
    const brightArr = new Float32Array(count);
    const phaseArr = new Float32Array(count);
    const speedArr = new Float32Array(count);
    const glintArr = new Float32Array(count);

    for (let i = 0; i < count; i++) {
      // Which shell this star belongs to.
      const layerName = pickWeighted(rand(), LAYER_LIST).name;
      const layer = LAYERS[layerName];

      // Spherical distribution inside the shell.
      const theta = rand() * Math.PI * 2;
      const phi = Math.acos(2 * rand() - 1);
      const r = layer.min + rand() * (layer.max - layer.min);

      positions[i * 3] = r * Math.sin(phi) * Math.cos(theta);
      positions[i * 3 + 1] = r * Math.sin(phi) * Math.sin(theta);
      positions[i * 3 + 2] = r * Math.cos(phi);

      // Colour temperature, then dust reddening for the far shell.
      const rgb = pickWeighted(rand(), SKY_SPECTRAL).rgb;
      const redden = layer.redden;
      const variation = 0.06;
      const tint = [
        rgb[0] + (rand() - 0.5) * variation,
        rgb[1] * (1 - redden * 0.1) + (rand() - 0.5) * variation,
        rgb[2] * (1 - redden * 0.28) + (rand() - 0.5) * variation,
      ];
      colorsArr[i * 3] = Math.min(1, Math.max(0, tint[0]));
      colorsArr[i * 3 + 1] = Math.min(1, Math.max(0, tint[1]));
      colorsArr[i * 3 + 2] = Math.min(1, Math.max(0, tint[2]));

      // Size distribution (most small, few bright), scaled by the shell.
      const sizeRoll = Math.pow(rand(), 2);
      sizesArr[i] = layer.sizeMin + sizeRoll * (layer.sizeMax - layer.sizeMin);

      // A handful of genuinely bright foreground stars carry the frame.
      const brightRoll = layer.brightMin + rand() * (layer.brightMax - layer.brightMin);
      const isHero = rand() < 0.05;
      brightArr[i] = Math.min(1.9, isHero ? brightRoll * 1.75 : brightRoll);
      // Razor-thin optical 4-point diffraction glints only on the brightest ~1.8% near stars.
      glintArr[i] = isHero && layerName === 'near' && sizeRoll > 0.45 ? 0.65 + 0.35 * sizeRoll : 0;

      // Twinkle data: random phase and speed.
      phaseArr[i] = rand() * Math.PI * 2;
      speedArr[i] = 0.5 + rand() * 3.0;
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(colorsArr, 3));
    geo.setAttribute('aSize', new THREE.BufferAttribute(sizesArr, 1));
    geo.setAttribute('aBright', new THREE.BufferAttribute(brightArr, 1));
    geo.setAttribute('aTwinklePhase', new THREE.BufferAttribute(phaseArr, 1));
    geo.setAttribute('aTwinkleSpeed', new THREE.BufferAttribute(speedArr, 1));
    geo.setAttribute('aGlint', new THREE.BufferAttribute(glintArr, 1));

    return {
      geometry: geo,
    };
  }, [count]);

  useFrame((_, delta) => {
    if (materialRef.current) {
      // Accumulated like every other decorative clock: capture mode parks the twinkle
      // at CAPTURE_TIME, and a manual pause or a hidden tab holds the phase instead of
      // letting the wall clock jump ahead.
      timeRef.current = advanceTime(timeRef.current, delta, { reduceMotion });
      materialRef.current.uniforms.uTime.value = timeRef.current;
      // Low quality has no bloom, so the field carries the sky envelope.
      materialRef.current.uniforms.uSky.value = pulsationLighting(sky).starFieldSky;
    }
  });

  return (
    <points geometry={geometry}>
      <shaderMaterial
        ref={materialRef}
        attach="material"
        uniforms={{
          uTime: { value: 0 },
          uSky: { value: 1 },
        }}
        vertexShader={vertexShader}
        fragmentShader={fragmentShader}
        transparent={true}
        depthWrite={false}
        blending={THREE.AdditiveBlending}
        vertexColors={true}
      />
    </points>
  );
}

const vertexShader = `
  attribute float aSize;
  attribute float aBright;
  attribute float aTwinklePhase;
  attribute float aTwinkleSpeed;
  attribute float aGlint;

  uniform float uTime;
  uniform float uSky;

  varying vec3 vColor;
  varying float vBright;
  varying float vGlint;

  void main() {
    vColor = color;
    vGlint = aGlint;

    // Bright, close stars hold steady; faint ones are the ones that shimmer.
    float twinkleAmp = mix(0.45, 0.14, clamp(aBright, 0.0, 1.0));
    float twinkle = 1.0 + twinkleAmp * sin(aTwinklePhase + uTime * aTwinkleSpeed);

    vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mvPosition;

    // Distance shrinks the point (perspective) and dims it (brightness below), so the near
    // and far shells separate on screen instead of reading as one flat sheet.
    float attenuation = 150.0 / -mvPosition.z;
    float baseSize = min(aSize * twinkle * attenuation, 7.0);
    // Hero glint stars get a slightly larger sprite canvas so thin diffraction needles never clip.
    gl_PointSize = aGlint > 0.01 ? max(baseSize * 2.1, 13.0) : baseSize;

    vBright = aBright * twinkle * (0.72 + 0.3 * attenuation) * uSky;
  }
`;

const fragmentShader = `
  varying vec3 vColor;
  varying float vBright;
  varying float vGlint;

  void main() {
    vec2 p = gl_PointCoord - vec2(0.5);
    float dist = length(p);
    if (dist > 0.5) discard;

    // For glint stars the star body sits at the inner ~45% of the expanded sprite.
    float bodyDist = vGlint > 0.01 ? dist * 2.1 : dist;
    float halo = pow(max(1.0 - bodyDist * 2.0, 0.0), 2.2);
    float core = pow(max(1.0 - bodyDist * 4.0, 0.0), 3.0);

    float spikes = 0.0;
    if (vGlint > 0.01) {
      float edgeFade = 1.0 - smoothstep(0.32, 0.49, dist);
      float sx = exp(-abs(p.y) * 56.0) * exp(-abs(p.x) * 6.8);
      float sy = exp(-abs(p.x) * 56.0) * exp(-abs(p.y) * 6.8);
      spikes = (sx + sy) * vGlint * 0.58 * edgeFade;
    }

    vec3 finalColor = vColor * vBright * (0.9 + 0.35 * core);
    float alpha = clamp(halo + spikes, 0.0, 1.0);
    gl_FragColor = vec4(finalColor + vColor * vBright * spikes * 0.6, alpha);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;
