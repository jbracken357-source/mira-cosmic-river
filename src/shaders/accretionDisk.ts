// Accretion disk shader for Mira B (white dwarf)
// Broken, glowing accretion arcs with a hot spot where the matter stream impacts.
//
// The ring is described in normalised radius (0 at the star, 1 at the disk's outer edge), so the
// geometry is a unit sphere squeezed into the disk's shape and the mesh scale decides how big
// the disk is. Every term here is O(1) per fragment.

import * as THREE from 'three';
import { COLORS } from '../constants/colors';
import {
  DISK_ARC_TRACE,
  IMPACT_ARC_WIDTH,
  WAKE_ARC_OFFSET,
  WAKE_ARC_WIDTH,
  WAKE_ARC_GAIN,
  ARC_CLUMP_FLOOR,
  HOT_SPOT_ANGLE_WIDTH,
  HOT_SPOT_RADIUS,
  HOT_SPOT_RADIAL_WIDTH,
} from '../lib/binaryLighting';

// Where the bright band sits and how wide the annulus is. Fractions of the disk's outer radius.
// The radial band stays thin, while its azimuthal arc is deliberately incomplete so it reads as
// flowing matter rather than a diagram-like orbit.
export const DISK_SHAPE = {
  inner: 0.5, // inner edge of the ring
  outer: 1.0, // outer edge of the ring
  band: 0.74, // radius of the brightest band
  bandWidth: 0.24,
} as const;

// Both faces contribute. Restrained gains retain the sheared gas detail instead
// of turning the entire disk into a white bloom halo. #91 softened them further:
// the hot spot is a broad landing glow, and the ring never piles into a hard white
// bar beside the star.
// Under the HDR chain (tone mapping after the bloom) the companion itself is far
// brighter, so the arcs only lift a touch over the clipped chain's numbers and stay
// inside #91's soft-puff bounds — hotter, the disk closed into a hard white saucer
// from the side.
export const DISK_GAIN = {
  ring: 0.36,
  hotSpot: 0.46,
  innerGlow: 0.1,
} as const;

// The alpha channel's own gains — separate numbers from the colour gains above,
// #91 softened them from 0.48/0.35 so the disk reads as translucent flowing gas
// instead of a solid ring. Exported so the "one calibration source" claim covers
// the alpha path too, not just the colour path.
export const DISK_ALPHA_GAIN = {
  ring: 0.36,
  spot: 0.26,
} as const;

// Shader materials take their uniforms object by assignment rather than by cloning, so each
// disk gets its own — otherwise the last material written to would drive both.
export function makeDiskUniforms(): Record<string, { value: unknown }> {
  return {
    uTime: { value: 0 },
    // Cool white-blue: the disk is the white dwarf's own accreted material, heated hard.
    uColor: { value: new THREE.Color(COLORS.ACCRETION_DISK) },
    // The stream coming off Mira A is the hottest thing here and lands white-hot.
    uHotColor: { value: new THREE.Color(COLORS.ACCRETION_DISK_HOT) },
    uOpacity: { value: 1.0 },
    // Local angle (radians) of the matter stream's impact, set from the real A→B direction.
    uImpactAngle: { value: 0 },
    uInner: { value: DISK_SHAPE.inner },
    uOuter: { value: DISK_SHAPE.outer },
    uBand: { value: DISK_SHAPE.band },
    uBandWidth: { value: DISK_SHAPE.bandWidth },
    uRingGain: { value: DISK_GAIN.ring },
    uHotGain: { value: DISK_GAIN.hotSpot },
    uInnerGlow: { value: DISK_GAIN.innerGlow },
  };
}

export const AccretionDisk_Shader = {
  vertexShader: `
    varying vec3 vPosition;

    void main() {
      // The unit sphere's equatorial plane is the disk; its radius across that plane is the
      // normalised disk radius the fragment shader works in.
      vPosition = position;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: `
    uniform float uTime;
    uniform vec3 uColor;
    uniform vec3 uHotColor;
    uniform float uOpacity;
    uniform float uImpactAngle;
    uniform float uInner;
    uniform float uOuter;
    uniform float uBand;
    uniform float uBandWidth;
    uniform float uRingGain;
    uniform float uHotGain;
    uniform float uInnerGlow;

    varying vec3 vPosition;

    // Mirrors wrapAngle and gaussFalloff in src/lib/binaryLighting.ts.
    float wrapAngle(float a) { return atan(sin(a), cos(a)); }
    float gaussFalloff(float x, float width) { float q = x / width; return exp(-q * q); }

#ifdef DISK_SPIRAL
    float hash21(vec2 p) {
      p = fract(p * vec2(123.34, 456.21));
      p += dot(p, p + 45.32);
      return fract(p.x * p.y);
    }

    float vnoise2(vec2 p) {
      vec2 i = floor(p);
      vec2 f = fract(p);
      vec2 u = f * f * (3.0 - 2.0 * f);
      return mix(
        mix(hash21(i), hash21(i + vec2(1.0, 0.0)), u.x),
        mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), u.x),
        u.y
      );
    }

    float spiralRidge(vec2 p) {
      float n1 = 1.0 - abs(vnoise2(p) * 2.0 - 1.0);
      float n2 = 1.0 - abs(vnoise2(p * 2.15 + vec2(4.7, 9.2)) * 2.0 - 1.0);
      return pow(clamp(n1 * 0.65 + n2 * 0.35, 0.0, 1.0), 2.2);
    }
