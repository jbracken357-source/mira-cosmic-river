// Mira A (Red Giant) Surface Shader
// Ported from mira-demo2/Mira-Demo2/components/MiraSystem.tsx

import * as THREE from 'three';
import {
  SURFACE_DETAIL_FLOOR,
  PULSE_LIGHT_SWING,
  PULSE_CELL_LIFT_DIM,
  PULSE_CELL_LIFT_BRIGHT,
  HIGHLIGHT_KNEE,
  HIGHLIGHT_CEILING,
  MIRA_A_PULSE_AMPLITUDE,
} from '../lib/binaryLighting';

// One decorative pulsation rate for the whole star: the surface radius, the surface colour and
// the atmosphere all breathe together, or the halo detaches from the star. (Shader strings are
// built at module load, so these have to be declared before the shaders that interpolate them.)
// Exported so the parity guard can evaluate the mirrored light curve in
// src/lib/binaryLighting.ts against the GLSL expression below.
export const PULSE_RATE = 0.785; // ~8s cycle

// Mirrors highlightShoulder in src/lib/binaryLighting.ts: linear up to the knee, then
// an exponential approach to the ceiling, so hot patches keep their hue instead of
// clipping to dead white. Shared by Mira A's surface and Mira B's core (MiraB.tsx).
export const HIGHLIGHT_SHOULDER_GLSL = `
  vec3 highlightShoulder(vec3 c) {
    float head = ${HIGHLIGHT_CEILING - HIGHLIGHT_KNEE};
    vec3 over = max(c - ${HIGHLIGHT_KNEE}, 0.0);
    return min(c, vec3(${HIGHLIGHT_KNEE})) + head * (1.0 - exp(-over / head));
  }
`;

// Noise GLSL utility - simplex noise for shader surface variation
export const NOISE_GLSL = `
  vec3 mod289(vec3 x) { return x - floor(x * (1.0 / 289.0)) * 289.0; }
  vec4 mod289(vec4 x) { return x - floor(x * (1.0 / 289.0)) * 289.0; }
  vec4 permute(vec4 x) { return mod289(((x*34.0)+1.0)*x); }
  vec4 taylorInvSqrt(vec4 r) { return 1.79284291400159 - 0.85373472095314 * r; }

  float snoise(vec3 v) {
    const vec2 C = vec2(1.0/6.0, 1.0/3.0);
    const vec4 D = vec4(0.0, 0.5, 1.0, 2.0);

    // First corner
    vec3 i  = floor(v + dot(v, C.yyy));
    vec3 x0 = v - i + dot(i, C.xxx);

    // Other corners
    vec3 g = step(x0.yzx, x0.xyz);
    vec3 l = 1.0 - g;
    vec3 i1 = min(g.xyz, l.zxy);
    vec3 i2 = max(g.xyz, l.zxy);

    vec3 x1 = x0 - i1 + C.xxx;
    vec3 x2 = x0 - i2 + C.yyy;
    vec3 x3 = x0 - D.yyy;

    // Permutations
    i = mod289(i);
    vec4 p = permute(permute(permute(
              i.z + vec4(0.0, i1.z, i2.z, 1.0))
            + i.y + vec4(0.0, i1.y, i2.y, 1.0))
            + i.x + vec4(0.0, i1.x, i2.x, 1.0));

    // Gradients: 7x7 points over a square, mapped onto an octahedron.
    // The ring size 17*17 = 289 is close to a multiple of 49 (49*6 = 294)
    float n_ = 0.142857142857; // 1.0/7.0
    vec3  ns = n_ * D.wyz - D.xzx;

    vec4 j = p - 49.0 * floor(p * ns.z * ns.z);  // mod(p,7*7)

    vec4 x_ = floor(j * ns.z);
    vec4 y_ = floor(j - 7.0 * x_);    // mod(j,N)

    vec4 x = x_ *ns.x + ns.yyyy;
    vec4 y = y_ *ns.x + ns.yyyy;
    vec4 h = 1.0 - abs(x) - abs(y);

    vec4 b0 = vec4(x.xy, y.xy);
    vec4 b1 = vec4(x.zw, y.zw);

    vec4 s0 = floor(b0)*2.0 + 1.0;
    vec4 s1 = floor(b1)*2.0 + 1.0;
    vec4 sh = -step(h, vec4(0.0));

    vec4 a0 = b0.xzyw + s0.xzyw*sh.xxyy;
    vec4 a1 = b1.xzyw + s1.xzyw*sh.zzww;

    vec3 p0 = vec3(a0.xy, h.x);
    vec3 p1 = vec3(a0.zw, h.y);
    vec3 p2 = vec3(a1.xy, h.z);
    vec3 p3 = vec3(a1.zw, h.w);

    // Normalise gradients
    vec4 norm = taylorInvSqrt(vec4(dot(p0,p0), dot(p1,p1), dot(p2,p2), dot(p3,p3)));
    p0 *= norm.x;
    p1 *= norm.y;
    p2 *= norm.z;
    p3 *= norm.w;

    // Mix final noise value
    vec4 m = max(0.6 - vec4(dot(x0,x0), dot(x1,x1), dot(x2,x2), dot(x3,x3)), 0.0);
    m = m * m;
    return 42.0 * dot(m*m, vec4(dot(p0,x0), dot(p1,x1), dot(p2,x2), dot(p3,x3)));
  }
`;

