import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { advanceTime } from '../../lib/captureMode';
import { FOREGROUND_DRIFT, foregroundPuff } from '../../lib/tailPath';

// 穿行体积 (Wayfinder C): near mist crossing the frame between the viewer and the
// river, plus softly defocused foreground bokeh dust motes so rotating or zooming the
// camera creates unmistakable front-to-back cinematic parallax.
const vertexShader = `
  attribute vec3 aOffset;
  attribute float aScale;
  attribute float aSeed;
  uniform float uTime;
  varying vec2 vUv;
  varying float vSeed;
  varying float vDepth;
  void main() {
    vUv = uv;
    vSeed = aSeed;
    vec3 centre = aOffset;
    centre.x -= mod(uTime * .12 + aSeed * 40., 8.) - 4.;
    centre.y += sin(uTime * .05 + aSeed * 9.) * .6;
    vec4 mv = modelViewMatrix * vec4(centre, 1.);
    mv.xy += position.xy * aScale;
    vDepth = -mv.z;
    gl_Position = projectionMatrix * mv;
  }
`;

const fragmentShader = `
  uniform sampler2D uMap;
  uniform float uReady;
  uniform float uOpacity;
  uniform vec3 uColor;
  varying vec2 vUv;
  varying float vSeed;
  varying float vDepth;
  void main() {
    vec2 patchUv = vec2(.12 + fract(vSeed * 3.17) * .55, .3 + fract(vSeed * 7.31) * .3);
    float smoke = texture2D(uMap, patchUv + (vUv - .5) * vec2(.32, .3)).r;
    float r = length(vUv - .5) * 2.;
    float soft = 1. - smoothstep(.35, 1., r);
    float near = smoothstep(${FOREGROUND_DRIFT.nearFade[0].toFixed(3)}, ${FOREGROUND_DRIFT.nearFade[1].toFixed(3)}, vDepth);
    float alpha = smoothstep(.04, .5, smoke) * soft * near * uOpacity * uReady;
    gl_FragColor = vec4(uColor, alpha);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

// Softly defocused near-lens golden & sapphire bokeh dust motes.
const bokehVertexShader = `
  attribute vec3 aOffset;
  attribute float aScale;
  attribute float aSeed;
  uniform float uTime;
  varying vec2 vUv;
  varying float vSeed;
  varying float vDepth;
  void main() {
    vUv = uv;
    vSeed = aSeed;
    vec3 centre = aOffset;
    centre.x -= mod(uTime * .18 + aSeed * 30., 10.) - 5.;
    centre.y += sin(uTime * .09 + aSeed * 17.) * .45;
    vec4 mv = modelViewMatrix * vec4(centre, 1.);
    // Subtle bokeh growth as the camera nears, tightly capped so dust stays delicate.
    float proximity = clamp(10.0 / max(-mv.z, 4.0), 0.65, 1.35);
    mv.xy += position.xy * aScale * proximity;
    vDepth = -mv.z;
    gl_Position = projectionMatrix * mv;
  }
