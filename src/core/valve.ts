/** Control valve engine: pressure at the valve from the system around it, then IEC 60534-2-1 sizing.
 *  Used twice: by `resolve` with estimated pipe losses to pick body and trim, and by `controlValves` with the routed pipe to check them. */
import type { LineItem, Project } from './types';
import type { REq, RLine, Resolved } from './resolve';
import { isVessel } from './catalog';
import { TANKER, isTank } from './types';
import { BODY_CV, NPS, od, wall } from './data';
import * as C from './calc';

export const FL = 0.9, XT = 0.72, RANGE = 50, FULL = 0.556; // globe, equal percentage; FULL is the share of rated Cv at 85 % travel
const TRIM = [0.01, 0.016, 0.025, 0.04, 0.063, 0.1, 0.16, 0.25, 0.4, 0.63, 1];
export const kOf = (mw: number) => mw < 20 ? 1.3 : mw < 30 ? 1.25 : 1.1;
/** Travel of an equal-percentage trim, percent */
export const travel = (cv: number, rated: number) => cv <= 0 ? 0 : Math.max(0, 100 * (1 + Math.log(cv / rated) / Math.log(RANGE)));
export const ffOf = (pv: number, pc: number) => 0.96 - 0.28 * Math.sqrt(Math.min(1, pv / pc));

export interface Flow { cv: number; choked: boolean; flashing: boolean; /** (p1 - pv) / dp, liquids */ sigma?: number; dpMax: number }
/** Liquid. q m3/h, rho kg/m3, pressures bar(a) */
export function liquidCv(q: number, rho: number, p1: number, p2: number, pv: number, pc: number): Flow { const dp = p1 - p2, m = FL * FL * (p1 - ffOf(pv, pc) * pv), use = Math.max(1e-3, Math.min(dp, m)); return { cv: C.cvLiquid(q, rho / 1000, use), choked: dp >= m, flashing: p2 < pv, sigma: (p1 - pv) / dp, dpMax: m }; }
export function gasCv(W: number, p1: number, p2: number, rho1: number, k: number): Flow { const m = p1 * XT * k / 1.4; return { cv: C.cvGas(W, p1, p2, rho1, k, XT), choked: p1 - p2 >= m, flashing: false, dpMax: m }; }

