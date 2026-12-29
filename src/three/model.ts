/** Builds the 3D plant model as a three.js group. Plant E, N, EL map to x, -z, y. Units are metres. */
import * as THREE from 'three';
import type { Project, Vec3 } from '../core/types';
import { isNode } from '../core/types';
import { resolve, type REq } from '../core/resolve';
import { legs, piping, rackSteel, radius, spareOffset, type Leg } from '../core/piping';
import { fluid, elbow, od } from '../core/data';
import { dist, unit } from '../core/router';
import { bunds } from '../core/tankfarm';
import { fireExtents } from '../drawings/fire';
import { fireModel } from './fire';
import { zoneModel } from './zones';
import { apronModel } from './apron';
import { siteModel } from './site';
import { site } from '../core/site';
import { box, cyl } from './shapes';

export const V3 = (v: Vec3) => new THREE.Vector3(v[0], v[2], -v[1]);
export const LAYER_NAMES = ['Equipment', 'Piping', 'Structure', 'Fire', 'Zones', 'Civil', 'Site', 'Apron'] as const;
export type LayerName = (typeof LAYER_NAMES)[number];

const mat = (color: number, rough = 0.6, metal = 0.15, o: Partial<THREE.MeshStandardMaterialParameters> = {}) => new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal, ...o });
const makeMats = () => ({ shell: mat(0xc4cbd3, 0.45, 0.35), machine: mat(0x4a7fa5, 0.5, 0.3), motor: mat(0x3d5a72, 0.5, 0.3), hx: mat(0xb9c2c9, 0.45, 0.35), steel: mat(0xa6733f, 0.7, 0.1), concrete: mat(0xb8b5ac, 0.95, 0), plat: mat(0xd9b23c, 0.7, 0.1), dark: mat(0x3a3f45, 0.6, 0.3), valve: mat(0xb03a2e, 0.5, 0.2), ground: mat(0xe3e1da, 1, 0), tee: mat(0x1b4f9c), wall: mat(0xc4cbd3, 0.45, 0.35, { side: THREE.DoubleSide }) });
type Mats = ReturnType<typeof makeMats>;

class ArcCurve extends THREE.Curve<THREE.Vector3> {
  constructor(private c: THREE.Vector3, private d1: THREE.Vector3, private d2: THREE.Vector3, private R: number) { super(); }
  override getPoint(t: number, o = new THREE.Vector3()) { const a = t * Math.PI / 2; return o.copy(this.c).addScaledVector(this.d2, -this.R * Math.cos(a)).addScaledVector(this.d1, this.R * Math.sin(a)); }
}

