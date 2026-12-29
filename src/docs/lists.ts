/** Lists and schedules extracted from the model. */
import type { Project } from '../core/types';
import { isNode, isTank } from '../core/types';
import { resolve, rhoOf, type REq } from '../core/resolve';
import { legs, mto, piping, pumpItems } from '../core/piping';
import { handBom } from '../core/isoedit';
import { controlValves, flowState } from '../core/cv';
import { turndown } from '../core/valve';
import { fluid, npsLabel, pipeClass, PIPE_CLASSES } from '../core/data';
import { sig } from '../core/calc';
import { contingencies, relief } from '../core/relief';
import { auxiliaries, hydrant } from '../core/avia';
import { site } from '../core/site';
import { CATALOG, isRotating, isVessel } from '../core/catalog';
import { instTag, trips } from '../core/rules';
import { table, note, type Doc } from './doc';
import { KIND, fire } from '../core/fire';
import { inPhase, docNumber, pidKey } from './register';

const f = sig, r1 = (x: number) => Math.round(x * 10) / 10;
export const majors = (p: Project): REq[] => resolve(p).equipment.filter(e => !isNode(e.type));
export const designText = (e: REq) => isTank(e.type) ? `Atmospheric / ${e.dt}` : e.sides ? e.sides.map(s => `${f(s.dp)} / ${s.dt}`).join('; ') : `${f(e.dp)} / ${e.dt}`;

export const equipmentList = (p: Project): Doc => ({ key: 'EQL', title: 'Equipment list', landscape: true, blocks: [table(
  ['Tag', 'Service', 'Type', 'Size / rating', 'Operating barg / degC', 'Design barg / degC', 'Material', 'Motor kW', 'Empty t', 'Operating t', 'P&ID'],
  majors(p).map(e => [e.fullTag, e.service, CATALOG[e.type].name, e.summary.map(s => s[1]).join(', '), `${f(e.opP)} / ${f(e.opT)}`, designText(e), e.material, e.motor || '-', r1(e.massEmpty / 1000), r1(e.massOp / 1000), docNumber(p, pidKey(e.tag))]))] });

export const lineList = (p: Project): Doc => { const pp = piping(p); return { key: 'LL', title: 'Line list', landscape: true, blocks: [table(
  ['Line number', 'From', 'To', 'Fluid', 'Phase', 'NPS', 'Sch', 'Wall mm', 'Flow kg/h', 'Oper. barg / degC', 'Design barg / degC', 'Test barg', 'v m/s', 'dP bar/100 m', 'Insul.', 'Length m'],
  resolve(p).lines.map(l => [l.tag, l.fromEq.tag, l.toEq.tag, fluid(l.fluid).name, l.stream.phase, npsLabel(l.size), l.sch, r1(l.thk), Math.round(l.stream.flow), `${f(l.stream.p)} / ${l.stream.t}`, `${f(l.dp)} / ${l.dt}`, f(l.testP), f(l.hyd.v), f(l.hyd.dp100), l.insulation, r1(legs(pp.runs.get(l.id)!).reduce((s, g) => s + g.length, 0))])), note('Phase: L liquid, V vapour, M mixed. Insulation: N none, H heat conservation, C cold, P personnel protection. Length is along the routed centreline and includes the standby pump branch.')] }; };

const VN: Record<string, string> = { gate: 'Gate valve', globe: 'Globe valve', ball: 'Ball valve', butterfly: 'Butterfly valve', check: 'Check valve', strainer: 'Strainer', blind: 'Spectacle blind' };
export const valveList = (p: Project): Doc => ({ key: 'VL', title: 'Valve list', landscape: true, blocks: [table(['Tag', 'Type', 'NPS', 'Rating', 'Piping class', 'Line number', 'Design barg / degC', 'End connection'],
  resolve(p).lines.flatMap(l => { const side = l.toEq.type === 'pump' && l.toEq.spared ? 'to' as const : l.fromEq.type === 'pump' && l.fromEq.spared ? 'from' as const : null; return [...l.items, ...(side ? pumpItems(l, side).map(i => ({ ...i, tag: `${i.tag}B` })) : [])].filter(i => VN[i.kind]).map(i => [i.tag, VN[i.kind], npsLabel(l.size), `Class ${l.rating}`, l.clsCode, l.tag, `${f(l.dp)} / ${l.dt}`, 'Flanged RF']); })), note('Tags ending in B serve the standby pump.')] });

