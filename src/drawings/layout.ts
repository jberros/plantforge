/** Plot plan drawn to scale from plant coordinates. */
import type { Project, Vec3 } from '../core/types';
import { isNode } from '../core/types';
import { resolve } from '../core/resolve';
import { legs, piping, spareOffset } from '../core/piping';
import { fluid } from '../core/data';
import { DAM, bunds } from '../core/tankfarm';
import { sig } from '../core/calc';
import { rule } from '../core/ruleset';
import { Pen, frame, textW, type Sheet } from './ir';
import { titleBlock } from '../docs/register';

export function plotExtents(p: Project) {
  const r = resolve(p), b = r.equipment.flatMap(e => e.boxes), pts = r.equipment.filter(e => isNode(e.type));
  const bs = bunds(p).map(q => q.rect), xs = [p.rack.e0, p.rack.e1, ...bs.flatMap(q => [q.x0, q.x1]), ...b.flatMap(q => [q.min[0], q.max[0]]), ...pts.map(e => e.e)], ys = [p.rack.n - 6, p.rack.n + 6, ...bs.flatMap(q => [q.y0, q.y1]), ...b.flatMap(q => [q.min[1], q.max[1]]), ...pts.map(e => e.n)];
  const f = (v: number) => Math.floor((v - 4) / 5) * 5, c = (v: number) => Math.ceil((v + 4) / 5) * 5;
  return { e0: f(Math.min(...xs)), e1: c(Math.max(...xs)), n0: f(Math.min(...ys)), n1: c(Math.max(...ys)) };
}

export interface PlotBox { e0: number; e1: number; n0: number; n1: number }
export const SCALES = [50, 75, 100, 125, 150, 200, 250, 300, 400, 500, 750, 1000];
export function plotScale(x: PlotBox, w: number, h: number) { return SCALES.find(s => (x.e1 - x.e0) * 1000 / s <= w && (x.n1 - x.n0) * 1000 / s <= h) ?? 2000; }
/** Grid, pipe rack, equipment and north arrow. `light` draws them as a background for other information. */
export function plotBase(pen: Pen, p: Project, x: PlotBox, den: number, availW: number, availH: number, o: { pipes?: boolean; light?: boolean } = {}) {
  const r = resolve(p), pw = x.e1 - x.e0, ph = x.n1 - x.n0, k = 1000 / den, L = o.light, step = k > 5 ? 5 : 10;
  const ox = 28 + (availW - pw * k) / 2, oy = 28 + (availH - ph * k) / 2, X = (e: number) => ox + (e - x.e0) * k, Y = (n: number) => oy + (x.n1 - n) * k;
  for (let e = Math.ceil(x.e0 / step) * step; e <= x.e1; e += step) { pen.line(X(e), Y(x.n0), X(e), Y(x.n1), 'GRID'); if (e % 10 === 0) pen.text(X(e), Y(x.n0) + 5, `E ${e}`, 2.4, 'c', { l: 'DIM' }); }
  for (let n = Math.ceil(x.n0 / step) * step; n <= x.n1; n += step) { pen.line(X(x.e0), Y(n), X(x.e1), Y(n), 'GRID'); if (n % 10 === 0) pen.text(X(x.e0) - 2, Y(n) + 1, `N ${n}`, 2.4, 'r', { l: 'DIM' }); }
  pen.rect(X(x.e0), Y(x.n1), pw * k, ph * k, 'FRAME', { w: 0.5, dash: true }); if (!L) pen.text(X(x.e0) + 2, Y(x.n1) + 4.5, 'BATTERY LIMIT', 2.6, 'l', { l: 'DIM' });
  // Pipe rack
  const rk = p.rack, hw = rk.width / 2; pen.rect(X(rk.e0), Y(rk.n + hw), (rk.e1 - rk.e0) * k, rk.width * k, 'STRUCT', { w: 0.4 });
  for (let e = rk.e0; e <= rk.e1 + 0.01; e += 6) { pen.line(X(e), Y(rk.n - hw), X(e), Y(rk.n + hw), 'STRUCT', { w: 0.2 }); for (const s of [-1, 1]) pen.rect(X(e) - 1, Y(rk.n + s * hw) - 1, 2, 2, 'STRUCT', { fill: '#7a6a55' }); }
  if (o.pipes) for (const q of [...piping(p).runs.values()].flatMap(legs)) pen.poly(q.pts.map(v => [X(v[0]), Y(v[1])]), fluid(q.line.fluid).utility ? 'UTILITY' : 'PROCESS', { w: 0.28 });
  if (L) pen.text(X((rk.e0 + rk.e1) / 2), Y(rk.n) + 0.9, 'PIPE RACK', 2.2, 'c', { l: 'STRUCT', bg: true }); else pen.text(X((rk.e0 + rk.e1) / 2), Y(rk.n - hw) + 4.5, `PIPE RACK, ${rk.width} m WIDE, EL +${rk.el.toFixed(1)}`, 2.6, 'c', { l: 'STRUCT', bg: true });
  for (const b of bunds(p)) { const q = b.rect; pen.rect(X(q.x0), Y(q.y1), (q.x1 - q.x0) * k, (q.y1 - q.y0) * k, 'STRUCT', { w: L ? 0.25 : 0.5 }); if (!L) pen.text(X(q.x0) + 1.5, Y(q.y1) + 3.6, `BUND, WALL ${sig(b.wall)} m`, 2, 'l', { l: 'STRUCT', bg: true }); }
  for (const e of r.equipment) {
    const cx = X(e.e), cy = Y(e.n);
    if (e.type === 'tee' || L && isNode(e.type)) continue;
    if (isNode(e.type)) { pen.poly([[cx, cy - 1.6], [cx + 1.6, cy], [cx, cy + 1.6], [cx - 1.6, cy]], 'INSTR', { closed: true, fill: '#ffffff' }); const left = e.e < (x.e0 + x.e1) / 2; pen.text(cx + (left ? -3 : 3), cy + 0.9, e.tag, 2, left ? 'r' : 'l', { bg: true }); continue; }
    const all = [e.boxes]; if (e.spared) { const [dx, dy] = spareOffset(e); all.push(e.boxes.map(b => ({ min: [b.min[0] + dx, b.min[1] + dy, b.min[2]] as Vec3, max: [b.max[0] + dx, b.max[1] + dy, b.max[2]] as Vec3 }))); }
    const st = { fill: L ? '#eef1f3' : '#ffffff', ...(L && { w: 0.3 }) };
    all.forEach((bs, i) => {
      const lo = [Math.min(...bs.map(b => b.min[0])), Math.min(...bs.map(b => b.min[1]))], hi = [Math.max(...bs.map(b => b.max[0])), Math.max(...bs.map(b => b.max[1]))], mx = X((lo[0] + hi[0]) / 2), my = Y((lo[1] + hi[1]) / 2);
      const round = ['vessel_v', 'column', 'tank', 'reactor', 'filter'].includes(e.type);
      if (round) pen.circle(mx, my, e.dims.D / 2 * k, 'EQUIP', st); else pen.rect(X(lo[0]), Y(hi[1]), (hi[0] - lo[0]) * k, (hi[1] - lo[1]) * k, 'EQUIP', st);
      if (!L) pen.line(mx - 2, my, mx + 2, my, 'DIM').line(mx, my - 2, mx, my + 2, 'DIM');
      if (e.type === 'tank' && e.dims.roof) { pen.circle(mx, my, (e.dims.D / 2 - DAM) * k, 'EQUIP', { w: 0.18, dash: e.dims.roof === 1 }); }
      if (L && i) return; const tag = L ? e.fullTag : e.spared ? (i ? 'B' : `${e.tag}A`) : e.tag, half = round ? e.dims.D / 2 * k : (hi[1] - lo[1]) * k / 2, th = L ? 2 : 3, fits = textW(tag, th) < (hi[0] - lo[0]) * k - 2;
      pen.text(mx, fits ? my + (L ? 0.8 : 6) : my + half + (L ? 3 : 4.4), tag, th, 'c', { b: true, bg: true });
    });
  }
  // North arrow
  const nx = X(x.e1) - 12, ny = Y(x.n1) + 18, a = p.basis.northDeg * Math.PI / 180, rot = (u: number, v: number): [number, number] => [nx + u * Math.cos(a) - v * Math.sin(a), ny + u * Math.sin(a) + v * Math.cos(a)];
  pen.circle(nx, ny, 7, 'DIM').poly([rot(0, -9), rot(-3, 5), rot(0, 2)], 'EQUIP', { closed: true, w: 0.25 }).poly([rot(0, -9), rot(3, 5), rot(0, 2)], 'EQUIP', { closed: true, w: 0.25, fill: '#111111' }).text(...rot(0, -11), 'N', 3.4, 'c', { b: true });
  return { X, Y, k, plan: { ox, oy, k, e0: x.e0, n1: x.n1 } };
}