export interface Tools {
  /** Friction of a whole line at x times normal flow, bar */ loss: (l: RLine, x: number) => number;
  /** Where the valve sits: share of the line's length upstream of it, and elevation */ at: (l: RLine, i: LineItem) => { f: number; z: number };
}
interface End { p: number | null; z: number; by: string; lines: RLine[]; drop: number; pump?: REq; suction?: number }
export const DROP: Record<string, number> = { hx: 0.5, aircooler: 0.5, heater: 1, filter: 1, reactor: 0.5 };
const side = (s: string) => s.slice(0, 2), lowLevel = (e: REq) => isTank(e.type) ? e.el + (e.dims.hmin ?? 1) : e.type === 'unload' ? e.el + TANKER : e.type === 'vessel_h' ? e.el + e.dims.h0 + 0.2 * e.dims.D : e.el + (e.dims.h0 ?? 1) + 0.3;
const nozZ = (e: REq, l: RLine) => e.nozzles.find(n => n.line === l.id)?.pos[2] ?? e.el;
const through = (e: REq, port: string) => ['hx', 'aircooler', 'heater', 'filter', 'tee'].includes(e.type) || e.type === 'reactor' && port.startsWith('j');
/** Follow the pipe from the valve to the first place with a set pressure */
function walk(r: Resolved, l: RLine, dir: 'up' | 'down'): End {
  const lines = [l], o: End = { p: null, z: 0, by: '', lines, drop: 0 }; let c = l;
  for (let n = 0; n < 12; n++) {
    const end = dir === 'up' ? c.from : c.to, e = r.eq.get(end.eq)!, liq = c.stream.phase === 'L'; o.z = dir === 'up' && liq && (isVessel(e.type) || isTank(e.type)) && !end.port.startsWith('j') ? lowLevel(e) : nozZ(e, c); o.by = e.tag;
    if (isTank(e.type) || e.type === 'unload') return { ...o, p: 0 };
    if (isVessel(e.type) && e.type !== 'filter' && !end.port.startsWith('j')) return { ...o, p: e.opP };
    if (e.type === 'pump') { if (dir === 'down') return o; const s = r.lines.find(q => q.to.eq === e.id); return { ...o, p: c.stream.p, z: e.el + 0.85, pump: e, suction: s?.stream.p ?? 0 }; }
    if (e.type === 'compressor') return dir === 'up' || lines.length > 1 ? { ...o, p: c.stream.p } : o;
    if (e.type === 'bl_in') return { ...o, p: c.stream.p, z: e.el };
    if (e.type === 'bl_out') return { ...o, z: e.el, p: e.params.preq ?? (lines.length > 1 ? c.stream.p : null) };
    if (!through(e, end.port)) return o; o.drop += DROP[e.type] ?? 0;
    const nx = r.lines.filter(q => dir === 'up' ? q.to.eq === e.id && (e.type === 'tee' || e.type === 'filter' || e.type === 'aircooler' || e.type === 'heater' || side(q.to.port) === side(end.port) || e.type === 'reactor' && q.to.port === 'jin') : q.from.eq === e.id && (e.type === 'tee' || e.type === 'filter' || e.type === 'aircooler' || e.type === 'heater' || side(q.from.port) === side(end.port) || e.type === 'reactor' && q.from.port === 'jout')).sort((a, b) => b.stream.flow - a.stream.flow)[0];
    if (!nx || lines.includes(nx) || nx.stream.phase !== c.stream.phase) return { ...o, by: nx && nx.stream.phase !== c.stream.phase ? `${e.tag} (changes phase)` : e.tag }; lines.push(nx); c = nx;
  }
  return o;
}
/** Vapour pressure of the liquid at the valve, bar(a) */
export function vapourP(r: Resolved, l: RLine): { p: number; why: string } {
  const s = l.stream; if (s.pv !== undefined) return { p: s.pv, why: 'Entered' };
  const tot = Object.values(s.comp).reduce((a, b) => a + b, 0), aq = !tot && l.fluid !== 'PL' && l.fluid !== 'CD' || (s.comp.Water ?? 0) + (s.comp['Cooling water'] ?? 0) + (s.comp.Steam ?? 0) > 0.5 * tot; if (aq) return { p: 0.0061078 * Math.exp(17.27 * s.t / (s.t + 237.3)), why: 'Water at the stream temperature' };
  let c: RLine | undefined = l; for (let n = 0; c && n < 12; n++) { const e: REq = r.eq.get(c.from.eq)!; if (isVessel(e.type) && e.type !== 'filter' && e.type !== 'reactor') return { p: e.opP + C.PATM, why: `Boiling liquid from ${e.tag}` }; if (isTank(e.type)) break; const u: RLine | undefined = r.lines.find(q => q.to.eq === e.id && (e.type !== 'hx' || side(q.to.port) === side(c!.from.port))); if (u?.stream.pv !== undefined) return { p: u.stream.pv, why: `Entered on stream ${u.no}` }; if (u && u.stream.phase !== 'L') break; c = u; }
  return /^HO/.test(l.fluid) ? { p: 0.01, why: 'Hot oil, taken as 0.01 bar(a)' } : { p: 0.7, why: 'Assumed 0.7 bar(a) for stabilised hydrocarbon' };
}
const critical = (l: RLine) => { const s = l.stream.comp, t = Object.values(s).reduce((a, b) => a + b, 0) || 1; return ((s.Water ?? 0) + (s['Cooling water'] ?? 0) + (s.Steam ?? 0)) / t > 0.5 || /^(CW|LC|PW|CH)/.test(l.fluid) ? 221 : s.Benzene || s.Toluene ? 45 : 33; };

