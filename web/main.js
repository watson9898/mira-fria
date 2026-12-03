// Mira Fria — tiro de precisão numa cidade 3D (three.js r187).
import * as THREE from 'three';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';

const APP_VERSION = '0.3';
const MOBILE = matchMedia('(pointer: coarse)').matches;
const V3 = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
const $ = (id) => document.getElementById(id);
function mulberry(seed) { return () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
let R = mulberry(7);
const rr = (a, b) => a + R() * (b - a);
const pick = (arr) => arr[Math.floor(R() * arr.length)];

/* ================= renderer ================= */
const canvas = $('c');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
const PR_MAX = Math.min(devicePixelRatio, MOBILE ? 1.5 : 1.75);
let pixelRatio = PR_MAX;
renderer.setPixelRatio(pixelRatio);
renderer.setSize(innerWidth, innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 0.92;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;

const scene = new THREE.Scene();
const BASE_FOV = 58, SCOPE_FOV = 32;
const camera = new THREE.PerspectiveCamera(BASE_FOV, innerWidth / innerHeight, 0.05, 4000);
camera.rotation.order = 'YXZ';
scene.add(camera);
const composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(innerWidth, innerHeight, { type: THREE.HalfFloatType, samples: MOBILE ? 2 : 4 }));
composer.addPass(new RenderPass(scene, camera));
// sombreamento de contato (cantos, pés, sob os carros) — só no PC
const gtao = MOBILE ? null : new GTAOPass(scene, camera, innerWidth, innerHeight);
if (gtao) { gtao.updateGtaoMaterial({ radius: 1.2, distanceExponent: 1.5, thickness: 2, scale: 1.2, samples: 12 }); gtao.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 6, rings: 2, samples: 12 }); gtao.blendIntensity = 0.85; composer.addPass(gtao); }
composer.addPass(new UnrealBloomPass(new THREE.Vector2(innerWidth / 2, innerHeight / 2), 0.18, 0.5, 0.9));
composer.addPass(new OutputPass());
// correção de cor de cinema: contraste, sombras frias, luz quente, vinheta e grão leve
const grade = new ShaderPass({
  uniforms: { tDiffuse: { value: null }, uTime: { value: 0 }, uVig: { value: 0.35 } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: `uniform sampler2D tDiffuse; uniform float uTime, uVig; varying vec2 vUv;
    float h(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233)) + uTime) * 43758.5453); }
    void main(){
      vec3 c = texture2D(tDiffuse, vUv).rgb;
      float l = dot(c, vec3(0.299, 0.587, 0.114));
      c = mix(vec3(l), c, 1.08);
      c = c * c * (3.0 - 2.0 * c) * 0.25 + c * 0.75;
      c += vec3(-0.012, 0.0, 0.016) * (1.0 - l) + vec3(0.02, 0.008, -0.012) * l;
      vec2 d = vUv - 0.5; c *= 1.0 - uVig * dot(d, d) * 1.6;
      c += (h(vUv * 731.0) - 0.5) * 0.018;
      gl_FragColor = vec4(clamp(c, 0.0, 1.0), 1.0);
    }`,
});
composer.addPass(grade);

/* ================= materiais (texturas Poly Haven, CC0) ================= */
const manager = new THREE.LoadingManager();
const tl = new THREE.TextureLoader(manager);
const aniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());
const texCache = {};
function tex(name, srgb = false) {
  if (texCache[name]) return texCache[name];
  const t = tl.load('assets/' + name);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = aniso;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  return (texCache[name] = t);
}
function pbr(base, extra = {}, hasColor = true) {
  const arm = tex(base + '_arm.jpg');
  return new THREE.MeshStandardMaterial(Object.assign({
    map: hasColor ? tex(base + '_cor.jpg', true) : null, normalMap: tex(base + '_normal.jpg'),
    aoMap: arm, roughnessMap: arm, metalnessMap: arm, metalness: 1,
  }, extra));
}
// fachada com janelas desenhadas no shader (vidro liso, caixilho, algumas acesas)
function facade(base, color) {
  const m = pbr(base, { color });
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aTop; attribute float aSeed; varying vec3 vWP; varying vec3 vWN; varying float vTop; varying float vSeed;')
      .replace('#include <fog_vertex>', '#include <fog_vertex>\nvWP = (modelMatrix * vec4(transformed, 1.0)).xyz; vWN = normalize(mat3(modelMatrix) * objectNormal); vTop = aTop; vSeed = aSeed;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWP; varying vec3 vWN; varying float vTop; varying float vSeed; float gWin = 0.0; float gH = 0.0;')
      .replace('#include <color_fragment>', `#include <color_fragment>
        {
          float side = 1.0 - step(0.5, abs(vWN.y));
          vec2 fc = abs(vWN.x) > 0.5 ? vec2(vWP.z, vWP.y) : vec2(vWP.x, vWP.y);
          vec2 cs = vec2(3.0 + fract(vSeed * 3.7) * 0.8, 3.3);
          vec2 id = floor(fc / cs); vec2 f = fract(fc / cs);
          gH = fract(sin(dot(id, vec2(12.9898, 78.233)) + vSeed * 91.7) * 43758.5453);
          float band = side * step(3.6, vWP.y) * step(vWP.y, vTop - 1.1);
          float w = smoothstep(0.17, 0.19, f.x) * smoothstep(0.83, 0.81, f.x) * smoothstep(0.26, 0.28, f.y) * smoothstep(0.88, 0.86, f.y);
          float fr = smoothstep(0.13, 0.15, f.x) * smoothstep(0.87, 0.85, f.x) * smoothstep(0.22, 0.24, f.y) * smoothstep(0.92, 0.9, f.y);
          gWin = w * band;
          diffuseColor.rgb *= 1.0 - 0.45 * fr * (1.0 - w) * band;
          // faixa de laje entre andares, base escura e sujeira escorrida perto do chão
          float slab = side * smoothstep(0.06, 0.03, f.y) * step(3.4, vWP.y) * step(vWP.y, vTop - 0.9);
          diffuseColor.rgb *= 1.0 - 0.28 * slab;
          diffuseColor.rgb *= mix(0.62, 1.0, smoothstep(0.6, 0.9, vWP.y));
          diffuseColor.rgb *= 1.0 - 0.16 * side * smoothstep(5.0, 0.0, vWP.y) * (0.6 + 0.4 * sin(fc.x * 3.1));
          diffuseColor.rgb *= 1.0 - 0.12 * side * smoothstep(vTop - 3.0, vTop - 0.9, vWP.y);
          vec3 glass = mix(vec3(0.03, 0.04, 0.05), vec3(0.13, 0.14, 0.15), gH * gH);
          // vidro com cortina/persiana em algumas e sombra do recuo (borda de cima e lateral)
          float curtain = step(0.55, fract(gH * 7.3)) * smoothstep(0.55, 0.6, f.y + fract(gH * 3.1) * 0.3);
          glass = mix(glass, vec3(0.32, 0.29, 0.24) * (0.7 + 0.3 * fract(gH * 11.0)), curtain * 0.8);
          float rec = smoothstep(0.80, 0.86, f.y) + smoothstep(0.24, 0.19, f.x) * 0.6;
          glass *= 1.0 - 0.55 * clamp(rec, 0.0, 1.0);
          diffuseColor.rgb = mix(diffuseColor.rgb, glass, gWin);
          float shop = side * step(0.3, vWP.y) * step(vWP.y, 2.9) * step(0.08, fract(fc.x / 6.0)) * step(fract(fc.x / 6.0), 0.92) * step(0.5, fract(vSeed * 13.1));
          gWin = max(gWin, shop);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.05, 0.055, 0.06), shop);
        }`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.05, gWin);')
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor = mix(metalnessFactor, 0.0, gWin);')
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nnormal = normalize(mix(normal, nonPerturbedNormal, gWin));')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += gWin * step(0.975, gH) * vec3(1.0, 0.8, 0.55) * 0.12;');
  };
  return m;
}
const FACADES = [
  facade('concreto', 0xd8d4cc), facade('concreto', 0xa9b1b8), facade('tijolo', 0xffffff), facade('tijolo', 0xc9a48c),
  facade('reboco', 0xe9dcc6), facade('reboco', 0xc8d2d4), facade('reboco', 0xd9b89a), facade('concreto', 0x8f8a84),
];
const M = {
  asphalt: pbr('asfalto', { color: 0xb8b8b8 }),
  pad: pbr('calcada', { color: 0xe0ddd6 }),
  plaza: pbr('praca', { color: 0xf0ece4 }),
  roof: pbr('laje', { color: 0x9c9890 }),
  metal: new THREE.MeshStandardMaterial({ color: 0x9aa1a8, roughness: 0.45, metalness: 0.8 }),
  dark: new THREE.MeshStandardMaterial({ color: 0x2a2d31, roughness: 0.6, metalness: 0.3 }),
  white: new THREE.MeshStandardMaterial({ color: 0xe8e8e2, roughness: 0.7 }),
  water: new THREE.MeshPhysicalMaterial({ color: 0x2c5a66, roughness: 0.04, metalness: 0, transmission: 0, clearcoat: 1 }),
  leaf: new THREE.MeshStandardMaterial({ color: 0x3c5a2e, roughness: 0.9 }),
  bark: new THREE.MeshStandardMaterial({ color: 0x4a3a2c, roughness: 0.95 }),
  gun: new THREE.MeshStandardMaterial({ color: 0x24272b, roughness: 0.38, metalness: 0.9 }),
  polymer: pbr('tecido', { color: 0x4b5240, roughness: 0.8 }, false),
  wood: pbr('madeira', { color: 0x8a6a4a }),
  skin: [0xe0b394, 0xc8957a, 0x9c6a4e, 0x6e4a36, 0xf0c8a8].map((c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.6 })),
  hair: [0x1a1512, 0x3a2a1e, 0x6a4a2a, 0x8a8580, 0xb89a6a].map((c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.85 })),
  shades: new THREE.MeshStandardMaterial({ color: 0x050505, roughness: 0.1, metalness: 0.5 }),
  bullet: new THREE.MeshStandardMaterial({ color: 0xc8874a, roughness: 0.25, metalness: 1 }),
  trail: new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.1, depthWrite: false, blending: THREE.AdditiveBlending }),
  puff: new THREE.MeshBasicMaterial({ color: 0xbdb5a8, transparent: true, opacity: 0.6, depthWrite: false }),
};
const FIRE = new THREE.MeshStandardMaterial({ color: 0xa82418, roughness: 0.45 });
const GLASS = new THREE.MeshPhysicalMaterial({ color: 0x9ab0b8, roughness: 0.05, transparent: true, opacity: 0.35 });
const KIOSK = new THREE.MeshStandardMaterial({ color: 0x1e5a3a, roughness: 0.5 });
const CURB = new THREE.MeshStandardMaterial({ color: 0xb8b4ac, roughness: 0.8 });
const clothCache = {};
const cloth = (c) => clothCache[c] || (clothCache[c] = pbr('tecido', { color: c, roughness: 0.9, metalness: 0 }, false));

/* ================= céu HDR + sol casado com ele ================= */
const sun = new THREE.DirectionalLight(0xfff0dc, 3.0);
sun.castShadow = true;
sun.shadow.mapSize.set(MOBILE ? 1024 : 2048, MOBILE ? 1024 : 2048);
sun.shadow.bias = -0.0005; sun.shadow.normalBias = 0.04;
scene.add(sun, sun.target);
const sunDir = V3(-0.45, 0.7, 0.55).normalize();
scene.fog = new THREE.Fog(0xb8c6d2, 260, 1900);
new HDRLoader(manager).load('assets/ceu_2k.hdr', (hdr) => {
  hdr.mapping = THREE.EquirectangularReflectionMapping;
  scene.background = hdr; scene.environment = hdr; scene.environmentIntensity = 0.9;
  const { data, width: w, height: h } = hdr.image;
  const f = data instanceof Uint16Array ? THREE.DataUtils.fromHalfFloat : (x) => x;
  let best = -1, br = 0, bc = 0;
  for (let r = 0; r < h / 2; r += 2) for (let c = 0; c < w; c += 2) {
    const i = (r * w + c) * 4, L = f(data[i]) * 0.2126 + f(data[i + 1]) * 0.7152 + f(data[i + 2]) * 0.0722;
    if (L > best) { best = L; br = r; bc = c; }
  }
  const v = 1 - (br + 0.5) / h, u = (bc + 0.5) / w, lat = (v - 0.5) * Math.PI, lon = (u - 0.5) * Math.PI * 2;
  sunDir.set(Math.cos(lon) * Math.cos(lat), Math.sin(lat), Math.sin(lon) * Math.cos(lat)).normalize();
  if (sunDir.y < 0.35) { sunDir.y = 0.35; sunDir.normalize(); }
  const hr = Math.floor(h / 2) - 2; let Rr = 0, G = 0, B = 0, n = 0;
  for (let c = 0; c < w; c += 8) { const i = (hr * w + c) * 4; Rr += f(data[i]); G += f(data[i + 1]); B += f(data[i + 2]); n++; }
  const k = 0.9 / Math.max(Rr / n, G / n, B / n);
  scene.fog.color.setRGB((Rr / n) * k, (G / n) * k, (B / n) * k, THREE.LinearSRGBColorSpace);
});

/* ================= cidade ================= */
const obstacles = []; // caixas para a bala e o telêmetro: {min, max, self}
const buildings = []; // telhados utilizáveis nas missões
const pads = [];      // calçadas/quadras (y = 0.15)
function box(w, h, d, x, y, z, ts = 3, top = 0, seed = 0) {
  const g = new THREE.BoxGeometry(w, h, d);
  const uv = g.attributes.uv, ox = R() * 7, oy = R() * 7;
  const dims = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
  for (let f = 0; f < 6; f++) for (let k = 0; k < 4; k++) {
    const i = f * 4 + k; uv.setXY(i, uv.getX(i) * dims[f][0] / ts + ox, uv.getY(i) * dims[f][1] / ts + oy);
  }
  g.translate(x, y, z);
  const n = g.attributes.position.count;
  g.setAttribute('aTop', new THREE.BufferAttribute(new Float32Array(n).fill(top), 1));
  g.setAttribute('aSeed', new THREE.BufferAttribute(new Float32Array(n).fill(seed), 1));
  return g;
}
const groups = new Map(); // material -> geometrias para juntar
const addG = (mat, g) => { if (!groups.has(mat)) groups.set(mat, []); groups.get(mat).push(g); };
const addObs = (x0, y0, z0, x1, y1, z1, self = false) => obstacles.push({ min: V3(x0, y0, z0), max: V3(x1, y1, z1), self });

