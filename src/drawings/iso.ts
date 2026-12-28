/** Piping isometric for one line, not to scale, with dimensions, components and bill of material. */
import type { Project, Vec3 } from '../core/types';
import { isNode } from '../core/types';
import { resolve } from '../core/resolve';
import { piping, legBom, itemLen, legs, type Leg } from '../core/piping';
import { dist, unit } from '../core/router';
import { fluid, npsLabel } from '../core/data';
import { sig } from '../core/calc';
import { Pen, frame, wrap, type Hit, type Sheet } from './ir';
import { titleBlock } from '../docs/register';

const C30 = Math.cos(Math.PI / 6), S30 = 0.5;
/** East runs down-right, north runs up-right, elevation runs up. */
const P = (v: Vec3): [number, number] => [(v[0] + v[1]) * C30, (v[0] - v[1]) * S30 - v[2]];
const mm = (m: number) => String(Math.round(m * 1000));

/** Pipe leg by key: the line id, or the line id with ~B for the branch to the standby pump */
export function legByKey(p: Project, key: string): Leg | undefined { const [id, b] = key.split('~'), r = piping(p).runs.get(id); return r && (b ? r.spare : r); }
export const isoKeys = (p: Project) => [...piping(p).runs.values()].sort((a, b) => a.line.no - b.line.no).flatMap(r => legs(r).map(g => ({ key: `${r.line.id}${g.name ? '~B' : ''}`, leg: g })));

