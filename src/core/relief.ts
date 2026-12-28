/** Relief cases for every protected item: which cases apply, the load and area of each, and the governing one. */
import type { Instrument, Project, ReliefInput } from './types';
import { resolve, designP, cvSizing, rhoOf, type CalcRow, type CalcSheet, type REq, type RLine, type Resolved } from './resolve';
import { isVessel } from './catalog';
import { fluid } from './data';
import * as C from './calc';

export type CaseStatus = 'sized' | 'na' | 'data' | 'skip';
export interface ReliefCase {
  key: string; name: string; status: CaseStatus;
  /** Why it does not apply, or what is missing */ why: string;
  phase?: 'V' | 'L' | 'M'; /** kg/h */ W: number; /** mm2 */ area: number; /** Nm3/h air, vents only */ vent?: number;
  /** degC */ T: number; /** kPa(a) */ P1: number; rows: CalcRow[]; note?: string;
  /** Loads that occur together */ common?: 'fire' | 'cooling'; manual?: string;
}
export interface Device {
  key: string; tag: string; fn: string; inst: Instrument; protects: string; eqId: string; service: string;
  /** barg */ set: number; cases: ReliefCase[]; gov?: ReliefCase; area: number; count: number; orifice: string; size: string; type: string; /** percent */ backPct: number; isVent: boolean;
}
export interface Relief { devices: Device[]; missing: { subject: string; text: string }[]; toOthers: { valve: string; from: string; to: string; W: number; p: number }[]; calcs: CalcSheet[] }

const FILL_LIMIT = 30; // minutes; an operator is taken to act within this time
const TUBE_ID = 19.05 - 2 * 2.11; // mm
/** Installed Cv over calculated Cv: the valve sits at about 70 % of capacity at design flow */
const CV_MARGIN = 1 / 0.7;
const BLOCK = new Set(['gate', 'globe', 'ball', 'butterfly', 'sdv', 'cv', 'blind']);
const SIZES: Record<string, string> = { D: '1 x 2', E: '1 x 2', F: '1-1/2 x 2', G: '1-1/2 x 3', H: '2 x 3', J: '3 x 4', K: '3 x 4', L: '4 x 6', M: '4 x 6', N: '4 x 6', P: '4 x 6', Q: '6 x 8', R: '6 x 10', T: '8 x 10' };
export const deviceKey = (i: Instrument) => `${i.on.kind}:${i.on.id}:${i.fn}`;
export const isReliefFn = (fn: string) => ['PSV', 'TSV', 'PVRV', 'ERV'].includes(fn);
const kOf = (mw: number) => mw < 20 ? 1.3 : mw < 30 ? 1.25 : 1.1;
const f = C.sig;
const row = (label: string, value: number | string, unit = '', note = ''): CalcRow => ({ label, value: typeof value === 'number' ? f(value) : value, unit, note });

