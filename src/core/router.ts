/** Orthogonal A* routing on a sparse grid. Used for pipes in 3D and for lines on the PFD (z constant). */
import type { Vec3 } from './types';
import type { Box } from './catalog';

export interface RouteOpts {
  /** Candidate coordinates per axis, besides obstacle faces and end points */ lanes: [number[], number[], number[]];
  bend: number;
  /** Cost multiplier for a segment */ weight?: (a: Vec3, b: Vec3) => number;
  /** Extra cost where a segment meets already routed work; Infinity blocks it */ conflict?: (a: Vec3, b: Vec3) => number;
  maxNodes?: number;
  /** Use only `lanes` and the end points as grid coordinates; boxes still block */ lanesOnly?: boolean; h?: number;
  /** Outward directions not allowed at a free start or end */ forbidA?: Set<number>; forbidB?: Set<number>;
}
const DIRS: Vec3[] = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
export const dirIndex = (d: Vec3) => DIRS.findIndex(q => q[0] === Math.sign(Math.round(d[0])) && q[1] === Math.sign(Math.round(d[1])) && q[2] === Math.sign(Math.round(d[2])));
const EPS = 1e-6;
const uniq = (a: number[]) => { const s = [...a].sort((x, y) => x - y), o: number[] = []; for (const v of s) if (!o.length || v - o[o.length - 1] > 1e-4) o.push(v); return o; };

class Heap {
  k: number[] = []; v: number[] = [];
  push(key: number, val: number) { const { k, v } = this; let i = k.length; k.push(key); v.push(val); while (i) { const p = (i - 1) >> 1; if (k[p] <= key) break; k[i] = k[p]; v[i] = v[p]; i = p; } k[i] = key; v[i] = val; }
  pop() { const { k, v } = this, top = v[0], key = k.pop()!, val = v.pop()!, n = k.length; if (n) { let i = 0; for (;;) { let c = 2 * i + 1; if (c >= n) break; if (c + 1 < n && k[c + 1] < k[c]) c++; if (k[c] >= key) break; k[i] = k[c]; v[i] = v[c]; i = c; } k[i] = key; v[i] = val; } return top; }
  get size() { return this.k.length; }
}