export function isometric(p: Project, id: string): Sheet {
  const run = legByKey(p, id)!, l = resolve(p).line.get(id.split('~')[0])!, W = 420, H = 297, pen = new Pen(), hits: Hit[] = [], tb = titleBlock(p, `ISO:${id}`, `Piping isometric, ${l.tag}${run.name ? ', branch to standby pump' : ''}`);
  type El = { s: number; seg: number } & ({ t: 'item'; q: Leg['placed'][number] } | { t: 'red'; q: Leg['reducers'][number] } | { t: 'tap'; q: Leg['taps'][number] });
  const all: El[] = [...run.placed.map(q => ({ t: 'item' as const, q, s: q.s, seg: q.seg })), ...run.reducers.map(q => ({ t: 'red' as const, q, s: q.s, seg: q.seg })), ...run.taps.map(q => ({ t: 'tap' as const, q, s: q.s, seg: q.seg }))].sort((a, b) => a.s - b.s);
  frame(pen, W, H, tb, true);
  // Compress lengths so that short and long legs are both readable
  const n = run.pts.length - 1, L = run.pts.slice(1).map((q, i) => dist(q, run.pts[i])), cnt = run.pts.slice(1).map((_, i) => all.filter(q => q.seg === i).reduce((s, q) => s + (q.t === 'item' ? 1 : 0.55), 0));
  const len = L.map((x, i) => Math.max(1.4 + cnt[i] * 1.7, Math.min(9, 1.6 * Math.sqrt(x)) + cnt[i] * 0.5));
  const v: Vec3[] = [[0, 0, 0]]; for (let i = 0; i < n; i++) { const d = unit(run.pts[i], run.pts[i + 1]); v.push([v[i][0] + d[0] * len[i], v[i][1] + d[1] * len[i], v[i][2] + d[2] * len[i]]); }
  const q = v.map(P), minX = Math.min(...q.map(a => a[0])), maxX = Math.max(...q.map(a => a[0])), minY = Math.min(...q.map(a => a[1])), maxY = Math.max(...q.map(a => a[1]));
  const ax = 24, ay = 30, aw = 232, ah = 225, k = Math.min(13, aw / Math.max(1, maxX - minX + 2), ah / Math.max(1, maxY - minY + 2.5)), ox = ax + (aw - (maxX - minX) * k) / 2 - minX * k, oy = ay + (ah - (maxY - minY) * k) / 2 - minY * k;
  const S = (a: Vec3): [number, number] => { const b = P(a); return [ox + b[0] * k, oy + b[1] * k]; };
  const ly = fluid(l.fluid).utility ? 'UTILITY' as const : 'PROCESS' as const;
  let weld = 0; const wel = (at: [number, number]) => { weld++; pen.circle(at[0], at[1], 0.75, 'INSTR', { fill: '#111111' }); };
  for (let i = 0; i < n; i++) {
    const a = S(v[i]), b = S(v[i + 1]), dx = b[0] - a[0], dy = b[1] - a[1], D = Math.hypot(dx, dy), u: [number, number] = [dx / D, dy / D], items = all.filter(x => x.seg === i);
    const vert = Math.abs(run.pts[i + 1][2] - run.pts[i][2]) > 0.001;
    pen.line(...a, ...b, ly, { w: 0.7 });
    // Dimension line offset to the side
    // Below the pipe when a vertical pipe with components stands above it
    const above = (j: number, z: number) => j >= 0 && j < n && run.pts[z][2] > run.pts[i][2] + 0.01 && all.some(x => x.seg === j), flip = !vert && (above(i - 1, i - 1) || above(i + 1, i + 2)) ? -1 : 1;
    const nrm: [number, number] = vert ? [-1, 0] : u[0] * u[1] > 0 ? [S30 * flip, -C30 * flip] : [-S30 * flip, -C30 * flip], off = flip < 0 ? 12 : 9, da: [number, number] = [a[0] + nrm[0] * off, a[1] + nrm[1] * off], db: [number, number] = [b[0] + nrm[0] * off, b[1] + nrm[1] * off];
    pen.line(...da, ...db, 'DIM').line(a[0] + nrm[0] * 2, a[1] + nrm[1] * 2, da[0] + nrm[0], da[1] + nrm[1], 'DIM').line(b[0] + nrm[0] * 2, b[1] + nrm[1] * 2, db[0] + nrm[0], db[1] + nrm[1], 'DIM');
    pen.arrow(...da, -dx, -dy, 2, 'DIM').arrow(...db, dx, dy, 2, 'DIM');
    const ang = vert ? -90 : Math.atan2(dy, dx) * 180 / Math.PI, up = ang > 90 ? ang - 180 : ang < -90 ? ang + 180 : ang; pen.text((da[0] + db[0]) / 2 + (vert ? -0.9 : 0), (da[1] + db[1]) / 2 - (vert ? 0 : 0.9), mm(L[i]), 2, 'c', { rot: vert ? -90 : up, bg: true, l: 'DIM' }); hits.push({ k: 'seg', id: String(i), x: (da[0] + db[0]) / 2, y: (da[1] + db[1]) / 2, r: 6 });
    // Components
    const wt = items.map(x => x.t === 'item' ? 1 : 0.6), sum = wt.reduce((x, y) => x + y, 0) + 1;
    items.forEach((el, j) => {
      const f = (0.5 + wt.slice(0, j).reduce((x, y) => x + y, 0) + wt[j] / 2) / sum, c: [number, number] = [a[0] + dx * f, a[1] + dy * f], px: [number, number] = vert ? [C30, S30] : [0, 1], hv = 1.9;
      const pt = (s: number, t: number): [number, number] => [c[0] + u[0] * s + px[0] * t, c[1] + u[1] * s + px[1] * t], W1 = '#ffffff';
      if (el.t === 'red') { const up = el.q.to > el.q.from, a1 = up ? 0.9 : 1.9, b1 = up ? 1.9 : 0.9; pen.poly([pt(-2, -a1), pt(-2, a1), pt(2, b1), pt(2, -b1)], 'EQUIP', { closed: true, w: 0.35, fill: W1 }); wel(pt(-2.6, 0)); wel(pt(2.6, 0)); const s = `${npsLabel(Math.max(el.q.from, el.q.to))}x${npsLabel(Math.min(el.q.from, el.q.to))}${el.q.ecc ? ' ECC, FLAT UP' : ''}`; pen.text(c[0] + (vert ? -4 : 0), c[1] + (vert ? 0.6 : -3.2), s, 1.6, vert ? 'r' : 'c', { bg: true }); return; }
      if (el.t === 'tap') { if (el.q.kind === 'tee') hits.push({ k: 'item', id: 'tee', line: id, tag: 'Tee to standby pump', x: c[0], y: c[1], r: 4 }); const v3 = el.q.dir, g0 = P([v3[0] * 5, v3[1] * 5, v3[2] * 5]), e: [number, number] = [c[0] + g0[0], c[1] + g0[1]]; pen.line(...c, ...e, ly, { w: el.q.kind === 'tee' ? 0.7 : 0.35 }).circle(...c, 0.75, 'INSTR', { fill: '#111111' }); if (el.q.kind === 'tee') { weld += 3; pen.text(e[0] + 1.5, e[1] + 1, 'TEE, STANDBY PUMP', 1.6, 'l', { bg: true }); } else pen.poly([[e[0] - 1.2, e[1] - 0.9], [e[0] - 1.2, e[1] + 0.9], [e[0] + 1.2, e[1] - 0.9], [e[0] + 1.2, e[1] + 0.9]], 'EQUIP', { closed: true, w: 0.25, fill: W1 }).text(e[0], e[1] + (el.q.kind === 'vent' ? -2 : 3.6), `${el.q.kind.toUpperCase()} ${npsLabel(el.q.size)}`, 1.6, 'c', { bg: true }); return; }
      const it = el.q, kd = it.item.kind; hits.push({ k: 'item', id: run.keys[it.item.id], line: id, tag: it.item.tag, x: c[0], y: c[1], r: 5 });
      for (const s of [-1, 1]) { pen.line(...pt(s * 3.1, -hv), ...pt(s * 3.1, hv), 'EQUIP', { w: 0.35 }).line(...pt(s * 3.8, -hv), ...pt(s * 3.8, hv), 'EQUIP', { w: 0.35 }); wel(pt(s * 5.2, 0)); }
      if (kd === 'fe' || kd === 'blind') pen.poly([pt(-1, -hv), pt(1, -hv), pt(1, hv), pt(-1, hv)], 'EQUIP', { closed: true, w: 0.3, fill: W1 });
      else { pen.poly([pt(-3, -hv), pt(-3, hv), pt(3, -hv), pt(3, hv)], 'EQUIP', { closed: true, w: 0.35, fill: W1 }); if (kd === 'check') pen.line(...pt(-3, -hv), ...pt(3, hv), 'EQUIP', { w: 0.7 }); if (kd === 'gate' || kd === 'cv' || kd === 'sdv' || kd === 'globe') { const g: [number, number] = vert ? [C30 * 4.4, -S30 * 4.4] : [0, -4.4]; pen.line(...c, c[0] + g[0], c[1] + g[1], 'EQUIP', { w: 0.3 }); if (kd !== 'gate') pen.circle(c[0] + g[0], c[1] + g[1], 1.5, 'EQUIP', { w: 0.3, fill: W1 }); else pen.line(c[0] + g[0] - 1.4, c[1] + g[1], c[0] + g[0] + 1.4, c[1] + g[1], 'EQUIP', { w: 0.4 }); } }
      pen.text(c[0] + (vert ? 6 : 2.6), c[1] + (vert ? 5 : 6.2), it.item.tag, 1.9, 'l', { bg: true });
    });
    if (i < n - 1) { const w = S(v[i + 1]), d2 = unit(run.pts[i + 1], run.pts[i + 2]), nx = S([v[i + 1][0] + d2[0] * 0.35, v[i + 1][1] + d2[1] * 0.35, v[i + 1][2] + d2[2] * 0.35]); wel([w[0] - u[0] * 0.35 * k, w[1] - u[1] * 0.35 * k]); wel(nx); }
    if (D > 26 && !items.length) pen.arrow(a[0] + dx * 0.55, a[1] + dy * 0.55, dx, dy, 3.2, ly);
  }
  const ends: [number, typeof l.fromEq, 'FROM' | 'TO', Leg['ends']['from']][] = [[0, l.fromEq, 'FROM', run.ends.from], [n, l.toEq, 'TO', run.ends.to]];
  for (const [i, e, t, end] of ends) {
    const a = S(v[i]), o = S(v[i ? n - 1 : 1]), w = run.pts[i], s = a[0] >= o[0] ? 1 : -1, lab = [`${t} ${run.name && end.k === 'tee' ? `TEE ON LINE ${p.area + l.no}` : end.tag}`, end.k === 'tee' ? 'Branch weld' : isNode(e.type) ? e.service : `Nozzle ${i ? l.to.port : l.from.port}, NPS ${npsLabel(end.nps)}`, `E ${w[0].toFixed(3)}  N ${w[1].toFixed(3)}  EL ${w[2].toFixed(3)}`];
    const lx = Math.min(Math.max(a[0] + s * 7, 13), 268), left = s < 0 && lx - 52 > 10; const below = a[1] > o[1] + 0.1; const y0 = a[1] + (below ? 8 : -13);
    lab.forEach((x, j) => pen.text(left ? lx : Math.min(lx, 214), y0 + j * 3.6, x, j ? 1.9 : 2.5, left ? 'r' : 'l', { b: !j, bg: true }));
    if (end.k === 'noz') { const u: [number, number] = [(o[0] - a[0]), (o[1] - a[1])], m = Math.hypot(...u); wel([a[0] + u[0] / m * 3, a[1] + u[1] / m * 3]); pen.circle(...a, 1.4, 'EQUIP', { w: 0.4, fill: '#ffffff' }); }
  }
  // North arrow
  const N0: [number, number] = [22, 28], nd: [number, number] = [C30 * 12, -S30 * 12]; pen.line(...N0, N0[0] + nd[0], N0[1] + nd[1], 'EQUIP').arrow(N0[0] + nd[0], N0[1] + nd[1], ...nd, 4, 'EQUIP').text(N0[0] + nd[0] + 2, N0[1] + nd[1] - 1, 'N', 3.4, 'l', { b: true });
  // Bill of material
  const bx = 260, bw = 150; let y = 13; pen.text(bx, y, 'BILL OF MATERIAL', 2.6, 'l', { b: true }); y += 4.5; const c = [0, 6, 31, 52]; ['No', 'Item', 'Size, NPS', 'Description', 'Qty'].forEach((s, i) => pen.text(bx + (i === 4 ? bw : c[i]), y, s, 1.8, i === 4 ? 'r' : 'l', { l: 'DIM' })); y += 1.2; pen.line(bx, y, bx + bw, y, 'FRAME', { w: 0.2 });
  const ed = p.iso?.[id], bom = legBom(p, run).filter(b => b.qty > 0 || b.hand); bom.forEach((b, i) => { const d = wrap(b.desc, 1.8, 84).slice(0, 2); y += 3.6; pen.text(bx, y, `${i + 1}${b.hand ? '*' : ''}`, 1.8, 'l', b.hand ? { l: 'NOTE', b: true } : {}).text(bx + c[1], y, b.item, 1.8).text(bx + c[2], y, b.size.replace(/^NPS /, ''), 1.8).text(bx + bw, y, `${b.qty} ${b.unit}`, 1.8, 'r'); d.forEach((s, j) => { if (j) y += 2.9; pen.text(bx + c[3], y, s, 1.8); }); });
  y += 7; pen.text(bx, y, 'LINE DATA', 2.6, 'l', { b: true }); pen.line(bx, y + 1.4, bx + bw, y + 1.4, 'FRAME', { w: 0.2 }); y += 1.6;
  const info: [string, string][] = [['Line', l.tag], ['Size and wall', `NPS ${npsLabel(l.size)}, Sch ${l.sch}, ${l.thk.toFixed(1)} mm`], ['Design', `${sig(l.dp)} barg / ${l.dt} degC`], ['Operating', `${sig(l.stream.p)} barg / ${l.stream.t} degC`], ['Hydrotest', `${sig(l.testP)} barg`], ['Insulation', { N: 'None', H: 'Heat conservation', C: 'Cold', P: 'Personnel protection' }[l.insulation]], ['Butt welds', `${weld} (shop / field split to be set)`], ['Centreline length', `${run.length.toFixed(1)} m`], ['Total mass', `${sig(bom.reduce((s, b) => s + b.mass, 0))} kg, estimate`], ['P&ID stream', String(l.no)]];
  info.forEach(([a, b]) => { y += 3.7; pen.text(bx, y, a, 1.8, 'l', { l: 'DIM' }).text(bx + 34, y, b, 1.9); });
  const notes = ['Not to scale. Dimensions in mm to centreline intersections.', 'Valve positions are set by rule; confirm access and supports.', ...(run.hand ? ['Route set by hand.'] : []), ...(ed?.at ? [`Set by hand: place of ${Object.keys(ed.at).map(k => k === 'tee' ? 'tee' : run.placed.find(i => run.keys[i.item.id] === k)?.item.tag ?? k).join(', ')}.`] : []), ...(bom.some(b => b.hand) ? ['* Quantity set by hand.'] : []), ...(ed?.notes ? ed.notes.split('\n').filter(Boolean) : []), ...(run.unplaced.length ? [`Not placed, straight pipe too short: ${run.unplaced.map(i => i.tag).join(', ')}`] : []), ...(run.placed.length ? [`Face to face: ${[...new Set(run.placed.map(i => `${i.item.kind} NPS ${npsLabel(i.nps)} ${mm(itemLen(l, i.item))}`))].slice(0, 5).join(', ')} mm`] : [])];
  y += 7; pen.text(bx, y, 'NOTES', 2.6, 'l', { b: true }); notes.forEach(s => wrap(s, 1.8, bw).forEach(t => { y += 3.5; pen.text(bx, y, t, 1.8); }));
  return { key: `ISO:${id}`, w: W, h: H, prims: pen.prims, tb, hits };
}