// ---- Topology -------------------------------------------------------------
const sideOf = (port: string) => port.slice(0, 2);
const sideLines = (r: Resolved, id: string, s: string) => r.lines.filter(l => (l.to.eq === id && sideOf(l.to.port) === s) || (l.from.eq === id && sideOf(l.from.port) === s));
/** Pressure vessel or tank that a side of an exchanger is open to, with no valve that could isolate it */
export function openTo(r: Resolved, id: string, side: string | null, seen = new Set<string>()): REq | undefined {
  if (seen.has(id)) return; seen.add(id);
  for (const l of side ? sideLines(r, id, side) : r.lines.filter(q => q.to.eq === id || q.from.eq === id)) {
    if (l.items.some(i => BLOCK.has(i.kind) || i.kind === 'check' && l.to.eq === id)) continue;
    const end = l.to.eq === id ? l.from : l.to, o = r.eq.get(end.eq)!;
    if (isVessel(o.type) || o.type === 'tank') return o;
    if (o.type === 'hx') { const x = openTo(r, o.id, sideOf(end.port), seen); if (x) return x; }
    if (o.type === 'aircooler' || o.type === 'tee') { const x = openTo(r, o.id, null, seen); if (x) return x; }
  }
}
/** Highest pressure the source of a line can reach with its outlet closed, barg */
export function sourceMax(r: Resolved, l: RLine, seen = new Set<string>()): { p: number; by: string } {
  if (seen.has(l.id)) return { p: 0, by: '' }; seen.add(l.id);
  const e = r.eq.get(l.from.eq)!, up = r.lines.filter(q => q.to.eq === e.id && (e.type !== 'hx' || sideOf(q.to.port) === sideOf(l.from.port)));
  if (e.type === 'bl_in') return { p: e.dims.pmax, by: `${e.tag} source, ${e.params.pmax === undefined ? 'assumed at line design pressure' : 'entered'}` };
  if (e.type === 'pump') { const s = up[0]?.stream.p ?? 0; return { p: s + 1.25 * Math.max(0, l.stream.p - s), by: `${e.tag} at shut-off, 125 % of rated head` }; }
  if (e.type === 'compressor') return { p: designP(l.stream.p), by: `${e.tag} discharge design pressure` };
  if (e.type === 'tank') return { p: l.stream.p, by: `${e.tag} liquid head` };
  if (isVessel(e.type) && e.type !== 'filter') return { p: e.dp, by: `${e.tag} design pressure` };
  return up.map(q => sourceMax(r, q, seen)).sort((a, b) => b.p - a.p)[0] ?? { p: l.stream.p, by: `stream ${l.no}` };
}
/** Follows a line upstream through exchangers and tees to the vessel that feeds it, with the lines passed */
function feeder(r: Resolved, l: RLine): { vessel?: REq; path: RLine[] } {
  const path = [l]; let c = l;
  for (let i = 0; i < 12; i++) { const e = r.eq.get(c.from.eq)!; if (isVessel(e.type) && e.type !== 'filter') return { vessel: e, path }; if (!['hx', 'aircooler', 'tee', 'filter'].includes(e.type)) break; const u = r.lines.find(q => q.to.eq === e.id && (e.type !== 'hx' || sideOf(q.to.port) === sideOf(c.from.port))); if (!u) break; path.push(u); c = u; }
  return { path };
}
const installedCv = (l: RLine) => { const c = cvSizing(l)[0]; return c && { tag: c.tag, cv: c.cv * CV_MARGIN }; };
/** Flow through a wide-open control valve, kg/h. Pressures bar(a) */
function cvFlow(l: RLine, cv: number, p1: number, p2: number, gas?: { mw: number; z: number; t: number }) {
  if (p1 <= p2) return 0;
  if (gas || l.stream.phase === 'V') { const g = gas ?? { mw: l.stream.mw ?? 20, z: l.stream.z ?? 1, t: l.stream.t }, rho = C.gasDensity(p1 - C.PATM, g.t, g.mw, g.z), xc = kOf(g.mw) / 1.4 * 0.7, x = Math.min((p1 - p2) / p1, xc); return 27.3 * cv * (1 - x / (3 * xc)) * Math.sqrt(x * p1 * rho); }
  return cv / 1.156 * Math.sqrt((p1 - p2) / (l.rho / 1000)) * l.rho;
}
/** Which exchanger side is weaker, and whether a broken tube can overpressure it (10/13 criterion) */
export function rupture(e: REq) {
  if (!e.sides || e.sides.some(s => !s.lines.length)) return;
  const [sh, tb] = e.sides, lp = sh.dp <= tb.dp ? { s: sh, k: 'sh' } : { s: tb, k: 'tb' }, hp = lp.s === sh ? tb : sh;
  return { lp: lp.s, side: lp.k, hp, applies: hp.dp > 1.3 * lp.s.dp };
}
export function coldSide(r: Resolved, e: REq) {
  const s = ['sh', 'tb'].map(k => ({ k, i: r.lines.find(l => l.to.eq === e.id && sideOf(l.to.port) === k), o: r.lines.find(l => l.from.eq === e.id && sideOf(l.from.port) === k) }));
  if (s.some(q => !q.i || !q.o)) return; const [a, b] = s; return a.i!.stream.t <= b.i!.stream.t ? { ...a, i: a.i!, o: a.o! } : { ...b, i: b.i!, o: b.o! };
}
/** Relief devices the exchangers need on their own piping: used by the P&ID rules and by the checks */
export function exchangerNeeds(r: Resolved): { hx: REq; line: RLine; fn: 'PSV' | 'TSV'; side: string; why: string }[] {
  const o: ReturnType<typeof exchangerNeeds> = [];
  for (const e of r.equipment.filter(x => x.type === 'hx')) {
    const t = rupture(e), c = coldSide(r, e), at = (k: string) => r.lines.find(l => l.from.eq === e.id && sideOf(l.from.port) === k);
    if (t?.applies && !openTo(r, e.id, t.side)) { const l = at(t.side); if (l) o.push({ hx: e, line: l, fn: 'PSV', side: t.side, why: 'tube rupture' }); }
    if (c && c.i.stream.phase === 'L' && c.o.stream.phase === 'L' && !openTo(r, e.id, c.k) && !o.some(q => q.line === c.o)) o.push({ hx: e, line: c.o, fn: 'TSV', side: c.k, why: 'thermal expansion' });
  }
  return o;
}

