/** Roads, parking, fence, gates, fire trucks, lamps and yard equipment. Parts of one colour are merged, so a large site stays quick to draw. */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Project } from '../core/types';
import { roadRects, roomRect, site, type P2 } from '../core/site';

type Paint = 'road' | 'lane' | 'park' | 'white' | 'yellow' | 'fence' | 'post' | 'green' | 'red' | 'glass' | 'tyre' | 'car1' | 'car2' | 'car3' | 'truck' | 'steel' | 'wall' | 'lamp' | 'orange';
const COLOR: Record<Paint, number> = { road: 0x5b6166, lane: 0x74797c, park: 0x6a7074, white: 0xf4f4ef, yellow: 0xe3b32e, fence: 0x8d979d, post: 0x6c757b, green: 0x1f8a4c, red: 0xc0182b, glass: 0x2b3a44, tyre: 0x23272b, car1: 0xc9ced1, car2: 0x3b5570, car3: 0x9a4a3c, truck: 0xe8e2c8, steel: 0xaab4ba, wall: 0xd9d5c8, lamp: 0xfff2c4, orange: 0xe0701b };
export function siteModel(p: Project): THREE.Group {
  const g = new THREE.Group(), s = site(p), bag = new Map<Paint, THREE.BufferGeometry[]>(); g.name = 'Roads, parking and fence';
  const put = (m: Paint, q: THREE.BufferGeometry) => { const l = bag.get(m) ?? []; l.push(q); bag.set(m, l); };
  /** Box given by plan position, height of its middle, turned round its own middle by a */
  const box = (m: Paint, w: number, h: number, d: number, e: number, y: number, n: number, a = 0, at: P2 = [0, 0]) => { const q = new THREE.BoxGeometry(w, h, d); q.translate(at[0], 0, -at[1]); if (a) q.rotateY(a); q.translate(e, y, -n); put(m, q); };
  const post = (m: Paint, r: number, h: number, e: number, y: number, n: number, seg = 8) => { const q = new THREE.CylinderGeometry(r, r, h, seg); q.translate(e, y, -n); put(m, q); };
  const LEVEL = { airside: -0.2, gate: -0.195, emergency: -0.19, street: -0.185, ring: -0.18, tanker: -0.175 } as const;
  for (const r of s.roads) {
    const y = LEVEL[r.use], m: Paint = r.use === 'tanker' ? 'lane' : 'road'; for (const z of roadRects(r)) box(m, z.x1 - z.x0, 0.1, z.y1 - z.y0, (z.x0 + z.x1) / 2, y, (z.y0 + z.y1) / 2);
    const pts = r.closed ? [...r.pts, r.pts[0]] : r.pts; for (let i = 1; i < pts.length; i++) { const [a, b] = [pts[i - 1], pts[i]], L = Math.hypot(b[0] - a[0], b[1] - a[1]), k = Math.floor((L - r.w) / 6), t = Math.atan2(b[1] - a[1], b[0] - a[0]); if (r.use !== 'tanker') for (let j = 0; j < k; j++) { const v = (r.w / 2 + 3 + j * 6) / L; box('white', 2.4, 0.02, 0.14, a[0] + (b[0] - a[0]) * v, y + 0.055, a[1] + (b[1] - a[1]) * v, t); } }
  }
  // Vehicles look north when a is 0
  const car = (m: Paint, e: number, n: number, a = 0) => { box(m, 1.75, 0.65, 4.2, e, 0.5, n, a); box('glass', 1.55, 0.5, 2.1, e, 1.05, n, a, [0, -0.2]); for (const x of [-0.8, 0.8]) for (const z of [-1.3, 1.35]) box('tyre', 0.2, 0.6, 0.6, e, 0.12, n, a, [x, z]); };
  const lorry = (body: Paint, cab: Paint, L: number, e: number, n: number, a = 0) => { box('tyre', 2.3, 0.35, L, e, 0.65, n, a); box(cab, 2.4, 1.9, 1.9, e, 1.75, n, a, [0, L / 2 - 1]); box('glass', 2.2, 0.7, 0.1, e, 2.15, n, a, [0, L / 2]); box(body, 2.4, 1.7, L - 2.3, e, 1.7, n, a, [0, -1.05]); for (const x of [-1.05, 1.05]) for (const z of [-L / 2 + 1.2, L / 2 - 1.2]) box('tyre', 0.3, 0.95, 0.95, e, 0.35, n, a, [x, z]); };
  for (const k of s.parks) {
    const W = k.n * k.w, mid = k.n0 + k.dir * k.d / 2, big = k.id === 'disp' || k.id === 'refs'; box('park', W, 0.1, k.d, k.e + W / 2, -0.19, mid); for (let i = 0; i <= k.n; i++) box('white', 0.1, 0.02, k.d, k.e + i * k.w, -0.13, mid);
    for (let i = 0; i < k.n; i++) { const e = k.e + (i + 0.5) * k.w; if (k.id === 'disp') lorry('orange', 'truck', 7, e, mid, Math.PI); else if (k.id === 'refs') lorry('steel', 'truck', 10, e, mid, Math.PI); else if (!big && (i * 7 + k.id.length) % 10 < 6) car((['car1', 'car2', 'car3', 'car1'] as const)[(i * 5 + k.id.length) % 4], e, mid, i % 3 ? 0 : Math.PI); }
  }
  // Fence with openings at the gates
  if (s.on) {
    const F = s.fence, open = (e: number, n: number) => s.gates.some(q => Math.abs(q.e - e) < q.w / 2 + 0.6 && Math.abs(q.n - n) < 3 || Math.abs(q.n - n) < q.w / 2 + 0.6 && Math.abs(q.e - e) < 3), sides: [P2, P2][] = [[[F.x0, F.y0], [F.x1, F.y0]], [[F.x1, F.y0], [F.x1, F.y1]], [[F.x1, F.y1], [F.x0, F.y1]], [[F.x0, F.y1], [F.x0, F.y0]]];
    for (const [a, b] of sides) { const L = Math.hypot(b[0] - a[0], b[1] - a[1]), k = Math.max(1, Math.round(L / 3)), t = Math.atan2(b[1] - a[1], b[0] - a[0]); for (let i = 0; i < k; i++) { const u = (i + 0.5) / k, e = a[0] + (b[0] - a[0]) * u, n = a[1] + (b[1] - a[1]) * u; post('post', 0.05, 2.5, a[0] + (b[0] - a[0]) * i / k, 1, a[1] + (b[1] - a[1]) * i / k, 6); if (open(e, n)) continue; for (const y of [0.1, 1.2, 2.2]) box('fence', L / k, 0.04, 0.03, e, y, n, t); } }
    for (const q of s.gates) { const flat = Math.abs(q.n - F.y0) < 1 || Math.abs(q.n - F.y1) < 1; for (const g2 of [-1, 1]) box('yellow', 0.35, 2.6, 0.35, q.e + (flat ? g2 * (q.w / 2 + 0.3) : 0), 1.1, q.n + (flat ? 0 : g2 * (q.w / 2 + 0.3))); box('red', flat ? q.w - 0.4 : 0.12, 0.12, flat ? 0.12 : q.w - 0.4, q.e, 0.95, q.n); }
  }
  for (const y of s.yard) {
    if (y.kind === 'tank') { for (const x of [-1.1, 1.1]) { const q = new THREE.CylinderGeometry(0.95, 0.95, y.H, 24); q.translate(y.e + x, y.H / 2 - 0.1, -y.n - 0.6); put('steel', q); } box('car2', 2.6, 0.9, 1.2, y.e, 0.35, y.n - 1.6); }
    else if (y.kind === 'gen') { box('green', y.L, y.H - 0.4, y.W, y.e, y.H / 2, y.n); post('post', 0.14, 2, y.e + y.L * 0.35, y.H + 0.6, y.n); box('glass', 0.08, 1.4, y.W * 0.8, y.e - y.L / 2, y.H / 2, y.n); }
    else if (y.kind === 'tr') { box('steel', y.L * 0.6, y.H * 0.8, y.W * 0.5, y.e, y.H * 0.4, y.n); for (const x of [-1, 1]) box('post', 0.35, y.H * 0.65, y.W * 0.8, y.e + x * y.L * 0.38, y.H * 0.4, y.n); for (const x of [-0.6, 0, 0.6]) post('car3', 0.08, 0.7, y.e + x, y.H * 0.8 + 0.3, y.n); }
    else if (y.kind === 'open') { box('park', y.L, 0.12, y.W, y.e, -0.16, y.n); for (const x of [-1, 1]) box('green', 1.8, 1.4, 1.4, y.e + x * 1.4, 0.6, y.n); }
    else if (y.kind === 'pit') box('park', y.L, 0.1, y.W, y.e, -0.16, y.n); else { box('wall', y.L, y.H, y.W, y.e, y.H / 2 - 0.1, y.n); if (y.id === 'gate') { box('glass', y.L * 0.9, 1, y.W + 0.06, y.e, 1.7, y.n); box('post', y.L + 1, 0.15, y.W + 1, y.e, y.H, y.n); } }
  }
  // Fire trucks stand in front of their building, noses to the ring road
  const st = s.rooms.find(b => b.use === 'firestation'); if (st) { const z = roomRect(st); let i = 0; const all = s.trucks.flatMap(t => Array.from({ length: t.n }, () => t.name)); for (const t of all) { const e = st.e + (i++ - (all.length - 1) / 2) * 5, n = z.y1 + 4.3; if (/First/.test(t)) lorry('white', 'white', 6, e, n - 0.4); else { lorry('red', 'red', 7.4, e, n); box('white', 2.44, 0.25, 7, e, 1.3, n); if (/Foam/.test(t)) box('steel', 0.3, 0.4, 1.4, e, 2.85, n, 0, [0, 1]); else box('steel', 0.7, 0.15, 5, e, 2.65, n, 0, [0, -0.8]); } box('car2', 1.4, 0.16, 0.3, e, /First/.test(t) ? 2.8 : 2.8, n, 0, [0, 2.4]); } for (let k = 0; k < all.length; k++) box('red', 3.8, 4, 0.1, st.e + (k - (all.length - 1) / 2) * 5, 2, z.y1 + 0.05); }
  for (const l of s.poles) { post('post', 0.08, 8, l.e, 3.8, l.n, 6); box('lamp', 0.9, 0.12, 0.35, l.e, 7.8, l.n); }
  for (const m of s.muster) { box('green', 9, 0.06, 9, m.e, -0.2, m.n); post('post', 0.06, 2.6, m.e, 1.1, m.n, 6); box('green', 1.3, 1.3, 0.08, m.e, 2.6, m.n); box('white', 0.7, 0.7, 0.1, m.e, 2.6, m.n); }
  for (const w of s.socks) { post('white', 0.07, 7, w.e, 3.3, w.n, 6); const c = new THREE.CylinderGeometry(0.28, 0.12, 2, 10, 1, true); c.rotateZ(Math.PI / 2); c.translate(w.e + 1, 6.6, -w.n); put('orange', c); }
  for (const w of s.wash) { post('green', 0.06, 2.4, w.e, 1.1, w.n, 6); box('green', 0.7, 0.08, 0.7, w.e, 2.3, w.n); }
  for (const c of s.cams) { post('post', 0.06, 5, c.e, 2.3, c.n, 6); box('white', 0.2, 0.2, 0.5, c.e, 4.8, c.n); }
  for (const [m, l] of bag) { const q = new THREE.Mesh(mergeGeometries(l.map(z => z.index ? z.toNonIndexed() : z)), new THREE.MeshStandardMaterial({ color: COLOR[m], roughness: 0.75, metalness: 0.08, side: m === 'orange' ? THREE.DoubleSide : THREE.FrontSide, ...(m === 'lamp' ? { emissive: 0x6b5f30 } : {}) })); q.name = `Site, ${m}`; g.add(q); l.forEach(z => z.dispose()); }
  return g;
}