// Mira A Surface Shader with pulsation (332-day period scaled to ~8s visual)
export const MiraA_Shader = {
  uniforms: {
    uTime: { value: 0 },
    uColorCore: { value: new THREE.Color('#1a0500') },
    uColorSurface: { value: new THREE.Color('#0d0200') },
    uTurbulence: { value: 0.3 },
    uNoiseAmp: { value: 0.35 },
    uBrightness: { value: 0.5 },
    uColorShift: { value: 0.5 },
    uSurfaceMap: { value: null },
    uSurfaceReady: { value: 0 },
    uCompanionDir: { value: new THREE.Vector3(1, 0, 0) },
  },
  vertexShader: `
    varying vec2 vUv;
    varying vec3 vNormal;
    varying float vNoise;
    varying vec3 vLocal;
    varying vec3 vViewDirection;
    uniform float uTime;
    uniform float uTurbulence;
    uniform float uNoiseAmp;
    uniform vec3 uCompanionDir;

    ${NOISE_GLSL}

    void main() {
      vUv = uv;
      vLocal = position;
      vViewDirection = -(modelViewMatrix * vec4(position, 1.0)).xyz;
      // View-space normal: the disc shading below has to follow the camera, not the model,
      // or the star reads as a flat patty that only rotates its own sticker.
      vNormal = normalize(normalMatrix * normal);

      // Pulsation: 332-day period scaled to ~8 second visual rhythm
      float pulsePhase = sin(uTime * ${PULSE_RATE}) * 0.5 + 0.5; // ~8s period
      // The noise's own clock, sped up by turbulence — not a viewer-facing time
      // speed (that control is gone, #89); the name keeps them apart.
      float noiseTime = uTime * (0.1 + uTurbulence * 1.5);
      float noiseAmp = uNoiseAmp * (0.8 + pulsePhase * 0.4);

      float lowFreq = snoise(position * (0.5 + uTurbulence * 1.0) + noiseTime);
      float highFreq = snoise(position * (2.0 + uTurbulence * 2.0) - noiseTime * 2.0);

      vNoise = lowFreq * 0.7 + highFreq * 0.3;

      // Radius pulsation. Visible: the viewer has to see the star breathe, so the swing is
      // close to a tenth of the radius rather than a hairline.
      float radiusPulse = 1.0 + ${MIRA_A_PULSE_AMPLITUDE} * sin(uTime * ${PULSE_RATE});
      // Granulation is displacement, not the silhouette: keeping it well under the pulse
      // amplitude leaves a round limb to darken instead of a wobbling potato.
      // 0.22, down from 0.38: at the near pose the old swing bent the limb into lumps.
      vec3 newPos = position * radiusPulse + normal * (vNoise * noiseAmp * 0.22);
      // Subtle gravitational tidal bulge toward Mira B (彼此牵引 in geometry).
      vec3 cDir = normalize(uCompanionDir);
      float tidal = max(0.0, dot(normalize(position), cDir));
      newPos += cDir * (0.045 * tidal * tidal * length(position));

      gl_Position = projectionMatrix * modelViewMatrix * vec4(newPos, 1.0);
    }
  `,
  fragmentShader: `
    varying vec2 vUv;
    varying vec3 vNormal;
    varying float vNoise;
    varying vec3 vLocal;
    varying vec3 vViewDirection;
    uniform vec3 uColorCore;
    uniform vec3 uColorSurface;
    uniform float uTime;
    uniform float uBrightness;
    uniform float uColorShift;
    uniform sampler2D uSurfaceMap;
    uniform float uSurfaceReady;
    uniform vec3 uCompanionDir;

    ${NOISE_GLSL}

    ${HIGHLIGHT_SHOULDER_GLSL}

    void main() {
      float mu = max(dot(normalize(vNormal), normalize(vViewDirection)), 0.0);
      vec3 p = normalize(vLocal);
      // Convection reads as few large cells with fine grain between them — noise an
      // octave higher turns the photosphere into lava-lamp crackle.
      float cells = .5 + .5 * snoise(p * 6. + vec3(uTime * .025, 0., 0.));
      float fine = .5 + .5 * snoise(p * 20. - uTime * .02);
      // Mirrors surfaceDetailStrength in src/lib/binaryLighting.ts: the granulation lives
      // in large-scale patches and calms toward the limb, instead of gritting the whole
      // photosphere at one strength.
      float region = .5 + .5 * snoise(p * 1.6 + vec3(0., uTime * .012, 0.));
      float detailStrength = ${SURFACE_DETAIL_FLOOR} + ${1 - SURFACE_DETAIL_FLOOR} * smoothstep(.3, .75, region) * (.45 + .55 * smoothstep(.05, .5, mu));
      float fineWeight = .25 * detailStrength;
      float procedural = cells * (1. - fineWeight) + fine * fineWeight;
      // Blend to procedural detail at the seam and poles: the generated map is not
      // assumed to be perfectly periodic, and lighting is never baked into it.
      float seam = smoothstep(0., .045, vUv.x) * (1. - smoothstep(.955, 1., vUv.x));
      seam *= smoothstep(0., .07, vUv.y) * (1. - smoothstep(.93, 1., vUv.y));
      vec2 uv = vUv + vec2(sin(vUv.y * 18. + uTime * .07), cos(vUv.x * 17. - uTime * .05)) * .003 * seam;
      // uSurfaceReady ramps 0 to 1 over ENTRY_FADE_MS (#62): the procedural granulation
      // dissolves into the mapped surface instead of switching in one frame. Both
      // endpoints match the old hard switch value for value; sampling the unbound map
      // at weight zero yields defined black that never reaches the mix.
      // Most of the map's weight comes from a blurred read (a coarser mip): the bright
      // cells merge into a few large mottled patches and the dark network softens, which
      // is the difference between a ball of gas and a lava-cracked rock. The sharp read
      // keeps a little grain on top.
      float sharpTexel = texture2D(uSurfaceMap, uv).r;
      float softTexel = texture2D(uSurfaceMap, uv, 2.5).r;
      float mapped = mix(.5, mix(softTexel, sharpTexel, .3), detailStrength);
      // The map's native contrast is crackle; an S-curve through its middle keeps the
      // large light and dark regions and lets the fine network between them fade out.
      mapped = mix(mapped, smoothstep(.22, .78, mapped), .58);
      float density = mix(procedural, mapped, seam * .85 * uSurfaceReady);
      float heat = smoothstep(.22, .62, density);
      vec3 ember = uColorCore * .15 + vec3(.055, .006, .001);
      vec3 amber = mix(uColorSurface, vec3(1., .38, .065), .65);
      vec3 color = mix(ember, amber, heat);
      // Off the sticker orange, toward rust: the strands carry the saturation.
      color *= vec3(.87, .76, .73);
      float strands = 0.;
      float ridge = 0.;
#ifdef MIRA_A_STRANDS
      // Plasma strands: a domain-warped ridge field laid over the convection. Curly
      // filaments of hot gas, the fibrous look of the target art
      // (docs/visual-direction/wayfinder/no-plastic-target-v1.png), instead of one
      // even orange crust with a crack network painted on it.
      vec3 wq = p * 2.4 + vec3(uTime * .015, -uTime * .011, uTime * .008);
      vec3 warp = vec3(snoise(wq), snoise(wq + 7.31), snoise(wq + 13.7));
      vec3 fq = p * 4.2 + warp * 1.1;
      ridge = 1. - abs(snoise(fq));
      float ridgeFine = 1. - abs(snoise(fq * 2.1 + warp * .6 + 3.1));
      strands = pow(ridge, 9.) * .8 + pow(ridgeFine, 12.) * .35;
      // Deep pockets between the strands: the surface keeps real shadow, so the lit
      // gas reads as depth, not as a sticker on a flat orange ball.
      float pocket = smoothstep(.15, .7, .5 + .5 * warp.x) * (1. - heat * .6);
      color *= 1. - .72 * pocket;
      color += vec3(1., .34, .07) * strands * (.25 + .6 * heat) * (1. - .45 * pocket) * smoothstep(0., .35, mu);
#endif
      // The photosphere's light breathes with the same phase as the radius — bright
      // when swollen, dim when shrunk, or the surface reads as a static shell behind
      // a breathing halo (#87). pulsePhase is the radius sine lifted to 0..1; the two
      // curves below are surfacePulseLight and surfacePulseCellLift in
      // src/lib/binaryLighting.ts, run at theta = uTime * PULSE_RATE + pi/2.
      float pulsePhase = sin(uTime * ${PULSE_RATE}) * .5 + .5;
      // The granulation's hot network swells toward maximum and sinks into the ember
      // floor at minimum: the cycle moves the surface itself instead of holding one
      // strength edge to edge.
      float cellLift = mix(${PULSE_CELL_LIFT_DIM}, ${PULSE_CELL_LIFT_BRIGHT}, pulsePhase);
      color += vec3(1.2, .58, .16) * pow(heat, 5.) * cellLift * detailStrength;
      // Limb darkening, and the limb reddens as it darkens: the sight-line grazes cooler,
      // higher gas. A flat-lit disc of bright cells is what read as lava rock; a centre
      // that glows through a deepening rim reads as a ball of gas.
      color *= .2 + .8 * pow(mu, .75);
      color *= mix(vec3(1., .55, .4), vec3(1.), smoothstep(.0, .55, mu));
      // The limb glows: the sight-line grazes the extended, fibrous atmosphere, so the
      // silhouette ends in a thin hot rim of strands that hands off to the corona
      // instead of a cut-out disc edge.
      float rim = pow(1. - mu, 2.6);
      color += vec3(1., .42, .12) * rim * (.35 + .9 * strands + .3 * ridge);
      // Mutual illumination: a subtle icy sapphire tidal blush on the limb facing Mira B.
      float faceCompanion = smoothstep(.18, .94, dot(p, normalize(uCompanionDir)));
      color += vec3(.32, .56, 1.) * faceCompanion * pow(1. - mu, 1.55) * .26;
      float surfaceLight = 1. + ${PULSE_LIGHT_SWING} * (pulsePhase * 2. - 1.);
      color *= surfaceLight * (.68 + .55 * uBrightness);
      color *= mix(vec3(1., .7, .5), vec3(1., 1., .94), uColorShift);
      color = highlightShoulder(color);
      gl_FragColor = vec4(color, 1.0);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }
  `,
};

