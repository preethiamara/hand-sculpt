import * as THREE from 'three';
import { MorphMesh, SHAPES, SHAPE_ICONS } from './morph.js?v=8';
import { HandTracker } from './hands.js?v=8';
import { GESTURE_LABEL } from './gestures.js?v=8';

// Shown in the top bar so you can tell at a glance which version the browser is running.
// Bump this (and the ?v= on the imports and in index.html) whenever the code changes.
const VERSION = 'v8 · blue hand sculpts';

const $ = (s) => document.querySelector(s);
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const wrapAngle = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const TAU = Math.PI * 2;

// ─────────────────────────────────────────────────────────────
// Hand roles
//   NAV hand (left by default):    menus, rotate (pinch + drag / turn wrist), move (thumb+middle pinch)
//   SCULPT hand (right by default): use the active tool (pinch + drag), brush size (thumb+middle pinch)
// ─────────────────────────────────────────────────────────────

const TOOLS = [
  { id: 'grab', label: 'Grab', icon: '⇱', key: '1', gesture: '✊', group: 'Sculpt', sculpt: true, hint: 'Right fist on the surface (or pinch), then pull to drag the clay.' },
  { id: 'inflate', label: 'Inflate', icon: '⊕', key: '2', gesture: '✌️', group: 'Sculpt', sculpt: true, hint: 'Blue hand ✌️ (two fingers up): touch the clay with your fingertips to puff it outward.' },
  { id: 'deflate', label: 'Dent', icon: '⊖', key: '3', gesture: '☝️', group: 'Sculpt', sculpt: true, hint: 'Blue hand ☝️ (index finger up): touch the clay with your fingertip to push it in.' },
  { id: 'smooth', label: 'Smooth', icon: '≈', key: '4', gesture: '🤘', group: 'Sculpt', sculpt: true, hint: 'Blue hand 🤘 (index + pinky up): sweep your fingertip over bumps to smooth them.' },
  { id: 'flatten', label: 'Flatten', icon: '▭', key: '5', group: 'Sculpt', sculpt: true, hint: 'Pinch and sweep to press an area flat.' },
  { id: 'morph', label: 'Morph', icon: '◐', key: 'm', group: 'Shape', hint: 'Pinch and drag left or right to blend Cube → Sphere → Cylinder → Cone → Pyramid → Diamond.' },
  { id: 'twist', label: 'Twist', icon: '🌀', key: 't', group: 'Shape', hint: 'Pinch and drag left or right to twist it.' },
  { id: 'taper', label: 'Taper', icon: '⏃', key: 'y', group: 'Shape', hint: 'Pinch and drag left or right to narrow the top or the bottom.' },
  { id: 'bend', label: 'Bend', icon: '⌒', key: 'b', group: 'Shape', hint: 'Pinch and drag left or right to bend it into an arc.' },
  { id: 'scale', label: 'Scale', icon: '⤢', key: 's', group: 'Object', hint: 'Pinch and drag right or up to grow it, left or down to shrink it.' },
  { id: 'paint', label: 'Color', icon: '🎨', key: 'c', group: 'Object', hint: 'Pinch and drag left or right to change hue, up or down to change brightness.' },
];
const TOOL = Object.fromEntries(TOOLS.map((t) => [t.id, t]));

// ───────────────────────── Scene ─────────────────────────
const canvas = $('#scene');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x262626);
scene.fog = new THREE.Fog(0x262626, 14, 34);

const camera = new THREE.PerspectiveCamera(42, innerWidth / innerHeight, 0.1, 100);
camera.position.set(0, 1.8, 7.5);
camera.lookAt(0, 0, 0);

scene.add(new THREE.HemisphereLight(0xdfe8ff, 0x3a3028, 1.0));
const keyLight = new THREE.DirectionalLight(0xffffff, 2.4);
keyLight.position.set(4, 7, 5);
keyLight.castShadow = true;
keyLight.shadow.mapSize.set(1024, 1024);
Object.assign(keyLight.shadow.camera, { left: -5, right: 5, top: 5, bottom: -5 });
scene.add(keyLight);
const rimLight = new THREE.DirectionalLight(0x8fb0ff, 1.2);
rimLight.position.set(-5, 3, -4);
scene.add(rimLight);

const FLOOR_Y = -2.4;
const grid = new THREE.GridHelper(40, 40, 0x474747, 0x313131);
grid.position.y = FLOOR_Y;
scene.add(grid);
const axisLine = (color, a, b) => {
  const g = new THREE.BufferGeometry().setFromPoints([a, b]);
  scene.add(new THREE.Line(g, new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.7 })));
};
axisLine(0xd64545, new THREE.Vector3(-20, FLOOR_Y + 0.005, 0), new THREE.Vector3(20, FLOOR_Y + 0.005, 0));
axisLine(0x7fbf3f, new THREE.Vector3(0, FLOOR_Y + 0.005, -20), new THREE.Vector3(0, FLOOR_Y + 0.005, 20));
const floor = new THREE.Mesh(new THREE.PlaneGeometry(40, 40), new THREE.ShadowMaterial({ opacity: 0.3 }));
floor.rotation.x = -Math.PI / 2;
floor.position.y = FLOOR_Y + 0.002;
floor.receiveShadow = true;
scene.add(floor);

const morph = new MorphMesh(28);
const material = new THREE.MeshStandardMaterial({ color: 0xbdbdbd, roughness: 0.45, metalness: 0.05, flatShading: true,
  // pushed back slightly so the wireframe overlay draws on top instead of flickering through the surface
  polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 });
const mesh = new THREE.Mesh(morph.geometry, material);
mesh.castShadow = true;
scene.add(mesh);
const wire = new THREE.Mesh(morph.geometry, new THREE.MeshBasicMaterial({ color: 0x000000, wireframe: true, transparent: true, opacity: 0.22 }));
wire.visible = false;
mesh.add(wire);

const brushRing = new THREE.Mesh(
  new THREE.RingGeometry(0.93, 1, 64),
  new THREE.MeshBasicMaterial({ color: 0xff8a1f, transparent: true, opacity: 0.9, depthTest: false, side: THREE.DoubleSide }),
);
brushRing.renderOrder = 10;
brushRing.visible = false;
scene.add(brushRing);