// ---- Sizing ---------------------------------------------------------------
type Load = { phase: 'V' | 'L' | 'M'; W: number; T: number; mw?: number; z?: number; rho?: number; mu?: number; /** vapour mass fraction */ x?: number };
function size(set: number, over: number, backP: number, q: Load): { area: number; P1: number; rows: CalcRow[] } {
  const p1 = set + Math.max(set * over, over > 0.15 ? 0 : 0.2) + C.PATM, p2 = backP + C.PATM, P1 = p1 * 100, P2 = p2 * 100, T = q.T + 273.15;
  const rows = [row('Relief load', q.W, 'kg/h'), row(`Relieving pressure (${Math.round(100 + over * 100)} %)`, P1, 'kPa(a)'), row('Back pressure', P2, 'kPa(a)'), row('Relieving temperature', q.T, 'degC')];
  if (q.phase === 'V') { const mw = q.mw ?? 30, k = kOf(mw), a = C.reliefVapour(q.W, T, q.z ?? 1, mw, k, P1, P2); rows.push(row('Molecular weight', mw, 'kg/kmol'), row('Cp/Cv', k, '', 'Assumed'), row('Flow', a.critical ? 'Critical' : 'Subcritical'), row('Required area', a.area, 'mm2')); return { area: a.area, P1, rows }; }
  if (q.phase === 'L') { const rho = q.rho ?? 1000, a = C.reliefLiquid(q.W / rho * 1000 / 60, rho / 1000, q.mu ?? 1, P1, P2); rows.push(row('Volume flow', q.W / rho, 'm3/h'), row('Density', rho, 'kg/m3'), row('Viscosity factor Kv', a.Kv), row('Required area', a.area, 'mm2', 'Kd 0.65, certified liquid trim')); return { area: a.area, P1, rows }; }
  const x = Math.min(0.999, Math.max(1e-4, q.x ?? 0.1)), rl = q.rho ?? 800, vg = 1 / C.gasDensity(p1 - C.PATM, q.T, q.mw ?? 30, q.z ?? 1), v1 = x * vg + (1 - x) / rl, v9 = x * vg / 0.9 + (1 - x) / rl, a = C.reliefTwoPhase(q.W, p1, p2, v1, v9);
  rows.push(row('Vapour mass fraction', x), row('Mixture volume', v1, 'm3/kg'), row('Omega', a.w, '', 'Frozen flow: flashing is not included'), row('Mass flux', a.G, 'kg/s.m2'), row('Required area', a.area, 'mm2', 'Kd 0.85')); return { area: a.area, P1, rows };
}

const cache = new WeakMap<Project, Relief>();
export function relief(p: Project): Relief { const h = cache.get(p); if (h) return h; const v = build(p); cache.set(p, v); return v; }

