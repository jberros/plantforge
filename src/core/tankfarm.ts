/** Tank farm design: roofs, shell courses, nozzles, bunds and spacing. */
import type { FarmConfig, Project } from './types';
import { isNode } from './types';
import { resolve, type REq } from './resolve';
import { spareOffset } from './piping';
import { npsLabel } from './data';
import { rule } from './ruleset';
import { gradeOf, streamHazard } from './hazard';
import { fire } from './fire';
import { relief } from './relief';
import { sig as f, shellCourses, type Course } from './calc';
import type { Rect } from './fire';

export const ROOF = ['Fixed cone roof', 'Internal floating roof', 'External floating roof'] as const;
export const DECK = ['Aluminium skin on pontoons', 'Steel pontoon deck'] as const;
export type RoofType = 0 | 1 | 2;
type Tank = { type: string; params: Record<string, number>; dims?: Record<string, number> };
export const roofOf = (e: Tank): RoofType => (e.type === 'tank' && (e.params.roof === 1 || e.params.roof === 2) ? e.params.roof : 0);
export const roofName = (e: Tank) => ROOF[roofOf(e)] + (roofOf(e) === 1 ? `, ${DECK[e.params.deck === 1 ? 1 : 0].toLowerCase()}` : roofOf(e) === 2 ? (e.dims!.D <= 15 ? ', double deck' : ', single deck with pontoon') : '');
/** Foam goes to the rim seal when the deck is steel; a light internal deck can sink, so the whole surface is protected */
export const rimSeal = (e: Tank) => roofOf(e) === 2 || roofOf(e) === 1 && e.params.deck === 1;
/** Foam dam 0.6 m from the shell */
export const DAM = 0.6;
export const tanksOf = (p: Project) => resolve(p).equipment.filter(e => e.type === 'tank');
const up = (x: number, s: number) => Math.ceil(x / s - 1e-9) * s, r1 = (x: number) => Math.round(x * 10) / 10;

// ---------------------------------------------------------------- Bunds
export interface Bund { id: string; name: string; tanks: REq[]; rect: Rect; wall: number; /** floor less the other tanks */ floor: number; area: number; need: number; have: number; largest: REq; /** least distance from a shell to the wall */ clear: number; ownRect: boolean; ownWall: boolean; blocked: boolean }
const grow = (a: Rect, g: number): Rect => ({ x0: a.x0 - g, y0: a.y0 - g, x1: a.x1 + g, y1: a.y1 + g });
const join = (a: Rect, b: Rect): Rect => ({ x0: Math.min(a.x0, b.x0), y0: Math.min(a.y0, b.y0), x1: Math.max(a.x1, b.x1), y1: Math.max(a.y1, b.y1) });
export const hits = (a: Rect, b: Rect) => a.x0 < b.x1 - 1e-6 && a.x1 > b.x0 + 1e-6 && a.y0 < b.y1 - 1e-6 && a.y1 > b.y0 + 1e-6;
const ring = (e: REq): Rect => ({ x0: e.e - e.dims.D / 2, x1: e.e + e.dims.D / 2, y0: e.n - e.dims.D / 2, y1: e.n + e.dims.D / 2 });
const plinth = (e: REq) => Math.PI * e.dims.D ** 2 / 4;
/** Plan rectangle of a piece of equipment with its standby unit */
export function footprintOf(e: REq): Rect { const a = { x0: Math.min(...e.boxes.map(b => b.min[0])), y0: Math.min(...e.boxes.map(b => b.min[1])), x1: Math.max(...e.boxes.map(b => b.max[0])), y1: Math.max(...e.boxes.map(b => b.max[1])) }; if (!e.spared) return a; const [dx, dy] = spareOffset(e); return join(a, { x0: a.x0 + dx, x1: a.x1 + dx, y0: a.y0 + dy, y1: a.y1 + dy }); }

const memo = new WeakMap<Project, { list: Bund[]; by: Map<string, Bund> }>();
function farm(p: Project) { const h = memo.get(p); if (h) return h; const list = build(p), v = { list, by: new Map(list.flatMap(b => b.tanks.map(t => [t.id, b] as [string, Bund]))) }; memo.set(p, v); return v; }
export const bunds = (p: Project) => farm(p).list;
export const bundOf = (p: Project, id: string) => farm(p).by.get(id);

