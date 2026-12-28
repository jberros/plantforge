/** 3D pipe routing, placement of components and fittings, standby pump branches, clash check and material take-off. */
import type { LineItem, Project, Vec3 } from './types';
import { isNode } from './types';
import { resolve, type REq, type RLine } from './resolve';
import { boxToWorld, localBoxes, type Box } from './catalog';
import { route, simplify, dist, unit, dirIndex } from './router';
import { elbow, f2f, wnLen, npsLabel, pipeClass, od, redLen, teeLen, branchFitting } from './data';

/** nps is the size of the item itself, smaller than the line where it sits between reducers */
export interface Placed { item: LineItem; seg: number; /** centre */ at: Vec3; dir: Vec3; len: number; s: number; nps: number }
export interface Reducer { seg: number; at: Vec3; dir: Vec3; len: number; s: number; /** sizes in flow direction */ from: number; to: number; ecc: boolean }
/** Small-bore vent or drain, or the tee to the standby pump */
export interface Tap { kind: 'vent' | 'drain' | 'tee'; seg: number; at: Vec3; dir: Vec3; s: number; size: number }
/** One continuous pipe in flow order. `name` is B for the branch to the standby pump. */
export interface Leg { line: RLine; name: '' | 'B'; pts: Vec3[]; placed: Placed[]; reducers: Reducer[]; taps: Tap[]; unplaced: LineItem[]; length: number; fallback: boolean; ends: { from: End; to: End }; /** hand-edit name of each item, by id */ keys: Record<string, string>; /** route set by hand */ hand: boolean }
/** noz: equipment nozzle, bl: battery limit, tee: joins another pipe */
type End = { k: 'noz' | 'bl' | 'tee'; nps: number; tag: string };
export interface Run extends Leg { spare?: Leg }
export interface Clash { a: string; b: string; at: Vec3; gap: number; hard: boolean }
export interface Piping { runs: Map<string, Run>; clashes: Clash[]; spares: { eq: REq; e: number; n: number; boxes: Box[] }[]; ms: number }

const INS = 0.05;
export const SMALL = 0.75;
export const radius = (l: RLine) => l.od / 2000 + (l.insulation === 'N' ? 0 : INS);
export const spareOffset = (e: REq): [number, number] => { const g = e.type === 'pump' ? 2.4 : e.dims.W + 3; return e.rot === 0 || e.rot === 180 ? [0, -g] : [g, 0]; };
export const legs = (r: Run): Leg[] => r.spare ? [r, r.spare] : [r];
export const legTag = (g: Leg) => g.name ? `${g.line.tag} (standby)` : g.line.tag;