export const mtoDoc = (p: Project): Doc => { const m = mto(p), hand = handBom(p); return { key: 'MTO', title: 'Piping material take-off', landscape: true, blocks: [
  table(['Item', 'Description', 'Size', 'Class', 'Quantity', 'Unit', 'Mass kg'], m.map(x => [x.item, x.desc, x.size, x.cls, x.qty, x.unit, Math.round(x.mass)])),
  ...(hand.length ? [table(['Isometric', 'Item', 'Description', 'Size', 'From the model', 'Issued', 'Unit', 'Reason'], hand.map(x => [x.line, x.item, x.desc, x.size, x.auto ?? 'Not in model', x.qty, x.unit, x.why || '-']), 'Quantities set by hand')] : []),
  note(`Net quantities from the routed 3D model; total about ${f(m.reduce((s, x) => s + x.mass, 0) / 1000)} t. Add wastage and growth allowances before purchase. Standby pump piping, reducers, vents, drains and instrument connections are included. Supports, steam traps and sample points are not. Masses of fittings and valves are estimates.`)] }; };

export const instrumentIndex = (p: Project): Doc => { const r = resolve(p); const loc = { field: 'Field', dcs: 'DCS', sis: 'SIS', local: 'Local' };
  const rows = p.instruments.map(i => { const on = i.on.kind === 'eq' ? r.eq.get(i.on.id)?.tag : r.line.get(i.on.id)?.tag; return [instTag(i), i.service, on ?? '-', loc[i.loc], i.loop, i.acts ?? '-'] as (string | number)[]; });
  const els = r.lines.flatMap(l => l.items.filter(i => ['cv', 'sdv', 'fe'].includes(i.kind)).map(i => [i.tag, { cv: 'Control valve', sdv: 'Shutdown valve', fe: 'Flow element' }[i.kind as 'cv'], l.tag, 'Field', i.loop ?? i.tag.split('-')[1], i.fail ? `Fail ${{ FC: 'closed', FO: 'open', FL: 'locked' }[i.fail]}` : '-']));
  return { key: 'IL', title: 'Instrument index', landscape: true, blocks: [table(['Tag', 'Service', 'Line / equipment', 'Location', 'Loop', 'Final element / action'], [...rows, ...els].sort((a, b) => Number(a[4]) - Number(b[4])))] }; };

