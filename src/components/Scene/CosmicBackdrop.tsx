import { useEffect, useMemo } from 'react';
import * as THREE from 'three';

// Deep-sky Milky Way & cosmic dust dome (radius 185, BackSide).
// Replaces dead flat black void with an obsidian-to-midnight-sapphire galactic plane,
// dark dust rifts, and faint distant star clouds so orbiting in any direction feels infinite.
const vertexShader = `
  varying vec3 vDir;
  void main() {
    vDir = normalize(position);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const fragmentShader = `
  varying vec3 vDir;

  float hash13(vec3 p3) {
    p3 = fract(p3 * 0.1031);
    p3 += dot(p3, p3.zyx + 31.32);
    return fract((p3.x + p3.y) * p3.z);
  }

  float vnoise3(vec3 p) {
    vec3 i = floor(p);
    vec3 f = fract(p);
    vec3 u = f * f * (3.0 - 2.0 * f);
    float n000 = hash13(i + vec3(0.0, 0.0, 0.0));
    float n100 = hash13(i + vec3(1.0, 0.0, 0.0));
    float n010 = hash13(i + vec3(0.0, 1.0, 0.0));
    float n110 = hash13(i + vec3(1.0, 1.0, 0.0));
    float n001 = hash13(i + vec3(0.0, 0.0, 1.0));
    float n101 = hash13(i + vec3(1.0, 0.0, 1.0));
    float n011 = hash13(i + vec3(0.0, 1.0, 1.0));
    float n111 = hash13(i + vec3(1.0, 1.0, 1.0));
    float nx00 = mix(n000, n100, u.x);
    float nx10 = mix(n010, n110, u.x);
    float nx01 = mix(n001, n101, u.x);
    float nx11 = mix(n011, n111, u.x);
    return mix(mix(nx00, nx10, u.y), mix(nx01, nx11, u.y), u.z);
  }

  float fbm3(vec3 p) {
    float s = 0.0;
    float a = 0.52;
    for (int i = 0; i < 4; i++) {
      s += a * vnoise3(p);
      p = p * 2.08 + vec3(13.1, 7.7, 19.3);
      a *= 0.48;
    }
    return s;
  }

  void main() {
    vec3 d = normalize(vDir);

    // Tilted galactic equator running diagonally across the cosmos.
    vec3 galAxis = normalize(vec3(0.32, 0.88, -0.35));
    float lat = dot(d, galAxis);
    float band = exp(-lat * lat * 7.5);
    float broadHalo = exp(-lat * lat * 1.9);

    float cloud = fbm3(d * 3.4 + vec3(1.2, -0.8, 2.5));
    float fineCloud = fbm3(d * 7.5 + cloud * 1.4);
    // Dark galactic dust rift carving a delicate lane along the Milky Way core.
    float rift = smoothstep(0.46, 0.78, fbm3(d * 5.8 + vec3(4.1, 2.3, -1.7))) * exp(-lat * lat * 26.0);

    vec3 obsidian = vec3(0.0008, 0.0007, 0.0024);
    vec3 indigoNebula = vec3(0.0062, 0.0095, 0.028);
    vec3 violetDust = vec3(0.011, 0.0075, 0.024);
    vec3 warmCore = vec3(0.014, 0.009, 0.009);

    vec3 col = obsidian;
    col += indigoNebula * broadHalo * (0.35 + 0.65 * cloud);
    col += violetDust * band * smoothstep(0.28, 0.85, fineCloud) * 0.9;
    // Faint warm golden glow toward one distant galactic horizon.
    float coreDir = pow(max(0.0, dot(d, normalize(vec3(-0.72, -0.18, -0.67)))), 3.0);
    col += warmCore * band * coreDir * (0.5 + 0.5 * cloud);
    col *= (1.0 - 0.65 * rift);

    gl_FragColor = vec4(col, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

export default function CosmicBackdrop() {
  const geometry = useMemo(() => new THREE.SphereGeometry(185, 32, 24), []);
  const material = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader,
        fragmentShader,
        side: THREE.BackSide,
        depthWrite: false,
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
      renderOrder={-5}
    />
  );
}