export function plotPlan(p: Project, showPipes = true): Sheet {
  const r = resolve(p), W = 841, H = 594, x = plotExtents(p), den = plotScale(x, 590, 530), tb = titleBlock(p, 'PLOT', 'Plot plan and equipment layout', `1:${den}`), pen = new Pen(); frame(pen, W, H, tb);
  plotBase(pen, p, x, den, 590, 530, { pipes: showPipes });
  // Coordinate table
  const list = r.equipment.filter(e => !isNode(e.type)), tx = 640, col = [0, 26, 104, 124, 144, 164]; let ty = 24;
  pen.text(tx, ty, 'EQUIPMENT COORDINATES (m)', 3, 'l', { b: true }); ty += 6; ['Tag', 'Service', 'East', 'North', 'Base EL'].forEach((s, i) => pen.text(tx + col[i], ty, s, 2.3, 'l', { l: 'DIM' })); ty += 1.5; pen.line(tx, ty, tx + 182, ty, 'FRAME', { w: 0.2 });
  for (const e of list) { ty += 5.2; pen.text(tx, ty, e.fullTag, 2.5, 'l', { b: true }).text(tx + col[1], ty, e.service.slice(0, 40), 2.2); [e.e, e.n, e.el].forEach((v, i) => pen.text(tx + col[2 + i], ty, v.toFixed(2), 2.3)); }
  ty += 10; pen.text(tx, ty, 'NOTES', 3, 'l', { b: true });
  ['1. Dimensions and coordinates in metres. Grade is EL 0.00.', '2. Coordinates are to the equipment centre.', `3. Spacing is checked for ${sig(rule(p, 'lay.access'))} m access and between tanks. Check it`, '    for fire and explosion hazards against project criteria.'].forEach(s => { ty += 4.6; pen.text(tx, ty, s, 2.3); });
  return { key: 'PLOT', w: W, h: H, prims: pen.prims, tb };
}