// Shader materials get their uniforms object by assignment, not by cloning, so every shell
// asks for its own set. Sharing one object between shells would make whichever material was
// written to last decide the glow of both.
export function makeAtmosphereUniforms(overrides: {
  color: THREE.Color | string;
  shellRadius: number;
  /**
   * Radius of the star inside the shell. Omit for a shell with nothing to occlude — a haze in
   * open space — where the glow is then thickest at the centre of the shell rather than
   * building towards a silhouette it does not have.
   */
  coreRadius?: number;
  opacity: number;
  falloff: number;
  pulseAmp?: number;
  /** 0: a smooth halo. 1: the halo breaks into radial filaments (Mira A's corona). */
  fibers?: number;
}): Record<string, { value: unknown }> {
  return {
    uColor: { value: new THREE.Color(overrides.color) },
    uBrightness: { value: 0.5 },
    uTime: { value: 0 },
    uOpacity: { value: overrides.opacity },
    uFalloff: { value: overrides.falloff },
    uShellRadius: { value: overrides.shellRadius },
    uCoreRadius: { value: overrides.coreRadius ?? 0 },
    uPulseAmp: { value: overrides.pulseAmp ?? 0 },
    uFibers: { value: overrides.fibers ?? 0 },
  };
}

// Glow shell shader, shared by Mira A's atmosphere, Mira B's corona and the tail's haze. The
// uniforms come from makeAtmosphereUniforms — there are no defaults here to drift out of step
// with it — and GlowShell renders the geometry.
//
// A single shell cannot be a volume, but it can fake one: every fragment works out which
// sight-line it sits on, and how far along the shell that line passes. The glow is thickest
// right at the star's limb — the longest path through the gas — and dies away exponentially
// out to the shell's edge, so the halo has a wide, soft falloff instead of a rim.
export const Atmosphere_Shader = {
  vertexShader: `
    varying vec3 vViewPos;
    varying vec3 vCentre;
    void main() {
      vec4 mv = modelViewMatrix * vec4(position, 1.0);
      vViewPos = mv.xyz;
      // Every vertex of the shell is the same distance from the shell's centre, so the centre
      // in view space is a constant we can compute here. (modelViewMatrix is vertex-stage only
      // in three.js; using it in the fragment shader fails to compile.)
      vCentre = (modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
      gl_Position = projectionMatrix * mv;
    }
  `,
  fragmentShader: `
    varying vec3 vViewPos;
    varying vec3 vCentre;
    uniform vec3 uColor;
    uniform float uBrightness;
    uniform float uTime;
    uniform float uOpacity;
    uniform float uFalloff;
    uniform float uShellRadius;
    uniform float uCoreRadius;
    uniform float uPulseAmp;
    uniform float uFibers;

    // Value noise on a circle: period cells around the full turn, so the seam where
    // atan wraps from pi to -pi never shows as a line in the corona.
    float hash1(float n) { return fract(sin(n * 127.1) * 43758.5453); }
    float ringNoise(float x, float period) {
      float i = floor(x);
      float f = fract(x);
      float a = hash1(mod(i, period));
      float b = hash1(mod(i + 1., period));
      return mix(a, b, f * f * (3. - 2. * f));
    }

    void main() {
      vec3 dir = normalize(vViewPos);

      // Impact parameter: how far this sight-line passes from the star's centre.
      float b = length(vCentre - dot(vCentre, dir) * dir);

      // The limb breathes with the star it wraps.
      float pulse = sin(uTime * ${PULSE_RATE}) * 0.5 + 0.5;
      float core = uCoreRadius * (1.0 + uPulseAmp * (pulse * 2.0 - 1.0));

      // Thickness of the shell along this line of sight, 0 at the shell's own edge and 1 right
      // at the limb, then faded so the shell's outline never shows as an edge. That gradient —
      // over more than the star's own radius — is the whole volume effect.
      float inner = clamp(core / uShellRadius, 0.0, 1.0);
      float span = max(1.0 - inner, 0.001);
      float across = clamp((b / uShellRadius - inner) / span, 0.0, 1.0);
      // Faded to nothing over its own outer third: an exponential that is simply cut off at the
      // shell radius leaves a visible circle in the sky, which is how a volume starts to look
      // like a stack of discs again.
      float glow = exp(-uFalloff * across) * (1.0 - smoothstep(0.68, 1.0, across));

      // Filaments (uFibers): curling magnetic plasma prominences and swept-back solar
      // wind arches, replacing uniform radial ticks with living chromosphere loops.
      if (uFibers > 0.0) {
        vec3 toLine = dir * dot(vCentre, dir) - vCentre;
        float angle = atan(toLine.y, toLine.x);
        float turn = angle / 6.2831853 + 0.5;
        // Domain-warped curling lean so prominence arcs bend tangentially as they rise.
        float swirl = (ringNoise(turn * 17.0 - uTime * 0.04, 17.0) - 0.5) * 0.45 * across;
        float lean = across * 2.1 + swirl * 6.0 + uTime * 0.035;
        float arch = ringNoise(turn * 23.0 + sin(across * 4.5 + uTime * 0.25) * 0.9, 23.0);
        float coarse = ringNoise(turn * 47.0 + lean, 47.0);
        float fine = ringNoise(turn * 113.0 - lean * 1.6, 113.0);
        float loops = smoothstep(0.25, 0.95, arch * 0.45 + coarse * 0.35 + fine * 0.25);
        // Gentle wakeward sweep: corona stretches softly toward the left (-x) tail side.
        float sweep = 1.0 + 0.28 * smoothstep(0.25, -0.85, cos(angle));
        glow *= mix(1.0, (0.48 + 1.32 * loops) * sweep, uFibers);
      }

      // Slow, cheap wobble so the halo is not a perfect surface of revolution.
      float ripple = 1.0 + 0.07 * sin(dir.y * 9.0 + uTime * 0.7) * sin(dir.x * 7.0 - uTime * 0.5);

      // Still a halo at the dimmest end of the real cycle — the star must stay findable — but
      // unmistakably larger and brighter at maximum. Intensity breath is Mira A's 8s cycle;
      // a small (or zero) uPulseAmp only moves the limb.
      float clock = 0.38 + 0.62 * uBrightness;
      float breath = mix(1.0, 0.7 + 0.5 * pulse, step(${MIRA_A_PULSE_AMPLITUDE} * 0.5, uPulseAmp));
      float intensity = glow * ripple * clock * breath;

      gl_FragColor = vec4(uColor, intensity * uOpacity);
    }
  `,
};
