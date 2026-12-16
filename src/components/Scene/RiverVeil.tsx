import { useEffect, useMemo, useRef } from 'react';
import type { MutableRefObject } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { PHYSICS } from '../../constants';
import ForegroundDrift from './ForegroundDrift';
import type { QualityTier } from '../../constants';
import { useEntryReadiness } from '../../hooks';
import { materialFade } from '../../lib/entryReadiness';
import { qualityBudget } from '../../lib/qualityBudget';
import { veilRibbon, veilSide, VEIL_FAR_SPAN, PORTRAIT_VEIL_FAR_SPAN } from '../../lib/tailPath';
import { advanceTime, captureMode, parkedFade } from '../../lib/captureMode';
import {
  MIRA_A_REACH,
  MIRA_B_REACH,
  MIRA_B_GAIN,
  VEIL_SPINE_GAIN,
  FLOW_WEIGHT,
  FLOW_SPREAD,
  veilLayerWeight,
} from '../../lib/riverLighting';
import type { DailySkyCoupling } from '../../lib/riverLighting';
import { WAKE_TRAIL_POINTS, pointerWake } from '../../lib/pointerWake';

const vertexShader = `
  attribute vec3 aTangent;
  attribute float aSide;
  varying vec2 vUv;
  varying vec3 vWorldPos;
  varying float vFacing;
  varying vec2 vNdc;
  void main() {
    vUv = uv;
    vWorldPos = (modelMatrix * vec4(position, 1.)).xyz;
    vec4 center = modelViewMatrix * vec4(position, 1.);
    vec3 tangent = normalize(mat3(modelViewMatrix) * aTangent);
    vec3 side = cross(normalize(-center.xyz), tangent);
    float sideLength = length(side);
    vFacing = sideLength;
    side = sideLength > .001 ? side / sideLength : vec3(1., 0., 0.);
    center.xyz += side * aSide;
    gl_Position = projectionMatrix * center;
    vNdc = gl_Position.xy / max(gl_Position.w, .001);
  }
`;