export interface Io { tag: string; service: string; type: 'AI' | 'AO' | 'DI' | 'DO'; system: string; signal: string; loop?: string; /** plan position, m; missing for points wired inside the switchroom or a panel */ at?: [number, number] }
export function ioPoints(p: Project): Io[] {
  const r = resolve(p), o: Io[] = [], at = (kind: 'eq' | 'line', id: string, side: 'from' | 'to' = 'from'): [number, number] => { const l = kind === 'line' ? r.line.get(id) : undefined, end = l && (isNode(l[side === 'from' ? 'fromEq' : 'toEq'].type) && !isNode(l[side === 'from' ? 'toEq' : 'fromEq'].type) ? (side === 'from' ? l.toEq : l.fromEq) : side === 'from' ? l.fromEq : l.toEq), e = end ?? r.eq.get(id); return e ? [e.e, e.n] : [p.rack.e0, p.rack.n]; };
  for (const i of p.instruments) if (i.loc === 'field') o.push({ loop: i.loop, at: at(i.on.kind, i.on.id), tag: instTag(i), service: i.service, type: i.fn.endsWith('SHH') ? 'DI' : 'AI', system: /Z/.test(i.fn) || i.fn === 'VT' ? 'SIS' : 'DCS', signal: i.fn.endsWith('SHH') ? '24 V DC contact' : '4-20 mA HART' });
  for (const l of r.lines) for (const i of l.items) {
    const xy = at('line', l.id, i.side), loop = i.loop ?? i.tag.split('-')[1]; if (i.kind === 'cv') o.push({ loop, at: xy, tag: i.tag, service: l.tag, type: 'AO', system: 'DCS', signal: '4-20 mA HART' });
    if (i.kind === 'sdv') o.push({ loop, at: xy, tag: i.tag, service: `${l.tag}, solenoid`, type: 'DO', system: 'SIS', signal: '24 V DC' }, { loop, at: xy, tag: i.tag.replace('SDV', 'ZSO'), service: `${i.tag} open`, type: 'DI', system: 'SIS', signal: '24 V DC contact' }, { loop, at: xy, tag: i.tag.replace('SDV', 'ZSC'), service: `${i.tag} closed`, type: 'DI', system: 'SIS', signal: '24 V DC contact' });
  }
  for (const m of loads(p).filter(x => x.motor && x.eq)) { o.push({ tag: `${m.tag}-RUN`, service: 'Motor running', type: 'DI', system: 'DCS', signal: 'MCC contact' }, { tag: `${m.tag}-FLT`, service: 'Motor fault', type: 'DI', system: 'DCS', signal: 'MCC contact' }, { tag: `${m.tag}-CMD`, service: 'Start / stop command', type: 'DO', system: 'DCS', signal: '24 V DC' }, { tag: `${m.tag}-ESD`, service: 'Trip', type: 'DO', system: 'SIS', signal: '24 V DC' }); if (m.vsd) o.push({ tag: `SC-${m.tag}`, service: 'Speed reference', type: 'AO', system: 'DCS', signal: '4-20 mA' }); }
  const x = fire(p), fg = (tag: string, service: string, type: Io['type'], signal: string, xy?: [number, number]) => o.push({ tag, service, type, system: 'F&G', signal, ...(xy && { at: xy }) });
  for (const i of x.items) { if (i.kind === 'flame' || i.kind === 'gas') fg(i.tag, KIND[i.kind].name, 'AI', '4-20 mA HART', [i.e, i.n]); if (i.kind === 'mcp') fg(i.tag, KIND.mcp.name, 'DI', '24 V DC supervised', [i.e, i.n]); if (i.kind === 'siren') fg(i.tag, KIND.siren.name, 'DO', '24 V DC supervised', [i.e, i.n]); }
  for (const d of x.deluges) { fg(`XV-${d.tag}`, `${d.tag} solenoid`, 'DO', '24 V DC supervised', [d.e, d.n]); fg(`PSH-${d.tag}`, `${d.tag} flowing`, 'DI', '24 V DC supervised', [d.e, d.n]); }
  for (let i = 0; i < x.station.pumps.count; i++) for (const s of ['RUN', 'FLT', 'AUTO']) fg(`P-F${p.area + 1 + i}-${s}`, `Fire pump ${{ RUN: 'running', FLT: 'fault', AUTO: 'in automatic' }[s]}`, 'DI', 'Controller contact');
  for (const t of x.station.tanks) fg(`LT-${t.tag}`, `${t.tag} level`, 'AI', '4-20 mA HART', [t.e, t.n]); fg('PT-FWM', 'Fire main pressure', 'AI', '4-20 mA HART', [x.station.house.e, x.station.house.n]); fg('ESD-FG', 'Fire and gas trip to SIS', 'DO', '24 V DC');
  // Apron hydrant system
  const h = hydrant(p); if (h) {
    const put = (tag: string, service: string, type: Io['type'], system: string, signal: string, xy: [number, number]) => o.push({ tag, service, type, system, signal, at: xy });
    h.feeds.forEach((q, i) => { const xy = q.pts[Math.min(1, q.pts.length - 1)], k = i + 1; put(`PT-F${k}`, `Hydrant ${q.tag.toLowerCase()}, pressure`, 'AI', 'SIS', '4-20 mA HART', xy); put(`XV-F${k}`, `Hydrant ${q.tag.toLowerCase()}, solenoid`, 'DO', 'SIS', '24 V DC', xy); put(`ZSO-F${k}`, `XV-F${k} open`, 'DI', 'SIS', '24 V DC contact', xy); put(`ZSC-F${k}`, `XV-F${k} closed`, 'DI', 'SIS', '24 V DC contact', xy); });
    for (const q of h.esd) put(q.tag, 'Emergency stop on the apron', 'DI', 'SIS', '24 V DC supervised', [q.e, q.n]); for (const c of h.chambers) put(`LSH-${c.tag}`, `${c.tag}, fuel or water in the chamber`, 'DI', 'DCS', '24 V DC contact', [c.e, c.n]);
  }
  // Site services
  const s = site(p); if (s.on) { const y = (id: string): [number, number] => { const b = s.yard.find(q => q.id === id); return b ? [b.e, b.n] : [p.rack.e0, p.rack.n]; }, put = (tag: string, service: string, type: Io['type'], id: string) => o.push({ tag, service, type, system: 'DCS', signal: type === 'AI' ? '4-20 mA HART' : '24 V DC contact', at: y(id) }); put(`LT-W${p.area + 1}`, 'Drinking water tank level', 'AI', 'water'); put(`FLT-STP${p.area + 1}`, 'Sewage unit fault', 'DI', 'sewage'); put(`RUN-GEN${p.area + 1}`, 'Standby generator running', 'DI', 'gen'); put(`FLT-GEN${p.area + 1}`, 'Standby generator fault', 'DI', 'gen'); put(`LSL-GEN${p.area + 1}`, 'Generator fuel low', 'DI', 'gen'); }
  if (p.lines.length) { const a = s.yard.find(q => q.id === 'air')!; o.push({ tag: `PT-IA${p.area + 1}`, service: 'Instrument air pressure', type: 'AI', system: 'DCS', signal: '4-20 mA HART', at: [a.e, a.n] }); }
  return o;
}
export const ioList = (p: Project): Doc => { const io = ioPoints(p), n = (s: string, t: string) => io.filter(i => i.system === s && i.type === t).length; return { key: 'IO', title: 'I/O list', landscape: true, blocks: [
  table(['System', 'AI', 'AO', 'DI', 'DO', 'Total', 'With 20 % spare'], ['DCS', 'SIS', 'F&G'].map(s => { const t = io.filter(i => i.system === s).length; return [s, n(s, 'AI'), n(s, 'AO'), n(s, 'DI'), n(s, 'DO'), t, Math.ceil(t * 1.2)]; }), 'Summary'),
  table(['Tag', 'Service', 'Type', 'System', 'Signal'], io.map(i => [i.tag, i.service, i.type, i.system, i.signal]), 'Points')] }; };

