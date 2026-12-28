/** Fire protection drawings: layout, detection layout, and P&IDs for the pump station, ring main and foam system. */
import type { FireKind, Project } from '../core/types';
import { rule } from '../core/ruleset';
import { fire, grow, KIND, BUILDING, SPRINKLER, type Fire, type Rect } from '../core/fire';
import { npsLabel } from '../core/data';
import { sig as f } from '../core/calc';
import { Pen, frame, wrap, type Hit, type Sheet } from './ir';
import { titleBlock } from '../docs/register';
import { plotBase, plotExtents, plotScale, type PlotBox } from './layout';
import { bubble, drawItem } from './symbols';

const RED = '#c0182b', AMB = '#b06a00', VIO = '#6d28a8', W = '#ffffff';
/** Layout symbol, about 4 mm across */
export function fireSymbol(p: Pen, k: FireKind | 'deluge' | 'foam' | 'sectional', x: number, y: number) {
  const tri = (g: number, l: 'FIRE' | 'DETECT', fill: string) => p.poly([[x, y - g], [x + g * 0.9, y + g * 0.7], [x - g * 0.9, y + g * 0.7]], l, { closed: true, w: 0.35, fill });
  switch (k) {
    case 'hydrant': p.line(x - 2.9, y, x + 2.9, y, 'FIRE', { w: 0.8 }).circle(x, y, 1.8, 'FIRE', { fill: RED }); break;
    case 'monitor': case 'foam_monitor': p.poly([[x - 0.6, y], [x + 1.6, y - 4], [x + 3, y - 3]], 'FIRE', { closed: true, w: 0.35, fill: k === 'monitor' ? RED : AMB }).circle(x, y, 1.8, 'FIRE', { w: 0.5, fill: W }).circle(x, y, 0.8, k === 'monitor' ? 'FIRE' : 'FOAM', { fill: k === 'monitor' ? RED : AMB }); break;
    case 'hose_reel': p.rect(x - 1.8, y - 1.8, 3.6, 3.6, 'FIRE', { w: 0.4, fill: W }).circle(x, y, 1.2, 'FIRE', { w: 0.4 }); break;
    case 'powder': tri(1.9, 'FIRE', RED); break;
    case 'wheeled': tri(1.9, 'FIRE', RED); p.circle(x, y, 2.6, 'FIRE', { w: 0.35 }); break;
    case 'co2': tri(1.9, 'FIRE', W); break;
    case 'deluge': p.rect(x - 2.4, y - 2.4, 4.8, 4.8, 'FIRE', { w: 0.5, fill: W }).poly([[x - 1.7, y - 1.3], [x - 1.7, y + 1.3], [x + 1.7, y - 1.3], [x + 1.7, y + 1.3]], 'FIRE', { closed: true, w: 0.3, fill: RED }); break;
    case 'sectional': p.poly([[x - 1.6, y - 1.1], [x - 1.6, y + 1.1], [x + 1.6, y - 1.1], [x + 1.6, y + 1.1]], 'FIRE', { closed: true, w: 0.3, fill: W }); break;
    case 'foam': p.rect(x - 4, y - 2.8, 8, 5.6, 'FOAM', { w: 0.5, fill: W }).circle(x - 1.4, y, 1.7, 'FOAM', { w: 0.4 }).line(x + 0.6, y, x + 3.2, y, 'FOAM'); break;
    case 'flame': p.circle(x, y, 2.2, 'DETECT', { w: 0.35, fill: W }).text(x, y + 0.8, 'F', 2.2, 'c', { l: 'DETECT', b: true }); break;
    case 'gas': p.circle(x, y, 2.2, 'DETECT', { w: 0.35, fill: W }).text(x, y + 0.8, 'G', 2.2, 'c', { l: 'DETECT', b: true }); break;
    case 'mcp': p.rect(x - 1.8, y - 1.8, 3.6, 3.6, 'DETECT', { w: 0.35, fill: W }).circle(x, y, 0.8, 'DETECT', { fill: VIO }); break;
    case 'siren': p.poly([[x - 1.8, y - 0.8], [x, y - 0.8], [x + 2, y - 2.2], [x + 2, y + 2.2], [x, y + 0.8], [x - 1.8, y + 0.8]], 'DETECT', { closed: true, w: 0.35, fill: VIO }); break;
  }
}
/** Plot area that takes in the ring main, the pump station and the buildings */
export function fireExtents(p: Project, x: Fire = fire(p)): PlotBox {
  const b = plotExtents(p), g = grow(x.ring.rect, 4), xs = [b.e0, b.e1, g.x0, g.x1], ys = [b.n0, b.n1, g.y0, g.y1]; const add = (r: Rect) => { xs.push(r.x0, r.x1); ys.push(r.y0, r.y1); };
  for (const r of x.rooms) add(grow({ x0: r.e - r.L / 2, x1: r.e + r.L / 2, y0: r.n - r.W / 2, y1: r.n + r.W / 2 }, 4)); for (const t of x.station.tanks) add({ x0: t.e - t.D / 2 - 4, x1: t.e + t.D / 2 + 4, y0: t.n - t.D / 2 - 4, y1: t.n + t.D / 2 + 4 }); for (const i of x.items) add({ x0: i.e - 2, x1: i.e + 2, y0: i.n - 2, y1: i.n + 2 });
  const r5 = (v: number, u: boolean) => (u ? Math.ceil : Math.floor)(v / 5) * 5; return { e0: r5(Math.min(...xs), false), e1: r5(Math.max(...xs), true), n0: r5(Math.min(...ys), false), n1: r5(Math.max(...ys), true) };
}
const AW = 590, AH = 530;
const DETECT = new Set<FireKind>(['flame', 'gas', 'mcp', 'siren']);
function base(p: Project, x: Fire, key: string, title: string) {
  const E = fireExtents(p, x), den = plotScale(E, AW, AH), tb = titleBlock(p, key, title, `1:${den}`), pen = new Pen(); frame(pen, 841, 594, tb);
  const o = plotBase(pen, p, E, den, AW, AH, { light: true }), { X, Y, k } = o;
  for (const r of x.rooms) { pen.rect(X(r.e - r.L / 2), Y(r.n + r.W / 2), r.L * k, r.W * k, 'STRUCT', { w: 0.5, fill: W }); wrap(r.name, 2, Math.max(16, r.L * k - 1)).forEach((s, i) => pen.text(X(r.e), Y(r.n) - 1 + i * 2.9, s, 2, 'c', { bg: true })); }
  for (const t of x.station.tanks) pen.circle(X(t.e), Y(t.n), t.D / 2 * k, 'EQUIP', { w: 0.4, fill: W }).text(X(t.e), Y(t.n) + 0.8, t.tag, 2, 'c', { b: true });
  return { pen, tb, ...o };
}
function legend(pen: Pen, rows: [FireKind | 'deluge' | 'foam' | 'sectional', string][], y: number) { pen.text(640, y, 'LEGEND', 3, 'l', { b: true }); y += 7; for (const [k, s] of rows) { fireSymbol(pen, k, 645, y); pen.text(653, y + 0.9, s, 2.3); y += 7; } return y; }
const lines = (pen: Pen, x: number, y: number, title: string, rows: string[], w = 180) => { pen.text(x, y, title, 3, 'l', { b: true }); y += 1; rows.forEach((s, i) => wrap(`${i + 1}. ${s}`, 2.2, w).forEach((t, j) => { y += j ? 3.4 : 4.6; pen.text(x + (j ? 3 : 0), y, t, 2.2); })); return y; };
const facts = (pen: Pen, x: number, y: number, title: string, rows: [string, string][], w = 182, c = 56) => { pen.text(x, y, title, 3, 'l', { b: true }); y += 1.6; pen.line(x, y, x + w, y, 'FRAME', { w: 0.2 }); for (const [a, b] of rows) { const t = wrap(b, 2.2, w - c); y += 4.8; pen.text(x, y, a, 2.2, 'l', { l: 'DIM' }); t.forEach((s, i) => { if (i) y += 3.3; pen.text(x + c, y, s, 2.2); }); } return y; };

