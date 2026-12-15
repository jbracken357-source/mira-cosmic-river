// Mira Tail Particle Shader - The hero shader
// 10,000+ particles forming a 13-light-year UV tail behind Mira A
// Mouse-reactive ripples, soft particles, warm pearl-to-blue gradient
//
// Star-light response mirrors the pure math in src/lib/riverLighting.ts (unit-tested there);
// keep the falloff and shadow-floor formulas in step with it.

import * as THREE from 'three';
import { MIRA_A_REACH, MIRA_B_REACH, MIRA_B_GAIN, RIVER_SHADOW_FLOOR, TAIL_BEAD_HDR, TAIL_BEAD_SIZE } from '../lib/riverLighting';
import { TAIL_FADE_IN, TAIL_FAR_FADE } from '../lib/tailPath';
import { PHYSICS } from '../constants/physics';
import { WAKE_TRAIL_POINTS } from '../lib/pointerWake';

export const TailVertexShader = `
  uniform float uTime;
  uniform float uOpacity;
  uniform vec2 uMouse;
  uniform vec2 uMouseVel;
  uniform float uMouseInfluence;
  uniform vec3 uTrail[${WAKE_TRAIL_POINTS}];
  uniform vec4 uRipple;
  uniform float uParticleSize;
  uniform vec3 uMiraBPos;
  uniform vec3 uMiraAPos;
  uniform vec3 uReach;  // x: Mira A reach, y: Mira B reach, z: Mira B gain
  uniform float uFarFade;  // far-fade window scale: 1 landscape, <1 lets the mist reach the far end (竖屏长卷)
  uniform float uBeadOpacity;  // the gold beads' own opacity — they are grains, not dust
  uniform float uRevealFront;  // 0..1.4 wavefront reveal during the 15s opening (1.5 in explore)
  uniform float uSkyPhase;     // 0..1 332-day pulsation phase for concentric dust shells

  attribute float aSeed;
  attribute float aSize;
  attribute float aLength;  // 0 = the root between the pair, 1 = far end of tail
  attribute float aSpread;  // lateral spread factor
  attribute float aBead;    // 1: a bead — a hot grain riding the spine; 0: dust

  varying float vLength;
  varying float vSeed;
  varying float vAlpha;
  varying float vLight;   // combined light from the pair (riverLight)
  varying float vLightA;  // Mira A alone — drives the local gold accent
  varying float vLightB;  // Mira B alone — drives the cool pool around the companion
  varying float vBead;
  varying float vWakeGlow;

  // Simplex-like noise (simplified for performance)
  vec3 mod289(vec3 x) { return x - floor(x * (1.0 / 289.0)) * 289.0; }
  vec4 mod289(vec4 x) { return x - floor(x * (1.0 / 289.0)) * 289.0; }
  vec4 permute(vec4 x) { return mod289(((x * 34.0) + 1.0) * x); }

  float snoise(vec3 v) {
    const vec2 C = vec2(1.0 / 6.0, 1.0 / 3.0);
    const vec4 D = vec4(0.0, 0.5, 1.0, 2.0);
    vec3 i = floor(v + dot(v, C.yyy));
    vec3 x0 = v - i + dot(i, C.xxx);
    vec3 g = step(x0.yzx, x0.xyz);
    vec3 l = 1.0 - g;
    vec3 i1 = min(g.xyz, l.zxy);
    vec3 i2 = max(g.xyz, l.zxy);
    vec3 x1 = x0 - i1 + C.xxx;
    vec3 x2 = x0 - i2 + C.yyy;
    vec3 x3 = x0 - D.yyy;
    i = mod289(i);
    vec4 p = permute(permute(permute(
      i.z + vec4(0.0, i1.z, i2.z, 1.0)
    ) + i.y + vec4(0.0, i1.y, i2.y, 1.0)) + i.x + vec4(0.0, i1.x, i2.x, 1.0));
    float n_ = 1.0 / 7.0;
    vec3 ns = n_ * D.wyz - D.xzx;
    vec4 j = p - 49.0 * floor(p * ns.z * ns.z);
    vec4 x_ = floor(j * ns.z);
    vec4 y_ = floor(j - 7.0 * x_);
    vec4 x = x_ * ns.x + ns.yyyy;
    vec4 y = y_ * ns.x + ns.yyyy;
    vec4 h = 1.0 - abs(x) - abs(y);
    vec4 b0 = vec4(x.xy, y.xy);
    vec4 b1 = vec4(x.zw, y.zw);
    vec4 s0 = floor(b0) * 2.0 + 1.0;
    vec4 s1 = floor(b1) * 2.0 + 1.0;
    vec4 sh = -step(h, vec4(0.0));
    vec4 a0 = b0.xzyw + s0.xzyw * sh.xxyy;
    vec4 a1 = b1.xzyw + s1.xzyw * sh.zzww;
    vec3 p0 = vec3(a0.xy, h.x);
    vec3 p1 = vec3(a0.zw, h.y);
    vec3 p2 = vec3(a1.xy, h.z);
    vec3 p3 = vec3(a1.zw, h.w);
    vec4 norm = 1.79284291400159 - 0.85373472095314 *
      vec4(dot(p0, p0), dot(p1, p1), dot(p2, p2), dot(p3, p3));
    p0 *= norm.x; p1 *= norm.y; p2 *= norm.z; p3 *= norm.w;
    vec4 m = max(0.6 - vec4(dot(x0, x0), dot(x1, x1), dot(x2, x2), dot(x3, x3)), 0.0);
    m = m * m;
    return 42.0 * dot(m * m, vec4(dot(p0, x0), dot(p1, x1), dot(p2, x2), dot(p3, x3)));
  }

  // Mirrors starLightFalloff in src/lib/riverLighting.ts.
  float starLightFalloff(float dist, float reach) {
    float x = dist / reach;
    return 1.0 / (1.0 + x * x);
  }

  void main() {
    vLength = aLength;
    vSeed = aSeed;
    vBead = aBead;

    vec3 pos = position;

    // Organic noise-based displacement along the tail
    float timeScaled = uTime * 0.15;
    float noiseFreq = 0.3 + aLength * 0.5;
    float noiseAmp = 0.5 + aLength * 2.5 * aSpread;

    float nx = snoise(vec3(pos.x * noiseFreq * 0.1, timeScaled, aSeed)) * noiseAmp;
    float ny = snoise(vec3(pos.y * noiseFreq * 0.1, timeScaled + 1.0, aSeed + 100.0)) * noiseAmp * 0.3;
    float nz = snoise(vec3(pos.z * noiseFreq * 0.1, timeScaled + 2.0, aSeed + 200.0)) * noiseAmp;

    pos.x += nx;
    pos.y += ny;
    pos.z += nz;

    // Star light, computed on the displaced world position so the lit pool sits on the
    // stars even as the noise stirs the river. Mira A never leaves the origin.
    vec4 worldPos = modelMatrix * vec4(pos, 1.0);
    float distA = distance(worldPos.xyz, uMiraAPos);
    vLightA = starLightFalloff(distA, uReach.x);
    vLightB = starLightFalloff(distance(worldPos.xyz, uMiraBPos), uReach.y);
    vLight = min(1.0, vLightA + uReach.z * vLightB);

    // Multi-point cursor trajectory wake + expanding click ripple: sweeps curl and
    // scatter nearby stardust into glowing vortices along the pointer's path.
    vec4 clipPos = projectionMatrix * viewMatrix * worldPos;
    vec2 screenXY = clipPos.xy / max(clipPos.w, 0.001);
    float wakeGlow = 0.0;
    vec2 totalDisp = vec2(0.0);
    for (int i = 0; i < ${WAKE_TRAIL_POINTS}; i++) {
      vec3 tp = uTrail[i];
      if (tp.z > 0.005) {
        vec2 d = screenXY - tp.xy;
        float dist2 = dot(d, d);
        float w = exp(-dist2 * 13.0) * tp.z * (1.0 - aLength * 0.25);
        vec2 swirl = vec2(-d.y, d.x) / (sqrt(dist2) + 0.07);
        totalDisp += (swirl * 0.85 + d * 0.42) * w;
        wakeGlow += w;
      }
    }
    vec2 toMouse = screenXY - uMouse;
    float distToMouse = length(toMouse);
    float headWake = exp(-distToMouse * distToMouse * 11.0) * uMouseInfluence;
    totalDisp += uMouseVel * 1.45 * headWake;
    wakeGlow += headWake * 0.85;

    if (uRipple.w > 0.005) {
      vec2 rd = screenXY - uRipple.xy;
      float rDist = length(rd);
      float ring = exp(-pow((rDist - uRipple.z * 0.52) / 0.08, 2.0)) * uRipple.w;
      totalDisp += normalize(rd + vec2(0.0001)) * ring * 1.25;
      wakeGlow += ring * 1.1;
    }

    pos.x += totalDisp.x;
    pos.y += totalDisp.y;
    pos.z += wakeGlow * 0.45 * sin(aSeed * 12.56 + uTime * 2.0);
    vWakeGlow = clamp(wakeGlow, 0.0, 2.0);

    // Depth-based alpha (fades far particles into background). The near fade is the
    // occupancy's own constant (#91): the road's gas reaches back to the root between
    // the pair instead of starting a sixth of the tail downstream. The far window is
    // the occupancy's constant too; uFarFade scales it for the 竖屏长卷 (#92 review —
    // the tall frame lets the mist reach the road's far end) and binds the identity
    // 1 in landscape, where the multiply by 1.0 is bit-exact.
    float depthFade = smoothstep(0.0, ${TAIL_FADE_IN}, aLength) * (1.0 - smoothstep(${TAIL_FAR_FADE}, 1.0, aLength * uFarFade));
    vAlpha = depthFade * mix(uOpacity, uBeadOpacity, aBead);
    // Outward wavefront reveal during the 15s opening; >= 1.35 passes 1 everywhere.
    vAlpha *= smoothstep(aLength - 0.16, aLength + 0.03, uRevealFront);
    // Grains inside the giant's limb would sit on the photosphere as specks.
    vAlpha *= smoothstep(${(PHYSICS.MIRA_A.radius * 1.0).toFixed(3)}, ${(PHYSICS.MIRA_A.radius * 1.5).toFixed(3)}, distA);

    vec4 mvPosition = modelViewMatrix * vec4(pos, 1.0);
    gl_Position = projectionMatrix * mvPosition;

    // Size attenuation: bigger near the root, smaller at tail end
    float sizeFactor = (1.0 - aLength * 0.7) * aSize * uParticleSize;
    gl_PointSize = sizeFactor * (200.0 / -mvPosition.z) * mix(1.0, ${TAIL_BEAD_SIZE.toFixed(3)}, aBead);
  }
`;