export interface Load { tag: string; desc: string; rated: number; absorbed: number; kv: number; duty: 'Continuous' | 'Standby' | 'Allowance' | 'Fire only'; motor: boolean; vsd: boolean; kva: number; amps: number; eq?: string }
export function loads(p: Project): Load[] {
  const o: Load[] = [], add = (tag: string, desc: string, rated: number, absorbed: number, duty: Load['duty'], eq?: string, motor = true, vsd = false) => {
    if (!rated) return; const mv = rated >= 200, kv = mv ? p.basis.voltageMV / 1000 : p.basis.voltageLV / 1000, eff = rated < 5 ? 0.86 : rated < 50 ? 0.92 : 0.95, pf = 0.86, kva = motor ? absorbed / eff / pf : absorbed / 0.9;
    o.push({ tag, desc, rated, absorbed, kv, duty, motor, vsd, kva, amps: (motor ? rated / eff / pf : rated / 0.9) / (Math.sqrt(3) * kv), eq });
  };
  for (const e of majors(p)) {
    const vsd = p.instruments.some(i => i.acts === `SC-${e.tag}`);
    if (e.type === 'pump') { add(e.spared ? `${e.tag}A` : e.tag, e.service, e.motor, e.absorbed, 'Continuous', e.id); if (e.spared) add(`${e.tag}B`, e.service, e.motor, e.absorbed, 'Standby', e.id); }
    else if (e.type === 'compressor') add(e.tag, e.service, e.motor, e.absorbed, 'Continuous', e.id, true, vsd);
    else if (e.type === 'aircooler') for (const s of ['A', 'B']) add(`${e.tag}-M${s}`, `${e.service}, fan ${s}`, e.motor, e.absorbed / 2, 'Continuous', e.id, true, vsd);
    else if (e.type === 'tank' && e.dims.mixers) for (let i = 0; i < e.dims.mixers; i++) add(`${e.tag}-M${'ABCDEFGH'[i] ?? i + 1}`, `${e.service}, side-entry mixer`, e.motor, e.absorbed, 'Continuous', e.id);
    else if (e.type === 'reactor') add(`${e.tag}-M`, `${e.service}, agitator`, e.motor, e.absorbed, 'Continuous', e.id);
  }
  for (const a of auxiliaries(p)) if (a.motor) add(a.tag, a.what, a.motor, a.motor * 0.75, 'Continuous', undefined, a.group !== 'Hydrant system');
  const fx = fire(p), u = fx.station.pumps; for (let i = 0; i < u.duty; i++) add(`P-F${p.area + 1 + 2 * i}`, 'Electric fire pump', u.motor, u.motor * 0.9, 'Fire only'); add(`P-F${p.area + 9}`, 'Jockey pump', u.jockey.motor, u.jockey.motor * 0.8, 'Continuous');
  if (p.lines.length) { add('LP-1', 'Lighting and small power', 30, 30, 'Allowance', undefined, false); add('UPS-1', 'Control and safety systems UPS', 20, 20, 'Allowance', undefined, false); if (fx.zones.length) add('FGP-1', 'Fire and gas panel', 5, 3, 'Allowance', undefined, false); }
  const u2 = site(p).u; if (p.lines.length) { add(`IA-${p.area + 1}A`, 'Instrument air compressor', u2.air.motor, u2.air.motor * 0.8, 'Continuous'); add(`IA-${p.area + 1}B`, 'Instrument air compressor', u2.air.motor, u2.air.motor * 0.8, 'Standby'); }
  if (site(p).on) { add('DB-1', 'Building services', u2.services, u2.services * 0.7, 'Allowance', undefined, false); add('RL-1', 'Road and area lighting', Math.ceil(u2.light.kw), u2.light.kw, 'Allowance', undefined, false); }
  return o;
}
export function transformer(p: Project) { const d = loads(p).filter(l => l.kv <= 1 && l.duty !== 'Standby').reduce((s, l) => s + l.kva, 0); return { demand: d, kva: [100, 160, 250, 400, 630, 800, 1000, 1250, 1600, 2000, 2500, 3150].find(x => x >= d * 1.25) ?? Math.ceil(d * 1.25 / 500) * 500 }; }
export const loadList = (p: Project): Doc => { const l = loads(p), t = transformer(p); return { key: 'ELL', title: 'Electrical load list', landscape: true, blocks: [
  table(['Tag', 'Description', 'Duty', 'Voltage kV', 'Rated kW', 'Absorbed kW', 'Demand kVA', 'Full-load A', 'Drive'], l.map(x => [x.tag, x.desc, x.duty, x.kv, x.rated, r1(x.absorbed), x.duty === 'Standby' ? 0 : r1(x.kva), r1(x.amps), x.vsd ? 'VSD' : x.motor ? 'DOL' : '-'])),
  table(['Total', 'Value'], [['Running demand, kVA', Math.round(l.filter(RUNS).reduce((s, x) => s + x.kva, 0))], ['Demand with fire pump running, kVA', Math.round(l.filter(x => x.duty !== 'Standby').reduce((s, x) => s + x.kva, 0))], ['LV demand, kVA', Math.round(t.demand)], ['Selected transformer, kVA', t.kva]], 'Summary'),
  note('The transformer covers the electric fire pump on top of the running load. Fire pumps have their own feeder from ahead of the main breaker. Motors of 200 kW and above are fed at medium voltage. Power factor 0.86 and motor efficiency by size are assumed. Lighting and UPS are allowances.')] }; };