export function fireLayout(p: Project): Sheet {
  const x = fire(p), { pen, tb, X, Y, k, plan } = base(p, x, 'FPL', 'Fire protection layout'), g = x.ring, R = g.rect, s = x.station, hits: Hit[] = [];
  // Fire zones
  for (const z of x.zones) { const q = grow(z.rect, z.tank ? 0 : 1.5); pen.rect(X(q.x0), Y(q.y1), (q.x1 - q.x0) * k, (q.y1 - q.y0) * k, 'FIRE', { w: 0.2, dash: true }).text(X(q.x0) + 0.8, Y(q.y1) - 1, z.id, 2, 'l', { l: 'FIRE', b: true, bg: true }); }
  // Main, laterals, feeds, valves
  pen.rect(X(R.x0), Y(R.y1), (R.x1 - R.x0) * k, (R.y1 - R.y0) * k, 'FIRE', { w: 0.7 }); pen.text(X((R.x0 + R.x1) / 2), Y(R.y0) + 4.2, `NPS ${npsLabel(g.nps)} FIREWATER RING MAIN, ${x.cfg.main === 'buried' ? 'BURIED' : 'ABOVE GROUND'}`, 2.3, 'c', { l: 'FIRE', bg: true });
  for (const t of g.takes) if (t.len > 0.3) pen.line(X(t.on[0]), Y(t.on[1]), X(t.e), Y(t.n), t.kind === 'foam' ? 'FOAM' : 'FIRE', { w: 0.35 });
  for (const q of g.feeds) pen.poly([[X(s.house.e + s.house.L / 2), Y(s.n)], [X((s.house.e + s.house.L / 2 + R.x0) / 2), Y(s.n)], [X((s.house.e + s.house.L / 2 + R.x0) / 2), Y(q.n)], [X(R.x0), Y(q.n)]], 'FIRE', { w: 0.7 });
  for (const t of s.tanks) pen.poly([[X(t.e), Y(t.n - Math.sign(t.n - s.n) * t.D / 2)], [X(t.e), Y(s.n)], [X(s.house.e - s.house.L / 2), Y(s.n)]], 'FIRE', { w: 0.5 });
  for (const v of g.valves) { fireSymbol(pen, 'sectional', X(v.at[0]), Y(v.at[1])); const inX = v.at[0] === R.x0 ? 2.4 : v.at[0] === R.x1 ? 2.4 : 0; pen.text(X(v.at[0]) + inX, Y(v.at[1]) + (inX ? 2.8 : v.at[1] === R.y0 ? -2 : 3.6), v.tag, 1.5, inX ? 'l' : 'c', { l: 'FIRE', bg: true }); }
  // Spray supply lines and foam lines, shown as direction only
  for (const d of x.deluges) { const c: [number, number] = [(d.zone.rect.x0 + d.zone.rect.x1) / 2, (d.zone.rect.y0 + d.zone.rect.y1) / 2]; pen.poly([[X(d.e), Y(d.n)], [X(d.e), Y(c[1])], [X(c[0]), Y(c[1])]], 'FIRE', { w: 0.18, dash: true }); }
  if (x.foam?.tank) for (const z of x.zones.filter(q => q.tank)) { const e = z.tank!.eq, a = [X(x.foam.e) + 3, Y(x.foam.n)]; pen.poly([[a[0], a[1]], [a[0], Y(e.n) + 3], [X(e.e), Y(e.n) + 3]], 'FOAM', { w: 0.25, dash: true }); const n = z.tank!.chambers; for (let i = 0; i < n; i++) { const t = (i + 0.25) / n * 2 * Math.PI; pen.rect(X(e.e + Math.cos(t) * z.tank!.D / 2) - 1, Y(e.n + Math.sin(t) * z.tank!.D / 2) - 1, 2, 2, 'FOAM', { w: 0.3, fill: AMB }); } const b = z.tank!.bund, m = z.tank!.lead ? z.tank!.pourers : 0, P = 2 * (b.x1 - b.x0 + b.y1 - b.y0), w = b.x1 - b.x0, h = b.y1 - b.y0; for (let i = 0; i < m; i++) { const q = (i + 0.5) / m * P, at = q < w ? [b.x0 + q, b.y0] : q < w + h ? [b.x1, b.y0 + q - w] : q < 2 * w + h ? [b.x1 - (q - w - h), b.y1] : [b.x0, b.y1 - (q - 2 * w - h)]; pen.circle(X(at[0]), Y(at[1]), 0.8, 'FOAM', { w: 0.3, fill: AMB }); } }
  // Movable items
  const lab = (e: number, n: number, tag: string, l: 'FIRE' | 'FOAM' = 'FIRE') => pen.text(X(e) + (n > R.y1 - 3 || n < R.y0 + 3 ? 0 : 3.6), Y(n) + (n > R.y1 - 3 ? 5 : n < R.y0 + 3 ? -3.6 : 0.7), tag, 1.7, n > R.y1 - 3 || n < R.y0 + 3 ? 'c' : 'l', { l, bg: true });
  for (const d of x.deluges) { fireSymbol(pen, 'deluge', X(d.e), Y(d.n)); lab(d.e, d.n, d.tag); hits.push({ k: 'fire', id: `DV:${d.zone.key}`, tag: d.tag, x: X(d.e), y: Y(d.n), r: 3.2 }); }
  if (x.foam?.tank) { fireSymbol(pen, 'foam', X(x.foam.e), Y(x.foam.n)); lab(x.foam.e, x.foam.n, 'FOAM STATION', 'FOAM'); hits.push({ k: 'fire', id: 'FS', tag: 'Foam station', x: X(x.foam.e), y: Y(x.foam.n), r: 4.5 }); }
  for (const i of x.items.filter(q => !DETECT.has(q.kind))) { fireSymbol(pen, i.kind, X(i.e), Y(i.n)); lab(i.e, i.n, i.tag); hits.push({ k: 'fire', id: i.id, tag: i.tag, x: X(i.e), y: Y(i.n), r: 3 }); }
  hits.push({ k: 'fire', id: 'ST', tag: 'Pump house', x: X(s.house.e), y: Y(s.house.n), r: Math.max(5, s.house.L * k / 3) }); for (const r of x.rooms.filter(q => q.use !== 'pumphouse')) hits.push({ k: 'fire', id: `B:${r.id}`, tag: r.name, x: X(r.e), y: Y(r.n), r: Math.max(5, r.W * k / 2) });
  let y = legend(pen, [['hydrant', 'Hydrant, two 65 mm outlets and pumper outlet, with hose cabinet'], ['foam_monitor', `Water / foam monitor, 1,900 L/min at 7 bar`], ['monitor', 'Water monitor, 1,900 L/min at 7 bar'], ['deluge', 'Deluge valve skid for water spray'], ['sectional', 'Sectional valve with position indicator'], ['hose_reel', 'Hose reel, 30 m'], ['powder', 'Powder extinguisher, 9 kg'], ['wheeled', 'Wheeled powder unit, 50 kg'], ['co2', 'CO2 extinguisher, 5 kg'], ...(x.foam?.tank ? [['foam', 'Foam station. Squares: foam outlets on the tanks; dots: bund pourers'] as ['foam', string]] : [])], 24);
  y = facts(pen, 640, y + 5, 'DESIGN DATA', [['Governing fire', x.govern.name], ['Demand', `${f(x.govern.flow)} L/min (${f(x.govern.flow * 0.06)} m3/h)`], ['Pumps', `${s.pumps.duty} electric + ${s.pumps.duty} diesel, ${f(s.pumps.rated)} L/min at ${f(s.pumps.p)} barg each; one jockey`], ['Storage', `2 x ${f(s.tanks[0].vol)} m3 working volume`], ['Ring main', `NPS ${npsLabel(g.nps)}, ${Math.round(g.length)} m, ${g.valves.length} sectional valves`], ...(x.foam?.tank ? [['Foam', `${x.foam.pct} % ${x.foam.type}, ${f(x.foam.tank)} L tank`] as [string, string]] : [])]);
  lines(pen, 640, y + 9, 'NOTES', [`Hydrants are at most ${f(rule(p, 'fire.space'))} m apart along the main when placed by the app.`, `Monitor coverage uses a ${f(x.cfg.reach)} m throw. Confirm it for site wind and check lines of sight.`, 'Dashed red lines show which deluge valve serves each zone, not the pipe route.', 'Fire zones and the single-fire assumption need approval by the fire engineer and the authority.']);
  return { key: 'FPL', w: 841, h: 594, prims: pen.prims, tb, hits, plan };
}
export function detectionLayout(p: Project): Sheet {
  const x = fire(p), { pen, tb, X, Y, k, plan } = base(p, x, 'FGL', 'Fire and gas detection layout'), hits: Hit[] = [], det = x.items.filter(i => DETECT.has(i.kind)), n = (q: FireKind) => det.filter(i => i.kind === q).length;
  for (const z of x.zones) { const q = grow(z.rect, z.tank ? 0 : 1.5); pen.rect(X(q.x0), Y(q.y1), (q.x1 - q.x0) * k, (q.y1 - q.y0) * k, 'DETECT', { w: 0.25, dash: true }).text(X(q.x1) - 0.8, Y(q.y0) + 3, z.id, 2, 'r', { l: 'DETECT', b: true, bg: true }); }
  for (const i of det) { fireSymbol(pen, i.kind, X(i.e), Y(i.n)); pen.text(X(i.e) + 3, Y(i.n) - 1.6, i.tag, 1.6, 'l', { l: 'DETECT', bg: true }); hits.push({ k: 'fire', id: i.id, tag: i.tag, x: X(i.e), y: Y(i.n), r: 3 }); }
  const el = x.rooms.find(r => r.use === 'electrical'); if (el) { pen.rect(X(el.e + el.L / 2) - 7, Y(el.n + el.W / 2) + 1.5, 5.5, 4, 'DETECT', { w: 0.4, fill: W }).text(X(el.e + el.L / 2) - 4.2, Y(el.n + el.W / 2) + 4.2, 'FGP', 1.7, 'c', { l: 'DETECT', b: true }); }
  let y = legend(pen, [['flame', 'Flame detector, triple infrared, on a 4 m pole or structure'], ['gas', 'Combustible gas detector, point infrared'], ['mcp', 'Manual call point'], ['siren', 'Siren and beacon']], 24);
  y = facts(pen, 640, y + 5, 'QUANTITIES', [['Flame detectors', String(n('flame'))], ['Gas detectors', String(n('gas'))], ['Manual call points', String(n('mcp'))], ['Sirens and beacons', String(n('siren'))], ['Fire and gas panel', 'FGP in the control room']]);
  lines(pen, 640, y + 9, 'NOTES', ['Two flame detectors in the same zone confirm a fire and release its water spray.', 'Gas alarms at 20 % and 40 % of the lower explosive limit; the high alarm needs two detectors for action.', 'Set detector height by gas density: 0.5 m above grade for heavy vapour, above the leak source for light gas.', 'Positions are a first proposal by rule. A detector mapping study sets the final number and aim.']);
  return { key: 'FGL', w: 841, h: 594, prims: pen.prims, tb, hits, plan };
}

