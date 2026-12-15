// Shape engine: one high-resolution mesh that can morph between primitives,
// take Blender-style deformers (twist / taper / bend), and be sculpted.
import * as THREE from 'three';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';

export const SHAPES = ['Cube', 'Sphere', 'Cylinder', 'Cone', 'Pyramid', 'Diamond'];
export const SHAPE_ICONS = ['■', '●', '▮', '▲', '◭', '◆'];

// Map a point on the surface of the [-1,1]^3 cube onto shape k.
function shapeFn(k, x, y, z, out) {
  switch (k) {
    case 0: // cube
      out[0] = x; out[1] = y; out[2] = z; break;
    case 1: { // sphere (even "spherified cube" mapping)
      const x2 = x * x, y2 = y * y, z2 = z * z, R = 1.25;
      out[0] = R * x * Math.sqrt(Math.max(0, 1 - y2 / 2 - z2 / 2 + (y2 * z2) / 3));
      out[1] = R * y * Math.sqrt(Math.max(0, 1 - z2 / 2 - x2 / 2 + (z2 * x2) / 3));
      out[2] = R * z * Math.sqrt(Math.max(0, 1 - x2 / 2 - y2 / 2 + (x2 * y2) / 3));
      break;
    }
    case 2: { // cylinder (square -> disk in XZ)
      const R = 1.15;
      out[0] = R * x * Math.sqrt(1 - (z * z) / 2);
      out[1] = y * 1.05;
      out[2] = R * z * Math.sqrt(1 - (x * x) / 2);
      break;
    }
    case 3: { // cone
      const f = ((1 - y) / 2) * 0.985 + 0.015, R = 1.3;
      out[0] = R * f * x * Math.sqrt(1 - (z * z) / 2);
      out[1] = y * 1.1;
      out[2] = R * f * z * Math.sqrt(1 - (x * x) / 2);
      break;
    }
    case 4: { // square pyramid
      const f = ((1 - y) / 2) * 0.985 + 0.015, R = 1.3;
      out[0] = R * f * x; out[1] = y * 1.05; out[2] = R * f * z;
      break;
    }
    case 5: { // octahedron / diamond
      const s = Math.abs(x) + Math.abs(y) + Math.abs(z), R = 1.55;
      out[0] = (R * x) / s; out[1] = (R * y) / s; out[2] = (R * z) / s;
      break;
    }
  }
}

export class MorphMesh {
  constructor(segments = 28) {
    let g = new THREE.BoxGeometry(2, 2, 2, segments, segments, segments);
    g.deleteAttribute('normal');
    g.deleteAttribute('uv');
    g = mergeVertices(g, 1e-4); // share vertices across cube edges so sculpting has no seams
    g.clearGroups();
    this.geometry = g;
    this.count = g.attributes.position.count;

    const base = g.attributes.position.array;
    const o = [0, 0, 0];
    this.targets = SHAPES.map((_, k) => {
      const a = new Float32Array(this.count * 3);
      for (let i = 0; i < this.count; i++) {
        shapeFn(k, base[3 * i], base[3 * i + 1], base[3 * i + 2], o);
        a[3 * i] = o[0]; a[3 * i + 1] = o[1]; a[3 * i + 2] = o[2];
      }
      return a;
    });

    this.offsets = new Float32Array(this.count * 3); // sculpt displacements
    this.params = { shape: 0, twist: 0, taper: 0, bend: 0 };
    this._buildNeighbors(g.index.array);
    this.dirty = true;
    this.update();
  }

  _buildNeighbors(index) {
    const sets = Array.from({ length: this.count }, () => new Set());
    for (let t = 0; t < index.length; t += 3) {
      const a = index[t], b = index[t + 1], c = index[t + 2];
      sets[a].add(b).add(c); sets[b].add(a).add(c); sets[c].add(a).add(b);
    }
    this.nbStart = new Int32Array(this.count + 1);
    let total = 0;
    sets.forEach((s, i) => { this.nbStart[i] = total; total += s.size; });
    this.nbStart[this.count] = total;
    this.nb = new Int32Array(total);
    sets.forEach((s, i) => { let k = this.nbStart[i]; s.forEach((n) => { this.nb[k++] = n; }); });
  }