function build(p: Project): Relief {
  const r = resolve(p), backP = p.basis.flareBackP ?? 0.3, devs: Device[] = [], missing: Relief['missing'] = [], toOthers: Relief['toOthers'] = [];
  const byKey = new Map(p.instruments.filter(i => isReliefFn(i.fn)).map(i => [deviceKey(i), i]));
  const psvOf = (id: string) => byKey.get(`eq:${id}:PSV`);
  const na = (key: string, name: string, why: string): ReliefCase => ({ key, name, status: 'na', why, W: 0, area: 0, T: 0, P1: 0, rows: [] });
  const sized = (set: number, key: string, name: string, q: Load, pre: CalcRow[], o: { over?: number; note?: string; common?: ReliefCase['common']; manual?: string } = {}): ReliefCase => {
    const s = size(set, o.over ?? 0.1, backP, q); return { key, name, status: 'sized', why: '', phase: q.phase, W: q.W, area: s.area, T: q.T, P1: s.P1, rows: [...pre, ...s.rows], note: o.note, common: o.common, manual: o.manual };
  };
  const extra = new Map<string, ReliefCase[]>(); // cases passed to another item's valve

  // Tube rupture and thermal expansion
  for (const e of r.equipment.filter(x => x.type === 'hx')) {
    const t = rupture(e), c = coldSide(r, e), tube = { sh: 'shell side', tb: 'tube side' } as Record<string, string>;
    if (t) {
      const open = openTo(r, e.id, t.side), l = r.lines.find(q => q.from.eq === e.id && sideOf(q.from.port) === t.side), dev = open ? psvOf(open.id) : l && (byKey.get(`line:${l.id}:PSV`) ?? byKey.get(`line:${l.id}:TSV`)), key = dev && deviceKey(dev), name = `Tube rupture, ${e.tag}`;
      const pre = [row('High-pressure side design', t.hp.dp, 'barg', t.hp.name), row('Low-pressure side design', t.lp.dp, 'barg', t.lp.name), row('10/13 limit: low side must hold', t.hp.dp / 1.3, 'barg')];
      if (!t.applies) { if (key && !open) extra.set(key, [...(extra.get(key) ?? []), na('rupture', name, `${t.lp.name} design of ${f(t.lp.dp)} barg is at least 10/13 of ${f(t.hp.dp)} barg`)]); }
      else if (!key) missing.push({ subject: e.tag, text: open?.type === 'tank' ? `A broken tube would send the ${t.hp.name.toLowerCase()} fluid to ${open.tag}; check the tank vents for it` : `Tube rupture can overpressure the ${tube[t.side]} and it has no relief valve` });
      else {
        const set = open ? open.dp : t.lp.dp, hl = r.lines.find(q => q.to.eq === e.id && sideOf(q.to.port) !== t.side)!, s = hl.stream, p1 = t.hp.dp + C.PATM, p2 = set * 1.1 + C.PATM, A = 2 * Math.PI / 4 * (TUBE_ID / 1000) ** 2, rho = rhoOf(s);
        const gx = gasShare(r, hl), vg = 1 / C.gasDensity(t.hp.dp, s.t, gx.mw, gx.z), G = 0.7 * (s.phase === 'V' ? C.gasFlux(p1, p2, s.t + 273.15, s.mw ?? 20, s.z ?? 1, kOf(s.mw ?? 20)) : s.phase === 'L' ? Math.sqrt(2 * rho * Math.max(0, p1 - p2) * 1e5) : C.omegaFlux(p1, p2, gx.x * vg + (1 - gx.x) / gx.rhoL, gx.x * vg / 0.9 + (1 - gx.x) / gx.rhoL).G);
        const W = G * A * 3600;
        const cs = sized(set, open ? `rupture-${e.tag}` : 'rupture', name, { phase: s.phase, W, T: s.t, mw: s.phase === 'M' ? gx.mw : s.mw, z: s.phase === 'M' ? gx.z : s.z, rho: s.phase === 'M' ? gx.rhoL : rho, mu: s.mu, x: gx.x }, [...pre, row('Flow area, two tube ends', A * 1e6, 'mm2', `${f(TUBE_ID)} mm tube bore, coefficient 0.7`)], { note: s.phase === 'L' && open ? 'Liquid entering a hotter system may flash. Check the vapour made.' : undefined });
        extra.set(key, [...(extra.get(key) ?? []), cs]);
      }
    }
    const tl = c && (byKey.get(`line:${c.o.id}:TSV`) ?? byKey.get(`line:${c.o.id}:PSV`));
    if (c && tl) {
      const key = deviceKey(tl), side = e.sides!.find(s => s.name.toLowerCase().startsWith(c.k === 'sh' ? 'shell' : 'tube'))!, aq = /^(CW|PW|CH|LC)/.test(c.i.fluid) || (c.i.stream.comp.Water ?? 0) > 0.5 * c.i.stream.flow, rho = c.i.rho;
      const al = aq ? 0.00039 : rho < 700 ? 0.00126 : rho < 780 ? 0.00108 : rho < 850 ? 0.0009 : 0.00072, cp = aq ? 4190 : 2100, duty = e.params.duty ?? 1000, W = al * duty * 1000 / cp * 3600;
      extra.set(key, [...(extra.get(key) ?? []), c.i.stream.phase !== 'L' || c.o.stream.phase !== 'L' ? na('thermal', 'Thermal expansion', 'The cold side is not liquid full') : openTo(r, e.id, c.k) ? na('thermal', 'Thermal expansion', 'The cold side cannot be shut in') : sized(side.dp, 'thermal', 'Thermal expansion, cold side shut in', { phase: 'L', W, T: c.o.stream.t, rho, mu: c.i.stream.mu }, [row('Heat input', duty, 'kW', 'Full exchanger duty'), row('Expansion coefficient', al, '1/K', aq ? 'Water at 40 degC' : 'Hydrocarbon, by density'), row('Specific heat', cp / 1000, 'kJ/kg.K', 'Assumed')], { note: 'If the hot side can boil the shut-in liquid, size for the vapour instead.' })]);
    }
  }
  for (const n of exchangerNeeds(r)) if (!byKey.has(`line:${n.line.id}:PSV`) && !byKey.has(`line:${n.line.id}:TSV`)) { if (n.why === 'thermal expansion') missing.push({ subject: n.hx.tag, text: `The cold side can be shut in while heated and has no thermal relief valve` }); }

  for (const i of byKey.values()) {
    const key = deviceKey(i), inp: ReliefInput = p.relief?.[key] ?? {}, line = i.on.kind === 'line' ? r.line.get(i.on.id) : undefined, e = i.on.kind === 'eq' ? r.eq.get(i.on.id) : line && [line.fromEq, line.toEq].map(q => r.eq.get(q.id)!).find(q => q.type === 'hx');
    if (!e) continue;
    let set = e.dp; if (line && e.sides) set = e.sides.find(s => s.lines.some(q => q.id === line.id))?.dp ?? e.dp;
    const isVent = i.fn === 'PVRV' || i.fn === 'ERV'; if (isVent) set = 0.02;
    const cases = line ? [] : isVent ? tankCases(r, e, i.fn) : e.type === 'compressor' ? compressorCases(r, e, set, sized, na) : isVessel(e.type) ? vesselCases(r, e, set, sized, na, psvOf) : [];
    cases.push(...(extra.get(key) ?? []));
    if (!isVent) for (const m of inp.manual ?? []) cases.push(sized(set, `manual-${m.id}`, m.name, { phase: m.phase, W: m.flow, T: m.t, mw: m.mw, rho: m.rho }, [row('Source', 'Entered by user')], { manual: m.id }));
    for (const c of cases) if (inp.skip?.[c.key] && c.status !== 'na') { c.status = 'skip'; c.why = inp.skip[c.key]; }
    if (inp.manual?.length) for (const c of cases) if (c.status === 'data') { c.status = 'skip'; c.why = 'Covered by the entered case'; }
    const live = cases.filter(c => c.status === 'sized'), gov = live.sort((a, b) => isVent ? b.vent! - a.vent! : b.area - a.area)[0], area = gov?.area ?? 0, count = Math.max(1, Math.ceil(area / 16774)), o = C.orifice(area / count), pct = set ? backP / set * 100 : 0, tiny = i.fn === 'TSV' && area < 71;
    devs.push({ key, tag: `${i.fn}-${i.loop}`, fn: i.fn, inst: i, protects: line ? `${e.tag} ${e.sides?.find(s => s.lines.some(q => q.id === line.id))?.name.toLowerCase() ?? ''}` : e.tag, eqId: e.id, service: i.service, set, cases, gov, area, count, isVent, backPct: pct,
      orifice: isVent || !gov ? '-' : tiny ? 'Below D' : o![0], size: isVent || !gov ? '-' : tiny ? '3/4 x 1' : SIZES[o![0]], type: isVent ? (i.fn === 'PVRV' ? 'Pressure / vacuum vent' : 'Emergency vent') : tiny ? 'Thermal relief' : pct > 10 ? 'Balanced bellows or pilot' : 'Conventional spring' });
  }
  // Protected items without a valve
  for (const e of r.equipment) { if (isVessel(e.type) && !psvOf(e.id)) missing.push({ subject: e.tag, text: 'Pressure vessel has no relief valve' }); if (e.type === 'compressor' && !psvOf(e.id)) missing.push({ subject: e.tag, text: 'Compressor discharge has no relief valve' }); if (e.type === 'tank') for (const q of ['PVRV', 'ERV']) if (!byKey.has(`eq:${e.id}:${q}`)) missing.push({ subject: e.tag, text: q === 'ERV' ? 'Tank has no emergency vent' : 'Tank has no pressure / vacuum vent' }); }
  // Gas that a failed level valve would send past the battery limit
  for (const l of r.lines.filter(q => q.toEq.type === 'bl_out')) { const g = blowby(r, l, 0); if (g) toOthers.push({ valve: g.tag, from: g.vessel.tag, to: l.toEq.service, W: g.W, p: g.p }); }
  const calcs: CalcSheet[] = devs.flatMap(d => d.cases.filter(c => c.status === 'sized').map((c, k) => ({ id: `${d.tag}-${k + 1}`, subject: r.eq.get(d.eqId)!.tag, title: `${d.tag}, ${c.name.charAt(0).toLowerCase()}${c.name.slice(1)}`, ref: d.isVent ? 'API 2000' : p.basis.codes.relief, rows: c.rows, result: d.isVent ? `${f(c.vent!)} Nm3/h of air${c === d.gov ? ', governs' : ''}` : `${f(c.W)} kg/h, ${f(c.area)} mm2${c === d.gov ? `. Governs: ${d.count > 1 ? `${d.count} valves, ` : ''}orifice ${d.orifice}, NPS ${d.size}` : ''}`, warn: c.note })));
  devs.sort((a, b) => +a.isVent - +b.isVent || a.tag.localeCompare(b.tag, 'en', { numeric: true }));
  return { devices: devs, missing, toOthers, calcs };
}