// ---------------------------------------------------------------- P&IDs
const valve = (pen: Pen, x: number, y: number, k: Parameters<typeof drawItem>[1]['kind'], tag = '', o: { v?: boolean; rev?: boolean; up?: boolean } = {}) => { drawItem(pen, { kind: k }, x, y, { v: o.v, rev: o.rev, k: 0.95 }); if (tag) pen.text(x + (o.v ? 4.6 : 0), y + (o.v ? 0.8 : o.up ? -4 : 5.6), tag, 1.8, o.v ? 'l' : 'c', { bg: true }); };
const box = (pen: Pen, x: number, y: number, w: number, h: number, t: string[], l: 'EQUIP' | 'FIRE' | 'FOAM' | 'DETECT' = 'EQUIP') => { pen.rect(x, y, w, h, l, { w: 0.4, fill: W }); t.forEach((s, i) => pen.text(x + w / 2, y + h / 2 + 0.9 + (i - (t.length - 1) / 2) * 3.6, s, i ? 2 : 2.4, 'c', { b: !i })); };
const flag = (pen: Pen, x: number, y: number, t: string[], left = false) => { const w = 46, h = 11, s = left ? -1 : 1; pen.poly([[x, y - h / 2], [x + s * (w - 5), y - h / 2], [x + s * w, y], [x + s * (w - 5), y + h / 2], [x, y + h / 2]], 'EQUIP', { closed: true, w: 0.35, fill: W }); t.forEach((q, i) => pen.text(x + s * (w - 4) / 2, y + 0.8 + (i - (t.length - 1) / 2) * 3.6, q, 2, 'c')); };

