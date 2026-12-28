/** Hazardous area classification drawings: plan with zone extents, and vertical sections. */
import type { Project } from '../core/types';
import { isNode } from '../core/types';
import { hac, field, outline, union, GRADE_H, T_LIMIT, type Hac, type Volume, type Zone } from '../core/hac';
import { fire, type Rect } from '../core/fire';
import { bundOf } from '../core/tankfarm';
import { spareOffset } from '../core/piping';
import { resolve } from '../core/resolve';
import { sig as f } from '../core/calc';
import { Pen, frame, wrap, type Layer, type Sheet } from './ir';
import { titleBlock } from '../docs/register';
import { plotBase, plotExtents, plotScale, type PlotBox } from './layout';

type P2 = [number, number];
const LAY: Record<Zone, Layer> = { 0: 'ZONE0', 1: 'ZONE1', 2: 'ZONE2' }, TINT: Record<Zone, string> = { 0: '#f7d3d8', 1: '#fbe3c4', 2: '#dff0f2' };
/** Hatch lines clipped to the area where fn is negative. Angle +1 or -1, gap in plan units. */
function hatch(fn: (x: number, y: number) => number, b: Rect, gap: number, dir: 1 | -1, step: number): [P2, P2][] {
  const o: [P2, P2][] = [], w = b.x1 - b.x0, h = b.y1 - b.y0, g = gap * Math.SQRT2;
  for (let c = Math.ceil(-h / g) * g; c < w; c += g) { // x = x0 + c + t, y runs up or down
    let s: P2 | null = null, pv = 1, pp: P2 = [0, 0]; const t0 = Math.max(0, -c), t1 = Math.min(h, w - c), n = Math.max(2, Math.ceil((t1 - t0) / step));
    for (let i = 0; i <= n; i++) { const t = t0 + (t1 - t0) * i / n, q: P2 = [b.x0 + c + t, dir > 0 ? b.y0 + t : b.y1 - t], v = fn(...q), mix = (): P2 => { const k = pv / (pv - v); return [pp[0] + (q[0] - pp[0]) * k, pp[1] + (q[1] - pp[1]) * k]; }; if (v < 0 && !s) s = i ? mix() : q; else if (v >= 0 && s) { o.push([s, mix()]); s = null; } pv = v; pp = q; }
    if (s) o.push([s, pp]);
  }
  return o;
}
interface Map2 { X: (a: number) => number; Y: (b: number) => number; k: number }
/** Fill, hatch and outline of one zone. Marks follow the usual pattern: circles, crossed lines, single lines. */
function paint(pen: Pen, m: Map2, fn: (x: number, y: number) => number, b: Rect, z: Zone, step: number, thinLayer = false) {
  const rs = outline(fn, b, step), P = (q: P2): P2 => [m.X(q[0]), m.Y(q[1])], l = LAY[z], pos = (r: P2[]) => r.reduce((s, a, i) => { const c = r[(i + 1) % r.length]; return s + a[0] * c[1] - c[0] * a[1]; }, 0) > 0;
  if (!thinLayer) for (const s of [true, false]) for (const r of rs.filter(q => pos(q) === s)) pen.poly(r.map(P), l, { closed: true, w: 0.05, fill: s ? TINT[z] : '#ffffff' });
  const g = (thinLayer ? 9 : z === 2 ? 3.6 : 2.4) / m.k, segs = [...hatch(fn, b, g, 1, step), ...(z === 1 ? hatch(fn, b, g, -1, step) : [])];
  if (z === 0) { const s = 4 / m.k; for (let x = b.x0, i = 0; x < b.x1; x += s, i++) for (let y = b.y0 + (i % 2) * s / 2; y < b.y1; y += s) if (fn(x, y) < -0.8 / m.k) pen.circle(m.X(x), m.Y(y), 0.6, l, { w: 0.15 }); }
  else for (const [a, c] of segs) pen.line(...P(a), ...P(c), l, { w: thinLayer ? 0.1 : 0.13 });
  for (const r of rs) pen.poly(r.map(P), l, { closed: true, w: thinLayer ? 0.25 : 0.4, dash: thinLayer });
  return rs;
}
const split = (x: Hac) => ({ z0: x.volumes.filter(v => v.zone === 0), z1: x.volumes.filter(v => v.zone === 1), z2: x.volumes.filter(v => v.zone === 2 && !(v.flat && v.r)), low: x.volumes.filter(v => v.flat && v.r) });
const swatch = (pen: Pen, x: number, y: number, z: Zone, low = false) => paint(pen, { X: a => x + a, Y: b => y + b, k: 1 }, (a, b) => Math.max(-a, a - 14, -b, b - 7), { x0: -1, y0: -1, x1: 15, y1: 8 }, z, 0.5, low);
function legend(pen: Pen, x: number, y: number) { pen.text(x, y, 'LEGEND', 3, 'l', { b: true }); y += 4; for (const [z, s, low] of [[0, 'Zone 0: explosive mixture present always or for long periods', false], [1, 'Zone 1: likely now and then in normal operation', false], [2, 'Zone 2: not likely, and only for a short time', false], [2, `Zone 2 near grade only, up to ${GRADE_H} m high`, true]] as const) { swatch(pen, x, y, z, low); pen.text(x + 19, y + 4.6, s, 2.4); y += 10.5; } return y; }
const gasBox = (pen: Pen, x: number, y: number, h: Hac) => { pen.rect(x, y, 182, 15, 'EQUIP', { w: 0.4 }).text(x + 4, y + 6, `Gas group ${h.group}, temperature class ${h.tclass}`, 3.6, 'l', { b: true }).text(x + 4, y + 11.5, `Largest allowed surface temperature ${T_LIMIT[h.tclass]} degC`, 2.3); return y + 15; };

