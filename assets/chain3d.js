/* 產業價值鏈 3D 立體圖：上游、中游、下游疊成三層，可旋轉、縮放、點選。
   資料與右側說明面板沿用 app.js 的 window.chainAPI，切到 3D 時才載入。 */
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { CSS2DRenderer, CSS2DObject } from 'three/addons/renderers/CSS2DRenderer.js';

const api = window.chainAPI;
const host = document.getElementById('chain3d');
const cssVar = (n) => getComputedStyle(document.documentElement).getPropertyValue(n).trim();

const TIER_GAP = 4.8, SPACING_X = 3.7, SPACING_Z = 3.1;
const HEIGHT = { '高': 1.5, '中': 1.0, '低': 0.6 };

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(38, 1, 0.1, 200);
camera.position.set(17, 11, 20);

const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
host.appendChild(renderer.domElement);

const labels = new CSS2DRenderer();
labels.domElement.className = 'chain3d-labels';
host.appendChild(labels.domElement);

const controls = new OrbitControls(camera, labels.domElement);
controls.enableDamping = true;
controls.autoRotate = !matchMedia('(prefers-reduced-motion: reduce)').matches;
controls.autoRotateSpeed = 0.6;
controls.minDistance = 8;
controls.maxDistance = 45;
controls.maxPolarAngle = Math.PI * 0.49;
controls.target.set(0, TIER_GAP, 0);
const stopSpin = () => { controls.autoRotate = false; };
labels.domElement.addEventListener('pointerdown', stopSpin);
labels.domElement.addEventListener('wheel', stopSpin, { passive: true });

scene.add(new THREE.HemisphereLight(0xffffff, 0x8899aa, 1.6));
const sun = new THREE.DirectionalLight(0xffffff, 1.4);
sun.position.set(8, 20, 10);
scene.add(sun);

/* ---------- 建立三層平台與方塊 ---------- */
const blocks = {};      // id -> { mesh, edges, top, bottom, entry, level, label }
const tiers = [];
api.vc.stages.forEach((st, ti) => {
  const n = st.segments.length;
  const cols = Math.ceil(n / 2);
  const y = ti * TIER_GAP;
  const w = cols * SPACING_X + 1.2, d = 2 * SPACING_Z + 0.8;

  const slab = new THREE.Mesh(
    new THREE.BoxGeometry(w, 0.12, d),
    new THREE.MeshStandardMaterial({ transparent: true, opacity: 0.55, roughness: 0.9 }),
  );
  slab.position.set(0, y - 0.06, 0);
  scene.add(slab);
  const slabEdge = new THREE.LineSegments(new THREE.EdgesGeometry(slab.geometry), new THREE.LineBasicMaterial({ transparent: true, opacity: 0.6 }));
  slabEdge.position.copy(slab.position);
  scene.add(slabEdge);

  const tierLabel = document.createElement('div');
  tierLabel.className = 'tier3d';
  tierLabel.innerHTML = `<b>${st.name}</b><span>${st.desc}</span>`;
  const tl = new CSS2DObject(tierLabel);
  tl.position.set(-w / 2 - 0.2, y + 0.1, d / 2);
  scene.add(tl);
  tiers.push({ slab, slabEdge });

  st.segments.forEach((sg, i) => {
    const col = i % cols, row = Math.floor(i / cols);
    const lv = sg.entry ? api.vc.entryLevels[sg.entry]?.level : null;
    const h = lv ? HEIGHT[lv] : 0.45;
    const geo = new THREE.BoxGeometry(2.3, h, 1.7);
    const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ transparent: true, roughness: 0.55, metalness: 0.05 }));
    const x = (col - (cols - 1) / 2) * SPACING_X;
    const z = (row - 0.5) * SPACING_Z;
    mesh.position.set(x, y + h / 2, z);
    mesh.userData.id = sg.id;
    scene.add(mesh);
    const edges = new THREE.LineSegments(new THREE.EdgesGeometry(geo), new THREE.LineBasicMaterial({ transparent: true }));
    edges.position.copy(mesh.position);
    scene.add(edges);

    const el = document.createElement('button');
    el.className = 'lbl3d' + (lv ? ' entry' : '');
    el.innerHTML = `${sg.name}${lv ? `<i class="tag-entry ${lv}">切入 ${lv}</i>` : ''}`;
    el.addEventListener('click', () => { stopSpin(); api.show(sg.id); });
    const label = new CSS2DObject(el);
    label.position.set(x, y + h + 0.35, z);
    scene.add(label);

    blocks[sg.id] = { mesh, edges, label: el, entry: !!lv, level: lv, top: new THREE.Vector3(x, y + h, z), bottom: new THREE.Vector3(x, y, z) };
  });
});