/** Water tanks, pumps and discharge header */
export function pumpStationPid(p: Project): Sheet {
  const x = fire(p), s = x.station, u = s.pumps, a = p.area, tb = titleBlock(p, 'FWP', 'P&ID, fire water storage and pumps'), pen = new Pen(); frame(pen, 841, 594, tb);
  const T = 'FIRE' as const, units = [...Array(u.duty).keys()].flatMap(i => [{ t: `P-F${a + 1 + 2 * i}`, d: 'E' }, { t: `P-F${a + 2 + 2 * i}`, d: 'D' }]).slice(0, 4), rows = [...units, { t: `P-F${a + 9}`, d: 'J' }], y0 = 150, dy = units.length > 2 ? 72 : 100, dx = 560, yEnd = y0 + dy * (rows.length - 1);
  // Tanks
  s.tanks.forEach((t, i) => { const cy = 170 + i * 150, h = 74, w = 84, cx = 98; pen.poly([[cx - w / 2, cy - h / 2], [cx, cy - h / 2 - 9], [cx + w / 2, cy - h / 2]], 'EQUIP', { closed: true }).rect(cx - w / 2, cy - h / 2, w, h, 'EQUIP', { fill: W }).line(cx - w / 2, cy - h / 2 + 12, cx + w / 2, cy - h / 2 + 12, 'UTILITY', { dash: true });
    pen.text(cx, cy - 4, t.tag, 4, 'c', { b: true }).text(cx, cy + 2, 'Fire water tank', 2.4, 'c').text(cx, cy + 6.5, `${f(t.D)} m dia x ${f(t.H)} m`, 2.2, 'c').text(cx, cy + 10.5, `${f(t.vol)} m3 reserved for fire`, 2.2, 'c');
    const sy = cy + h / 2 - 8; pen.line(cx + w / 2, sy, 200, sy, T); valve(pen, 172, sy, 'gate', `HV-F${a + 1 + i}`); pen.text(152, sy - 2.4, 'Vortex plate', 1.8, 'c', { l: 'DIM' });
    const my = cy - h / 2 + 5; pen.arrow(cx - w / 2, my, 1, 0, 3, 'UTILITY').line(26, my, cx - w / 2, my, 'UTILITY'); valve(pen, 38, my, 'cv', `LV-F${a + 1 + i}`); pen.text(18, my - 10, i ? '' : 'Make-up water', 2.2); bubble(pen, cx + w / 2 + 14, cy - 12, 'LT', `F${a + 1 + i}`, 'field'); pen.line(cx + w / 2, cy - 12, cx + w / 2 + 8.8, cy - 12, 'INSTR'); bubble(pen, cx + w / 2 + 14, cy + 4, 'LG', `F${a + 1 + i}`, 'local'); pen.line(cx + w / 2, cy + 4, cx + w / 2 + 8.8, cy + 4, 'INSTR'); });
  const s1 = 199, s2 = 349; pen.line(200, Math.min(s1, y0), 200, Math.max(s2, yEnd), T, { w: 0.9 }); valve(pen, 200, 274, 'gate', `HV-F${a + 3}`, { v: true }); pen.text(196, Math.min(s1, y0) - 3, 'SUCTION HEADER', 2.2, 'c', { b: true });
  // Pumps
  pen.line(dx, y0, dx, yEnd, T, { w: 0.9 });
  rows.forEach((q, i) => {
    const y = y0 + i * dy, big = q.d !== 'J', cx = 330; pen.line(200, y, cx - 9, y, T, { w: big ? 0.7 : 0.4 }); valve(pen, 222, y, 'gate', `HV-F${a + 11 + 10 * i}`); pen.poly([[cx - 27, y - 2], [cx - 27, y + 2], [cx - 22, y + 2], [cx - 22, y - 0.6]], 'INSTR', { closed: true, w: 0.3, fill: W }); if (big) pen.text(cx - 24.5, y - 3.4, 'ECC', 1.6, 'c');
    bubble(pen, 262, y - 15, 'PG', `F${a + 11 + 10 * i}`, 'local'); pen.line(262, y - 9.8, 262, y, 'INSTR'); pen.circle(cx, y, big ? 9 : 6, 'EQUIP', { fill: W }).circle(cx, y, 1.5, 'EQUIP', { w: 0.2 });
    pen.line(cx + 4, y - (big ? 8.1 : 4.5), cx + 4, y - 16, T, { w: big ? 0.7 : 0.4 }).line(cx + 4, y - 16, dx, y - 16, T, { w: big ? 0.7 : 0.4 }).line(dx, y - 16, dx, y, T, { w: 0.9 }); pen.circle(dx, y - 16, 1, T, { fill: RED });
    const Y1 = y - 16; if (big) { pen.line(cx + 26, Y1, cx + 26, Y1 - 6, 'INSTR'); pen.circle(cx + 26, Y1 - 8, 2, 'INSTR', { fill: W }).text(cx + 30, Y1 - 7.4, 'Air release', 1.7); }
    if (q.d === 'D') { pen.line(cx + 46, Y1, cx + 46, Y1 + 9, T, { w: 0.4 }).poly([[cx + 43.8, Y1 + 9], [cx + 48.2, Y1 + 9], [cx + 46, Y1 + 13]], 'INSTR', { closed: true, w: 0.3, fill: W }).line(cx + 46, Y1 + 13, cx + 46, Y1 + 18, T, { w: 0.4 }); pen.text(cx + 50, Y1 + 12, `PSV-F${a + 2}`, 1.8).text(cx + 50, Y1 + 15, 'to drain cone', 1.7, 'l', { l: 'DIM' }); }
    bubble(pen, cx + 72, Y1 - 15, 'PG', `F${a + 12 + 10 * i}`, 'local'); pen.line(cx + 72, Y1 - 9.8, cx + 72, Y1, 'INSTR'); valve(pen, cx + 100, Y1, 'check', `CK-F${a + 11 + 10 * i}`); valve(pen, cx + 126, Y1, 'gate', `HV-F${a + 12 + 10 * i}`);
    bubble(pen, cx + 160, Y1 - 15, 'PT', `F${a + 13 + 10 * i}`, 'field'); pen.line(cx + 160, Y1 - 9.8, cx + 160, Y1, 'INSTR'); const kx = cx + 180; box(pen, kx, Y1 - 24, 38, 14, [`LCP-F${a + 1 + i}`, `starts ${f(u.starts[big ? (q.d === 'E' ? 2 : 3) : 1][1])} barg`], 'DETECT'); pen.line(cx + 165.2, Y1 - 15, kx, Y1 - 15, 'SIGNAL', { dash: true });
    pen.text(cx - 14, y + 13, `${q.t}  ${{ E: 'Electric fire pump', D: 'Diesel fire pump', J: 'Jockey pump' }[q.d as 'E']}`, 2.8, 'l', { b: true }).text(cx - 14, y + 17.5, big ? `${f(u.rated)} L/min at ${f(u.p)} barg, ${q.d === 'E' ? `${u.motor} kW motor` : `${u.diesel} kW engine`}` : `${f(u.jockey.q)} L/min at ${f(u.jockey.p)} barg, ${u.jockey.motor} kW motor`, 2.2);
    if (q.d === 'D') { box(pen, cx + 70, y + 8, 34, 11, ['Diesel day tank', `${f(u.fuel)} L`]); pen.poly([[cx + 70, y + 13.5], [cx + 58, y + 13.5], [cx + 58, y + 3], [cx + 9, y + 3]], 'UTILITY', { w: 0.3 }); }
  });
  // Test line, feeds, pump house sprinklers
  const yT = 78; pen.line(dx, y0 - 16, dx, yT, T, { w: 0.9 }).line(dx, yT, 98, yT, T); valve(pen, dx - 30, yT, 'gate', `HV-F${a + 51}`); drawItem(pen, { kind: 'fe' }, dx - 80, yT); bubble(pen, dx - 80, yT - 16, 'FI', `F${a + 51}`, 'local'); pen.line(dx - 80, yT - 10.8, dx - 80, yT - 3, 'INSTR'); valve(pen, dx - 130, yT, 'globe', `HV-F${a + 52}`); pen.text(330, yT - 3, `Test line, sized for 150 % of one pump (${f(u.rated * 1.5)} L/min)`, 2.2, 'c', { bg: true }).line(98, yT, 98, 124, T).arrow(98, 124, 0, 1, 3, T);
  [0, 1].forEach(i => { const y = y0 + 14 + i * 40; pen.line(dx, y, 700, y, T, { w: 0.9 }); valve(pen, 612, y, 'gate', `HV-F${a + 53 + i}`); flag(pen, 700, y, [`Ring main feed ${i + 1}`, 'See ring main P&ID']); pen.text(640, y - 2.4, `NPS ${npsLabel(x.ring.nps)}`, 2, 'l'); });
  const yS = y0 + 94, h = s.house, sp = SPRINKLER[BUILDING.pumphouse.cls!]; pen.line(dx, yS, 700, yS, T, { w: 0.5 }); valve(pen, 600, yS, 'gate', `HV-F${a + 55}`); valve(pen, 626, yS, 'check', 'Alarm valve'); bubble(pen, 650, yS - 14, 'FSH', `F${a + 55}`, 'field'); pen.line(650, yS - 8.8, 650, yS, 'INSTR'); box(pen, 700, yS - 11, 84, 22, ['Pump house sprinklers', `${h.heads} heads, K ${sp.K}`, `${sp.dens} L/min.m2, ${f(h.flow!)} L/min`], T);
  facts(pen, 640, 312, 'PUMP CONTROL', [...u.starts.map(([q, v]) => [q, `${f(v)} barg`] as [string, string]), ['Stop', 'Main pumps stop by hand only, at the pump'], ['Test', 'Weekly start; yearly flow test at 0, 100 and 150 %']]);
  lines(pen, 640, 372, 'NOTES', ['Pumps, controllers and piping to NFPA 20; tanks to NFPA 22.', `Shut-off pressure not above ${f(u.shutoff)} barg. At 150 % flow the pump gives at least 65 % of rated pressure.`, 'All suction and discharge isolation valves are locked open and supervised.', 'Each pump can draw from either tank.', ...(u.duty > 2 ? [`${u.count} main pumps are needed; four are shown.`] : [])]);
  return { key: 'FWP', w: 841, h: 594, prims: pen.prims, tb };
}

