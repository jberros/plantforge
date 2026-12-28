/** Fire protection in the 3D model. Coordinates in plant metres: east, elevation, minus north. */
import * as THREE from 'three';
import type { Project } from '../core/types';
import { fire, type Placed } from '../core/fire';
import { od } from '../core/data';
import { box, cyl } from './shapes';

const mat = (color: number, rough = 0.5, metal = 0.2, o: Partial<THREE.MeshStandardMaterialParameters> = {}) => new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal, ...o });
type P2 = [number, number];
export function fireModel(p: Project): THREE.Group {
  const x = fire(p), g = new THREE.Group(), red = mat(0xc0182b), foam = mat(0xe0a020), wall = mat(0xd9d4c7, 0.9, 0), roof = mat(0x6f7a80, 0.8, 0.1), steel = mat(0xb9c2c9, 0.45, 0.35), dark = mat(0x3a3f45), vio = mat(0x7b3fb0), white = mat(0xf0f0ec, 0.8, 0), con = mat(0xb8b5ac, 0.95, 0);
  /** Pipe along plant points at one height */
  const run = (parent: THREE.Object3D, pts: P2[], z: number, r: number, m: THREE.Material) => { for (let i = 1; i < pts.length; i++) { const [a, b] = [pts[i - 1], pts[i]], dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy); if (L < 0.02) continue; const q = cyl(parent, r, L, (a[0] + b[0]) / 2, z, -(a[1] + b[1]) / 2, m, 'y', r, 12); q.rotation.set(0, Math.atan2(dy, dx), 0); q.rotateZ(Math.PI / 2); if (i < pts.length - 1) { const s = new THREE.Mesh(new THREE.SphereGeometry(r, 12, 8), m); s.position.set(b[0], z, -b[1]); parent.add(s); } } };
  const at = (name: string, e: number, n: number) => { const q = new THREE.Group(); q.name = name; q.position.set(e, 0, -n); g.add(q); return q; };
  const R = x.ring.rect, zR = 0.06, r0 = od(x.ring.nps) / 2000, main = new THREE.Group(); main.name = 'Firewater ring main'; g.add(main);
  run(main, [[R.x0, R.y0], [R.x1, R.y0], [R.x1, R.y1], [R.x0, R.y1], [R.x0, R.y0]], zR, r0, red); const h = x.station.house, he = h.e + h.L / 2;
  for (const f of x.ring.feeds) run(main, [[he, h.n], [(he + R.x0) / 2, h.n], [(he + R.x0) / 2, f.n], [R.x0, f.n]], zR, r0, red);
  for (const t of x.ring.takes) run(main, [t.on, [t.e, t.n]], zR, t.kind === 'deluge' || t.kind === 'foam' ? 0.11 : 0.084, red);
  for (const v of x.ring.valves) { const q = at(v.tag, ...v.at); cyl(q, 0.07, 0.9, 0, 0.45, 0, red); cyl(q, 0.16, 0.05, 0, 0.92, 0, dark); }
  const outside = (i: Placed) => { const c: P2 = [(R.x0 + R.x1) / 2, (R.y0 + R.y1) / 2]; let to: P2 = c; if (i.targets.length) { const h2 = x.hazards.find(q => q.eq.tag === i.targets[0]); if (h2) to = [h2.eq.e, h2.eq.n]; } return Math.atan2(to[1] - i.n, to[0] - i.e); };
  for (const i of x.items) {
    const q = at(i.tag, i.e, i.n);
    switch (i.kind) {
      case 'hydrant': cyl(q, 0.13, 0.85, 0, 0.42, 0, red); cyl(q, 0.16, 0.08, 0, 0.86, 0, red, 'y', 0.1); cyl(q, 0.05, 0.5, 0, 0.6, 0, dark, 'x'); cyl(q, 0.07, 0.3, 0, 0.55, 0.12, dark, 'z'); box(q, 0.8, 0.9, 0.35, 1.1, 0.75, 0, red); break;
      case 'monitor': case 'foam_monitor': { cyl(q, 0.084, 1.1, 0, 0.55, 0, red); cyl(q, 0.2, 0.05, 0, 0.6, 0, dark); const b = new THREE.Group(); b.position.y = 1.2; b.rotation.y = outside(i); q.add(b); cyl(b, 0.12, 0.25, 0, 0, 0, red); const n = new THREE.Group(); n.rotation.z = 0.5; b.add(n); cyl(n, 0.06, 1, 0.5, 0, 0, i.kind === 'monitor' ? red : foam, 'x', 0.08); if (i.kind === 'foam_monitor') { const [c, s] = [Math.cos(outside(i)), Math.sin(outside(i))]; box(q, 1, 1, 1, -c * 1.5, 0.55, s * 1.5, white); } break; }
      case 'hose_reel': box(q, 0.12, 1, 0.12, 0, 0.5, 0, dark); cyl(q, 0.32, 0.22, 0, 1.15, 0, red, 'z'); break;
      case 'powder': case 'co2': box(q, 0.06, 1.2, 0.06, 0, 0.6, -0.12, dark); cyl(q, 0.09, 0.55, 0, 0.85, 0, i.kind === 'co2' ? dark : red); break;
      case 'wheeled': cyl(q, 0.2, 0.8, 0, 0.6, 0, red); cyl(q, 0.2, 0.5, 0, 0.2, 0.12, dark, 'x', 0.2, 16); break;
      case 'flame': cyl(q, 0.05, 4, 0, 2, 0, steel); box(q, 0.25, 0.2, 0.2, 0, 4, 0, vio); break;
      case 'gas': cyl(q, 0.035, 0.6, 0, 0.3, 0, steel); cyl(q, 0.08, 0.25, 0, 0.65, 0, vio); break;
      case 'mcp': cyl(q, 0.035, 1.2, 0, 0.6, 0, steel); box(q, 0.2, 0.2, 0.1, 0, 1.25, 0, red); break;
      case 'siren': cyl(q, 0.05, 3.2, 0, 1.6, 0, steel); cyl(q, 0.08, 0.3, 0, 3.2, 0, vio, 'x', 0.18); break;
    }
  }
  // Water spray: deluge skids, headers and nozzles
  const nozzleRow = (parent: THREE.Object3D, pts: P2[], z: number, n: number) => { run(parent, pts, z, 0.045, red); const L = pts.slice(1).map((q, i) => Math.hypot(q[0] - pts[i][0], q[1] - pts[i][1])), T = L.reduce((a, b) => a + b, 0); for (let k = 0; k < n; k++) { let s = (k + 0.5) / n * T, i = 0; while (i < L.length - 1 && s > L[i]) s -= L[i++]; const f = s / (L[i] || 1); cyl(parent, 0.05, 0.12, pts[i][0] + (pts[i + 1][0] - pts[i][0]) * f, z - 0.09, -(pts[i][1] + (pts[i + 1][1] - pts[i][1]) * f), dark, 'y', 0.025, 8); } };
  for (const d of x.deluges) {
    const q = at(d.tag, d.e, d.n); box(q, 2, 0.1, 1.2, 0, 0.05, 0, con); cyl(q, 0.22, 0.6, 0, 0.8, 0, red); cyl(q, od(d.nps) / 2000, 1.8, 0, 0.8, 0, red, 'x'); box(q, 0.5, 0.6, 0.25, 0.7, 1.3, -0.3, dark);
    const s = new THREE.Group(), w = od(d.nps) / 2000; s.name = `Water spray ${d.zone.id}`; g.add(s); const z = d.zone;
    if (z.tank) { const t = z.tank, r = t.D / 2 + 0.35; run(s, [[d.e, d.n], [d.e, t.eq.n], [t.eq.e + Math.sign(d.e - t.eq.e || 1) * r, t.eq.n]], 0.12, w, red); cyl(s, w, t.H, t.eq.e + Math.sign(d.e - t.eq.e || 1) * r, t.eq.el + t.H / 2, -t.eq.n, red); const ring = new THREE.Mesh(new THREE.TorusGeometry(r, 0.05, 8, 64), red); ring.rotation.x = Math.PI / 2; ring.position.set(t.eq.e, t.eq.el + t.H - 0.1, -t.eq.n); s.add(ring); for (let k = 0; k < t.ringNozzles; k++) { const a = k / t.ringNozzles * 2 * Math.PI; cyl(s, 0.05, 0.12, t.eq.e + r * Math.cos(a), t.eq.el + t.H - 0.2, -(t.eq.n + r * Math.sin(a)), dark, 'y', 0.025, 8); } continue; }
    for (const it of z.items.filter(q2 => q2.spray)) {
      const e = it.eq, b = it.rect, m = 0.6, tall = ['column', 'vessel_v', 'reactor', 'filter'].includes(e.type), top = e.type === 'pump' ? 3 : Math.min(it.top + 0.4, 12.4), levels: number[] = [];
      if (tall) for (let v = Math.min(12, it.top); v > e.el + (e.dims.h0 ?? 1); v -= 3.5) levels.push(v); else levels.push(top);
      const c: P2[] = [[b.x0 - m, b.y0 - m], [b.x1 + m, b.y0 - m], [b.x1 + m, b.y1 + m], [b.x0 - m, b.y1 + m], [b.x0 - m, b.y0 - m]], per = Math.max(3, Math.ceil(it.nozzles / Math.max(1, levels.length)));
      for (const v of levels) nozzleRow(s, c, v, per); const cy = d.n > (b.y0 + b.y1) / 2 ? b.y1 + m : b.y0 - m, corners = [b.x0 - m, b.x1 + m], hi = levels[0] ?? top; for (const cx of corners) for (const yy of e.type === 'pump' || !tall ? [b.y0 - m, b.y1 + m] : [cy]) cyl(s, 0.045, hi, cx, hi / 2, -yy, red, 'y', 0.045, 10);
      run(s, [[d.e, d.n], [d.e, cy], [Math.abs(corners[0] - d.e) < Math.abs(corners[1] - d.e) ? corners[0] : corners[1], cy]], 0.12, Math.max(0.045, w * 0.7), red);
    }
  }
  // Foam station, chambers and bund pourers
  if (x.foam?.tank) {
    const f = x.foam, q = at('Foam station', f.e, f.n), L = Math.max(2, Math.cbrt(f.tank / 1000) * 1.7), r = Math.sqrt(f.tank / 1000 / (Math.PI * L)); box(q, L + 1.6, 0.15, r * 2 + 1.4, 0, 0.07, 0, con); cyl(q, r, L, 0, r + 0.5, 0, foam, 'x'); cyl(q, 0.1, L + 1, 0, 0.6, r + 0.4, red, 'x'); for (const s of [-1, 1]) box(q, 0.2, 0.6, r * 1.6, s * L * 0.3, 0.35, 0, dark);
    for (const z of x.zones.filter(v => v.tank)) {
      const t = z.tank!, e = t.eq, s = new THREE.Group(); s.name = `Foam to ${e.tag}`; g.add(s); const sy = Math.sign(f.n - e.n) || -1, rr = t.D / 2 + 0.75; run(s, [[f.e, f.n], [f.e, e.n + sy * (rr + 0.4)], [e.e, e.n + sy * (rr + 0.4)]], 0.2, 0.057, foam); const tor = new THREE.Mesh(new THREE.TorusGeometry(rr, 0.05, 8, 64), foam); tor.rotation.x = Math.PI / 2; tor.position.set(e.e, 0.5, -e.n); s.add(tor);
      for (let k = 0; k < t.chambers; k++) { const a = (k + 0.25) / t.chambers * 2 * Math.PI, px = e.e + rr * Math.cos(a), py = e.n + rr * Math.sin(a); cyl(s, 0.05, t.H - 0.6, px, 0.5 + (t.H - 0.6) / 2, -py, foam, 'y', 0.05, 10); const c = box(s, 0.9, 0.6, 0.45, e.e + (t.D / 2 + 0.4) * Math.cos(a), t.H - 0.35, -(e.n + (t.D / 2 + 0.4) * Math.sin(a)), foam); c.rotation.y = a; }
      const b = t.bund, w = b.x1 - b.x0, hh = b.y1 - b.y0, P = 2 * (w + hh); run(s, [[b.x0, b.y0], [b.x1, b.y0], [b.x1, b.y1], [b.x0, b.y1], [b.x0, b.y0]], 0.9, 0.05, foam); for (let k = 0; k < t.pourers; k++) { const v = (k + 0.5) / t.pourers * P, u: P2 = v < w ? [b.x0 + v, b.y0] : v < w + hh ? [b.x1, b.y0 + v - w] : v < 2 * w + hh ? [b.x1 - (v - w - hh), b.y1] : [b.x0, b.y1 - (v - 2 * w - hh)]; cyl(s, 0.09, 0.35, u[0], 0.75, -u[1], foam, 'y', 0.05, 10); }
      for (const [a, c] of [[[b.x0, b.y0], [b.x1, b.y0]], [[b.x1, b.y0], [b.x1, b.y1]], [[b.x1, b.y1], [b.x0, b.y1]], [[b.x0, b.y1], [b.x0, b.y0]]] as [P2, P2][]) box(s, Math.max(0.25, Math.abs(c[0] - a[0])), 0.8, Math.max(0.25, Math.abs(c[1] - a[1])), (a[0] + c[0]) / 2, 0.3, -(a[1] + c[1]) / 2, con);
    }
  }
  // Pump station and buildings
  for (const t of x.station.tanks) { const q = at(t.tag, t.e, t.n); cyl(q, t.D / 2, t.H, 0, t.H / 2, 0, steel, 'y', t.D / 2, 48); cyl(q, t.D / 2, t.D * 0.06, 0, t.H + t.D * 0.03, 0, roof, 'y', 0.05, 48); cyl(q, t.D / 2 + 0.03, 0.5, 0, t.H * 0.75, 0, red, 'y', t.D / 2 + 0.03, 48); }
  run(main, [[x.station.tanks[0].e, x.station.tanks[0].n], [x.station.tanks[0].e, h.n], [h.e - h.L / 2, h.n]], 0.4, r0 * 1.2, red); run(main, [[x.station.tanks[1].e, x.station.tanks[1].n], [x.station.tanks[1].e, h.n]], 0.4, r0 * 1.2, red);
  for (const b of x.rooms) {
    const q = at(b.name, b.e, b.n), open = b.use === 'pumphouse', t = 0.2; box(q, b.L + 0.6, 0.2, b.W + 0.6, 0, 0, 0, con);
    if (open) { // shown with the front open so that the pumps can be seen
      box(q, b.L, b.H, t, 0, b.H / 2, -b.W / 2, wall); for (const s of [-1, 1]) box(q, t, b.H, b.W, s * b.L / 2, b.H / 2, 0, wall); for (const s of [-1, 0, 1]) box(q, 0.3, b.H, 0.3, s * b.L / 2 * 0.98, b.H / 2, b.W / 2, wall);
      const u = x.station.pumps, N = u.count; for (let k = 0; k < N; k++) { const px = -b.L / 2 + 3.4 + k * 4.5, el = k % 2 === 0; box(q, 1.4, 0.25, 4, px, 0.22, -0.5, con); cyl(q, 0.42, 0.7, px, 0.95, -1.7, red, 'z'); if (el) cyl(q, 0.42, 1.3, px, 0.95, 0.2, steel, 'z'); else { box(q, 1, 1.2, 1.8, px, 1, 0.3, red); cyl(q, 0.06, b.H - 0.6, px + 0.3, b.H / 2 + 1, 0.8, dark); } }
      cyl(q, 0.18, 0.5, b.L / 2 - 1, 0.5, -1.7, steel); run(q, [[-b.L / 2 + 0.5, 2.9], [b.L / 2, 2.9]], 1.4, r0 * 1.2, red);
    } else { box(q, b.L, b.H, b.W, 0, b.H / 2, 0, wall); box(q, 1.8, 2.2, 0.08, 0, 1.1, b.W / 2 + 0.03, dark); }
    box(q, b.L + 0.6, 0.2, b.W + 0.6, 0, b.H + 0.1, 0, roof);
  }
  return g;
}
