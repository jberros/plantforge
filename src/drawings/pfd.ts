import type { Project, Vec3 } from '../core/types';
import { isNode } from '../core/types';
import { CATALOG, portAt, type Box, filterKind } from '../core/catalog';
import { resolve, rhoOf } from '../core/resolve';
import { fluid } from '../core/data';
import { sig } from '../core/calc';
import { route } from '../core/router';
import { Pen, frame, wrap, type Sheet } from './ir';
import { drawEquipment, drawItem } from './symbols';
import { titleBlock } from '../docs/register';

const D2: Record<string, Vec3> = { L: [-1, 0, 0], R: [1, 0, 0], U: [0, -1, 0], D: [0, 1, 0] };
export type Path2 = [number, number][];

/** Orthogonal line paths on the PFD, in sheet mm. */
export function pfdRoutes(p: Project): Map<string, Path2> {
  const eq = new Map(p.equipment.map(e => [e.id, e])), rq = resolve(p).eq, M = 5;
  const boxes: Box[] = p.equipment.filter(e => e.type !== 'tee').map(e => { const c = CATALOG[e.type]; return { min: [e.x - c.w / 2 - M, e.y - c.h / 2 - M, -1], max: [e.x + c.w / 2 + M, e.y + c.h / 2 + M, 1] }; });
  const xs = p.equipment.flatMap(e => { const c = CATALOG[e.type]; return [e.x - c.w / 2 - 12, e.x + c.w / 2 + 12]; });
  const ys = p.equipment.flatMap(e => { const c = CATALOG[e.type]; return [e.y - c.h / 2 - 12, e.y + c.h / 2 + 12]; });
  const segs: [number, number, number, number][] = [], out = new Map<string, Path2>();
  const conflict = (a: Vec3, b: Vec3) => {
    let c = 0; const h = a[1] === b[1], lo = h ? Math.min(a[0], b[0]) : Math.min(a[1], b[1]), hi = h ? Math.max(a[0], b[0]) : Math.max(a[1], b[1]), k = h ? a[1] : a[0];
    for (const s of segs) {
      const sh = s[1] === s[3], sl = sh ? Math.min(s[0], s[2]) : Math.min(s[1], s[3]), su = sh ? Math.max(s[0], s[2]) : Math.max(s[1], s[3]), sk = sh ? s[1] : s[0];
      if (sh === h) { if (Math.abs(sk - k) < 3.5 && Math.min(hi, su) - Math.max(lo, sl) > 0.01) c += 60 + Math.min(hi, su) - Math.max(lo, sl); }
      else if (sk > lo + 0.01 && sk <= hi + 0.01 && k > sl && k < su) c += 14;
    }
    return c;
  };
  const ordered = [...p.lines].sort((a, b) => +fluid(a.fluid).utility - +fluid(b.fluid).utility || a.no - b.no);
  for (const l of ordered) {
    const a = eq.get(l.from.eq), b = eq.get(l.to.eq); if (!a || !b) continue;
    const pa = portAt(rq.get(a.id)!, l.from.port), pb = portAt(rq.get(b.id)!, l.to.port), da = D2[pa.dir], db = D2[pb.dir];
    const s = (t: string) => t === 'tee' ? 3 : M;
    const A: Vec3 = [a.x + pa.x, a.y + pa.y, 0], B: Vec3 = [b.x + pb.x, b.y + pb.y, 0];
    const A1: Vec3 = [A[0] + da[0] * s(a.type), A[1] + da[1] * s(a.type), 0], B1: Vec3 = [B[0] + db[0] * s(b.type), B[1] + db[1] * s(b.type), 0];
    const r = route(A1, da, B1, db, boxes, { lanes: [xs, ys, [0]], bend: 9, conflict }) ?? [A1, [A1[0], B1[1], 0], B1];
    const pts: Path2 = [[A[0], A[1]], ...r.map(q => [q[0], q[1]] as [number, number]), [B[0], B[1]]].filter((q, i, z) => !i || Math.hypot(q[0] - z[i - 1][0], q[1] - z[i - 1][1]) > 0.01) as Path2;
    for (let i = 1; i < pts.length; i++) segs.push([...pts[i - 1], ...pts[i]]);
    out.set(l.id, pts);
  }
  return out;
}
/** Longest-segment midpoint */
export function labelPoint(p: Path2, prefer = 0.5) {
  let best = 0, k = 1; for (let i = 1; i < p.length; i++) { const d = Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]); if (d > best) { best = d; k = i; } }
  return { x: p[k - 1][0] + (p[k][0] - p[k - 1][0]) * prefer, y: p[k - 1][1] + (p[k][1] - p[k - 1][1]) * prefer, h: Math.abs(p[k][1] - p[k - 1][1]) < 0.01, len: best };
}