// ───────────────────────── State ─────────────────────────
const state = {
  tool: 'grab',
  brushRadius: 0.45,
  brushStrength: 1,
  hsl: { h: 0.07, s: 0, l: 0.74 },
  tween: null,   // shape morph animation
  qtween: null,  // view preset animation
  spin: { yaw: 0, pitch: 0, roll: 0 }, // rotation inertia (rad/s)
};
function applyColor() { material.color.setHSL(state.hsl.h, state.hsl.s, state.hsl.l); }
applyColor();

// ───────────────────────── Undo ─────────────────────────
const undoStack = [];
const snapshot = () => ({
  offsets: morph.offsets.slice(), params: { ...morph.params },
  pos: mesh.position.clone(), quat: mesh.quaternion.clone(), scale: mesh.scale.clone(), hsl: { ...state.hsl },
});
const initial = snapshot();
function pushUndo() { undoStack.push(snapshot()); if (undoStack.length > 60) undoStack.shift(); }
function restore(s) {
  morph.offsets.set(s.offsets);
  Object.assign(morph.params, s.params);
  mesh.position.copy(s.pos); mesh.quaternion.copy(s.quat); mesh.scale.copy(s.scale);
  state.hsl = { ...s.hsl }; applyColor();
  state.tween = null; state.qtween = null; stopSpin();
  morph.dirty = true;
}
function undo() { const s = undoStack.pop(); if (!s) return toast('Nothing to undo'); restore(s); toast('↶ Undo'); }
function resetAll() { pushUndo(); restore(initial); toast('Reset to cube'); }

// ───────────────────────── Picking helpers ─────────────────────────
const raycaster = new THREE.Raycaster();
const ndc = new THREE.Vector2();
const plane = new THREE.Plane();
function setRay(x, y) { ndc.set((x / innerWidth) * 2 - 1, -(y / innerHeight) * 2 + 1); raycaster.setFromCamera(ndc, camera); }
function pickMesh(x, y) { setRay(x, y); return raycaster.intersectObject(mesh, false)[0] || null; }
function screenToPlane(x, y, point) {
  const n = camera.getWorldDirection(new THREE.Vector3()).negate();
  plane.setFromNormalAndCoplanarPoint(n, point);
  setRay(x, y);
  return raycaster.ray.intersectPlane(plane, new THREE.Vector3());
}

// ───────────────────────── Rotation (nav hand) ─────────────────────────
const ROT_PER_PX = 0.009;
const ROLL_DEADZONE = 0.006;
const _q = new THREE.Quaternion();
function camAxis(x, y, z) { return new THREE.Vector3(x, y, z).applyQuaternion(camera.quaternion); }
// Turntable rotation (like Blender): left/right turns around the true vertical axis, so a straight sideways
// swipe is a clean Y turn; up/down tips toward/away from you; wrist roll spins around your line of sight.
const WORLD_UP = new THREE.Vector3(0, 1, 0);
function applyRotation(yaw, pitch, roll) {
  if (yaw) mesh.quaternion.premultiply(_q.setFromAxisAngle(WORLD_UP, yaw));
  if (pitch) mesh.quaternion.premultiply(_q.setFromAxisAngle(camAxis(1, 0, 0), pitch));
  if (roll) mesh.quaternion.premultiply(_q.setFromAxisAngle(camAxis(0, 0, 1), roll));
  mesh.quaternion.normalize();
}
function stopSpin() { state.spin = { yaw: 0, pitch: 0, roll: 0 }; }

const VIEWS = {
  front: new THREE.Quaternion(),
  side: new THREE.Quaternion().setFromEuler(new THREE.Euler(0, -Math.PI / 2, 0)),
  top: new THREE.Quaternion().setFromEuler(new THREE.Euler(Math.PI / 2, 0, 0)),
  angle: new THREE.Quaternion().setFromEuler(new THREE.Euler(0.45, -0.7, 0)),
};
// The 24 orientations where the object's axes line up with the world axes (every 90° turn).
const SNAP_DEG = 12;
const SNAP_QUATS = (() => {
  const out = [], H = Math.PI / 2;
  for (let a = 0; a < 4; a++) for (let b = 0; b < 4; b++) for (let c = 0; c < 4; c++) {
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(a * H, b * H, c * H));
    if (!out.some((o) => Math.abs(o.dot(q)) > 0.9999)) out.push(q);
  }
  return out;
})();
function nearestSnap(q) {
  let best = null, bestDeg = 180;
  for (const s of SNAP_QUATS) {
    const deg = 2 * Math.acos(Math.min(1, Math.abs(q.dot(s)))) * 180 / Math.PI;
    if (deg < bestDeg) { bestDeg = deg; best = s; }
  }
  return { q: best, deg: bestDeg };
}
// On release, settle onto the nearest 90° angle if you are close to one.
function snapRotation() {
  const { q, deg } = nearestSnap(mesh.quaternion);
  if (deg > SNAP_DEG || deg < 0.05) return;
  stopSpin();
  state.qtween = { from: mesh.quaternion.clone(), to: q.clone(), t0: performance.now(), dur: 180 };
  toast('⊡ Snapped to 90°');
}
const deg = (r) => Math.round(THREE.MathUtils.radToDeg(r)) || 0;
function angleText() {
  const e = new THREE.Euler().setFromQuaternion(mesh.quaternion, 'XYZ');
  const near = nearestSnap(mesh.quaternion).deg <= SNAP_DEG;
  return `🤏 X ${deg(e.x)}°  Y ${deg(e.y)}°  Z ${deg(e.z)}°${near ? '  ⊡ let go to snap' : ''}`;
}

function viewTo(name) {
  pushUndo(); stopSpin();
  state.qtween = { from: mesh.quaternion.clone(), to: VIEWS[name], t0: performance.now(), dur: 500 };
  toast(`View: ${name}`);
}

// ───────────────────────── Operations ─────────────────────────
// Each hand owns at most one operation at a time.
const ops = { nav: null, sculpt: null };

