/** 3D pipe routing, placement of in-line components, clash check and material take-off. */
import type { LineItem, Project, Vec3 } from './types';
import { isNode } from './types';
import { resolve, type REq, type RLine } from './resolve';
import { boxToWorld, localBoxes, type Box } from './catalog';
import { route, simplify, dist, unit, dirIndex } from './router';
import { elbow, f2f, wnLen, npsLabel, pipeClass, od } from './data';

export interface Placed { item: LineItem; seg: number; /** centre */ at: Vec3; dir: Vec3; len: number; s: number }
export interface Run { line: RLine; pts: Vec3[]; placed: Placed[]; unplaced: LineItem[]; length: number; fallback: boolean }
export interface Clash { a: string; b: string; at: Vec3; gap: number; hard: boolean }
export interface Piping { runs: Map<string, Run>; clashes: Clash[]; spares: { eq: REq; e: number; n: number; boxes: Box[] }[]; ms: number }

const INS = 0.05;
export const radius = (l: RLine) => l.od / 2000 + (l.insulation === 'N' ? 0 : INS);
export const spareOffset = (e: REq): [number, number] => { const g = e.type === 'pump' ? 2.4 : e.dims.W + 3; return e.rot === 0 || e.rot === 180 ? [0, -g] : [g, 0]; };

/** Geometry key: changes only when something that affects routing changes */
function key(r: ReturnType<typeof resolve>) {
  const k = r.project.rack;
  return JSON.stringify([k, r.equipment.map(e => [e.id, e.type, e.e, e.n, e.el, e.rot, e.dims, !!e.spared]), r.lines.map(l => [l.id, l.from, l.to, l.size, l.insulation, l.rating, l.tag, l.items.map(i => [i.kind, i.side, i.tag])])]);
}
let memo: { k: string; v: Piping } | null = null;
export function piping(p: Project): Piping {
  const r = resolve(p), k = key(r);
  if (memo?.k === k) return memo.v;
  const v = build(p); memo = { k, v }; return v;
}

/** Pipe rack steel: columns every 6 m, transverse and longitudinal beams on two tiers */
export function rackSteel(p: Project): Box[] {
  const k = p.rack, o: Box[] = [], hw = k.width / 2, B = (x0: number, x1: number, y0: number, y1: number, z0: number, z1: number) => o.push({ min: [x0, y0, z0], max: [x1, y1, z1] });
  for (let e = k.e0; e <= k.e1 + 0.01; e += 6) { for (const s of [-hw, hw]) B(e - 0.13, e + 0.13, k.n + s - 0.13, k.n + s + 0.13, 0, k.el + 2.2); for (const z of [k.el - 0.45, k.el + 1.95]) B(e - 0.1, e + 0.1, k.n - hw, k.n + hw, z, z + 0.25); }
  const last = k.e0 + Math.floor((k.e1 - k.e0 + 0.01) / 6) * 6; for (const s of [-hw, hw]) for (const z of [k.el - 0.45, k.el + 1.95]) B(k.e0, last, k.n + s - 0.08, k.n + s + 0.08, z, z + 0.25);
  return o;
}