function build(p: Project): Bund[] {
  const r = resolve(p), tanks = r.equipment.filter(e => e.type === 'tank'), cfg = p.farm?.bunds ?? [], least = rule(p, 'bund.shell'), k = p.rack; if (!tanks.length) return [];
  let groups = cfg.map(c => ({ cfg: c as FarmConfig['bunds'] extends (infer B)[] | undefined ? B | undefined : never, tanks: tanks.filter(t => c.tanks.includes(t.id)) })).filter(g => g.tanks.length);
  const min = (ts: REq[]) => ts.map(t => grow(ring(t), least)).reduce(join);
  for (const t of tanks) if (!groups.some(g => g.tanks.includes(t))) groups.push({ cfg: undefined, tanks: [t] });
  for (let again = true; again;) { again = false; // tanks that stand too close for two walls share one
    for (let i = 0; i < groups.length && !again; i++) for (let j = i + 1; j < groups.length && !again; j++) if (!groups[i].cfg && !groups[j].cfg && hits(min(groups[i].tanks), min(groups[j].tanks))) { groups[i] = { cfg: undefined, tanks: [...groups[i].tanks, ...groups[j].tanks] }; groups = groups.filter((_, n) => n !== j); again = true; } }
  const fixed = r.equipment.filter(e => e.type !== 'tank' && !isNode(e.type)).map(e => grow(footprintOf(e), 1.5)); if (p.lines.length) fixed.push({ x0: k.e0 - 1, x1: k.e1 + 1, y0: k.n - k.width / 2 - 1, y1: k.n + k.width / 2 + 1 });
  const own = (g: (typeof groups)[number]): Rect | null => g.cfg?.rect ? { x0: g.cfg.rect[0], y0: g.cfg.rect[1], x1: g.cfg.rect[2], y1: g.cfg.rect[3] } : null, done: (Rect | null)[] = groups.map(own);
  return groups.map((g, i) => {
    const largest = [...g.tanks].sort((a, b) => b.dims.vol - a.dims.vol)[0], others = g.tanks.filter(t => t !== largest).reduce((s, t) => s + plinth(t), 0), need = largest.dims.vol * rule(p, 'bund.pct') / 100, free = rule(p, 'bund.free'), aim = (g.cfg?.wall ?? rule(p, 'bund.target')) - free, room = Math.max(least, Math.max(...g.tanks.map(t => t.dims.H)) * 0.5);
    let q = done[i], blocked = false;
    if (!q) {
      q = min(g.tanks); q = { x0: Math.floor(q.x0 * 2) / 2, y0: Math.floor(q.y0 * 2) / 2, x1: Math.ceil(q.x1 * 2) / 2, y1: Math.ceil(q.y1 * 2) / 2 };
      const stop = [...fixed, ...groups.flatMap((o, j) => j === i ? [] : [grow(done[j] ?? min(o.tanks), 1)])], base = min(g.tanks), full = (x: Rect) => ((x.x1 - x.x0) * (x.y1 - x.y0) - others) * aim >= need;
      // Push the sides out evenly until the volume fits and spills land inside; a side stops at the first obstacle
      for (let moved = true, n = 0; moved && n < 400; n++) { moved = false; for (const [s, d] of [['x0', -1], ['y0', -1], ['x1', 1], ['y1', 1]] as const) { if (full(q) && Math.abs(q[s] - base[s]) + least >= room) continue; const t: Rect = { ...q, [s]: q[s] + d * 0.5 }; if (stop.some(o => hits(t, o) && !hits(q!, o))) continue; q = t; moved = true; } }
      done[i] = q; blocked = !full(q);
    }
    const area = (q.x1 - q.x0) * (q.y1 - q.y0), floor = area - others, wall = g.cfg?.wall ?? Math.max(0.6, r1(up(need / Math.max(1, floor) + free, 0.1)));
    return { id: g.cfg?.id ?? `auto:${g.tanks[0].id}`, name: g.cfg?.name ?? `Bund ${g.tanks.map(t => t.tag).join(', ')}`, tanks: g.tanks, rect: q, wall, floor, area, need, have: floor * Math.max(0, wall - free), largest, clear: Math.min(...g.tanks.map(t => { const a = ring(t); return Math.min(a.x0 - q!.x0, a.y0 - q!.y0, q!.x1 - a.x1, q!.y1 - a.y1); })), ownRect: !!g.cfg?.rect, ownWall: g.cfg?.wall !== undefined, blocked };
  }).sort((a, b) => a.rect.x0 - b.rect.x0 || a.rect.y0 - b.rect.y0);
}

