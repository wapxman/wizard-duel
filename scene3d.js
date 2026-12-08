// «Дуэль магов 3D» — сцена на three.js: арена, маги Mixamo с палочками, ауры, частицы, снаряды, щиты, камера.
// duel.js (обычный скрипт) управляет сценой через window.S3.
import * as THREE from 'three';
import { GLTFLoader } from './lib/jsm/loaders/GLTFLoader.js';
import { clone as skClone } from './lib/jsm/utils/SkeletonUtils.js';
import { EffectComposer } from './lib/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from './lib/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from './lib/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from './lib/jsm/postprocessing/OutputPass.js';

// ---------- маги ----------
export const HEROES = {
  ganfaul: { name: 'Ганфаул', title: 'Тёмный чародей', color: '#b46bff', color2: '#ffc94a', style: 'flame',
    about: 'Фиолетовое пламя и золото. Любит Бомбарду.' },
  arissa: { name: 'Арисса', title: 'Изумрудная чародейка', color: '#2dffa8', color2: '#b8fff0', style: 'spiral',
    about: 'Вихрь изумрудных искр. Быстрая и хитрая.' },
  knight: { name: 'Пелегрини', title: 'Рыцарь-маг', color: '#4fa8ff', color2: '#ffd25a', style: 'runes',
    about: 'Сапфировые доспехи и золотые руны. Щит — его всё.' },
  night: { name: 'Найтшейд', title: 'Ночная ведьма', color: '#e05cff', color2: '#7ff6ff', style: 'smoke',
    about: 'Аметистовый дым и бирюзовые огни.' },
};
const HERO_IDS = Object.keys(HEROES);
// какая анимация на какое заклинание и когда из палочки вылетает снаряд (секунды с учётом ускорения)
const SPELL_ANIM = {
  diffindo: 'cast2', reducto: 'cast1', confringo: 'heavy', bombarda: 'area', incendio: 'cast1', glacius: 'cast2',
  rictusempra: 'cast1', expelliarmus: 'cast1', stupefy: 'heavy', accio: 'cast2', protego: 'shield', protego_maxima: 'area',
  finite: 'shield', episkey: 'heal', vulnera: 'heal', rest: 'heal',
};
const ANIM_SPEED = { cast1: 1.9, cast2: 1.9, heavy: 1.8, area: 2.0, shield: 1.9, heal: 1.8, hit: 1.5, die: 1.35, win: 1.15, idle: 1.25 };
const RELEASE = { cast1: 0.33, cast2: 0.39, heavy: 0.5, area: 0.76, shield: 0.39, heal: 0.31 };
// телефон: без теней и сглаживания, рендер в родном разрешении CSS — иначе не тянет 60 кадров
const MOBILE = /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent) || (window.matchMedia && matchMedia('(pointer: coarse)').matches);

// ---------- рендерер ----------
const canvas = document.getElementById('g3');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: !MOBILE, powerPreference: 'high-performance' });
const basePR = () => MOBILE ? 1 : Math.min(1.5, window.devicePixelRatio || 1);
renderer.setPixelRatio(basePR());
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.15;
renderer.shadowMap.enabled = !MOBILE;
renderer.shadowMap.type = THREE.PCFShadowMap;
const scene = new THREE.Scene();
scene.fog = new THREE.FogExp2(0x150b26, 0.028);
scene.background = new THREE.Color(0x0a0614);
const camera = new THREE.PerspectiveCamera(40, 16 / 9, 0.1, 120);
const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(scene, camera));
const bloom = new UnrealBloomPass(new THREE.Vector2(512, 288), 0.75, 0.5, 0.88);
composer.addPass(bloom);
composer.addPass(new OutputPass());
let projScale = 600;
function resize() {
  const w = innerWidth, h = innerHeight;
  renderer.setSize(w, h, false); canvas.style.width = w + 'px'; canvas.style.height = h + 'px';
  composer.setSize(w, h);
  const bk = MOBILE ? 3 : 2; bloom.resolution.set(Math.round(w / bk), Math.round(h / bk));
  camera.aspect = w / h;
  // по ширине всегда видно обоих магов
  const halfW = 3.15, dist = 6.3;
  const vfov = 2 * Math.atan(Math.tan(Math.atan(halfW / dist)) / camera.aspect) * 180 / Math.PI;
  camera.fov = Math.max(34, Math.min(70, vfov));
  camera.updateProjectionMatrix();
  projScale = renderer.getDrawingBufferSize(new THREE.Vector2()).y / (2 * Math.tan(camera.fov * Math.PI / 360));
  PART.forEach(p => { p.mat.uniforms.uScale.value = projScale; });
}

// ---------- текстуры на холсте ----------
function canvasTex(w, h, draw, srgb = true) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); if (srgb) t.colorSpace = THREE.SRGBColorSpace; return t;
}
const TEX = {
  glow: canvasTex(64, 64, (g, w) => { const r = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    r.addColorStop(0, 'rgba(255,255,255,1)'); r.addColorStop(0.25, 'rgba(255,255,255,.75)'); r.addColorStop(0.6, 'rgba(255,255,255,.18)'); r.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = r; g.fillRect(0, 0, w, w); }, false),
  star: canvasTex(64, 64, (g) => { g.translate(32, 32); const r = g.createRadialGradient(0, 0, 0, 0, 0, 32);
    r.addColorStop(0, 'rgba(255,255,255,1)'); r.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = r;
    for (const a of [0, Math.PI / 2]) { g.save(); g.rotate(a); g.beginPath(); g.ellipse(0, 0, 31, 4, 0, 0, 7); g.fill(); g.restore(); }
    g.beginPath(); g.arc(0, 0, 9, 0, 7); g.fill(); }, false),
  shard: canvasTex(64, 64, (g) => { g.translate(32, 32); g.fillStyle = '#fff'; g.beginPath(); g.moveTo(0, -30); g.lineTo(9, 0); g.lineTo(0, 30); g.lineTo(-9, 0); g.fill(); }, false),
};