function build(p: Project): Piping {
  const t0 = performance.now(), r = resolve(p), rk = p.rack, runs = new Map<string, Run>();
  const spares = r.equipment.filter(e => e.spared && !isNode(e.type)).map(e => { const [dx, dy] = spareOffset(e), q = { ...e, e: e.e + dx, n: e.n + dy }; return { eq: e, e: q.e, n: q.n, boxes: localBoxes(e.type, e.dims).map(b => boxToWorld(b, q)) }; });
  const steel = r.lines.length ? rackSteel(p) : [], solids = [...r.equipment.flatMap(e => e.boxes), ...spares.flatMap(s => s.boxes), ...steel];
  const laid: { l: RLine; a: Vec3; b: Vec3; r: number }[] = [], teeUsed = new Map<string, Set<number>>();
  const isSuction = (l: RLine) => l.toEq.type === 'pump' || (l.fromEq.type.startsWith('vessel') || l.fromEq.type === 'column' || l.fromEq.type === 'hx') && l.stream.phase === 'L' && l.stream.p < 1;
  const order = [...r.lines].sort((a, b) => +isSuction(b) - +isSuction(a) || b.size - a.size || a.no - b.no);
  for (const l of order) {
    const R = radius(l), grow = R + 0.1, suction = isSuction(l);
    const boxes = solids.map(b => ({ min: [b.min[0] - grow, b.min[1] - grow, Math.max(0, b.min[2] - grow)] as Vec3, max: [b.max[0] + grow, b.max[1] + grow, b.max[2] + grow] as Vec3 }));
    const end = (id: string, port: string) => {
      const e = r.eq.get(id)!, nz = e.nozzles.find(q => q.port === port && q.line === l.id)!;
      if (e.type === 'tee') return { p: [e.e, e.n, e.el] as Vec3, q: [e.e, e.n, e.el] as Vec3, d: null, tee: id };
      let s = (isNode(e.type) ? 0.3 : wnLen(l.size) / 1000) + elbow(l.size) / 1000 + 0.05;
      s = Math.max(s, grow + 0.02); if (nz.dir[2] < 0) s = Math.min(s, Math.max(0.1, nz.pos[2] - R - 0.15));
      return { p: nz.pos, q: [nz.pos[0] + nz.dir[0] * s, nz.pos[1] + nz.dir[1] * s, nz.pos[2] + nz.dir[2] * s] as Vec3, d: nz.dir, tee: '' };
    };
    const A = end(l.from.eq, l.from.port), B = end(l.to.eq, l.to.port);
    // Line up stubs that end almost level with each other
    for (const ax of [0, 1, 2]) { const g = B.q[ax] - A.q[ax]; if (g && Math.abs(g) < 0.12) { if (A.d?.[ax]) A.q[ax] = B.q[ax]; else if (B.d?.[ax]) B.q[ax] = A.q[ax]; } }
    const lanes: [number[], number[], number[]] = [[], [], [0.6, 2.7, 3.6, rk.el, rk.el + 0.8, rk.el + 1.6, rk.el + 2.4]];
    for (let y = rk.n - rk.width / 2 + 0.4; y <= rk.n + rk.width / 2 - 0.35; y += 0.45) lanes[1].push(y);
    for (const q of laid) { const g = q.r + R + 0.08; for (const pt of [q.a, q.b]) for (const ax of [0, 1]) { if (q.a[ax] === q.b[ax] || Math.abs(pt[ax] - A.q[ax]) < 4 || Math.abs(pt[ax] - B.q[ax]) < 4) lanes[ax].push(pt[ax] - g, pt[ax] + g); } }
    const zTop = Math.max(A.q[2], B.q[2], rk.el + 2.4) + 0.01, twoEl = 2 * elbow(l.size) / 1000, floor = Math.min(R + 0.15, A.q[2] - 1e-3, B.q[2] - 1e-3);
    for (const b of boxes) { for (const ax of [0, 1]) lanes[ax].push(Math.floor(b.min[ax] * 5) / 5, Math.ceil(b.max[ax] * 5) / 5); const z = Math.ceil(b.max[2] * 2) / 2; if (z > rk.el + 2.4 && z <= zTop + 1) lanes[2].push(z); }
    // Keep the grid small and avoid offsets too short for two elbows
    for (const ax of [0, 1, 2]) {
      const lo = Math.min(A.q[ax], B.q[ax]) - 8, hi = Math.max(A.q[ax], B.q[ax]) + 8;
      lanes[ax] = [...new Set(lanes[ax].map(v => Math.round(v * 20) / 20))].filter(v => v >= lo && v <= hi && [A, B].every(e => Math.abs(v - e.q[ax]) < 1e-3 || Math.abs(v - e.q[ax]) >= twoEl)).sort((x, y) => x - y).filter((v, i, a) => !i || v - a[i - 1] >= 0.099);
    }
    boxes.push({ min: [-1e4, -1e4, -50], max: [1e4, 1e4, floor] });
    const inRack = (a: Vec3, b: Vec3) => [a, b].every(q => q[0] >= rk.e0 - 0.1 && q[0] <= rk.e1 + 0.1 && Math.abs(q[1] - rk.n) <= rk.width / 2 + 0.05) && a[2] >= rk.el - 0.05;
    const weight = (a: Vec3, b: Vec3) => {
      if (a[2] !== b[2]) return 1;
      const z = a[2], ew = a[1] === b[1];
      if (suction) return z > Math.max(A.q[2], B.q[2]) + 0.05 ? 4 : z > 0.9 && z < 2.3 ? 1.6 : 1;
      if (inRack(a, b)) return z > rk.el + 0.3 && z < rk.el + 1.2 ? (ew ? 1.1 : 0.9) : ew ? 0.7 : 2.2;
      return z < 0.3 ? 5 : z < 0.95 ? 1.7 : z < 2.4 ? 2.6 : z > rk.el + 3 ? 3 : 1;
    };
    const conflict = (a: Vec3, b: Vec3) => {
      let c = 0;
      for (const q of laid) {
        const g = q.r + R + 0.05; let hit = true;
        for (const ax of [0, 1, 2]) if (Math.max(a[ax], b[ax]) + g <= Math.min(q.a[ax], q.b[ax]) + 1e-6 || Math.min(a[ax], b[ax]) - g >= Math.max(q.a[ax], q.b[ax]) - 1e-6) { hit = false; break; }
        if (!hit) continue;
        if (A.tee && (q.l.from.eq === A.tee || q.l.to.eq === A.tee) && near(q, A.p, a, b, g) || B.tee && (q.l.from.eq === B.tee || q.l.to.eq === B.tee) && near(q, B.p, a, b, g)) continue;
        c += 40;
      }
      return c;
    };
    const tooShort = (q: Vec3[]) => q.slice(1).filter((v, i) => i > 0 && i < q.length - 2 && dist(v, q[i]) < twoEl - 1e-3).length, hits = (q: Vec3[]) => q.slice(1).reduce((t, v, i) => t + conflict(q[i], v), 0);
    const attempt = (ln: typeof lanes) => route(A.q, A.d, B.q, B.d, boxes, { lanes: ln, bend: 1.2 + l.size * 0.06, weight, conflict, maxNodes: 700000, lanesOnly: true, h: 0.85, forbidA: teeUsed.get(A.tee), forbidB: teeUsed.get(B.tee) });
    let path = attempt(lanes);
    if (path && tooShort(path)) { // retry on a coarser grid, where neighbouring lanes leave room for two elbows
      const thin = lanes.map((a, ax) => { const o: number[] = []; for (const v of [...a].sort((x, y) => Number(y === rk.el && ax === 2) - Number(x === rk.el && ax === 2))) if (o.every(w => Math.abs(w - v) >= twoEl)) o.push(v); return o; }) as typeof lanes, alt = attempt(thin);
      if (alt && tooShort(alt) < tooShort(path) && hits(alt) <= hits(path)) path = alt;
    }
    const mid = path ?? [A.q, [A.q[0], A.q[1], Math.max(A.q[2], rk.el + 2.4)], [B.q[0], A.q[1], Math.max(A.q[2], rk.el + 2.4)], [B.q[0], B.q[1], Math.max(A.q[2], rk.el + 2.4)], B.q] as Vec3[];
    const pts = simplify([A.p, ...mid, B.p]);
    if (A.tee) use(teeUsed, A.tee, dirIndex(unit(pts[0], pts[1]))); if (B.tee) use(teeUsed, B.tee, dirIndex(unit(pts[pts.length - 1], pts[pts.length - 2])));
    for (let i = 1; i < pts.length; i++) laid.push({ l, a: pts[i - 1], b: pts[i], r: R });
    runs.set(l.id, { line: l, pts, ...place(l, pts), length: pts.slice(1).reduce((s, q, i) => s + dist(q, pts[i]), 0), fallback: !path });
  }
  return { runs, clashes: clashCheck(r.equipment, spares, laid, steel), spares, ms: performance.now() - t0 };
}
const use = (m: Map<string, Set<number>>, k: string, d: number) => { (m.get(k) ?? m.set(k, new Set()).get(k)!).add(d); };
/** True when the overlap between q and segment a-b is only the joint at the tee */
const near = (q: { a: Vec3; b: Vec3 }, t: Vec3, a: Vec3, b: Vec3, g: number) => {
  for (const ax of [0, 1, 2]) { const lo = Math.max(Math.min(a[ax], b[ax]) - g, Math.min(q.a[ax], q.b[ax])), hi = Math.min(Math.max(a[ax], b[ax]) + g, Math.max(q.a[ax], q.b[ax])); if (lo < t[ax] - g - 1e-6 || hi > t[ax] + g + 1e-6) return false; }
  return true;
};