#endif

    void main() {
      float r = length(vPosition.xz);
      float angle = atan(vPosition.z, vPosition.x);

      // Ring profile: a soft inner edge, a bright mid band, a soft outer edge. The inner and
      // outer edges are what make this read as a ring rather than a filled disc.
      float inner = smoothstep(uInner - 0.16, uInner + 0.04, r);
      float outer = 1.0 - smoothstep(uOuter - 0.22, uOuter, r);
      float flowingBand = uBand + .06 * sin(angle * 3. - uTime * .25);
      float band = exp(-pow((r - flowingBand) / uBandWidth, 2.0));
      float ring = inner * outer * (0.4 + 0.9 * band);

      // Mirrors arcEnvelope in src/lib/binaryLighting.ts: two broad, incomplete arcs over a
      // faint dust trace — the inflow lights its landing region, and the rest of the orbit
      // never closes into a diagram-like circle.
      float impactArc = gaussFalloff(wrapAngle(angle - uImpactAngle), ${IMPACT_ARC_WIDTH});
      float wakeArc = ${WAKE_ARC_GAIN} * gaussFalloff(wrapAngle(angle - uImpactAngle - ${WAKE_ARC_OFFSET}), ${WAKE_ARC_WIDTH});
      float arc = ${DISK_ARC_TRACE} + ${1 - DISK_ARC_TRACE} * clamp(impactArc + wakeArc, 0.0, 1.0);
      // Mirrors arcClump: inside the arcs the gas breaks into intermittent clumps.
      arc *= ${ARC_CLUMP_FLOOR} + ${1 - ARC_CLUMP_FLOOR} * smoothstep(.2, .8, (.5 + .5 * sin(angle * 3. + 1.7 + uTime * .22)) * (.5 + .5 * sin(angle * 7. - uTime * .9)));
      ring *= arc;

      // Doppler beaming: the side of the disk sweeping toward the viewer is brighter. Real
      // accretion disks are asymmetric for exactly this reason, and it stops the ring from
      // reading as a perfect sticker.
      float beam = 0.7 + 0.55 * cos(angle - 0.5);

#ifdef DISK_SPIRAL
      // Azimuthal structure: multi-arm domain-warped logarithmic spiral filaments so
      // Mira B's accretion nebula swirls like a luminous sapphire-violet vortex.
      float logR = log(max(r, 0.06));
      float spAngle = angle - logR * 3.8 - uTime * 0.42;
      vec2 spCoord = vec2(cos(spAngle), sin(spAngle)) * (2.1 + r * 4.2);
      float warp = vnoise2(spCoord * 1.3 + vec2(uTime * 0.14, -uTime * 0.11)) - 0.5;
      float spiralFil = spiralRidge(spCoord + warp * 1.55);
      float spiralArms = 0.5 + 0.5 * cos(angle * 2.0 - logR * 6.8 - uTime * 0.62 + warp * 3.0);
      float streak = (0.45 + 0.55 * spiralArms) * (0.65 + 1.35 * spiralFil);
#else
      float spiralFil = 0.25;
      float streak = 1.0;
#endif

      // Mirrors hotSpotProfile in src/lib/binaryLighting.ts: the hot spot sits where the
      // stream from Mira A lands.
      float spot = gaussFalloff(wrapAngle(angle - uImpactAngle), ${HOT_SPOT_ANGLE_WIDTH}) * gaussFalloff(r - ${HOT_SPOT_RADIUS}, ${HOT_SPOT_RADIAL_WIDTH});

      // Luminous sapphire-violet-ice gradient across the vortex, with warm amber firelight
      // from Mira A catching the giant-facing crescent (mutual illumination).
      vec3 outerSapphire = mix(vec3(0.32, 0.48, 1.05), vec3(0.86, 0.94, 1.15), smoothstep(0.96, 0.46, r));
      float faceA = smoothstep(-0.15, 0.92, cos(wrapAngle(angle - uImpactAngle)));
      vec3 diskTint = mix(outerSapphire, vec3(1.12, 0.62, 0.28), faceA * 0.44 * smoothstep(0.42, 0.92, r));

      vec3 color = diskTint * ring * beam * streak * uRingGain * 2.15;
      // Inner glow stays outside the hole, or the ring's centre fills in and it reads as a disc.
      color += uColor * uInnerGlow * arc * exp(-max(r - uInner, 0.0) * 6.0) * smoothstep(0.12, uInner, r);
      color += uHotColor * spot * uHotGain * 1.65;

      float alpha = clamp(ring * beam * ${DISK_ALPHA_GAIN.ring} + spot * ${DISK_ALPHA_GAIN.spot}, 0.0, 1.0) * uOpacity;
      alpha = clamp(alpha * (0.85 + 0.85 * spiralFil), 0.0, 0.95);

      // Thin toward the mid-plane: the mesh is a squashed sphere, and the ring painted
      // on its upper and lower caps drew a grey dome — a helmet beside the companion —
      // whenever the disk was seen from the side. Only gas near the plane stays lit.
      float midplane = 1.0 - smoothstep(0.4, 0.9, abs(vPosition.y));
      color *= midplane;
      alpha *= midplane;

      gl_FragColor = vec4(color, alpha);
    }
  `,
};