/** Vapour share and phase densities of a mixed stream, from the separator it feeds; otherwise from its mixture density */
function gasShare(r: Resolved, l: RLine): { x: number; mw: number; z: number; rhoL: number } {
  if (l.stream.phase !== 'M') return { x: l.stream.phase === 'V' ? 1 : 0, mw: l.stream.mw ?? 20, z: l.stream.z ?? 1, rhoL: rhoOf(l.stream) };
  let c: RLine | undefined = l; for (let i = 0; c && i < 8; i++) { const e: REq = r.eq.get(c.to.eq)!; if (isVessel(e.type)) { const g = r.lines.find(q => q.from.eq === e.id && q.stream.phase === 'V'), q = r.lines.filter(x => x.from.eq === e.id && x.stream.phase === 'L' && x.from.port !== 'jout'), W = q.reduce((s, x) => s + x.stream.flow, 0); if (g && W) return { x: g.stream.flow / (g.stream.flow + W), mw: g.stream.mw ?? 20, z: g.stream.z ?? 1, rhoL: W / q.reduce((s, x) => s + x.stream.flow / x.rho, 0) }; } const id: string = e.id, pt: string = c.to.port; c = r.lines.find(q => q.from.eq === id && (e.type !== 'hx' || sideOf(q.from.port) === sideOf(pt))); }
  const mw = l.stream.mw ?? 30, vg = 1 / C.gasDensity(l.stream.p, l.stream.t, mw), vl = 1 / 800, x = Math.min(0.99, Math.max(0.001, (1 / rhoOf(l.stream) - vl) / (vg - vl))); return { x, mw, z: 1, rhoL: 800 };
}
/** Gas passed by a level valve on line l when its vessel runs empty, against p2 barg */
function blowby(r: Resolved, l: RLine, p2: number) {
  const u = feeder(r, l); if (!u.vessel) return; const vl = u.path.find(q => q.items.some(i => i.kind === 'cv' && i.tag.startsWith('LV'))), gas = r.lines.find(q => q.from.eq === u.vessel!.id && q.stream.phase === 'V'); if (!vl || !gas) return;
  const c = installedCv(vl)!, s = gas.stream, W = cvFlow(vl, c.cv, u.vessel.opP + C.PATM, p2 + C.PATM, { mw: s.mw ?? 20, z: s.z ?? 1, t: s.t }); return { tag: c.tag, cv: c.cv, vessel: u.vessel, p: u.vessel.opP, W, s };
}