// ---------- частицы: один пул на текстуру, аддитивно, яркость > 1 ловит bloom ----------
const PART = [];
function makeParticles(tex, N) {
  const geo = new THREE.BufferGeometry();
  const pos = new Float32Array(N * 3), col = new Float32Array(N * 4), size = new Float32Array(N);
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
  geo.setAttribute('col', new THREE.BufferAttribute(col, 4).setUsage(THREE.DynamicDrawUsage));
  geo.setAttribute('size', new THREE.BufferAttribute(size, 1).setUsage(THREE.DynamicDrawUsage));
  const mat = new THREE.ShaderMaterial({
    uniforms: { map: { value: tex }, uScale: { value: projScale } },
    vertexShader: `attribute float size; attribute vec4 col; varying vec4 vC;
      void main(){ vC = col; vec4 mv = modelViewMatrix * vec4(position, 1.0); gl_PointSize = size * uScale / max(0.1, -mv.z); gl_Position = projectionMatrix * mv; }`
      .replace('void main', 'uniform float uScale;\nvoid main'),
    fragmentShader: `uniform sampler2D map; varying vec4 vC;
      void main(){ float a = texture2D(map, gl_PointCoord).a * vC.a; if (a < 0.003) discard; gl_FragColor = vec4(vC.rgb * a, a); }`,
    blending: THREE.AdditiveBlending, depthWrite: false, transparent: true,
  });
  const pts = new THREE.Points(geo, mat); pts.frustumCulled = false; pts.renderOrder = 10; scene.add(pts);
  const sys = { N, geo, mat, pos, col, size, live: [], free: [], data: [] };
  for (let i = 0; i < N; i++) { sys.data.push({ on: false }); sys.free.push(i); size[i] = 0; }
  PART.push(sys); return sys;
}
const PS = { glow: makeParticles(TEX.glow, 3000), star: makeParticles(TEX.star, 700), shard: makeParticles(TEX.shard, 400) };
const _c = new THREE.Color(), _c2 = new THREE.Color();
// p: {x,y,z, vx,vy,vz, life, size, color, color2, g (гравитация, м/с²), drag, glow (яркость), grow, sys}
function emit(p) {
  const s = PS[p.sys || 'glow']; if (!s.free.length) return;
  const i = s.free.pop(), d = s.data[i];
  d.on = true; d.x = p.x; d.y = p.y; d.z = p.z; d.vx = p.vx || 0; d.vy = p.vy || 0; d.vz = p.vz || 0;
  d.life = d.max = p.life || 1; d.size = p.size || 0.1; d.g = p.g || 0; d.drag = p.drag ?? 1.5; d.grow = p.grow || 0;
  _c.set(p.color || '#ffffff'); d.r = _c.r; d.gg = _c.g; d.b = _c.b;
  _c2.set(p.color2 || p.color || '#ffffff'); d.r2 = _c2.r; d.g2 = _c2.g; d.b2 = _c2.b;
  d.glow = p.glow ?? 2.2; d.fade = p.fade ?? 1; d.follow = p.follow || null;
  s.live.push(i);
}
function stepParticles(dt) {
  for (const s of PART) {
    const keep = [];
    for (const i of s.live) {
      const d = s.data[i]; d.life -= dt;
      if (d.life <= 0) { d.on = false; s.size[i] = 0; s.col[i * 4 + 3] = 0; s.free.push(i); continue; }
      const k = 1 - d.life / d.max, dr = Math.max(0, 1 - d.drag * dt);
      d.vx *= dr; d.vy = d.vy * dr - d.g * dt; d.vz *= dr;
      d.x += d.vx * dt; d.y += d.vy * dt; d.z += d.vz * dt;
      s.pos[i * 3] = d.x; s.pos[i * 3 + 1] = d.y; s.pos[i * 3 + 2] = d.z;
      const gl = d.glow;
      s.col[i * 4] = (d.r + (d.r2 - d.r) * k) * gl; s.col[i * 4 + 1] = (d.gg + (d.g2 - d.gg) * k) * gl; s.col[i * 4 + 2] = (d.b + (d.b2 - d.b) * k) * gl;
      s.col[i * 4 + 3] = d.fade === 2 ? Math.sin(k * Math.PI) : Math.min(1, (1 - k) * 1.6);
      s.size[i] = d.size * (1 + d.grow * k);
      keep.push(i);
    }
    s.live = keep;
    s.geo.attributes.position.needsUpdate = true; s.geo.attributes.col.needsUpdate = true; s.geo.attributes.size.needsUpdate = true;
  }
}
const rnd = (a = 1) => (Math.random() - 0.5) * 2 * a;
function burst(at, color, n = 40, sp = 3, life = 0.8, size = 0.12, o = {}) {
  for (let i = 0; i < n; i++) {
    const v = new THREE.Vector3(rnd(), rnd(), rnd()).normalize().multiplyScalar(sp * (0.3 + Math.random()));
    emit({ x: at.x, y: at.y, z: at.z, vx: v.x, vy: v.y + (o.up || 0), vz: v.z, life: life * (0.6 + Math.random() * 0.6), size: size * (0.5 + Math.random()),
      color, color2: o.color2, g: o.g ?? 1.5, drag: o.drag ?? 2, glow: o.glow ?? 2.4, sys: o.sys, grow: o.grow });
  }
}

// ---------- свет ----------
scene.add(new THREE.HemisphereLight(0xa89be6, 0x2a1830, 1.5));
const fill = new THREE.DirectionalLight(0xd8c8ff, 1.2); fill.position.set(0, 3, 9); scene.add(fill);
const key = new THREE.DirectionalLight(0xfff0dc, 2.8);
key.position.set(2.5, 7, 6); key.castShadow = true;
key.shadow.mapSize.set(1024, 1024); key.shadow.camera.left = -5; key.shadow.camera.right = 5; key.shadow.camera.top = 4; key.shadow.camera.bottom = -2;
key.shadow.camera.near = 1; key.shadow.camera.far = 20; key.shadow.bias = -0.0008; key.shadow.normalBias = 0.02;
scene.add(key);
const rimL = new THREE.PointLight(0xff9a40, 18, 9, 2); rimL.position.set(-3.6, 2.6, -2.2); scene.add(rimL);
const rimR = new THREE.PointLight(0x7a6bff, 18, 9, 2); rimR.position.set(3.6, 2.6, -2.2); scene.add(rimR);
// пул «вспышек» — свет заклинаний (заранее в сцене, чтобы шейдеры не пересобирались)
const FLASH = Array.from({ length: 2 }, () => { const l = new THREE.PointLight(0xffffff, 0, 6, 2); scene.add(l); return { l, t: 0, max: 1, peak: 0 }; });
function flash(at, color, peak = 30, max = 0.5) {
  const f = FLASH.reduce((a, b) => (a.t / a.max > b.t / b.max || a.l.intensity < b.l.intensity) ? b : a, FLASH[0]);
  const free = FLASH.find(x => x.l.intensity <= 0.01) || f;
  free.l.position.copy(at); free.l.color.set(color); free.t = 0; free.max = max; free.peak = peak; free.l.intensity = peak;
  return free;
}