/** Route from a (leaving along da) to b (arriving against db, the outward direction at b). Null direction = free. */
export function route(a: Vec3, da: Vec3 | null, b: Vec3, db: Vec3 | null, boxes: Box[], o: RouteOpts): Vec3[] | null {
  const axes = [0, 1, 2].map(i => uniq([a[i], b[i], ...o.lanes[i], ...(o.lanesOnly ? [] : boxes.flatMap(q => [q.min[i], q.max[i]]))]));
  const [X, Y, Z] = axes, nx = X.length, ny = Y.length, nz = Z.length;
  const near = (arr: number[], v: number) => { let k = 0; for (let i = 1; i < arr.length; i++) if (Math.abs(arr[i] - v) < Math.abs(arr[k] - v)) k = i; return k; };
  const id = (i: number, j: number, k: number) => (i * ny + j) * nz + k;
  const S = id(near(X, a[0]), near(Y, a[1]), near(Z, a[2])), T = id(near(X, b[0]), near(Y, b[1]), near(Z, b[2]));
  const N = nx * ny * nz, g = new Float64Array(N * 6).fill(Infinity), prev = new Int32Array(N * 6).fill(-1), done = new Uint8Array(N * 6);
  const pos = (n: number): Vec3 => [X[Math.floor(n / (ny * nz))], Y[Math.floor(n / nz) % ny], Z[n % nz]];
  const h = (p: Vec3) => (Math.abs(p[0] - b[0]) + Math.abs(p[1] - b[1]) + Math.abs(p[2] - b[2])) * (o.h ?? 0.7);
  const blocked = (p: Vec3, q: Vec3) => {
    const lo = [Math.min(p[0], q[0]), Math.min(p[1], q[1]), Math.min(p[2], q[2])], hi = [Math.max(p[0], q[0]), Math.max(p[1], q[1]), Math.max(p[2], q[2])];
    for (const x of boxes) if (hi[0] > x.min[0] + EPS && lo[0] < x.max[0] - EPS && hi[1] > x.min[1] + EPS && lo[1] < x.max[1] - EPS && hi[2] > x.min[2] + EPS && lo[2] < x.max[2] - EPS) return true;
    return false;
  };
  // Each step between two grid points is looked at from several directions; its obstacles are checked once
  const wall = new Uint8Array(N * 3), extra = o.conflict ? new Float64Array(N * 3) : null;
  const shut = (x: number, p: Vec3, q: Vec3) => { if (!wall[x]) wall[x] = blocked(p, q) ? 2 : 1; return (wall[x] & 3) === 2; };
  const meets = (x: number, p: Vec3, q: Vec3) => { if (!(wall[x] & 4)) { wall[x] |= 4; extra![x] = o.conflict!(p, q); } return extra![x]; };
  const heap = new Heap();
  const d0 = da ? dirIndex(da) : -1, d1 = db ? dirIndex([-db[0], -db[1], -db[2]] as Vec3) : -1;
  for (let d = 0; d < 6; d++) if (d0 < 0 ? !o.forbidA?.has(d) : d === d0) { g[S * 6 + d] = 0; heap.push(h(a), S * 6 + d); }
  let count = 0;
  while (heap.size) {
    const s = heap.pop(); if (done[s]) continue; done[s] = 1;
    const n = Math.floor(s / 6), d = s % 6;
    if (n === T && (d1 < 0 ? !o.forbidB?.has(d ^ 1) : d !== (d1 ^ 1))) {
      const path: Vec3[] = []; for (let c = s; c >= 0; c = prev[c]) path.push(pos(Math.floor(c / 6)));
      return simplify(path.reverse());
    }
    if (++count > (o.maxNodes ?? 400000)) return null;
    const i = Math.floor(n / (ny * nz)), j = Math.floor(n / nz) % ny, k = n % nz, p = pos(n);
    for (let e = 0; e < 6; e++) {
      if ((e ^ 1) === d) continue;
      const D = DIRS[e], i2 = i + D[0], j2 = j + D[1], k2 = k + D[2];
      if (i2 < 0 || j2 < 0 || k2 < 0 || i2 >= nx || j2 >= ny || k2 >= nz) continue;
      const m = id(i2, j2, k2), st = m * 6 + e; if (done[st]) continue;
      const q = pos(m), x = Math.min(n, m) * 3 + (e >> 1); if (shut(x, p, q)) continue;
      const len = Math.abs(p[0] - q[0]) + Math.abs(p[1] - q[1]) + Math.abs(p[2] - q[2]);
      let c = len * (o.weight?.(p, q) ?? 1) + (e !== d ? o.bend : 0) + (m === T && d1 >= 0 && e !== d1 ? o.bend : 0);
      if (extra) { const y = meets(x, p, q); if (y === Infinity) continue; c += y; }
      const ng = g[s] + c; if (ng < g[st] - 1e-9) { if (m === T && d1 >= 0 && e === (d1 ^ 1)) continue; g[st] = ng; prev[st] = s; heap.push(ng + h(q), st); }
    }
  }
  return null;
}
/** Drop duplicate and collinear points */
export function simplify(p: Vec3[]): Vec3[] {
  const o: Vec3[] = [];
  for (const q of p) {
    if (o.length && dist(o[o.length - 1], q) < 1e-4) continue;
    if (o.length > 1) { const a = o[o.length - 2], b = o[o.length - 1]; const u = unit(a, b), v = unit(b, q); if (Math.abs(u[0] - v[0]) + Math.abs(u[1] - v[1]) + Math.abs(u[2] - v[2]) < 1e-6) o.pop(); }
    o.push(q);
  }
  return o;
}
export const dist = (a: Vec3, b: Vec3) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
export const unit = (a: Vec3, b: Vec3): Vec3 => { const d = dist(a, b) || 1; return [(b[0] - a[0]) / d, (b[1] - a[1]) / d, (b[2] - a[2]) / d]; };