type Sized = (set: number, key: string, name: string, q: Load, pre: CalcRow[], o?: { over?: number; note?: string; common?: ReliefCase['common'] }) => ReliefCase;
type Na = (key: string, name: string, why: string) => ReliefCase;

function vesselCases(r: Resolved, e: REq, set: number, sized: Sized, na: Na, psvOf: (id: string) => Instrument | undefined): ReliefCase[] {
  const o: ReliefCase[] = [], d = e.dims, ins = r.lines.filter(l => l.to.eq === e.id && l.to.port !== 'jin'), outs = r.lines.filter(l => l.from.eq === e.id && l.from.port !== 'jout'), col = e.type === 'column';
  const feeds = ins.filter(l => !['reflux', 'rb_in'].includes(l.to.port)), gas = outs.find(l => l.stream.phase === 'V'), P2 = set * 1.1 + C.PATM, liqs = outs.filter(l => l.stream.phase === 'L' && l.from.port !== 'rb_out');
  // The condenser that feeds this vessel, if any
  const cond = ins.map(l => { const x = r.eq.get(l.from.eq)!, i = r.lines.find(q => q.to.eq === x.id && (x.type !== 'hx' || sideOf(q.to.port) === sideOf(l.from.port))); return ['hx', 'aircooler'].includes(x.type) && i?.stream.phase === 'V' && l.stream.phase !== 'V' ? { x, i, l } : null; }).find(q => q);
  const boiling = col || !!cond, ref = gas ?? cond?.i, tb = (over: number) => boiling && ref ? C.boilShift(ref.stream.t + 273.15, ref.stream.p + C.PATM, set * (1 + over) + C.PATM, ref.stream.mw ?? d.mwr, d.latent) - 273.15 : e.dt + 60;
  // 1 Fire
  const bottom = e.el + d.h0, wetH = Math.max(0, Math.min(d.vert ? d.liqFrac * d.L : d.D / 2, 7.6 - bottom)), area = Math.PI * d.D * d.L + 2 * 1.084 * d.D ** 2;
  const Aw = d.vert ? (bottom < 7.6 ? Math.PI * d.D * wetH + 1.084 * d.D ** 2 : 0) : bottom < 7.6 ? area * d.liqFrac * Math.min(1, wetH / (d.D / 2)) : 0;
  if (Aw <= 0) o.push(na('fire', 'External fire', 'The wetted surface is more than 7.6 m above grade'));
  else { const F = e.insulated ? 0.3 : 1, Q = C.fireHeat(Aw, F), T = tb(0.21); o.push(sized(set, 'fire', 'External fire', { phase: 'V', W: Q * 3600 / d.latent, T, mw: d.mwr }, [row('Wetted area', Aw, 'm2', 'To 7.6 m above grade'), row('Environment factor F', F, '', 'Adequate drainage assumed'), row('Heat input Q = 43.2 F A^0.82', Q, 'kW'), row('Latent heat', d.latent, 'kJ/kg', 'Input'), row('Temperature basis', boiling ? 'Boiling point at relief' : 'Design + 60 degC', '', boiling ? 'Clausius-Clapeyron from the overhead' : 'Assumed; confirm by simulation')], { over: 0.21, common: 'fire' })); }
  // 2 Blocked vapour outlet
  const src = feeds.map(l => sourceMax(r, l)).sort((a, b) => b.p - a.p)[0] ?? { p: 0, by: 'no feed' }, cannot = `${src.by} gives ${f(src.p)} barg, not above the ${f(set)} barg set pressure`;
  if (!gas) o.push(na('vapour', 'Blocked vapour outlet', 'No vapour outlet line'));
  else if (!col && src.p <= set) o.push(na('vapour', 'Blocked vapour outlet', cannot));
  else o.push(sized(set, 'vapour', 'Blocked vapour outlet', { phase: 'V', W: gas.stream.flow, T: col ? tb(0.1) : gas.stream.t, mw: gas.stream.mw, z: gas.stream.z }, [col ? row('Vapour made by the reboiler', gas.stream.flow, 'kg/h') : row('Source can reach', src.p, 'barg', src.by)]));
  // 3 Blocked liquid outlet
  const Qf = feeds.filter(l => l.stream.phase === 'L').reduce((s, l) => s + l.stream.flow / l.rho, 0), mixed = feeds.find(l => l.stream.phase === 'M'), Ql = mixed ? liqs.reduce((s, l) => s + l.stream.flow / l.rho, 0) : Qf, room = d.vol * (1 - d.liqFrac), min = Ql ? room / Ql * 60 : Infinity, name = 'Blocked liquid outlet, overfilling';
  const liquid = (W: number) => { const gx = mixed && gasShare(r, mixed), rl = gx ? gx.rhoL : feeds.length ? feeds.reduce((s, l) => s + l.stream.flow, 0) / Math.max(1e-9, feeds.reduce((s, l) => s + l.stream.flow / l.rho, 0)) : 1000; return { phase: (gx ? 'M' : 'L') as 'M' | 'L', W, T: Math.max(...feeds.map(l => l.stream.t)), rho: rl, mw: gx?.mw, z: gx?.z, x: gx?.x, mu: feeds[0]?.stream.mu }; };
  if (e.type === 'filter') o.push(src.p <= set ? na('liquid', 'Blocked outlet', cannot) : sized(set, 'liquid', 'Blocked outlet', liquid(feeds.reduce((s, l) => s + l.stream.flow, 0)), [row('Source can reach', src.p, 'barg', src.by)]));
  else if (!Ql) o.push(na('liquid', name, 'No liquid feed'));
  else if (src.p <= set) o.push(na('liquid', name, cannot));
  else if (min >= FILL_LIMIT) o.push(na('liquid', name, `Takes ${f(min)} min to fill from normal level; an operator can act within ${FILL_LIMIT} min on the independent high-level alarm`));
  else o.push(sized(set, 'liquid', name, liquid(feeds.reduce((s, l) => s + l.stream.flow, 0)), [row('Source can reach', src.p, 'barg', src.by), row('Time to fill from normal level', min, 'min', `Under ${FILL_LIMIT} min, no credit for the operator`)], { note: mixed ? 'The high-high level trip is not credited. A SIL-rated trip may allow this case to be removed.' : undefined }));
  // 4 Inlet control valve fails open
  for (const l of feeds) { const c = installedCv(l); if (!c || c.tag.startsWith('LV')) continue; const s = sourceMax(r, l), W = cvFlow(l, c.cv, s.p + C.PATM, P2), ex = W - l.stream.flow, k = `inlet-${c.tag}`, nm = `${c.tag} fails open`, t = l.stream.phase === 'L' && ex > 0 ? room / (ex / l.rho) * 60 : 0;
    o.push(ex <= 0 ? na(k, nm, `${s.by} gives ${f(s.p)} barg; flow at relief does not exceed normal`) : t >= FILL_LIMIT ? na(k, nm, `The extra flow takes ${f(t)} min to fill the vessel`) : sized(set, k, nm, { phase: l.stream.phase, W: ex, T: l.stream.t, mw: l.stream.mw, z: l.stream.z, rho: l.rho, mu: l.stream.mu, x: gasShare(r, l).x }, [row('Source can reach', s.p, 'barg', s.by), row('Installed Cv', c.cv, '', 'Calculated Cv / 0.7'), row('Flow wide open', W, 'kg/h'), row('Normal flow, still leaving', l.stream.flow, 'kg/h'), ...(t ? [row('Time to fill', t, 'min')] : [])])); }
  // 5 Gas blowby from upstream
  for (const l of feeds) { const g = blowby(r, l, P2 - C.PATM); if (!g) continue; const nm = `Gas blowby through ${g.tag}`, k = `blowby-${g.tag}`; o.push(g.p <= set ? na(k, nm, `${g.vessel.tag} runs at ${f(g.p)} barg, not above the set pressure`) : sized(set, k, nm, { phase: 'V', W: g.W, T: g.s.t, mw: g.s.mw, z: g.s.z }, [row(`${g.vessel.tag} pressure`, g.p, 'barg'), row('Installed Cv', g.cv, '', 'Calculated Cv / 0.7')])); }
  // 6 Loss of cooling, reflux or power
  if (col && gas) o.push(sized(set, 'cooling', 'Loss of cooling, reflux or power', { phase: 'V', W: gas.stream.flow, T: tb(0.1), mw: gas.stream.mw, z: gas.stream.z }, [row('Overhead vapour, none condensed', gas.stream.flow, 'kg/h', 'Reboiler stays at normal duty')], { common: 'cooling' }));
  if (cond) { const nm = `Loss of cooling at ${cond.x.tag}`, src2 = feeder(r, cond.i).vessel, isOpen = src2 && ![cond.i, cond.l].some(q => q.items.some(i => BLOCK.has(i.kind) || i.kind === 'check')), v = src2 && psvOf(src2.id);
    o.push(isOpen && v && src2.dp <= e.dp ? na('cooling', nm, `Open to ${src2.tag} without valves; carried by PSV-${v.loop}`) : sized(set, 'cooling', nm, { phase: 'V', W: cond.i.stream.flow, T: cond.i.stream.t, mw: cond.i.stream.mw, z: cond.i.stream.z }, [row('Vapour to the condenser', cond.i.stream.flow, 'kg/h')], { common: 'cooling' })); }
  // 7 Heating valve fails open
  if (col && gas) { const rb = r.lines.find(l => l.from.eq === e.id && l.from.port === 'rb_out'), u = rb && r.lines.find(l => l.to.eq === rb.to.eq && fluid(l.fluid).utility), c = u && installedCv(u); if (c) { const k = 1.1 * CV_MARGIN; o.push(sized(set, 'heat', `${c.tag} fails open, excess heat`, { phase: 'V', W: gas.stream.flow * (k - 1), T: tb(0.1), mw: gas.stream.mw, z: gas.stream.z }, [row('Heating medium wide open', k * 100, '% of normal', 'Calculated Cv / 0.7'), row('Extra vapour', gas.stream.flow * (k - 1), 'kg/h', 'Condenser stays at normal duty')], { note: 'The exchanger area may limit the extra heat. No credit is taken.' })); } }
  if (e.type === 'reactor') o.push({ ...na('runaway', 'Runaway reaction', 'Needs reaction kinetics or calorimeter tests (DIERS method). Enter the result as a case, or give the reason it cannot occur.'), status: 'data' });
  return o;
}