export function hacPlan(p: Project): Sheet {
  const x = hac(p), b = plotExtents(p), g = x.extent, r5 = (v: number, u: boolean) => (u ? Math.ceil : Math.floor)(v / 5) * 5, E: PlotBox = g ? { e0: Math.min(b.e0, r5(g.x0 - 2, false)), e1: Math.max(b.e1, r5(g.x1 + 2, true)), n0: Math.min(b.n0, r5(g.y0 - 2, false)), n1: Math.max(b.n1, r5(g.y1 + 2, true)) } : b;
  const den = plotScale(E, 590, 530), tb = titleBlock(p, 'HAC', 'Hazardous area classification, plan', `1:${den}`), pen = new Pen(); frame(pen, 841, 594, tb); const m = plotBase(new Pen(), p, E, den, 590, 530, { light: true }), s = split(x), step = Math.max(0.25, den / 750);
  if (g) {
    const B: Rect = { x0: g.x0 - 1, x1: g.x1 + 1, y0: g.y0 - 1, y1: g.y1 + 1 }, u2 = union(s.z2), lo = union(s.low);
    if (s.low.length) paint(pen, m, (a, c) => Math.max(lo(a, c), -u2(a, c)), B, 2, step, true);
    paint(pen, m, (a, c) => u2(a, c), B, 2, step);
  }
  const o = plotBase(pen, p, E, den, 590, 530, { light: true });
  // Tank zones sit over the tank outline
  for (const [vs, z] of [[s.z0, 0], [s.z1, 1]] as const) for (const v of vs) { const c = 'c' in v.base ? v.base : null; if (!c) continue; const R = c.R + v.r; paint(pen, m, (a, d) => field(v, a, d), { x0: c.c[0] - R - 1, x1: c.c[0] + R + 1, y0: c.c[1] - R - 1, y1: c.c[1] + R + 1 }, z, Math.min(step, 0.2)); }
  for (const h of fire(p).hazards.filter(q => q.hazard === 'flammable')) { // source numbers
    const ns = x.sources.filter(q => q.eq === h.eq.id).map(q => q.no); if (!ns.length) continue; const cx = o.X((h.rect.x0 + h.rect.x1) / 2), cy = o.Y(h.rect.y1) - 5, t = ns.length > 1 ? `${ns[0]}-${ns[ns.length - 1]}` : String(ns[0]); if (h.eq.type === 'tank') pen.text(o.X(h.eq.e), o.Y(h.eq.n) + 6, h.eq.tag, 2.2, 'c', { b: true, bg: true }); pen.circle(cx, cy, t.length > 2 ? 3.6 : 2.6, 'EQUIP', { w: 0.3, fill: '#ffffff' }).text(cx, cy + 0.8, t, 2, 'c', { b: true });
  }
  let y = gasBox(pen, 640, 22, x); y = legend(pen, 640, y + 9); y += 5; pen.text(640, y, 'SOURCES OF RELEASE', 3, 'l', { b: true }); y += 5; const c = [0, 9, 36, 84]; ['No', 'Item', 'Release', 'Extent'].forEach((t, i) => pen.text(640 + c[i], y, t, 2.1, 'l', { l: 'DIM' })); y += 1.4; pen.line(640, y, 822, y, 'FRAME', { w: 0.2 });
  const eq = x.sources.filter(q => q.eq), joints = x.sources.filter(q => !q.eq);
  for (const q of eq) { if (y > 470) { y += 4; pen.text(640, y, 'More in the source schedule', 2.1); break; } y += 4.2; const w = wrap(q.zones, 1.9, 96), v = wrap(q.what, 1.9, 46), n = Math.min(4, Math.max(w.length, v.length)); pen.text(640, y, String(q.no), 2.1, 'l', { b: true }).text(640 + c[1], y, q.tag, 2.1); for (let i = 0; i < n; i++) { if (i) y += 2.8; if (v[i]) pen.text(640 + c[2], y, v[i], 1.9); if (w[i]) pen.text(640 + c[3], y, w[i], 1.9); } }
  if (joints.length) { y += 4.2; pen.text(640, y, `${joints[0].no}-${joints[joints.length - 1].no}`, 2.1, 'l', { b: true }).text(640 + c[2], y, 'Valves and flanged joints', 1.9).text(640 + c[3], y, `Zone 2, ${f(x.r.joint)} m, or ${f(x.r.jointLight)} m for light gas`, 1.9); }
  if (!x.sources.length) { y += 6; pen.text(640, y, 'No flammable material above its limits. The unit is not classified.', 2.3); }
  y += 9; pen.text(640, Math.min(y, 505), 'NOTES', 3, 'l', { b: true }); ['Outdoor plant with natural, adequate ventilation.', 'Pits, trenches and sumps inside a zone are Zone 1.', 'Zones are seen from above. Heights are on the sections.'].forEach((t, i) => pen.text(640, Math.min(y, 505) + 4.6 + i * 3.8, `${i + 1}. ${t}`, 2.1));
  return { key: 'HAC', w: 841, h: 594, prims: pen.prims, tb, plan: o.plan };
}