/** Ring main in true order, not to scale */
export function ringPid(p: Project): Sheet {
  const x = fire(p), g = x.ring, tb = titleBlock(p, 'FWR', 'P&ID, fire water ring main'), pen = new Pen(); frame(pen, 841, 594, tb); const T = 'FIRE' as const, X0 = 120, X1 = 700, Y0 = 130, Y1 = 410, w = g.rect.x1 - g.rect.x0, h = g.rect.y1 - g.rect.y0, P = g.length;
  pen.rect(X0, Y0, X1 - X0, Y1 - Y0, T, { w: 1 }); pen.text((X0 + X1) / 2, Y1 - 8, `NPS ${npsLabel(g.nps)} ring main, ${Math.round(P)} m, C ${g.C}`, 2.8, 'c', { b: true }).text((X0 + X1) / 2, Y1 - 3.6, 'Connections in the order of the layout, not to scale', 2.1, 'c', { l: 'DIM' });
  type N = { s: number; k: string; tag: string; t?: (typeof g.takes)[number] }; const all: N[] = [...g.takes.map(t => ({ s: t.s, k: t.kind as string, tag: t.tag, t })), ...g.feeds.map(t => ({ s: t.s, k: 'feed', tag: t.tag })), ...g.valves.map(v => ({ s: v.s, k: 'valve', tag: v.tag }))].sort((a, b) => a.s - b.s);
  const side = (s: number) => s <= w ? 0 : s <= w + h ? 1 : s <= 2 * w + h ? 2 : 3;
  for (const q of [0, 1, 2, 3]) {
    const L = all.filter(n => side(n.s) === q); L.forEach((n, i) => {
      const u = (i + 1) / (L.length + 1), [cx, cy] = q === 0 ? [X0 + u * (X1 - X0), Y1] : q === 1 ? [X1, Y1 - u * (Y1 - Y0)] : q === 2 ? [X1 - u * (X1 - X0), Y0] : [X0, Y0 + u * (Y1 - Y0)], v = q === 1 || q === 3, out = q === 0 ? [0, 1] : q === 1 ? [1, 0] : q === 2 ? [0, -1] : [-1, 0];
      if (n.k === 'valve') { valve(pen, cx, cy, 'gate', '', { v }); pen.text(cx + (v ? -out[0] * 5 : 0), cy + (v ? 0.8 : -out[1] * 5 + 0.8), n.tag, 1.8, v ? (out[0] > 0 ? 'r' : 'l') : 'c', { l: T, bg: true }); return; }
      pen.circle(cx, cy, 1, T, { fill: RED });
      if (n.k === 'feed') { pen.line(cx, cy, cx - 34, cy, T, { w: 0.9 }); flag(pen, cx - 34, cy, [n.tag, 'From pump house'], true); return; }
      const e = n.t!, dl = n.k === 'deluge' ? 46 : 22, ex = cx + out[0] * dl, ey = cy + out[1] * dl; pen.line(cx, cy, ex, ey, n.k === 'foam' ? 'FOAM' : T, { w: 0.5 }); valve(pen, cx + out[0] * 10, cy + out[1] * 10, 'gate', '', { v: !v });
      const tx = (s: string[], o = 0) => s.forEach((t, j) => v ? pen.text(ex + out[0] * (5 + o), ey - 1 + j * 3.2, t, j ? 1.8 : 2.2, out[0] > 0 ? 'l' : 'r', { b: !j }) : pen.text(ex, ey + out[1] * (6 + o) + (out[1] > 0 ? j * 3.2 : (j - s.length + 1) * 3.2), t, j ? 1.8 : 2.2, 'c', { b: !j }));
      if (n.k === 'hydrant') { fireSymbol(pen, 'hydrant', ex, ey); tx([n.tag, 'NPS 6']); }
      else if (n.k === 'monitor') { const it = x.items.find(i => i.tag === n.tag)!; fireSymbol(pen, it.kind, ex, ey); tx([n.tag, it.kind === 'monitor' ? 'Water' : 'Water / foam']); }
      else if (n.k === 'foam') { fireSymbol(pen, 'foam', ex, ey); tx(['Foam station', 'See foam P&ID']); }
      else { const d = x.deluges.find(q2 => q2.tag === n.tag)!, mx = cx + out[0] * 26, my = cy + out[1] * 26; drawItem(pen, { kind: 'sdv' }, mx, my, { v: !v }); const nz = d.zone.tank ? d.zone.tank.ringNozzles : d.zone.items.filter(i => i.spray).reduce((s, i) => s + i.nozzles, 0); pen.line(ex - (v ? 0 : 6), ey - (v ? 6 : 0), ex + (v ? 0 : 6), ey + (v ? 6 : 0), T, { w: 0.5 }); for (const o of [-6, -3, 0, 3, 6]) pen.poly(v ? [[ex, ey + o], [ex + out[0] * 2.4, ey + o - 1], [ex + out[0] * 2.4, ey + o + 1]] : [[ex + o, ey], [ex + o - 1, ey + out[1] * 2.4], [ex + o + 1, ey + out[1] * 2.4]], T, { closed: true, w: 0.2, fill: W }); tx([`${n.tag}, NPS ${npsLabel(d.nps)}`, ...wrap(`${d.zone.id}: ${d.zone.name}`, 1.8, v ? 48 : 40).slice(0, 3), `${nz} nozzles, ${f(d.flow)} L/min`], 2); }
      void e;
    });
  }
  let y = lines(pen, 24, 496, 'NOTES', ['Fire water main to NFPA 24, sprinklers to NFPA 13, water spray to NFPA 15.', 'Each deluge valve opens on flame detection in its zone, from the control room, or at the skid.', 'Every deluge skid has a strainer, bypass, drain, pressure switches and a full-flow test connection.', `One closed section of main leaves every user supplied; the pump pressure allows for this. Worst section: ${g.cut || 'none'}.`], 300); void y;
  facts(pen, 350, 496, 'HYDRAULICS', [['Demand', `${f(x.govern.flow)} L/min, ${x.govern.name}`], ['Loss to worst user', `${f(g.loss)} bar normal, ${f(g.lossCut)} bar with one section shut`], ['Pump pressure', `${f(x.station.pumps.p)} barg`], ['Design pressure', `16 barg, test ${f(Math.max(15.5, 16 + 3.5))} barg`]], 280, 50);
  return { key: 'FWR', w: 841, h: 594, prims: pen.prims, tb };
}