// ---------------------------------------------------------------- Spacing
export interface Spacing { a: REq; b: REq; gap: number; need: number; rule: string; ok: boolean }
const crude = (p: Project, e: REq) => /crude/i.test(e.service) || resolve(p).lines.some(l => (l.from.eq === e.id || l.to.eq === e.id) && Object.keys(l.stream.comp).some(n => /crude/i.test(n)));
export const hazardOfTank = (p: Project, e: REq) => fire(p).hazards.find(h => h.eq.id === e.id)?.hazard ?? 'none';
export function spacing(p: Project): Spacing[] {
  const t = tanksOf(p), o: Spacing[] = [], least = rule(p, 'gap.min'), hz = new Map(t.map(e => [e.id, hazardOfTank(p, e)]));
  for (let i = 0; i < t.length; i++) for (let j = i + 1; j < t.length; j++) {
    const a = t[i], b = t[j], gap = Math.hypot(a.e - b.e, a.n - b.n) - (a.dims.D + b.dims.D) / 2, burn = hz.get(a.id) !== 'none' && hz.get(b.id) !== 'none', big = Math.max(a.dims.D, b.dims.D) > 45, float = roofOf(a) > 0 && roofOf(b) > 0, light = hz.get(a.id) === 'flammable' || hz.get(b.id) === 'flammable';
    const key = float || big && !light ? (big ? 'gap.floatBig' : 'gap.float') : big ? 'gap.fixedBig' : 'gap.fixed', k = rule(p, key), need = burn ? Math.max(least, k * (a.dims.D + b.dims.D)) : least;
    if (gap < Math.max(need * 2, 40)) o.push({ a, b, gap, need, rule: burn ? `${f(k)} x (D1 + D2), ${float ? 'floating' : 'fixed'} roof` : 'Least distance; not both hold liquid that burns', ok: gap >= need - 0.01 });
  }
  return o;
}
export interface Setback { tank: REq; prop: number; bldg: number; basis: string; near: { name: string; gap: number } | null; propGap: number | null }
export function setbacks(p: Project): Setback[] {
  const rooms = fire(p).rooms, b = p.farm?.property;
  return tanksOf(p).filter(e => hazardOfTank(p, e) !== 'none').map(e => {
    const k = roofOf(e) ? 'float' : crude(p, e) ? 'crude' : 'fixed', D = e.dims.D, near = rooms.map(q => ({ name: q.name, gap: Math.hypot(Math.max(0, Math.abs(q.e - e.e) - q.L / 2), Math.max(0, Math.abs(q.n - e.n) - q.W / 2)) - D / 2 })).sort((x, y) => x.gap - y.gap)[0] ?? null;
    return { tank: e, prop: Math.max(1.5, rule(p, `prop.${k}`) * D), bldg: Math.max(1.5, rule(p, `bldg.${k}`) * D), basis: { float: 'Floating roof', crude: 'Fixed roof, crude oil', fixed: 'Fixed roof' }[k], near, propGap: b ? Math.min(e.e - b[0], e.n - b[1], b[2] - e.e, b[3] - e.n) - D / 2 : null };
  });
}

