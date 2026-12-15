import { useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { useReducedMotion } from 'framer-motion';
import * as THREE from 'three';
import { DRAG_NOT_CLICK_PX } from '../../constants';
import { ambientSpace } from '../../hooks';
import { captureMode } from '../../lib/captureMode';
import { WAKE_TRAIL_POINTS, pointerWake, resetPointerWake } from '../../lib/pointerWake';

// Interactive 3D pointer stardust wake, shedding sparks, and expanding gravitational
// click ripple. Projects the cursor into world space at the river's focal depth,
// feeds the 6-point NDC wake trajectory to RiverVeil and MiraTail, and renders a
// luminous golden-sapphire silk trail that curls away into the cosmic wind.
const RIBBON_POINTS = 32;
const SPARK_COUNT = 160;

const ribbonVertexShader = `
  attribute vec3 aTangent;
  attribute float aSide;
  attribute float aLife;
  varying vec2 vUv;
  varying float vLife;

  void main() {
    vUv = uv;
    vLife = aLife;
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
  varying vec2 vUv;
  varying float vLife;

  void main() {
    if (vLife <= 0.005) discard;
    float t = vUv.x; // 0 = cursor head -> 1 = fading tail
    float y = (vUv.y - 0.5) * 2.0;

    // Silky double-braid wake curling behind the cursor.
    float wave = sin(t * 14.0 - uTime * 3.8) * 0.24 * t;
    float core = exp(-pow((y - wave) * 3.4, 2.0));
    float aura = exp(-y * y * 1.4) * 0.35;
    float headFade = smoothstep(0.0, 0.06, t) * (1.0 - smoothstep(0.45, 1.0, t));
    float sideFade = 1.0 - smoothstep(0.65, 1.0, abs(y));

    vec3 headGold = vec3(1.45, 1.08, 0.54);
    vec3 tailSapphire = vec3(0.58, 0.80, 1.35);
    vec3 col = mix(headGold, tailSapphire, smoothstep(0.08, 0.78, t));
    col = mix(col, vec3(1.5, 1.42, 1.28), core * (1.0 - t) * 0.55);

    float alpha = clamp((core * 0.82 + aura) * headFade * sideFade * vLife * 0.78, 0.0, 0.92);
    gl_FragColor = vec4(col, alpha);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

const sparkVertexShader = `
  attribute float aLife;
  attribute float aSize;
  attribute float aSeed;
  varying float vLife;
  varying float vSeed;

  void main() {
    vLife = aLife;
    vSeed = aSeed;
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mv;
    float px = aSize * (220.0 / max(-mv.z, 1.0)) * (0.45 + 0.75 * vLife);
    gl_PointSize = clamp(px, 0.0, 18.0);
  }
`;

const sparkFragmentShader = `
  uniform float uTime;
  varying float vLife;
  varying float vSeed;

  void main() {
    if (vLife <= 0.005) discard;
    vec2 p = gl_PointCoord - vec2(0.5);
    float d = length(p);
    if (d > 0.5) discard;

    float core = exp(-d * d * 48.0);
    float halo = exp(-d * d * 12.0) * 0.42;
    float glint = (exp(-abs(p.y) * 52.0) * exp(-abs(p.x) * 8.0)
                 + exp(-abs(p.x) * 52.0) * exp(-abs(p.y) * 8.0)) * 0.45 * step(0.65, vSeed);
    float twinkle = 0.65 + 0.35 * sin(uTime * (4.0 + vSeed * 5.0) + vSeed * 41.0);

    vec3 gold = vec3(1.55, 1.06, 0.48);
    vec3 ice = vec3(0.75, 0.92, 1.50);
    vec3 col = mix(gold, ice, step(0.58, vSeed));
    float alpha = clamp((core + halo + glint) * (1.0 - smoothstep(0.32, 0.5, d)) * vLife * twinkle, 0.0, 1.0);
    gl_FragColor = vec4(col * (0.9 + 0.65 * core), alpha);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

const rippleVertexShader = `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const rippleFragmentShader = `
  uniform float uAge;
  uniform float uStrength;
  varying vec2 vUv;

  void main() {
    if (uStrength <= 0.005) discard;
    vec2 p = (vUv - 0.5) * 2.0;
    float r = length(p);
    if (r > 1.0) discard;
    float targetR = clamp(uAge * 0.68, 0.02, 0.98);
    float ring1 = exp(-pow((r - targetR) / 0.045, 2.0));
    float ring2 = exp(-pow((r - targetR * 0.72) / 0.032, 2.0)) * 0.55;
    float edgeFade = 1.0 - smoothstep(0.75, 1.0, r);
    vec3 col = mix(vec3(1.35, 0.96, 0.48), vec3(0.65, 0.85, 1.4), r);
    float alpha = (ring1 + ring2) * edgeFade * uStrength * 0.65;
    gl_FragColor = vec4(col, alpha);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

export default function PointerWake() {
  const { camera } = useThree();
  const reduceMotion = Boolean(useReducedMotion());
  const capture = captureMode();
  const enabled = !reduceMotion && !capture.active;

  const ribbonRef = useRef<THREE.Mesh>(null);
  const sparksRef = useRef<THREE.Points>(null);
  const rippleRef = useRef<THREE.Mesh>(null);

  // World-space trail history for the 3D silk wake ribbon (index 0 = newest).
  const worldTrailRef = useRef(
    Array.from({ length: RIBBON_POINTS }, () => ({ pos: new THREE.Vector3(), life: 0 })),
  );
  // Shedding stardust sparks ring buffer (zero per-frame allocations).
  const sparksStateRef = useRef({
    cursor: 0,
    pos: new Float32Array(SPARK_COUNT * 3),
    vel: new Float32Array(SPARK_COUNT * 3),
    life: new Float32Array(SPARK_COUNT),
    size: new Float32Array(SPARK_COUNT),
    seed: new Float32Array(SPARK_COUNT),
  });
  const rippleWorldPosRef = useRef(new THREE.Vector3());
  const clockRef = useRef(0);
  const lastSampleAtRef = useRef(0);
  const prevWorldRef = useRef(new THREE.Vector3());
  const hasPrevWorldRef = useRef(false);
  const rayDirRef = useRef(new THREE.Vector3());
  const planeNormRef = useRef(new THREE.Vector3());
  const planePointRef = useRef(new THREE.Vector3(-2, 0.5, 3));
  const hitPosRef = useRef(new THREE.Vector3());
  const downPosRef = useRef<{ x: number; y: number } | null>(null);

  // Initialize deterministic per-spark seeds once.
  useMemo(() => {
    const st = sparksStateRef.current;
    for (let i = 0; i < SPARK_COUNT; i++) {
      st.seed[i] = ((i * 2654435761) >>> 0) / 4294967296;
      st.size[i] = 0.45 + 0.95 * st.seed[i];
    }
  }, []);

  const ribbonGeometry = useMemo(() => {
    const geo = new THREE.PlaneGeometry(1, 1, RIBBON_POINTS - 1, 1);
    const count = geo.attributes.position.count;
    geo.setAttribute('aTangent', new THREE.BufferAttribute(new Float32Array(count * 3), 3));
    geo.setAttribute('aSide', new THREE.BufferAttribute(new Float32Array(count), 1));
    geo.setAttribute('aLife', new THREE.BufferAttribute(new Float32Array(count), 1));
    return geo;
  }, []);

  const ribbonMaterial = useMemo(
    () =>
      new THREE.ShaderMaterial({
        uniforms: { uTime: { value: 0 } },
        vertexShader: ribbonVertexShader,
        fragmentShader: ribbonFragmentShader,
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
      }),
    [],
  );

  const sparkGeometry = useMemo(() => {
    const st = sparksStateRef.current;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(st.pos, 3));
    geo.setAttribute('aLife', new THREE.BufferAttribute(st.life, 1));
    geo.setAttribute('aSize', new THREE.BufferAttribute(st.size, 1));
    geo.setAttribute('aSeed', new THREE.BufferAttribute(st.seed, 1));
    return geo;
  }, []);

  const sparkMaterial = useMemo(
    () =>
      new THREE.ShaderMaterial({
        uniforms: { uTime: { value: 0 } },
        vertexShader: sparkVertexShader,
        fragmentShader: sparkFragmentShader,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
    [],
  );

  const rippleGeometry = useMemo(() => new THREE.PlaneGeometry(9.5, 9.5), []);
  const rippleMaterial = useMemo(
    () =>
      new THREE.ShaderMaterial({
        uniforms: {
          uAge: { value: 10 },
          uStrength: { value: 0 },
        },
        vertexShader: rippleVertexShader,
        fragmentShader: rippleFragmentShader,
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
      }),
    [],
  );

  useEffect(() => () => { ribbonGeometry.dispose(); }, [ribbonGeometry]);
  useEffect(() => () => { ribbonMaterial.dispose(); }, [ribbonMaterial]);
  useEffect(() => () => { sparkGeometry.dispose(); }, [sparkGeometry]);
  useEffect(() => () => { sparkMaterial.dispose(); }, [sparkMaterial]);
  useEffect(() => () => { rippleGeometry.dispose(); }, [rippleGeometry]);
  useEffect(() => () => { rippleMaterial.dispose(); }, [rippleMaterial]);

  // Project an NDC coordinate onto a plane facing the camera through the scene center.
  const projectNdcToWorld = (nx: number, ny: number, out: THREE.Vector3): boolean => {
    rayDirRef.current.set(nx, ny, 0.5).unproject(camera).sub(camera.position).normalize();
    camera.getWorldDirection(planeNormRef.current);
    const denom = rayDirRef.current.dot(planeNormRef.current);
    if (Math.abs(denom) < 1e-4) return false;
    const t = planePointRef.current.clone().sub(camera.position).dot(planeNormRef.current) / denom;
    if (t <= 1) return false;
    out.copy(camera.position).addScaledVector(rayDirRef.current, t);
    return true;
  };

  useEffect(() => {
    if (!enabled) {
      resetPointerWake();
      return;
    }

    const onPointerMove = (e: PointerEvent) => {
      const nx = (e.clientX / window.innerWidth) * 2 - 1;
      const ny = -(e.clientY / window.innerHeight) * 2 + 1;
      const vx = THREE.MathUtils.clamp((nx - pointerWake.ndcX) * 16, -2.0, 2.0);
      const vy = THREE.MathUtils.clamp((ny - pointerWake.ndcY) * 16, -2.0, 2.0);
      const speed = Math.hypot(vx, vy);

      pointerWake.ndcX = nx;
      pointerWake.ndcY = ny;
      pointerWake.velX = vx;
      pointerWake.velY = vy;
      pointerWake.activity = Math.min(1.4, pointerWake.activity + Math.min(0.65, speed * 0.45 + 0.14));

      // Shift the 6-point NDC wake trajectory whenever the cursor advances.
      const now = performance.now();
      if (now - lastSampleAtRef.current > 28 && speed > 0.04) {
        lastSampleAtRef.current = now;
        for (let i = WAKE_TRAIL_POINTS - 1; i > 0; i--) {
          pointerWake.trailX[i] = pointerWake.trailX[i - 1];
          pointerWake.trailY[i] = pointerWake.trailY[i - 1];
          pointerWake.trailStrength[i] = pointerWake.trailStrength[i - 1] * 0.88;
        }
        pointerWake.trailX[0] = nx;
        pointerWake.trailY[0] = ny;
        pointerWake.trailStrength[0] = Math.min(1.25, 0.5 + speed * 0.5);
      }

      // Project into 3D world space for the luminous silk wake & shedding sparks.
      if (projectNdcToWorld(nx, ny, hitPosRef.current)) {
        const trail = worldTrailRef.current;
        for (let i = RIBBON_POINTS - 1; i > 0; i--) {
          trail[i].pos.copy(trail[i - 1].pos);
          trail[i].life = trail[i - 1].life;
        }
        trail[0].pos.copy(hitPosRef.current);
        trail[0].life = Math.min(1.0, 0.45 + speed * 0.55);

        // Shed shimmering golden-sapphire sparks tangentially off fast cursor sweeps.
        if (hasPrevWorldRef.current && speed > 0.08) {
          const st = sparksStateRef.current;
          const burst = Math.min(4, Math.ceil(speed * 2.2));
          const moveDir = hitPosRef.current.clone().sub(prevWorldRef.current);
          for (let b = 0; b < burst; b++) {
            const idx = st.cursor;
            st.cursor = (st.cursor + 1) % SPARK_COUNT;
            const s = st.seed[idx];
            const ang = s * Math.PI * 2 + now * 0.01;
            const spread = 0.25 + 0.55 * ((s * 7.3) % 1);
            st.pos[idx * 3] = hitPosRef.current.x + Math.cos(ang) * 0.14;
            st.pos[idx * 3 + 1] = hitPosRef.current.y + Math.sin(ang) * 0.14;
            st.pos[idx * 3 + 2] = hitPosRef.current.z + (s - 0.5) * 0.2;
            st.vel[idx * 3] = moveDir.x * 1.4 + Math.cos(ang) * spread - 0.35;
            st.vel[idx * 3 + 1] = moveDir.y * 1.4 + Math.sin(ang) * spread;
            st.vel[idx * 3 + 2] = moveDir.z * 1.4 + (s - 0.5) * 0.4;
            st.life[idx] = 0.85 + 0.35 * ((s * 3.1) % 1);
          }
        }
        prevWorldRef.current.copy(hitPosRef.current);
        hasPrevWorldRef.current = true;
      }

      // Gentle crystalline starlight chime when sweeping through the cosmic river.
      if (nx < 0.3 && speed > 0.24) {
        ambientSpace.chime(nx, ny);
      }
    };

    const onPointerDown = (e: PointerEvent) => {
      if (!(e.target instanceof HTMLCanvasElement)) return;
      downPosRef.current = { x: e.clientX, y: e.clientY };
    };

    const onPointerUp = (e: PointerEvent) => {
      if (!downPosRef.current || !(e.target instanceof HTMLCanvasElement)) return;
      const dist = Math.hypot(e.clientX - downPosRef.current.x, e.clientY - downPosRef.current.y);
      downPosRef.current = null;
      if (dist > DRAG_NOT_CLICK_PX) return;

      const nx = (e.clientX / window.innerWidth) * 2 - 1;
      const ny = -(e.clientY / window.innerHeight) * 2 + 1;
      pointerWake.rippleX = nx;
      pointerWake.rippleY = ny;
      pointerWake.rippleAge = 0;
      pointerWake.rippleStrength = 1.0;

      if (projectNdcToWorld(nx, ny, hitPosRef.current)) {
        rippleWorldPosRef.current.copy(hitPosRef.current);
      }
      ambientSpace.chime(nx, ny);
    };

    window.addEventListener('pointermove', onPointerMove, { passive: true });
    window.addEventListener('pointerdown', onPointerDown, { passive: true });
    window.addEventListener('pointerup', onPointerUp, { passive: true });
    return () => {
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointerup', onPointerUp);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, camera]);

  useFrame((_, delta) => {
    if (!enabled) return;
    const dt = Math.min(delta, 0.05);
    clockRef.current += dt;

    // Decay pointer wake velocity, multi-point trail strengths, and click ripple.
    pointerWake.velX *= Math.exp(-dt * 5.2);
    pointerWake.velY *= Math.exp(-dt * 5.2);
    pointerWake.activity *= Math.exp(-dt * 1.9);
    for (let i = 0; i < WAKE_TRAIL_POINTS; i++) {
      pointerWake.trailStrength[i] *= Math.exp(-dt * (1.25 + i * 0.25));
      if (pointerWake.trailStrength[i] < 0.004) pointerWake.trailStrength[i] = 0;
    }
    if (pointerWake.rippleStrength > 0.004) {
      pointerWake.rippleAge += dt;
      pointerWake.rippleStrength *= Math.exp(-dt * 1.45);
    } else {
      pointerWake.rippleStrength = 0;
    }

    // Update 3D silk trail ribbon vertices and curl drift in the cosmic wind.
    const rib = ribbonRef.current;
    if (rib) {
      const trail = worldTrailRef.current;
      const posAttr = rib.geometry.attributes.position as THREE.BufferAttribute;
      const tanAttr = rib.geometry.attributes.aTangent as THREE.BufferAttribute;
      const sideAttr = rib.geometry.attributes.aSide as THREE.BufferAttribute;
      const lifeAttr = rib.geometry.attributes.aLife as THREE.BufferAttribute;
      const uvAttr = rib.geometry.attributes.uv as THREE.BufferAttribute;

      for (let i = 0; i < RIBBON_POINTS; i++) {
        trail[i].life = Math.max(0, trail[i].life - dt * 0.92);
        // Gentle tail-ward drift so the cursor wake dissolves into the cosmic current.
        trail[i].pos.x -= dt * 0.32 * (i / RIBBON_POINTS);
        trail[i].pos.y += Math.sin(clockRef.current * 2.2 + i * 0.4) * dt * 0.14;
      }

      // One-pass Laplacian smoothing so even rapid cursor flicks draw silky organic curves.
      for (let i = 1; i < RIBBON_POINTS - 1; i++) {
        if (trail[i].life > 0.01 && trail[i - 1].life > 0.01 && trail[i + 1].life > 0.01) {
          trail[i].pos.x = trail[i].pos.x * 0.5 + (trail[i - 1].pos.x + trail[i + 1].pos.x) * 0.25;
          trail[i].pos.y = trail[i].pos.y * 0.5 + (trail[i - 1].pos.y + trail[i + 1].pos.y) * 0.25;
          trail[i].pos.z = trail[i].pos.z * 0.5 + (trail[i - 1].pos.z + trail[i + 1].pos.z) * 0.25;
        }
      }

      const count = posAttr.count;
      for (let i = 0; i < count; i++) {
        const seg = Math.min(RIBBON_POINTS - 1, Math.round(uvAttr.getX(i) * (RIBBON_POINTS - 1)));
        const ySign = uvAttr.getY(i) - 0.5;
        const p = trail[seg].pos;
        const prev = trail[Math.max(0, seg - 1)].pos;
        const next = trail[Math.min(RIBBON_POINTS - 1, seg + 1)].pos;
        let tx = next.x - prev.x;
        let ty = next.y - prev.y;
        let tz = next.z - prev.z;
        const tLen = Math.hypot(tx, ty, tz);
        if (tLen > 1e-4) {
          tx /= tLen;
          ty /= tLen;
          tz /= tLen;
        } else {
          tx = -1;
          ty = 0;
          tz = 0;
        }
        const frac = seg / (RIBBON_POINTS - 1);
        const width = (0.28 + 0.85 * frac) * trail[seg].life;
        posAttr.setXYZ(i, p.x, p.y, p.z);
        tanAttr.setXYZ(i, tx, ty, tz);
        sideAttr.setX(i, ySign * width);
        lifeAttr.setX(i, trail[seg].life);
      }
      posAttr.needsUpdate = true;
      tanAttr.needsUpdate = true;
      sideAttr.needsUpdate = true;
      lifeAttr.needsUpdate = true;
      (rib.material as THREE.ShaderMaterial).uniforms.uTime.value = clockRef.current;
    }

    // Update shedding stardust sparks.
    const pts = sparksRef.current;
    if (pts) {
      const st = sparksStateRef.current;
      let anyAlive = false;
      for (let i = 0; i < SPARK_COUNT; i++) {
        if (st.life[i] <= 0) continue;
        anyAlive = true;
        st.life[i] = Math.max(0, st.life[i] - dt * 0.68);
        const drag = Math.exp(-dt * 2.2);
        st.vel[i * 3] = st.vel[i * 3] * drag - dt * 0.45; // gentle wind drift along river
        st.vel[i * 3 + 1] *= drag;
        st.vel[i * 3 + 2] *= drag;
        st.pos[i * 3] += st.vel[i * 3] * dt;
        st.pos[i * 3 + 1] += st.vel[i * 3 + 1] * dt;
        st.pos[i * 3 + 2] += st.vel[i * 3 + 2] * dt;
      }
      if (anyAlive) {
        (pts.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
        (pts.geometry.attributes.aLife as THREE.BufferAttribute).needsUpdate = true;
      }
      (pts.material as THREE.ShaderMaterial).uniforms.uTime.value = clockRef.current;
    }

    // Update expanding gravitational click ripple quad.
    const rip = rippleRef.current;
    if (rip) {
      rip.position.copy(rippleWorldPosRef.current);
      rip.quaternion.copy(camera.quaternion);
      const rMat = rip.material as THREE.ShaderMaterial;
      rMat.uniforms.uAge.value = pointerWake.rippleAge;
      rMat.uniforms.uStrength.value = pointerWake.rippleStrength;
    }
  });

  if (!enabled) return null;

  return (
    <group>
      <mesh ref={ribbonRef} geometry={ribbonGeometry} material={ribbonMaterial} frustumCulled={false} raycast={() => {}} renderOrder={4} />
      <points ref={sparksRef} geometry={sparkGeometry} material={sparkMaterial} frustumCulled={false} raycast={() => {}} renderOrder={5} />
      <mesh ref={rippleRef} geometry={rippleGeometry} material={rippleMaterial} frustumCulled={false} raycast={() => {}} renderOrder={4} />
    </group>
  );
}