export function buildModel(p: Project): THREE.Group {
  const r = resolve(p), pp = piping(p), M = makeMats(), root = new THREE.Group(); root.name = p.number;
  const L = Object.fromEntries(LAYER_NAMES.map(n => { const g = new THREE.Group(); g.name = n; root.add(g); return [n, g]; })) as Record<LayerName, THREE.Group>;
  for (const e of r.equipment) {
    if (isNode(e.type)) continue;
    const place = (tag: string, dx = 0, dy = 0) => { const g = equipment(e, M); g.name = tag; g.position.set(e.e + dx, e.el, -(e.n + dy)); g.rotation.y = e.rot * Math.PI / 180; g.userData = { kind: 'eq', id: e.id, tag }; L.Equipment.add(g); };
    place(e.spared ? `${e.tag}A` : e.tag); if (e.spared) place(`${e.tag}B`, ...spareOffset(e));
    for (const bs of [e.boxes, ...pp.spares.filter(s => s.eq.id === e.id).map(s => s.boxes)]) {
      const lo = [0, 1].map(i => Math.min(...bs.map(b => b.min[i])) - 0.25), hi = [0, 1].map(i => Math.max(...bs.map(b => b.max[i])) + 0.25);
      const pad = e.type === 'tank' ? new THREE.Mesh(new THREE.CylinderGeometry(e.dims.D / 2 + 0.4, e.dims.D / 2 + 0.4, 0.3, 48), M.concrete) : new THREE.Mesh(new THREE.BoxGeometry(hi[0] - lo[0], 0.3, hi[1] - lo[1]), M.concrete);
      pad.position.set((lo[0] + hi[0]) / 2, -0.12, -(lo[1] + hi[1]) / 2); pad.name = `Foundation ${e.tag}`; L.Civil.add(pad);
      if (e.el > 1) { // support frame
        const g = new THREE.Group(); g.name = `Structure ${e.tag}`; const x0 = lo[0] - 0.4, x1 = hi[0] + 0.4, y0 = lo[1] - 0.6, y1 = hi[1] + 0.6;
        for (const x of [x0, x1]) for (const y of [y0, y1]) box(g, 0.25, e.el, 0.25, x, e.el / 2, -y, M.steel);
        for (const y of [y0, y1]) box(g, x1 - x0, 0.25, 0.2, (x0 + x1) / 2, e.el - 0.15, -y, M.steel); for (const x of [x0, x1]) box(g, 0.2, 0.25, y1 - y0, x, e.el - 0.15, -(y0 + y1) / 2, M.steel);
        L.Structure.add(g);
      }
    }
  }
  for (const run of pp.runs.values()) for (const g of legs(run)) L.Piping.add(pipe(g, M));
  if (p.lines.length) { const g = new THREE.Group(); g.name = 'Pipe rack'; for (const b of rackSteel(p)) box(g, b.max[0] - b.min[0], b.max[2] - b.min[2], b.max[1] - b.min[1], (b.min[0] + b.max[0]) / 2, (b.min[2] + b.max[2]) / 2, -(b.min[1] + b.max[1]) / 2, M.steel); L.Structure.add(g); }
  for (const b of bunds(p)) { const g = new THREE.Group(), q = b.rect, w = q.x1 - q.x0, h = q.y1 - q.y0, cx = (q.x0 + q.x1) / 2, cy = (q.y0 + q.y1) / 2; g.name = b.name; for (const [L0, W0, x, y] of [[w + 0.6, 0.3, cx, q.y0 - 0.15], [w + 0.6, 0.3, cx, q.y1 + 0.15], [0.3, h, q.x0 - 0.15, cy], [0.3, h, q.x1 + 0.15, cy]]) box(g, L0, b.wall + 0.2, W0, x, b.wall / 2 - 0.1, -y, M.concrete); const fl = new THREE.Mesh(new THREE.BoxGeometry(w, 0.1, h), M.concrete); fl.position.set(cx, -0.26, -cy); g.add(fl); L.Civil.add(g); }
  L.Fire.add(fireModel(p)); L.Site.add(siteModel(p)); L.Zones.add(zoneModel(p)); if (p.avia?.hydrant) L.Apron.add(apronModel(p));
  const x0 = fireExtents(p), F = site(p).fence, x = { e0: Math.min(x0.e0, F.x0 - 12), e1: Math.max(x0.e1, F.x1 + 16), n0: Math.min(x0.n0, F.y0 - 32), n1: Math.max(x0.n1, F.y1 + 16) }, gnd = new THREE.Mesh(new THREE.BoxGeometry(x.e1 - x.e0, 0.1, x.n1 - x.n0), M.ground); gnd.position.set((x.e0 + x.e1) / 2, -0.32, -(x.n0 + x.n1) / 2); gnd.name = 'Paving'; L.Civil.add(gnd);
  return root;
}
/** 2:1 semi-ellipsoidal head */
function head(g: THREE.Object3D, D: number, x: number, y: number, z: number, dir: 'up' | 'down' | 'left' | 'right', m: THREE.Material) {
  const q = new THREE.Mesh(new THREE.SphereGeometry(D / 2, 32, 12, 0, Math.PI * 2, 0, Math.PI / 2), m); q.scale.y = 0.5; const w = new THREE.Group(); w.add(q); w.rotation.z = { up: 0, down: Math.PI, left: Math.PI / 2, right: -Math.PI / 2 }[dir]; w.position.set(x, y, z); g.add(w);
}