function beginRotate(src) {
  pushUndo(); stopSpin(); state.qtween = null;
  return { kind: 'rotate', src, last: null, roll: null, hist: [] };
}
const MOVE_DEADZONE_PX = 1.2;  // per-frame hand jitter smaller than this is ignored
const RELEASE_ROLLBACK_MS = 110; // opening a pinch nudges the hand: undo the last ~0.1 s of motion on release
// Keep a short trail of where the object was, so letting go can drop the motion caused by letting go.
function recordHist(op, now) {
  op.hist.push({ t: now, q: mesh.quaternion.clone(), pos: mesh.position.clone() });
  while (op.hist.length > 2 && now - op.hist[0].t > 400) op.hist.shift();
}
function rollbackRelease(op, now) {
  const h = op.hist;
  if (!h || h.length < 2) return;
  let k = h.length - 1;
  while (k > 0 && now - h[k].t < RELEASE_ROLLBACK_MS) k--;
  if (op.kind === 'rotate') mesh.quaternion.copy(h[k].q);
  else mesh.position.copy(h[k].pos);
}
function updateRotate(op, p, roll, dt) {
  if (!op.last) { op.last = { ...p }; op.roll = roll; return; }
  let ddx = p.x - op.last.x, ddy = p.y - op.last.y;
  if (op.src === 'hand' && Math.hypot(ddx, ddy) < MOVE_DEADZONE_PX) { ddx = 0; ddy = 0; }
  else op.last = { ...p };
  const yaw = ddx * ROT_PER_PX;
  const pitch = ddy * ROT_PER_PX;
  let r = 0;
  if (roll != null && op.roll != null) {
    const dr = roll - op.roll;
    if (Math.abs(dr) > ROLL_DEADZONE) { r = -dr; op.roll = roll; } // screen angles grow clockwise; 3D grows counter-clockwise
  }
  applyRotation(yaw, pitch, r);
  if (op.src === 'hand') return; // no coasting after a hand lets go: it stops where you leave it
  const k = 1 - Math.exp(-dt * 20);
  const s = state.spin, inv = 1 / Math.max(dt, 1e-3);
  s.yaw += (yaw * inv - s.yaw) * k; s.pitch += (pitch * inv - s.pitch) * k; s.roll += (r * inv - s.roll) * k;
}

// Fist grab: the object follows the hand in X/Y (on screen) and Z (hand toward / away from the camera).
const DEPTH_GAIN = 6; // world units per doubling of apparent fist size (~ moving your hand 40% closer)
const DEPTH_DEADZONE = 0.08; // ignore the small size changes from closing your hand; only a real push/pull moves in Z
const GRAB_SETTLE_MS = 140; // closing a fist shifts the palm: re-anchor during this time so the object doesn't jump
const BOUNDS = { x: 6, yMin: FLOOR_Y + 0.6, yMax: 4.5 };
// Is the screen point on the object or close to it? (generous, so you don't have to be precise)
const _c = new THREE.Vector3();
function nearObject(p, margin = 1.5) {
  if (pickMesh(p.x, p.y)) return true;
  if (!morph.geometry.boundingSphere) return false;
  const r = morph.geometry.boundingSphere.radius * mesh.scale.x;
  const c = _c.copy(mesh.position).project(camera);
  const edge = mesh.position.clone().addScaledVector(camAxis(1, 0, 0), r).project(camera);
  const px = (v) => ({ x: (v.x + 1) / 2 * innerWidth, y: (1 - v.y) / 2 * innerHeight });
  const pc = px(c), pe = px(edge);
  return Math.hypot(p.x - pc.x, p.y - pc.y) < Math.hypot(pe.x - pc.x, pe.y - pc.y) * margin;
}
let missToastT = 0;
function beginGrabMove(src, p, size) {
  if (src === 'hand' && !nearObject(p)) {
    const now = performance.now();
    if (now - missToastT > 2000) { toast('Close your fist over the object to pick it up'); missToastT = now; }
    return { kind: 'grabmiss', src };
  }
  pushUndo(); stopSpin();
  material.emissive.setHex(0x1f2f45); // held: faint blue glow
  return { kind: 'grabmove', src, t0: performance.now(), pos0: mesh.position.clone(), world0: screenToPlane(p.x, p.y, mesh.position), s0: size, dzMouse: 0, hist: [] };
}
function updateGrabMove(op, p, size) {
  if (op.src === 'hand' && performance.now() - op.t0 < GRAB_SETTLE_MS) {
    op.world0 = screenToPlane(p.x, p.y, op.pos0); op.s0 = size; return;
  }
  const w = screenToPlane(p.x, p.y, op.pos0);
  const target = op.pos0.clone();
  if (w && op.world0) target.add(w.sub(op.world0));
  let dz = op.dzMouse;
  if (size && op.s0) {
    const l = Math.log(size / op.s0);
    if (Math.abs(l) > DEPTH_DEADZONE) dz += DEPTH_GAIN * (l - Math.sign(l) * DEPTH_DEADZONE);
  }
  if (dz) target.addScaledVector(camera.position.clone().sub(op.pos0).normalize(), dz);
  target.x = clamp(target.x, -BOUNDS.x, BOUNDS.x);
  target.y = clamp(target.y, BOUNDS.yMin, BOUNDS.yMax);
  const maxZ = camera.position.z - 2.5;
  target.z = clamp(target.z, -12, maxZ);
  mesh.position.lerp(target, 0.6); // a little smoothing so it doesn't jitter
}

// XYZ gizmo shown on the object while it is grabbed
const gizmo = new THREE.Group();
[[1, 0, 0, 0xe0504f], [0, 1, 0, 0x8fd14f], [0, 0, 1, 0x4f8fe0]].forEach(([x, y, z, c]) => {
  const a = new THREE.ArrowHelper(new THREE.Vector3(x, y, z), new THREE.Vector3(), 1.9, c, 0.28, 0.16);
  a.traverse((o) => { if (o.material) { o.material.depthTest = false; o.material.transparent = true; } o.renderOrder = 11; });
  gizmo.add(a);
});
gizmo.visible = false;
scene.add(gizmo);
// While held: a dashed line down to a ring on the floor shows exactly where the object sits in X/Z
const dropLine = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]),
  new THREE.LineDashedMaterial({ color: 0x4fa3ff, dashSize: 0.15, gapSize: 0.1, transparent: true, opacity: 0.85 }));
const floorMark = new THREE.Mesh(new THREE.RingGeometry(0.5, 0.6, 48),
  new THREE.MeshBasicMaterial({ color: 0x4fa3ff, transparent: true, opacity: 0.7, side: THREE.DoubleSide }));
floorMark.rotation.x = -Math.PI / 2;
dropLine.visible = floorMark.visible = false;
scene.add(dropLine, floorMark);