/** Foam concentrate, proportioning and distribution */
export function foamPid(p: Project): Sheet | null {
  const x = fire(p), m = x.foam; if (!m?.tank) return null; const a = p.area, tb = titleBlock(p, 'FFP', 'P&ID, foam system'), pen = new Pen(); frame(pen, 841, 594, tb); const F = 'FOAM' as const, T = 'FIRE' as const, bladder = m.tank <= 10000, yW = 150, zs = x.zones.filter(z => z.tank);
  flag(pen, 70, yW, ['From ring main', 'See ring main P&ID'], true); pen.line(70, yW, 330, yW, T, { w: 0.8 }); valve(pen, 92, yW, 'gate', `HV-F${a + 61}`); valve(pen, 118, yW, 'strainer', `ST-F${a + 61}`); bubble(pen, 142, yW - 16, 'PG', `F${a + 61}`, 'local'); pen.line(142, yW - 10.8, 142, yW, 'INSTR');
  if (bladder) { // water squeezes the bladder; the ratio controller draws concentrate
    const bx = 220, by = 250; pen.rect(bx - 45, by - 17, 90, 34, 'EQUIP', { fill: W }).arc(bx - 45, by, 9, 17, 90, 270).arc(bx + 45, by, 9, 17, -90, 90).poly([[bx - 40, by - 10], [bx + 30, by - 11], [bx + 40, by], [bx + 30, by + 11], [bx - 40, by + 10]], F, { closed: true, w: 0.35, dash: true }).text(bx, by - 2, `TK-F${a + 9}`, 3.4, 'c', { b: true }).text(bx, by + 3, `Bladder tank, ${f(m.tank)} L`, 2.3, 'c').text(bx, by + 7, `${m.pct} % ${m.type}`, 2, 'c');
    pen.poly([[180, yW], [180, by - 17]], T, { w: 0.5 }); valve(pen, 180, yW + 30, 'gate', `HV-F${a + 62}`, { v: true }); pen.poly([[274, by], [330, by], [330, yW + 9]], F, { w: 0.5 }); valve(pen, 300, by, 'gate', `HV-F${a + 63}`); pen.text(182, yW - 3, 'Water to bladder', 1.8, 'l', { l: 'DIM' });
    pen.line(200, by + 17, 200, by + 36, F, { w: 0.35 }); valve(pen, 200, by + 26, 'gate', 'Fill / drain', { v: true });
  } else { const bx = 180, by = 290; pen.rect(bx - 40, by - 26, 80, 52, 'EQUIP', { fill: W }).text(bx, by - 4, `TK-F${a + 9}`, 3.4, 'c', { b: true }).text(bx, by + 1, `Concentrate tank, ${f(m.tank)} L`, 2.3, 'c').text(bx, by + 5.4, `${m.pct} % ${m.type}`, 2, 'c');
    [0, 1].forEach(i => { const y = by - 14 + i * 34; pen.line(bx + 40, y, 318, y, F, { w: 0.5 }).line(318, y, 318, yW + 9, F, { w: 0.5 }).circle(262, y, 6, 'EQUIP', { fill: W }).text(262, y + 0.8, i ? 'D' : 'E', 2.4, 'c').text(262, y + 10, `P-F${a + 7 + i}, ${i ? 'diesel' : 'electric'}, ${f(m.solution * m.pct / 100 * 1.15)} L/min`, 2, 'c'); valve(pen, 238, y, 'gate'); valve(pen, 282, y, 'check'); valve(pen, 302, y, 'gate'); }); }
  pen.poly([[318, yW - 9], [330, yW - 4], [342, yW - 9], [342, yW + 9], [330, yW + 4], [318, yW + 9]], F, { closed: true, w: 0.6, fill: W }).text(330, yW - 13, `Proportioner, ${m.pct} %`, 2.4, 'c', { b: true }).text(330, yW - 17, `up to ${f(m.solution)} L/min`, 2, 'c');
  // Solution header and users
  const users = zs.flatMap(z => { const t = z.tank!; return [{ n: `${t.chambers} ${t.outlet}${t.chambers > 1 ? 's' : ''}, ${t.eq.tag}`, d: `${f(t.perChamber)} L/min each, ${t.foamMin} min`, k: 'ch', c: t.chambers }, ...(t.lead ? [{ n: `Bund foam pourers, ${[t.eq.tag, ...t.mates].join(', ')}`, d: `${t.pourers} off, ${f(t.bundFoam)} L/min${t.parts > 1 ? ` in one of ${t.parts} compartments, one valve for each` : ''}, 30 min`, k: 'po', c: t.pourers }] : []), { n: `${t.hoses} foam hose${t.hoses > 1 ? 's' : ''}, ${t.eq.tag}`, d: `189 L/min each, ${t.hoseMin} min`, k: 'ho', c: t.hoses }]; }), shown = users.slice(0, 12), hx = 420, st = Math.min(34, 300 / shown.length), yy = (i: number) => 90 + i * st; pen.line(342, yW, hx, yW, F, { w: 0.9 }).line(hx, Math.min(yW, yy(0)), hx, Math.max(yW, yy(shown.length - 1)), F, { w: 0.9 }); bubble(pen, 380, yW - 16, 'PT', `F${a + 62}`, 'field'); pen.line(380, yW - 10.8, 380, yW, 'INSTR'); pen.text(hx, 76, 'FOAM SOLUTION HEADER', 2.2, 'c', { b: true });
  shown.forEach((q, i) => { const y = yy(i); pen.line(hx, y, 540, y, F, { w: 0.6 }); if (q.k === 'ho') valve(pen, 450, y, 'gate', `HV-F${a + 71 + i}`); else valve(pen, 450, y, 'sdv', `XV-F${a + 71 + i}`); if (q.k === 'ch') { pen.rect(540, y - 4, 7, 8, F, { fill: AMB }).line(547, y, 556, y, F).line(556, y - 3, 556, y + 7, 'EQUIP', { w: 0.8 }); } else if (q.k === 'po') pen.poly([[540, y - 2.4], [550, y - 4], [550, y + 4], [540, y + 2.4]], F, { closed: true, w: 0.4, fill: W }); else pen.circle(543, y, 3, F, { fill: W }).circle(543, y, 1.4, F); pen.text(564, y - 0.6, q.n, 2.6, 'l', { b: true }).text(564, y + 3.6, q.d, 2.1); }); if (users.length > 12) pen.text(564, yy(12), `and ${users.length - 12} more, same arrangement`, 2.2);
  facts(pen, 24, 440, 'CONCENTRATE', [['Governing fire', x.scenarios.reduce((q, r) => r.concentrate > q.concentrate ? r : q).name], ['Needed', `${f(m.needed)} L plus ${f(m.line)} L for line filling`], ['Tank', `${f(m.tank)} L`], ['Reserve', `${f(m.reserve)} L in drums or totes`], ['Mobile', `${m.totes} foam monitors, each with a 1,000 L tote (${Math.round(1000 / (1900 * m.pct / 100))} min)`]], 280, 40);
  lines(pen, 330, 440, 'NOTES', ['Foam system to NFPA 11. Foam chambers have a vapour seal and a test outlet; rim seal outlets have a splash board and a foam dam on the roof.', 'Solution piping is dry; self-draining at 1:100 to low-point drains outside the bund.', 'Concentrate piping: stainless steel or as the foam maker approves. No galvanised steel.', 'Confirm application rates with the listing of the chosen fluorine-free foam: some need more than the rates used here.', 'Keep foam test liquid out of the drains; collect it for treatment.'], 290);
  return { key: 'FFP', w: 841, h: 594, prims: pen.prims, tb };
}
export { KIND };