export interface Point { x: number; flow: number; p1: number; p2: number; dp: number; f: Flow; /** m/s at the body outlet */ v: number; mach?: number; travel: number }
export interface System { source: string; dest: string; assumed: boolean; pUp: number; pDown: number | null; upLoss: number; downLoss: number; equip: number; lift: number; pv: { p: number; why: string }; pc: number }
/** Pipe losses before the pipe is routed: 60 m of equivalent length per line */
export const estimate: Tools = { loss: (l, x) => l.hyd.dp100 * 0.6 * x * x, at: (l, i) => { const e = i.side === 'from' ? l.fromEq as REq : l.toEq as REq; return { f: i.side === 'from' ? 0.1 : 0.9, z: e.nozzles?.find(n => n.line === l.id)?.pos[2] ?? e.el }; } };
export interface Pick { body: number; rated: number; full: number; auto: boolean }
export interface ValveCase { item: LineItem; line: RLine; sys: System; points: { min: Point; norm: Point; max: Point }; pick: Pick }

export function valveCase(r: Resolved, l: RLine, i: LineItem, t: Tools, low: number, gas: { x: number; mw: number; z: number; rhoL: number }, fixed?: Pick): ValveCase {
  const u = walk(r, l, 'up'), d = walk(r, l, 'down'), a = t.at(l, i), s = l.stream, g = C.G / 1e5, head = s.phase === 'V' ? 0 : l.rho * g, pv = s.phase === 'L' ? vapourP(r, l) : { p: 0, why: '' }, pc = critical(l);
  // Other pipes on the way carry their own flow, which moves with this valve
  const rest = (e: End, x: number) => e.lines.slice(1).reduce((q, w) => q + t.loss(w, x), 0), upLoss = (x: number) => t.loss(l, x) * a.f + rest(u, x) + u.drop * x * x, dnLoss = (x: number) => t.loss(l, x) * (1 - a.f) + rest(d, x) + d.drop * x * x;
  const up = (x: number) => { if (!u.pump) return u.p ?? s.p; const H = (u.pump.dims.head ?? 0) * (r.lines.find(q => q.to.eq === u.pump!.id)?.rho ?? l.rho) * g, k = 0.2 * H; return (u.suction ?? 0) + H + k - k * (x / 1.1) ** 2; };
  const inlet = (x: number) => up(x) + (u.z - a.z) * head - upLoss(x) + C.PATM, assumed = d.p === null, pa = inlet(1.1), fall = Math.max(0.7, 0.25 * pa), out0 = assumed ? pa - fall : d.p! + (d.z - a.z) * head + dnLoss(1.1) + C.PATM;
  const outlet = (x: number) => assumed ? out0 - dnLoss(1.1) + dnLoss(x) : d.p! + (d.z - a.z) * head + dnLoss(x) + C.PATM;
  const flow = (x: number): Omit<Point, 'travel' | 'v' | 'mach'> => {
    const W = s.flow * x, p1 = Math.max(0.2, inlet(x)), p2 = Math.min(outlet(x), p1 - 0.05), dp = inlet(x) - outlet(x); let q: Flow;
    if (s.phase === 'V') q = gasCv(W, p1, p2, l.rho * p1 / (s.p + C.PATM), kOf(s.mw ?? 20)); else if (s.phase === 'L') q = liquidCv(W / l.rho, l.rho, p1, p2, pv.p, pc);
    else { const v = gasCv(W * gas.x, p1, p2, C.gasDensity(p1 - C.PATM, s.t, gas.mw, gas.z), kOf(gas.mw)), w = liquidCv(W * (1 - gas.x) / gas.rhoL, gas.rhoL, p1, p2, 0, pc); q = { ...v, cv: v.cv + w.cv }; }
    return { x, flow: W, p1, p2, dp, f: q };
  };
  const raw = { min: flow(low), norm: flow(1), max: flow(1.1) }, need = Math.max(raw.min.f.cv, raw.norm.f.cv, raw.max.f.cv);
  const speed = (q: typeof raw.min, n: number) => { const A = Math.PI / 4 * ((od(n) - 2 * wall(n, '80')) / 1000) ** 2; if (s.phase === 'V') { const mw = s.mw ?? 20, v = q.flow / 3600 / (l.rho * q.p2 / (s.p + C.PATM)) / A; return { v, mach: v / Math.sqrt(kOf(mw) * 8314.46 * (s.t + 273.15) / mw) }; } return { v: q.flow / 3600 / l.rho / A }; };
  const least = NPS[Math.max(NPS.indexOf(1), NPS.indexOf(l.size) - 2)], ok = (n: number) => { const m = speed(raw.max, n); return m.mach === undefined ? s.phase !== 'L' || m.v <= 10 : m.mach <= 0.3; };
  const pick = fixed ?? (() => { const body = i.body ?? BODY_CV.find(([n, cv]) => n >= Math.min(least, l.size) && n <= l.size && cv * FULL >= need && ok(n))?.[0] ?? l.size, full = (BODY_CV.find(q => q[0] >= body) ?? BODY_CV[BODY_CV.length - 1])[1], rated = i.rated ?? full * (TRIM.find(q => full * q * FULL >= need) ?? 1); return { body, rated: Number(rated.toPrecision(3)), full, auto: i.body === undefined && i.rated === undefined }; })();
  const fin = (q: typeof raw.min): Point => ({ ...q, ...speed(q, pick.body), travel: travel(q.f.cv, pick.rated) });
  return { item: i, line: l, pick, points: { min: fin(raw.min), norm: fin(raw.norm), max: fin(raw.max) }, sys: { source: u.by, dest: d.by, assumed, pUp: up(1.1), pDown: d.p, upLoss: upLoss(1.1), downLoss: dnLoss(1.1), equip: u.drop + d.drop, lift: d.z - u.z, pv, pc } };
}