// ---------------------------------------------------------------- Shell and nozzles
export const courses = (e: REq): Course[] => shellCourses(e.dims.D, e.dims.H, e.dims.sg, e.dims.Sd, e.dims.ca, e.dims.course);
export interface TankNozzle { mark: string; qty: number; nps: string; rating: string; service: string; /** centre above the bottom, m; null on the roof */ el: number | null; /** degrees clockwise from plant north, first one */ deg: number; note?: string }
/** Nominal size for a free vent with 20 mbar across it, discharge coefficient 0.5. The vent maker's curve decides. */
function ventSize(q: number): [number, number] { for (let n = 1; n < 9; n++) for (const d of [3, 4, 6, 8, 10, 12]) if (0.5 * Math.PI * (d * 0.0254) ** 2 / 4 * 55.7 * 3600 * n >= q) return [n, d]; return [Math.ceil(q / 7300), 12]; }
const manhole = (q: number): [number, number] => { for (let n = 1; n < 9; n++) for (const d of [20, 24]) if (0.5 * Math.PI * (d * 0.0254) ** 2 / 4 * 55.7 * 3600 * n >= q) return [n, d]; return [Math.ceil(q / 29000), 24]; };
export function tankNozzles(p: Project, e: REq): TankNozzle[] {
  const r = resolve(p), { D, H } = e.dims, kind = roofOf(e), o: TankNozzle[] = [], ls = r.lines.filter(l => l.from.eq === e.id || l.to.eq === e.id), deg = (dx: number, dy: number) => Math.round((Math.atan2(dx, dy) * 180 / Math.PI + 360) % 360), z = fire(p).zones.find(q => q.tank?.eq.id === e.id)?.tank;
  ls.forEach((l, i) => { const inn = l.to.eq === e.id, nz = e.nozzles.find(q => q.line === l.id && q.port === (inn ? l.to.port : l.from.port))!; o.push({ mark: `N${i + 1}`, qty: 1, nps: npsLabel(inn ? l.ends.to : l.ends.from), rating: `Class ${l.rating} RF`, service: `${inn ? 'Inlet' : 'Outlet'}, line ${l.tag}`, el: r1(nz.pos[2] - e.el), deg: deg(nz.dir[0], nz.dir[1]), note: inn && nz.pos[2] - e.el < 2 && !e.dims.aqueous ? 'Low inlet; keep below 1 m/s until covered' : undefined }); });
  const base = o[0]?.deg ?? 270, at = (a: number) => Math.round((base + a + 720) % 360), add = (mark: string, qty: number, nps: string, service: string, el: number | null, a: number, note?: string, rating = 'Class 150 RF') => { if (qty) o.push({ mark, qty, nps, rating, service, el, deg: at(a), note }); };
  const g = gradeOf(p, e.id); if (g) { add('SD', 1, D <= 20 ? '3' : '4', 'Sump drain, from the centre of the sloped floor', 0.3, 45, 'To the product recovery vessel'); add('SP', 3, '1/2', 'Sample lines from top, middle and bottom', 1.2, 52, 'Stainless steel, closed sampler'); if (g === 'jet') add('FS', 1, '2', 'Position cable of the floating suction', null, 95, 'Arm on the outlet nozzle, bonded to the shell'); } else add('DR', D > 30 ? 2 : 1, D <= 8 ? '2' : D <= 20 ? '3' : D <= 35 ? '4' : '6', 'Water draw-off with sump', 0.3, 45);
  add('M', D <= 12 ? 1 : D <= 40 ? 2 : 3, '24', 'Shell manway', 0.75, 60, 'Usual practice for the diameter', 'API 650 cover');
  if (D >= 18) add('CO', D > 45 ? 2 : 1, '36 x 48 in', 'Flush cleanout door', 0, 115, undefined, 'API 650 cover');
  if (e.dims.mixers) add('MX', e.dims.mixers, '30', `Side-entry mixer, ${f(e.motor)} kW`, 1, 85, 'Spread over a 90 degree sector');
  add('LT', 1, '8', kind === 2 ? 'Level gauge on the guide pole' : 'Level gauge, in a stilling pipe', null, 200); add('LZ', 1, '8', kind === 2 ? 'High-high level switch, on the platform' : 'High-high level, independent', null, 210); add('TT', 1, '2', 'Averaging temperature', kind === 2 ? 1.2 : null, 215);
  add('GH', 1, '8', kind === 2 ? 'Gauge and sample hatch on the guide pole' : 'Gauge and sample hatch', null, 205);
  if (!kind) {
    const dv = relief(p).devices.filter(q => q.eqId === e.id), pv = dv.find(q => q.fn === 'PVRV')?.gov?.vent, er = dv.find(q => q.fn === 'ERV')?.gov?.vent;
    if (pv) { const [n, d] = ventSize(pv); add('PV', n, String(d), 'Pressure / vacuum vent', null, 20, `${f(pv)} Nm3/h air in total; first estimate`); }
    if (er) { const [n, d] = manhole(er); add('EV', n, String(d), 'Emergency vent, weight-loaded cover', null, 340, `${f(er)} Nm3/h air in total, or a frangible roof joint`, 'Cover'); }
    add('RM', D <= 12 ? 1 : 2, '24', 'Roof manway', null, 150, undefined, 'API 650 cover');
  } else if (kind === 1) {
    const n = Math.max(4, Math.ceil(Math.PI * D / 10)), A = 0.06 * D / n; add('CV', n, `${Math.round(A * 1e4)} cm2 each`, 'Circulation vent at the top of the shell', r1(H - 0.3), 15, 'At most 10 m apart', 'Screened opening'); add('CC', 1, '8', 'Centre vent on the fixed roof', null, 0, 'At least 300 cm2'); add('RM', D <= 12 ? 1 : 2, '24', 'Roof manway', null, 150, undefined, 'API 650 cover'); add('DM', D <= 30 ? 1 : 2, '24', 'Deck manway', null, 160, 'On the floating deck'); add('BV', D <= 30 ? 1 : 2, '10', 'Bleeder vent, opens when the deck lands', null, 170, 'On the floating deck, sized for full pump flow');
  } else {
    const A = Math.PI * D * D / 4; add('RD', A > 1000 ? 2 : 1, D <= 36 ? '4' : '6', 'Roof drain through the shell, with check valve on the roof', 0.4, 75, 'Hose or jointed pipe inside'); add('BV', D <= 30 ? 1 : 2, '10', 'Bleeder vent, opens when the roof lands', null, 170, 'On the floating roof, sized for full pump flow'); add('RV', 1, '6', 'Rim vent', null, 175, 'With a mechanical shoe seal'); add('RM', D <= 30 ? 1 : 2, '30', 'Roof manway', null, 150, 'On the floating roof', 'API 650 cover'); add('PM', Math.max(6, Math.ceil(Math.PI * D / 8)), '20', 'Pontoon manway', null, 5, 'One for each compartment', 'Cover');
  }
  if (z) { const q = z.perChamber; add(rimSeal(e) ? 'FM' : 'FC', z.chambers, q <= 600 ? '3' : q <= 1200 ? '4' : '6', rimSeal(e) ? 'Rim seal foam outlet' : 'Foam chamber', r1(H - 0.3), 10, `${f(q)} L/min each`); }
  add('EB', Math.max(2, Math.ceil(Math.PI * D / 30)), '-', 'Earthing boss', 0.4, 30, 'At most 30 m apart', 'Stainless steel');
  return o;
}
/** Roof and seal facts for the datasheet and drawing */
export function roofFacts(e: REq): [string, string][] {
  const { D, H } = e.dims, k = roofOf(e), A = Math.PI * D * D / 4, legs = Math.max(6, Math.ceil(A / 27));
  const cone: [string, string][] = [['Roof slope', '1:6, or self-supporting dome'], ['Roof plate', '5 mm plus corrosion allowance'], ['Roof support', D <= 18 ? 'Self-supporting or on rafters' : 'Rafters and columns']];
  if (!k) return [['Roof', ROOF[0]], ...cone, ['Roof to shell joint', 'Frangible to API 650 where the size allows'], ['Venting', 'Pressure / vacuum vents and emergency vent, API 2000']];
  const deck: [string, string][] = [['Rim seal', `Primary ${k === 2 ? 'mechanical shoe' : 'mechanical shoe or liquid-mounted'}, plus rim-mounted secondary seal`], ['Rim gap', '200 mm nominal'], ['Deck legs', `${legs}, about one for every 27 m2`], ['Lowest working level', `${f(e.dims.hmin)} m, deck on its operating legs`], ['Highest level', `${f(e.dims.hmax)} m, leaves ${f(H - e.dims.hmax)} m for the deck and seal`], ['Anti-rotation', 'Guide pole with gasketed sliding cover'], ['Bonding', 'Shunts or cables from deck to shell']];
  return k === 1 ? [['Roof', `${ROOF[0]} with internal floating deck`], ...cone, ['Floating deck', `${DECK[e.params.deck === 1 ? 1 : 0]}, API 650 Annex H`], ...deck, ['Venting', 'Open circulation vents, API 650 Annex H; no pressure vents']] : [['Roof', `${ROOF[2]}${D <= 15 ? ', double deck' : ', single deck with annular pontoon'}, API 650 Annex C`], ['Deck plate', '5 mm'], ...deck, ['Top of shell', 'Open, stiffened by a wind girder that serves as walkway'], ['Roof drainage', `${f(A * 0.05)} m3/h at 50 mm/h rain`], ['Access', 'Spiral stair, gauger platform and rolling ladder']];
}