const AMP: [number, number][] = [[2.5, 32], [4, 42], [6, 54], [10, 75], [16, 100], [25, 127], [35, 158], [50, 192], [70, 246], [95, 298], [120, 346], [150, 399], [185, 456], [240, 538]];
export const cableSchedule = (p: Project): Doc => ({ key: 'CABLE', title: 'Power cable schedule', landscape: true, blocks: [table(['Cable', 'From', 'To', 'Voltage kV', 'Current A', 'Conductors', 'Length m', 'Volt drop %'],
  loads(p).map((l, i) => {
    const e = p.equipment.find(q => q.id === l.eq), len = e ? Math.round(Math.abs(e.e - p.rack.e0) + Math.abs(e.n - p.rack.n) + 25) : 30; let runs = 1, c = AMP.find(a => a[1] * 0.8 >= l.amps); while (!c && runs < 6) { runs++; c = AMP.find(a => a[1] * 0.8 * runs >= l.amps); }
    const vd = (a: number) => Math.sqrt(3) * l.amps * len * (0.0225 / a * 0.86 + 0.00008 * 0.51) / runs / (l.kv * 1000) * 100; let k = AMP.indexOf(c ?? AMP[13]); while (vd(AMP[k][0]) > 3 && k < 13) k++;
    return [`PC-${p.area + i + 1}`, l.kv > 1 ? 'MV switchgear' : `MCC-${p.area + 1}`, l.tag, l.kv, r1(l.amps), `${runs > 1 ? `${runs} x ` : ''}3C+E ${AMP[k][0]} mm2 Cu/XLPE`, len, r1(vd(AMP[k][0]))];
  })), note('First estimate: ampacity for multicore XLPE in air with 0.8 grouping factor, 3 % running volt drop. The switchroom is assumed at the west end of the pipe rack. Short-circuit withstand and motor starting are not checked. MV cables need separate sizing.')] });