// Right-hand gestures that pick a brush directly, no menu needed
// Sculpt (orange) hand gestures that pick a brush directly. ✌️ ☝️ 🤘 belong to the blue hand (LEFT_PICK).
const GESTURE_TOOL = { fist: 'grab' };
// Blue-hand finger signs: on the clay they sculpt right away at the fingertip;
// held in empty space they pick that brush for the orange hand's pinch.
const LEFT_PICK = { peace: 'inflate', point: 'deflate', rock: 'smooth' };
const PICK_EMOJI = { peace: '✌️', point: '☝️', rock: '🤘' };
const PICK_MS = 350;
const pick = { g: null, t: 0, done: false };
// Sculpt-hand gestures whose brush point is the fingertip, not the palm
const TIP_GESTURES = new Set(['point', 'peace', 'rock', 'pinch']);
const NAV_TIP_GESTURES = new Set(['point', 'peace', 'rock']);

function beginTool(src, p, tool = state.tool) {
  const op = { kind: 'tool', tool, src, x0: p.x, y0: p.y };
  pushUndo();
  switch (op.tool) {
    case 'scale': op.scale0 = mesh.scale.x; break;
    case 'morph': state.tween = null; op.v0 = morph.params.shape; break;
    case 'twist': case 'taper': case 'bend': op.v0 = morph.params[op.tool]; break;
    case 'paint':
      op.hsl0 = { ...state.hsl };
      if (op.hsl0.s < 0.1) { op.hsl0.s = 0.62; op.hsl0.l = 0.55; }
      break;
    case 'grab': {
      const hit = pickMesh(p.x, p.y);
      if (hit) {
        op.hitWorld = hit.point.clone();
        op.local0 = mesh.worldToLocal(hit.point.clone());
        op.sel = morph.selectRadius(op.local0, state.brushRadius);
        op.off0 = morph.offsets.slice();
      }
      break;
    }
  }
  return op;
}
function updateTool(op, p, dt) {
  const dx = p.x - op.x0, dy = p.y - op.y0;
  const P = morph.params;
  switch (op.tool) {
    case 'scale': mesh.scale.setScalar(clamp(op.scale0 * Math.exp((dx - dy) * 0.004), 0.15, 5)); break;
    case 'morph': P.shape = clamp(op.v0 + dx / 160, 0, SHAPES.length - 1); morph.dirty = true; break;
    case 'twist': P.twist = clamp(op.v0 + dx * 0.012, -TAU, TAU); morph.dirty = true; break;
    case 'taper': P.taper = clamp(op.v0 + dx * 0.003, -0.95, 0.95); morph.dirty = true; break;
    case 'bend': P.bend = clamp(op.v0 + dx * 0.004, -1.6, 1.6); morph.dirty = true; break;
    case 'paint':
      state.hsl = { h: (((op.hsl0.h + dx * 0.0015) % 1) + 1) % 1, s: op.hsl0.s, l: clamp(op.hsl0.l - dy * 0.0015, 0.12, 0.9) };
      applyColor();
      break;
    case 'grab': {
      if (!op.sel) break;
      const w = screenToPlane(p.x, p.y, op.hitWorld);
      if (w) morph.grab(op.sel, op.off0, mesh.worldToLocal(w).sub(op.local0), state.brushStrength);
      break;
    }
    case 'inflate': case 'deflate': case 'smooth': case 'flatten': {
      const hit = pickMesh(p.x, p.y);
      if (!hit) break;
      const local = mesh.worldToLocal(hit.point.clone());
      const sel = morph.selectRadius(local, state.brushRadius);
      const s = state.brushStrength;
      if (op.tool === 'inflate') morph.inflate(sel, 0.9 * s * dt);
      else if (op.tool === 'deflate') morph.inflate(sel, -0.9 * s * dt);
      else if (op.tool === 'smooth') morph.smooth(sel, Math.min(1, 5 * s * dt));
      else morph.flatten(sel, local, hit.face.normal, Math.min(1, 4 * s * dt));
      break;
    }
  }
}

// Thumb + middle pinch on the sculpt hand: drag left/right = brush radius, up/down = strength.
function beginBrush(src, p) {
  const hit = pickMesh(p.x, p.y);
  return { kind: 'brush', src, x0: p.x, y0: p.y, r0: state.brushRadius, s0: state.brushStrength, hit };
}
function updateBrush(op, p) {
  state.brushRadius = clamp(op.r0 * Math.exp((p.x - op.x0) * 0.006), 0.1, 1.5);
  state.brushStrength = clamp(op.s0 - (p.y - op.y0) * 0.008, 0.1, 3);
}

// ───────────────────────── UI construction ─────────────────────────
function buildToolbar() {
  const nav = $('#tools');
  let group = '';
  for (const t of TOOLS) {
    if (t.group !== group) { group = t.group; nav.insertAdjacentHTML('beforeend', `<div class="group">${group}</div>`); }
    nav.insertAdjacentHTML('beforeend',
      `<button class="tool hx" data-tool="${t.id}" data-dwell title="${t.label} (${t.key.toUpperCase()})">
        <span class="ic">${t.icon}</span><span class="lb">${t.label}</span>${t.gesture ? `<span class="gest ${t.id === 'grab' ? 'sc' : 'nav'}" title="${t.id === 'grab' ? 'Orange-hand' : 'Blue-hand'} gesture">${t.gesture}</span>` : `<kbd>${t.key.toUpperCase()}</kbd>`}</button>`);
  }
  nav.addEventListener('click', (e) => { const b = e.target.closest('[data-tool]'); if (b) setTool(b.dataset.tool); });
}
function buildShapes() {
  const bar = $('#shapes');
  SHAPES.forEach((name, i) => {
    bar.insertAdjacentHTML('beforeend',
      `<button class="shape hx" data-shape="${i}" data-dwell><span class="ic">${SHAPE_ICONS[i]}</span>${name}</button>`);
  });
  bar.addEventListener('click', (e) => { const b = e.target.closest('[data-shape]'); if (b) morphTo(+b.dataset.shape); });
}
function morphTo(i) {
  if (Math.abs(morph.params.shape - i) < 1e-3) return;
  pushUndo();
  state.tween = { from: morph.params.shape, to: i, t0: performance.now(), dur: 650 };
  toast(`Morphing to ${SHAPES[i]}`);
}