// ---------------------------------------------------------------- Checks
export interface FarmIssue { level: 'error' | 'warning' | 'info'; subject: string; text: string }
export function farmChecks(p: Project): FarmIssue[] {
  const o: FarmIssue[] = [], r = resolve(p), add = (level: FarmIssue['level'], subject: string, text: string) => o.push({ level, subject, text }), bs = bunds(p), max = rule(p, 'bund.max'), least = rule(p, 'bund.shell');
  for (const s of spacing(p)) if (!s.ok) add('warning', `${s.a.tag} / ${s.b.tag}`, `Shells are ${f(s.gap)} m apart; ${f(s.need)} m is wanted (${s.rule})`);
  for (const b of bs) {
    if (b.have < b.need - 0.5) add('error', b.name, `Holds ${f(b.have)} m3; ${f(b.need)} m3 is needed for ${b.largest.tag}`);
    if (b.wall > max + 1e-6) add('warning', b.name, `Wall is ${f(b.wall)} m high, above ${f(max)} m. ${b.ownRect ? 'Make the bund larger' : 'Give it more room'}, or plan for safe access and escape`);
    if (b.clear < least - 0.01) add('warning', b.name, `A tank stands ${f(Math.max(0, b.clear))} m from the wall; keep ${f(least)} m`);
    for (const e of r.equipment) if (e.type !== 'tank' && !isNode(e.type) && hits(footprintOf(e), b.rect)) add('warning', b.name, `${e.tag} stands inside the bund. Move it out, or change the bund`);
    if (p.lines.length && hits({ x0: p.rack.e0, x1: p.rack.e1, y0: p.rack.n - p.rack.width / 2, y1: p.rack.n + p.rack.width / 2 }, b.rect)) add('warning', b.name, 'The pipe rack crosses the bund');
    const hz = b.tanks.map(t => hazardOfTank(p, t)); if (b.tanks.length > 1 && hz.includes('none') && hz.some(h => h !== 'none')) add('info', b.name, 'Tanks with and without flammable liquid share this bund');
  }
  for (let i = 0; i < bs.length; i++) for (let j = i + 1; j < bs.length; j++) if (hits(bs[i].rect, bs[j].rect)) add('error', `${bs[i].name} / ${bs[j].name}`, 'The bunds overlap');
  for (const s of setbacks(p)) { if (s.propGap !== null && s.propGap < s.prop - 0.01) add('warning', s.tank.tag, `${f(s.propGap)} m from the property line; ${f(s.prop)} m is wanted (${s.basis})`); if (s.near && s.near.gap < s.bldg - 0.01) add('warning', s.tank.tag, `${f(s.near.gap)} m from ${s.near.name.toLowerCase()}; ${f(s.bldg)} m is wanted`); }
  for (const e of r.equipment.filter(q => q.type === 'tank')) {
    const k = roofOf(e), ls = r.lines.filter(l => (l.from.eq === e.id || l.to.eq === e.id) && streamHazard(l).h !== 'none'), pv = Math.max(0, ...ls.map(l => l.stream.pv ?? 0));
    if (k && pv > 0.76) add('warning', e.tag, `Vapour pressure ${f(pv)} bar(a) is too high for a floating roof; 0.76 bar(a) is the usual limit`); else if (!k && pv > 0.76) add('warning', e.tag, `Vapour pressure ${f(pv)} bar(a) is too high for an atmospheric tank. Stabilise the liquid or use a pressure tank`); else if (!k && pv > 0.1) add('info', e.tag, `Vapour pressure is ${f(pv)} bar(a). A floating roof or vapour recovery would cut the losses`);
    if (k) for (const l of r.lines.filter(q => q.to.eq === e.id)) if (l.stream.phase !== 'L') add('warning', e.tag, `Stream ${l.no} carries gas. A floating roof cannot vent it`);
    if (k === 1 && e.dims.D > 60) add('info', e.tag, 'Internal floating roofs above 60 m are rare; check the fixed roof design');
  }
  return o;
}