// ---------- арена ----------
const arena = new THREE.Group(); scene.add(arena);
const BRAZIERS = [];
const CANDLES = [];
function buildArena() {
  // зал: картина на дальней стене (верх — окна, трибуны), пол — настоящий 3D
  const bgTex = new THREE.TextureLoader().load('art/arena_bg.png', t => { t.colorSpace = THREE.SRGBColorSpace; });
  bgTex.colorSpace = THREE.SRGBColorSpace;
  const crop = 0.6;                       // верхние 60% картины (до низа балюстрады)
  bgTex.repeat.set(1, crop); bgTex.offset.set(0, 1 - crop);
  const bw = 38, bh = bw * (1080 * crop) / 1920;
  const back = new THREE.Mesh(new THREE.PlaneGeometry(bw, bh), new THREE.MeshBasicMaterial({ map: bgTex, fog: false, color: 0xd8d0e8 }));
  back.position.set(0, bh / 2 - 0.6, -13); arena.add(back);
  // пол — тёмный мрамор плитками с прожилками
  const floorTex = canvasTex(1024, 1024, (g, w) => {
    g.fillStyle = '#3a2a52'; g.fillRect(0, 0, w, w);
    const n = 4, s = w / n;
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
      const l = 22 + Math.random() * 14, hue = 262 + Math.random() * 22;
      g.fillStyle = `hsl(${hue},28%,${l}%)`; g.fillRect(i * s + 3, j * s + 3, s - 6, s - 6);
      g.strokeStyle = `hsla(${hue + 10},40%,${l + 25}%,.35)`; g.lineWidth = 1.5;
      for (let k = 0; k < 5; k++) { g.beginPath(); let x = i * s + Math.random() * s, y = j * s + Math.random() * s; g.moveTo(x, y);
        for (let q = 0; q < 6; q++) { x += rnd(40); y += rnd(40); g.lineTo(Math.max(i * s, Math.min(i * s + s, x)), Math.max(j * s, Math.min(j * s + s, y))); } g.stroke(); }
    }
    g.strokeStyle = 'rgba(255,215,140,.25)'; g.lineWidth = 3;
    for (let i = 0; i <= n; i++) { g.beginPath(); g.moveTo(i * s, 0); g.lineTo(i * s, w); g.stroke(); g.beginPath(); g.moveTo(0, i * s); g.lineTo(w, i * s); g.stroke(); }
  });
  floorTex.wrapS = floorTex.wrapT = THREE.RepeatWrapping; floorTex.repeat.set(7, 7); floorTex.anisotropy = 4;
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(44, 30), new THREE.MeshStandardMaterial({ map: floorTex, roughness: 0.28, metalness: 0.25 }));
  floor.rotation.x = -Math.PI / 2; floor.position.z = -1.5; floor.receiveShadow = true; arena.add(floor);
  // золотой магический круг
  const runeTex = canvasTex(1024, 1024, (g, w) => {
    const c = w / 2; g.translate(c, c); g.strokeStyle = '#ffd27a'; g.fillStyle = '#ffd27a'; g.shadowColor = '#ffb040'; g.shadowBlur = 18;
    for (const [r, lw] of [[490, 10], [455, 4], [330, 6], [300, 3], [150, 5]]) { g.lineWidth = lw; g.beginPath(); g.arc(0, 0, r, 0, 7); g.stroke(); }
    g.font = 'bold 34px Georgia'; g.textAlign = 'center'; g.textBaseline = 'middle';
    const runes = 'ᚠᚢᚦᚨᚱᚲᚷᚹᚺᚾᛁᛃᛇᛈᛉᛊᛏᛒᛖᛗᛚᛜᛞᛟ';
    for (let i = 0; i < 32; i++) { const a = i / 32 * Math.PI * 2; g.save(); g.rotate(a); g.fillText(runes[i % runes.length], 0, -392); g.restore(); }
    g.lineWidth = 4;
    for (let k = 0; k < 2; k++) { g.beginPath(); for (let i = 0; i < 4; i++) { const a = (i / 4 + k / 8) * Math.PI * 2; const x = Math.cos(a) * 300, y = Math.sin(a) * 300; i ? g.lineTo(x, y) : g.moveTo(x, y); } g.closePath(); g.stroke(); }
    g.beginPath(); for (let i = 0; i < 16; i++) { const a = i / 16 * Math.PI * 2, r = i % 2 ? 60 : (i % 4 ? 200 : 290); g.lineTo(Math.cos(a) * r, Math.sin(a) * r); } g.closePath(); g.globalAlpha = 0.35; g.fill(); g.globalAlpha = 1; g.stroke();
    for (let i = 0; i < 8; i++) { const a = i / 8 * Math.PI * 2; g.beginPath(); g.moveTo(Math.cos(a) * 150, Math.sin(a) * 150); g.lineTo(Math.cos(a) * 455, Math.sin(a) * 455); g.stroke(); }
  });
  const circle = new THREE.Mesh(new THREE.PlaneGeometry(6.2, 6.2), new THREE.MeshBasicMaterial({ map: runeTex, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, color: new THREE.Color(1.0, 0.75, 0.42) }));
  circle.rotation.x = -Math.PI / 2; circle.position.y = 0.012; arena.add(circle); arena.userData.circle = circle;
  // жаровни по бокам
  const stone = new THREE.MeshStandardMaterial({ color: 0x8a7a92, roughness: 0.7 });
  const brass = new THREE.MeshStandardMaterial({ color: 0xc8963a, roughness: 0.35, metalness: 0.8 });
  for (const sx of [-1, 1]) {
    const g = new THREE.Group(); g.position.set(sx * 5.6, 0, -2.6);
    const ped = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.42, 1.3, 12), stone); ped.position.y = 0.65; ped.castShadow = true; g.add(ped);
    const bowl = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.3, 0.38, 16, 1, true), brass); bowl.position.y = 1.49; g.add(bowl);
    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.62, 0.05, 8, 24), brass); rim.rotation.x = Math.PI / 2; rim.position.y = 1.68; g.add(rim);
    // вместо точечного света (дорого на телефоне) — отблеск на полу
    const light = new THREE.Mesh(new THREE.PlaneGeometry(3.2, 3.2), new THREE.MeshBasicMaterial({ map: TEX.glow, color: new THREE.Color(1.1, 0.5, 0.15), blending: THREE.AdditiveBlending, transparent: true, depthWrite: false }));
    light.rotation.x = -Math.PI / 2; light.position.set(0, 0.02, 0); g.add(light);
    arena.add(g); BRAZIERS.push({ g, light, pos: new THREE.Vector3(sx * 5.6, 1.7, -2.6) });
  }
  // парящие свечи под потолком
  for (let i = 0; i < 34; i++) {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: TEX.glow, color: new THREE.Color(2.4, 1.6, 0.7), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.28, 6), new THREE.MeshBasicMaterial({ color: 0xf6ead0 }));
    const g = new THREE.Group(); body.position.y = -0.16; s.scale.setScalar(0.32); g.add(body, s);
    g.position.set(rnd(9), 3.6 + Math.random() * 3.2, -9 + Math.random() * 9); arena.add(g);
    CANDLES.push({ g, s, y0: g.position.y, ph: Math.random() * 6 });
  }
}

// ---------- палочка ----------
function makeWand(color) {
  const g = new THREE.Group();
  const wood = new THREE.MeshStandardMaterial({ color: 0x4a2a16, roughness: 0.5, metalness: 0.1 });
  const gold = new THREE.MeshStandardMaterial({ color: 0xe0b050, roughness: 0.3, metalness: 0.9, emissive: 0x3a2400 });
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.015, 0.34, 8), wood); shaft.position.y = 0.19; g.add(shaft);
  const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.012, 0.12, 8), new THREE.MeshStandardMaterial({ color: 0x2a160c, roughness: 0.6 })); handle.position.y = -0.03; g.add(handle);
  for (const y of [0.03, -0.09]) { const r = new THREE.Mesh(new THREE.TorusGeometry(0.0145, 0.004, 6, 12), gold); r.rotation.x = Math.PI / 2; r.position.y = y; g.add(r); }
  const pom = new THREE.Mesh(new THREE.SphereGeometry(0.017, 10, 8), gold); pom.position.y = -0.095; g.add(pom);
  const tip = new THREE.Object3D(); tip.position.y = 0.37; g.add(tip);
  const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: TEX.glow, color: new THREE.Color(color).multiplyScalar(3), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
  glow.scale.setScalar(0.16); tip.add(glow);
  g.traverse(o => { if (o.isMesh) o.castShadow = true; });
  return { g, tip, glow };
}

// ---------- загрузка моделей ----------
const loader = new GLTFLoader();
const CACHE = {};
function loadHero(id) {
  if (!CACHE[id]) CACHE[id] = new Promise((res, rej) => loader.load('models/' + id + '.glb', res, undefined, rej));
  return CACHE[id];
}

// Wand grip on the RightHand bone (bone space, scaled to metres via compensation)
const GRIP = { pos: new THREE.Vector3(0.02, 0.085, 0.035), rot: new THREE.Euler(1.25, 0.0, -0.35) };