function shapeLabel(v) {
  const a = Math.floor(v), f = v - a;
  if (f < 0.02 || a >= SHAPES.length - 1) return SHAPES[Math.round(v)];
  if (f > 0.98) return SHAPES[a + 1];
  return `${SHAPES[a]} → ${SHAPES[a + 1]} ${Math.round(f * 100)}%`;
}
// Read-only meters in the right panel. Every value is changed by hand gestures, not by dragging these.
const METERS = {
  shape: { min: 0, max: SHAPES.length - 1, get: () => morph.params.shape, fmt: shapeLabel, tool: 'morph' },
  twist: { min: -TAU, max: TAU, get: () => morph.params.twist, fmt: (v) => `${Math.round((v * 180) / Math.PI)}°`, tool: 'twist' },
  taper: { min: -0.95, max: 0.95, get: () => morph.params.taper, fmt: (v) => v.toFixed(2), tool: 'taper' },
  bend: { min: -1.6, max: 1.6, get: () => morph.params.bend, fmt: (v) => `${Math.round(v * 90)}°`, tool: 'bend' },
  scale: { min: 0.15, max: 5, get: () => mesh.scale.x, fmt: (v) => `${v.toFixed(2)}×`, tool: 'scale' },
  radius: { min: 0.1, max: 1.5, get: () => state.brushRadius, fmt: (v) => v.toFixed(2), brush: true },
  strength: { min: 0.1, max: 3, get: () => state.brushStrength, fmt: (v) => v.toFixed(2), brush: true },
};
function refreshProps() {
  const sop = ops.sculpt;
  document.querySelectorAll('.meter').forEach((el) => {
    const m = METERS[el.dataset.m], v = m.get();
    el.style.setProperty('--t', (v - m.min) / (m.max - m.min));
    el.parentElement.querySelector('.val').textContent = m.fmt(v);
    const live = sop && ((sop.kind === 'tool' && sop.tool === m.tool) || (sop.kind === 'brush' && m.brush));
    el.parentElement.classList.toggle('live', !!live);
  });
  const shapeIdx = Math.round(morph.params.shape);
  document.querySelectorAll('[data-shape]').forEach((b) =>
    b.classList.toggle('active', +b.dataset.shape === shapeIdx && Math.abs(morph.params.shape - shapeIdx) < 0.02));
}

function readout(op) {
  if (!op) return '';
  if (op.kind === 'tool' && TOOL[op.tool].sculpt) return `${TOOL[op.tool].gesture || ''} ${TOOL[op.tool].label}`;
  if (op.kind === 'brush') return `Brush ${state.brushRadius.toFixed(2)} · strength ${state.brushStrength.toFixed(2)}`;
  if (op.kind !== 'tool') return '';
  switch (op.tool) {
    case 'morph': return `◐ ${shapeLabel(morph.params.shape)}`;
    case 'twist': return `🌀 Twist ${METERS.twist.fmt(morph.params.twist)}`;
    case 'taper': return `⏃ Taper ${morph.params.taper.toFixed(2)}`;
    case 'bend': return `⌒ Bend ${METERS.bend.fmt(morph.params.bend)}`;
    case 'scale': return `⤢ ${mesh.scale.x.toFixed(2)}×`;
    case 'paint': return `🎨 Hue ${Math.round(state.hsl.h * 360)}° · light ${Math.round(state.hsl.l * 100)}%`;
    default: return '';
  }
}

function setTool(id) {
  if (!TOOL[id]) return;
  state.tool = id;
  document.querySelectorAll('[data-tool]').forEach((b) => b.classList.toggle('active', b.dataset.tool === id));
  $('#toolName').textContent = `${TOOL[id].icon} ${TOOL[id].label}`;
  $('#toolHint').textContent = TOOL[id].hint;
  $('#brushProps').classList.toggle('dim', !TOOL[id].sculpt);
}

let toastTimer;
function toast(msg) {
  const t = $('#toast');
  t.textContent = msg; t.classList.add('show');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('show'), 1300);
}
function flash(el) { el.classList.remove('flash'); void el.offsetWidth; el.classList.add('flash'); }

function exportOBJ() {
  mesh.updateMatrixWorld();
  const blob = new Blob([morph.toOBJ(mesh.matrixWorld)], { type: 'text/plain' });
  const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: 'hand-sculpt.obj' });
  a.click(); URL.revokeObjectURL(a.href);
  toast('Exported hand-sculpt.obj');
}

document.getElementById('ver').textContent = VERSION;
const tracker = new HandTracker($('#video'), $('#overlay'));
const ACTIONS = {
  undo, reset: resetAll, export: exportOBJ,
  front: () => viewTo('front'), side: () => viewTo('side'), top: () => viewTo('top'), angle: () => viewTo('angle'),
  center: () => { pushUndo(); mesh.position.set(0, 0, 0); toast('Centered'); },
  wire: () => { wire.visible = !wire.visible; $('[data-action=wire]').classList.toggle('on', wire.visible); toast(wire.visible ? 'Wireframe on' : 'Wireframe off'); },
  shading: () => {
    material.flatShading = !material.flatShading; material.needsUpdate = true;
    $('[data-action=shading]').textContent = material.flatShading ? '◆ Flat' : '● Smooth';
    toast(material.flatShading ? 'Flat shading: faceted' : 'Smooth shading');
  },
  swap: () => {
    tracker.swap = !tracker.swap;
    $('[data-action=swap]').textContent = tracker.swap ? '⇄ L sculpts' : '⇄ R sculpts';
    endOp('nav'); endOp('sculpt');
    toast(tracker.swap ? 'Right hand navigates, left hand sculpts' : 'Left hand navigates, right hand sculpts');
  },
  help: () => $('#help').classList.toggle('show'),
  camera: startCamera,
};
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-action]');
  if (b && ACTIONS[b.dataset.action]) ACTIONS[b.dataset.action]();
});

// ───────────────────────── Camera ─────────────────────────
function setStatus(text, cls = '') { const s = $('#status'); s.textContent = text; s.className = cls; }
async function startCamera() {
  $('#help').classList.remove('show');
  if (tracker.ready) return;
  $('#camwrap').classList.add('on');
  try {
    await tracker.init((m) => setStatus(m, 'busy'));
    setStatus('Raise both hands: left (blue) navigates, right (orange) sculpts', 'ok');
    toast('Hand tracking on');
    runCalibration();
  } catch (err) {
    console.error(err);
    $('#camwrap').classList.remove('on');
    setStatus(`Camera unavailable (${err.name || 'error'}). Using the mouse instead.`, 'err');
  }
}