/** Vapour share of a two-phase stream, from the vessel that separates it */
export function gasShare(r: Resolved, l: RLine): { x: number; mw: number; z: number; rhoL: number } {
  if (l.stream.phase !== 'M') return { x: l.stream.phase === 'V' ? 1 : 0, mw: l.stream.mw ?? 20, z: l.stream.z ?? 1, rhoL: dens(l.stream) };
  let c: RLine | undefined = l; for (let i = 0; c && i < 8; i++) { const e: REq = r.eq.get(c.to.eq)!; if (isVessel(e.type)) { const g = r.lines.find(q => q.from.eq === e.id && q.stream.phase === 'V'), q = r.lines.filter(x => x.from.eq === e.id && x.stream.phase === 'L' && x.from.port !== 'jout'), W = q.reduce((s, x) => s + x.stream.flow, 0); if (g && W) return { x: g.stream.flow / (g.stream.flow + W), mw: g.stream.mw ?? 20, z: g.stream.z ?? 1, rhoL: W / q.reduce((s, x) => s + x.stream.flow / x.rho, 0) }; } const id: string = e.id, pt: string = c.to.port; c = r.lines.find(q => q.from.eq === id && (e.type !== 'hx' || side(q.from.port) === side(pt))); }
  const mw = l.stream.mw ?? 30, vg = 1 / C.gasDensity(l.stream.p, l.stream.t, mw), vl = 1 / 800, x = Math.min(0.99, Math.max(0.001, (1 / dens(l.stream) - vl) / (vg - vl))); return { x, mw, z: 1, rhoL: 800 };
}
const dens = (s: RLine['stream']) => s.rho ?? (s.phase === 'V' && s.mw ? C.gasDensity(s.p, s.t, s.mw, s.z ?? 1) : 1000);
export const turndown = (p: Project) => p.basis.turndown ?? 40;