class Fighter {
  constructor(id, side, gltf) {
    this.id = id; this.side = side; this.hero = HEROES[id];
    this.root = new THREE.Group(); scene.add(this.root);
    this.model = skClone(gltf.scene); this.root.add(this.model);
    this.mats = [];
    this.model.traverse(o => {
      if (o.isMesh || o.isSkinnedMesh) {
        o.castShadow = true; o.receiveShadow = false; o.frustumCulled = false;
        o.material = o.material.clone(); o.material.emissive = new THREE.Color(0, 0, 0); o.material.roughness = 0.62; o.material.metalness = 0.05;
        this.mats.push(o.material);
      }
    });
    this.bone = {};
    this.model.traverse(o => { if (o.isBone) for (const k of ['RightHand', 'LeftHand', 'Spine2', 'Head', 'Hips', 'LeftFoot', 'RightFoot', 'LeftForeArm', 'RightForeArm']) if (o.name.endsWith(k) && !this.bone[k]) this.bone[k] = o; });
    this.mixer = new THREE.AnimationMixer(this.model);
    this.act = {};
    for (const clip of gltf.animations) this.act[clip.name] = this.mixer.clipAction(clip);
    this.cur = null; this.lock = 0; this.dead = false; this.won = false;
    this.mixer.addEventListener('finished', e => { if (e.action === this.cur && !this.dead && !this.won) this.play('idle', { fade: 0.35 }); });
    this.play('idle', { fade: 0 });
    // палочка в правой руке
    this.wand = makeWand(this.hero.color);
    this.bone.RightHand.add(this.wand.g);
    this.wand.g.position.copy(GRIP.pos).multiplyScalar(100); this.wand.g.rotation.copy(GRIP.rot); this.wand.g.scale.setScalar(100);
    this.wandOn = true;
    // аура: светящийся диск под ногами и столб света на своём ходу
    const col = new THREE.Color(this.hero.color);
    this.disc = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 2.6), new THREE.MeshBasicMaterial({ map: TEX.glow, color: col.clone().multiplyScalar(1.4), blending: THREE.AdditiveBlending, transparent: true, depthWrite: false }));
    this.disc.rotation.x = -Math.PI / 2; this.disc.position.y = 0.02; this.root.add(this.disc);
    if (MOBILE) { const blob = new THREE.Mesh(new THREE.PlaneGeometry(1.3, 1.3), new THREE.MeshBasicMaterial({ map: TEX.glow, color: 0x000000, transparent: true, opacity: 0.6, depthWrite: false })); blob.rotation.x = -Math.PI / 2; blob.position.y = 0.015; this.root.add(blob); }
    this.ringTex = this.ringTex || canvasTex(512, 512, (g, w) => { g.translate(256, 256); g.strokeStyle = '#fff'; g.fillStyle = '#fff'; g.lineWidth = 6; g.beginPath(); g.arc(0, 0, 230, 0, 7); g.stroke();
      g.lineWidth = 2; g.beginPath(); g.arc(0, 0, 200, 0, 7); g.stroke(); g.font = 'bold 30px Georgia'; g.textAlign = 'center';
      for (let i = 0; i < 16; i++) { g.save(); g.rotate(i / 16 * Math.PI * 2); g.fillText('ᚠᚱᛟᛗᚨᛉᛁᚷᚹᚺᚾᛃᛇᛈᛊᛏ'[i], 0, -208); g.restore(); } });
    this.ring = new THREE.Mesh(new THREE.PlaneGeometry(2.1, 2.1), new THREE.MeshBasicMaterial({ map: this.ringTex, color: col.clone().multiplyScalar(2.2), blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, opacity: 0.0 }));
    this.ring.rotation.x = -Math.PI / 2; this.ring.position.y = 0.03; this.root.add(this.ring);
    this.beam = new THREE.Mesh(new THREE.CylinderGeometry(0.75, 0.95, 6, 24, 1, true), new THREE.ShaderMaterial({
      uniforms: { c: { value: col.clone().multiplyScalar(1.3) }, a: { value: 0 } }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
      vertexShader: 'varying vec2 vUv; varying float vE; void main(){ vUv = uv; vec4 wp = modelMatrix * vec4(position,1.0); vec3 n = normalize(mat3(modelMatrix) * normal); vE = abs(dot(n, normalize(cameraPosition - wp.xyz))); gl_Position = projectionMatrix * viewMatrix * wp; }',
      fragmentShader: 'uniform vec3 c; uniform float a; varying vec2 vUv; varying float vE; void main(){ float f = pow(1.0 - vUv.y, 2.4) * pow(vE, 2.0) * a; gl_FragColor = vec4(c * f, f); }' }));
    this.beam.position.y = 3; this.root.add(this.beam);
    // спутники: огоньки кружат вокруг мага
    this.wisps = [0, 1, 2].map(i => { const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: TEX.glow, color: new THREE.Color(i === 1 ? this.hero.color2 : this.hero.color).multiplyScalar(3.2), blending: THREE.AdditiveBlending, transparent: true, depthWrite: false }));
      s.scale.setScalar(0.22); this.root.add(s); return { s, ph: i * 2.1, r: 0.75 + i * 0.12, h: 0.6 + i * 0.45, sp: 1.6 + i * 0.35 }; });
    // щит
    this.shield = makeShield(); this.root.add(this.shield.mesh);
    // лёд у ног
    this.ice = new THREE.Group();
    const iceMat = new THREE.MeshStandardMaterial({ color: 0xbff3ff, emissive: 0x3aa8d8, emissiveIntensity: 0.35, roughness: 0.1, metalness: 0.1, transparent: true, opacity: 0.85 });
    for (let i = 0; i < 9; i++) { const c = new THREE.Mesh(new THREE.ConeGeometry(0.07 + Math.random() * 0.06, 0.35 + Math.random() * 0.45, 5), iceMat);
      const a = i / 9 * Math.PI * 2; c.position.set(Math.cos(a) * 0.42, 0.15, Math.sin(a) * 0.42); c.rotation.set(rnd(0.4), 0, rnd(0.4)); this.ice.add(c); }
    this.ice.visible = false; this.root.add(this.ice);
    this.stars = [0, 1, 2, 3, 4].map(i => { const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: TEX.star, color: new THREE.Color(3, 2.6, 0.8), blending: THREE.AdditiveBlending, transparent: true, depthWrite: false })); s.scale.setScalar(0.2); s.visible = false; this.root.add(s); return s; });
    this.flashT = 0; this.st = {}; this.emitAcc = 0; this.yaw = 0;
  }
  place(pos, look) {
    this.root.position.copy(pos);
    this.yaw = Math.atan2(look.x - pos.x, look.z - pos.z);
    this.root.rotation.y = this.yaw;
  }
  play(name, o = {}) {
    const a = this.act[name]; if (!a) return 0;
    if (this.dead && name !== 'die') return 0;
    const once = name !== 'idle' && name !== 'win';
    a.reset(); a.setLoop(once ? THREE.LoopOnce : THREE.LoopRepeat, Infinity); a.clampWhenFinished = once;
    a.timeScale = (ANIM_SPEED[name] || 1) * (o.speed || 1);
    a.enabled = true; a.setEffectiveWeight(1);
    if (this.cur && this.cur !== a) a.crossFadeFrom(this.cur, o.fade ?? 0.12, false); else a.fadeIn(o.fade ?? 0.12);
    a.play(); this.cur = a; this.curName = name;
    return a.getClip().duration / a.timeScale;
  }
  world(bone, out = new THREE.Vector3()) { return (this.bone[bone] || this.root).getWorldPosition(out); }
  chest(out = new THREE.Vector3()) { this.world('Spine2', out); return out; }
  tip(out = new THREE.Vector3()) { if (this.wandOn) return this.wand.tip.getWorldPosition(out); return this.world('RightHand', out); }
  update(dt, T, p, turn) {
    this.mixer.update(dt * (this.st.chill ? 0.7 : 1) * (this.st.stunned ? 0.85 : 1));
    const col = this.hero.color, col2 = this.hero.color2;
    const active = turn && !this.dead;
    // диск и кольцо рун
    this.disc.material.opacity = 0.55 + 0.25 * Math.sin(T * 2 + this.side) + (active ? 0.4 : 0);
    this.ring.material.opacity += ((active ? 0.95 : 0.12) - this.ring.material.opacity) * Math.min(1, dt * 4);
    this.ring.rotation.z += dt * (active ? 0.9 : 0.25);
    this.beam.material.uniforms.a.value += ((active ? 0.33 + 0.08 * Math.sin(T * 5) : 0) - this.beam.material.uniforms.a.value) * Math.min(1, dt * 5);
    // спутники
    this.wisps.forEach((w, i) => {
      const a = T * w.sp + w.ph, y = w.h + Math.sin(T * 1.3 + w.ph) * 0.35;
      w.s.position.set(Math.cos(a) * w.r, y, Math.sin(a) * w.r); w.s.visible = !this.dead;
      w.s.scale.setScalar(0.18 + 0.06 * Math.sin(T * 9 + i));
      if (!this.dead && Math.random() < 0.7) { const wp = w.s.getWorldPosition(new THREE.Vector3()); emit({ x: wp.x, y: wp.y, z: wp.z, vx: rnd(0.1), vy: 0.15, vz: rnd(0.1), life: 0.55, size: 0.09, color: i === 1 ? col2 : col, glow: 2.2 }); }
    });
    // фирменная аура
    this.emitAcc += dt * (active ? 60 : 32) * (MOBILE ? 0.6 : 1);
    const st = this.hero.style, base = this.root.position;
    while (this.emitAcc > 1 && !this.dead) {
      this.emitAcc -= 1;
      if (st === 'flame') { const b = this.world(Math.random() < 0.5 ? 'LeftHand' : 'RightForeArm'); const a = Math.random() * 6.28, r = 0.35 + Math.random() * 0.15;
        emit(Math.random() < 0.55 ? { x: base.x + Math.cos(a) * r, y: 0.05, z: base.z + Math.sin(a) * r, vx: 0, vy: 0.9 + Math.random() * 0.9, vz: 0, life: 0.8, size: 0.2, color: '#d08cff', color2: '#5a1aa0', g: -0.5, drag: 1, glow: 2.4, grow: -0.6 }
          : { x: b.x + rnd(0.05), y: b.y, z: b.z + rnd(0.05), vy: 0.5, life: 0.5, size: 0.12, color: '#ffd27a', color2: '#b46bff', glow: 2.6, grow: -0.5 }); }
      else if (st === 'spiral') { const a = T * 4 + Math.random() * 0.6 + (this.emitAcc > 0.5 ? Math.PI : 0), y = (T * 0.9 + Math.random() * 0.3) % 2.1;
        emit({ x: base.x + Math.cos(a) * 0.55, y, z: base.z + Math.sin(a) * 0.55, vx: rnd(0.05), vy: 0.35, vz: rnd(0.05), life: 0.9, size: 0.1, color: Math.random() < 0.5 ? col : col2, glow: 2.6, sys: Math.random() < 0.3 ? 'star' : 'glow', fade: 2 }); }
      else if (st === 'runes') { const a = Math.random() * 6.28;
        emit({ x: base.x + Math.cos(a) * 0.95, y: 0.06, z: base.z + Math.sin(a) * 0.95, vx: -Math.cos(a) * 0.25, vy: 0.55 + Math.random() * 0.5, vz: -Math.sin(a) * 0.25, life: 1.1, size: 0.09, color: Math.random() < 0.6 ? col2 : col, glow: 2.6, sys: Math.random() < 0.25 ? 'star' : 'glow' }); }
      else { const a = Math.random() * 6.28, r = Math.random() * 0.6;
        emit({ x: base.x + Math.cos(a) * r, y: 0.1 + Math.random() * 0.4, z: base.z + Math.sin(a) * r, vx: rnd(0.15), vy: 0.25 + Math.random() * 0.25, vz: rnd(0.15), life: 1.2, size: 0.26, color: '#5a1a7a', color2: '#140620', glow: 0.9, grow: 1, fade: 2 });
        if (Math.random() < 0.35) emit({ x: base.x + rnd(0.5), y: 0.3 + Math.random() * 1.6, z: base.z + rnd(0.5), vy: 0.3, life: 0.9, size: 0.08, color: col2, glow: 3, sys: 'star', fade: 2 }); }
    }
    // огонёк на палочке и искры
    this.wand.glow.scale.setScalar(0.13 + 0.05 * Math.sin(T * 8 + this.side) + (active ? 0.06 : 0));
    if (this.wandOn && !this.dead && Math.random() < (active ? 0.9 : 0.45)) { const t = this.tip(); emit({ x: t.x, y: t.y, z: t.z, vx: rnd(0.25), vy: 0.25 + Math.random() * 0.3, vz: rnd(0.25), life: 0.45, size: 0.05, color: col, color2: col2, glow: 3, g: -0.3 }); }
    // состояния
    const s = this.st;
    const sh = s.shield > 0;
    this.shield.set(sh, s.reflect > 0, dt, T);
    const ch = this.chest();
    if (s.burn > 0 && Math.random() < 0.95) { const bn = ['Spine2', 'Hips', 'LeftForeArm', 'RightForeArm', 'Head', 'LeftFoot', 'RightFoot'][Math.floor(Math.random() * 7)], b = this.world(bn);
      emit({ x: b.x + rnd(0.12), y: b.y, z: b.z + rnd(0.12), vx: rnd(0.2), vy: 1 + Math.random(), vz: rnd(0.2), life: 0.55, size: 0.22, color: '#ffd060', color2: '#ff2a00', g: -1, glow: 2.6, grow: -0.5 }); }
    this.ice.visible = !!s.chill;
    if (s.chill && Math.random() < 0.4) emit({ x: ch.x + rnd(0.5), y: ch.y + rnd(0.8), z: ch.z + rnd(0.5), vy: -0.2, life: 1, size: 0.06, color: '#e8fbff', glow: 2.4, sys: 'star', fade: 2 });
    if (s.weak && Math.random() < 0.5) { const hd = this.world('Head'), a = T * 5 + Math.random(); emit({ x: hd.x + Math.cos(a) * 0.4, y: hd.y + 0.25, z: hd.z + Math.sin(a) * 0.4, vy: 0.3, life: 0.8, size: 0.08, color: Math.random() < 0.5 ? '#ff8fd1' : '#ffe86a', glow: 2.6, sys: 'star' }); }
    const hd = this.world('Head', new THREE.Vector3()); this.root.worldToLocal(hd);
    this.stars.forEach((st2, i) => { st2.visible = !!s.stunned && !this.dead; const a = T * 3 + i * 1.256; st2.position.set(hd.x + Math.cos(a) * 0.38, hd.y + 0.32 + Math.sin(T * 6 + i) * 0.04, hd.z + Math.sin(a) * 0.38); });
    // подсветка тела: вспышка удара, лёд, огонь
    this.flashT = Math.max(0, this.flashT - dt * 2.5);
    const e = new THREE.Color(0, 0, 0);
    if (s.chill) e.add(new THREE.Color(0.02, 0.09, 0.17));
    if (s.burn > 0) e.add(new THREE.Color(0.14 + 0.07 * Math.sin(T * 14), 0.03, 0));
    if (s.weak) e.add(new THREE.Color(0.18 + 0.1 * Math.sin(T * 10), 0.05, 0.12));
    if (this.flashT > 0) e.add(new THREE.Color(this.flashT * 0.45, this.flashT * 0.4, this.flashT * 0.4));
    for (const m of this.mats) m.emissive.copy(e);
    // смех — подпрыгивает
    this.model.position.y = s.weak && !this.dead ? Math.abs(Math.sin(T * 14)) * 0.04 : 0;
    this.wand.g.visible = this.wandOn;
  }
  dispose() { scene.remove(this.root); }
}