/** Shell, roof and what stands on it */
function tankBody(g: THREE.Group, e: REq, M: Mats) {
  const d = e.dims, r = d.D / 2;
  if (d.roof !== 2) {
    cyl(g, r, d.H, 0, d.H / 2, 0, M.shell, 'y', r, 64); cyl(g, r, d.rh, 0, d.H + d.rh / 2, 0, M.hx, 'y', 0.05, 64); cyl(g, 0.2, 0.7, 0, d.H + d.rh + 0.3, 0, M.dark, 'y', 0.2, 12);
    if (d.roof === 1) { const n = Math.max(4, Math.ceil(Math.PI * d.D / 10)); for (let k = 0; k < n; k++) { const a = (k + 0.5) / n * 2 * Math.PI, b = box(g, 1, 0.45, 0.3, (r + 0.1) * Math.cos(a), d.H - 0.35, (r + 0.1) * Math.sin(a), M.dark); b.rotation.y = -a + Math.PI / 2; } }
    return;
  }
  const wall = new THREE.Mesh(new THREE.CylinderGeometry(r, r, d.H, 64, 1, true), M.wall); wall.position.y = d.H / 2; g.add(wall); const z = d.hmin + (d.hmax - d.hmin) * 0.6;
  cyl(g, r - 0.2, 0.12, 0, z, 0, M.hx, 'y', r - 0.2, 64);
  const flat = (r0: number, r1: number, y: number, h: number, m: THREE.Material) => { const s = new THREE.Shape(); s.absarc(0, 0, r1, 0, Math.PI * 2, false); const c = new THREE.Path(); c.absarc(0, 0, r0, 0, Math.PI * 2, true); s.holes.push(c); const q = new THREE.Mesh(new THREE.ExtrudeGeometry(s, { depth: h, bevelEnabled: false, curveSegments: 48 }), m); q.rotation.x = -Math.PI / 2; q.position.y = y; g.add(q); };
  flat(Math.max(0.5, r - 0.2 - Math.max(1.5, d.D * 0.08)), r - 0.2, z, 0.5, M.hx); flat(r - 0.63, r - 0.57, z + 0.5, 0.6, M.dark); flat(r, r + 0.9, d.H - 1, 0.08, M.plat);
  const rail = new THREE.Mesh(new THREE.TorusGeometry(r + 0.9, 0.03, 6, 64), M.plat); rail.rotation.x = Math.PI / 2; rail.position.y = d.H + 0.1; g.add(rail);
  const drop = d.H - 0.5 - z - 0.3, run = Math.min(d.D * 0.8, Math.max(2, d.D * 0.55)), L = Math.hypot(drop, run), lad = box(g, L, 0.12, 0.8, -r + 0.6 + run / 2, z + 0.3 + drop / 2, 0, M.plat); lad.rotation.z = -Math.atan2(drop, run); cyl(g, 0.1, d.H - 0.3, r - 1.2, (d.H + 0.8) / 2 + 0.2, 1.5, M.dark, 'y', 0.1, 12);
}
/** Road tanker, 12 m long */
function tanker(g: THREE.Object3D, x: number, z: number, M: Mats) { cyl(g, 1.05, 8.6, x + 1.4, 2, z, M.hx, 'x', 1.05, 24); box(g, 10.5, 0.25, 1.1, x + 0.3, 0.85, z, M.dark); box(g, 2, 2.2, 2.3, x - 4.7, 1.75, z, M.machine); for (const w of [-4.4, -2.2, 3.2, 4.5]) for (const s of [-1, 1]) cyl(g, 0.5, 0.3, x + w, 0.5, z + s * 1.05, M.dark, 'z', 0.5, 16); }
/** Local frame: x along the equipment, y up, z = -across */
function equipment(e: REq, M: Mats): THREE.Group {
  const g = new THREE.Group(), d = e.dims, r = d.D / 2;
  const nozzle = (x: number, y: number, z: number, axis: 'x' | 'y' | 'z', nps: number, len = 0.24) => { const q = od(nps) / 2000; cyl(g, q, len, x, y, z, M.shell, axis, q, 16); };
  for (const n of e.nozzles) { // back to local coordinates
    const a = -e.rot * Math.PI / 180, dx = n.pos[0] - e.e, dy = n.pos[1] - e.n, lx = dx * Math.cos(a) - dy * Math.sin(a), ly = dx * Math.sin(a) + dy * Math.cos(a), ux = n.dir[0] * Math.cos(a) - n.dir[1] * Math.sin(a), uy = n.dir[0] * Math.sin(a) + n.dir[1] * Math.cos(a);
    const big = Math.abs(n.dir[2]) > 0.5 ? 'y' : Math.abs(ux) > 0.5 ? 'x' : 'z', L = e.type === 'pump' ? 0.3 : 0.6; nozzle(lx - ux * L / 2, n.pos[2] - e.el - n.dir[2] * L / 2, -(ly - uy * L / 2), big, n.nps, L);
    const fl = od(n.nps) / 2000 * 1.6 + 0.02; cyl(g, fl, 0.05, lx - ux * 0.025, n.pos[2] - e.el - n.dir[2] * 0.025, -(ly - uy * 0.025), M.dark, big, fl, 20);
  }
  switch (e.type) {
    case 'vessel_v': case 'column': case 'filter': case 'reactor': {
      cyl(g, r, d.L, 0, d.h0 + d.L / 2, 0, M.shell); head(g, d.D, 0, d.h0 + d.L, 0, 'up', M.shell); head(g, d.D, 0, d.h0, 0, 'down', M.shell);
      if (e.type === 'reactor' || e.type === 'filter') for (let i = 0; i < 4; i++) { const a = Math.PI / 4 + i * Math.PI / 2; box(g, 0.16, d.h0 + 0.4, 0.16, r * 0.96 * Math.cos(a), (d.h0 + 0.4) / 2, r * 0.96 * Math.sin(a), M.steel); } else cyl(g, r * 1.02, d.h0, 0, d.h0 / 2, 0, M.shell);
      if (e.type === 'reactor') { cyl(g, r + 0.08, d.L * 0.8, 0, d.h0 + d.L * 0.42, 0, M.hx); cyl(g, 0.22, 0.8, 0, d.h0 + d.L + d.D / 4 + 0.3, 0, M.machine); cyl(g, 0.28, 0.6, 0, d.h0 + d.L + d.D / 4 + 1, 0, M.motor); }
      if (e.type === 'column') { for (let z = d.h0 + 5; z < d.h0 + d.L; z += 8) { const s = new THREE.Shape(); s.absarc(0, 0, r + 1, Math.PI * 0.75, Math.PI * 1.45, false); s.absarc(0, 0, r + 0.05, Math.PI * 1.45, Math.PI * 0.75, true); const pl = new THREE.Mesh(new THREE.ExtrudeGeometry(s, { depth: 0.06, bevelEnabled: false, curveSegments: 16 }), M.plat); pl.rotation.x = -Math.PI / 2; pl.position.y = z; g.add(pl); const rail = new THREE.Mesh(new THREE.TorusGeometry(r + 1, 0.025, 6, 24, Math.PI * 0.7), M.plat); rail.rotation.x = -Math.PI / 2; rail.rotation.z = Math.PI * 0.75; rail.position.y = z + 1.1; g.add(rail); } const a = Math.PI * 1.1, hh = d.h0 + d.L; for (const s of [-0.2, 0.2]) cyl(g, 0.03, hh, (r + 0.25) * Math.cos(a) - s * Math.sin(a), hh / 2, -((r + 0.25) * Math.sin(a) + s * Math.cos(a)), M.plat, 'y', 0.03, 6); }
      break;
    }
    case 'vessel_h': cyl(g, r, d.L, 0, d.h0 + r, 0, M.shell, 'x'); head(g, d.D, -d.L / 2, d.h0 + r, 0, 'left', M.shell); head(g, d.D, d.L / 2, d.h0 + r, 0, 'right', M.shell); for (const x of [-0.28 * d.L, 0.24 * d.L]) box(g, 0.3, d.h0 + r * 0.4, d.D * 0.85, x, (d.h0 + r * 0.4) / 2, 0, M.concrete); break;
    case 'tank': { tankBody(g, e, M); const pts: THREE.Vector3[] = []; for (let i = 0; i <= 24; i++) { const a = -0.4 - i / 24 * Math.min(4.5, d.H / (r * 0.7)); pts.push(new THREE.Vector3((r + 0.45) * Math.cos(a), i / 24 * d.H, (r + 0.45) * Math.sin(a))); } for (const o of [0, 1]) g.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map(q => q.clone().setY(q.y + o))), 48, o ? 0.03 : 0.08, 6), M.plat)); break; }
    case 'tank_h': cyl(g, r, d.L, 0, d.h0 + r, 0, M.shell, 'x'); for (const s of [-1, 1]) { cyl(g, r * 0.985, 0.12, s * (d.L / 2 + 0.03), d.h0 + r, 0, M.hx, 'x'); } for (const x of [-0.28 * d.L, 0.24 * d.L]) box(g, 0.35, d.h0 + r * 0.4, d.D * 0.85, x, (d.h0 + r * 0.4) / 2, 0, M.concrete); cyl(g, 0.35, 0.25, 0.1 * d.L, d.h0 + d.D + 0.1, 0, M.dark); cyl(g, 0.04, 2.5, 0, d.h0 + d.D + 1.25, 0, M.shell); break;
    case 'load': case 'unload': {
      box(g, d.L, 0.15, d.W, 0, 0.02, 0, M.concrete); box(g, 4, 0.2, 1.3, 0, 0.18, 0, M.concrete); box(g, 1, 1.6, 0.7, -1, 1, 0, M.machine); cyl(g, 0.12, 1.9, 0.6, 1.2, 0, M.valve); cyl(g, 0.28, 0.9, 1.3, 1, 0, M.motor); box(g, d.L, 0.18, d.W, 0, 5.4, 0, M.plat); for (const x of [-0.42, 0.42]) for (const z of [-0.45, 0.45]) box(g, 0.22, 5.3, 0.22, x * d.L, 2.65, z * d.W, M.steel);
      for (let i = 0; i < d.bays; i++) tanker(g, 0, (i % 2 ? -1 : 1) * (2.6 + Math.floor(i / 2) * 4.5), M); break; }
    case 'pump': box(g, 1.8, 0.2, 0.75, 0, 0.1, 0, M.concrete); cyl(g, 0.3, 0.3, -0.6, 0.85, 0, M.machine, 'x'); box(g, 0.35, 0.6, 0.35, -0.6, 0.45, 0, M.machine); cyl(g, 0.13, 0.5, -0.2, 0.85, 0, M.machine, 'x'); cyl(g, 0.24, 0.75, 0.45, 0.85, 0, M.motor, 'x'); box(g, 0.6, 0.42, 0.4, 0.45, 0.4, 0, M.motor); break;
    case 'compressor': box(g, d.L, 0.35, d.W, 0, 0.17, 0, M.concrete); cyl(g, 0.85, d.L * 0.5, -d.L * 0.12, 1.45, 0, M.machine, 'x'); box(g, d.L * 0.45, 0.8, 1.2, -d.L * 0.12, 0.7, 0, M.machine); cyl(g, 0.6, d.L * 0.28, d.L * 0.33, 1.45, 0, M.motor, 'x'); box(g, d.L * 0.25, 0.7, 1, d.L * 0.33, 0.7, 0, M.motor); for (const s of [-1, 1]) cyl(g, 0.22, 0.8, s * d.L / 4, 2.2, 0, M.machine); break;
    case 'hx': cyl(g, r, d.L, 0, d.h0 + r, 0, M.hx, 'x'); head(g, d.D, d.L / 2, d.h0 + r, 0, 'right', M.hx); cyl(g, r * 1.15, 0.12, -d.L / 2 + 0.75, d.h0 + r, 0, M.dark, 'x'); cyl(g, r * 1.15, 0.12, -d.L / 2, d.h0 + r, 0, M.dark, 'x'); for (const x of [-0.3 * d.L, 0.2 * d.L]) box(g, 0.25, d.h0 + r * 0.3, d.D * 0.8, x, (d.h0 + r * 0.3) / 2, 0, M.concrete); break;
    case 'aircooler': box(g, d.L, 0.5, d.W, 0, d.h0 + 1, 0, M.hx); for (const s of [-1, 1]) { box(g, 0.35, 0.7, d.W, s * (d.L / 2), d.h0 + 1, 0, M.shell); cyl(g, Math.min(d.W, d.L / 2) * 0.42, 0.5, s * d.L / 4, d.h0 + 0.1, 0, M.machine, 'y', Math.min(d.W, d.L / 2) * 0.46); cyl(g, 0.18, 0.5, s * d.L / 4, d.h0 - 0.35, 0, M.motor); for (const t of [-1, 1]) box(g, 0.2, d.h0 + 0.8, 0.2, s * d.L / 2 * 0.94, (d.h0 + 0.8) / 2, t * d.W / 2 * 0.94, M.steel); } break;
    case 'heater': box(g, d.W, d.H * 0.72, d.W, 0, d.H * 0.36, 0, M.machine); box(g, d.W * 0.5, d.H * 0.28, d.W * 0.7, 0, d.H * 0.86, 0, M.machine); cyl(g, 0.5, d.H * 0.8, 0, d.H * 1.4, 0, M.dark); break;
  }
  return g;
}