// ───────────────────────── Calibration ─────────────────────────
// Learns which hand is your right one on this camera (MediaPipe's left/right label depends on mirroring).
function runCalibration() {
  if (!tracker.ready) return toast('Start the camera first');
  endOp('nav'); endOp('sculpt');
  const card = $('#calib');
  card.classList.add('show');
  $('#calibMsg').textContent = 'Raise only your RIGHT hand, palm facing the screen, and hold it still.';
  $('#calibBar').style.width = '0%';
  $('#calibSkip').style.display = tracker.calib ? '' : 'none';
  tracker.onCalib = (e) => {
    if (e.done) {
      card.classList.remove('show');
      toast('✓ Calibrated: your right hand sculpts (orange)');
      return;
    }
    $('#calibBar').style.width = `${Math.round(Math.min(1, e.progress) * 100)}%`;
    $('#calibMsg').textContent = e.hands > 1 ? 'Only one hand please: lower your left hand.'
      : e.hands === 0 ? 'Raise only your RIGHT hand, palm facing the screen, and hold it still.' : 'Hold still…';
  };
  tracker.startCalibration();
}
ACTIONS.calibrate = runCalibration;
function skipCalibration() {
  if (!tracker.calibrating || !tracker.calib) return;
  tracker.cancelCalibration();
  $('#calib').classList.remove('show');
  toast('Kept your last calibration');
}
ACTIONS.calibSkip = skipCalibration;

// ───────────────────────── Hand input ─────────────────────────

const hands = {
  nav: { seen: -1e9, g: 'relaxed', p: null, size: null, roll: null },
  sculpt: { seen: -1e9, g: 'relaxed', p: null, size: null, roll: null },
};
const dwell = { el: null, t: 0, done: false };
const DWELL_MS = 650;
const LOST_MS = 250;
let inputMode = 'mouse';
const mouse = { x: innerWidth / 2, y: innerHeight / 2 };
const IDLE = new Set(['open', 'relaxed', 'point', 'peace', 'rock', 'three']); // nav-hand gestures that just point

const uiAt = (x, y) => document.elementFromPoint(x, y)?.closest('.hx') || null;

function endOp(role) {
  const op = ops[role];
  ops[role] = null;
  if (!op) return;
  if (op.kind === 'grabmove') material.emissive.setHex(0x000000);
  if (op.src === 'hand' && (op.kind === 'rotate' || op.kind === 'grabmove')) rollbackRelease(op, performance.now());
  if (op.kind === 'rotate') snapRotation();
}

function startNavGesture(g) {
  const h = hands.nav;
  if (g === 'pinch') {
    const el = uiAt(h.p.x, h.p.y);
    if (el) { el.click(); flash(el); ops.nav = { kind: 'ui', src: 'hand' }; return; }
    ops.nav = beginRotate('hand');
  } else if (g === 'fist') {
    ops.nav = beginGrabMove('hand', h.p, h.size);
  }
}
function startSculptGesture(g) {
  const h = hands.sculpt;
  if (g === 'pinch') ops.sculpt = beginTool('hand', h.p);
  else if (g === 'mpinch') ops.sculpt = beginBrush('hand', h.p);
  else if (GESTURE_TOOL[g]) ops.sculpt = beginTool('hand', h.p, GESTURE_TOOL[g]);
}

function handleRole(role, data, now) {
  const h = hands[role];
  if (!data) {
    if (now - h.seen > LOST_MS && h.g !== 'relaxed') { if (ops[role]?.src === 'hand') endOp(role); h.g = 'relaxed'; }
    return;
  }
  h.seen = now;
  const tipSet = role === 'sculpt' ? TIP_GESTURES : NAV_TIP_GESTURES;
  const at = data.tip && tipSet.has(data.gesture) ? data.tip : data;
  h.p = { x: at.x * innerWidth, y: at.y * innerHeight };
  h.size = data.palmSize;
  h.roll = data.roll;
  if (data.gesture !== h.g) {
    if (ops[role]?.src === 'hand') endOp(role);
    h.g = data.gesture;
    (role === 'nav' ? startNavGesture : startSculptGesture)(h.g);
  }
}

