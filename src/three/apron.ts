/** Apron with stands, aircraft, the buried hydrant system, dispensers and emergency equipment */
import * as THREE from 'three';
import type { Project } from '../core/types';
import { PLANE, hydrant, type Bay } from '../core/avia';
import { planePlan } from '../drawings/avia';
import { od } from '../core/data';
import { box, cyl } from './shapes';

const mat = (color: number, o: Partial<THREE.MeshStandardMaterialParameters> = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.7, metalness: 0.1, ...o });
const DEPTH = -1.6;
/** Straight pipe between two plan points at one level */
function pipe(g: THREE.Object3D, a: [number, number], b: [number, number], r: number, m: THREE.Material, y = DEPTH) { const L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (L < 0.05) return; const q = new THREE.Mesh(new THREE.CylinderGeometry(r, r, L, 14), m); q.rotation.z = Math.PI / 2; const w = new THREE.Group(); w.add(q); w.rotation.y = Math.atan2(b[1] - a[1], b[0] - a[0]); w.position.set((a[0] + b[0]) / 2, y, -(a[1] + b[1]) / 2); g.add(w); }
/** A plain aircraft of the size of its code letter; nose to the north */
function aircraft(b: Bay, M: Record<string, THREE.Material>): THREE.Group {
  const g = new THREE.Group(), a = PLANE[b.stand.code], r = a.body / 2, h = r + (b.stand.code === 'T' ? 0.9 : b.stand.code === 'C' ? 1.5 : 2.4), L = a.len, plan = planePlan(b.stand.code); g.name = `Aircraft, stand ${b.stand.name}`;
  const tube = (r0: number, r1: number, from: number, to: number, y0 = h, y1 = h) => { const q = new THREE.Mesh(new THREE.CylinderGeometry(r0, r1, to - from, 28), M.body); q.rotation.x = -Math.PI / 2; q.position.set(0, (y0 + y1) / 2, (from + to) / 2); if (y0 !== y1) q.rotation.x += Math.atan2(y1 - y0, to - from) * -1; g.add(q); };
  const nose = new THREE.Mesh(new THREE.SphereGeometry(r, 28, 14, 0, Math.PI * 2, 0, Math.PI / 2), M.body); nose.scale.y = 0.09 * L / r; nose.rotation.x = -Math.PI / 2; nose.position.set(0, h, 0.09 * L); g.add(nose); tube(r, r, 0.09 * L, 0.7 * L); tube(r, r * 0.22, 0.7 * L, L, h, h + r * 0.55);
  // Wings and tailplane from the plan outline: y in the plan is minus z here
  const flat = (pts: [number, number][], y: number, t: number) => { const s = new THREE.Shape(pts.map(q => new THREE.Vector2(q[0], q[1]))), q = new THREE.Mesh(new THREE.ExtrudeGeometry(s, { depth: t, bevelEnabled: false }), M.wing); q.rotation.x = -Math.PI / 2; q.position.y = y; g.add(q); }, o = plan[0];
  const wing = (i: number[]) => { const p = i.map(k => o[k]); flat([[0, p[0][1]], ...p, [0, p[p.length - 1][1]]], h - r * 0.45, 0.5); flat([[0, p[0][1]], ...p, [0, p[p.length - 1][1]]].map(q => [-q[0], q[1]] as [number, number]).reverse(), h - r * 0.45, 0.5); }; wing([3, 4, 5, 6]);
  for (const s of [1, -1]) flat((s > 0 ? [[0, -0.86 * L], [o[8][0], o[8][1]], [o[9][0], o[9][1]], [0, -0.95 * L]] : [[0, -0.95 * L], [-o[9][0], o[9][1]], [-o[8][0], o[8][1]], [0, -0.86 * L]]) as [number, number][], h + r * 0.5, 0.3);
  const fin = new THREE.Shape([[0.82 * L, 0], [0.97 * L, 0], [L, a.span * 0.17], [0.93 * L, a.span * 0.17]].map(q => new THREE.Vector2(q[0], q[1]))), f = new THREE.Mesh(new THREE.ExtrudeGeometry(fin, { depth: 0.4, bevelEnabled: false }), M.fin); f.rotation.y = -Math.PI / 2; f.position.set(0.2, h + r * 0.7, 0); g.add(f);
  for (const e of plan.slice(1)) { const x = (e[0][0] + e[1][0]) / 2, z = -(e[0][1] + e[2][1]) / 2, w = Math.abs(e[1][0] - e[0][0]) / 2; cyl(g, w, Math.abs(e[0][1] - e[2][1]), x, h - r * 0.45 - w * 0.9, z, M.dark, 'z', w * 0.85, 20); }
  for (const [x, z, y] of [[0, 0.12 * L, 0.6], [r * 1.4, 0.5 * L, 0.6], [-r * 1.4, 0.5 * L, 0.6]]) { cyl(g, y, 0.9, x, y, z, M.tyre, 'x', y, 16); cyl(g, 0.15, h - r * 0.6, x, (h - r * 0.6) / 2 + 0.3, z, M.dark); }
  return g;
}
export function apronModel(p: Project): THREE.Group {
  const g = new THREE.Group(), x = hydrant(p); g.name = 'Apron and hydrants'; if (!x) return g; const E = x.edge, R = x.ring, r = od(x.nps) / 2000;
  const M = { paving: mat(0xb9bab4, { transparent: true, opacity: 0.72, roughness: 1 }), body: mat(0xf2f4f5, { roughness: 0.4 }), wing: mat(0xd5dade, { roughness: 0.45 }), fin: mat(0x1b4f9c), dark: mat(0x59626a), tyre: mat(0x23272b), pipe: mat(0x1b4f9c), pit: mat(0xd99a1c), con: mat(0xb8b5ac), red: mat(0xc0182b), line: mat(0xd9b23c), wall: mat(0xdedbd2), truck: mat(0xe8e2c8) } as const;
  box(g, E.x1 - E.x0, 0.12, E.y1 - E.y0 + 8, (E.x0 + E.x1) / 2, -0.07, -(E.y0 + E.y1 + 8) / 2, M.paving); box(g, E.x1 - E.x0, 12, 11, (E.x0 + E.x1) / 2, 6, -(x.face + 5.5), M.wall);
  for (const b of x.bays) {
    const a = aircraft(b, M as unknown as Record<string, THREE.Material>); a.position.set(b.e, 0, -b.nose); g.add(a); box(g, 0.25, 0.02, b.nose - E.y0, b.e, 0.01, -(b.nose + E.y0) / 2, M.line);
    for (const t of b.pits) { pipe(g, t.on, [t.e, t.n], od(t.nps) / 2000, M.pipe); cyl(g, od(t.nps) / 2000, -DEPTH - 0.6, t.e, (DEPTH - 0.6) / 2, -t.n, M.pipe); cyl(g, 0.45, 0.8, t.e, -0.38, -t.n, M.pit, 'y', 0.45, 20); if (x.busy.includes(b.stand.name)) dispenser(g, t.e + (t.e > b.e ? 4 : -4), t.n - 1, M); }
  }
  x.bays.filter(b => !b.pits.length).filter((_, i) => i % 5 === 2).forEach(b => dispenser(g, b.e + PLANE[b.stand.code].side + 5, b.nose - PLANE[b.stand.code].back, M));
  for (const [a, b] of [[[R.x0, R.y0], [R.x1, R.y0]], [[R.x1, R.y0], [R.x1, R.y1]], [[R.x1, R.y1], [R.x0, R.y1]], [[R.x0, R.y1], [R.x0, R.y0]]] as [[number, number], [number, number]][]) pipe(g, a, b, r, M.pipe); for (const q of x.feeds) for (let i = 1; i < q.pts.length; i++) pipe(g, q.pts[i - 1], q.pts[i], r, M.pipe);
  for (const c of x.chambers) box(g, c.valves > 1 ? 3 : 2, 2.4, c.valves > 1 ? 3 : 2, c.e, -1.25, -c.n, M.con); for (const q of [...x.drains, ...x.vents]) cyl(g, 0.25, 1.5, q.e, -0.76, -q.n, M.pit, 'y', 0.25, 12);
  for (const q of x.esd) { box(g, 0.12, 2.2, 0.12, q.e, 1.1, -q.n, M.dark); box(g, 0.35, 0.35, 0.2, q.e, 1.3, -q.n, M.red); } for (const q of x.wheeled) { cyl(g, 0.22, 0.9, q.e + 1.2, 0.65, -q.n, M.red); } for (const q of x.fire) { cyl(g, 0.14, 1, q.e, 0.5, -q.n, M.red); cyl(g, 0.09, 0.55, q.e, 0.75, -q.n, M.red, 'x'); }
  return g;
}
function dispenser(g: THREE.Object3D, e: number, n: number, M: { truck: THREE.Material; dark: THREE.Material; tyre: THREE.Material; pit: THREE.Material }) { const y = -n; box(g, 2.2, 0.3, 7, e, 0.75, y, M.dark); box(g, 2.2, 1.8, 1.8, e, 1.7, y + 2.6, M.truck); box(g, 2, 1.1, 3.6, e, 1.45, y - 0.7, M.pit); cyl(g, 0.45, 1.6, e, 2.3, y - 0.2, M.truck, 'z'); for (const z of [-2.2, 2.4]) for (const s of [-1, 1]) cyl(g, 0.42, 0.3, e + s, 0.42, y + z, M.tyre, 'x', 0.42, 14); }