function building(x0, x1, z0, z1, h, mat, opts = {}) {
  const w = x1 - x0, d = z1 - z0, cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, seed = R();
  addG(mat, box(w, h, d, cx, h / 2, cz, 3, h, seed));
  addObs(x0, 0, z0, x1, h, z1, !!opts.self);
  // mureta do terraço
  const t = 0.3, ph = 0.9;
  addG(mat, box(w, ph, t, cx, h + ph / 2, z0 + t / 2, 3, h, seed));
  addG(mat, box(w, ph, t, cx, h + ph / 2, z1 - t / 2, 3, h, seed));
  addG(mat, box(t, ph, d - 2 * t, x0 + t / 2, h + ph / 2, cz, 3, h, seed));
  addG(mat, box(t, ph, d - 2 * t, x1 - t / 2, h + ph / 2, cz, 3, h, seed));
  for (const o of [[x0, z0, x1, z0 + t], [x0, z1 - t, x1, z1], [x0, z0, x0 + t, z1], [x1 - t, z0, x1, z1]]) addObs(o[0], h, o[1], o[2], h + ph, o[3], !!opts.self);
  addG(M.roof, box(w - 2 * t, 0.06, d - 2 * t, cx, h + 0.03, cz, 4));
  // coisas no terraço, longe do centro (o centro fica livre para as missões)
  if (!opts.bare && w > 9 && d > 9) {
    const n = 1 + Math.floor(R() * 3);
    for (let i = 0; i < n; i++) {
      const sx = R() < 0.5 ? -1 : 1, sz = R() < 0.5 ? -1 : 1;
      const px = cx + sx * (w / 2 - 2.6), pz = cz + sz * (d / 2 - 2.6);
      const k = R();
      if (k < 0.45) { addG(M.metal, box(1.8, 1.2, 1.4, px, h + 0.6, pz, 2)); addObs(px - 0.9, h, pz - 0.7, px + 0.9, h + 1.2, pz + 0.7); }
      else if (k < 0.75) {
        const c = new THREE.CylinderGeometry(1.1, 1.1, 2.2, 16); c.translate(px, h + 1.6, pz);
        const legs = box(1.6, 0.5, 1.6, px, h + 0.25, pz, 2);
        addG(M.dark, legs); addG(M.metal, attrs(c)); addObs(px - 1.1, h, pz - 1.1, px + 1.1, h + 2.7, pz + 1.1);
      } else { addG(mat, box(3, 2.7, 2.6, px, h + 1.35, pz, 3, h + 9, seed)); addObs(px - 1.5, h, pz - 1.3, px + 1.5, h + 2.7, pz + 1.3); }
    }
  }
  if (!opts.noRoof) buildings.push({ x0, x1, z0, z1, h, cx, cz });
}
function attrs(g) { // geometrias não-caixa ganham os mesmos atributos para poderem ser juntadas
  const n = g.attributes.position.count;
  g.setAttribute('aTop', new THREE.BufferAttribute(new Float32Array(n), 1));
  g.setAttribute('aSeed', new THREE.BufferAttribute(new Float32Array(n), 1));
  return g.index ? g : g;
}

const PLAYER = V3(0, 43.55, 3.15); // olho do atirador
const COLS = [[10, 84], [94, 158], [168, 232], [242, 306]];
const BANDS = [[62, 4], [-4, -46], [-54, -126], [-134, -206], [-214, -326], [-334, -406], [-414, -486], [-494, -566], [-574, -646]];
const PLAZA = { x0: -84, x1: 84, z0: -326, z1: -214 };
function buildCity() {
  R = mulberry(7);
  // prédio do atirador
  building(-24, 24, 2, 50, 42, FACADES[1], { self: true, bare: true, noRoof: true });
  addG(M.pad, box(56, 0.15, 58, 0, 0.075, 27, 3));
  for (let b = 0; b < BANDS.length; b++) {
    const [zmax, zmin] = BANDS[b];
    for (let c = 0; c < COLS.length; c++) for (const s of [-1, 1]) {
      let [a0, a1] = COLS[c]; let x0 = s > 0 ? a0 : -a1, x1 = s > 0 ? a1 : -a0;
      if (b === 4 && c === 0) continue; // praça
      if (b === 0 && c === 0) { if (s > 0) x0 = 28; else x1 = -28; }
      addG(M.pad, box(x1 - x0, 0.15, zmax - zmin, (x0 + x1) / 2, 0.075, (zmax + zmin) / 2, 3));
      pads.push({ x0, x1, z0: zmin, z1: zmax });
      const bx0 = x0 + 5, bx1 = x1 - 5, bz0 = zmin + 5, bz1 = zmax - 5;
      const nz = (bz1 - bz0) > 50 ? 3 : 2, nx = R() < 0.5 ? 1 : 2;
      const dist = -((zmin + zmax) / 2);
      for (let i = 0; i < nz; i++) for (let j = 0; j < nx; j++) {
        if (R() < 0.07) continue;
        const lx0 = lerp(bx0, bx1, j / nx) + 0.4, lx1 = lerp(bx0, bx1, (j + 1) / nx) - 0.4;
        const lz0 = lerp(bz0, bz1, i / nz) + 0.4, lz1 = lerp(bz0, bz1, (i + 1) / nz) - 0.4;
        let h;
        if (c === 0) h = dist < 220 ? rr(9, 30) : dist < 420 ? rr(12, 36) : rr(16, 48);
        else if (c === 1) h = rr(14, 46);
        else h = rr(24, 80);
        h = Math.round(h / 3.3) * 3.3 + 0.4;
        const mat = pick(FACADES);
        building(lx0, lx1, lz0, lz1, h, mat);
        if (c > 0 && R() < 0.3) { const ix = (lx1 - lx0) * 0.2, iz = (lz1 - lz0) * 0.2; building(lx0 + ix, lx1 - ix, lz0 + iz, lz1 - iz, h + rr(10, 40), mat, { noRoof: true }); }
      }
    }
  }
  // praça com fonte, bancos e árvores
  addG(M.plaza, box(PLAZA.x1 - PLAZA.x0, 0.15, PLAZA.z1 - PLAZA.z0, 0, 0.075, (PLAZA.z0 + PLAZA.z1) / 2, 2.5));
  pads.push({ ...PLAZA });
  {
    const rim = new THREE.CylinderGeometry(9, 9.3, 0.7, 48, 1, true); rim.translate(0, 0.5, -270); addG(M.pad, attrs(rim));
    const ring = new THREE.RingGeometry(8.6, 9.05, 48); ring.rotateX(-Math.PI / 2); ring.translate(0, 0.85, -270); addG(M.pad, attrs(ring));
    const col = new THREE.CylinderGeometry(0.7, 1.1, 3.4, 20); col.translate(0, 1.85, -270); addG(M.pad, attrs(col));
    const bowl = new THREE.CylinderGeometry(2.4, 0.9, 0.6, 24); bowl.translate(0, 3.6, -270); addG(M.pad, attrs(bowl));
    const water = new THREE.Mesh(new THREE.CircleGeometry(8.7, 48), M.water); water.rotation.x = -Math.PI / 2; water.position.set(0, 0.7, -270); scene.add(water);
    addObs(-9, 0, -279, 9, 0.85, -261); addObs(-1.1, 0, -271.1, 1.1, 3.9, -268.9);
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2, bx = Math.cos(a) * 16, bz = -270 + Math.sin(a) * 16;
      const g = box(2.2, 0.12, 0.6, 0, 0.5, 0, 2); g.rotateY(-a + Math.PI / 2); g.translate(bx, 0, bz); addG(M.wood, g);
      const l = box(1.8, 0.45, 0.4, 0, 0.22, 0, 2); l.rotateY(-a + Math.PI / 2); l.translate(bx, 0, bz); addG(M.dark, l);
    }
  }
  // horizonte: torres distantes
  for (let i = 0; i < 110; i++) {
    let x = rr(-900, 900), z = rr(-700, -1250);
    if (i > 70) { x = (R() < 0.5 ? -1 : 1) * rr(330, 800); z = rr(-60, -700); }
    const w = rr(18, 45), d = rr(18, 45), h = rr(40, 200);
    building(x - w / 2, x + w / 2, z - d / 2, z + d / 2, Math.round(h / 3.3) * 3.3 + 0.4, pick(FACADES), { bare: true, noRoof: true });
  }
  // marcações da avenida
  const marks = [];
  for (let z = -6; z > -660; z -= 9) { const g = box(0.18, 0.02, 4.5, 0, 0.012, z, 4); marks.push(g); }
  for (let b = 1; b < BANDS.length; b++) {
    const zc = BANDS[b][0] + 4;
    for (let x = -8.5; x <= 8.5; x += 1.4) marks.push(box(0.7, 0.02, 3.6, x, 0.012, zc, 4));
  }
  addG(M.white, mergeGeometries(marks));
  // mobiliário urbano: semáforos, pontos de ônibus, lixeiras, hidrantes, bancas
  {
    const cyl = (r, h, x, y, z, seg = 10) => attrs(new THREE.CylinderGeometry(r, r, h, seg).translate(x, y, z));
    const sig = [];
    for (let b = 1; b < BANDS.length; b++) {
      if (b === 4 || b === 5) continue;
      const zc = BANDS[b][0] + 4;
      for (const [sx, sz] of [[-1, 1], [1, -1]]) {
        const x = sx * 10.6, z = zc + sz * 5.4;
        addG(M.dark, cyl(0.07, 4.6, x, 2.45, z));
        addG(M.dark, box(3.8, 0.1, 0.1, x - sx * 1.9, 4.7, z, 2));
        addG(M.dark, box(0.34, 0.95, 0.3, x - sx * 3.4, 4.3, z, 2));
        sig.push([x - sx * 3.4, z + (sz > 0 ? -0.16 : 0.16)]);
        addObs(x - 0.1, 0, z - 0.1, x + 0.1, 4.7, z + 0.1);
      }
    }
    // luzes dos semáforos (verde/vermelho acesos)
    const lg = [], lc = [];
    sig.forEach(([x, z], i) => { const g = new THREE.SphereGeometry(0.08, 8, 6).translate(x, i % 2 ? 4.55 : 4.05, z); lg.push(g); for (let k = 0; k < g.attributes.position.count; k++) lc.push(...(i % 2 ? [1, 0.12, 0.08] : [0.2, 1, 0.45])); });
    const lgm = mergeGeometries(lg); lgm.setAttribute('color', new THREE.Float32BufferAttribute(lc, 3));
    const lm = new THREE.Mesh(lgm, new THREE.MeshBasicMaterial({ vertexColors: true })); scene.add(lm);
    for (let i = 0; i < 26; i++) {
      const sd = R() < 0.5 ? -1 : 1, b = 1 + Math.floor(R() * (BANDS.length - 1)); if (b === 4) continue;
      const z = rr(BANDS[b][1] + 10, BANDS[b][0] - 10), x = sd * rr(10.7, 11.2), k = R();
      if (k < 0.35) { addG(M.dark, cyl(0.24, 0.9, x, 0.6, z, 12)); addG(M.metal, cyl(0.26, 0.05, x, 1.06, z, 12)); addObs(x - 0.25, 0, z - 0.25, x + 0.25, 1.1, z + 0.25); }
      else if (k < 0.55) { addG(FIRE, cyl(0.13, 0.65, x, 0.47, z)); addG(FIRE, cyl(0.16, 0.1, x, 0.82, z)); }
      else if (k < 0.8) {
        const bx = sd * 14.3;
        addG(M.dark, box(0.08, 2.5, 0.08, bx, 1.4, z - 1.6, 2)); addG(M.dark, box(0.08, 2.5, 0.08, bx, 1.4, z + 1.6, 2));
        addG(M.metal, box(1.6, 0.08, 3.6, bx - sd * 0.5, 2.68, z, 2));
        addG(GLASS, box(0.04, 1.9, 3.2, bx + sd * 0.05, 1.3, z, 2));
        addG(M.wood, box(0.45, 0.06, 2.6, bx - sd * 0.45, 0.6, z, 2));
        addObs(bx - 0.8, 0, z - 1.8, bx + 0.8, 2.7, z + 1.8);
      } else { addG(M.dark, box(1.4, 2.2, 1.0, sd * 14.4, 1.25, z, 2)); addG(KIOSK, box(1.5, 0.18, 1.1, sd * 14.4, 2.42, z, 2)); addObs(sd * 14.4 - 0.75, 0, z - 0.55, sd * 14.4 + 0.75, 2.5, z + 0.55); }
    }
    // meio-fio claro ao redor das quadras
    for (const pd of pads) for (const [x0, z0, x1, z1] of [[pd.x0, pd.z0, pd.x1, pd.z0 + 0.25], [pd.x0, pd.z1 - 0.25, pd.x1, pd.z1], [pd.x0, pd.z0, pd.x0 + 0.25, pd.z1], [pd.x1 - 0.25, pd.z0, pd.x1, pd.z1]])
      addG(CURB, box(x1 - x0, 0.17, z1 - z0, (x0 + x1) / 2, 0.085, (z0 + z1) / 2, 2));
  }
  // juntar tudo por material (poucas chamadas de desenho)
  for (const [mat, list] of groups) {
    const m = new THREE.Mesh(mergeGeometries(list), mat);
    m.castShadow = m.receiveShadow = true; scene.add(m);
  }
  groups.clear();
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(4000, 4000), M.asphalt);
  ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true;
  M.asphalt.map.repeat.set(500, 500); M.asphalt.normalMap.repeat.set(500, 500); M.asphalt.roughnessMap.repeat.set(500, 500);
  scene.add(ground);
  // árvores e postes da avenida (instanciados)
  // copa: miolo escuro + cartões de folhas com transparência (normais apontando para fora = luz macia)
  const leafTex = (() => {
    const c = document.createElement('canvas'); c.width = c.height = 256; const x = c.getContext('2d'); const r = mulberry(3);
    for (let i = 0; i < 260; i++) {
      const px = 20 + r() * 216, py = 20 + r() * 216, d = Math.hypot(px - 128, py - 128); if (d > 118) continue;
      const g = 70 + r() * 70; x.fillStyle = `rgb(${g * 0.45 | 0},${g | 0},${g * 0.35 | 0})`;
      x.save(); x.translate(px, py); x.rotate(r() * 6.28); x.beginPath(); x.ellipse(0, 0, 9 + r() * 6, 4 + r() * 2, 0, 0, 6.28); x.fill(); x.restore();
    }
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = aniso; return t;
  })();
  M.leafCard = new THREE.MeshStandardMaterial({ map: leafTex, alphaTest: 0.45, side: THREE.DoubleSide, roughness: 0.85, color: 0xd8e8c8 });
  const cards = [], rc = mulberry(11), center = V3(0, 5.3, 0);
  for (let i = 0; i < 20; i++) {
    const g = new THREE.PlaneGeometry(2.1, 2.1);
    const dir = V3(rc() * 2 - 1, rc() * 1.4 - 0.5, rc() * 2 - 1).normalize();
    g.lookAt(dir); g.rotateZ(rc() * 6);
    g.translate(center.x + dir.x * 1.3, center.y + dir.y * 1.1, center.z + dir.z * 1.3);
    const n = g.attributes.normal, pp = g.attributes.position, v = V3();
    for (let k = 0; k < n.count; k++) { v.fromBufferAttribute(pp, k).sub(center).normalize(); n.setXYZ(k, v.x, v.y, v.z); }
    cards.push(g);
  }
  const crown = mergeGeometries(cards);
  const core = new THREE.IcosahedronGeometry(1.25, 1); core.scale(1, 0.85, 1); core.translate(0, 5.2, 0);
  const trunk = new THREE.CylinderGeometry(0.14, 0.2, 4.2, 7); trunk.translate(0, 2.1, 0);
  const pole = new THREE.CylinderGeometry(0.07, 0.1, 7, 8); pole.translate(0, 3.5, 0);
  const arm = new THREE.BoxGeometry(1.6, 0.08, 0.12); arm.translate(-0.7, 6.9, 0);
  const poleG = mergeGeometries([pole, arm.toNonIndexed().index ? arm : arm]);
  const spots = [], lamps = [];
  for (let b = 1; b < BANDS.length; b++) {
    if (b === 4) continue;
    const [zmax, zmin] = BANDS[b];
    for (let z = zmax - 10; z > zmin + 4; z -= 22) for (const s of [-1, 1]) { spots.push([s * 14.6, z]); }
    for (let z = zmax - 20; z > zmin + 4; z -= 30) for (const s of [-1, 1]) lamps.push([s * 10.5, z, s]);
  }
  for (let i = 0; i < 30; i++) { const a = (i / 30) * Math.PI * 2; spots.push([Math.cos(a) * 34 * 1.6, -270 + Math.sin(a) * 34]); }
  const iC = new THREE.InstancedMesh(crown, M.leafCard, spots.length), iT = new THREE.InstancedMesh(trunk, M.bark, spots.length), iK = new THREE.InstancedMesh(core, M.leaf, spots.length);
  const mx = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = V3(), col = new THREE.Color();
  spots.forEach(([x, z], i) => {
    const s = rr(0.8, 1.15); q.setFromAxisAngle(V3(0, 1, 0), rr(0, 6)); sc.set(s, s, s);
    mx.compose(V3(x, 0.15, z), q, sc); iC.setMatrixAt(i, mx); iT.setMatrixAt(i, mx); iK.setMatrixAt(i, mx);
    iC.setColorAt(i, col.setHSL(rr(0.24, 0.3), rr(0.3, 0.45), rr(0.22, 0.32)));
  });
  iK.castShadow = iT.castShadow = true; iC.receiveShadow = true; scene.add(iC, iT, iK); // folhas sem sombra própria (o miolo projeta)
  const iL = new THREE.InstancedMesh(poleG, M.dark, lamps.length);
  lamps.forEach(([x, z, s], i) => { q.setFromAxisAngle(V3(0, 1, 0), s > 0 ? 0 : Math.PI); mx.compose(V3(x, 0.15, z), q, V3(1, 1, 1)); iL.setMatrixAt(i, mx); });
  iL.castShadow = true; scene.add(iL);
}