export const TailFragmentShader = `
  uniform vec3 uColorNear;
  uniform vec3 uColorMid;
  uniform vec3 uColorFar;
  uniform vec3 uColorGold;   // pearl gold — local to Mira A's full light
  uniform vec3 uColorCool;   // white-dwarf blue — local to Mira B's pool
  uniform float uShadowFloor;
  uniform float uSkyGain;
  uniform float uSkyWarmth;
  uniform float uSparkle;     // tonight's sparkle (dailySparkle): how hard the beads shine
  uniform vec3 uColorBeadCool;
  uniform vec3 uColorBeadGold;
  uniform float uTime;
  uniform float uSkyPhase;

  varying float vLength;
  varying float vSeed;
  varying float vAlpha;
  varying float vLight;
  varying float vLightA;
  varying float vLightB;
  varying float vBead;
  varying float vWakeGlow;

  void main() {
    // Circular particle
    float dist = length(gl_PointCoord - vec2(0.5));
    if (dist > 0.5) discard;

    float circle = exp(-dist * dist * 24.0) * (1.0 - smoothstep(0.3, 0.5, dist));

    // Color gradient: pearl right at the star, quickly into violet, then blue. The
    // warm segment is a shoulder hugging the star, not a band — in screen space the
    // first sixth of the tail already spans much of the frame, and anything longer
    // turns the visible river's middle into warm gray.
    vec3 color;
    if (vLength < 0.16) {
      color = mix(uColorNear, uColorMid, vLength / 0.16);
    } else {
      color = mix(uColorMid, uColorFar, (vLength - 0.16) / 0.84);
    }

    // Subtle per-particle brightness variation
    float brightness = 0.85 + 0.15 * sin(vSeed * 6.2831);
    color *= brightness;

    // Lit near the stars, falling into structured (not black) shadow down the tail.
    // Mirrors riverBrightness in src/lib/riverLighting.ts.
    float level = uShadowFloor + (1.0 - uShadowFloor) * vLight;
    vec3 shadowTint = vec3(0.52, 0.6, 1.05); // shadow cools toward saturated blue-violet
    color *= level * mix(shadowTint, vec3(1.0), vLight);

    // Gold accents stay local to the primary; the companion adds a cool pool of its own.
    color = mix(color, uColorGold, 0.5 * vLightA * vLightA * (0.7 + uSkyWarmth));
    color = mix(color, uColorCool, vLightB * 0.45);

    // Real-time binding: the pulsation bends brightness and warmth, never switches off.
    // Warmth stays a whisper on the points — at the old half-strength it browned the
    // whole visible river whenever tonight's Mira ran dim and red.
    color *= uSkyGain;
    color = mix(color, color * vec3(1.06, 0.96, 0.84), uSkyWarmth * 0.3);

    // Core glow: brighter near center of each particle
    float coreGlow = pow(circle, 1.5) * 0.4;
    color += coreGlow * vec3(1.0, 0.9, 0.8) * level;

    // Pulsation dust shells shed across Mira's 332-day cycles: subtle concentric crests
    // drifting outward along the wake, anchored to tonight's real pulsation phase.
    float shellCrest = 0.88 + 0.22 * pow(0.5 + 0.5 * sin(vLength * 24.0 - uTime * 0.35 - uSkyPhase * 6.2831853), 3.0);
    color *= shellCrest;

    // The beads (dreamlike/epic references): hot grains strung along the river, most of
    // them gold, a third pearl-blue. A tight core in HDR, so the bloom — not the sprite
    // — makes each one a point of light; a slow per-bead twinkle; tonight's sparkle
    // scales them all.
    float grain = exp(-dist * dist * 85.0);
    float twinkle = .65 + .35 * sin(uTime * (1.2 + vSeed * 2.6) + vSeed * 61.0);
    vec3 bead = mix(uColorBeadGold, uColorBeadCool, step(.66, fract(vSeed * 7.31)));
    bead *= ${TAIL_BEAD_HDR.toFixed(3)} * twinkle * uSparkle * (.55 + .45 * vLight);
    // Keep golden grains gleaming down the entire spine and ignite them when swept by the cursor.
    bead *= (.88 + .42 * shellCrest + .95 * vWakeGlow);
    color += vec3(1.15, .86, .48) * vWakeGlow * .65;

    gl_FragColor = mix(vec4(color, vAlpha * circle), vec4(bead, vAlpha * grain), vBead);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

// Factory function to create the shader material
export function createTailMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uOpacity: { value: 0 },
      uMouse: { value: new THREE.Vector2(0, 0) },
      uMouseVel: { value: new THREE.Vector2(0, 0) },
      uMouseInfluence: { value: 0 },
      uTrail: { value: Array.from({ length: WAKE_TRAIL_POINTS }, () => new THREE.Vector3(0, 0, 0)) },
      uRipple: { value: new THREE.Vector4(0, 0, 10, 0) },
      uParticleSize: { value: 1.2 },
      uColorNear: { value: new THREE.Color('#ecc9a0') },
      uColorMid: { value: new THREE.Color('#8c7ce0') },
      uColorFar: { value: new THREE.Color('#5a86d8') },
      uColorGold: { value: new THREE.Color('#ffc470') },
      uColorCool: { value: new THREE.Color('#dbe6ff') },
      uMiraBPos: { value: new THREE.Vector3(0, 0, 0) },
      uReach: { value: new THREE.Vector3(MIRA_A_REACH, MIRA_B_REACH, MIRA_B_GAIN) },
      uFarFade: { value: 1 },
      uBeadOpacity: { value: 0 },
      uRevealFront: { value: 1.5 },
      uSkyPhase: { value: 0 },
      uSparkle: { value: 1 },
      uColorBeadCool: { value: new THREE.Color('#d6e2ff') },
      // Deeper than the river's pearl gold: at bead brightness the tone curve lifts
      // a pale gold to white, and the grain has to land gold.
      uColorBeadGold: { value: new THREE.Color('#ffae52') },
      uMiraAPos: { value: new THREE.Vector3(0, 0, 0) },
      uShadowFloor: { value: RIVER_SHADOW_FLOOR },
      uSkyGain: { value: 1 },
      uSkyWarmth: { value: 0 },
    },
    vertexShader: TailVertexShader,
    fragmentShader: TailFragmentShader,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
}