/** Geometry key: changes only when something that affects routing changes */
function key(r: ReturnType<typeof resolve>) {
  return JSON.stringify([r.project.rack, r.equipment.map(e => [e.id, e.type, e.e, e.n, e.el, e.rot, e.dims, !!e.spared]), r.lines.map(l => [l.id, l.from, l.to, l.size, l.ends, l.body, l.insulation, l.rating, l.tag, l.items.map(i => [i.kind, i.side, i.tag, i.id])]), Object.entries(r.project.iso ?? {}).map(([k, v]) => [k, v.pts, v.at])]);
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

interface Joint { id: string; p: Vec3 }
interface Laid { l: RLine; leg: string; a: Vec3; b: Vec3; r: number; joints: Joint[] }
/** Where a route starts or ends. p is on the nozzle face, q is clear of it; d is the outward direction, null at a tee. */
interface Term { p: Vec3; q: Vec3; d: Vec3 | null; joint?: Joint; bar?: Set<number>; end: End }

function build(p: Project): Piping {
  const t0 = performance.now(), r = resolve(p), rk = p.rack, runs = new Map<string, Run>();
  const spares = r.equipment.filter(e => e.spared && !isNode(e.type)).map(e => { const [dx, dy] = spareOffset(e), q = { ...e, e: e.e + dx, n: e.n + dy }; return { eq: e, e: q.e, n: q.n, boxes: localBoxes(e.type, e.dims).map(b => boxToWorld(b, q)) }; });
  const steel = r.lines.length ? rackSteel(p) : [], solids = [...r.equipment.flatMap(e => e.boxes), ...spares.flatMap(s => s.boxes), ...steel];
  /** Routes set by hand, so that pipes routed earlier keep clear of them */
  const held = r.lines.flatMap(l => ['', '~B'].flatMap(b => { const q = p.iso?.[l.id + b]?.pts; return q ? q.slice(1).map((v, i) => ({ line: l.id, a: q[i], b: v, r: radius(l) })) : []; }));
  const laid: Laid[] = [], teeUsed = new Map<string, Set<number>>();
  const isSuction = (l: RLine) => l.toEq.type === 'pump' || (l.fromEq.type.startsWith('vessel') || l.fromEq.type === 'column' || l.fromEq.type === 'hx') && l.stream.phase === 'L' && l.stream.p < 1;
  const order = [...r.lines].sort((a, b) => +isSuction(b) - +isSuction(a) || b.size - a.size || a.no - b.no);

  const nozzle = (l: RLine, id: string, port: string, nps: number, shift: [number, number] = [0, 0], mark = ''): Term => {
    const e = r.eq.get(id)!, nz = e.nozzles.find(q => q.port === port && q.line === l.id)!, at: Vec3 = [nz.pos[0] + shift[0], nz.pos[1] + shift[1], nz.pos[2]];
    if (e.type === 'tee') { const c: Vec3 = [e.e, e.n, e.el]; return { p: c, q: c, d: null, joint: { id, p: c }, bar: teeUsed.get(id), end: { k: 'tee', nps, tag: e.tag } }; }
    let s = (isNode(e.type) ? 0.3 : wnLen(nps) / 1000 + (nps < l.size ? redLen(l.size) / 1000 : 0)) + elbow(l.size) / 1000 + 0.05;
    s = Math.max(s, radius(l) + 0.12); if (nz.dir[2] < 0) s = Math.min(s, Math.max(0.1, nz.pos[2] - radius(l) - 0.15));
    return { p: at, q: [at[0] + nz.dir[0] * s, at[1] + nz.dir[1] * s, at[2] + nz.dir[2] * s], d: nz.dir, end: { k: isNode(e.type) ? 'bl' : 'noz', nps, tag: e.tag + mark } };
  };
  let hitSum = 0;
  const lay = (l: RLine, A: Term, B: Term, keep: Box[] = []): { pts: Vec3[]; ok: boolean } => {
    const R = radius(l), grow = R + 0.1, suction = isSuction(l);
    const boxes = [...solids, ...keep].map(b => ({ min: [b.min[0] - grow, b.min[1] - grow, Math.max(0, b.min[2] - grow)] as Vec3, max: [b.max[0] + grow, b.max[1] + grow, b.max[2] + grow] as Vec3 }));
    // Line up stubs that end almost level with each other
    for (const ax of [0, 1, 2]) { const g = B.q[ax] - A.q[ax]; if (g && Math.abs(g) < 0.12) { if (A.d?.[ax]) A.q[ax] = B.q[ax]; else if (B.d?.[ax]) B.q[ax] = A.q[ax]; } }
    const lanes: [number[], number[], number[]] = [[], [], [0.6, 2.7, 3.6, rk.el, rk.el + 0.8, rk.el + 1.6, rk.el + 2.4]];
    for (let y = rk.n - rk.width / 2 + 0.4; y <= rk.n + rk.width / 2 - 0.35; y += 0.45) lanes[1].push(y);
    for (const q of laid) { const g = q.r + R + 0.08; for (const pt of [q.a, q.b]) for (const ax of [0, 1]) { if (q.a[ax] === q.b[ax] || Math.abs(pt[ax] - A.q[ax]) < 4 || Math.abs(pt[ax] - B.q[ax]) < 4) lanes[ax].push(pt[ax] - g, pt[ax] + g); } }
    if (A.joint || B.joint) for (const ax of [0, 1, 2]) for (const e of [A, B]) for (const s of [-1, 1]) lanes[ax].push(e.q[ax] + s * 1.2, e.q[ax] + s * 0.8);
    const zTop = Math.max(A.q[2], B.q[2], rk.el + 2.4) + 0.01, twoEl = 2 * elbow(l.size) / 1000, floor = Math.min(R + 0.15, A.q[2] - 1e-3, B.q[2] - 1e-3);
    for (const b of boxes) { for (const ax of [0, 1]) lanes[ax].push(Math.floor(b.min[ax] * 5) / 5, Math.ceil(b.max[ax] * 5) / 5); const z = Math.ceil(b.max[2] * 2) / 2; if (z > rk.el + 2.4 && z <= zTop + 1) lanes[2].push(z); }
    // Keep the grid small and avoid offsets too short for two elbows
    for (const ax of [0, 1, 2]) {
      const lo = Math.min(A.q[ax], B.q[ax]) - 8, hi = Math.max(A.q[ax], B.q[ax]) + 8;
      lanes[ax] = [...new Set(lanes[ax].map(v => Math.round(v * 20) / 20))].filter(v => v >= lo && v <= hi && [A, B].every(e => Math.abs(v - e.q[ax]) < 1e-3 || Math.abs(v - e.q[ax]) >= twoEl)).sort((x, y) => x - y).filter((v, i, a) => !i || v - a[i - 1] >= 0.099);
    }
    boxes.push({ min: [-1e4, -1e4, -50], max: [1e4, 1e4, floor] });
    const inRack = (a: Vec3, b: Vec3) => [a, b].every(q => q[0] >= rk.e0 - 0.1 && q[0] <= rk.e1 + 0.1 && Math.abs(q[1] - rk.n) <= rk.width / 2 + 0.05) && a[2] >= rk.el - 0.05;
    /** Lines of large tanks run on sleepers near the ground once they leave the rack */
    const sleepers = [l.fromEq, l.toEq].some(e => e.type === 'tank' && r.eq.get(e.id)!.dims.D >= 18);
    const weight = (a: Vec3, b: Vec3) => {
      if (a[2] !== b[2]) return 1;
      const z = a[2], ew = a[1] === b[1];
      if (suction) return z > Math.max(A.q[2], B.q[2]) + 0.05 ? 4 : z > 0.9 && z < 2.3 ? 1.6 : 1;
      if (inRack(a, b)) return z > rk.el + 0.3 && z < rk.el + 1.2 ? (ew ? 1.1 : 0.9) : ew ? 0.7 : 2.2;
      if (sleepers && z >= 0.3) return z < 0.95 ? 0.9 : z < 2.4 ? 2.6 : 1.8;
      return z < 0.3 ? 5 : z < 0.95 ? 1.7 : z < 2.4 ? 2.6 : z > rk.el + 3 ? 3 : 1;
    };
    const conflict = (a: Vec3, b: Vec3) => {
      let c = 0;
      for (const q of laid) {
        const g = q.r + R + 0.05; let hit = true;
        for (const ax of [0, 1, 2]) if (Math.max(a[ax], b[ax]) + g <= Math.min(q.a[ax], q.b[ax]) + 1e-6 || Math.min(a[ax], b[ax]) - g >= Math.max(q.a[ax], q.b[ax]) - 1e-6) { hit = false; break; }
        if (hit && !q.joints.some(j => (j.id === A.joint?.id || j.id === B.joint?.id) && near(q, j.p, a, b, g))) c += 40;
      }
      for (const q of held) { if (q.line === l.id) continue; const g = q.r + R + 0.05; if ([0, 1, 2].every(ax => Math.max(a[ax], b[ax]) + g > Math.min(q.a[ax], q.b[ax]) + 1e-6 && Math.min(a[ax], b[ax]) - g < Math.max(q.a[ax], q.b[ax]) - 1e-6)) c += 40; }
      return c;
    };
    const tooShort = (q: Vec3[]) => q.slice(1).filter((v, i) => i > 0 && i < q.length - 2 && dist(v, q[i]) < twoEl - 1e-3).length, hits = (q: Vec3[]) => q.slice(1).reduce((t, v, i) => t + conflict(q[i], v), 0);
    const attempt = (ln: typeof lanes) => route(A.q, A.d, B.q, B.d, boxes, { lanes: ln, bend: 1.2 + l.size * 0.06, weight, conflict, maxNodes: 700000, lanesOnly: true, h: 0.85, forbidA: A.bar, forbidB: B.bar });
    let path = attempt(lanes);
    if (path && tooShort(path)) { // retry on a coarser grid, where neighbouring lanes leave room for two elbows
      const thin = lanes.map((a, ax) => { const o: number[] = []; for (const v of [...a].sort((x, y) => Number(y === rk.el && ax === 2) - Number(x === rk.el && ax === 2))) if (o.every(w => Math.abs(w - v) >= twoEl)) o.push(v); return o; }) as typeof lanes, alt = attempt(thin);
      if (alt && tooShort(alt) < tooShort(path) && hits(alt) <= hits(path)) path = alt;
    }
    const z = Math.max(A.q[2], rk.el + 2.4), mid = path ?? [A.q, [A.q[0], A.q[1], z], [B.q[0], A.q[1], z], [B.q[0], B.q[1], z], B.q] as Vec3[];
    if (path) hitSum += hits(path);
    return { pts: simplify([A.p, ...mid, B.p]), ok: !!path };
  };
  const finish = (l: RLine, name: Leg['name'], A: Term, B: Term, items: LineItem[], tee: 'from' | 'to' | null, keep: Box[] = []): Leg => {
    const ed = p.iso?.[l.id + (name ? '~B' : '')], { pts, ok } = ed?.pts ? { pts: adapt(ed.pts, A.p, B.p), ok: true } : lay(l, A, B, keep), n = pts.length - 1;
    for (const [e, d] of [[A, unit(pts[0], pts[1])], [B, unit(pts[n], pts[n - 1])]] as [Term, Vec3][]) if (e.joint && !name) (teeUsed.get(e.joint.id) ?? teeUsed.set(e.joint.id, new Set()).get(e.joint.id)!).add(dirIndex(d));
    const leg: Leg = { line: l, name, pts, ...place(l, pts, { from: A.end, to: B.end }, items, tee, ed?.at), hand: !!ed?.pts, length: pts.slice(1).reduce((s, q, i) => s + dist(q, pts[i]), 0), fallback: !ok, ends: { from: A.end, to: B.end } };
    const joints = [A.joint, B.joint].filter(j => !!j) as Joint[], t = leg.taps.find(q => q.kind === 'tee'); if (t) joints.push({ id: `${l.id}~`, p: t.at });
    for (let i = 1; i < pts.length; i++) laid.push({ l, leg: l.id + name, a: pts[i - 1], b: pts[i], r: radius(l), joints });
    return leg;
  };
  for (const l of order) {
    const pump = [l.toEq, l.fromEq].find(e => e.type === 'pump' && e.spared), side = pump && (pump === l.toEq ? 'to' as const : 'from' as const);
    const A = nozzle(l, l.from.eq, l.from.port, l.ends.from, [0, 0], side === 'from' ? 'A' : ''), B = nozzle(l, l.to.eq, l.to.port, l.ends.to, [0, 0], side === 'to' ? 'A' : '');
    const N = side && nozzle(l, pump!.id, side === 'to' ? l.to.port : l.from.port, side === 'to' ? l.ends.to : l.ends.from, spareOffset(r.eq.get(pump!.id)!), 'B');
    // Second try leaves room in front of the standby nozzle, for when the duty pump's pipe gets in the way
    const room: Box[] = N ? [{ min: N.p.map((v, i) => Math.min(v, N.q[i])) as Vec3, max: N.p.map((v, i) => Math.max(v, N.q[i])) as Vec3 }] : [], mark = laid.length, used = new Map([...teeUsed].map(([k, v]) => [k, new Set(v)]));
    const copy = (t: Term): Term => ({ ...t, p: [...t.p], q: [...t.q] });
    const both = (keep: Box[]) => {
      laid.length = mark; teeUsed.clear(); for (const [k, v] of used) teeUsed.set(k, new Set(v)); hitSum = 0;
      const run: Run = finish(l, '', copy(A), copy(B), l.items, side ?? null, keep), t = run.taps.find(q => q.kind === 'tee');
      if (side && t && N) {
        const ax = dirIndex(unit(run.pts[t.seg], run.pts[t.seg + 1])), T: Term = { p: t.at, q: [...t.at], d: null, joint: { id: `${l.id}~`, p: t.at }, bar: new Set([ax, ax ^ 1]), end: { k: 'tee', nps: l.size, tag: 'Standby tee' } };
        run.spare = finish(l, 'B', side === 'to' ? T : copy(N), side === 'to' ? copy(N) : T, pumpItems(l, side).map(i => ({ ...i, id: `${i.id}~B`, tag: `${i.tag}B` })), null);
      }
      return { run, bad: side ? hitSum + (t ? 0 : 60) + legs(run).reduce((s, g) => s + g.unplaced.length * 40 + (g.fallback ? 200 : 0), 0) : 0 };
    };
    let pick = both([]); if (pick.bad) { const alt = both(room); pick = alt.bad < pick.bad ? alt : both([]); }
    const run = pick.run, t = run.taps.find(q => q.kind === 'tee'); runs.set(l.id, run); if (!run.spare || !t) continue;
    const d = side === 'to' ? unit(run.spare.pts[0], run.spare.pts[1]) : unit(run.spare.pts.at(-1)!, run.spare.pts.at(-2)!); t.dir = d;
  }
  return { runs, clashes: clashCheck(r.equipment, spares, laid, steel), spares, ms: performance.now() - t0 };
}
/** Items that belong to one pump and are repeated for the standby unit: everything next to the suction, and the check and block valve at the discharge */
export function pumpItems(l: RLine, side: 'from' | 'to'): LineItem[] {
  const o = l.items.filter(i => i.side === side); if (side === 'to') return o.filter(i => i.kind !== 'cv');
  const k = o.findIndex(i => i.kind === 'gate' || i.kind === 'ball' || i.kind === 'butterfly' || i.kind === 'globe'); return k < 0 ? o.filter(i => i.kind === 'check') : o.slice(0, k + 1).filter(i => i.kind !== 'cv');
}
/** True when the overlap between q and segment a-b is only the joint at the tee */
const near = (q: { a: Vec3; b: Vec3 }, t: Vec3, a: Vec3, b: Vec3, g: number) => {
  for (const ax of [0, 1, 2]) { const lo = Math.max(Math.min(a[ax], b[ax]) - g, Math.min(q.a[ax], q.b[ax])), hi = Math.min(Math.max(a[ax], b[ax]) + g, Math.max(q.a[ax], q.b[ax])); if (lo < t[ax] - g - 1e-6 || hi > t[ax] + g + 1e-6) return false; }
  return true;
};

/** Drop repeated points and points in the middle of a straight run */
export function tidy(q: Vec3[]): Vec3[] {
  const o: Vec3[] = []; for (const v of q) { if (o.length && dist(o.at(-1)!, v) < 1e-4) continue; while (o.length > 1) { const a = o.at(-2)!, b = o.at(-1)!, same = [0, 1, 2].filter(i => Math.abs(a[i] - b[i]) < 1e-4 && Math.abs(b[i] - v[i]) < 1e-4).length; if (same < 2) break; o.pop(); if (dist(o.at(-1)!, v) < 1e-4) break; } if (!o.length || dist(o.at(-1)!, v) >= 1e-4) o.push(v); } return o;
}
/** Split sloping moves into moves along the axes, the longest first */
const square = (q: Vec3[]): Vec3[] => q.flatMap((v, i) => { if (!i) return [v]; const o: Vec3[] = [], c: Vec3 = [...q[i - 1]]; for (const ax of [0, 1, 2].filter(a => Math.abs(v[a] - c[a]) > 1e-4).sort((a, b) => Math.abs(v[b] - c[b]) - Math.abs(v[a] - c[a]))) { c[ax] = v[ax]; o.push([...c]); } return o; });
/** A stored route pulled to its present end points, after equipment has moved or nozzles have changed */
export function adapt(q: Vec3[], a: Vec3, b: Vec3): Vec3[] {
  let o = q.map(v => [...v] as Vec3); const pull = (r: Vec3[], to: Vec3): Vec3[] => { if (dist(r[0], to) < 1e-4) return r; if (r.length < 3) return [to, r[r.length - 1]]; const ax = [0, 1, 2].reduce((m, i) => Math.abs(r[1][i] - r[0][i]) > Math.abs(r[1][m] - r[0][m]) ? i : m, 0), c: Vec3 = [...to]; c[ax] = r[1][ax]; return [to, c, ...r.slice(1)]; };
  o = pull(o, a); o = pull(o.reverse(), b).reverse(); return tidy(square(o));
}

const FLANGED = new Set(['gate', 'globe', 'ball', 'butterfly', 'check', 'strainer', 'cv', 'sdv', 'fe', 'blind']);
export const itemNps = (l: RLine, i: LineItem) => i.kind === 'cv' ? l.body[i.tag] ?? l.size : l.size;
export const itemLen = (l: RLine, i: LineItem) => i.kind === 'fe' ? 0.08 : i.kind === 'blind' ? 0.05 : i.kind === 'butterfly' ? 0.1 : f2f(itemNps(l, i), l.rating) / 1000;
/** Name of an item on its leg that survives a rebuild of the valves: side, kind and number */
export const itemKey = (items: LineItem[], i: LineItem) => `${i.side}:${i.kind}:${items.filter(q => q.side === i.side && q.kind === i.kind).findIndex(q => q.id === i.id)}`;
function place(l: RLine, pts: Vec3[], ends: Leg['ends'], items: LineItem[], tee: 'from' | 'to' | null, at: Record<string, number> = {}): Pick<Leg, 'placed' | 'unplaced' | 'reducers' | 'taps' | 'keys'> {
  const n = pts.length - 1, el = elbow(l.size) / 1000, spool = Math.max(0.15, l.size * 0.0254), red = redLen(l.size) / 1000, tl = teeLen(l.size) / 1000, keys: Record<string, string> = {};
  const L = pts.slice(1).map((q, i) => dist(q, pts[i])), cum = L.map((_, i) => L.slice(0, i).reduce((a, b) => a + b, 0));
  const endLen = (e: End) => e.k === 'bl' ? 0.3 : e.k === 'tee' ? tl : wnLen(e.nps) / 1000 + (e.nps < l.size ? red : 0);
  /** Straight pipe still free on each segment, measured from its start */
  const free: [number, number][][] = L.map((x, i) => [[i ? el + 0.05 : endLen(ends.from), i < n - 1 ? x - el - 0.05 : x - endLen(ends.to)]]);
  const vert = pts.slice(1).map((q, i) => Math.abs(q[2] - pts[i][2]) > 0.01), placed: Placed[] = [], unplaced: LineItem[] = [], reducers: Reducer[] = [], taps: Tap[] = [];
  const on = (s: number, c: number) => { const d = unit(pts[s], pts[s + 1]); return { at: [pts[s][0] + d[0] * c, pts[s][1] + d[1] * c, pts[s][2] + d[2] * c] as Vec3, dir: d, s: cum[s] + c, seg: s }; };
  const pumpSuction = l.toEq.type === 'pump';
  if (ends.from.k === 'noz' && ends.from.nps < l.size) reducers.push({ ...on(0, wnLen(ends.from.nps) / 1000 + red / 2), len: red, from: ends.from.nps, to: l.size, ecc: false });
  if (ends.to.k === 'noz' && ends.to.nps < l.size) reducers.push({ ...on(n - 1, L[n - 1] - wnLen(ends.to.nps) / 1000 - red / 2), len: red, from: l.size, to: ends.to.nps, ecc: pumpSuction });
  const take = (s: number, a: number, b: number) => { free[s] = free[s].flatMap(([x, y]) => b <= x || a >= y ? [[x, y]] : [[x, a], [b, y]].filter(q => q[1] > q[0] + 1e-6 || a <= x && b >= y)) as [number, number][]; };
  /** Items keep their order along the pipe: `lim` is where the last one ended, `stop` where the next hand-placed one begins */
  const lim = { from: -Infinity, to: Infinity }, half = new Map<string, number>();
  const slot = (side: 'from' | 'to', full: number, flat: boolean, stop: number): { s: number; c: number } | null => {
    const back = side === 'to', segs = [...L.keys()]; if (back) segs.reverse();
    for (const lm of Number.isFinite(stop) ? [stop, back ? -Infinity : Infinity] : [stop]) for (const pass of [0, 1]) for (const s of segs) {
      if (!pass && vert[s] && flat) continue; const w = free[s].map(([a, b]) => (back ? [Math.max(a, lm - cum[s]), Math.min(b, lim.to - cum[s])] : [Math.max(a, lim.from - cum[s]), Math.min(b, lm - cum[s])]) as [number, number]); if (back) w.reverse();
      for (const [a, b] of w) { if (b - a < full) continue; const c = back ? b - full / 2 : a + full / 2; if (back) { take(s, b - full - spool, b + 1e-9); lim.to = cum[s] + b - full; } else { take(s, a - 1e-9, a + full + spool); lim.from = cum[s] + a + full; } return { s, c }; }
    }
    return null;
  };
  /** Place set by hand; null when it does not fit there */
  const fixed = (key: string, full: number): { s: number; c: number } | null => { const v = at[key]; let s = cum.findLastIndex(c => c <= v + 1e-6); if (s < 0) s = 0; const c = v - cum[s]; if (!free[s].some(([a, b]) => c - full / 2 >= a - 1e-3 && c + full / 2 <= b + 1e-3)) return null; take(s, c - full / 2 - spool, c + full / 2 + spool); half.set(key, full / 2); return { s, c }; };
  const size = (i: LineItem) => { const nps = itemNps(l, i), rl = nps < l.size ? red : 0; return { nps, len: itemLen(l, i), rl, full: itemLen(l, i) + 2 * wnLen(nps) / 1000 + 2 * rl }; }, teeFull = 2 * tl + 0.02, /** keeps a standby tee two elbows away from a corner */ clear = Math.max(0, el - tl);
  const F = items.filter(i => i.side === 'from'), T = items.filter(i => i.side === 'to').reverse(), own = tee ? new Set(pumpItems({ ...l, items }, tee).map(i => i.id)) : null, k = own ? F.reduce((m, i, j) => own.has(i.id) ? j + 1 : m, 0) : 0;
  type Job = { side: 'from' | 'to'; key: string; item?: LineItem; got?: { s: number; c: number } | null }; const job = (side: 'from' | 'to', item?: LineItem): Job => ({ side, item, key: item ? itemKey(items, item) : 'tee' });
  const jobs: Job[] = [...F.map(i => job('from', i)), ...T.map(i => job('to', i))]; if (tee === 'from') jobs.splice(k, 0, job('from')); if (tee === 'to') jobs.push(job('to'));
  for (const j of jobs) if (j.key in at) j.got = fixed(j.key, j.item ? size(j.item).full : teeFull);
  jobs.forEach((j, n0) => {
    const sz = j.item && size(j.item), full = sz ? sz.full : teeFull, back = j.side === 'to'; if (j.item) keys[j.item.id] = j.key;
    if (j.got) { const h = half.get(j.key)!, v = cum[j.got.s] + j.got.c; if (back) lim.to = Math.min(lim.to, v - h); else lim.from = Math.max(lim.from, v + h); }
    else if (j.got === undefined) { const nx = jobs.slice(n0 + 1).find(q => q.side === j.side && q.got), stop = nx?.got ? cum[nx.got.s] + nx.got.c + (back ? 1 : -1) * half.get(nx.key)! : back ? -Infinity : Infinity; j.got = !j.item && clear > 0 && slot(j.side, full + 2 * clear, false, stop) || slot(j.side, full, j.item?.kind === 'cv', stop); }
    if (!j.got) { if (j.item) unplaced.push(j.item); return; } const p = on(j.got.s, j.got.c); if (!j.item) { taps.push({ kind: 'tee', ...p, size: l.size, dir: [0, 0, 1] }); return; }
    const { nps, len, rl } = sz!; placed.push({ item: j.item, ...p, len, nps }); if (rl) { const o = len / 2 + wnLen(nps) / 1000 + rl / 2; reducers.push({ ...on(j.got.s, j.got.c - o), len: rl, from: l.size, to: nps, ecc: false }, { ...on(j.got.s, j.got.c + o), len: rl, from: nps, to: l.size, ecc: false }); }
  });
  // Vents at high points and drains at low points, on the longest level pipe there
  for (let i = 0; i <= n;) {
    let j = i; while (j < n && Math.abs(pts[j + 1][2] - pts[i][2]) < 1e-3) j++;
    if (i > 0 && j < n) { const a = pts[i - 1][2] - pts[i][2], b = pts[j + 1][2] - pts[j][2], kind = a < 0 && b < 0 ? 'vent' as const : a > 0 && b > 0 ? 'drain' as const : null; if (kind && j > i) { const wide = (x: number) => [...free[x]].sort((a, b) => (b[1] - b[0]) - (a[1] - a[0]))[0] ?? [0, 0], s = [...Array(j - i).keys()].map(x => x + i).sort((x, y) => (wide(y)[1] - wide(y)[0]) - (wide(x)[1] - wide(x)[0]))[0], w = wide(s), c = w[1] > w[0] ? (w[0] + w[1]) / 2 : L[s] / 2; taps.push({ kind, ...on(s, c), size: Math.min(SMALL, l.size), dir: [0, 0, kind === 'vent' ? 1 : -1] }); } }
    i = j + 1;
  }
  placed.sort((a, b) => a.s - b.s); reducers.sort((a, b) => a.s - b.s); taps.sort((a, b) => a.s - b.s);
  return { placed, unplaced, reducers, taps, keys };
}

function clashCheck(eqs: REq[], spares: Piping['spares'], laid: Laid[], steel: Box[]): Clash[] {
  const out = new Map<string, Clash>(), name = (p: Laid) => p.leg === p.l.id ? p.l.tag : `${p.l.tag} (standby)`;
  const add = (a: string, b: string, at: Vec3, gap: number) => { const k = [a, b].sort().join('|'), o = out.get(k); if (!o || gap < o.gap) out.set(k, { a, b, at, gap, hard: gap < 0 }); };
  const gapBox = (a: Vec3, b: Vec3, x: Box): [number, Vec3] => { let s = 0; const at: Vec3 = [0, 0, 0]; for (const i of [0, 1, 2]) { const lo = Math.min(a[i], b[i]), hi = Math.max(a[i], b[i]), d = Math.max(0, x.min[i] - hi, lo - x.max[i]); s += d * d; at[i] = Math.min(Math.max((Math.max(lo, x.min[i]) + Math.min(hi, x.max[i])) / 2, lo), hi); } return [Math.sqrt(s), at]; };
  for (let i = 0; i < laid.length; i++) for (let j = i + 1; j < laid.length; j++) {
    const p = laid[i], q = laid[j]; if (p.leg === q.leg) continue;
    const [g, at] = gapBox(p.a, p.b, { min: [Math.min(q.a[0], q.b[0]), Math.min(q.a[1], q.b[1]), Math.min(q.a[2], q.b[2])], max: [Math.max(q.a[0], q.b[0]), Math.max(q.a[1], q.b[1]), Math.max(q.a[2], q.b[2])] });
    const gap = g - p.r - q.r; if (gap >= 0.025) continue;
    const jt = p.joints.find(x => q.joints.some(y => y.id === x.id)); if (jt && (dist(at, jt.p) < (p.r + q.r) * 2 + 0.1 || near(q, jt.p, p.a, p.b, p.r + q.r + 0.05))) continue;
    add(name(p), name(q), at, gap);
  }
  for (const p of laid) {
    const test = (id: string, tag: string, bs: Box[], shift: [number, number] = [0, 0]) => { for (const b of bs) { const [g, at] = gapBox(p.a, p.b, b), gap = g - p.r; if (gap < 0.025) { if (p.l.from.eq === id || p.l.to.eq === id) { const nz = eqs.find(e => e.id === id)!.nozzles.filter(q => q.line === p.l.id); if (nz.some(q => dist([q.pos[0] + shift[0], q.pos[1] + shift[1], q.pos[2]], at) < p.r + 0.75)) continue; } add(name(p), tag, at, gap); } } };
    for (const e of eqs) test(e.id, e.tag, e.boxes); for (const s of spares) test(s.eq.id, `${s.eq.tag}B`, s.boxes, spareOffset(s.eq)); test('', 'Pipe rack steel', steel);
  }
  return [...out.values()].sort((a, b) => a.gap - b.gap);
}

export interface MtoRow { item: string; desc: string; size: string; cls: string; qty: number; unit: string; mass: number }
const NAMES: Record<string, string> = { gate: 'Gate valve', globe: 'Globe valve', ball: 'Ball valve', butterfly: 'Butterfly valve', check: 'Check valve', strainer: 'Strainer', cv: 'Control valve', sdv: 'Shutdown valve', fe: 'Flow element', blind: 'Spectacle blind' };
/** Material for one leg. `taps` is the number of small instrument connections on it. */
export function lineBom(g: Leg, taps = 0): MtoRow[] {
  const l = g.line, c = pipeClass(l.clsCode)!, bends = g.pts.length - 2, sz = (n: number) => `NPS ${npsLabel(n)}`, el = elbow(l.size) / 1000, fit = c.fittings.split(',')[0], sw = c.fittings.split('; ')[1]?.split(' (')[0] ?? fit;
  const items = [...g.placed.map(q => ({ i: q.item, nps: q.nps })), ...g.unplaced.map(i => ({ i, nps: itemNps(l, i) }))], tee = g.taps.find(q => q.kind === 'tee'), small = g.taps.filter(q => q.kind !== 'tee');
  const fl = new Map<number, number>(), flange = (n: number, q: number) => fl.set(n, (fl.get(n) ?? 0) + q);
  for (const { i, nps } of items) if (FLANGED.has(i.kind)) flange(nps, 2);
  for (const e of [g.ends.from, g.ends.to]) if (e.k === 'noz') flange(e.nps, 1);
  const cut = Math.max(0, g.length - bends * 2 * el - items.reduce((s, q) => s + itemLen(l, q.i), 0) - [...fl].reduce((s, [n, q]) => s + q * wnLen(n) / 1000, 0) - g.reducers.reduce((s, q) => s + q.len, 0) - (tee ? 2 * teeLen(l.size) / 1000 : 0) - [g.ends.from, g.ends.to].filter(e => e.k === 'tee').length * teeLen(l.size) / 1000);
  const rows: MtoRow[] = [], add = (item: string, desc: string, size: string, qty: number, unitName: string, mass: number) => { if (qty) rows.push({ item, desc, size, cls: c.code, qty, unit: unitName, mass }); };
  add('Pipe', `${c.pipe}, Sch ${l.sch}, ${l.thk.toFixed(1)} mm wall`, sz(l.size), Math.round(cut * 10) / 10, 'm', cut * l.mass);
  add('Elbow 90 LR', `${fit}, Sch ${l.sch}`, sz(l.size), bends, 'ea', bends * l.mass * el * 1.57);
  if (tee) add('Tee, equal', `${fit}, Sch ${l.sch}`, sz(l.size), 1, 'ea', 3 * teeLen(l.size) / 1000 * l.mass);
  for (const k of new Set(g.reducers.map(q => `${q.ecc ? 'eccentric' : 'concentric'}|${Math.max(q.from, q.to)}|${Math.min(q.from, q.to)}`))) { const [t, a, b] = k.split('|'), q = g.reducers.filter(x => `${x.ecc ? 'eccentric' : 'concentric'}|${Math.max(x.from, x.to)}|${Math.min(x.from, x.to)}` === k).length; add(`Reducer, ${t}`, `${fit}, Sch ${l.sch}`, `NPS ${npsLabel(+a)} x ${npsLabel(+b)}`, q, 'ea', q * redLen(l.size) / 1000 * l.mass); }
  for (const [n, q] of [...fl].sort((a, b) => b[0] - a[0])) { add('Flange WN', c.flanges, sz(n), q, 'ea', q * flangeMass(n, l.rating)); add('Gasket', c.gasket, sz(n), q, 'ea', 0); add('Stud bolt set', c.bolting, sz(n), q, 'set', q * n * 0.6); }
  for (const k of new Set(items.map(q => `${q.i.kind}|${q.nps}`))) { const [kind, n] = [k.split('|')[0], +k.split('|')[1]], q = items.filter(x => `${x.i.kind}|${x.nps}` === k).length; add(NAMES[kind], kind === 'cv' || kind === 'sdv' || kind === 'fe' ? 'By instrument datasheet' : c.valves.split(',')[0], sz(n), q, 'ea', q * (kind === 'blind' || kind === 'fe' ? 3 : flangeMass(n, l.rating) * 4)); }
  const ol = small.length + taps, bv = `NPS ${npsLabel(l.size)} x ${npsLabel(SMALL)}`;
  add('Sockolet', `${sw.replace('ASTM A234 WPB', 'ASTM A105')}, Class 3000`, bv, ol, 'ea', ol * 0.3); add('Gate valve, small bore', 'Class 800, socket weld by threaded, vents, drains and instruments', sz(SMALL), ol, 'ea', ol * 2); add('Nipple and cap', 'Class 3000, threaded', sz(SMALL), small.length, 'set', small.length * 0.4);
  return rows;
}
/** Instruments tapped into a line, apart from flow elements and relief valves */
export const lineTaps = (p: Project, id: string) => new Set(p.instruments.filter(i => i.on.kind === 'line' && i.on.id === id && i.loc !== 'dcs' && i.loc !== 'sis' && !/^(F|PSV|TSV)/.test(i.fn)).map(i => i.loop)).size;
/** Rough flange mass, kg; for weight estimates only */
const flangeMass = (n: number, r: number) => 1.1 * (od(n) / 25.4) ** 1.55 * (r <= 150 ? 1 : r <= 300 ? 1.7 : r <= 600 ? 2.6 : 3.6);
export const legKey = (g: Leg) => g.line.id + (g.name ? '~B' : '');
export interface BomRow extends MtoRow { key: string; /** quantity from the model; null when the row was added by hand */ auto: number | null; hand: boolean; why?: string; id?: string }
/** Bill of material of one isometric with the hand changes applied. Rows set to zero stay in the list. */
export function legBom(p: Project, g: Leg): BomRow[] {
  const ed = p.iso?.[legKey(g)], rows: BomRow[] = lineBom(g, g.name ? 0 : lineTaps(p, g.line.id)).map(b => { const key = `${b.item}|${b.desc}|${b.size}`, e = ed?.bom?.find(q => q.k === key); return { ...b, key, auto: b.qty, hand: !!e, why: e?.why, ...(e && { qty: e.qty, mass: b.qty ? b.mass * e.qty / b.qty : 0 }) }; });
  for (const x of ed?.extra ?? []) rows.push({ item: x.item, desc: x.desc, size: x.size, cls: g.line.clsCode, qty: x.qty, unit: x.unit, mass: (x.mass ?? 0) * x.qty, key: `+${x.id}`, auto: null, hand: true, why: x.why, id: x.id });
  return rows;
}
export function mto(p: Project): MtoRow[] {
  const m = new Map<string, MtoRow>(), r = resolve(p), put = (b: MtoRow) => { const k = [b.item, b.desc, b.size, b.cls].join('|'), o = m.get(k); if (o) { o.qty = Math.round((o.qty + b.qty) * 10) / 10; o.mass += b.mass; } else m.set(k, { ...b }); };
  for (const run of piping(p).runs.values()) for (const g of legs(run)) legBom(p, g).filter(b => b.qty > 0).forEach(({ item, desc, size, cls, qty, unit: un, mass }) => put({ item, desc, size, cls, qty, unit: un, mass }));
  for (const t of r.equipment.filter(e => e.type === 'tee')) { const ls = r.lines.filter(q => q.to.eq === t.id || q.from.eq === t.id).sort((a, b) => b.size - a.size); if (!ls.length) continue; const run = ls[0], br = ls.at(-1)!.size, f = branchFitting(run.size, br); put({ item: f, desc: `${pipeClass(run.clsCode)!.fittings.split(',')[0]}, Sch ${run.sch}`, size: f === 'Tee, equal' ? `NPS ${npsLabel(run.size)}` : `NPS ${npsLabel(run.size)} x ${npsLabel(br)}`, cls: run.clsCode, qty: 1, unit: 'ea', mass: 3 * teeLen(run.size) / 1000 * run.mass }); }
  const ord = ['Pipe', 'Elbow 90 LR', 'Tee, equal', 'Tee, reducing', 'Weldolet', 'Sockolet', 'Reducer, concentric', 'Reducer, eccentric', 'Flange WN', 'Gasket', 'Stud bolt set'], at = (s: string) => { const i = ord.indexOf(s); return i < 0 ? 99 : i; };
  return [...m.values()].sort((a, b) => at(a.item) - at(b.item) || a.item.localeCompare(b.item) || parseFloat(a.size.slice(4)) - parseFloat(b.size.slice(4)));
}

/** Piping Component File for isometric tools (Isogen-style keywords). Lengths in mm. */
export function pcf(g: Leg, p: Project): string {
  const l = g.line, c = (v: Vec3) => v.map(x => (x * 1000).toFixed(1)).join(' '), bore = (n: number) => (n * 25.4).toFixed(1), el = elbow(l.size) / 1000, o: string[] = [], n = g.pts.length - 1;
  const mv = (a: Vec3, d: Vec3, s: number): Vec3 => [a[0] + d[0] * s, a[1] + d[1] * s, a[2] + d[2] * s], ep = (v: Vec3, size = l.size) => `    END-POINT ${c(v)} ${bore(size)}`;
  o.push('ISOGEN-FILES ISOGEN.FLS', 'UNITS-BORE MM', 'UNITS-CO-ORDS MM', 'UNITS-WEIGHT KGS', 'UNITS-BOLT-DIA MM', 'UNITS-BOLT-LENGTH MM', `PIPELINE-REFERENCE ${l.tag}${g.name ? '-SPARE' : ''}`, `    PIPING-SPEC ${l.clsCode}`, `    PROJECT-IDENTIFIER ${p.number}`, `    ATTRIBUTE1 DESIGN PRESSURE ${l.dp} BARG`, `    ATTRIBUTE2 DESIGN TEMPERATURE ${l.dt} DEGC`);
  let size = g.ends.from.k === 'noz' ? g.ends.from.nps : l.size;
  type El = { s: number; len: number; out: (a: Vec3, b: Vec3) => void };
  for (let i = 0; i < n; i++) {
    const a = g.pts[i], z = g.pts[i + 1], d = unit(a, z), len = dist(a, z), stop = i < n - 1 ? len - el : len; let s = i ? el : 0;
    const at = (q: { at: Vec3 }) => dist(a, q.at), els: El[] = [
      ...g.placed.filter(x => x.seg === i).map(q => ({ s: at(q), len: q.len, out: (u: Vec3, v: Vec3) => { const k = q.item.kind; o.push(k === 'cv' || k === 'sdv' || k === 'fe' ? 'INSTRUMENT' : k === 'blind' ? 'MISC-COMPONENT' : 'VALVE', ep(u, q.nps), ep(v, q.nps), `    CENTRE-POINT ${c(q.at)}`, `    SKEY ${({ gate: 'VTFL', globe: 'VGFL', ball: 'VBFL', butterfly: 'VYFL', check: 'CKFL', strainer: 'FIFL', cv: 'CVFL', sdv: 'CVFL', fe: 'IDFL', blind: 'BLFL' } as const)[k]}`, `    ITEM-CODE ${q.item.tag}`); } })),
      ...g.reducers.filter(x => x.seg === i).map(q => ({ s: at(q), len: q.len, out: (u: Vec3, v: Vec3) => { o.push(q.ecc ? 'REDUCER-ECCENTRIC' : 'REDUCER-CONCENTRIC', ep(u, q.from), ep(v, q.to), `    SKEY ${q.ecc ? 'REBW' : 'RCBW'}`, ...(q.ecc ? ['    FLAT-DIRECTION UP'] : []), `    ITEM-CODE RED-${l.clsCode}-${npsLabel(Math.max(q.from, q.to))}X${npsLabel(Math.min(q.from, q.to))}`); size = q.to; } })),
      ...g.taps.filter(x => x.seg === i && x.kind === 'tee').map(q => ({ s: at(q), len: 2 * teeLen(l.size) / 1000, out: (u: Vec3, v: Vec3) => { o.push('TEE', ep(u), ep(v), `    CENTRE-POINT ${c(q.at)}`, `    BRANCH1-POINT ${c(mv(q.at, q.dir, teeLen(l.size) / 1000))} ${bore(l.size)}`, '    SKEY TEBW', `    ITEM-CODE TEE-${l.clsCode}-${l.sch}`); } })),
    ].sort((x, y) => x.s - y.s);
    const pipe = (to: number) => { if (to - s > 0.001) o.push('PIPE', ep(mv(a, d, s), size), ep(mv(a, d, to), size), `    ITEM-CODE PIPE-${l.clsCode}-${l.sch}`); s = to; };
    if (!i && g.ends.from.k === 'tee') s = teeLen(l.size) / 1000;
    for (const q of els) { pipe(q.s - q.len / 2); s = q.s + q.len / 2; q.out(mv(a, d, q.s - q.len / 2), mv(a, d, s)); }
    pipe(i === n - 1 && g.ends.to.k === 'tee' ? stop - teeLen(l.size) / 1000 : stop);
    for (const q of g.taps.filter(x => x.seg === i && x.kind !== 'tee')) o.push('OLET', `    CENTRE-POINT ${c(q.at)}`, `    BRANCH1-POINT ${c(mv(q.at, q.dir, l.od / 2000 + 0.03))} ${bore(q.size)}`, '    SKEY SKSW', `    ITEM-CODE SOCKOLET-${q.kind.toUpperCase()}`);
    if (i < n - 1) o.push('ELBOW', ep(mv(z, d, -el)), ep(mv(z, unit(z, g.pts[i + 2]), el)), `    CENTRE-POINT ${c(z)}`, '    SKEY ELBW', '    ANGLE 9000', `    ITEM-CODE ELB90-${l.clsCode}-${l.sch}`);
  }
  if (g.ends.to.k === 'noz') o.push('END-CONNECTION-EQUIPMENT', `    CO-ORDS ${c(g.pts[n])}`, `    CONNECTION-REFERENCE ${g.ends.to.tag}`);
  return o.join('\r\n') + '\r\n';
}