function handleHands(hs, now) {
  if (tracker.calibrating) { $('#cursorL').classList.add('hidden'); $('#cursorR').classList.add('hidden'); return; }
  const navData = tracker.swap ? hs.right : hs.left;
  const sculptData = tracker.swap ? hs.left : hs.right;

  if (navData || sculptData) {
    if (inputMode !== 'hand') { inputMode = 'hand'; document.body.classList.add('handmode'); endOp('nav'); endOp('sculpt'); }
  } else if (inputMode === 'hand' && now - Math.max(hands.nav.seen, hands.sculpt.seen) > 600) {
    inputMode = 'mouse'; document.body.classList.remove('handmode');
  }
  handleRole('nav', navData, now);
  handleRole('sculpt', sculptData, now);

  // Dwell-to-select: nav hand hovering over a tool or shape
  let progress = 0;
  document.querySelectorAll('.hx.hover').forEach((e) => e.classList.remove('hover'));
  if (navData && IDLE.has(hands.nav.g)) {
    const el = uiAt(hands.nav.p.x, hands.nav.p.y);
    if (el) el.classList.add('hover');
    const target = el && el.hasAttribute('data-dwell') ? el : null;
    if (target !== dwell.el) { dwell.el = target; dwell.t = now; dwell.done = false; }
    else if (target && !dwell.done) {
      progress = (now - dwell.t) / DWELL_MS;
      if (progress >= 1) { target.click(); flash(target); dwell.done = true; progress = 0; }
    }
  } else dwell.el = null;

  // Left ✌️ / ☝️ / 🤘 held away from the menus picks Inflate / Dent / Smooth for the right hand
  const lg = hands.nav.g;
  if (navData && LEFT_PICK[lg] && !ops.nav && pickMesh(hands.nav.p.x, hands.nav.p.y)) {
    ops.nav = beginTool('hand', hands.nav.p, LEFT_PICK[lg]); // blue fingertip on the clay: sculpt now
    if (state.tool !== LEFT_PICK[lg]) setTool(LEFT_PICK[lg]);
    pick.g = lg; pick.done = true;
  }
  if (navData && LEFT_PICK[lg] && ops.nav?.kind !== 'tool' && !uiAt(hands.nav.p.x, hands.nav.p.y)) {
    if (pick.g !== lg) { pick.g = lg; pick.t = now; pick.done = false; }
    else if (!pick.done) {
      progress = (now - pick.t) / PICK_MS;
      if (progress >= 1) {
        pick.done = true; progress = 0;
        setTool(LEFT_PICK[lg]);
        const b = $(`[data-tool=${LEFT_PICK[lg]}]`); if (b) flash(b);
        toast(`${PICK_EMOJI[lg]} ${TOOL[LEFT_PICK[lg]].label} picked: right hand pinch on the clay`);
      }
    }
  } else pick.g = null;

  const overObj = navData && !ops.nav && nearObject(hands.nav.p);
  const navLabel = {
    pinch: ops.nav?.kind === 'ui' ? 'Pressed' : 'Rotate · turn wrist to roll',
    fist: ops.nav?.kind === 'grabmove' ? 'Holding · open hand to put down' : 'Fist over the object to pick it up',
    peace: ops.nav?.kind === 'tool' ? '✌️ Inflating' : '✌️ Inflate · touch the clay',
    point: ops.nav?.kind === 'tool' ? '☝️ Denting' : '☝️ Dent · touch the clay',
    rock: ops.nav?.kind === 'tool' ? '🤘 Smoothing' : '🤘 Smooth · sweep the clay',
  };
  const navIdle = overObj ? '✊ make a fist to pick it up' : 'Menu · ✊ move · 🤏 rotate';
  drawCursor($('#cursorL'), navData && hands.nav, progress,
    (LEFT_PICK[lg] && uiAt(hands.nav.p.x, hands.nav.p.y) ? null : navLabel[lg]) || navIdle);
  const sg = hands.sculpt.g;
  const sculptLabel = sg === 'mpinch' ? 'Brush size' : sg === 'pinch' ? TOOL[state.tool].label
    : GESTURE_TOOL[sg] ? TOOL[GESTURE_TOOL[sg]].label : `🤏 ${TOOL[state.tool].label}`;
  drawCursor($('#cursorR'), sculptData && hands.sculpt, 0, sculptLabel);

  // Gesture + live pinch gap (pinch registers below 0.32) so you can see how close you are
  const lbl = (d, h) => (d ? `${GESTURE_LABEL[h.g]} <small>gap ${d.pinchRatio.toFixed(2)}</small>` : '—');
  $('#gesture').innerHTML = `<span class="nav">L ${lbl(navData, hands.nav)}</span><span class="sc">R ${lbl(sculptData, hands.sculpt)}</span>`;
}

function drawCursor(el, h, progress, label) {
  if (!h) { el.classList.add('hidden'); return; }
  el.classList.remove('hidden');
  el.style.transform = `translate(${h.p.x}px, ${h.p.y}px)`;
  el.classList.toggle('pinch', h.g === 'pinch' || h.g === 'fist' || !!GESTURE_TOOL[h.g] && el.id === 'cursorR');
  el.classList.toggle('mpinch', h.g === 'mpinch');
  el.querySelector('.lbl').textContent = label;
  const prog = el.querySelector('.prog');
  if (prog) prog.style.strokeDashoffset = String(113 * (1 - clamp(progress, 0, 1)));
}

// ───────────────────────── Mouse fallback ─────────────────────────
// Left drag = tool · Right drag = rotate · Shift/middle drag = move (scroll while moving = Z) · Alt drag = brush size
canvas.addEventListener('contextmenu', (e) => e.preventDefault());
canvas.addEventListener('pointerdown', (e) => {
  if (inputMode !== 'mouse') return;
  canvas.setPointerCapture(e.pointerId);
  const p = { x: e.clientX, y: e.clientY };
  if (e.button === 2) ops.nav = beginRotate('mouse');
  else if (e.button === 1 || (e.button === 0 && e.shiftKey)) ops.nav = beginGrabMove('mouse', p, null);
  else if (e.button === 0 && e.altKey) ops.sculpt = beginBrush('mouse', p);
  else if (e.button === 0) ops.sculpt = beginTool('mouse', p);
});
canvas.addEventListener('pointerup', () => {
  if (ops.nav?.src === 'mouse') endOp('nav');
  if (ops.sculpt?.src === 'mouse') endOp('sculpt');
});
addEventListener('pointermove', (e) => { mouse.x = e.clientX; mouse.y = e.clientY; });
canvas.addEventListener('wheel', (e) => {
  e.preventDefault();
  if (ops.nav?.kind === 'grabmove') { ops.nav.dzMouse -= e.deltaY * 0.005; return; }
  camera.position.setLength(clamp(camera.position.length() * (1 + e.deltaY * 0.001), 3.5, 18));
}, { passive: false });

// ───────────────────────── Keyboard ─────────────────────────
addEventListener('keydown', (e) => {
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); return undo(); }
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  const k = e.key.toLowerCase();
  const t = TOOLS.find((x) => x.key === k);
  if (t) return setTool(t.id);
  if (k === '[') state.brushRadius = clamp(state.brushRadius - 0.05, 0.1, 1.5);
  else if (k === ']') state.brushRadius = clamp(state.brushRadius + 0.05, 0.1, 1.5);
  else if (k === 'w') ACTIONS.wire();
  else if (k === 'f') ACTIONS.shading();
  else if (k === 'h' || k === '?') ACTIONS.help();
  else if (k === 'escape') { $('#help').classList.remove('show'); skipCalibration(); }
});

addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
});

// ───────────────────────── Main loop ─────────────────────────
const opPoint = (op, role) => (op.src === 'mouse' ? mouse : hands[role].p);

