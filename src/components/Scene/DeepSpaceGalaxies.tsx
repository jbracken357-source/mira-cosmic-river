import { useEffect, useMemo } from 'react';
import * as THREE from 'three';

// Distant Hubble/JWST-style tilted spiral galaxies scattered far across the deep-sky
// dome (radius 135..165) in a single instanced draw call. Deterministic seeding keeps
// capture frames identical across runs while giving the cosmos genuine deep-field scale
// matching docs/visual-direction/dreamlike.png and epic.png.
const GALAXY_COUNT = 18;

const vertexShader = `
  attribute vec3 aOffset;
  attribute float aScale;
  attribute float aRoll;
  attribute float aTilt;
  attribute float aSeed;

  varying vec2 vUv;
  varying float vRoll;
  varying float vTilt;
  varying float vSeed;

  void main() {
    vUv = uv;
    vRoll = aRoll;
    vTilt = aTilt;
    vSeed = aSeed;

    vec4 mv = modelViewMatrix * vec4(aOffset, 1.0);
    mv.xy += position.xy * aScale;
    gl_Position = projectionMatrix * mv;
  }
`;

const fragmentShader = `
  varying vec2 vUv;
  varying float vRoll;
  varying float vTilt;
  varying float vSeed;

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
    vec2 p = (vUv - 0.5) * 2.0;
    float edgeFade = 1.0 - smoothstep(0.68, 1.0, length(p));
    if (edgeFade <= 0.001) discard;

    float ca = cos(vRoll);
    float sa = sin(vRoll);
    vec2 d = vec2(ca * p.x - sa * p.y, sa * p.x + ca * p.y);
    d.y /= max(vTilt, 0.25);

    float r = length(d);
    if (r > 1.25) discard;

    float theta = atan(d.y, d.x);
    float winding = 4.2 + fract(vSeed * 7.13) * 2.4;
    float armDir = vSeed > 0.5 ? 1.0 : -1.0;
    float spiral = 0.5 + 0.5 * cos(theta * 2.0 - armDir * log(r + 0.05) * winding + vSeed * 6.2831);
    float clump = 0.68 + 0.48 * vnoise(d * 5.5 + vSeed * 19.0);
    float arms = pow(max(spiral, 0.0001), 2.3) * clump;

    float disc = exp(-r * 3.1) * (0.28 + 0.85 * arms);
    float core = exp(-r * r * 28.0);

    vec3 coreCol = mix(vec3(1.15, 0.82, 0.46), vec3(1.1, 0.92, 0.76), fract(vSeed * 3.7));
    vec3 armCol = mix(vec3(0.46, 0.62, 1.05), vec3(0.72, 0.68, 1.05), fract(vSeed * 5.3));

    vec3 col = coreCol * core * 0.82 + armCol * disc * 0.48;
    float alpha = clamp((core * 0.78 + disc * 0.56) * edgeFade * 0.85, 0.0, 0.92);

    gl_FragColor = vec4(col, alpha);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

export default function DeepSpaceGalaxies() {
  const geometry = useMemo(() => {
    const quad = new THREE.PlaneGeometry(1, 1);
    const geo = new THREE.InstancedBufferGeometry();
    geo.index = quad.index;
    geo.setAttribute('position', quad.getAttribute('position'));
    geo.setAttribute('uv', quad.getAttribute('uv'));

    const offsets = new Float32Array(GALAXY_COUNT * 3);
    const scales = new Float32Array(GALAXY_COUNT);
    const rolls = new Float32Array(GALAXY_COUNT);
    const tilts = new Float32Array(GALAXY_COUNT);
    const seeds = new Float32Array(GALAXY_COUNT);

    let seed = 9137;
    const rand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };

    // Place 5 hero galaxies visibly inside the explore camera's background hemisphere
    // (negative Z behind the stars & river) plus 13 distributed around the full sky dome
    // so orbiting in any direction discovers distant deep-field islands.
    const heroDirs: Array<[number, number, number]> = [
      [-0.58, -0.32, -0.75],
      [-0.26, 0.42, -0.87],
      [0.48, 0.34, -0.81],
      [0.18, -0.44, -0.88],
      [-0.72, 0.24, -0.65],
    ];

    for (let i = 0; i < GALAXY_COUNT; i++) {
      const r = 135 + rand() * 30;
      if (i < heroDirs.length) {
        const [hx, hy, hz] = heroDirs[i];
        const inv = 1 / Math.hypot(hx, hy, hz);
        offsets[i * 3] = hx * inv * r;
        offsets[i * 3 + 1] = hy * inv * r;
        offsets[i * 3 + 2] = hz * inv * r;
        scales[i] = 8.5 + rand() * 5.8;
      } else {
        const theta = rand() * Math.PI * 2;
        const phi = Math.acos(2 * rand() - 1);
        offsets[i * 3] = r * Math.sin(phi) * Math.cos(theta);
        offsets[i * 3 + 1] = r * Math.sin(phi) * Math.sin(theta);
        offsets[i * 3 + 2] = r * Math.cos(phi);
        scales[i] = 4.2 + rand() * 5.0;
      }
      rolls[i] = rand() * Math.PI * 2;
      tilts[i] = 0.28 + rand() * 0.42;
      seeds[i] = rand();
    }

    geo.setAttribute('aOffset', new THREE.InstancedBufferAttribute(offsets, 3));
    geo.setAttribute('aScale', new THREE.InstancedBufferAttribute(scales, 1));
    geo.setAttribute('aRoll', new THREE.InstancedBufferAttribute(rolls, 1));
    geo.setAttribute('aTilt', new THREE.InstancedBufferAttribute(tilts, 1));
    geo.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seeds, 1));
    geo.instanceCount = GALAXY_COUNT;
    quad.dispose();
    return geo;
  }, []);

  const material = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader,
        fragmentShader,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
    [],
  );

  useEffect(() => () => { geometry.dispose(); }, [geometry]);
  useEffect(() => () => { material.dispose(); }, [material]);

  return (
    <mesh
      geometry={geometry}
      material={material}
      frustumCulled={false}
      raycast={() => {}}
      renderOrder={-2}
    />
  );
}