/** Vertical sections looking north, through the rows of hazardous equipment */
export function hacSections(p: Project): Sheet {
  const x = hac(p), r = resolve(p), hot = fire(p).hazards.filter(q => q.hazard === 'flammable'), pri: Record<string, number> = { tank: 0, column: 1, pump: 2, compressor: 3 }, cuts: number[] = [], tb = (sc: string) => titleBlock(p, 'HACS', 'Hazardous area classification, sections', sc);
  for (const h of [...hot].sort((a, b) => (pri[a.eq.type] ?? 9) - (pri[b.eq.type] ?? 9))) if (cuts.length < 3 && !cuts.some(n => n >= h.rect.y0 - 0.5 && n <= h.rect.y1 + 0.5)) cuts.push(Math.round(h.eq.n * 10) / 10);
  cuts.sort((a, b) => b - a); const pen = new Pen(), zv = x.volumes, secs = cuts.map(n => { const vs = zv.filter(v => field(v, 'rect' in v.base ? Math.min(Math.max((v.base.rect.x0 + v.base.rect.x1) / 2, v.base.rect.x0), v.base.rect.x1) : v.base.c[0], n) < 0), xs = vs.flatMap(v => 'rect' in v.base ? [v.base.rect.x0 - v.r, v.base.rect.x1 + v.r] : [v.base.c[0] - v.base.R - v.r, v.base.c[0] + v.base.R + v.r]); return { n, vs, e0: Math.min(...xs) - 2, e1: Math.max(...xs) + 2, top: Math.max(...vs.map(v => v.z1 + v.up)) + 2 }; });
  if (!secs.length) { const t = tb('NTS'); frame(pen, 841, 594, t); pen.text(40, 60, 'No hazardous areas in this unit.', 4); return { key: 'HACS', w: 841, h: 594, prims: pen.prims, tb: t }; }
  const W = Math.max(...secs.map(s => s.e1 - s.e0)), H = secs.reduce((s, q) => s + q.top, 0), den = [50, 75, 100, 125, 150, 200, 250, 300, 400, 500, 750].find(d => W * 1000 / d <= 780 && H * 1000 / d + secs.length * 24 <= 480) ?? 1000, k = 1000 / den, t = tb(`1:${den}`); frame(pen, 841, 594, t); let y = 20;
  secs.forEach((s, i) => {
    const h = s.top * k, x0 = 30, yg = y + 10 + h, m: Map2 = { X: a => x0 + (a - s.e0) * k, Y: z => yg - z * k, k }, step = Math.max(0.12, den / 1500), B = (vs: Volume[]): Rect => ({ x0: s.e0, x1: s.e1, y0: -0.2, y1: Math.max(...vs.map(v => v.z1 + v.up)) + 0.5 }), cut = (vs: Volume[]) => { const u = union(vs); return (a: number, z: number) => Math.max(u(a, s.n, Math.max(0, z)), -z); }, L = String.fromCharCode(65 + i), g = split({ ...x, volumes: s.vs });
    if (g.low.length) { const lo = cut(g.low), hi = g.z2.length ? cut(g.z2) : () => 1; paint(pen, m, (a, z) => Math.max(lo(a, z), -hi(a, z)), B(g.low), 2, step, true); }
    if (g.z2.length) paint(pen, m, cut(g.z2), B(g.z2), 2, step);
    for (const e of r.equipment.filter(q => !isNode(q.type))) { const sets = [e.boxes]; if (e.spared) { const [dx, dy] = spareOffset(e); sets.push(e.boxes.map(b => ({ min: [b.min[0] + dx, b.min[1] + dy, b.min[2]], max: [b.max[0] + dx, b.max[1] + dy, b.max[2]] }))); } for (const bs of sets) { const on = bs.filter(b => b.min[1] - 0.6 <= s.n && b.max[1] + 0.6 >= s.n && b.max[0] > s.e0 && b.min[0] < s.e1); if (!on.length) continue; if (e.type === 'tank') { const R = e.dims.D / 2, z = e.el + e.dims.H; pen.poly([[m.X(e.e - R), m.Y(e.el)], [m.X(e.e - R), m.Y(z)], [m.X(e.e), m.Y(z + (e.dims.roof === 2 ? 0 : e.dims.rh))], [m.X(e.e + R), m.Y(z)], [m.X(e.e + R), m.Y(e.el)]], 'EQUIP', { closed: true, w: 0.4, fill: g.z0.some(v => 'c' in v.base && v.base.c[0] === e.e && v.base.c[1] === e.n) ? TINT[0] : '#ffffff' }); if (e.dims.roof) { const zd = e.el + e.dims.H * 0.6; pen.rect(m.X(e.e - R), m.Y(zd + 0.5), 2 * R * k, 0.5 * k, 'EQUIP', { w: 0.3, fill: '#c9d0d6' }); } const b = bundOf(p, e.id)!; for (const q of [b.rect.x0, b.rect.x1]) pen.rect(m.X(q) - 0.5, m.Y(b.wall), 1, b.wall * k, 'STRUCT', { fill: '#7a6a55' }); } else for (const b of on) pen.rect(m.X(b.min[0]), m.Y(b.max[2]), (b.max[0] - b.min[0]) * k, (b.max[2] - b.min[2]) * k, 'EQUIP', { w: 0.4, fill: '#eef1f3' }); } const own = e.boxes.filter(b => b.min[1] - 0.6 <= s.n && b.max[1] + 0.6 >= s.n && b.max[0] > s.e0 && b.min[0] < s.e1); if (own.length) pen.text(m.X(e.e), m.Y(0) + 4.2, e.fullTag, 2.3, 'c', { b: true, bg: true }); }
    for (const [vs, z] of [[g.z0, 0], [g.z1, 1]] as const) for (const v of vs) paint(pen, m, cut([v]), { x0: s.e0, x1: s.e1, y0: -0.2, y1: v.z1 + v.up + 0.5 }, z, Math.min(step, 0.15));
    pen.line(m.X(s.e0), m.Y(0), m.X(s.e1), m.Y(0), 'EQUIP', { w: 0.7 }).text(m.X(s.e1) + 3, m.Y(0) + 0.8, 'Grade', 2.2, 'l', { l: 'DIM' });
    for (const q of new Set(s.vs.map(v => x.sources[v.src - 1]).filter(q => q.eq))) { const h2 = hot.find(w => w.eq.id === q.eq)!; if (h2.rect.y0 - 0.6 > s.n || h2.rect.y1 + 0.6 < s.n) pen.text(m.X((h2.rect.x0 + h2.rect.x1) / 2), m.Y(0) + 4.2, `${q.tag} (${h2.rect.y0 > s.n ? 'behind' : 'in front'})`, 2.1, 'c', { l: 'DIM', bg: true }); }
    for (let z = 5; z < s.top; z += 5) pen.line(m.X(s.e0) - 2, m.Y(z), m.X(s.e0), m.Y(z), 'DIM').text(m.X(s.e0) - 3, m.Y(z) + 0.8, `+${z}`, 2, 'r', { l: 'DIM' });
    pen.text(x0, y + 5, `SECTION ${L}-${L} at N ${s.n.toFixed(1)}, looking north`, 3.2, 'l', { b: true }); y += h + 24;
  });
  legend(pen, 30, 508); gasBox(pen, 250, 506, x); return { key: 'HACS', w: 841, h: 594, prims: pen.prims, tb: t };
}