`;

const bokehFragmentShader = `
  uniform float uOpacity;
  uniform float uTime;
  varying vec2 vUv;
  varying float vSeed;
  varying float vDepth;
  void main() {
    float r = length(vUv - 0.5) * 2.0;
    if (r > 1.0) discard;
    // Whisper-soft Gaussian micro-bokeh glint (never large foreground balls).
    float glow = exp(-r * r * 7.5) * (1.0 - smoothstep(0.52, 1.0, r));
    float nearFade = smoothstep(4.5, 11.5, vDepth) * (1.0 - smoothstep(24.0, 38.0, vDepth));
    float breathe = 0.72 + 0.28 * sin(uTime * (0.6 + vSeed * 1.4) + vSeed * 43.0);
    vec3 tint = vSeed > 0.35 ? vec3(1.0, 0.70, 0.32) : vec3(0.62, 0.80, 1.0);
    gl_FragColor = vec4(tint * 1.1, glow * nearFade * breathe * uOpacity);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

export default function ForegroundDrift({ count, length, map, ready, opacityRef, reduceMotion }: {
  count: number;
  length: number;
  map: React.MutableRefObject<THREE.Texture | null>;
  ready: React.MutableRefObject<number>;
  opacityRef: React.MutableRefObject<number>;
  reduceMotion: boolean;
}) {
  const geometry = useMemo(() => {
    const quad = new THREE.PlaneGeometry(1, 1);
    const geo = new THREE.InstancedBufferGeometry();
    geo.index = quad.index;
    geo.setAttribute('position', quad.getAttribute('position'));
    geo.setAttribute('uv', quad.getAttribute('uv'));
    const offsets = new Float32Array(count * 3);
    const scales = new Float32Array(count);
    const seeds = new Float32Array(count);
    let seed = 29;
    const random = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    const { scale } = FOREGROUND_DRIFT;
    for (let i = 0; i < count; i++) {
      offsets.set(foregroundPuff(length, random(), random(), random()), i * 3);
      scales[i] = scale[0] + random() * (scale[1] - scale[0]);
      seeds[i] = random();
    }
    geo.setAttribute('aOffset', new THREE.InstancedBufferAttribute(offsets, 3));
    geo.setAttribute('aScale', new THREE.InstancedBufferAttribute(scales, 1));
    geo.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seeds, 1));
    geo.instanceCount = count;
    quad.dispose();
    return geo;
  }, [count, length]);

  const bokehCount = Math.min(32, count * 2 + 8);
  const bokehGeometry = useMemo(() => {
    const quad = new THREE.PlaneGeometry(1, 1);
    const geo = new THREE.InstancedBufferGeometry();
    geo.index = quad.index;
    geo.setAttribute('position', quad.getAttribute('position'));
    geo.setAttribute('uv', quad.getAttribute('uv'));
    const offsets = new Float32Array(bokehCount * 3);
    const scales = new Float32Array(bokehCount);
    const seeds = new Float32Array(bokehCount);
    let seed = 107;
    const random = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    for (let i = 0; i < bokehCount; i++) {
      const p = foregroundPuff(length, random(), random(), random());
      offsets[i * 3] = p[0] + (random() - 0.5) * 6.0;
      offsets[i * 3 + 1] = p[1] + (random() - 0.5) * 4.5;
      offsets[i * 3 + 2] = p[2] + 0.8 + random() * 3.0;
      scales[i] = 0.16 + random() * 0.34;
      seeds[i] = random();
    }
    geo.setAttribute('aOffset', new THREE.InstancedBufferAttribute(offsets, 3));
    geo.setAttribute('aScale', new THREE.InstancedBufferAttribute(scales, 1));
    geo.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seeds, 1));
    geo.instanceCount = bokehCount;
    quad.dispose();
    return geo;
  }, [bokehCount, length]);

  const material = useMemo(() => new THREE.ShaderMaterial({
    uniforms: {
      uMap: { value: null },
      uReady: { value: 0 },
      uTime: { value: 0 },
      uOpacity: { value: 0 },
      uColor: { value: new THREE.Color(FOREGROUND_DRIFT.color) },
    },
    vertexShader,
    fragmentShader,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
  }), []);

  const bokehMaterial = useMemo(() => new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uOpacity: { value: 0 },
    },
    vertexShader: bokehVertexShader,
    fragmentShader: bokehFragmentShader,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  }), []);

  useEffect(() => () => { geometry.dispose(); }, [geometry]);
  useEffect(() => () => { material.dispose(); }, [material]);
  useEffect(() => () => { bokehGeometry.dispose(); }, [bokehGeometry]);
  useEffect(() => () => { bokehMaterial.dispose(); }, [bokehMaterial]);

  const meshRef = useRef<THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>>(null);
  const bokehRef = useRef<THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>>(null);

  useFrame((_, delta) => {
    const mat = meshRef.current?.material;
    const bMat = bokehRef.current?.material;
    const nextTime = advanceTime(mat ? mat.uniforms.uTime.value : 0, delta, { reduceMotion });
    if (mat) {
      const u = mat.uniforms;
      if (map.current && u.uMap.value !== map.current) u.uMap.value = map.current;
      u.uReady.value = map.current ? ready.current : 0;
      u.uTime.value = nextTime;
      // Gently lifted foreground mist so 穿行体积 parallax reads clearly without veiling the pair.
      u.uOpacity.value = opacityRef.current * FOREGROUND_DRIFT.opacity * 1.45;
    }
    if (bMat) {
      bMat.uniforms.uTime.value = nextTime;
      bMat.uniforms.uOpacity.value = opacityRef.current * 0.11;
    }
  });

  return (
    <>
      <mesh ref={meshRef} geometry={geometry} material={material} frustumCulled={false} raycast={() => {}} renderOrder={2} />
      <mesh ref={bokehRef} geometry={bokehGeometry} material={bokehMaterial} frustumCulled={false} raycast={() => {}} renderOrder={3} />
    </>
  );
}