const FLANGED = new Set(['gate', 'globe', 'ball', 'butterfly', 'check', 'strainer', 'cv', 'sdv']);
export const itemLen = (l: RLine, i: LineItem) => i.kind === 'fe' ? 0.08 : i.kind === 'blind' ? 0.05 : i.kind === 'butterfly' ? 0.1 : f2f(l.size, l.rating) / 1000;
function place(l: RLine, pts: Vec3[]): { placed: Placed[]; unplaced: LineItem[] } {
  const n = pts.length - 1, el = elbow(l.size) / 1000, wn = wnLen(l.size) / 1000, spool = Math.max(0.15, l.size * 0.0254);
  const L = pts.slice(1).map((q, i) => dist(q, pts[i]));
  const lo = L.map((_, i) => i ? el + 0.05 : (isNode(l.fromEq.type) ? 0.3 : wn)), hi = L.map((x, i) => i < n - 1 ? x - el - 0.05 : x - (isNode(l.toEq.type) ? 0.3 : wn));
  const vert = pts.slice(1).map((q, i) => Math.abs(q[2] - pts[i][2]) > 0.01), placed: Placed[] = [], unplaced: LineItem[] = [];
  const put = (i: LineItem, back: boolean) => {
    const len = itemLen(l, i), full = len + 2 * wn, segs = [...L.keys()]; if (back) segs.reverse();
    const last = placed.filter(q => q.item.side === i.side).at(-1)?.seg, ordered = segs.filter(s => last === undefined || (back ? s <= last : s >= last));
    for (const pass of [0, 1]) for (const s of ordered) {
      if (!pass && vert[s] && i.kind === 'cv') continue;
      if (hi[s] - lo[s] < full) continue;
      const c = back ? hi[s] - full / 2 : lo[s] + full / 2, d = unit(pts[s], pts[s + 1]);
      if (back) hi[s] -= full + spool; else lo[s] += full + spool;
      placed.push({ item: i, seg: s, at: [pts[s][0] + d[0] * c, pts[s][1] + d[1] * c, pts[s][2] + d[2] * c], dir: d, len, s: L.slice(0, s).reduce((a, b) => a + b, 0) + c }); return;
    }
    unplaced.push(i);
  };
  l.items.filter(i => i.side === 'from').forEach(i => put(i, false));
  [...l.items.filter(i => i.side === 'to')].reverse().forEach(i => put(i, true));
  placed.sort((a, b) => a.s - b.s);
  return { placed, unplaced };
}