function makeShield() {
  const mat = new THREE.ShaderMaterial({
    uniforms: { c: { value: new THREE.Color('#6fd0ff') }, a: { value: 0 }, t: { value: 0 }, hit: { value: 0 } },
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: `varying vec3 vN; varying vec3 vV; varying vec3 vP;
      void main(){ vec4 wp = modelMatrix * vec4(position,1.0); vP = position; vN = normalize(mat3(modelMatrix) * normal); vV = normalize(cameraPosition - wp.xyz); gl_Position = projectionMatrix * viewMatrix * wp; }`,
    fragmentShader: `uniform vec3 c; uniform float a; uniform float t; uniform float hit; varying vec3 vN; varying vec3 vV; varying vec3 vP;
      void main(){ float f = pow(1.0 - abs(dot(normalize(vN), normalize(vV))), 2.2);
        vec2 q = vec2(atan(vP.z, vP.x) * 4.0, vP.y * 7.0); vec2 g = abs(fract(q + vec2(0.0, t * 0.4)) - 0.5);
        float hex = smoothstep(0.43, 0.5, max(g.x, g.y));
        float band = smoothstep(0.0, 0.06, 0.06 - abs(fract(vP.y * 0.6 - t * 0.5) - 0.5) * 0.12);
        float v = (f * 1.3 + 0.015 + hex * 0.12 + band * 0.18 + hit * 0.9) * a;
        gl_FragColor = vec4(c * v * 0.75, v); }`,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(1, 40, 28), mat);
  mesh.scale.set(0.95, 1.25, 0.95); mesh.position.y = 1.05; mesh.renderOrder = 5;
  const runes = [];
  return {
    mesh, mat, runes, cur: 0,
    set(on, gold, dt, T) {
      this.cur += ((on ? 1 : 0) - this.cur) * Math.min(1, dt * 6);
      mat.uniforms.a.value = this.cur; mat.uniforms.t.value = T; mat.uniforms.hit.value = Math.max(0, mat.uniforms.hit.value - dt * 2);
      mat.uniforms.c.value.set(gold ? '#ffcf5a' : '#6fd0ff');
      mesh.visible = this.cur > 0.01;
      const s = gold ? 1.12 : 1; mesh.scale.set(0.95 * s, 1.25 * s, 0.95 * s);
      if (on && gold && Math.random() < 0.6) { const a = T * 2 + Math.random() * 6.28, wp = mesh.getWorldPosition(new THREE.Vector3());
        emit({ x: wp.x + Math.cos(a) * 1.05, y: wp.y + rnd(1.1), z: wp.z + Math.sin(a) * 1.05, vy: 0.2, life: 0.8, size: 0.09, color: '#ffe9a0', glow: 3, sys: 'star', fade: 2 }); }
    },
    pulse() { mat.uniforms.hit.value = 1; },
  };
}

// ---------- снаряды и разовые эффекты ----------
const BOLTS = [], TIMED = [];
const spriteMat = (color, k = 3) => new THREE.SpriteMaterial({ map: TEX.glow, color: new THREE.Color(color).multiplyScalar(k), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true });
const BOLT_LOOK = {
  diffindo: { c: '#ff3b5a', c2: '#ffd0d6', size: 0.35, arc: 0.2, dur: 0.32, trail: 3 },
  reducto: { c: '#ffd24a', c2: '#fff3c0', size: 0.55, arc: 0.25, dur: 0.45, trail: 4 },
  confringo: { c: '#ff7a1a', c2: '#ffe08a', size: 0.85, arc: 0.4, dur: 0.6, trail: 8, fire: true },
  bombarda: { c: '#ff2a7a', c2: '#ffd0e8', size: 1.0, arc: 0.55, dur: 0.85, trail: 10, pulse: true },
  incendio: { c: '#ff7a1a', c2: '#ffd060', size: 0.5, arc: 0.3, dur: 0.6, trail: 0, stream: true },
  glacius: { c: '#9fe6ff', c2: '#ffffff', size: 0.45, arc: 0.1, dur: 0.42, trail: 4, ice: true },
  rictusempra: { c: '#ff8fd1', c2: '#ffe86a', size: 0.45, arc: 0.5, dur: 0.55, trail: 4, stars: true },
  expelliarmus: { c: '#ff3030', c2: '#ffffff', size: 0.4, arc: 0, dur: 0.26, beam: true },
  stupefy: { c: '#c04bff', c2: '#f1b6ff', size: 0.5, arc: 0, dur: 0.3, beam: true },
  reflect: { c: '#ffe27a', c2: '#ffffff', size: 0.5, arc: 0.2, dur: 0.35, trail: 4 },
};
function bezier(a, b, arc, k, out) {
  out.lerpVectors(a, b, k); out.y += Math.sin(k * Math.PI) * arc; return out;
}
function bolt(spell, fromF, toF, onHit) {
  const L = BOLT_LOOK[spell] || BOLT_LOOK.reducto;
  const a = fromF.tip(), b = toF.chest();
  const s = new THREE.Sprite(spriteMat(L.c, 3.4)); s.scale.setScalar(L.size); scene.add(s);
  const core = new THREE.Sprite(spriteMat(L.c2, 4)); core.scale.setScalar(L.size * 0.45); s.add(core); core.scale.setScalar(0.45);
  const fl = flash(a, L.c, L.beam ? 25 : 18, L.dur + 0.2);
  BOLTS.push({ spell, L, a, b, s, t: 0, onHit, fl, toF, fromF });
  SHAKE_CAM.punch(fromF.side, spell === 'bombarda' || spell === 'confringo' || spell === 'stupefy' ? 1 : 0.4);
}
const _v = new THREE.Vector3(), _w = new THREE.Vector3();
function stepBolts(dt, T) {
  for (let i = BOLTS.length - 1; i >= 0; i--) {
    const B = BOLTS[i], L = B.L; B.t += dt;
    B.b = B.toF.chest(); const k = Math.min(1, B.t / L.dur);
    bezier(B.a, B.b, L.arc, k, _v); B.s.position.copy(_v); B.fl.l.position.copy(_v);
    const pulse = L.pulse ? 1 + 0.2 * Math.sin(T * 40) : 1; B.s.scale.setScalar(L.size * pulse);
    for (let j = 0; j < L.trail; j++) emit({ x: _v.x + rnd(0.04), y: _v.y + rnd(0.04), z: _v.z + rnd(0.04), vx: rnd(0.4), vy: rnd(0.4) + (L.fire ? 0.6 : 0), vz: rnd(0.4), life: 0.45, size: L.size * 0.35, color: j % 2 ? L.c : L.c2, color2: L.fire ? '#ff2a00' : L.c, glow: 2.6, grow: -0.5 });
    if (L.stars && Math.random() < 0.8) emit({ x: _v.x, y: _v.y, z: _v.z, vx: rnd(1), vy: rnd(1), vz: rnd(1), life: 0.8, size: 0.12, color: Math.random() < 0.5 ? L.c : L.c2, sys: 'star', glow: 2.6 });
    if (L.ice) for (let j = 0; j < 2; j++) emit({ x: _v.x + rnd(0.1), y: _v.y + rnd(0.1), z: _v.z + rnd(0.1), vx: rnd(0.3), vy: rnd(0.3), vz: rnd(0.3), life: 0.5, size: 0.14, color: '#e8fbff', sys: 'shard', glow: 2 });
    if (L.stream) { B.s.visible = false;     // струя пламени из палочки
      for (let j = 0; j < 14; j++) { const kk = Math.random() * k; bezier(B.a, B.b, L.arc, kk, _w);
        emit({ x: _w.x + rnd(0.08), y: _w.y + rnd(0.08), z: _w.z + rnd(0.08), vx: rnd(0.4), vy: 0.8 + Math.random(), vz: rnd(0.4), life: 0.4, size: 0.22 + kk * 0.25, color: '#ffe080', color2: '#ff2a00', glow: 2.6, grow: 0.5 }); } }
    if (L.beam) { B.s.visible = false;       // молния-луч: зигзаг из частиц
      const n = 34, jit = B.spell === 'stupefy' ? 0.12 : 0.04;
      for (let j = 0; j <= n; j++) { const kk = j / n * Math.min(1, k * 1.4); bezier(B.a, B.b, 0, kk, _w);
        emit({ x: _w.x + rnd(jit), y: _w.y + rnd(jit), z: _w.z + rnd(jit), life: 0.09, size: 0.16, color: j % 3 ? L.c : L.c2, glow: 3.2, drag: 0 }); } }
    if (B.t >= L.dur) {
      scene.remove(B.s); BOLTS.splice(i, 1);
      try { B.onHit && B.onHit(B.b.clone()); } catch (e) { console.log('hit', e); }
    }
  }
  for (let i = TIMED.length - 1; i >= 0; i--) { const f = TIMED[i]; f.t += dt; if (f.step) f.step(Math.min(1, f.t / f.max), dt); if (f.t >= f.max) { f.end && f.end(); TIMED.splice(i, 1); } }
  for (const f of FLASH) { if (f.l.intensity > 0) { f.t += dt; f.l.intensity = f.peak * Math.max(0, 1 - f.t / f.max); } }
}
function ring(at, color, r = 2, dur = 0.6, vertical = false, width = 0.25) {
  const m = new THREE.Mesh(new THREE.RingGeometry(0.9, 1, 48), new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(3), blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, side: THREE.DoubleSide }));
  m.position.copy(at); if (!vertical) m.rotation.x = -Math.PI / 2; else m.lookAt(camera.position); scene.add(m);
  TIMED.push({ t: 0, max: dur, step: k => { const s = 0.1 + r * k; m.scale.setScalar(s); m.material.opacity = 1 - k; }, end: () => { scene.remove(m); m.geometry.dispose(); } });
}
function sprite(at, color, size, dur, grow = 2) {
  const s = new THREE.Sprite(spriteMat(color, 3)); s.position.copy(at); scene.add(s);
  TIMED.push({ t: 0, max: dur, step: k => { s.scale.setScalar(size * (1 + grow * k)); s.material.opacity = 1 - k; }, end: () => scene.remove(s) });
}