export const foundationList = (p: Project): Doc => { const q = 0.613 * p.basis.windSpeed ** 2 / 1e6; return { key: 'FDN', title: 'Foundation loading schedule', landscape: true, blocks: [table(['Tag', 'Service', 'East', 'North', 'Base EL', 'Empty kN', 'Operating kN', 'Hydrotest kN', 'Wind shear kN', 'Wind moment kN.m', 'Minimum bearing area m2'],
  majors(p).map(e => { const b = e.boxes, w = Math.max(...b.map(x => x.max[0] - x.min[0])), d = Math.max(...b.map(x => x.max[1] - x.min[1])), ht = Math.max(...b.map(x => x.max[2])) - e.el, face = Math.max(w, d) * ht, shape = ['vessel_v', 'column', 'tank', 'reactor', 'filter'].includes(e.type) ? 0.7 : 1.2, V = q * 1000 * shape * face, g = 9.81 / 1000, W = Math.max(e.massOp, isVessel(e.type) || isTank(e.type) ? e.massTest : 0) * g; return [e.fullTag, e.service, e.e, e.n, e.el, Math.round(e.massEmpty * g), Math.round(e.massOp * g), Math.round(e.massTest * g), Math.round(V), Math.round(V * ht / 2), r1(W / (p.basis.soilBearing * 0.85))]; }).concat(fire(p).station.tanks.map(t => { const g = 9.81 / 1000, em = Math.PI * t.D * (t.H + t.D / 2) * 0.007 * 7850 * 1.15, full = em + Math.PI * t.D ** 2 / 4 * t.H * 1000, V = q * 1000 * 0.7 * t.D * t.H; return [t.tag, 'Fire water tank', t.e, t.n, 0, Math.round(em * g), Math.round(full * g), Math.round(full * g), Math.round(V), Math.round(V * t.H / 2), r1(full * g / (p.basis.soilBearing * 0.85))]; }))),
  note(`Static wind pressure at ${p.basis.windSpeed} m/s without height, gust or dynamic factors. Seismic loads are not included. Bearing area uses ${p.basis.soilBearing} kPa allowable with 15 % allowance for footing weight, vertical load only. Weights are estimates until vendor data are received. Tank loads act on the full tank base.`)] }; };

export const utilitySummary = (p: Project): Doc => { const r = resolve(p), u = r.lines.filter(l => fluid(l.fluid).utility && r.eq.get(l.from.eq)?.type === 'bl_in'); return { key: 'UTIL', title: 'Utility summary', blocks: [
  table(['Utility', 'Consumer', 'Line', 'Flow kg/h', 'Flow m3/h', 'Supply barg / degC'], u.map(l => [fluid(l.fluid).name, l.toEq.tag, l.tag, Math.round(l.stream.flow), l.stream.phase === 'L' ? r1(l.stream.flow / rhoOf(l.stream)) : '-', `${f(l.stream.p)} / ${l.stream.t}`]), 'Consumers'),
  table(['Utility', 'Total kg/h', 'Design kg/h (+20 %)'], [...new Set(u.map(l => l.fluid))].map(c => { const s = u.filter(l => l.fluid === c).reduce((a, l) => a + l.stream.flow, 0); return [fluid(c).name, Math.round(s), Math.round(s * 1.2)]; }), 'Totals'),
  table(['Power', 'kW'], [['Running absorbed power', Math.round(loads(p).filter(RUNS).reduce((s, l) => s + l.absorbed, 0))], ['Connected power', Math.round(loads(p).reduce((s, l) => s + l.rated, 0))]], 'Electric power')] }; };