function clashCheck(eqs: REq[], spares: Piping['spares'], laid: { l: RLine; a: Vec3; b: Vec3; r: number }[], steel: Box[]): Clash[] {
  const out = new Map<string, Clash>();
  const add = (a: string, b: string, at: Vec3, gap: number) => { const k = [a, b].sort().join('|'), o = out.get(k); if (!o || gap < o.gap) out.set(k, { a, b, at, gap, hard: gap < 0 }); };
  const gapBox = (a: Vec3, b: Vec3, x: Box): [number, Vec3] => { let s = 0; const at: Vec3 = [0, 0, 0]; for (const i of [0, 1, 2]) { const lo = Math.min(a[i], b[i]), hi = Math.max(a[i], b[i]), d = Math.max(0, x.min[i] - hi, lo - x.max[i]); s += d * d; at[i] = Math.min(Math.max((Math.max(lo, x.min[i]) + Math.min(hi, x.max[i])) / 2, lo), hi); } return [Math.sqrt(s), at]; };
  for (let i = 0; i < laid.length; i++) for (let j = i + 1; j < laid.length; j++) {
    const p = laid[i], q = laid[j]; if (p.l === q.l) continue;
    const shared = [p.l.from.eq, p.l.to.eq].find(x => x === q.l.from.eq || x === q.l.to.eq), e = shared ? eqs.find(k => k.id === shared) : undefined;
    const [g, at] = gapBox(p.a, p.b, { min: [Math.min(q.a[0], q.b[0]), Math.min(q.a[1], q.b[1]), Math.min(q.a[2], q.b[2])], max: [Math.max(q.a[0], q.b[0]), Math.max(q.a[1], q.b[1]), Math.max(q.a[2], q.b[2])] });
    const gap = g - p.r - q.r; if (gap >= 0.025) continue;
    if (e?.type === 'tee' && dist(at, [e.e, e.n, e.el]) < (p.r + q.r) * 2 + 0.1) continue;
    add(p.l.tag, q.l.tag, at, gap);
  }
  for (const p of laid) {
    const test = (id: string, tag: string, bs: Box[]) => { for (const b of bs) { const [g, at] = gapBox(p.a, p.b, b), gap = g - p.r; if (gap < 0.025) { if (p.l.from.eq === id || p.l.to.eq === id) { const nz = eqs.find(e => e.id === id)!.nozzles.filter(q => q.line === p.l.id); if (nz.some(q => dist(q.pos, at) < p.r + 0.75)) continue; } add(p.l.tag, tag, at, gap); } } };
    for (const e of eqs) test(e.id, e.tag, e.boxes); for (const s of spares) test('', `${s.eq.tag}B`, s.boxes); test('', 'Pipe rack steel', steel);
  }
  return [...out.values()].sort((a, b) => a.gap - b.gap);
}