function runOps(dt) {
  const n = ops.nav;
  if (n) {
    const p = opPoint(n, 'nav');
    if (n.kind === 'rotate') updateRotate(n, p, n.src === 'hand' ? hands.nav.roll : null, dt);
    else if (n.kind === 'grabmove') updateGrabMove(n, p, n.src === 'hand' ? hands.nav.size : null);
    else if (n.kind === 'tool') updateTool(n, p, dt);
    if (n.hist) recordHist(n, performance.now());
  } else {
    // Inertia after letting go of a rotation
    const s = state.spin, decay = Math.exp(-dt * 3.5);
    if (Math.abs(s.yaw) + Math.abs(s.pitch) + Math.abs(s.roll) > 0.02) {
      applyRotation(s.yaw * dt, s.pitch * dt, s.roll * dt);
      s.yaw *= decay; s.pitch *= decay; s.roll *= decay;
    } else stopSpin();
  }
  const s = ops.sculpt;
  if (s) {
    const p = opPoint(s, 'sculpt');
    if (s.kind === 'tool') updateTool(s, p, dt);
    else if (s.kind === 'brush') updateBrush(s, p);
  }
  gizmo.visible = dropLine.visible = floorMark.visible = n?.kind === 'grabmove';
  if (gizmo.visible) {
    gizmo.position.copy(mesh.position); gizmo.scale.setScalar(Math.max(0.7, mesh.scale.x));
    const pos = dropLine.geometry.attributes.position;
    pos.setXYZ(0, mesh.position.x, mesh.position.y, mesh.position.z);
    pos.setXYZ(1, mesh.position.x, FLOOR_Y, mesh.position.z);
    pos.needsUpdate = true; dropLine.computeLineDistances();
    floorMark.position.set(mesh.position.x, FLOOR_Y + 0.01, mesh.position.z);
    floorMark.scale.setScalar(Math.max(0.7, mesh.scale.x));
  }
}

const brushN = new THREE.Vector3();
function placeRing(hit) {
  brushN.copy(hit.face.normal).transformDirection(mesh.matrixWorld);
  brushRing.position.copy(hit.point).addScaledVector(brushN, 0.01);
  brushRing.lookAt(hit.point.clone().add(brushN));
  brushRing.scale.setScalar(state.brushRadius * mesh.scale.x);
  brushRing.visible = true;
}
const RING_COLOR = { grab: 0xffb35c, inflate: 0x8fd14f, deflate: 0xe0504f, smooth: 0x7fd4ff, flatten: 0xd9b3ff };
function updateBrushRing() {
  brushRing.visible = false;
  const navBrush = ops.nav?.kind === 'tool' ? ops.nav : null;
  if (navBrush) { // blue hand sculpting
    const p = opPoint(navBrush, 'nav'), hit = pickMesh(p.x, p.y);
    if (hit) { brushRing.material.color.set(RING_COLOR[navBrush.tool] ?? 0xffffff); placeRing(hit); }
    return;
  }
  const op = ops.sculpt;
  if (op?.kind === 'brush') { // resizing: keep the ring where the gesture started
    const p = opPoint(op, 'sculpt');
    const hit = op.hit || pickMesh(p.x, p.y);
    if (hit) { op.hit = hit; brushRing.material.color.set(0x7fd4ff); placeRing(hit); }
    return;
  }
  const activeTool = op?.kind === 'tool' ? op.tool : state.tool;
  const handIdle = inputMode === 'hand' && !op;
  if (!TOOL[activeTool].sculpt && !handIdle) return;
  if (op?.kind === 'tool' && op.tool === 'grab' && op.sel) return;
  let p = null;
  if (inputMode === 'mouse') p = mouse;
  else if (hands.sculpt.p && performance.now() - hands.sculpt.seen < LOST_MS) p = hands.sculpt.p;
  if (!p) return;
  const hit = pickMesh(p.x, p.y);
  if (!hit) return;
  brushRing.material.color.set(op ? (RING_COLOR[activeTool] ?? 0xffffff) : 0xff8a1f);
  placeRing(hit);
}

function showReadout(el, text, p) {
  if (!text || !p) { el.classList.remove('show'); return; }
  el.textContent = text;
  el.style.transform = `translate(${p.x + 28}px, ${p.y - 46}px)`;
  el.classList.add('show');
}
function updateReadout() {
  const s = ops.sculpt, n = ops.nav;
  if (n?.kind === 'tool') showReadout($('#readout'), readout(n), opPoint(n, 'nav'));
  else showReadout($('#readout'), readout(s), s && opPoint(s, 'sculpt'));
  const navText = n?.kind === 'grabmove'
    ? `✊ X ${mesh.position.x.toFixed(2)}  Y ${mesh.position.y.toFixed(2)}  Z ${mesh.position.z.toFixed(2)}`
    : n?.kind === 'rotate' ? angleText() : '';
  showReadout($('#readoutL'), navText, n && opPoint(n, 'nav'));
}

let last = performance.now(), fpsAcc = 0, fpsN = 0;
function loop(now) {
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  fpsAcc += dt; fpsN++;
  if (fpsAcc > 0.5) { $('#fps').textContent = `${Math.round(fpsN / fpsAcc)} fps`; fpsAcc = 0; fpsN = 0; }

  if (tracker.ready) {
    const hs = tracker.update(now);
    handleHands(hs, now);
    const n = (hs.left ? 1 : 0) + (hs.right ? 1 : 0);
    $('#hands').textContent = n ? `${'✋'.repeat(n)} ${n} hand${n > 1 ? 's' : ''}` : 'No hands';
  }

  runOps(dt);

  if (state.tween) {
    const tw = state.tween, k = clamp((now - tw.t0) / tw.dur, 0, 1);
    const e = k < 0.5 ? 2 * k * k : 1 - (-2 * k + 2) ** 2 / 2;
    morph.params.shape = tw.from + (tw.to - tw.from) * e;
    morph.dirty = true;
    if (k >= 1) state.tween = null;
  }
  if (state.qtween) {
    const tw = state.qtween, k = clamp((now - tw.t0) / tw.dur, 0, 1);
    const e = 1 - (1 - k) ** 3;
    mesh.quaternion.slerpQuaternions(tw.from, tw.to, e);
    if (k >= 1) state.qtween = null;
  }

  morph.update();
  updateBrushRing();
  updateReadout();
  refreshProps();
  renderer.render(scene, camera);
  requestAnimationFrame(loop);
}

buildToolbar();
buildShapes();
setTool('grab');
$('#verts').textContent = `${morph.count.toLocaleString()} verts`;
window.handSculpt = { tracker, mesh, morph, state, ops }; // for debugging in the console
requestAnimationFrame(loop);