export function pfd(p: Project, routes = pfdRoutes(p)): Sheet {
  const r = resolve(p), pen = new Pen(), w = 841, h = 594;
  frame(pen, w, h, titleBlock(p, 'PFD', 'Process flow diagram'));
  for (const l of p.lines) {
    const pts = routes.get(l.id); if (!pts) continue; const ly = fluid(l.fluid).utility ? 'UTILITY' : 'PROCESS';
    pen.poly(pts, ly); const n = pts.length, a = pts[n - 2], b = pts[n - 1];
    if (r.eq.get(l.to.eq)?.type !== 'tee') pen.arrow(b[0], b[1], b[0] - a[0], b[1] - a[1], 3.4, ly);
  }
  for (const l of p.lines) {
    const pts = routes.get(l.id); if (!pts) continue; const m = labelPoint(pts, 0.5);
    pen.poly([[m.x, m.y - 4.6], [m.x + 4.6, m.y], [m.x, m.y + 4.6], [m.x - 4.6, m.y]], 'INSTR', { closed: true, fill: '#ffffff', w: 0.3 }).text(m.x, m.y + 1.1, String(l.no), 2.8, 'c', { b: true });
    const cv = l.items.find(i => i.kind === 'cv');
    if (cv && m.len > 26) { const q = labelPoint(pts, 0.5 + 9.5 / m.len * (m.h || pts[pts.length - 1][1] > pts[0][1] ? 1 : -1)); drawItem(pen, cv, q.x, q.y, { v: !q.h, k: 0.75 }); }
  }
  for (const e of p.equipment) {
    const q = pen.at(e.x, e.y), c = CATALOG[e.type];
    drawEquipment(q, e.type, e.tag, r.eq.get(e.id)!.dims.roof, filterKind(e));
    if (e.type === 'bl_in' || e.type === 'bl_out') q.text(0, 10.5, e.service, 2.2, 'c', { bg: true });
    else if (e.type === 'column') q.text(-c.w / 2 - 3, -c.h / 2 + 10, e.tag, 3.4, 'r', { b: true, bg: true });
    else if (e.type === 'vessel_v') q.text(c.w / 2 + 2, 12, e.tag, 3.4, 'l', { b: true, bg: true });
    else if (e.type !== 'tee') q.text(0, c.h / 2 + (e.type === 'pump' ? 8 : e.type === 'compressor' ? 13.5 : e.type === 'reactor' ? 12 : e.type === 'vessel_h' ? -c.h / 2 - 4 : 6), r.eq.get(e.id)!.fullTag, 3.4, 'c', { b: true, bg: true });
  }
  // Equipment data across the top
  const list = r.equipment.filter(e => !isNode(e.type)), cw = Math.min(90, 806 / Math.max(1, list.length));
  list.forEach((e, i) => {
    const x = 18 + i * cw; pen.text(x, 17, e.fullTag, 3.2, 'l', { b: true });
    const rows = [...wrap(e.service, 2.4, cw - 4).slice(0, 2), ...e.summary.map(s => s[1])];
    rows.forEach((s, k) => pen.text(x, 21.6 + k * 3.9, s, 2.4));
  });
  streamTable(pen, p, 16, 0);
  return { key: 'PFD', w, h, prims: pen.prims, tb: titleBlock(p, 'PFD', 'Process flow diagram') };
}

export function streamRows(p: Project): { head: string[]; rows: [string, string, ...string[]][]; comps: string[] } {
  const ls = [...p.lines].sort((a, b) => a.no - b.no), comps = [...new Set(ls.flatMap(l => Object.keys(l.stream.comp)))];
  const s = (f: (l: (typeof ls)[number]) => string) => ls.map(f);
  return {
    comps, head: ['Stream', '', ...ls.map(l => String(l.no))],
    rows: [
      ['Fluid', '', ...s(l => l.fluid)], ['Phase', '', ...s(l => ({ L: 'Liquid', V: 'Vapour', M: 'Mixed' })[l.stream.phase])],
      ['Mass flow', 'kg/h', ...s(l => sig(l.stream.flow, 4))], ['Temperature', 'degC', ...s(l => sig(l.stream.t))], ['Pressure', 'barg', ...s(l => sig(l.stream.p))],
      ['Density', 'kg/m3', ...s(l => sig(rhoOf(l.stream)))], ['Volume flow', 'm3/h', ...s(l => sig(l.stream.flow / rhoOf(l.stream)))], ['Viscosity', 'cP', ...s(l => sig(l.stream.mu))], ['Vapour MW', 'kg/kmol', ...s(l => l.stream.mw ? sig(l.stream.mw) : '-')],
      ...comps.map(c => [c, 'kg/h', ...s(l => l.stream.comp[c] ? sig(l.stream.comp[c], 4) : '-')] as [string, string, ...string[]]),
    ],
  };
}
function streamTable(pen: Pen, p: Project, x: number, _y: number) {
  const { head, rows } = streamRows(p), n = head.length - 2; if (!n) return;
  const cw = Math.min(28, 570 / n), lh = Math.min(4.8, 72 / (rows.length + 1)), th = Math.min(2.3, cw / 7.5, lh * 0.52), W = 52 + n * cw, y = 584 - 5 - lh * (rows.length + 1);
  pen.rect(x, y, W, lh * (rows.length + 1), 'FRAME', { w: 0.35, fill: '#ffffff' });
  [head, ...rows].forEach((r, i) => {
    const yy = y + (i + 0.68) * lh; if (i) pen.line(x, y + i * lh, x + W, y + i * lh, 'GRID');
    pen.text(x + 1.5, yy, r[0], Math.max(th, 2), 'l', { b: !i }).text(x + 50.5, yy, r[1], Math.max(th, 1.8), 'r', { l: 'DIM' });
    r.slice(2).forEach((c, k) => pen.text(x + 52 + (k + 1) * cw - 1.5, yy, c, th, 'r', { b: !i }));
  });
  for (let k = 0; k < n; k++) pen.line(x + 52 + k * cw, y, x + 52 + k * cw, y + lh * (rows.length + 1), 'GRID');
}