// ---------- камера ----------
const CAM = { base: new THREE.Vector3(0, 1.9, 6.3), look: new THREE.Vector3(0, 1.15, -0.1), off: new THREE.Vector3(), lookOff: new THREE.Vector3(), shake: 0, mode: 'duel', orbit: 0, focus: null };
const SHAKE_CAM = {
  punch(side, k) { CAM.off.x += (side === 0 ? -0.5 : 0.5) * k; CAM.off.z -= 0.9 * k; },
  shake(k) { CAM.shake = Math.max(CAM.shake, k); },
};
function updateCamera(dt, T) {
  CAM.off.multiplyScalar(Math.max(0, 1 - dt * 1.6));
  CAM.shake = Math.max(0, CAM.shake - dt * 1.8);
  let pos, look;
  if (CAM.mode === 'menu') {
    const a = Math.sin(T * 0.25) * 0.5;
    const sx = camera.aspect > 1.3 ? 1.25 : 0;
    pos = new THREE.Vector3(Math.sin(a) * 4.0 + sx, 1.55, Math.cos(a) * 4.0); look = new THREE.Vector3(sx, 1.0, 0);
  } else if (CAM.mode === 'win' && CAM.focus) {
    CAM.orbit += dt * 0.35; const f = CAM.focus.root.position;
    const yaw = CAM.focus.yaw + 0.6 * Math.sin(CAM.orbit);
    pos = new THREE.Vector3(f.x + Math.sin(yaw) * 3.4, 1.7, f.z + Math.cos(yaw) * 3.4); look = new THREE.Vector3(f.x, 1.15, f.z);
  } else if (CAM.mode === 'debug') { pos = CAM.dbg[0].clone(); look = CAM.dbg[1].clone();
  } else {
    pos = CAM.base.clone().add(new THREE.Vector3(Math.sin(T * 0.21) * 0.35, Math.sin(T * 0.33) * 0.08, 0)).add(CAM.off);
    look = CAM.look.clone();
  }
  if (CAM.shake > 0) pos.add(new THREE.Vector3(rnd(CAM.shake * 0.12), rnd(CAM.shake * 0.12), 0));
  CAM.curPos = CAM.curPos ? CAM.curPos.lerp(pos, Math.min(1, dt * 3)) : pos.clone();
  CAM.curLook = CAM.curLook ? CAM.curLook.lerp(look, Math.min(1, dt * 3)) : look.clone();
  camera.position.copy(CAM.curPos); camera.lookAt(CAM.curLook);
}