/* ---------- 供應關係連線 ---------- */
const links = (api.vc.links || []).filter(([a, b]) => blocks[a] && blocks[b]).map(([a, b]) => {
  const p0 = blocks[a].top, p2 = blocks[b].bottom;
  const mid = p0.clone().lerp(p2, 0.5);
  mid.y += 0.6;
  const curve = new THREE.QuadraticBezierCurve3(p0, mid, p2);
  const geo = new THREE.BufferGeometry().setFromPoints(curve.getPoints(24));
  const line = new THREE.Line(geo, new THREE.LineBasicMaterial({ transparent: true }));
  scene.add(line);
  return { a, b, line };
});

/* ---------- 顏色與狀態 ---------- */
let selected = null;
const onlyEntry = () => document.getElementById('chain').classList.contains('only');

function paint() {
  const c = {
    s1: new THREE.Color(cssVar('--s1')), s2: new THREE.Color(cssVar('--s2')),
    muted: new THREE.Color(cssVar('--muted')), surface: new THREE.Color(cssVar('--surface')),
    surface2: new THREE.Color(cssVar('--surface-2')), axis: new THREE.Color(cssVar('--axis')),
  };
  const only = onlyEntry();
  tiers.forEach(({ slab, slabEdge }) => { slab.material.color = c.surface2; slabEdge.material.color = c.axis; });
  Object.entries(blocks).forEach(([id, b]) => {
    const isSel = id === selected;
    let col;
    if (b.level === '高') col = c.s2.clone();
    else if (b.level === '中') col = c.s2.clone().lerp(c.surface, 0.45);
    else if (b.level === '低') col = c.muted.clone();
    else col = c.surface.clone().lerp(c.s1, 0.18);
    b.mesh.material.color = col;
    b.mesh.material.emissive = isSel ? (b.entry ? c.s2 : c.s1).clone().multiplyScalar(0.35) : new THREE.Color(0);
    const dim = only && !b.entry;
    b.mesh.material.opacity = dim ? 0.15 : 0.96;
    b.edges.material.color = isSel ? (b.entry ? c.s2 : c.s1) : c.axis;
    b.edges.material.opacity = dim ? 0.15 : 1;
    b.label.classList.toggle('dim', dim);
    b.label.classList.toggle('sel', isSel);
  });
  links.forEach(({ a, b, line }) => {
    const hot = selected && (a === selected || b === selected);
    const dim = only && !(blocks[a].entry || blocks[b].entry);
    line.material.color = hot ? c.s2 : c.s1;
    line.material.opacity = hot ? 1 : dim ? 0.06 : selected ? 0.15 : 0.35;
  });
}

/* ---------- 點選 ---------- */
const ray = new THREE.Raycaster(), ptr = new THREE.Vector2();
let downAt = null;
labels.domElement.addEventListener('pointerdown', (e) => { downAt = [e.clientX, e.clientY]; });
labels.domElement.addEventListener('pointerup', (e) => {
  if (!downAt || Math.hypot(e.clientX - downAt[0], e.clientY - downAt[1]) > 5) return;
  const r = renderer.domElement.getBoundingClientRect();
  ptr.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
  ray.setFromCamera(ptr, camera);
  const hit = ray.intersectObjects(Object.values(blocks).map((b) => b.mesh))[0];
  if (hit) api.show(hit.object.userData.id);
});
labels.domElement.addEventListener('pointermove', (e) => {
  const r = renderer.domElement.getBoundingClientRect();
  ptr.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
  ray.setFromCamera(ptr, camera);
  labels.domElement.style.cursor = ray.intersectObjects(Object.values(blocks).map((b) => b.mesh)).length ? 'pointer' : 'grab';
});

api.onSelect = (id) => { selected = id; paint(); };
selected = api.current;
document.getElementById('chain-only').addEventListener('click', () => requestAnimationFrame(paint));
window.addEventListener('themechange', paint);
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', paint);
document.getElementById('chain3d-reset').addEventListener('click', () => {
  camera.position.set(17, 11, 20); controls.target.set(0, TIER_GAP, 0); controls.autoRotate = true;
});

/* ---------- 尺寸與繪製迴圈（只在看得到時才畫） ---------- */
function resize() {
  const w = host.clientWidth, h = host.clientHeight;
  if (!w || !h) return;
  camera.aspect = w / h;
  camera.fov = w < 600 ? 44 : 38;
  camera.updateProjectionMatrix();
  renderer.setSize(w, h);
  labels.setSize(w, h);
}
new ResizeObserver(resize).observe(host);
resize();
paint();

renderer.setAnimationLoop(() => {
  if (!host.offsetParent) return;
  controls.update();
  renderer.render(scene, camera);
  labels.render(scene, camera);
});