// Baroque-ordered cosmic river shader: fuses the density & flow maps with procedural
// multi-octave ridged-fBM turbulent silk, Kelvin-Helmholtz curl eddies, volumetric
// dark dust absorption, full-length braided pearl-gold luminous veins, 332-day
// pulsation dust-shell harmonics, and multi-point interactive cursor wake ripples.
const fragmentShader = `
  uniform sampler2D uMap;
  uniform sampler2D uFlow;
  uniform float uFlowReady;
  uniform float uTime;
  uniform float uOpacity;
  uniform float uReady;
  uniform float uLayer;
  uniform float uAccent;
  uniform float uFarSpan;
  uniform vec2 uUvScale;
  uniform vec2 uUvOffset;
  uniform vec3 uColor;
  uniform vec3 uMiraBPos;
  uniform vec3 uMiraAPos;
  uniform vec3 uReach;
  uniform vec3 uColorGold;
  uniform float uSkyGain;
  uniform float uSkyWarmth;
  uniform float uSparkle;
  uniform float uSkyPhase;
  uniform float uRevealFront;
  uniform vec3 uTrail[${WAKE_TRAIL_POINTS}]; // xy = ndc, z = strength
  uniform vec4 uRipple; // xy = ndc, z = age, w = strength
  varying vec2 vUv;
  varying vec3 vWorldPos;
  varying float vFacing;
  varying vec2 vNdc;

  // Mirrors starLightFalloff in src/lib/riverLighting.ts.
  float starLightFalloff(float dist, float reach) {
    float x = dist / reach;
    return 1.0 / (1.0 + x * x);
  }

  float hash12(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * .1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
  }

  float vnoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3. - 2. * f);
    return mix(
      mix(hash12(i), hash12(i + vec2(1., 0.)), u.x),
      mix(hash12(i + vec2(0., 1.)), hash12(i + vec2(1., 1.)), u.x),
      u.y
    );
  }

  const mat2 ROT2 = mat2(.8, -.6, .6, .8);

  float ridgedSilk(vec2 p) {
    float sum = 0.;
    float amp = .54;
    float weight = 1.;
    for (int i = 0; i < 4; i++) {
      float n = 1. - abs(vnoise(p) * 2. - 1.);
      n = n * n * weight;
      weight = clamp(n * 1.85, .22, 1.);
      sum += n * amp;
      p = ROT2 * p * 2.1 + vec2(11.7, 23.1);
      amp *= .48;
    }
    return sum;
  }

  float cloudFbm(vec2 p) {
    float sum = 0.;
    float amp = .52;
    for (int i = 0; i < 3; i++) {
      sum += vnoise(p) * amp;
      p = ROT2 * p * 2.04 + vec2(7.3, 19.4);
      amp *= .48;
    }
    return sum;
  }

  void main() {
    float riverT = 1. - vUv.x; // 0 at root -> 1 at far end
    vec2 baseUv = (vUv - .5) * uUvScale + .5 + uUvOffset;

    // Multi-point interactive cursor wake: sweeps carve swirling Kelvin-Helmholtz
    // eddies and warm golden luminance directly along the cursor's trajectory.
    vec2 wakeDisp = vec2(0.);
    float wakeGlow = 0.;
#ifdef VEIL_FLOW
    for (int i = 0; i < ${WAKE_TRAIL_POINTS}; i++) {
      vec3 tp = uTrail[i];
      if (tp.z > .005) {
        vec2 d = vNdc - tp.xy;
        float dist2 = dot(d, d);
        float influence = exp(-dist2 * 14.5) * tp.z;
        vec2 curl = vec2(-d.y, d.x) / (sqrt(dist2) + .06);
        wakeDisp += (curl * .062 + d * .025) * influence;
        wakeGlow += influence * .52;
      }
    }
    // Expanding gravitational ring ripple on click/tap.
    if (uRipple.w > .005) {
      vec2 rd = vNdc - uRipple.xy;
      float rDist = length(rd);
      float ringRadius = uRipple.z * .52;
      float ringWave = exp(-pow((rDist - ringRadius) / .085, 2.)) * uRipple.w;
      wakeDisp += normalize(rd + vec2(.0001)) * ringWave * .055;
      wakeGlow += ringWave * .75;
    }
    baseUv += wakeDisp;

    // Dual-phase continuous advection: gas streams monotonically tail-ward (zero seam).
    float advectPh1 = fract(uTime * .034 + uLayer * .173);
    float advectPh2 = fract(advectPh1 + .5);
    float advectBlend = abs(advectPh1 * 2. - 1.);

    vec2 uv1 = baseUv + vec2(advectPh1 * .46, sin(baseUv.x * 11. + uTime * .16 + uLayer) * .018);
    vec2 uv2 = baseUv + vec2(advectPh2 * .46, sin(baseUv.x * 11. + uTime * .16 + uLayer + 3.14159) * .018);
    float primary = mix(texture2D(uMap, uv1).r, texture2D(uMap, uv2).r, advectBlend);
#else
    vec2 uv1 = baseUv + vec2(uTime * .016, 0.);
    float primary = texture2D(uMap, uv1).r;
#endif

    vec2 secondaryUv = baseUv * vec2(.73, 1.31) + vec2(uLayer * .137 + uTime * .016, uLayer * .071);
    float secondary = texture2D(uMap, secondaryUv).r;
    float density = primary * .68 + secondary * .32;
    float smoke = density;

    // Procedural baroque silk filaments & volumetric dark dust lanes (high/mid tiers).
    float rim = 0.;
    float darkDust = 0.;
    float procSilk = 0.;
    float procFine = 0.;
#ifdef VEIL_FLOW
    float soft = mix(texture2D(uMap, uv1, 3.).r, texture2D(uMap, uv2, 3.).r, advectBlend);
    rim = smoothstep(.03, .16, primary - soft) * (1. - uAccent);

    // Dual-phase domain-warped procedural ridged silk flowing smoothly down the wake.
    vec2 flowBase = vec2(riverT * 4.4, (vUv.y - .5) * 3.1 + (uLayer - 3.5) * .28) + wakeDisp * 4.2;
    vec2 fp1 = flowBase - vec2(advectPh1 * 2.2, 0.);
    vec2 fp2 = flowBase - vec2(advectPh2 * 2.2, 0.);
    vec2 warp1 = vec2(vnoise(fp1 * 1.25 + vec2(0., 3.1)), vnoise(fp1 * 1.25 + vec2(5.2, 1.4))) - .5;
    vec2 warp2 = vec2(vnoise(fp2 * 1.25 + vec2(0., 3.1)), vnoise(fp2 * 1.25 + vec2(5.2, 1.4))) - .5;
    float silk1 = ridgedSilk(fp1 * 1.35 + warp1 * 1.55);
    float silk2 = ridgedSilk(fp2 * 1.35 + warp2 * 1.55);
    procSilk = mix(silk1, silk2, advectBlend);
    procFine = ridgedSilk(flowBase * 2.35 - vec2(uTime * .09, 0.) + warp1 * 1.1);

    // Sculptural dark absorbing dust folds contrasting against glowing silk crests.
    float dCloud1 = cloudFbm(fp1 * 1.65 - warp1 * 1.2 + vec2(2.7, -4.1));
    float dCloud2 = cloudFbm(fp2 * 1.65 - warp2 * 1.2 + vec2(2.7, -4.1));
    float darkField = mix(dCloud1, dCloud2, advectBlend);
    darkDust = smoothstep(.42, .80, darkField) * (1. - smoothstep(.45, .88, procSilk)) * (1. - uAccent);
#endif

    // Ordered braided double-helix harmonic lanes running the full 13-light-year length.
    float laneCenter = .5 + sin(vUv.x * 8. + uLayer * 1.7 + uTime * .1) * .12;
    float lane = exp(-pow((vUv.y - laneCenter) / .19, 2.));
#ifdef VEIL_FLOW
    float braidA = .5 + sin(riverT * 11.5 - uTime * .28 + uLayer * .55) * .14;
    float braidB = .5 + sin(riverT * 8.2 + 2.1 - uTime * .21 - uLayer * .42) * .18;
    float harmonicSpine = max(
      exp(-pow((vUv.y - braidA) / .12, 2.)),
      exp(-pow((vUv.y - braidB) / .14, 2.)) * .78
    );
#else
    float harmonicSpine = lane;
#endif

    float threads = 0.;
#ifdef VEIL_FLOW
    vec2 flowUv = vec2(vUv.x, (vUv.y - laneCenter) * ${FLOW_SPREAD.toFixed(3)} + .5 + (uLayer - 4.) * .021);
    flowUv.y += sin(vUv.x * 5.3 + uLayer * 2.3 + uTime * .07) * .018;
    float flow = texture2D(uFlow, flowUv).r * uFlowReady;
    flow *= smoothstep(0., .12, flowUv.y) * (1. - smoothstep(.88, 1., flowUv.y));
    flow *= 1. - smoothstep(.55, .85, vUv.x);
    flow *= smoothstep(.45, .88, vFacing);
    flow = pow(max(flow, .0001), 1.35);
    density = max(density, flow * ${FLOW_WEIGHT.toFixed(3)} * (1. - uAccent));
    threads = flow * ${FLOW_WEIGHT.toFixed(3)};
    // Fuse procedural ridged silk into density so every fold has crisp, gossamer, no-plastic detail.
    density = max(density, procSilk * .88 * (.55 + .45 * harmonicSpine));
#endif
    float filament = smoothstep(.36, .86, max(density, procSilk * .95)) * max(lane, harmonicSpine);
    float volume = pow(smoothstep(.08, .78, density), 1.22);
    float spine = lane * smoothstep(.3, .9, density);
    float edge = smoothstep(0., uFarSpan, vUv.x) * (1. - smoothstep(.94, 1., vUv.x));
    edge *= smoothstep(0., .16, vUv.y) * (1. - smoothstep(.84, 1., vUv.y));
    float rootness = smoothstep(.62, .95, vUv.x);
    edge *= smoothstep(0., .3, vUv.y) * (1. - smoothstep(.7, 1., vUv.y)) * rootness + (1. - rootness);
    edge *= 1. - .76 * smoothstep(.89, .99, vUv.x);

    // Outward wavefront reveal during the 15s opening.
    float revealMask = smoothstep(riverT - .18, riverT + .03, uRevealFront);

    // Ordered 332-day pulsation dust-shell harmonics sweeping down the river.
#ifdef VEIL_FLOW
    float shellWave = .5 + .5 * sin(riverT * 26. - uTime * .42 - uSkyPhase * 6.2831853);
    float shellCrest = .86 + .28 * pow(shellWave, 3.);
#else
    float shellCrest = 1.;
#endif

    // Starlight reach from Mira A (warm amber) and Mira B (icy sapphire).
    float distA = distance(vWorldPos, uMiraAPos);
    float lightA = starLightFalloff(distA, uReach.x);
    float lightB = starLightFalloff(distance(vWorldPos, uMiraBPos), uReach.y);
    float light = min(1., lightA + uReach.z * lightB);
    // Mirrors veilLightResponse in src/lib/riverLighting.ts.
    float level = .75 + .6 * light;

    // Rich cosmic jewel palette: deep royal sapphire shadow -> amethyst-indigo -> moonlit silver crests.
    vec3 deepSapphire = vec3(.08, .15, .48);
    vec3 color = mix(deepSapphire, uColor, smoothstep(.14, .68, density)) * level * mix(vec3(.58, .68, 1.15), vec3(1.), light);
#ifdef VEIL_FLOW
    vec3 moonSilver = vec3(.62, .78, 1.12);
    color = mix(color, moonSilver, pow(clamp(max(procSilk, procFine * .9), 0., 1.), 2.5) * .42 * (1. - uAccent));

    // Volumetric self-shadowing deepens absorbing dust lanes into obsidian indigo before gold veins.
    color *= mix(vec3(1.), vec3(.12, .16, .38), darkDust * .90);
#endif
    color = mix(color, uColorGold, 0.5 * lightA * lightA * (uAccent * .8 + .2) * (.7 + uSkyWarmth));

#ifdef VEIL_FLOW
    // Incandescent braided molten-gold & amber spine running the full length of the cosmic river
    // (saturated molten gold resists ACES desaturation into flat white).
    float silkPeak = max(smoke, procSilk * .95);
    float goldVein = pow(clamp(smoothstep(.26, .80, silkPeak), 0., 1.), 1.85) * harmonicSpine;
    float fineGold = pow(clamp(procFine, 0., 1.), 3.4) * harmonicSpine;
    vec3 moltenAmber = vec3(1.48, .54, .08);
    vec3 warmGold = vec3(1.42, .88, .32);
    vec3 goldCol = mix(moltenAmber, warmGold, clamp(goldVein * 1.15 + fineGold * .75, 0., 1.));
    color = mix(color, goldCol, clamp(goldVein * (.62 + .34 * uAccent), 0., .92));
    color += goldCol * (goldVein * .36 + fineGold * .78) * (.50 + .55 * uAccent) * (.70 + .42 * uSparkle);
    color = mix(color, uColorGold, uAccent * smoothstep(.6, .95, smoke) * lane * .6);

    float pearl = smoothstep(.15, .6, threads) * .24 + smoothstep(.25, .6, smoke) * lane * .22;
    vec3 pearlTint = mix(vec3(.82, .90, 1.05), uColorGold, clamp(lightA * .85 + goldVein * .45, 0., .8));
    color = mix(color, pearlTint, pearl * (1. - uAccent));

    // Warm gilded rims along dark dust folds & glowing sapphire pool near Mira B.
    color = mix(color, vec3(.62, .84, 1.15), lightB * .42);
    color = mix(color, uColorGold * 1.28, rim * max(lane, harmonicSpine) * (.32 + .62 * lightA) * (.75 + .5 * uSkyWarmth));

    // Interactive cursor trail ignites shimmering golden-pearl light along its path through the river.
    vec3 wakeCol = mix(vec3(.68, .86, 1.2), vec3(1.35, .95, .48), .55 + .45 * harmonicSpine);
    color += wakeCol * wakeGlow * (.65 + .95 * procSilk) * 1.15;
#else
    color = mix(color, uColorGold, uAccent * smoothstep(.6, .95, smoke) * lane * .6);
    color = mix(color, vec3(.62, .84, 1.15), lightB * .42);
#endif

    color *= 1. + ${VEIL_SPINE_GAIN.toFixed(3)} * mix(.6, 1., uAccent) * spine * uSparkle;
    color *= uSkyGain * shellCrest;
    color = mix(color, color * vec3(1.06, .96, .84), uSkyWarmth);

    float alpha = mix(volume * .72, filament * 1.18, uAccent);
    alpha *= mix(.88, 1.18, light);
#ifdef VEIL_FLOW
    alpha *= 1. + .55 * rim * lane * (.35 + .65 * lightA) + .35 * pearl + .48 * goldVein + .35 * wakeGlow;
    alpha = max(alpha, darkDust * .46 * (1. - uAccent));
#endif
    alpha *= smoothstep(${(PHYSICS.MIRA_A.radius * 1.0).toFixed(3)}, ${(PHYSICS.MIRA_A.radius * 1.62).toFixed(3)}, distA);
    alpha *= smoothstep(.14, .44, vFacing) * revealMask;
    gl_FragColor = vec4(color, clamp(alpha * edge * uOpacity * uReady, 0., 1.));
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

function createLayer(length: number, index: number, count: number, accent: boolean, flow: boolean) {
  const geometry = new THREE.PlaneGeometry(1, 1, 64, 1);
  const positions = geometry.attributes.position;
  const uv = geometry.attributes.uv;
  const tangents = new Float32Array(positions.count * 3);
  const sides = new Float32Array(positions.count);
  for (let i = 0; i < positions.count; i++) {
    const t = 1 - uv.getX(i);
    const { position, tangent } = veilRibbon(t, length, index, count);
    positions.setXYZ(i, position[0], position[1], position[2]);
    tangents.set(tangent, i * 3);
    sides[i] = veilSide(t, accent, uv.getY(i));
  }
  geometry.setAttribute('aTangent', new THREE.BufferAttribute(tangents, 3));
  geometry.setAttribute('aSide', new THREE.BufferAttribute(sides, 1));
  const trailUniform = Array.from({ length: WAKE_TRAIL_POINTS }, () => new THREE.Vector3(0, 0, 0));
  const material = new THREE.ShaderMaterial({
    uniforms: {
      uMap: { value: null }, uReady: { value: 0 }, uTime: { value: 0 },
      uFlow: { value: null }, uFlowReady: { value: 0 },
      uOpacity: { value: 0 }, uLayer: { value: index },
      uAccent: { value: accent ? 1 : 0 },
      uFarSpan: { value: VEIL_FAR_SPAN },
      uUvScale: { value: new THREE.Vector2(1.03 + index * .17, .92 + (index % 3) * .21) },
      uUvOffset: { value: new THREE.Vector2(index * .193, index * .117) },
      uColor: { value: new THREE.Color(accent
        ? (index % 2 === 0 ? '#ffd088' : '#b8d0ff')
        : (index % 2 === 0 ? '#506ad4' : '#7472d4')) },
      uMiraBPos: { value: new THREE.Vector3(0, 0, 0) },
      uMiraAPos: { value: new THREE.Vector3(0, 0, 0) },
      uReach: { value: new THREE.Vector3(MIRA_A_REACH, MIRA_B_REACH, MIRA_B_GAIN) },
      uColorGold: { value: new THREE.Color('#ffce7c') },
      uSkyGain: { value: 1 },
      uSkyWarmth: { value: 0 },
      uSparkle: { value: 1 },
      uSkyPhase: { value: 0 },
      uRevealFront: { value: 1.5 },
      uTrail: { value: trailUniform },
      uRipple: { value: new THREE.Vector4(0, 0, 10, 0) },
    },
    defines: flow ? { VEIL_FLOW: '' } : {},
    vertexShader, fragmentShader,
    transparent: true, depthWrite: false, side: THREE.DoubleSide,
    blending: accent ? THREE.AdditiveBlending : THREE.NormalBlending,
  });
  return { geometry, material };
}

export default function RiverVeil({ opacityRef, revealRef, readyRef, length, reduceMotion, miraARef, miraBRef, sky, skyPhase, tier, portrait }: {
  opacityRef: MutableRefObject<number>;
  revealRef: MutableRefObject<number>;
  readyRef: MutableRefObject<boolean>;
  length: number;
  reduceMotion: boolean;
  miraARef: MutableRefObject<THREE.Group | null>;
  miraBRef: MutableRefObject<THREE.Group | null>;
  sky: DailySkyCoupling;
  skyPhase: number;
  tier: QualityTier;
  portrait: boolean;
}) {
  const groupRef = useRef<THREE.Group>(null);
  const bWorldPos = useRef(new THREE.Vector3());
  const aWorldPos = useRef(new THREE.Vector3());
  const { veilVolumes: volumeCount, veilAccents: accentCount, veilFlow, driftPuffs } = qualityBudget(tier);
  const count = volumeCount + accentCount;
  const layers = useMemo(() => Array.from({ length: count }, (_, i) => (
    createLayer(length, i, count, i >= volumeCount, veilFlow > 0)
  )), [length, count, volumeCount, veilFlow]);
  const mapRef = useRef<THREE.Texture | null>(null);
  const readyValueRef = useRef(0);
  const flowRef = useRef<THREE.Texture | null>(null);
  const flowBoundAtRef = useRef<number | null>(null);
  const mapBoundAtRef = useRef<number | null>(null);

  useEffect(() => {
    let active = true;
    const texture = new THREE.TextureLoader().load(`${import.meta.env.BASE_URL}materials/river-density-v1.webp`, (loaded) => {
      if (!active) return;
      loaded.colorSpace = THREE.NoColorSpace;
      loaded.wrapS = THREE.RepeatWrapping;
      loaded.wrapT = THREE.RepeatWrapping;
      mapRef.current = loaded;
      mapBoundAtRef.current = performance.now();
      readyRef.current = true;
      useEntryReadiness.getState().noteMaterial('river', 'ready');
    }, undefined, () => {
      if (!active) return;
      useEntryReadiness.getState().noteMaterial('river', 'failed');
      readyRef.current = false;
    });
    return () => {
      active = false;
      readyRef.current = false;
      mapRef.current = null;
      mapBoundAtRef.current = null;
      texture.dispose();
    };
  }, [readyRef]);

  useEffect(() => {
    let active = true;
    const texture = new THREE.TextureLoader().load(`${import.meta.env.BASE_URL}materials/river-flow-v1.webp`, (loaded) => {
      if (!active) return;
      loaded.colorSpace = THREE.NoColorSpace;
      flowRef.current = loaded;
      flowBoundAtRef.current = performance.now();
    }, undefined, () => {
      if (!active) return;
      flowRef.current = null;
      flowBoundAtRef.current = null;
    });
    return () => {
      active = false;
      flowRef.current = null;
      flowBoundAtRef.current = null;
      texture.dispose();
    };
  }, []);

  useEffect(() => {
    const current = layers;
    return () => {
      for (const { geometry, material } of current) {
        material.uniforms.uReady.value = 0;
        geometry.dispose();
        material.dispose();
      }
    };
  }, [layers]);

  useFrame((_, delta) => {
    if (miraBRef.current) miraBRef.current.getWorldPosition(bWorldPos.current);
    if (miraARef.current) miraARef.current.getWorldPosition(aWorldPos.current);
    const map = mapRef.current;
    const ready = parkedFade(materialFade(mapBoundAtRef.current, performance.now()));
    readyValueRef.current = ready;
    const flow = flowRef.current;
    const flowReady = flowBoundAtRef.current == null ? 0 : parkedFade(materialFade(flowBoundAtRef.current, performance.now()));
    const interactive = !reduceMotion && !captureMode().active;

    for (const [i, child] of (groupRef.current?.children ?? []).entries()) {
      const material = (child as THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>).material;
      if (map && material.uniforms.uMap.value !== map) {
        material.uniforms.uMap.value = map;
      }
      material.uniforms.uReady.value = ready;
      if (flow && material.uniforms.uFlow.value !== flow) material.uniforms.uFlow.value = flow;
      material.uniforms.uFlowReady.value = flowReady;
      material.uniforms.uTime.value = advanceTime(material.uniforms.uTime.value, delta, { reduceMotion });
      const isAccent = material.uniforms.uAccent.value === 1;
      material.uniforms.uFarSpan.value = portrait ? PORTRAIT_VEIL_FAR_SPAN : VEIL_FAR_SPAN;
      material.uniforms.uOpacity.value = opacityRef.current * veilLayerWeight(i, count, isAccent) / count * sky.density;
      material.uniforms.uMiraBPos.value.copy(bWorldPos.current);
      material.uniforms.uMiraAPos.value.copy(aWorldPos.current);
      material.uniforms.uSkyGain.value = sky.gain;
      material.uniforms.uSkyWarmth.value = sky.warmth;
      material.uniforms.uSparkle.value = sky.sparkle;
      material.uniforms.uSkyPhase.value = skyPhase;
      material.uniforms.uRevealFront.value = revealRef.current;

      if (veilFlow > 0) {
        const trailArr = material.uniforms.uTrail.value as THREE.Vector3[];
        for (let k = 0; k < WAKE_TRAIL_POINTS; k++) {
          trailArr[k].set(
            pointerWake.trailX[k],
            pointerWake.trailY[k],
            interactive ? pointerWake.trailStrength[k] : 0,
          );
        }
        const rip = material.uniforms.uRipple.value as THREE.Vector4;
        rip.set(
          pointerWake.rippleX,
          pointerWake.rippleY,
          pointerWake.rippleAge,
          interactive ? pointerWake.rippleStrength : 0,
        );
      }
    }
  });

  return <>
    <group ref={groupRef} name="river-veil">
      {layers.map(({ geometry, material }, i) => (
        <mesh key={i} geometry={geometry} material={material} frustumCulled={false} raycast={() => {}} />
      ))}
    </group>
    {driftPuffs > 0 && (
      <ForegroundDrift count={driftPuffs} length={length} map={mapRef} ready={readyValueRef} opacityRef={opacityRef} reduceMotion={reduceMotion} />
    )}
  </>;
}