// ---------- общий цикл ----------
const F = [null, null];
const SPOT = [new THREE.Vector3(-2.05, 0, 0.45), new THREE.Vector3(2.05, 0, -0.45)];
let T = 0, last = performance.now(), ready = false, menuHero = null;
const Q = { high: true, auto: !/hq=1/.test(location.search), acc: 0, n: 0 };
const motes = [];
function ambient(dt) {
  for (const b of BRAZIERS) {           // огонь в жаровнях
    b.light.material.opacity = 0.75 + Math.sin(T * 13 + b.pos.x) * 0.12 + Math.random() * 0.1;
    for (let i = 0; i < 3; i++) emit({ x: b.pos.x + rnd(0.35), y: b.pos.y, z: b.pos.z + rnd(0.35), vx: rnd(0.15), vy: 1.3 + Math.random() * 1.2, vz: rnd(0.15), life: 0.6, size: 0.42, color: '#ffd070', color2: '#ff3a00', g: -0.6, glow: 2.2, grow: -0.6 });
    if (Math.random() < 0.15) emit({ x: b.pos.x, y: b.pos.y + 0.4, z: b.pos.z, vx: rnd(0.4), vy: 1.6, vz: rnd(0.4), life: 1.6, size: 0.05, color: '#ffd27a', glow: 3 });
  }
  for (const c of CANDLES) { c.g.position.y = c.y0 + Math.sin(T * 0.8 + c.ph) * 0.12; c.s.scale.setScalar(0.28 + 0.06 * Math.sin(T * 11 + c.ph * 3)); }
  if (Math.random() < 0.6) emit({ x: rnd(7), y: Math.random() * 3.5, z: -4 + rnd(4), vx: rnd(0.05), vy: 0.08, vz: 0, life: 4, size: 0.04, color: '#ffe8b0', glow: 1.6, fade: 2, drag: 0 });
  const c = arena.userData.circle; if (c) { c.rotation.z += dt * 0.05; c.material.opacity = 0.55 + 0.15 * Math.sin(T * 1.6); }
}
function loop(now) {
  requestAnimationFrame(loop);
  const dt = Math.min(0.1, (now - last) / 1000); last = now; T += dt;
  if (!ready) return;
  try {
    const G = window.S3.getState ? window.S3.getState() : null;
    for (const f of F) if (f) {
      const p = G && G.players ? G.players[f.side] : null;
      f.st = p ? { shield: p.shield, reflect: p.reflect, burn: p.burn, chill: p.chill, weak: p.weak, stunned: p.stunned } : {};
      if (p) { f.wandOn = !p.disarmed && !f.wandFlying; }
      f.update(dt, T, p, G && !G.over && G.turn === f.side);
    }
    if (menuHero) menuHero.update(dt, T, null, true);
    ambient(dt); stepBolts(dt, T); stepParticles(dt); updateCamera(dt, T);
    if (Q.high) composer.render(dt); else renderer.render(scene, camera);
    // авто-экономия: если долго меньше ~28 кадров/с — выключаем свечение и тени
    Q.acc += Math.min(1, (now - (Q.lastNow || now)) / 1000); Q.lastNow = now; Q.n++;
    if (Q.acc > 2.5) { const fps = Q.n / Q.acc; Q.fps = fps; Q.acc = 0; Q.n = 0; if (fps < 40 && Q.high && Q.auto && T > 6) { S3.setQuality(false); Q.auto = true; console.log('quality low, fps', fps.toFixed(1)); } }
  } catch (e) { console.log('3d', e && e.stack); }
}