function compressorCases(r: Resolved, e: REq, set: number, sized: Sized, na: Na): ReliefCase[] {
  const d = r.lines.find(l => l.from.eq === e.id); if (!d) return [na('discharge', 'Blocked discharge', 'No discharge line')];
  return [sized(set, 'discharge', 'Blocked discharge', { phase: 'V', W: d.stream.flow * 1.1, T: d.stream.t, mw: d.stream.mw, z: d.stream.z }, [row('Rated flow, 110 %', d.stream.flow * 1.1, 'kg/h', 'No credit for the head curve of a centrifugal machine')])];
}

function tankCases(r: Resolved, e: REq, fn: string): ReliefCase[] {
  const d = e.dims, q = (ls: RLine[]) => ls.reduce((s, l) => s + l.stream.flow / l.rho, 0), fill = q(r.lines.filter(l => l.to.eq === e.id)), empty = q(r.lines.filter(l => l.from.eq === e.id)), mk = (key: string, name: string, vent: number, rows: CalcRow[], o: Partial<ReliefCase> = {}): ReliefCase => ({ key, name, status: 'sized', why: '', W: 0, area: 0, T: 0, P1: 0, vent, rows: [...rows, row('Vent capacity', vent, 'Nm3/h air')], ...o });
  const by = (): ReliefCase[] => r.lines.filter(l => l.to.eq === e.id).flatMap(l => { const g = blowby(r, l, 0); if (!g || !g.W) return []; const mw = g.s.mw ?? 20, n = g.W / mw * 22.414, eqv = n * Math.sqrt(mw * (g.s.t + 273.15) / (28.96 * 273.15)); return [mk(`blowby-${g.tag}`, `Gas blowby through ${g.tag}`, eqv, [row(`${g.vessel.tag} pressure`, g.p, 'barg'), row('Installed Cv', g.cv, '', 'Calculated Cv / 0.7'), row('Gas flow', g.W, 'kg/h'), row('Gas volume', n, 'Nm3/h', 'Converted to air by the square root of MW x T')], { W: g.W, phase: 'V', T: g.s.t, note: 'A pressurised vessel drains straight to an atmospheric tank. Consider a let-down drum or a tested low-low level trip.' })]; });
  if (fn === 'PVRV') return [mk('out', 'Out-breathing: filling and warming', C.outBreathing(d.vol, fill, !d.aqueous), [row('Tank volume', d.vol, 'm3'), row('Filling rate', fill, 'm3/h'), row('Volatile product factor', d.aqueous ? 1 : 2), row('Thermal, 0.32 V^0.9', 0.32 * d.vol ** 0.9, 'Nm3/h', 'Latitude below 42 degrees, conservative')]), mk('in', 'In-breathing: emptying and cooling', C.inBreathing(d.vol, empty), [row('Emptying rate', empty, 'm3/h'), row('Thermal, 6.5 V^0.7', 6.5 * d.vol ** 0.7, 'Nm3/h', 'Highest C factor, conservative')])];
  const Aw = Math.PI * d.D * Math.min(d.H, Math.max(0, 9.14 - e.el)), Q = C.tankFireHeat(Aw, 0.02), T = d.aqueous ? 373 : Math.max(373, e.opT + 333);
  return [mk('fire', 'External fire', C.emergencyVent(Q, d.latent * 1000, T, d.mwr), [row('Wetted area', Aw, 'm2', 'Shell to 9.14 m above grade'), row('Heat input', Q / 1000, 'kW'), row('Latent heat', d.latent, 'kJ/kg'), row('Boiling temperature', T - 273, 'degC', 'Assumed'), row('Molecular weight', d.mwr, 'kg/kmol')], { common: 'fire', note: 'A frangible roof joint to API 650 can take this duty in place of a vent.' }), ...by()];
}

/** Loads that reach the flare together, kg/h */
export function contingencies(p: Project): { name: string; W: number; valves: string[]; basis: string }[] {
  const d = relief(p).devices.filter(x => !x.isVent), sum = (c: ReliefCase['common']) => d.flatMap(x => x.cases.filter(q => q.status === 'sized' && q.common === c).map(q => ({ t: x.tag, W: q.W }))), one = d.filter(x => x.gov).sort((a, b) => b.gov!.W - a.gov!.W)[0], fire = sum('fire'), cool = sum('cooling');
  return [...(fire.length ? [{ name: 'External fire', W: fire.reduce((s, q) => s + q.W, 0), valves: fire.map(q => q.t), basis: 'All vessels in one fire zone, conservative' }] : []), ...(cool.length ? [{ name: 'Cooling water, reflux or power failure', W: cool.reduce((s, q) => s + q.W, 0), valves: cool.map(q => q.t), basis: 'All affected valves open together' }] : []), ...(one ? [{ name: `Largest single valve: ${one.gov!.name}`, W: one.gov!.W, valves: [one.tag], basis: 'One valve at its governing case' }] : [])];
}
export const openCases = (d: Device) => d.cases.filter(c => c.status === 'data');