export interface MtoRow { item: string; desc: string; size: string; cls: string; qty: number; unit: string; mass: number }
export function lineBom(run: Run): MtoRow[] {
  const l = run.line, c = pipeClass(l.clsCode)!, bends = run.pts.length - 2, sz = `NPS ${npsLabel(l.size)}`, el = elbow(l.size) / 1000, wn = wnLen(l.size) / 1000;
  const flangedItems = l.items.filter(i => FLANGED.has(i.kind) || i.kind === 'fe' || i.kind === 'blind');
  const nozEnds = [l.fromEq, l.toEq].filter(e => !isNode(e.type)).length;
  const flanges = flangedItems.length * 2 + nozEnds, joints = flangedItems.length * 2 + nozEnds;
  const cut = Math.max(0, run.length - bends * 2 * el - flangedItems.reduce((s, i) => s + itemLen(l, i), 0) - flanges * wn);
  const rows: MtoRow[] = [{ item: 'Pipe', desc: `${c.pipe}, Sch ${l.sch}, ${l.thk.toFixed(1)} mm wall`, size: sz, cls: c.code, qty: Math.round(cut * 10) / 10, unit: 'm', mass: cut * l.mass }];
  if (bends) rows.push({ item: 'Elbow 90 LR', desc: `${c.fittings.split(',')[0]}, Sch ${l.sch}`, size: sz, cls: c.code, qty: bends, unit: 'ea', mass: bends * l.mass * el * 1.57 });
  if (flanges) rows.push({ item: 'Flange WN', desc: c.flanges, size: sz, cls: c.code, qty: flanges, unit: 'ea', mass: flanges * flangeMass(l.size, l.rating) }, { item: 'Gasket', desc: c.gasket, size: sz, cls: c.code, qty: joints, unit: 'ea', mass: 0 }, { item: 'Stud bolt set', desc: c.bolting, size: sz, cls: c.code, qty: joints, unit: 'set', mass: joints * l.size * 0.6 });
  const names: Record<string, string> = { gate: 'Gate valve', globe: 'Globe valve', ball: 'Ball valve', butterfly: 'Butterfly valve', check: 'Check valve', strainer: 'Strainer', cv: 'Control valve', sdv: 'Shutdown valve', fe: 'Flow element', blind: 'Spectacle blind' };
  for (const k of new Set(l.items.map(i => i.kind))) { const q = l.items.filter(i => i.kind === k).length; rows.push({ item: names[k], desc: k === 'cv' || k === 'sdv' || k === 'fe' ? 'By instrument datasheet' : c.valves.split(',')[0], size: sz, cls: c.code, qty: q, unit: 'ea', mass: q * (k === 'blind' || k === 'fe' ? 3 : flangeMass(l.size, l.rating) * 4) }); }
  return rows;
}
/** Rough flange mass, kg; for weight estimates only */
const flangeMass = (n: number, r: number) => 1.1 * (od(n) / 25.4) ** 1.55 * (r <= 150 ? 1 : r <= 300 ? 1.7 : r <= 600 ? 2.6 : 3.6);
export function mto(p: Project): MtoRow[] {
  const m = new Map<string, MtoRow>(), r = resolve(p);
  for (const run of piping(p).runs.values()) for (const b of lineBom(run)) { const k = [b.item, b.desc, b.size, b.cls].join('|'), o = m.get(k); if (o) { o.qty = Math.round((o.qty + b.qty) * 10) / 10; o.mass += b.mass; } else m.set(k, { ...b }); }
  for (const t of r.equipment.filter(e => e.type === 'tee')) { const l = r.lines.find(q => q.to.eq === t.id || q.from.eq === t.id); if (l) m.set(t.id, { item: 'Tee', desc: `${pipeClass(l.clsCode)!.fittings.split(',')[0]}, for ${t.tag}`, size: `NPS ${npsLabel(l.size)}`, cls: l.clsCode, qty: 1, unit: 'ea', mass: 2 * flangeMass(l.size, 150) }); }
  const ord = ['Pipe', 'Elbow 90 LR', 'Tee', 'Flange WN', 'Gasket', 'Stud bolt set'];
  return [...m.values()].sort((a, b) => (ord.indexOf(a.item) + 99) % 99 - (ord.indexOf(b.item) + 99) % 99 || a.item.localeCompare(b.item) || parseFloat(a.size.slice(4)) - parseFloat(b.size.slice(4)));
}