function pipe(run: Leg, M: Mats): THREE.Group {
  const g = new THREE.Group(), l = run.line, hot = l.insulation !== 'N', ins = radius(l) - l.od / 2000, R0 = (n: number) => od(n) / 2000 + ins; g.name = l.tag + (run.name ? ' (standby)' : ''); g.userData = { kind: 'line', id: l.id, tag: l.tag };
  const m = mat(new THREE.Color(fluid(l.fluid).color).getHex(), hot ? 0.35 : 0.55, hot ? 0.4 : 0.2), n = run.pts.length - 1, E = elbow(l.size) / 1000;
  const L = run.pts.slice(1).map((q, i) => dist(q, run.pts[i])), rad = run.pts.map((_, i) => i && i < n ? Math.min(E, L[i - 1] * (i === 1 ? 0.95 : 0.5), L[i] * (i === n - 1 ? 0.95 : 0.5)) : 0);
  let size = run.ends.from.k === 'noz' ? run.ends.from.nps : l.size;
  for (let i = 0; i < n; i++) {
    const a = run.pts[i], d = unit(a, run.pts[i + 1]), e = L[i] - rad[i + 1]; let s = rad[i];
    const tube = (to: number) => { if (to - s > 1e-3) along(g, new THREE.CylinderGeometry(R0(size), R0(size), to - s, 16), m, a, d, (s + to) / 2); s = to; };
    for (const q of run.reducers.filter(x => x.seg === i)) { const c = dist(a, q.at); tube(c - q.len / 2); along(g, new THREE.CylinderGeometry(R0(q.to), R0(q.from), q.len, 16), m, a, d, c); s = c + q.len / 2; size = q.to; }
    tube(e);
  }
  for (let i = 1; i < n; i++) {
    const c = V3(run.pts[i]), d1 = V3(unit(run.pts[i - 1], run.pts[i])), d2 = V3(unit(run.pts[i], run.pts[i + 1])), q = rad[i];
    g.add(new THREE.Mesh(new THREE.TubeGeometry(new ArcCurve(c.clone().addScaledVector(d1, -q).addScaledVector(d2, q), d1, d2, q), 8, radius(l), 14), m));
  }
  for (const t of run.taps.filter(q => q.kind !== 'tee')) { const r = od(t.size) / 2000, h = radius(l) + 0.28; along(g, new THREE.CylinderGeometry(r, r, h, 8), m, t.at, t.dir, h / 2); along(g, new THREE.CylinderGeometry(0.045, 0.045, 0.1, 10), M.valve, t.at, t.dir, h - 0.08); }
  for (const v of run.placed) {
    const ro = od(v.nps) / 2000, F = ro * 1.55 + 0.03, h = v.len / 2, at = (s: number): Vec3 => [v.at[0] + v.dir[0] * s, v.at[1] + v.dir[1] * s, v.at[2] + v.dir[2] * s];
    for (const s of [-1, 1]) along(g, new THREE.CylinderGeometry(F, F, 0.05, 18), M.dark, at(s * (h + 0.01)), v.dir, 0);
    if (v.item.kind === 'fe' || v.item.kind === 'blind') { along(g, new THREE.CylinderGeometry(F * 0.95, F * 0.95, v.len, 18), M.valve, v.at, v.dir, 0); continue; }
    for (const s of [-1, 1]) along(g, new THREE.CylinderGeometry(s > 0 ? F * 0.85 : ro * 0.7, s > 0 ? ro * 0.7 : F * 0.85, h, 14), M.valve, at(s * h / 2), v.dir, 0);
    if (v.item.kind !== 'check' && v.item.kind !== 'strainer') { const up: Vec3 = Math.abs(v.dir[2]) > 0.5 ? [0, -1, 0] : [0, 0, 1], hs = ro * 2.4 + 0.18; along(g, new THREE.CylinderGeometry(ro * 0.25 + 0.012, ro * 0.25 + 0.012, hs, 8), M.dark, v.at, up, hs / 2); const act = v.item.kind === 'cv' || v.item.kind === 'sdv', w = act ? ro * 1.3 + 0.12 : ro * 1.2 + 0.07; along(g, new THREE.CylinderGeometry(w, w, act ? w * 1.1 : 0.03, 18), act ? M.plat : M.dark, v.at, up, hs); }
  }
  return g;
}
const UP = new THREE.Vector3(0, 1, 0);
function along(g: THREE.Object3D, geo: THREE.BufferGeometry, m: THREE.Material, from: Vec3, d: Vec3, s: number) { const q = new THREE.Mesh(geo, m); q.quaternion.setFromUnitVectors(UP, V3(d)); q.position.copy(V3([from[0] + d[0] * s, from[1] + d[1] * s, from[2] + d[2] * s])); g.add(q); }

export async function exportGlb(p: Project): Promise<ArrayBuffer> {
  const { GLTFExporter } = await import('three/examples/jsm/exporters/GLTFExporter.js');
  return await new GLTFExporter().parseAsync(buildModel(p), { binary: true }) as ArrayBuffer;
}