/* ================= carros na avenida ================= */
const cars = [];
let carBody, carGlass, carWheel;
let carLights;
function carShape(pts) { const sh = new THREE.Shape(); sh.moveTo(pts[0][0], pts[0][1]); for (const q of pts.slice(1)) sh.lineTo(q[0], q[1]); return sh; }
function extrudeCar(pts, depth, bevel) {
  const g = new THREE.ExtrudeGeometry(carShape(pts), { depth, bevelEnabled: true, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 3, curveSegments: 4 });
  g.translate(0, 0, -depth / 2); g.rotateY(Math.PI / 2); return g; // frente do carro aponta para -z
}
function buildCars() {
  // carroceria com perfil de sedã/hatch, vidros, rodas com calota e faróis
  const prof = [[-2.2, 0.32], [-2.24, 0.74], [-2.08, 0.95], [-1.28, 1.0], [-0.92, 1.41], [0.5, 1.45], [1.22, 1.0], [2.12, 0.86], [2.24, 0.58], [2.2, 0.32]];
  const body = extrudeCar(prof, 1.62, 0.07);
  const glass = extrudeCar([[-1.33, 1.0], [-0.97, 1.49], [0.52, 1.5], [1.32, 1.0]], 1.79, 0.0);
  const wheel = [];
  for (const [x, z] of [[-0.82, 1.38], [0.82, 1.38], [-0.82, -1.36], [0.82, -1.36]]) wheel.push(new THREE.CylinderGeometry(0.33, 0.33, 0.22, 18).rotateZ(Math.PI / 2).translate(x, 0.33, z));
  const rims = [];
  for (const [x, z] of [[-0.94, 1.38], [0.94, 1.38], [-0.94, -1.36], [0.94, -1.36]]) rims.push(new THREE.CylinderGeometry(0.2, 0.2, 0.02, 14).rotateZ(Math.PI / 2).translate(x, 0.33, z));
  const lights = [];
  for (const s of [-1, 1]) {
    lights.push(new THREE.BoxGeometry(0.42, 0.13, 0.06).translate(s * 0.55, 0.7, -2.27)); // faróis
    lights.push(new THREE.BoxGeometry(0.4, 0.14, 0.06).translate(s * 0.58, 0.82, 2.27));  // lanternas
  }
  const lg = mergeGeometries(lights), col = [];
  for (let i = 0; i < lg.attributes.position.count; i++) { const front = lg.attributes.position.getZ(i) < 0; col.push(...(front ? [1, 0.97, 0.9] : [0.9, 0.06, 0.04])); }
  lg.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  const N = 64;
  carBody = new THREE.InstancedMesh(body, new THREE.MeshPhysicalMaterial({ roughness: 0.3, metalness: 0.6, clearcoat: 1, clearcoatRoughness: 0.06 }), N);
  carGlass = new THREE.InstancedMesh(glass, new THREE.MeshPhysicalMaterial({ color: 0x0a0d10, roughness: 0.04, metalness: 0.2, clearcoat: 1 }), N);
  carWheel = new THREE.InstancedMesh(mergeGeometries([mergeGeometries(wheel)]), new THREE.MeshStandardMaterial({ color: 0x141414, roughness: 0.85 }), N);
  const rimMesh = new THREE.InstancedMesh(mergeGeometries(rims), M.metal, N);
  carLights = new THREE.InstancedMesh(lg, new THREE.MeshStandardMaterial({ vertexColors: true, emissive: 0xffffff, emissiveIntensity: 0.25, roughness: 0.2 }), N);
  carLights.material.onBeforeCompile = (sh) => { sh.fragmentShader = sh.fragmentShader.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance *= vColor.rgb;'); };
  carWheel.userData.extra = rimMesh;
  const colors = [0xf2f2f0, 0x1a1c20, 0x8a8e94, 0x7a1c1c, 0x23406a, 0xc8c8c4, 0x3a4a3a, 0x2a2a2e, 0xb0b4b8, 0x5a1a1a];
  for (let i = 0; i < N; i++) {
    if (i < 24) { const lane = [-6.9, -2.6, 2.6, 6.9][i % 4], seg = i % 3 === 0 ? [-205, -20] : [-675, -338]; cars.push({ x: lane, z: rr(seg[0], seg[1]), v: rr(8, 14) * (lane < 0 ? -1 : 1), seg }); }
    else {
      // estacionados junto ao meio-fio, fora dos cruzamentos
      let z; do { z = rr(-640, -60); } while (BANDS.some(([z1]) => Math.abs(z - (z1 + 4)) < 9) || (z < -205 && z > -335));
      const sd = R() < 0.5 ? -1 : 1; cars.push({ x: sd * 9.15, z, v: 0, dir: sd });
    }
    carBody.setColorAt(i, new THREE.Color(pick(colors)));
  }
  for (const m of [carBody, carGlass, carWheel, rimMesh, carLights]) { m.castShadow = m !== carLights; m.receiveShadow = true; scene.add(m); }
}
const _cm = new THREE.Matrix4(), _cq = new THREE.Quaternion();
function updateCars(dt) {
  cars.forEach((c, i) => {
    if (!c.v && c.placed) return; c.placed = true;
    c.z += c.v * dt;
    if (c.seg) { if (c.z < c.seg[0]) c.z = c.seg[1]; if (c.z > c.seg[1]) c.z = c.seg[0]; }
    _cq.setFromAxisAngle(V3(0, 1, 0), (c.v < 0 || c.dir < 0) ? 0 : Math.PI);
    _cm.compose(V3(c.x, 0, c.z), _cq, V3(1, 1, 1));
    for (const m of [carBody, carGlass, carWheel, carWheel.userData.extra, carLights]) m.setMatrixAt(i, _cm);
  });
  for (const m of [carBody, carGlass, carWheel, carWheel.userData.extra, carLights]) m.instanceMatrix.needsUpdate = true;
}

/* ================= fuzil (visto quando sem luneta) ================= */
const rifle = new THREE.Group();
{
  const add = (g, m, x, y, z) => { const o = new THREE.Mesh(g, m); o.position.set(x, y, z); rifle.add(o); return o; };
  add(new THREE.BoxGeometry(0.075, 0.11, 0.42), M.polymer, 0, -0.01, 0.2);           // coronha
  add(new THREE.BoxGeometry(0.06, 0.16, 0.12), M.polymer, 0, -0.08, 0.36);
  add(new THREE.BoxGeometry(0.07, 0.08, 0.32), M.gun, 0, 0.01, -0.12);               // caixa da culatra
  add(new THREE.BoxGeometry(0.06, 0.07, 0.38), M.polymer, 0, -0.02, -0.42);          // guarda-mão
  const bar = add(new THREE.CylinderGeometry(0.011, 0.014, 0.62, 12), M.gun, 0, 0.012, -0.86); bar.rotation.x = Math.PI / 2;
  const sup = add(new THREE.CylinderGeometry(0.02, 0.02, 0.16, 12), M.gun, 0, 0.012, -1.22); sup.rotation.x = Math.PI / 2;
  const tube = add(new THREE.CylinderGeometry(0.022, 0.022, 0.3, 16), M.gun, 0, 0.09, -0.12); tube.rotation.x = Math.PI / 2;
  const ob = add(new THREE.CylinderGeometry(0.032, 0.024, 0.08, 16), M.gun, 0, 0.09, -0.3); ob.rotation.x = Math.PI / 2;
  const ey = add(new THREE.CylinderGeometry(0.028, 0.022, 0.07, 16), M.gun, 0, 0.09, 0.05); ey.rotation.x = Math.PI / 2;
  for (const z of [-0.2, -0.04]) add(new THREE.BoxGeometry(0.03, 0.05, 0.02), M.gun, 0, 0.05, z);
  const bolt = add(new THREE.CylinderGeometry(0.008, 0.008, 0.07, 8), M.gun, 0.05, 0.02, 0.0); bolt.rotation.z = Math.PI / 2.4;
  add(new THREE.SphereGeometry(0.014, 10, 8), M.gun, 0.085, 0.0, 0.0);
  for (const s of [-1, 1]) { const l = add(new THREE.CylinderGeometry(0.008, 0.008, 0.22, 8), M.gun, s * 0.05, -0.12, -0.55); l.rotation.z = s * 0.35; }
  rifle.position.set(0.25, -0.25, -0.46); rifle.scale.setScalar(0.85);
  rifle.rotation.set(0.03, -0.04, 0);
  rifle.traverse((o) => { if (o.isMesh) o.castShadow = false; });
  camera.add(rifle);
}

/* ================= pessoas (personagens CC0 Quaternius, animados) ================= */
const G = {
  plate: new THREE.CylinderGeometry(0.36, 0.36, 0.03, 28),
  post: new THREE.CylinderGeometry(0.03, 0.03, 1.4, 8),
  cap: new THREE.SphereGeometry(0.106, 16, 8, 0, Math.PI * 2, 0, Math.PI * 0.5).scale(1, 0.72, 1.08),
  brim: new THREE.CylinderGeometry(0.095, 0.095, 0.01, 16, 1, false, -Math.PI / 2, Math.PI).scale(1, 1, 0.85),
  shades: mergeGeometries([new THREE.BoxGeometry(0.05, 0.026, 0.008).translate(-0.032, 0, 0), new THREE.BoxGeometry(0.05, 0.026, 0.008).translate(0.032, 0, 0), new THREE.BoxGeometry(0.02, 0.006, 0.006)]),
  pistol: mergeGeometries([new THREE.BoxGeometry(0.03, 0.035, 0.17).translate(0, 0.02, 0.03), new THREE.BoxGeometry(0.028, 0.1, 0.04).rotateX(0.25).translate(0, -0.03, -0.03)]),
};
const LOOKS = {
  red: { top: 0xa31c18, bottom: 0x22252a, sleeve: 1, hem: 0.88, label: 'jaqueta vermelha', sw: '#b3201c' },
  yellowcap: { top: 0xe9e9e4, bottom: 0x34476a, sleeve: 0, cap: 0xe0b818, label: 'boné amarelo e camisa branca', sw: '#e8c21a' },
  guard: { top: 0x121417, bottom: 0x121417, sleeve: 1, hem: 0.86, shoes: 0x050505, shades: true, gun: true, male: true, label: 'terno preto e óculos escuros', sw: '#15171b' },
  orange: { top: 0x1f8a3a, bottom: 0x2a2a2e, sleeve: 1, hem: 0.84, label: 'casaco verde', sw: '#1f8a3a' },
  purple: { top: 0x5e2680, bottom: 0x2a2a2a, sleeve: 0, label: 'camisa roxa', sw: '#6a2a8a' },
};
const CIV_TOPS = [0x3d5a80, 0x7a8b99, 0x2f3e57, 0x6b4f3f, 0x9aa7b0, 0x5d8aa8, 0x8b6e6e, 0x46505a, 0xf2f2ee, 0x1e2a44, 0x7a2e3a, 0x8a8a90, 0x4a3a5a];
const CIV_BOTTOMS = [0x2b3a55, 0x3a3a3a, 0x5b4a3a, 0x7d7d70, 0x1f2a3a, 0x8a8070, 0x23324a];
const CIV_CAPS = [0x2b3a55, 0x5a5a5a, 0x3e4e3a];
const HAIR_COLORS = [0x2a1d14, 0x1a1410, 0x4a3020, 0x6a4a2a, 0x8a7a6a, 0x9a7a4a, 0x3a2a1a];
const SHOES = [0x1a1a1a, 0x3a2a1e, 0x5a5a58, 0xd8d8d2, 0x22252c];

// assets dos personagens
const A = { ready: false };
{
  const gl = new GLTFLoader(manager);
  const load = (f, cb) => gl.load('assets/gente/' + f, cb);
  load('homem.glb', (g) => (A.male = g.scene));
  load('mulher.glb', (g) => (A.female = g.scene));
  load('animacoes.glb', (g) => { A.clips = {}; for (const c of g.animations) A.clips[c.name] = c; });
  A.hair = {};
  A.lo = {}; A.hairLo = {};
  const bodyGeo = (g, key) => g.scene.traverse((o) => { if (o.isSkinnedMesh && /Superhero/i.test(o.material.name)) A.lo[key] = o.geometry; });
  load('homem_lod.glb', (g) => bodyGeo(g, 'male'));
  load('mulher_lod.glb', (g) => bodyGeo(g, 'female'));
  for (const h of ['Hair_SimpleParted', 'Hair_Buzzed', 'Hair_Long', 'Hair_Buns', 'Hair_Beard']) {
    load(h + '.glb', (g) => { g.scene.traverse((o) => { if (o.isSkinnedMesh) A.hair[h] = o; }); });
    load(h + '_lod.glb', (g) => { g.scene.traverse((o) => { if (o.isSkinnedMesh) A.hairLo[h] = o.geometry; }); });
  }
  A.skinLight = { male: tl.load('assets/gente/pele_homem_clara.jpg'), female: tl.load('assets/gente/pele_mulher_clara.jpg') };
  for (const t of Object.values(A.skinLight)) { t.colorSpace = THREE.SRGBColorSpace; t.flipY = false; }
}
// roupa "pintada" sobre o corpo por região (posição de repouso do modelo)
function outfitMaterial(base, look, female, light) {
  const m = base.clone();
  if (light) m.map = A.skinLight[female ? 'female' : 'male'];
  const sh = look.shoes ?? pick(SHOES);
  m.userData.u = {
    uTop: { value: new THREE.Color(look.top) }, uBot: { value: new THREE.Color(look.bottom) }, uShoe: { value: new THREE.Color(sh) },
    uSleeve: { value: look.sleeve ?? (R() < 0.5 ? 1 : 0) }, uHem: { value: look.hem ?? 0.98 }, uH: { value: female ? 0.977 : 1 }, uFab: { value: tex('tecido_normal.jpg') },
  };
  m.customProgramCacheKey = () => 'roupa';
  const MASK = `
    vec3 clothMask(vec3 p) {
      vec3 b = p / uH; float ax = abs(b.x);
      float arm = smoothstep(0.17, 0.22, ax) * step(1.15, b.y);
      float sleeveEnd = mix(0.40, 0.655, uSleeve);
      float sleeve = arm * (1.0 - smoothstep(sleeveEnd - 0.01, sleeveEnd, ax));
      float neck = 1.5 + ax * 0.55 - max(b.z, 0.0) * 0.25;
      float torso = (1.0 - smoothstep(0.17, 0.22, ax)) * smoothstep(uHem - 0.015, uHem, b.y) * (1.0 - smoothstep(neck - 0.01, neck + 0.01, b.y));
      float top = clamp(torso + sleeve, 0.0, 1.0);
      float legs = (1.0 - smoothstep(0.975, 0.995, b.y)) * smoothstep(0.1, 0.12, b.y) * (1.0 - arm);
      float shoe = 1.0 - smoothstep(0.1, 0.12, b.y);
      return vec3(top, legs, shoe);
    }`;
  const UNI = 'uniform vec3 uTop, uBot, uShoe; uniform float uSleeve, uHem, uH; uniform sampler2D uFab;';
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, m.userData.u);
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vBind;\n' + UNI + MASK)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vBind = position;
        { vec3 cm = clothMask(position); float ct = cm.x * (0.018 + 0.014 * step(uHem, 0.95)); transformed += objectNormal * max(ct, cm.y * (1.0 - cm.x) * 0.014 + cm.z * 0.022); }`);
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vBind; float gCloth = 0.0;\n' + UNI + MASK)
      .replace('#include <color_fragment>', `#include <color_fragment>
        {
          vec3 cm = clothMask(vBind); vec3 b = vBind / uH;
          float fab = texture2D(uFab, vec2(b.x + b.z, b.y) * 9.0).g;
          vec3 c = diffuseColor.rgb;
          c = mix(c, uBot * (0.82 + 0.3 * fab), cm.y);
          float hemLine = 1.0 - 0.25 * smoothstep(0.03, 0.0, abs(b.y - uHem - 0.01));
          vec3 topC = uTop * (0.82 + 0.3 * fab) * hemLine;
          float jacket = step(uHem, 0.95);
          float vw = 0.006 + max(b.y - 1.12, 0.0) * 0.16;
          float open = jacket * smoothstep(vw + 0.006, vw, abs(b.x)) * step(0.02, b.z) * step(1.12, b.y) * smoothstep(1.56, 1.5, b.y);
          vec3 shirt = mix(vec3(0.85, 0.85, 0.82), vec3(0.85, 0.85, 0.82), 0.0);
          topC = mix(topC, shirt, open);
          float tie = open * step(uTop.r + uTop.g + uTop.b, 0.2) * smoothstep(0.018, 0.012, abs(b.x)) * step(1.12, b.y);
          topC = mix(topC, vec3(0.04, 0.05, 0.09), tie);
          float collar = (1.0 - jacket) * smoothstep(0.02, 0.0, abs(b.y - (1.5 + abs(b.x) * 0.55) + 0.025)) * (1.0 - smoothstep(0.17, 0.2, abs(b.x)));
          topC *= 1.0 - 0.3 * collar;
          c = mix(c, topC, cm.x);
          float belt = (1.0 - jacket) * smoothstep(0.016, 0.0, abs(b.y - 0.965)) * (1.0 - smoothstep(0.17, 0.22, abs(b.x)));
          c = mix(c, vec3(0.06, 0.045, 0.035), belt * cm.y);
          c = mix(c, uShoe, cm.z);
          gCloth = clamp(cm.x + cm.y + cm.z, 0.0, 1.0);
          diffuseColor.rgb = c;
        }`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.88, gCloth);')
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nnormal = normalize(mix(normal, nonPerturbedNormal, gCloth * 0.9));');
  };
  return m;
}
const CLIP_SPEED = { Walk_Loop: 1.25, Walk_Formal_Loop: 1.15, Jog_Fwd_Loop: 2.9, Sprint_Loop: 5.2 };
const people = [];
const _hp = V3(), _sph = new THREE.Sphere(), frustum = new THREE.Frustum(), _pm = new THREE.Matrix4();
let pxPerRad = 600;
function makePerson(look) {
  const female = look.male ? false : R() < 0.42;
  const root = new THREE.Group();
  const model = cloneSkinned(female ? A.female : A.male);
  root.add(model);
  let body = null;
  const light = R() < 0.55;
  const detail = [], shadowers = [], swaps = [];
  model.traverse((o) => {
    if (!o.isSkinnedMesh) return;
    o.castShadow = true; o.receiveShadow = true;
    if (/Eye|Hair_1|Hair_2/i.test(o.material.name)) detail.push(o); else shadowers.push(o);
    if (/Superhero/i.test(o.material.name)) { body = o; o.material = outfitMaterial(o.material, look, female, light); }
  });
  // cabelo, religado ao esqueleto deste boneco
  const hairNames = look.cap ? (female ? ['Hair_Buns'] : ['Hair_Buzzed']) : female ? [pick(['Hair_Long', 'Hair_Buns', 'Hair_Long'])] : [pick(['Hair_SimpleParted', 'Hair_Buzzed', 'Hair_SimpleParted'])];
  if (!female && !look.cap && R() < 0.35) hairNames.push('Hair_Beard');
  const hairCol = new THREE.Color(pick(HAIR_COLORS));
  for (const hn of hairNames) {
    const src = A.hair[hn]; if (!src) continue;
    const h = src.clone();
    const same = src.skeleton.bones.length === body.skeleton.bones.length && src.skeleton.bones.every((b, i) => b.name === body.skeleton.bones[i].name);
    if (same) h.bind(body.skeleton, src.bindMatrix); // mesmo esqueleto do corpo = uma textura de ossos só
    else h.bind(new THREE.Skeleton(src.skeleton.bones.map((b) => model.getObjectByName(b.name)), src.skeleton.boneInverses), src.bindMatrix);
    h.material = src.material.clone(); h.material.color.copy(hairCol).multiplyScalar(2.2);
    h.castShadow = true; body.parent.add(h); shadowers.push(h); swaps.push([h, src.geometry, A.hairLo[hn]]);
  }
  const headBone = model.getObjectByName('Head'), handR = model.getObjectByName('hand_r');
  model.updateMatrixWorld(true);
  const k = female ? 0.977 : 1;
  const attach = (mesh, bone, x, y, z) => { mesh.position.set(x, y, z); mesh.castShadow = true; model.add(mesh); mesh.updateMatrixWorld(); bone.attach(mesh); };
  if (look.cap) {
    const mat = cloth(look.cap);
    attach(new THREE.Mesh(G.cap, mat), headBone, 0, 1.752 * k, -0.005);
    const br = new THREE.Mesh(G.brim, mat); br.rotation.x = 0.12; attach(br, headBone, 0, 1.752 * k, 0.07);
  }
  if (look.shades) attach(new THREE.Mesh(G.shades, M.shades), headBone, 0, 1.712 * k, 0.096);
  let gun = null;
  if (look.gun) { gun = new THREE.Mesh(G.pistol, M.gun); gun.rotation.set(0, 0, -Math.PI / 2); attach(gun, handR, -0.76, 1.455, 0.02); }
  const mixer = new THREE.AnimationMixer(model);
  const actions = {};
  for (const [n, c] of Object.entries(A.clips)) actions[n] = mixer.clipAction(c);
  const s = rr(0.94, 1.06); root.scale.setScalar(s); model.scale.set(rr(0.86, 0.94), 1, rr(0.86, 0.94)); // menos "super-herói"
  scene.add(root);
  swaps.push([body, body.geometry, A.lo[female ? 'female' : 'male']]);
  return { root, model, body, mixer, actions, detail, shadowers, swaps, lod: -1, cur: null, headBone, gun, look, female, scale: s, pos: root.position, heading: 0, speed: 0, state: 'idle', vel: V3(), alive: true, t: 0, animT: rr(0, 0.25) };
}
function playAnim(p, name, fade = 0.3, speed = 1) {
  const a = p.actions[name]; if (!a) return;
  a.timeScale = speed;
  if (p.cur === name) return;
  a.reset().setEffectiveWeight(1).fadeIn(p.cur ? fade : 0).play();
  if (!p.cur) a.time = Math.random() * a.getClip().duration;
  if (p.cur) p.actions[p.cur].fadeOut(fade);
  p.cur = name;
}
function civLook() {
  const l = { top: pick(CIV_TOPS), bottom: pick(CIV_BOTTOMS), sleeve: R() < 0.55 ? 1 : 0, hem: R() < 0.25 ? 0.86 : 0.98 };
  if (R() < 0.15) l.cap = pick(CIV_CAPS);
  return l;
}
function removePeople() {
  for (const p of people) { scene.remove(p.root); p.mixer?.stopAllAction(); }
  people.length = 0;
}
function setHeading(p, h) { p.heading = h; p.root.rotation.y = h; }
// cabeça (centro) no mundo
function headPos(p, out) { p.headBone.getWorldPosition(out); return out.add(V3(0, 0.1 * p.scale, 0)); }
const _v = V3();
function updatePerson(p, dt) {
  p.t += dt;
  // animação: os de longe atualizam menos vezes por segundo (economia)
  // nível de detalhe pelo tamanho na tela; fora da tela não anima
  _hp.copy(p.pos); _hp.y += 0.9;
  const onScreen = p.state !== 'gone' && frustum.intersectsSphere(_sph.set(_hp, 1.3));
  const px = 1.8 * p.scale / Math.max(1, _hp.distanceTo(camera.position)) * pxPerRad;
  const lod = px > 70 ? 2 : px > 40 ? 1 : 0;
  if (lod !== p.lod) { p.lod = lod; for (const o of p.shadowers) o.castShadow = lod >= 1; for (const o of p.detail) o.visible = lod >= 2; for (const [m, hi, lo] of p.swaps) m.geometry = lod >= 1 || !lo ? hi : lo; }
  p.animT += dt;
  if (onScreen && (lod > 0 || p.animT > 1 / 12 || game.state === 'cam')) { p.mixer.update(p.animT); p.animT = 0; }
  else if (!onScreen && p.animT > 1) { p.mixer.update(p.animT); p.animT = 0; }
  if (!p.alive) { p.vel.set(0, 0, 0); return; }
  if (p.state === 'gone') return;
  if (onScreen || !p.headOff) { p.root.updateMatrixWorld(true); p.headOff = headPos(p, p.headOff || V3()).sub(p.pos); }
  let moving = false;
  const sp = p.state === 'flee' ? p.runSpeed : p.speed;
  if (p.state === 'walk' || p.state === 'flee' || p.state === 'wander' || p.state === 'patrol') {
    if (p.state === 'wander' || p.state === 'patrol') {
      if (!p.goal || p.pos.distanceTo(p.goal) < 0.6) {
        if (p.state === 'patrol') { p.pi = (p.pi + 1) % p.route.length; p.goal = p.route[p.pi].clone(); p.wait = rr(0.6, 2.2); }
        else { p.goal = V3(rr(p.area.x0, p.area.x1), p.pos.y, rr(p.area.z0, p.area.z1)); p.wait = R() < 0.3 ? rr(1, 4) : 0; }
      }
      if (p.wait > 0) { p.wait -= dt; }
      else { _v.subVectors(p.goal, p.pos); _v.y = 0; const want = Math.atan2(_v.x, _v.z); let d = want - p.heading; d = Math.atan2(Math.sin(d), Math.cos(d)); setHeading(p, p.heading + d * Math.min(1, dt * 5)); moving = true; }
    } else moving = true;
    if (moving) {
      p.vel.set(Math.sin(p.heading) * sp, 0, Math.cos(p.heading) * sp);
      p.pos.addScaledVector(p.vel, dt);
      const a = p.area;
      if (a && (p.pos.x < a.x0 || p.pos.x > a.x1 || p.pos.z < a.z0 || p.pos.z > a.z1)) {
        p.pos.x = clamp(p.pos.x, a.x0, a.x1); p.pos.z = clamp(p.pos.z, a.z0, a.z1);
        if (p.state === 'walk') setHeading(p, p.heading + Math.PI);
        else if (p.state === 'flee') setHeading(p, p.heading + rr(1.2, 2.2));
        else p.goal = null;
      }
    } else p.vel.set(0, 0, 0);
    if (p.state === 'flee') {
      p.fleeT -= dt;
      if (p.fleeT <= 0) {
        if (p.target) { p.state = 'gone'; p.root.visible = false; game.escaped = true; }
        else { p.state = 'idle'; p.cower = R() < 0.5; p.vel.set(0, 0, 0); }
      }
    }
  } else p.vel.set(0, 0, 0);
  // escolhe a animação
  if (moving) {
    const clip = p.state === 'flee' ? 'Sprint_Loop' : p.look.gun ? 'Walk_Formal_Loop' : 'Walk_Loop';
    playAnim(p, clip, 0.25, sp / CLIP_SPEED[clip] / p.scale);
  } else if (p.state === 'idle' && p.act === 'phone') playAnim(p, 'Idle_Talking_Loop');
  else if (p.look.gun) playAnim(p, 'Pistol_Idle_Loop');
  else playAnim(p, p.cower ? 'Crouch_Idle_Loop' : 'Idle_Loop');
}
function placeOnSidewalk(p, z) {
  const side = R() < 0.5 ? -1 : 1;
  p.pos.set(side * rr(11.2, 13.8), 0.15, z);
  p.area = { x0: side > 0 ? 10.8 : -14.2, x1: side > 0 ? 14.2 : -10.8, z0: -640, z1: -50 };
  setHeading(p, R() < 0.5 ? 0 : Math.PI);
}
function panicAround(point, radius, exclude) {
  for (const p of people) {
    if (!p.alive || p === exclude || p.state === 'gone' || p.isPlate) continue;
    const d = Math.hypot(p.pos.x - point.x, p.pos.z - point.z);
    if (d < radius || (p.target && d < radius * 1.6)) flee(p, point);
  }
}
function flee(p, from) {
  if (p.state === 'flee' || !p.alive) return;
  if (p.target && game.alerted === false) { game.alerted = true; toast('O alvo percebeu!', 'bad'); }
  p.state = 'flee'; p.runSpeed = rr(4, 5.2); p.fleeT = p.target ? 7.5 : rr(4, 7);
  let h = Math.atan2(p.pos.x - from.x, p.pos.z - from.z);
  if (p.onSidewalk) h = (p.pos.z - from.z) > 0 ? 0 : Math.PI;
  setHeading(p, h + rr(-0.3, 0.3));
}

/* ================= placas de aço (treino) ================= */
function plateTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 128; const x = c.getContext('2d');
  x.fillStyle = '#eeeeea'; x.fillRect(0, 0, 128, 128);
  for (const [r, col] of [[60, '#c8261e'], [44, '#eeeeea'], [28, '#c8261e'], [12, '#eeeeea']]) { x.fillStyle = col; x.beginPath(); x.arc(64, 64, r, 0, Math.PI * 2); x.fill(); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
const plateMat = [new THREE.MeshStandardMaterial({ color: 0x8a8d92, metalness: 0.8, roughness: 0.4 }), new THREE.MeshStandardMaterial({ map: plateTexture(), roughness: 0.55 }), new THREE.MeshStandardMaterial({ color: 0x8a8d92, metalness: 0.8, roughness: 0.4 })];
function makePlate(x, y, z) {
  const root = new THREE.Group();
  const post = new THREE.Mesh(G.post, M.dark); post.position.y = 0.7; post.castShadow = true; root.add(post);
  const swing = new THREE.Group(); swing.position.y = 1.4; root.add(swing);
  const disc = new THREE.Mesh(G.plate, plateMat); disc.rotation.x = Math.PI / 2; disc.position.y = 0.36; disc.castShadow = true; swing.add(disc);
  root.position.set(x, y, z);
  root.lookAt(PLAYER.x, y, PLAYER.z);
  scene.add(root);
  return { root, swing, isPlate: true, alive: true, pos: root.position, vel: V3(), target: true, swingV: 0, swingA: 0 };
}

/* ================= balística ================= */
const V0 = 820, GRAV = 9.81, WIND_K = 1.6;
const ZERO = 0.5 * GRAV * (100 / V0) ** 2 / 100; // ângulo para zerar a 100 m
function trajectory(origin, dir, wind, maxT = 1.6) {
  const pts = [{ p: origin.clone(), t: 0 }], dt = 1 / 500;
  const p = origin.clone(), v = dir.clone().multiplyScalar(V0);
  for (let t = dt; t <= maxT; t += dt) {
    v.y -= GRAV * dt; v.x += wind.x * WIND_K * dt; v.z += wind.z * WIND_K * dt;
    p.addScaledVector(v, dt);
    pts.push({ p: p.clone(), t });
    if (p.y < -2) break;
  }
  return pts;
}
// queda em "pontos" (milésimos) para o cartão de tiro
function dropMils(d, windSpeed = 0) {
  const t = d / V0; const drop = 0.5 * GRAV * t * t - d * ZERO; const drift = 0.5 * windSpeed * WIND_K * t * t;
  return { drop: drop / d * 1000, drift: drift / d * 1000 };
}
function rayAABB(o, d, b, maxT) {
  let t0 = 0, t1 = maxT;
  for (const k of ['x', 'y', 'z']) {
    const inv = 1 / d[k]; let a = (b.min[k] - o[k]) * inv, c = (b.max[k] - o[k]) * inv;
    if (a > c) [a, c] = [c, a];
    t0 = Math.max(t0, a); t1 = Math.min(t1, c); if (t0 > t1) return Infinity;
  }
  return t0;
}
function groundAt(x, z) { for (const p of pads) if (x > p.x0 && x < p.x1 && z > p.z0 && z < p.z1) return 0.15; return 0; }
// distância segmento-segmento (Ericson); devolve [dist², s no 1º]
function segSeg(p1, q1, p2, q2) {
  const d1 = _a.subVectors(q1, p1), d2 = _b.subVectors(q2, p2), r = _c.subVectors(p1, p2);
  const a = d1.dot(d1), e = d2.dot(d2), f = d2.dot(r); let s, t;
  if (e <= 1e-9) { s = clamp(-d1.dot(r) / a, 0, 1); t = 0; }
  else { const c = d1.dot(r), b = d1.dot(d2), den = a * e - b * b; s = den > 1e-9 ? clamp((b * f - c * e) / den, 0, 1) : 0; t = (b * s + f) / e; if (t < 0) { t = 0; s = clamp(-c / a, 0, 1); } else if (t > 1) { t = 1; s = clamp((b - c) / a, 0, 1); } }
  const c1 = _d.copy(p1).addScaledVector(d1, s), c2 = _e.copy(p2).addScaledVector(d2, t);
  return [c1.distanceToSquared(c2), s];
}
const _a = V3(), _b = V3(), _c = V3(), _d = V3(), _e = V3();
// testa um segmento contra pessoas/placas; devolve {s, who, part}
function hitPeople(a, b, tMid) {
  let best = null;
  for (const p of people) {
    if (!p.alive || p.state === 'gone') continue;
    const base = _f.copy(p.pos).addScaledVector(p.vel, tMid);
    if (Math.abs(base.x - a.x) > 300 && Math.abs(base.x - b.x) > 300) continue;
    if (p.isPlate) {
      const c = V3(base.x, base.y + 1.76, base.z);
      const [d2, s] = segSeg(a, b, c, c);
      if (d2 < 0.36 * 0.36 && (!best || s < best.s)) best = { s, who: p, part: 'plate' };
      continue;
    }
    const k = p.scale, ho = p.headOff || _hp.set(0, 1.72 * k, 0);
    const hc = V3(base.x + ho.x, base.y + ho.y, base.z + ho.z);
    let [d2, s] = segSeg(a, b, hc, hc);
    if (d2 < (0.125 * k) ** 2 && (!best || s < best.s)) { best = { s, who: p, part: 'head' }; continue; }
    [d2, s] = segSeg(a, b, V3(base.x + ho.x * 0.7, base.y + ho.y * 0.55, base.z + ho.z * 0.7), V3(base.x + ho.x * 0.9, base.y + ho.y - 0.27 * k, base.z + ho.z * 0.9));
    if (d2 < (0.21 * k) ** 2 && (!best || s < best.s)) { best = { s, who: p, part: 'body' }; continue; }
    [d2, s] = segSeg(a, b, V3(base.x, base.y + 0.1, base.z), V3(base.x + ho.x * 0.5, base.y + ho.y * 0.55, base.z + ho.z * 0.5));
    if (d2 < (0.16 * k) ** 2 && (!best || s < best.s)) best = { s, who: p, part: 'body' };
  }
  return best;
}
const _f = V3();
function castShot(origin, dir) {
  const pts = trajectory(origin, dir, game.wind);
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1].p, b = pts[i].p, seg = _g.subVectors(b, a), len = seg.length(), d = seg.clone().divideScalar(len);
    let tObs = Infinity;
    for (const o of obstacles) { if (o.self) continue; const t = rayAABB(a, d, o, len); if (t < tObs) tObs = t; }
    const gy = groundAt(b.x, b.z);
    if (b.y < gy) { const t = (a.y - gy) / (a.y - b.y) * len; if (t < tObs) tObs = t; }
    const ph = hitPeople(a, b, pts[i].t);
    if (ph && ph.s * len <= tObs) {
      const pt = a.clone().addScaledVector(d, ph.s * len);
      return { pts: pts.slice(0, i), end: pt, t: lerp(pts[i - 1].t, pts[i].t, ph.s), who: ph.who, part: ph.part, dir: d };
    }
    if (tObs < Infinity) { const pt = a.clone().addScaledVector(d, tObs); return { pts: pts.slice(0, i), end: pt, t: lerp(pts[i - 1].t, pts[i].t, tObs / len), dir: d }; }
  }
  const last = pts[pts.length - 1];
  return { pts, end: last.p, t: last.t, dir: dir.clone(), lost: true };
}
const _g = V3();
// telêmetro: o que está no centro da mira
function rangefind(o, d) {
  let best = 3000, who = null;
  for (const b of obstacles) { if (b.self) continue; const t = rayAABB(o, d, b, best); if (t < best) best = t; }
  if (d.y < 0) { const t = (o.y - 0.15) / -d.y; if (t < best) best = t; }
  const far = o.clone().addScaledVector(d, best);
  const ph = hitPeople(o, far, 0);
  if (ph) { best *= ph.s; who = ph.who; }
  return { dist: best, who };
}

/* ================= missões ================= */
const MISSIONS = [
  { name: 'Calibragem', text: 'Derrube as 3 placas de aço nos terraços. A bala cai com a distância: use o cartão de tiro e os pontos abaixo do centro da mira.',
    wind: [0, 0.6], time: 150, ammo: 6, crowd: 26, targets: [{ kind: 'plate', dist: 110 }, { kind: 'plate', dist: 215 }, { kind: 'plate', dist: 320 }] },
  { name: 'O Informante', text: 'Um informante da quadrilha fala ao telefone num terraço, com dois comparsas. Não acerte quem não é o alvo.',
    wind: [0.5, 1.5], time: 100, ammo: 3, crowd: 30, targets: [{ kind: 'person', look: 'red', where: 'roof', dist: 170, act: 'phone', company: 2 }] },
  { name: 'Hora do Almoço', text: 'O contador do bando caminha pela calçada da avenida no meio do povo. Ele está andando: mire um pouco à frente.',
    wind: [1, 2.5], time: 110, ammo: 3, crowd: 48, targets: [{ kind: 'person', look: 'yellowcap', where: 'sidewalk', dist: 240, act: 'walk' }] },
  { name: 'Guarda Alta', text: 'Três seguranças armados vigiam um terraço. Quando o primeiro cair, os outros correm: seja rápido.',
    wind: [1.5, 3], time: 90, ammo: 6, crowd: 30, targets: [{ kind: 'person', look: 'guard', where: 'roof', dist: 290, act: 'patrol', count: 3 }] },
  { name: 'A Praça', text: 'O chefe do bando passeia pela praça da fonte, cercado de gente.',
    wind: [2, 4], time: 110, ammo: 3, crowd: 60, targets: [{ kind: 'person', look: 'orange', where: 'plaza', dist: 270, act: 'wander' }] },
  { name: 'Longe Demais', text: 'O último alvo observa a cidade de um terraço distante. Vento forte: corrija para o lado.',
    wind: [4, 6.5], time: 120, ammo: 3, crowd: 36, targets: [{ kind: 'person', look: 'purple', where: 'roof', dist: 470, act: 'idle' }] },
];
const UPGRADES = [
  { id: 'zoom', name: 'Luneta', desc: 'Zoom máximo', vals: [8, 12, 16, 22], fmt: (v) => v + 'x', cost: [300, 700, 1400] },
  { id: 'stab', name: 'Bipé e coronha', desc: 'Menos balanço da mira', vals: [1, 0.75, 0.55, 0.4], fmt: (v) => Math.round((1 - v) * 100) + '% mais firme', cost: [250, 600, 1200] },
  { id: 'breath', name: 'Fôlego', desc: 'Tempo segurando a respiração', vals: [3, 4.5, 6, 8], fmt: (v) => v + ' s', cost: [200, 500, 1000] },
  { id: 'calc', name: 'Calculadora balística', desc: 'Ponto vermelho mostra onde a bala vai cair', vals: [0, 1], fmt: (v) => (v ? 'instalada' : 'não tem'), cost: [1500] },
];
const SAVE_KEY = 'mirafria_v1';
const save = Object.assign({ coins: 0, stars: [], up: { zoom: 0, stab: 0, breath: 0, calc: 0 } }, JSON.parse(localStorage.getItem(SAVE_KEY) || '{}'));
const persist = () => localStorage.setItem(SAVE_KEY, JSON.stringify(save));
const upv = (id) => UPGRADES.find((u) => u.id === id).vals[save.up[id] || 0];

const game = {
  state: 'menu', mi: 0, yaw: 0, pitch: -0.1, scoped: false, zoom: 6, wind: V3(), time: 0, ammo: 0, shots: 0, hits: 0, heads: 0, misses: 0,
  alerted: false, escaped: false, targets: [], breath: 1, holding: false, exhaust: 0, recoil: 0, cycle: 0, timeScale: 1, cam: null, zoneOff: V3(), ended: false,
};
window.__game = game;

function roofSpot(dist, used) {
  const cand = buildings.filter((b) => b.h < 38 && !used.includes(b) && (b.x1 - b.x0) > 8 && (b.z1 - b.z0) > 8)
    .map((b) => ({ b, e: Math.abs(Math.hypot(b.cx - PLAYER.x, b.cz - PLAYER.z) - dist) }))
    .sort((a, b) => a.e - b.e);
  for (const { b } of cand.slice(0, 40)) {
    const tgt = V3(b.cx, b.h + 1.2, b.cz), d = tgt.clone().sub(PLAYER), len = d.length(); d.divideScalar(len);
    let ok = true;
    for (const o of obstacles) { if (o.self) continue; if (rayAABB(PLAYER, d, o, len - 0.5) < len - 0.6) { ok = false; break; } }
    if (ok) { used.push(b); return b; }
  }
  return cand[0].b;
}
function startMission(i) {
  R = mulberry(1000 + i * 77 + Math.floor(Math.random() * 1e6));
  removePeople();
  const m = MISSIONS[i];
  Object.assign(game, { mi: i, state: 'play', yaw: 0, pitch: -0.12, scoped: false, time: m.time, ammo: m.ammo, shots: 0, hits: 0, heads: 0, misses: 0,
    alerted: false, escaped: false, targets: [], breath: 1, holding: false, exhaust: 0, recoil: 0, cycle: 0, timeScale: 1, cam: null, ended: false, civHit: false });
  game.zoom = Math.min(6, upv('zoom'));
  const ws = rr(m.wind[0], m.wind[1]), sgn = R() < 0.5 ? -1 : 1;
  game.wind.set(sgn * ws, 0, rr(-0.3, 0.3) * ws);
  // multidão
  for (let k = 0; k < m.crowd; k++) {
    const p = makePerson(civLook());
    const r = R();
    if (r < 0.62) { placeOnSidewalk(p, rr(-600, -60)); p.onSidewalk = true; p.state = R() < 0.85 ? 'walk' : 'idle'; p.speed = rr(1.1, 1.6); if (p.state === 'idle' && R() < 0.5) p.act = 'phone'; }
    else { p.pos.set(rr(-70, 70), 0.15, rr(-318, -222)); p.area = { x0: -78, x1: 78, z0: -320, z1: -220 }; p.state = R() < 0.75 ? 'wander' : 'idle'; p.speed = rr(1, 1.5); setHeading(p, rr(0, 6.28)); if (p.state === 'idle' && R() < 0.4) p.act = 'phone'; }
    people.push(p);
  }
  const used = [];
  for (const t of m.targets) {
    if (t.kind === 'plate') {
      const b = roofSpot(t.dist, used);
      const pl = makePlate(b.cx, b.h, b.cz); people.push(pl); game.targets.push(pl);
      continue;
    }
    const n = t.count || 1;
    let b = null;
    if (t.where === 'roof') b = roofSpot(t.dist, used);
    for (let k = 0; k < n; k++) {
      const p = makePerson(LOOKS[t.look]); p.target = true; p.act = t.act;
      if (t.where === 'roof') {
        p.pos.set(b.cx + rr(-2, 2), b.h, b.cz + rr(-2, 2));
        p.area = { x0: b.x0 + 1, x1: b.x1 - 1, z0: b.z0 + 1, z1: b.z1 - 1 };
        if (t.act === 'patrol') {
          p.state = 'patrol'; p.speed = rr(0.9, 1.2); p.pi = 0;
          const ax = (b.x1 - b.x0) / 2 - 2, az = (b.z1 - b.z0) / 2 - 2;
          p.route = [V3(b.cx - ax, b.h, b.cz - az), V3(b.cx + ax, b.h, b.cz - az), V3(b.cx + ax, b.h, b.cz + az), V3(b.cx - ax, b.h, b.cz + az)];
          if (k % 2) p.route.reverse(); p.pi = k % 4; p.pos.copy(p.route[p.pi]);
        } else { p.state = 'idle'; setHeading(p, Math.atan2(PLAYER.x - p.pos.x, PLAYER.z - p.pos.z) + rr(-1.2, 1.2)); }
      } else if (t.where === 'sidewalk') {
        placeOnSidewalk(p, -t.dist); p.onSidewalk = true; p.state = 'walk'; p.speed = 1.35; setHeading(p, Math.PI); // vem em direção ao atirador... devagar
        if (R() < 0.5) setHeading(p, 0);
      } else if (t.where === 'plaza') {
        p.pos.set(rr(-20, 20), 0.15, -t.dist); p.area = { x0: -32, x1: 32, z0: -312, z1: -232 }; p.state = 'wander'; p.speed = 1.15;
      }
      people.push(p); game.targets.push(p);
      for (let c = 0; c < (t.company || 0); c++) {
        const q = makePerson(civLook()); q.pos.set(p.pos.x + rr(-2.5, 2.5), p.pos.y, p.pos.z + rr(-2.5, 2.5)); q.area = p.area; q.state = 'idle';
        setHeading(q, Math.atan2(p.pos.x - q.pos.x, p.pos.z - q.pos.z)); people.push(q);
      }
    }
  }
  for (const p of people) if (!p.isPlate) { updatePerson(p, 0.001); p.mixer.update(0.001); }
  game.zoneOff.set(rr(-7, 7), 0, rr(-7, 7));
  setScoped(false);
  showScreen(null); $('hud').hidden = false;
  $('mName').textContent = `Missão ${i + 1} • ${m.name}`;
  buildDope();
  updateHud();
}
function targetsLeft() { return game.targets.filter((t) => t.alive).length; }
function endMission(win, reason) {
  if (game.ended) return; game.ended = true;
  setTimeout(() => {
    if (game.cam) endBulletCam();
    game.state = 'result'; rifle.visible = false; setScoped(false); $('hud').hidden = true; $('zone').hidden = true;
    const m = MISSIONS[game.mi];
    let stars = 0, coins = 0, txt = reason;
    if (win) {
      const humans = game.targets.filter((t) => !t.isPlate).length;
      stars = 1 + (game.misses === 0 ? 1 : 0) + ((humans ? game.heads >= humans : game.time > m.time * 0.5) ? 1 : 0);
      coins = 150 + game.mi * 60 + game.heads * 40 + (stars - 1) * 50;
      save.coins += coins; save.stars[game.mi] = Math.max(save.stars[game.mi] || 0, stars); persist();
      txt = `${game.hits} acerto(s) em ${game.shots} tiro(s)` + (game.heads ? ` • ${game.heads} na cabeça` : '') + ` • +${coins} ◆`;
    }
    $('rTitle').textContent = win ? 'Missão cumprida' : 'Missão falhou';
    $('rStars').innerHTML = win ? [0, 1, 2].map((k) => `<span class="${k < stars ? '' : 'off'}">★</span>`).join('') : '';
    $('rText').textContent = txt;
    $('rNext').hidden = !win || game.mi >= MISSIONS.length - 1;
    showScreen('result');
  }, game.state === 'cam' ? 3600 : win ? 1300 : 900);
}

/* ================= tiro ================= */
const viewDir = V3(), aimDir = V3();
function aimAngles() {
  const t = performance.now() / 1000;
  const stab = upv('stab');
  let amp = (game.scoped ? 0.0011 : 0.002) * stab;
  if (game.holding && game.breath > 0) amp *= 0.12;
  if (game.exhaust > 0) amp *= 2.2;
  const beat = game.holding ? Math.max(0, Math.sin(t * 7.5)) ** 8 * 0.00025 : 0;
  return {
    yaw: game.yaw + amp * (Math.sin(t * 0.83) * 0.7 + Math.sin(t * 1.91 + 1) * 0.3),
    pitch: game.pitch + game.recoil + amp * (Math.sin(t * 1.13 + 2) * 0.6 + Math.sin(t * 2.37) * 0.4) + beat,
  };
}
const dirFrom = (yaw, pitch, out) => out.set(-Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch));
function fire() {
  if (game.state !== 'play' || game.cycle > 0 || game.ammo <= 0 || game.ended) return;
  const a = aimAngles();
  dirFrom(a.yaw, a.pitch + ZERO, aimDir);
  game.ammo--; game.shots++; game.cycle = 1.25; game.recoil = game.scoped ? 0.03 : 0.05;
  sfx.shot();
  flash();
  const res = castShot(PLAYER, aimDir);
  if (res.who) {
    const p = res.who;
    if (p.isPlate) {
      p.alive = false; game.hits++; p.swingV = 9;
      setTimeout(() => { sfx.ding(); toast(`Placa derrubada • ${Math.round(res.end.distanceTo(PLAYER))} m`, 'good'); puff(res.end, 0.22, 0xd8d8d0); }, res.t * 1000 + Math.hypot(res.end.x, res.end.z) / 343 * 300);
      if (!targetsLeft()) endMission(true);
      else if (game.ammo <= 0) endMission(false, 'Acabou a munição.');
      return;
    }
    // trava a vítima onde a bala a encontra e chama a câmera da bala
    p.pos.addScaledVector(p.vel, res.t); p.vel.set(0, 0, 0); p.frozen = true;
    startBulletCam(res);
  } else {
    game.misses++;
    setTimeout(() => { puff(res.end, 0.6); sfx.thud(res.end.distanceTo(PLAYER)); }, res.t * 1000);
    setTimeout(() => panicAround(res.end, 14), res.t * 1000 + 250);
    if (game.ammo <= 0 && targetsLeft()) setTimeout(() => endMission(false, 'Acabou a munição.'), 1600);
  }
}
function applyHit(res) {
  const p = res.who;
  p.alive = false;
  setHeading(p, Math.atan2(-res.dir.x, -res.dir.z)); // cai para trás, empurrado pela bala
  const d = p.actions.Death01; d.setLoop(THREE.LoopOnce, 1); d.clampWhenFinished = true;
  playAnim(p, 'Death01', 0.08, 1.1);
  game.hits++;
  if (p.target) {
    if (res.part === 'head') { game.heads++; toast('NA CABEÇA!', 'good'); } else toast('Alvo abatido', 'good');
    panicAround(p.pos, 22, p);
    for (const t of game.targets) if (t.alive && t !== p && Math.hypot(t.pos.x - p.pos.x, t.pos.z - p.pos.z) < 40) flee(t, p.pos);
    if (!targetsLeft()) endMission(true);
    else if (game.ammo <= 0) endMission(false, 'Acabou a munição.');
  } else {
    game.civHit = true; toast('Inocente atingido!', 'bad');
    panicAround(p.pos, 30, p);
    endMission(false, 'Você acertou uma pessoa inocente. Identifique bem o alvo antes de atirar.');
  }
}

/* ================= câmera da bala ================= */
const bulletMesh = new THREE.Group();
{
  const body = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.018, 0.07, 14), M.bullet); body.rotation.x = -Math.PI / 2;
  const tip = new THREE.Mesh(new THREE.ConeGeometry(0.012, 0.04, 14), M.bullet); tip.rotation.x = -Math.PI / 2; tip.position.z = -0.055;
  const trail = new THREE.Mesh(new THREE.ConeGeometry(0.03, 2.4, 12, 1, true), M.trail); trail.rotation.x = -Math.PI / 2; trail.position.z = 1.22;
  bulletMesh.add(body, tip, trail);
  bulletMesh.visible = false; scene.add(bulletMesh);
}
const rings = [];
function startBulletCam(res) {
  game.state = 'cam';
  game.cam = { res, u: 0, real: 0, dur: 1.9 + Math.min(1, res.t * 1.2), done: false, after: 0, lastRing: 0 };
  setScoped(false, true);
  rifle.visible = false;
  bulletMesh.visible = true;
  $('hud').hidden = true; $('zone').hidden = true; $('skip').hidden = false;
  sfx.whoosh();
}
const _cp = V3(), _cl = V3();
function samplePath(pts, t, out) {
  let i = 1; while (i < pts.length - 1 && pts[i].t < t) i++;
  const a = pts[i - 1], b = pts[i]; const k = clamp((t - a.t) / Math.max(1e-6, b.t - a.t), 0, 1);
  return out.lerpVectors(a.p, b.p, k);
}
function updateBulletCam(dtReal) {
  const c = game.cam, res = c.res;
  if (!c.done) {
    c.real += dtReal;
    const u = clamp(c.real / c.dur, 0, 1);
    const e = 1 - Math.pow(1 - u, 2.2); // rápido no começo, lento perto do alvo
    const t = e * res.t;
    const pos = t >= res.t ? _cp.copy(res.end) : samplePath(res.pts.concat([{ p: res.end, t: res.t }]), t, _cp);
    bulletMesh.position.copy(pos);
    bulletMesh.lookAt(pos.clone().add(res.dir));
    bulletMesh.rotateZ(c.real * 20);
    const side = V3(-res.dir.z, 0, res.dir.x).normalize();
    const swing = Math.max(0, (u - 0.7) / 0.3);
    camera.position.copy(pos).addScaledVector(res.dir, -0.55 - swing * 1.5).addScaledVector(side, 0.22 + swing * 1.4).add(V3(0, 0.07 + swing * 0.3, 0));
    camera.lookAt(_cl.copy(pos).addScaledVector(res.dir, 2));
    camera.fov = 42; camera.updateProjectionMatrix();
    if (c.real - c.lastRing > 0.12 && u < 0.9) { c.lastRing = c.real; addRing(pos, res.dir); }
    game.timeScale = 0.03;
    if (u >= 1) { c.done = true; bulletMesh.visible = false; applyHit(res); sfx.impact(); c.after = 0; }
  } else {
    c.after += dtReal; game.timeScale = c.after < 1.4 ? 0.45 : 1;
    const p = res.who.pos, side = V3(-res.dir.z, 0, res.dir.x).normalize();
    const ang = c.after * 0.35;
    _cp.copy(p).addScaledVector(res.dir, -3.2).addScaledVector(side, 2.4).add(V3(0, 1.6, 0));
    camera.position.lerp(_cp.sub(p).applyAxisAngle(V3(0, 1, 0), ang).add(p), 0.08);
    camera.lookAt(p.x, p.y + 0.8, p.z);
    if (c.after > 2.3) endBulletCam();
  }
}
function endBulletCam() {
  if (!game.cam) return;
  if (!game.cam.done) { game.cam.done = true; bulletMesh.visible = false; applyHit(game.cam.res); }
  game.cam = null; game.timeScale = 1; $('skip').hidden = true;
  rings.forEach((r) => scene.remove(r.m)); rings.length = 0;
  if (game.ended) { game.state = 'play'; return; }
  game.state = 'play'; $('hud').hidden = false; rifle.visible = true;
}
const ringGeo = new THREE.TorusGeometry(0.06, 0.006, 6, 24);
function addRing(pos, dir) {
  const m = new THREE.Mesh(ringGeo, M.trail.clone()); m.position.copy(pos); m.lookAt(pos.clone().add(dir)); scene.add(m);
  rings.push({ m, t: 0 });
}

/* ================= partículas de poeira ================= */
const puffs = [];
const puffGeo = new THREE.SphereGeometry(1, 8, 6);
function puff(at, size = 0.5, color) {
  for (let i = 0; i < 7; i++) {
    const mat = M.puff.clone(); if (color) mat.color.set(color);
    const m = new THREE.Mesh(puffGeo, mat); m.position.copy(at); m.scale.setScalar(size * 0.2); scene.add(m);
    puffs.push({ m, v: V3(rr(-1, 1), rr(0.5, 2.2), rr(-1, 1)).multiplyScalar(size * 1.6), t: 0, s: size });
  }
}
function updateFx(dt, dtReal) {
  for (let i = puffs.length - 1; i >= 0; i--) {
    const p = puffs[i]; p.t += dt; p.m.position.addScaledVector(p.v, dt); p.v.multiplyScalar(1 - dt * 1.5);
    p.m.scale.setScalar(p.s * (0.2 + p.t * 1.2)); p.m.material.opacity = Math.max(0, 0.6 * (1 - p.t / 1.6));
    if (p.t > 1.6) { scene.remove(p.m); puffs.splice(i, 1); }
  }
  for (let i = rings.length - 1; i >= 0; i--) {
    const r = rings[i]; r.t += dtReal; r.m.scale.setScalar(1 + r.t * 6); r.m.material.opacity = Math.max(0, 0.35 * (1 - r.t / 0.6));
    if (r.t > 0.6) { scene.remove(r.m); rings.splice(i, 1); }
  }
  for (const p of people) if (p.isPlate) {
    p.swingV += (-p.swingA * 40 - p.swingV * 2.5) * dt; p.swingA += p.swingV * dt;
    if (!p.alive) p.swingA = Math.max(p.swingA, 0) ; p.swing.rotation.x = Math.min(Math.abs(p.swingA) * 0.12 + (p.alive ? 0 : 1.55), 1.55);
  }
}

/* ================= áudio sintetizado ================= */
const sfx = (() => {
  let ac = null, noiseBuf = null, amb = null;
  const unlock = () => {
    if (!ac) { try { ac = new (window.AudioContext || window.webkitAudioContext)(); } catch { return; } const n = ac.sampleRate * 2; noiseBuf = ac.createBuffer(1, n, ac.sampleRate); const d = noiseBuf.getChannelData(0); for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1; startAmb(); }
    if (ac.state === 'suspended') ac.resume();
  };
  addEventListener('pointerdown', unlock); addEventListener('keydown', unlock);
  function noise(t0, dur, freq, type, gain, q = 0.7) {
    const s = ac.createBufferSource(); s.buffer = noiseBuf; const f = ac.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
    const g = ac.createGain(); g.gain.setValueAtTime(gain, t0); g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    s.connect(f).connect(g).connect(ac.destination); s.start(t0, Math.random()); s.stop(t0 + dur + 0.05); return f;
  }
  function tone(t0, dur, f0, f1, gain, type = 'sine') {
    const o = ac.createOscillator(); o.type = type; o.frequency.setValueAtTime(f0, t0); o.frequency.exponentialRampToValueAtTime(f1, t0 + dur);
    const g = ac.createGain(); g.gain.setValueAtTime(gain, t0); g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    o.connect(g).connect(ac.destination); o.start(t0); o.stop(t0 + dur + 0.05);
  }
  function startAmb() {
    const s = ac.createBufferSource(); s.buffer = noiseBuf; s.loop = true; const f = ac.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 380;
    const g = ac.createGain(); g.gain.value = 0.045; s.connect(f).connect(g).connect(ac.destination); s.start(); amb = { f, g };
  }
  return {
    unlock,
    shot() { if (!ac) return; const t = ac.currentTime; noise(t, 0.35, 2400, 'lowpass', 0.9); tone(t, 0.25, 140, 40, 0.8); noise(t + 0.32, 1.1, 700, 'lowpass', 0.22); noise(t + 0.75, 1.3, 500, 'lowpass', 0.1);
      noise(t + 0.55, 0.05, 3000, 'highpass', 0.25, 2); noise(t + 0.85, 0.06, 2500, 'highpass', 0.25, 2); },
    ding() { if (!ac) return; const t = ac.currentTime; tone(t, 0.9, 1250, 1210, 0.25); tone(t, 0.6, 2730, 2700, 0.08); },
    thud(d) { if (!ac) return; const t = ac.currentTime + Math.min(1.2, d / 343); noise(t, 0.12, 900, 'bandpass', Math.max(0.05, 0.4 - d / 1500), 1.4); },
    impact() { if (!ac) return; const t = ac.currentTime; tone(t, 0.3, 90, 40, 0.6); noise(t, 0.2, 600, 'lowpass', 0.4); },
    whoosh() { if (!ac) return; const t = ac.currentTime; const f = noise(t, 2.2, 600, 'bandpass', 0.25, 3); f.frequency.exponentialRampToValueAtTime(2400, t + 2); },
    heart() { if (!ac) return; const t = ac.currentTime; tone(t, 0.12, 60, 40, 0.35); tone(t + 0.22, 0.12, 55, 38, 0.25); },
    click() { if (!ac) return; noise(ac.currentTime, 0.04, 2500, 'highpass', 0.2, 2); },
    setWind(w) { if (amb) amb.g.gain.value = 0.035 + w * 0.006; },
  };
})();

/* ================= HUD e telas ================= */
function showScreen(id) { for (const s of ['menu', 'brief', 'result', 'pauseBox']) $(s).hidden = s !== id; }
let toastT = 0;
function toast(msg, kind = '') { const t = $('toast'); t.textContent = msg; t.className = 'show ' + kind; toastT = 1.6; }
function flash() { const f = $('flash'); f.style.transition = 'none'; f.style.opacity = game.scoped ? '0.35' : '1'; requestAnimationFrame(() => { f.style.transition = 'opacity .25s'; f.style.opacity = '0'; }); }
function buildDope() {
  const rows = [100, 200, 300, 400, 500].map((d) => { const k = dropMils(d, 1); return `<tr><td>${d} m</td><td>${k.drop.toFixed(1)}</td><td>${k.drift.toFixed(2)}</td></tr>`; }).join('');
  $('dope').innerHTML = `<b>Cartão de tiro</b><table><tr><td></td><td>queda</td><td>vento 1 m/s</td></tr>${rows}</table><small style="opacity:.6">em pontos da mira</small>`;
}
function updateHud() {
  const m = Math.max(0, game.time), mm = Math.floor(m / 60), ss = Math.floor(m % 60);
  $('timer').textContent = `${mm}:${String(ss).padStart(2, '0')}`; $('timer').classList.toggle('low', m < 15);
  $('ammo').textContent = '▮'.repeat(game.ammo) + '▯'.repeat(Math.max(0, MISSIONS[game.mi].ammo - game.ammo));
  const ws = Math.hypot(game.wind.x, game.wind.z);
  $('windTxt').textContent = ws.toFixed(1) + ' m/s';
  $('windArrow').style.transform = `rotate(${Math.atan2(-game.wind.z, game.wind.x) * -180 / Math.PI}deg)`;
  $('zoomTxt').textContent = game.scoped ? game.zoom.toFixed(1) + 'x' : '—';
  const left = targetsLeft(), tot = game.targets.length;
  const m0 = MISSIONS[game.mi].targets[0];
  $('mObj').textContent = m0.kind === 'plate' ? `Placas: ${tot - left}/${tot}` : `Alvo: ${LOOKS[m0.look].label}` + (tot > 1 ? ` • ${tot - left}/${tot}` : '');
  $('hint').textContent = game.cycle > 0 ? 'Recarregando…' : game.scoped ? (game.breath < 0.2 && !game.holding ? 'Sem fôlego' : '') : 'Use a luneta para mirar';
  const bb = $('breathBar'); bb.style.width = (game.breath * 100) + '%'; bb.classList.toggle('out', game.exhaust > 0);
  $('btnFire').disabled = game.cycle > 0 || game.ammo <= 0;
  sfx.setWind(ws);
}
function setScoped(on, silent) {
  game.scoped = on;
  $('scope').hidden = !on; $('zoom').hidden = !on; rifle.visible = !on && game.state !== 'cam';
  $('btnScope').classList.toggle('on', on);
  $('dope').hidden = !on;
  if (!silent) sfx.click();
  drawReticle();
}
function renderMenu() {
  $('coins').textContent = save.coins;
  $('missions').innerHTML = MISSIONS.map((m, i) => {
    const st = save.stars[i] || 0, locked = i > 0 && !save.stars[i - 1];
    return `<button class="card" data-m="${i}" ${locked ? 'disabled' : ''}><small>MISSÃO ${i + 1}${locked ? ' • BLOQUEADA' : ''}</small><b>${m.name}</b><span class="st">${'★'.repeat(st)}${'☆'.repeat(3 - st)}</span></button>`;
  }).join('');
  $('shop').innerHTML = UPGRADES.map((u) => {
    const lv = save.up[u.id] || 0, max = u.vals.length - 1, cost = u.cost[lv];
    return `<div class="card"><small>${u.desc.toUpperCase()}</small><b>${u.name}</b><div class="lv">${u.vals.slice(1).map((_, k) => `<i class="${k < lv ? 'on' : ''}"></i>`).join('')}</div><p>Agora: ${u.fmt(u.vals[lv])}${lv < max ? ` → ${u.fmt(u.vals[lv + 1])}` : ''}</p>` +
      (lv < max ? `<button data-u="${u.id}" ${save.coins < cost ? 'disabled' : ''}>Melhorar ◆ ${cost}</button>` : `<button disabled>Máximo</button>`) + '</div>';
  }).join('');
}
$('missions').addEventListener('click', (e) => { const b = e.target.closest('[data-m]'); if (b) openBrief(+b.dataset.m); });
$('shop').addEventListener('click', (e) => {
  const b = e.target.closest('[data-u]'); if (!b) return;
  const u = UPGRADES.find((x) => x.id === b.dataset.u), lv = save.up[u.id] || 0;
  if (save.coins >= u.cost[lv]) { save.coins -= u.cost[lv]; save.up[u.id] = lv + 1; persist(); renderMenu(); sfx.ding(); }
});
function openBrief(i) {
  const m = MISSIONS[i]; game.state = 'brief'; game.mi = i;
  $('bNum').textContent = `Missão ${i + 1} de ${MISSIONS.length}`; $('bName').textContent = m.name; $('bText').textContent = m.text;
  const t = m.targets[0];
  const facts = [];
  if (t.kind === 'person') facts.push(`<span><i class="sw" style="background:${LOOKS[t.look].sw}"></i>Alvo: ${LOOKS[t.look].label}${t.count > 1 ? ` (${t.count})` : ''}</span>`);
  else facts.push(`<span>${m.targets.length} placas</span>`);
  facts.push(`<span>Distância ~${t.dist}${m.targets.length > 1 && t.kind === 'plate' ? '–' + m.targets[m.targets.length - 1].dist : ''} m</span>`, `<span>Vento ${m.wind[0]}–${m.wind[1]} m/s</span>`, `<span>${m.ammo} balas</span>`, `<span>${Math.floor(m.time / 60)}:${String(m.time % 60).padStart(2, '0')}</span>`);
  $('bFacts').innerHTML = facts.join('');
  showScreen('brief');
}
function toMenu() { game.state = 'menu'; rifle.visible = false; removePeople(); setScoped(false, true); $('hud').hidden = true; $('zone').hidden = true; renderMenu(); showScreen('menu'); }
$('bBack').onclick = toMenu;
$('bGo').onclick = () => startMission(game.mi);
$('rMenu').onclick = toMenu;
$('rRetry').onclick = () => openBrief(game.mi);
$('rNext').onclick = () => openBrief(game.mi + 1);
$('btnPause').onclick = () => { if (game.state === 'play') { game.state = 'pause'; showScreen('pauseBox'); } };
$('pBack').onclick = () => { game.state = 'play'; showScreen(null); };
$('pQuit').onclick = toMenu;

/* ================= retículo ================= */
const ret = $('ret'), rctx = ret.getContext('2d');
function drawReticle() {
  if (!game.scoped) return;
  const dpr = Math.min(2, devicePixelRatio), w = innerWidth, h = innerHeight;
  ret.width = w * dpr; ret.height = h * dpr; rctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const cx = w / 2, cy = h / 2, r = Math.min(w, h) * 0.47;
  rctx.clearRect(0, 0, w, h);
  rctx.fillStyle = '#000'; rctx.beginPath(); rctx.rect(0, 0, w, h); rctx.arc(cx, cy, r, 0, Math.PI * 2, true); rctx.fill();
  const g = rctx.createRadialGradient(cx, cy, r * 0.72, cx, cy, r); g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(0.85, 'rgba(0,0,0,.45)'); g.addColorStop(1, 'rgba(0,0,0,.95)');
  rctx.fillStyle = g; rctx.beginPath(); rctx.arc(cx, cy, r, 0, Math.PI * 2); rctx.fill();
  const fov = THREE.MathUtils.degToRad(SCOPE_FOV / game.zoom), ppm = (h / 2) / Math.tan(fov / 2) * 0.001; // pixels por milésimo
  rctx.strokeStyle = '#050505'; rctx.fillStyle = '#050505';
  rctx.lineWidth = 1.2; rctx.beginPath(); rctx.moveTo(cx - r, cy); rctx.lineTo(cx + r, cy); rctx.moveTo(cx, cy - r); rctx.lineTo(cx, cy + r); rctx.stroke();
  rctx.lineWidth = 5; const post = Math.max(ppm * 8.5, 60);
  rctx.beginPath(); rctx.moveTo(cx - r, cy); rctx.lineTo(cx - post, cy); rctx.moveTo(cx + post, cy); rctx.lineTo(cx + r, cy); rctx.moveTo(cx, cy + r); rctx.lineTo(cx, cy + post); rctx.stroke();
  const dot = clamp(ppm * 0.12, 1.4, 3.2);
  rctx.font = '600 10px system-ui';
  for (let k = 1; k <= 8; k++) {
    if (k * ppm > post - 4) break;
    rctx.beginPath(); rctx.arc(cx, cy + k * ppm, dot, 0, Math.PI * 2); rctx.fill();
    if (k % 2 === 0 && ppm > 10) rctx.fillText(k, cx + 7, cy + k * ppm + 3);
    for (const s of [-1, 1]) { rctx.beginPath(); rctx.arc(cx + s * k * ppm, cy, dot, 0, Math.PI * 2); rctx.fill(); }
    if (k <= 3) { rctx.beginPath(); rctx.arc(cx, cy - k * ppm, dot, 0, Math.PI * 2); rctx.fill(); }
  }
  rctx.strokeStyle = 'rgba(200,30,20,.9)'; rctx.lineWidth = 1; rctx.beginPath(); rctx.arc(cx, cy, 1.6, 0, Math.PI * 2); rctx.stroke();
}

/* ================= controles ================= */
let drag = null;
canvas.addEventListener('contextmenu', (e) => e.preventDefault());
canvas.addEventListener('pointerdown', (e) => {
  if (game.state === 'cam') { endBulletCam(); return; }
  if (game.state !== 'play') return;
  if (e.button === 2) { setScoped(!game.scoped); return; }
  drag = { id: e.pointerId, x: e.clientX, y: e.clientY, moved: 0, t: performance.now(), type: e.pointerType };
  canvas.setPointerCapture(e.pointerId);
});
canvas.addEventListener('pointermove', (e) => {
  if (!drag || e.pointerId !== drag.id) return;
  const dx = e.clientX - drag.x, dy = e.clientY - drag.y; drag.x = e.clientX; drag.y = e.clientY; drag.moved += Math.abs(dx) + Math.abs(dy);
  const fov = THREE.MathUtils.degToRad(camera.fov), k = fov / innerHeight * (MOBILE ? 1.1 : 0.9);
  game.yaw = clamp(game.yaw + dx * k, -1.5, 1.5); game.pitch = clamp(game.pitch + dy * k, -0.75, 0.3);
});
const endDrag = (e) => {
  if (!drag || e.pointerId !== drag.id) return;
  if (drag.type === 'mouse' && drag.moved < 5 && performance.now() - drag.t < 300 && game.scoped) fire();
  drag = null;
};
canvas.addEventListener('pointerup', endDrag); canvas.addEventListener('pointercancel', endDrag);
addEventListener('wheel', (e) => { if (game.state === 'play' && game.scoped) { setZoom(game.zoom * (e.deltaY > 0 ? 0.9 : 1.11)); } }, { passive: true });
function setZoom(z) { game.zoom = clamp(z, 3, upv('zoom')); $('zoom').value = (game.zoom - 3) / (upv('zoom') - 3); drawReticle(); }
$('zoom').addEventListener('input', (e) => { game.zoom = 3 + e.target.value * (upv('zoom') - 3); drawReticle(); });
$('btnScope').addEventListener('click', () => { if (game.state === 'play') setScoped(!game.scoped); });
$('btnFire').addEventListener('click', fire);
const bBreath = $('btnBreath');
bBreath.addEventListener('pointerdown', (e) => { e.preventDefault(); game.holding = true; });
for (const ev of ['pointerup', 'pointerleave', 'pointercancel']) bBreath.addEventListener(ev, () => { game.holding = false; });
addEventListener('keydown', (e) => {
  if (game.state === 'cam' && (e.code === 'Space' || e.code === 'Enter')) { endBulletCam(); return; }
  if (game.state !== 'play') return;
  if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') game.holding = true;
  if (e.code === 'Space' || e.code === 'KeyF') { e.preventDefault(); fire(); }
  if (e.code === 'KeyQ') setScoped(!game.scoped);
  if (e.code === 'Escape') $('btnPause').click();
  const step = 0.004 / (game.scoped ? game.zoom / 3 : 1);
  if (e.code === 'ArrowLeft') game.yaw += step; if (e.code === 'ArrowRight') game.yaw -= step;
  if (e.code === 'ArrowUp') game.pitch += step; if (e.code === 'ArrowDown') game.pitch -= step;
});
addEventListener('keyup', (e) => { if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') game.holding = false; });
$('skip').addEventListener('click', endBulletCam);

/* ================= laço principal ================= */
let last = performance.now();
let fpsAcc = 0, fpsN = 0, hudT = 0, heartT = 0;
const tmpV = V3(), shadowCenter = V3();
function frame() {
  requestAnimationFrame(frame);
  const now = performance.now(), dtReal = Math.min((now - last) / 1000, 0.05); last = now;
  if (game.state === 'pause') { composer.render(); return; }
  if (game.state === 'cam') updateBulletCam(dtReal);
  const dt = dtReal * game.timeScale;
  camera.updateMatrixWorld(); _pm.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse); frustum.setFromProjectionMatrix(_pm);
  pxPerRad = innerHeight / 2 / Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2);
  for (const p of people) if (!p.isPlate) updatePerson(p, dt);
  updateCars(dt);
  updateFx(dt, dtReal);

  if (game.state === 'play') {
    if (!game.ended) game.time -= dtReal;
    if (game.time <= 0 && !game.ended) endMission(false, 'O tempo acabou.');
    if (game.escaped && !game.ended) endMission(false, 'O alvo fugiu.');
    // fôlego
    if (game.holding && game.exhaust <= 0 && game.breath > 0) {
      game.breath -= dtReal / upv('breath');
      heartT -= dtReal; if (heartT <= 0) { sfx.heart(); heartT = 0.85; }
      if (game.breath <= 0) { game.breath = 0; game.exhaust = 2; }
    } else { game.breath = Math.min(1, game.breath + dtReal * 0.22); }
    if (game.exhaust > 0) game.exhaust -= dtReal;
    if (game.cycle > 0) { const c0 = game.cycle; game.cycle -= dtReal; if (c0 > 0.7 && game.cycle <= 0.7) sfx.click(); if (game.cycle <= 0) sfx.click(); }
    game.recoil *= Math.exp(-dtReal * 6);
    const a = aimAngles();
    camera.position.copy(PLAYER);
    camera.rotation.set(a.pitch, a.yaw, 0);
    const fov = game.scoped ? SCOPE_FOV / game.zoom : BASE_FOV;
    if (Math.abs(camera.fov - fov) > 0.001) { camera.fov = fov; camera.updateProjectionMatrix(); }
    // rifle: balança com o fôlego e cicla o ferrolho
    rifle.position.y = -0.25 - (game.cycle > 0 ? Math.sin(Math.min(1, (1.25 - game.cycle) / 1.25) * Math.PI) * 0.04 : 0);
    // telêmetro
    dirFrom(a.yaw, a.pitch, viewDir);
    const rf = rangefind(PLAYER, viewDir);
    game.aimDist = rf.dist;
    $('dist').textContent = rf.dist < 2000 ? Math.round(rf.dist) + ' m' : '—';
    // calculadora balística
    const dotEl = $('calcDot');
    if (game.scoped && upv('calc') && rf.dist < 1500) {
      dirFrom(a.yaw, a.pitch + ZERO, aimDir);
      const pts = trajectory(PLAYER, aimDir, game.wind, rf.dist / V0 * 1.3 + 0.05);
      let q = pts[pts.length - 1].p;
      for (const s of pts) if (tmpV.subVectors(s.p, PLAYER).dot(viewDir) >= rf.dist) { q = s.p; break; }
      tmpV.copy(q).project(camera);
      dotEl.hidden = false; dotEl.style.left = ((tmpV.x + 1) / 2 * innerWidth) + 'px'; dotEl.style.top = ((1 - tmpV.y) / 2 * innerHeight) + 'px';
    } else dotEl.hidden = true;
    // marcador da zona do alvo
    const tgt = game.targets.find((t) => t.alive && t.state !== 'gone');
    const zone = $('zone');
    if (tgt && !game.scoped) {
      tmpV.copy(tgt.pos).add(game.zoneOff).add(V3(0, 4, 0)).project(camera);
      zone.hidden = tmpV.z > 1; zone.style.left = ((tmpV.x + 1) / 2 * innerWidth) + 'px'; zone.style.top = ((1 - tmpV.y) / 2 * innerHeight) + 'px';
    } else zone.hidden = true;
    shadowCenter.copy(PLAYER).addScaledVector(viewDir, Math.min(rf.dist, 700));
    hudT -= dtReal; if (hudT <= 0) { updateHud(); hudT = 0.1; }
  } else if (game.state === 'menu' || game.state === 'brief' || game.state === 'result') {
    // câmera de vitrine passeando sobre a avenida
    const t = performance.now() / 1000;
    camera.position.set(Math.sin(t * 0.05) * 30, 60 + Math.sin(t * 0.07) * 6, 20);
    camera.rotation.set(-0.16, Math.sin(t * 0.05) * 0.25, 0);
    if (camera.fov !== BASE_FOV) { camera.fov = BASE_FOV; camera.updateProjectionMatrix(); }
    shadowCenter.set(0, 0, -150);
  } else if (game.state === 'cam') {
    shadowCenter.copy(game.cam.res.end);
  }
  // sombra acompanha onde se olha (nítida onde importa)
  const span = game.state === 'cam' ? 40 : game.scoped ? clamp(260 / game.zoom, 18, 90) : 220;
  const sc = sun.shadow.camera, texel = (span * 2) / sun.shadow.mapSize.x;
  shadowCenter.x = Math.round(shadowCenter.x / texel) * texel; shadowCenter.z = Math.round(shadowCenter.z / texel) * texel;
  sun.target.position.copy(shadowCenter); sun.position.copy(shadowCenter).addScaledVector(sunDir, 400);
  if (sc.right !== span) { sc.left = -span; sc.right = span; sc.top = span; sc.bottom = -span; sc.near = 200; sc.far = 700; sc.updateProjectionMatrix(); }

  if (toastT > 0) { toastT -= dtReal; if (toastT <= 0) $('toast').className = ''; }
  grade.uniforms.uTime.value = (now % 10000) / 1000;
  composer.render();
  // resolução adaptativa
  fpsAcc += dtReal; fpsN++;
  if (fpsAcc > 2) {
    const ms = fpsAcc / fpsN * 1000;
    // primeiro sacrifica o AO, depois a resolução
    if (ms > 21 && gtao && gtao.enabled) gtao.enabled = false;
    else if (ms > 21 && pixelRatio > 0.75) setPR(pixelRatio - 0.25);
    else if (ms < 13 && pixelRatio < PR_MAX) setPR(pixelRatio + 0.25);
    else if (ms < 11 && gtao && !gtao.enabled && pixelRatio >= PR_MAX) gtao.enabled = true;
    fpsAcc = 0; fpsN = 0;
  }
}
function setPR(pr) { pixelRatio = pr; renderer.setPixelRatio(pr); composer.setPixelRatio(pr); }
function resize() {
  camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight); composer.setSize(innerWidth, innerHeight); drawReticle();
}
addEventListener('resize', resize);

buildCity();
buildCars();
updateCars(0);
manager.onLoad = () => {
  const l = $('loading'); l.style.opacity = '0'; setTimeout(() => l.remove(), 500);
};
rifle.visible = false; renderMenu(); showScreen('menu');
$('ver').textContent = 'v' + APP_VERSION;
// no celular, pelo navegador: primeiro toque abre em tela cheia deitado
if (MOBILE && !matchMedia('(display-mode: fullscreen), (display-mode: standalone)').matches) {
  addEventListener('pointerdown', () => { document.documentElement.requestFullscreen?.().then(() => screen.orientation?.lock?.('landscape')).catch(() => {}); }, { once: true });
}
Object.assign(window, { scene, renderer, people, startMission, fire, setScoped, setZoom, castShot, PLAYER, MISSIONS, endBulletCam, composer, gtao, camera, sun });
frame();