const RUNS = (l: Load) => l.duty !== 'Standby' && l.duty !== 'Fire only';
const STATUS = { sized: 'Sized', na: 'Does not apply', data: 'Needs data', skip: 'Excluded by user' };
export const reliefSummary = (p: Project): Doc => { const rf = relief(p), v = rf.devices.filter(d => !d.isVent), t = rf.devices.filter(d => d.isVent); return { key: 'RELIEF', title: 'Relief valve sizing and flare loads', landscape: true, blocks: [
  table(['Valve', 'Protects', 'Set barg', 'Governing case', 'Load kg/h', 'Relieving kPa(a)', 'T degC', 'Area mm2', 'Qty', 'Orifice', 'NPS', 'Type'], v.map(d => [d.tag, d.protects, f(d.set), d.gov?.name ?? 'Open', d.gov ? Math.round(d.gov.W) : '-', d.gov ? Math.round(d.gov.P1) : '-', d.gov ? Math.round(d.gov.T) : '-', d.gov ? f(d.area) : '-', d.count, d.orifice, d.size, d.type]), 'Relief valves'),
  ...(t.length ? [table(['Vent', 'Protects', 'Governing case', 'Capacity Nm3/h air', 'Other cases'], t.map(d => [d.tag, d.protects, d.gov?.name ?? '-', Math.round(d.gov?.vent ?? 0), d.cases.filter(c => c !== d.gov).map(c => `${c.name}: ${c.vent ? Math.round(c.vent) : STATUS[c.status].toLowerCase()}`).join('; ') || '-']), 'Tank vents')] : []),
  table(['Contingency', 'Load kg/h', 'Valves', 'Basis'], contingencies(p).map(c => [c.name, Math.round(c.W), c.valves.join(', '), c.basis]), 'Loads to the flare system'),
  ...(rf.toOthers.length ? [table(['Valve', 'From', 'To, past the battery limit', 'Upstream barg', 'Gas kg/h'], rf.toOthers.map(g => [g.valve, g.from, g.to, f(g.p), Math.round(g.W)]), 'Gas blowby to tell the receiving system about')] : []),
  table(['Valve', 'Case', 'Result', 'Load kg/h', 'Area mm2', 'Reason or remark'], v.flatMap(d => d.cases.map(c => [d.tag, c.name, c === d.gov ? 'Governs' : STATUS[c.status], c.status === 'sized' ? Math.round(c.W) : '-', c.status === 'sized' ? f(c.area) : '-', c.why || c.note || '-'])), 'All cases'),
  note(`Set pressure is the design pressure. Overpressure is 21 % for fire and 10 % otherwise. Back pressure is ${f(p.basis.flareBackP ?? 0.3)} barg. Vapour, liquid and two-phase areas follow API 520 Part I; loads follow API 521; tank vents follow API 2000. Loads use normal flows and simplified properties. Confirm governing cases with a relieving-condition simulation, and check inlet pressure loss, outlet velocity and reaction forces when the piping is fixed.`)] }; };

export const pipeClasses = (p: Project): Doc => { const used = new Set(resolve(p).lines.map(l => l.clsCode)); return { key: 'PMC', title: 'Piping material classes', blocks: PIPE_CLASSES.filter(c => used.has(c.code)).flatMap(c => [{ t: 'kv' as const, title: `Class ${c.code}: ${c.notes}`, rows: [['Rating', `ASME B16.5 Class ${c.rating} RF`], ['Pipe', c.family === 'CS' ? 'ASTM A106 Grade B, seamless, ASME B36.10M' : 'ASTM A312 TP316L, ASME B36.19M'], ['Corrosion allowance', `${c.ca} mm`], ['Fittings', c.fittings], ['Flanges', c.flanges], ['Bolting', c.bolting], ['Gaskets', c.gasket], ['Valves', c.valves], ['Branches', 'NPS 2 and larger: reducing tee or weldolet; NPS 1-1/2 and smaller: sockolet or SW tee'], ['Post-weld heat treatment', c.family === 'CS' ? 'Per ASME B31.3 by thickness and service' : 'None']] as [string, string][] }, table(['NPS', 'Schedule', 'Wall mm', 'Lines'], [...new Map(resolve(p).lines.filter(l => l.clsCode === c.code).map(l => [`${l.size}|${l.sch}`, l])).values()].sort((a, b) => a.size - b.size).map(l => [npsLabel(l.size), l.sch, r1(l.thk), resolve(p).lines.filter(q => q.clsCode === c.code && q.size === l.size && q.sch === l.sch).length]), 'Sizes used'), ...(pipeClass(c.code)?.family === 'SS' ? [note('Limit chlorides in hydrotest water to 50 ppm for austenitic stainless steel.')] : [])]) }; };