  update() {
    if (!this.dirty) return false;
    const pos = this.geometry.attributes.position.array;
    const { shape, twist, taper, bend } = this.params;
    const n = SHAPES.length;
    const a = Math.min(n - 1, Math.floor(shape));
    const b = Math.min(n - 1, a + 1);
    const f = shape - a;
    const A = this.targets[a], B = this.targets[b], O = this.offsets;
    const doBend = Math.abs(bend) > 1e-4;
    const R = doBend ? 1 / bend : 0;

    for (let i = 0, j = 0; i < this.count; i++, j += 3) {
      let x = A[j] + (B[j] - A[j]) * f + O[j];
      let y = A[j + 1] + (B[j + 1] - A[j + 1]) * f + O[j + 1];
      let z = A[j + 2] + (B[j + 2] - A[j + 2]) * f + O[j + 2];
      if (taper) { const s = 1 + taper * y; x *= s; z *= s; }
      if (twist) {
        const ang = twist * y * 0.5, c = Math.cos(ang), s = Math.sin(ang);
        const nx = x * c - z * s; z = x * s + z * c; x = nx;
      }
      if (doBend) {
        const th = bend * x, r = R - y;
        x = Math.sin(th) * r; y = R - Math.cos(th) * r;
      }
      pos[j] = x; pos[j + 1] = y; pos[j + 2] = z;
    }
    this.geometry.attributes.position.needsUpdate = true;
    this.geometry.computeVertexNormals();
    this.geometry.computeBoundingSphere();
    this.geometry.computeBoundingBox();
    this.dirty = false;
    return true;
  }

  // Vertices within radius r of local point p, with smooth falloff weights.
  selectRadius(p, r) {
    const pos = this.geometry.attributes.position.array;
    const r2 = r * r, idx = [], w = [];
    for (let i = 0, j = 0; i < this.count; i++, j += 3) {
      const dx = pos[j] - p.x, dy = pos[j + 1] - p.y, dz = pos[j + 2] - p.z;
      const d2 = dx * dx + dy * dy + dz * dz;
      if (d2 < r2) { const t = 1 - d2 / r2; idx.push(i); w.push(t * t); }
    }
    return { idx, w };
  }

  grab(sel, off0, delta, strength = 1) {
    const O = this.offsets;
    for (let k = 0; k < sel.idx.length; k++) {
      const j = sel.idx[k] * 3, w = sel.w[k] * strength;
      O[j] = off0[j] + delta.x * w; O[j + 1] = off0[j + 1] + delta.y * w; O[j + 2] = off0[j + 2] + delta.z * w;
    }
    this.dirty = true;
  }

  inflate(sel, amount) {
    const N = this.geometry.attributes.normal.array, O = this.offsets;
    for (let k = 0; k < sel.idx.length; k++) {
      const j = sel.idx[k] * 3, w = sel.w[k] * amount;
      O[j] += N[j] * w; O[j + 1] += N[j + 1] * w; O[j + 2] += N[j + 2] * w;
    }
    this.dirty = true;
  }

  smooth(sel, factor) {
    const P = this.geometry.attributes.position.array, O = this.offsets;
    for (let k = 0; k < sel.idx.length; k++) {
      const i = sel.idx[k], j = i * 3;
      let ax = 0, ay = 0, az = 0;
      const s = this.nbStart[i], e = this.nbStart[i + 1];
      for (let q = s; q < e; q++) { const m = this.nb[q] * 3; ax += P[m]; ay += P[m + 1]; az += P[m + 2]; }
      const c = e - s; if (!c) continue;
      const w = sel.w[k] * factor;
      O[j] += (ax / c - P[j]) * w; O[j + 1] += (ay / c - P[j + 1]) * w; O[j + 2] += (az / c - P[j + 2]) * w;
    }
    this.dirty = true;
  }

  // Flatten toward the plane through the brush center (Blender "Flatten").
  flatten(sel, center, normal, factor) {
    const P = this.geometry.attributes.position.array, O = this.offsets;
    for (let k = 0; k < sel.idx.length; k++) {
      const j = sel.idx[k] * 3;
      const d = (P[j] - center.x) * normal.x + (P[j + 1] - center.y) * normal.y + (P[j + 2] - center.z) * normal.z;
      const w = sel.w[k] * factor * d;
      O[j] -= normal.x * w; O[j + 1] -= normal.y * w; O[j + 2] -= normal.z * w;
    }
    this.dirty = true;
  }

  toOBJ(matrixWorld) {
    const pos = this.geometry.attributes.position.array, idx = this.geometry.index.array;
    const v = new THREE.Vector3(), lines = ['# Hand Sculpt export'];
    for (let i = 0; i < this.count; i++) {
      v.set(pos[3 * i], pos[3 * i + 1], pos[3 * i + 2]).applyMatrix4(matrixWorld);
      lines.push(`v ${v.x.toFixed(5)} ${v.y.toFixed(5)} ${v.z.toFixed(5)}`);
    }
    for (let t = 0; t < idx.length; t += 3) lines.push(`f ${idx[t] + 1} ${idx[t + 1] + 1} ${idx[t + 2] + 1}`);
    return lines.join('\n');
  }
}