/** Piping Component File for isometric tools (Isogen-style keywords). Lengths in mm. */
export function pcf(run: Run, p: Project): string {
  const l = run.line, c = (v: Vec3) => v.map(x => (x * 1000).toFixed(1)).join(' '), b = (l.size * 25.4).toFixed(1), el = elbow(l.size) / 1000, o: string[] = [];
  const mv = (a: Vec3, d: Vec3, s: number): Vec3 => [a[0] + d[0] * s, a[1] + d[1] * s, a[2] + d[2] * s];
  o.push('ISOGEN-FILES ISOGEN.FLS', 'UNITS-BORE MM', 'UNITS-CO-ORDS MM', 'UNITS-WEIGHT KGS', 'UNITS-BOLT-DIA MM', 'UNITS-BOLT-LENGTH MM', `PIPELINE-REFERENCE ${l.tag}`, `    PIPING-SPEC ${l.clsCode}`, `    PROJECT-IDENTIFIER ${p.number}`, `    ATTRIBUTE1 DESIGN PRESSURE ${l.dp} BARG`, `    ATTRIBUTE2 DESIGN TEMPERATURE ${l.dt} DEGC`);
  const n = run.pts.length - 1;
  const endPoint = (v: Vec3) => `    END-POINT ${c(v)} ${b}`;
  for (let i = 0; i < n; i++) {
    const a = run.pts[i], z = run.pts[i + 1], d = unit(a, z), len = dist(a, z); let s = i ? el : 0; const stop = i < n - 1 ? len - el : len;
    const pipe = (to: number) => { if (to - s > 0.001) o.push('PIPE', endPoint(mv(a, d, s)), endPoint(mv(a, d, to)), `    ITEM-CODE PIPE-${l.clsCode}-${l.sch}`); s = to; };
    for (const q of run.placed.filter(x => x.seg === i)) {
      const at = dist(a, q.at); pipe(at - q.len / 2); s = at + q.len / 2;
      const inst = q.item.kind === 'cv' || q.item.kind === 'sdv' || q.item.kind === 'fe';
      o.push(inst ? 'INSTRUMENT' : q.item.kind === 'blind' ? 'MISC-COMPONENT' : 'VALVE', endPoint(mv(a, d, at - q.len / 2)), endPoint(mv(a, d, at + q.len / 2)), `    CENTRE-POINT ${c(q.at)}`, `    SKEY ${({ gate: 'VTFL', globe: 'VGFL', ball: 'VBFL', butterfly: 'VYFL', check: 'CKFL', strainer: 'FIFL', cv: 'CVFL', sdv: 'CVFL', fe: 'IDFL', blind: 'BLFL' } as const)[q.item.kind]}`, `    ITEM-CODE ${q.item.tag}`);
    }
    pipe(stop);
    if (i < n - 1) o.push('ELBOW', endPoint(mv(z, d, -el)), endPoint(mv(z, unit(z, run.pts[i + 2]), el)), `    CENTRE-POINT ${c(z)}`, '    SKEY ELBW', '    ANGLE 9000', `    ITEM-CODE ELB90-${l.clsCode}-${l.sch}`);
  }
  o.push('END-CONNECTION-EQUIPMENT', `    CO-ORDS ${c(run.pts[n])}`, `    CONNECTION-REFERENCE ${l.toEq.tag}`);
  return o.join('\r\n') + '\r\n';
}