// ---------- API для duel.js ----------
const S3 = {
  HEROES, HERO_IDS, ready: false,
  getState: null,
  get fps() { return Q.fps || 0; },
  MOBILE,
  async preload(ids) { await Promise.all(ids.map(loadHero)); },
  async setFighters(ids) {
    const gl = await Promise.all(ids.map(loadHero));
    for (let i = 0; i < 2; i++) {
      if (F[i] && F[i].id === ids[i]) { F[i].dead = false; F[i].won = false; F[i].wandFlying = false; F[i].play('idle', { fade: 0.2 }); continue; }
      if (F[i]) F[i].dispose();
      F[i] = new Fighter(ids[i], i, gl[i]);
    }
    F[0].place(SPOT[0], SPOT[1]); F[1].place(SPOT[1], SPOT[0]);
    this.clearMenu(); CAM.mode = 'duel';
    return true;
  },
  async showMenuHero(id) {
    const gl = await loadHero(id);
    if (menuHero && menuHero.id === id) return;
    if (menuHero) menuHero.dispose();
    for (const f of F) if (f) f.root.visible = false;
    menuHero = new Fighter(id, 0, gl); menuHero.place(new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 0, 5));
    menuHero.play('win', { fade: 0 }); menuHero.won = true;
    burst(new THREE.Vector3(0, 1, 0), HEROES[id].color, 80, 3.5, 1, 0.14, { up: 1 }); flash(new THREE.Vector3(0, 1.5, 1), HEROES[id].color, 40, 0.8);
    CAM.mode = 'menu';
  },
  clearMenu() { if (menuHero) { menuHero.dispose(); menuHero = null; } for (const f of F) if (f) f.root.visible = true; },
  inDuel() { return !!(F[0] && F[1] && !menuHero); },
  // позиции в пикселях экрана (CSS)
  screen(v) { const p = v.clone().project(camera); return { x: (p.x + 1) / 2 * innerWidth, y: (1 - p.y) / 2 * innerHeight, behind: p.z > 1 }; },
  anchors(side) {
    const f = F[side]; if (!f) return null;
    const head = f.world('Head'); head.y += 0.35;
    return { body: this.screen(f.chest()), tip: this.screen(f.tip()), head: this.screen(head), feet: this.screen(f.root.position.clone()) };
  },
  // заклинание: анимация, через «release» — эффект
  cast(side, spell, ev, cb) {
    const f = F[side], o = F[1 - side]; if (!f || !o) return;
    const anim = SPELL_ANIM[spell] || 'cast1';
    f.play(anim);
    const rel = RELEASE[anim] || 0.4;
    // искры заряда на палочке во время замаха
    TIMED.push({ t: 0, max: rel, step: () => { const t = f.tip(); for (let i = 0; i < 3; i++) { const v = new THREE.Vector3(rnd(), rnd(), rnd()).normalize().multiplyScalar(0.35);
      emit({ x: t.x + v.x, y: t.y + v.y, z: t.z + v.z, vx: -v.x * 2.4, vy: -v.y * 2.4, vz: -v.z * 2.4, life: 0.15, size: 0.07, color: (window.DUEL && DUEL.SPELLS[spell] || {}).color || '#fff', glow: 3, drag: 0 }); } } });
    setTimeout(() => cb && cb(f, o), rel * 1000);
    return rel;
  },
  bolt(spell, from, to, onHit) { if (F[from] && F[to]) bolt(spell, F[from], F[to], onHit); },
  hurt(side, k = 1) { const f = F[side]; if (!f || f.dead) return; f.flashT = Math.min(1.2, 0.6 + k * 0.5); if (f.curName === 'idle' || f.curName === 'hit' || k > 0.6) f.play('hit'); },
  die(side) { const f = F[side]; if (!f || f.dead) return; f.play('die', { fade: 0.15 }); f.dead = true; },
  win(side) { const f = F[side]; if (!f || f.dead) return; f.won = true; f.play('win', { fade: 0.4 }); CAM.mode = 'win'; CAM.focus = f; CAM.orbit = 0; },
  setQuality(high) {
    Q.high = high; Q.auto = false; renderer.toneMappingExposure = high ? 1.15 : 1.45; renderer.setPixelRatio(high ? basePR() : (MOBILE ? 0.85 : 1));
    renderer.shadowMap.enabled = high && !MOBILE; scene.traverse(o => { if (o.material && o.material.needsUpdate !== undefined && o.isMesh) o.material.needsUpdate = true; });
    resize();
  },
  snap(w = 640) { if (Q.high) composer.render(0.016); else renderer.render(scene, camera); const c = document.createElement('canvas'); c.width = w; c.height = Math.round(w * canvas.height / canvas.width); c.getContext('2d').drawImage(canvas, 0, 0, c.width, c.height); return c.toDataURL('image/jpeg', 0.8); },
  resetCam() { CAM.mode = 'duel'; CAM.focus = null; },
  debugCam(pos, look) { CAM.mode = 'debug'; CAM.dbg = [new THREE.Vector3(...pos), new THREE.Vector3(...look)]; },
  F,
  shake(k) { SHAKE_CAM.shake(k); },
  shieldPulse(side) { F[side] && F[side].shield.pulse(); },
  // эффекты в 3D-точках
  at: {
    body: side => F[side] ? F[side].chest() : new THREE.Vector3(),
    tip: side => F[side] ? F[side].tip() : new THREE.Vector3(),
    feet: side => F[side] ? F[side].root.position.clone().setY(0.05) : new THREE.Vector3(),
    head: side => F[side] ? F[side].world('Head') : new THREE.Vector3(),
  },
  burst, ring, sprite, flash, emit, rnd,
  shards(at, color, n = 30, sp = 4) { for (let i = 0; i < n; i++) { const v = new THREE.Vector3(rnd(), Math.random(), rnd()).normalize().multiplyScalar(sp * (0.4 + Math.random()));
    emit({ x: at.x, y: at.y, z: at.z, vx: v.x, vy: v.y + 1.5, vz: v.z, life: 1.1, size: 0.16 + Math.random() * 0.14, color, sys: 'shard', g: 7, drag: 0.6, glow: 2 }); } },
  helix(side, color, big) { const f = F[side]; if (!f) return; const base = f.root.position.clone();
    TIMED.push({ t: 0, max: 1.6, step: k => { for (let j = 0; j < (big ? 2 : 1); j++) for (let i = 0; i < 3; i++) { const a = T * 7 + j * Math.PI + i * 0.2, y = ((k * 2.4 + i * 0.1) % 2.4);
      emit({ x: base.x + Math.cos(a) * 0.65, y, z: base.z + Math.sin(a) * 0.65, vy: 0.4, life: 0.6, size: big ? 0.16 : 0.12, color, color2: '#ffffff', glow: 2.8, sys: i ? 'glow' : 'star' }); } } });
    flash(base.clone().setY(1.2), color, 25, 1.4); },
  rise(side, colors, n = 70) { const f = F[side]; if (!f) return; const b = f.root.position;
    for (let i = 0; i < n; i++) emit({ x: b.x + rnd(0.8), y: Math.random() * 0.3, z: b.z + rnd(0.8), vx: 0, vy: 1.2 + Math.random() * 1.6, vz: 0, life: 1.5, size: 0.1, color: colors[i % colors.length], glow: 2.6, drag: 0.4, sys: i % 4 ? 'glow' : 'star' }); },
  pull(from, to, dur, colors) { const a = F[from], b = F[to]; if (!a || !b) return;
    TIMED.push({ t: 0, max: dur, step: k => { if (k < 0.2) return; for (let i = 0; i < 6; i++) { const kk = Math.min(1, (k - 0.2) / 0.8 + Math.random() * 0.1); bezier(b.chest(), a.tip(), 0.6, kk, _w);
      emit({ x: _w.x + rnd(0.1), y: _w.y + rnd(0.1), z: _w.z + rnd(0.1), life: 0.3, size: 0.16, color: colors[i % 2], glow: 3 }); } } }); },
  vortex(side, color, dur = 1.1) { const f = F[side]; if (!f) return; const c = f.chest();
    TIMED.push({ t: 0, max: dur, step: k => { for (let i = 0; i < 6; i++) { const a = T * 9 + i * 1.05, r = 0.9 * (1 - k) + 0.2;
      emit({ x: c.x + Math.cos(a) * r, y: c.y + rnd(0.5), z: c.z + Math.sin(a) * r, life: 0.25, size: 0.14, color, glow: 3 }); } } }); },
  wandFly(side) { const f = F[side]; if (!f) return; f.wandFlying = true;
    const w = makeWand(f.hero.color); const start = f.tip(); w.g.position.copy(start); scene.add(w.g);
    const dir = new THREE.Vector3(side === 0 ? -1 : 1, 0, 0.6);
    TIMED.push({ t: 0, max: 1.2, step: k => { w.g.position.set(start.x + dir.x * k * 2.2, start.y + Math.sin(k * Math.PI) * 1.6 - k * 1.4, start.z + dir.z * k * 2.2); w.g.rotation.z += 0.5; w.g.rotation.x += 0.3;
      const t = w.tip.getWorldPosition(new THREE.Vector3()); emit({ x: t.x, y: t.y, z: t.z, life: 0.4, size: 0.1, color: '#ff5050', glow: 3 }); },
      end: () => { scene.remove(w.g); f.wandFlying = false; } }); },
  portrait(id, size = 256) {
    return loadHero(id).then(gl => {
      const sc = new THREE.Scene(); sc.background = new THREE.Color(HEROES[id].color).multiplyScalar(0.25);
      sc.add(new THREE.HemisphereLight(0xffffff, 0x302040, 1.6)); const dl = new THREE.DirectionalLight(0xffffff, 2.4); dl.position.set(1, 2, 3); sc.add(dl);
      const rl = new THREE.DirectionalLight(new THREE.Color(HEROES[id].color), 3); rl.position.set(-2, 1, -2); sc.add(rl);
      const m = skClone(gl.scene); sc.add(m);
      const mx = new THREE.AnimationMixer(m); const clip = gl.animations.find(c => c.name === 'idle'); if (clip) { mx.clipAction(clip).play(); mx.update(0.5); }
      m.updateMatrixWorld(true);
      let head = null; m.traverse(o => { if (o.isBone && o.name.endsWith('Head') && !head) head = o; });
      const hp = head ? head.getWorldPosition(new THREE.Vector3()) : new THREE.Vector3(0, 1.6, 0);
      const fwd = new THREE.Vector3(0, 0, 1); if (head) fwd.applyQuaternion(head.getWorldQuaternion(new THREE.Quaternion())); fwd.y = 0; fwd.normalize();
      const side = new THREE.Vector3(fwd.z, 0, -fwd.x);
      const cam = new THREE.PerspectiveCamera(30, 1, 0.05, 20); cam.position.copy(hp).addScaledVector(fwd, 1.2).addScaledVector(side, id === 'ganfaul' ? -0.55 : 0.3); cam.position.y += 0.05; cam.lookAt(hp.x, hp.y - 0.05, hp.z);
      const rt = new THREE.WebGLRenderTarget(size, size, { colorSpace: THREE.SRGBColorSpace });
      renderer.setRenderTarget(rt); renderer.render(sc, cam); renderer.setRenderTarget(null);
      const px = new Uint8Array(size * size * 4); renderer.readRenderTargetPixels(rt, 0, 0, size, size, px);
      const c = document.createElement('canvas'); c.width = c.height = size; const g = c.getContext('2d'); const img = g.createImageData(size, size);
      for (let y = 0; y < size; y++) img.data.set(px.subarray((size - 1 - y) * size * 4, (size - y) * size * 4), y * size * 4);
      g.putImageData(img, 0, 0); rt.dispose();
      return c;
    });
  },
};
window.S3 = S3;
addEventListener('resize', resize); resize();
buildArena();
ready = true; S3.ready = true;
requestAnimationFrame(loop);
window.dispatchEvent(new Event('s3ready'));
