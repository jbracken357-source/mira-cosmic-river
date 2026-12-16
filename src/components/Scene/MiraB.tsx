import { useRef, useMemo, useEffect } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { AccretionDisk_Shader, makeDiskUniforms } from '../../shaders/accretionDisk';
import { HIGHLIGHT_SHOULDER_GLSL } from '../../shaders/miraA';
import { COLORS } from '../../constants';
import { DISK_GEOMETRY, impactAngleFor, MIRA_B_CORONA, MIRA_B_HDR_GAIN } from '../../lib/binaryLighting';
import type { OrbitPositions } from '../../types';
import GlowShell from './GlowShell';
import CompanionBeacon from './CompanionBeacon';
import type { MutableRefObject } from 'react';
import { useReducedMotion } from 'framer-motion';
import { advanceTime, parkedFade } from '../../lib/captureMode';
import { materialFade } from '../../lib/entryReadiness';

interface MiraBProps {
  position: [number, number, number];
  radius: number;
  segments?: number;
  detail?: boolean;
  /** Live orbital positions, so the hot spot can sit where the stream actually lands. */
  positionsRef?: MutableRefObject<OrbitPositions>;
}

// Custom shader for Mira B - White Dwarf with intense core glow
const miraBShaderMaterial = {
  vertexShader: `
    varying vec2 vUv;
    varying vec3 vNormal;
    varying vec3 vPosition;

    void main() {
      vUv = uv;
      vNormal = normalize(normalMatrix * normal);
      vPosition = position;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: `
    uniform float time;
    uniform vec3 color;
    uniform float intensity;
    uniform sampler2D uSurfaceMap;
    uniform float uSurfaceReady;
    uniform float uHdrGain;

    varying vec2 vUv;
    varying vec3 vNormal;
    varying vec3 vPosition;

    // Mirrors highlightShoulder in src/lib/binaryLighting.ts: the white dwarf stays a hot
    // blue-white point instead of clipping into a flat white bead.
    ${HIGHLIGHT_SHOULDER_GLSL}

    void main() {
      // Strong Fresnel effect for intense edge glow
      float fresnel = pow(1.0 - abs(dot(vNormal, vec3(0.0, 0.0, 1.0))), 4.0);

      // Intense core brightness - white dwarf is extremely hot
      float coreBright = pow(1.0 - length(vPosition) * 2.0, 3.0);

      // Subtle rapid pulsation (white dwarfs can pulsate quickly)
      float pulse = 0.98 + 0.02 * sin(time * 4.0);

      // The companion's own density. The grayscale is mild — most texels sit near
      // mid-grey — so a small multiply after the shoulder vanishes into the hot
      // core and the bloom, and a zoomed-in star still reads as a flat white bead.
      // Stretch that body onto a swing centred at 1 and apply it before the
      // shoulder: dark grains fall out of the bloom, a mid texel leaves the hot
      // point alone. Weight zero is today's procedural photosphere, including a
      // late or missing map. The seam and the poles stay on that flat read so a
      // wrap line cannot ring the star.
      float seam = smoothstep(0.0, 0.06, vUv.x) * (1.0 - smoothstep(0.94, 1.0, vUv.x));
      seam *= smoothstep(0.0, 0.08, vUv.y) * (1.0 - smoothstep(0.92, 1.0, vUv.y));
      float density = texture2D(uSurfaceMap, vUv).r;
      float opened = clamp((density - 0.50) / 0.17, -1.0, 1.0);
      float grain = 1.0 + opened * 0.46;
      float weight = seam * uSurfaceReady;

      // Combine effects. The core lamp eases off once the map is showing, or it
      // paints the middle white and the grains never surface.
      vec3 finalColor = color * intensity * pulse;
      finalColor += vec3(1.0, 1.0, 1.0) * coreBright * mix(0.35, 0.16, weight);
      finalColor += vec3(0.8, 0.9, 1.0) * fresnel * 0.3;

      // Slight blue tint for hot star
      finalColor = mix(finalColor, vec3(0.7, 0.85, 1.0), 0.15);
      finalColor *= mix(1.0, grain, weight);
      finalColor = highlightShoulder(finalColor);
      // Lifted into HDR after the shoulder, so the hue it settled stays put and the
      // bloom carries the small body as a hot point (MIRA_B_HDR_GAIN).
      finalColor *= uHdrGain;

      gl_FragColor = vec4(finalColor, 1.0);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }
  `,
};

// The disk's shape — tilt, scale, thickness — is the shared calibration in
// lib/binaryLighting (DISK_GEOMETRY): the mesh and the hot-spot angle math read the
// same numbers, so the ring presented and the ring painted never drift apart (#91).

export default function MiraB({ position, radius, segments = 64, detail = true, positionsRef }: MiraBProps) {
  const meshRef = useRef<THREE.Mesh>(null);
  const coronaRef = useRef<THREE.ShaderMaterial>(null);
  const materialRef = useRef<THREE.ShaderMaterial>(null);
  const diskMaterialRef = useRef<THREE.ShaderMaterial>(null);
  const outerVortexRef = useRef<THREE.ShaderMaterial>(null);
  const timeRef = useRef(0);
  // When the companion density bound. The frame loop ramps uSurfaceReady from the
  // stamp. Null keeps the procedural photosphere, and this map never joins the
  // entry gate — a late or missing companion texture must not hold the opening.
  const surfaceBoundAtRef = useRef<number | null>(null);
  const reduceMotion = Boolean(useReducedMotion());

  // White dwarf: hot blue-white (#e0e7ff per product direction)
  const color = useMemo(() => new THREE.Color(COLORS.MIRA_B_CORE), []);
  const uniforms = useMemo(() => ({
    time: { value: 0 },
    color: { value: color.clone() },
    intensity: { value: 0.8 },
    uSurfaceMap: { value: null as THREE.Texture | null },
    uSurfaceReady: { value: 0 },
    uHdrGain: { value: MIRA_B_HDR_GAIN },
  }), [color]);

  useEffect(() => {
    let active = true;
    const material = materialRef.current;
    const texture = new THREE.TextureLoader().load(
      `${import.meta.env.BASE_URL}materials/companion-surface-density-v1.webp`,
      (loaded) => {
        if (!active || !material) return;
        loaded.colorSpace = THREE.NoColorSpace;
        // Stamp when the image is on the GPU, not when the file has decoded.
        // The fade (and a capture's parked 1) would otherwise multiply a texture
        // that has not uploaded yet, and two captures of one URL stop matching.
        loaded.onUpdate = () => {
          if (!active || surfaceBoundAtRef.current != null) return;
          surfaceBoundAtRef.current = performance.now();
        };
        material.uniforms.uSurfaceMap.value = loaded;
      },
      undefined,
      () => {
        if (!active) return;
        surfaceBoundAtRef.current = null;
      },
    );
    return () => {
      active = false;
      surfaceBoundAtRef.current = null;
      if (material) material.uniforms.uSurfaceReady.value = 0;
      texture.dispose();
    };
  }, []);

  const diskRadius = radius * DISK_GEOMETRY.scale;
  const diskUniforms = useMemo(() => makeDiskUniforms(), []);
  const outerVortexUniforms = useMemo(
    () => ({
      uTime: { value: 0 },
      uImpactAngle: { value: 0 },
    }),
    [],
  );

  useFrame((_, delta) => {
    timeRef.current = advanceTime(timeRef.current, delta, { reduceMotion });
    const time = timeRef.current;

    if (materialRef.current) {
      materialRef.current.uniforms.time.value = time;
      materialRef.current.uniforms.color.value = color;
      // Stay on the procedural photosphere until the map has actually bound.
      // Capture parks the fade at 1, and an unbound sampler at that weight is not
      // a flat white dwarf: the stretch reads it as grain, so two captures of the
      // same URL stop matching.
      const boundAt = surfaceBoundAtRef.current;
      materialRef.current.uniforms.uSurfaceReady.value = boundAt == null
        ? 0
        : parkedFade(materialFade(boundAt, performance.now()));
    }

    if (coronaRef.current) {
      coronaRef.current.uniforms.uTime.value = time;
    }

    if (diskMaterialRef.current) {
      diskMaterialRef.current.uniforms.uTime.value = time;

      const live = positionsRef?.current;
      if (live) {
        const impact = impactAngleFor(live.primary, live.companion);
        diskMaterialRef.current.uniforms.uImpactAngle.value = impact;
        if (outerVortexRef.current) {
          outerVortexRef.current.uniforms.uImpactAngle.value = impact;
        }
      }
    }
    if (outerVortexRef.current) {
      outerVortexRef.current.uniforms.uTime.value = time;
    }

    // Subtle rotation
    if (meshRef.current) {
      meshRef.current.rotation.y = time * 0.05;
      const pulse = 1 + 0.015 * Math.sin(time * 4.0);
      meshRef.current.scale.setScalar(pulse);
    }
  });

  return (
    <group position={position}>
      {/* Core white dwarf with shader */}
      <mesh ref={meshRef}>
        <sphereGeometry args={[radius, segments, segments]} />
        <shaderMaterial
          ref={materialRef}
          uniforms={uniforms}
          vertexShader={miraBShaderMaterial.vertexShader}
          fragmentShader={miraBShaderMaterial.fragmentShader}
        />
      </mesh>

      {/* Tight corona — a broad halo would bury the accretion disk. */}
      <GlowShell
        materialRef={coronaRef}
        shellRadius={radius * MIRA_B_CORONA.scale}
        coreRadius={radius}
        color={MIRA_B_CORONA.color}
        opacity={MIRA_B_CORONA.opacity}
        falloff={MIRA_B_CORONA.falloff}
        pulseAmp={MIRA_B_CORONA.pulseAmp}
      />

      <CompanionBeacon radius={radius} />

      {/* Accretion disk: a unit sphere flattened into the disk's shape, so the shader can work
          in normalised radius and the mesh scale is the disk's outer radius and half-thickness. */}
      <mesh rotation-x={DISK_GEOMETRY.tilt} scale={[diskRadius, diskRadius * DISK_GEOMETRY.thickness, diskRadius]}>
        <sphereGeometry args={[1, detail ? 96 : 32, detail ? 24 : 12]} />
        <shaderMaterial
          key={detail ? 'spiral' : 'plain'}
          defines={detail ? { DISK_SPIRAL: '' } : {}}
          ref={diskMaterialRef}
          vertexShader={AccretionDisk_Shader.vertexShader}
          fragmentShader={AccretionDisk_Shader.fragmentShader}
          uniforms={diskUniforms}
          transparent
          side={THREE.DoubleSide}
          depthWrite={false}
          blending={THREE.AdditiveBlending}
        />
      </mesh>
      {/* Outer silky sapphire accretion nebula plane wrapping Mira B (zero sphere moire) */}
      {detail && (
      <mesh rotation-x={-Math.PI / 2 + DISK_GEOMETRY.tilt} scale={[diskRadius * 1.65, diskRadius * 1.65, 1]}>
        <planeGeometry args={[2, 2]} />
        <shaderMaterial
          ref={outerVortexRef}
          uniforms={outerVortexUniforms}
          vertexShader={`
            varying vec2 vPlane;
            void main() {
              vPlane = position.xy;
              gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
            }
          `}
          fragmentShader={`
            uniform float uTime;
            uniform float uImpactAngle;
            varying vec2 vPlane;
            float hash21(vec2 p) {
              p = fract(p * vec2(127.1, 311.7));
              p += dot(p, p + 34.5);
              return fract(p.x * p.y);
            }
            float vn(vec2 p) {
              vec2 i = floor(p);
              vec2 f = fract(p);
              vec2 u = f * f * (3.0 - 2.0 * f);
              return mix(
                mix(hash21(i), hash21(i + vec2(1.0, 0.0)), u.x),
                mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), u.x),
                u.y
              );
            }
            void main() {
              float r = length(vPlane);
              if (r > 1.0) discard;
              float ang = atan(-vPlane.y, vPlane.x);
              float logR = log(max(r, 0.05));
              float sp = ang - logR * 3.1 - uTime * 0.30;
              vec2 sc = vec2(cos(sp), sin(sp)) * (1.8 + r * 3.2);
              float warp = vn(sc * 1.15 + vec2(uTime * 0.08, -uTime * 0.06)) - 0.5;
              float n1 = 1.0 - abs(vn(sc + warp * 1.35) * 2.0 - 1.0);
              float n2 = 1.0 - abs(vn(sc * 2.15 - warp * 1.1 + 5.3) * 2.0 - 1.0);
              float fil = pow(clamp(n1 * 0.62 + n2 * 0.42, 0.0, 1.0), 2.1);
              float cloud = vn(sc * 0.9 + vec2(2.1, -3.4));
              float arms = 0.5 + 0.5 * cos(ang * 2.0 - logR * 4.2 - uTime * 0.44 + warp * 2.6);
              float radial = smoothstep(0.18, 0.46, r) * (1.0 - smoothstep(0.55, 1.0, r));
              float faceA = smoothstep(-0.2, 0.9, cos(ang - uImpactAngle));
              vec3 col = mix(vec3(0.24, 0.42, 1.05), vec3(0.80, 0.92, 1.22), arms * 0.68 + fil * 0.4);
              col = mix(col, vec3(1.15, 0.58, 0.22), faceA * 0.42 * smoothstep(0.25, 0.82, r));
              float a = radial * (fil * 0.72 + cloud * 0.28) * (0.35 + 0.65 * arms) * 0.62;
              gl_FragColor = vec4(col * 1.22, clamp(a, 0.0, 0.85));
            }
          `}
          transparent
          side={THREE.DoubleSide}
          depthWrite={false}
          blending={THREE.AdditiveBlending}
        />
      </mesh>
      )}
    </group>
  );
}