export const causeEffect = (p: Project): Doc => { const t = trips(p), fx = [...new Set(t.flatMap(x => x.effects))]; return { key: 'CE', title: 'Cause and effect chart', landscape: true, blocks: [table(['Cause', 'Service', ...fx], t.map(x => [instTag(x.cause), x.cause.service, ...fx.map(e => x.effects.includes(e) ? 'X' : '')])), note('Proposed by rule from the P&ID connections. Trip actions, set points, voting and SIL targets come from the HAZOP and LOPA.')] }; };

export const instrumentSheets = (p: Project): Doc => { const r = resolve(p), cvs = controlValves(p); return { key: 'IDS', title: 'Control and relief valve datasheets', landscape: true, blocks: [
  table(['Tag', 'Line', 'Fluid', 'T degC', 'Density kg/m3', 'Viscosity cP', 'Flow kg/h', 'P1 bar(a)', 'P2 bar(a)', 'dP bar', 'Required Cv', 'Travel %', 'Rated Cv', 'Body NPS', 'Line NPS', 'Condition', 'Fails', 'Body / rating'], cvs.map(v => { const { min, norm, max } = v.points, l = v.line, t = (g: (q: typeof min) => number) => [min, norm, max].map(q => f(g(q))).join(' / '); return [v.tag, l.tag, fluid(l.fluid).name, l.stream.t, f(l.rho), l.stream.mu, t(q => q.flow), t(q => q.p1), t(q => q.p2), t(q => q.dp), t(q => q.f.cv), t(q => q.travel), f(v.pick.rated), npsLabel(v.pick.body), npsLabel(l.size), flowState(max, l.stream.phase) + (v.sys.assumed ? ', dP assumed' : ''), v.item.fail ?? '-', `${l.mat.includes('316') ? 'CF3M' : 'WCB'}, Class ${l.rating}`]; }), 'Control valves'),
  note(`Flows, pressures, Cv and travel are given at ${turndown(p)} / 100 / 110 % of normal flow. Trim: equal percentage, 50:1.`),
  table(['Tag', 'Line', 'NPS', 'Rating', 'Design barg / degC', 'Fails', 'Closing time', 'Seat leakage', 'Actuator'], r.lines.flatMap(l => l.items.filter(i => i.kind === 'sdv').map(i => [i.tag, l.tag, npsLabel(l.size), `Class ${l.rating}`, `${f(l.dp)} / ${l.dt}`, i.fail ?? 'FC', `${Math.max(2, Math.ceil(l.size))} s max`, 'Tight shut-off', 'Pneumatic, spring return'])), 'Shutdown valves'),
  table(['Tag', 'Protects', 'Set barg', 'Relieving kPa(a)', 'Governing case', 'Phase', 'Load kg/h', 'T degC', 'Area mm2', 'Qty', 'Orifice', 'NPS', 'Type', 'Back pressure %'], relief(p).devices.filter(d => !d.isVent).map(d => [d.tag, d.protects, f(d.set), d.gov ? Math.round(d.gov.P1) : '-', d.gov?.name ?? 'Open', d.gov ? { V: 'Vapour', L: 'Liquid', M: 'Two-phase' }[d.gov.phase!] : '-', d.gov ? Math.round(d.gov.W) : '-', d.gov ? Math.round(d.gov.T) : '-', d.gov ? f(d.area) : '-', d.count, d.orifice, d.size, d.type, f(d.backPct)]), 'Relief valves'),
  note('Control valve pressures come from the routed pipe, vessel pressures and pump curve. Where the downstream pressure is not known the drop is assumed: greater of 0.7 bar or 25 % of inlet. Exchangers count as 0.5 bar until the rating is known.')] }; };

export const documentRegister = (p: Project): Doc => ({ key: 'MDR', title: 'Master document register', landscape: true, blocks: [table(['Document number', 'Title', 'Discipline', 'Rev', 'Status', 'Date', 'Prepared by', 'Source'], inPhase(p).map(i => [i.number, i.title, i.type.disc, i.control.rev, i.control.status, i.control.date || '-', i.control.by || '-', { generated: 'Generated here', starter: 'First draft here', external: 'Prepared elsewhere' }[i.type.source]]))] });
export { isRotating };
