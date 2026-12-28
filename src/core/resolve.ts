/** Turns the edited project into sized equipment and lines, with the calculation behind every number. */
import type { Equipment, Line, Project, Stream } from './types';
import { isNode, isTank } from './types';
import { CATALOG, filterKind, isVessel, localBoxes, localNozzles, toWorld, boxToWorld, type Box, type Nozzle } from './catalog';
import { estimate, gasShare, turndown, valveCase, type ValveCase } from './valve';
import * as C from './calc';
import { rule } from './ruleset';
import { streamHazard } from './hazard';
import { family, pickRating, pipeClass, plateMat, allowable, od, wall, pipeMass, npsLabel, nextMotor, NPS, type Sch } from './data';

export interface CalcRow { label: string; value: string; unit?: string; note?: string }
export interface CalcSheet { id: string; subject: string; title: string; ref: string; rows: CalcRow[]; result: string; warn?: string }

export interface REq extends Equipment {
  dims: Record<string, number>;
  opP: number; opT: number; dp: number; dt: number;
  /** Shell/tube sides for exchangers */ sides?: { name: string; p: number; t: number; dp: number; dt: number; lines: Line[] }[];
  calcs: CalcSheet[];
  summary: [string, string][];
  massEmpty: number; massOp: number; massTest: number;
  motor: number; absorbed: number;
  nozzles: (Nozzle & { nps: number; line: string })[];
  boxes: Box[];
  fullTag: string;
}
export interface RLine extends Line {
  tag: string; size: number; sch: Sch; clsCode: string; rating: number; mat: string;
  od: number; thk: number; rho: number; hyd: C.Hydraulics; crit: C.Criteria; adequate: boolean;
  dp: number; dt: number; testP: number; reqThk: number; mass: number; fromEq: Equipment; toEq: Equipment;
  /** Nozzle sizes at each end; smaller than the line at pumps */ ends: { from: number; to: number };
  /** Control valve body sizes by tag */ body: Record<string, number>;
  /** Body and trim picked before the pipe is routed */ valves: Record<string, ValveCase>;
}
export interface Resolved { project: Project; eq: Map<string, REq>; equipment: REq[]; lines: RLine[]; line: Map<string, RLine>; calcs: CalcSheet[] }

export const rhoOf = (s: Stream) => s.rho ?? (s.phase === 'V' && s.mw ? C.gasDensity(s.p, s.t, s.mw, s.z ?? 1) : 1000);
/** Design margins: +10 % or +1.8 bar, whichever is greater, 3.5 barg minimum; +28 degC. */
export const designP = (p: number) => Math.max(3.5, Math.ceil(Math.max(p * 1.1, p + 1.8) * 2) / 2);
export const designT = (t: number) => Math.max(65, Math.ceil((t + 28) / 5) * 5);
const up = (x: number, step: number) => Math.ceil(x / step - 1e-9) * step;
const r2 = (x: number) => Math.round(x * 100) / 100;
const f = C.sig;

const cache = new WeakMap<Project, Resolved>();
export function resolve(p: Project): Resolved {
  const hit = cache.get(p); if (hit) return hit;
  const res = build(p); cache.set(p, res); return res;
}

function build(p: Project): Resolved {
  const byId = new Map(p.equipment.map(e => [e.id, e]));
  const lines = p.lines.filter(l => byId.has(l.from.eq) && byId.has(l.to.eq));
  const ins = (id: string) => lines.filter(l => l.to.eq === id);
  const outs = (id: string) => lines.filter(l => l.from.eq === id);
  const eq = new Map<string, REq>();
  for (const e of p.equipment) eq.set(e.id, sizeEquipment(e, p, ins(e.id), outs(e.id)));
  const rl = lines.map(l => sizeLineItem(l, p, eq));
  const line = new Map(rl.map(l => [l.id, l]));
  for (const e of eq.values()) {
    const noz = localNozzles(e.type, e.dims);
    e.nozzles = rl.flatMap(l => [l.from, l.to].filter(x => x.eq === e.id).map(x => {
      const nz = noz.find(q => q.port === x.port) ?? noz[0];
      return nz
        ? { port: x.port, pos: toWorld(nz.pos, e), dir: toWorld(nz.dir, e, true), nps: x === l.from ? l.ends.from : l.ends.to, line: l.id }
        : { port: x.port, pos: [e.e, e.n, e.el] as [number, number, number], dir: [0, 0, 0] as [number, number, number], nps: l.size, line: l.id };
    }));
    e.boxes = localBoxes(e.type, e.dims).map(b => boxToWorld(b, e));
  }
  const equipment = [...eq.values()], res: Resolved = { project: p, eq, equipment, lines: rl, line, calcs: [...equipment.flatMap(e => e.calcs), lineCalc(rl)] };
  for (const l of rl) { l.fromEq = eq.get(l.from.eq)!; l.toEq = eq.get(l.to.eq)!; }
  for (const l of rl) for (const i of l.items) if (i.kind === 'cv') { const v = valveCase(res, l, i, estimate, turndown(p) / 100, gasShare(res, l)); l.valves[i.tag] = v; l.body[i.tag] = Math.min(v.pick.body, l.size); v.pick.body = l.body[i.tag]; }
  return res;
}

function sizeEquipment(e: Equipment, p: Project, ins: Line[], outs: Line[]): REq {
  const cat = CATALOG[e.type];
  const all = [...ins, ...outs];
  const v = (k: string): number => e.params[k] ?? cat.inputs.find(i => i[0] === k)?.[3] ?? NaN;
  const fixed = (k: string) => e.params[k] !== undefined;
  // A vessel or tank runs at its outlet pressure: inlet lines may still be upstream of a control valve, and the jacket is separate
  const own = (isVessel(e.type) && e.type !== 'filter') || isTank(e.type) ? outs.filter(l => l.from.port !== 'jout') : [];
  const opP = Math.max(0, ...(own.length ? own : all.filter(l => l.to.port !== 'jin' && l.from.port !== 'jout')).map(l => l.stream.p));
  const opT = all.length ? Math.max(...all.map(l => l.stream.t)) : p.basis.ambientMax;
  const atm = isTank(e.type);
  const out: REq = {
    ...e, dims: {}, opP, opT, dp: e.designP ?? (atm ? 0.02 : designP(opP)), dt: e.designT ?? designT(opT),
    calcs: [], summary: [], massEmpty: 0, massOp: 0, massTest: 0, motor: 0, absorbed: 0, nozzles: [], boxes: [],
    fullTag: e.spared && !isNode(e.type) ? `${e.tag}A/B` : e.tag,
  };
  const d = out.dims, ca = family(e.material) === 'SS' ? 0 : p.basis.corrosionAllowance;
  const add = (title: string, ref: string, rows: CalcRow[], result: string, warn?: string) =>
    out.calcs.push({ id: `${e.tag}-${out.calcs.length + 1}`, subject: e.tag, title, ref, rows, result, warn });
  const row = (label: string, value: number | string, unit = '', note = ''): CalcRow => ({ label, value: typeof value === 'number' ? f(value) : value, unit, note });
  const vap = outs.find(l => l.stream.phase === 'V');
  const liqs = outs.filter(l => l.stream.phase === 'L' && l.from.port !== 'jout');
  const Ql = liqs.reduce((s, l) => s + l.stream.flow / rhoOf(l.stream), 0);
  const rhoL = liqs.length ? liqs.reduce((s, l) => s + l.stream.flow, 0) / Math.max(Ql, 1e-9) : 1000;

  /** Shell thickness, mass and fire relief shared by all pressure vessels */
  const pressureVessel = (wettedFrac: number, vertical: boolean) => {
    const mat = plateMat(e.material), S = allowable(mat, out.dt), E = 0.85, Ri = d.D * 500 + ca;
    const ts = C.shellThk(out.dp, Ri, S, E, ca), th = C.headThk(out.dp, 2 * Ri, S, E, ca);
    const t = C.plate(Math.max(ts, th, 6)); d.t = t;
    const area = Math.PI * d.D * d.L + 2 * 1.084 * d.D * d.D;
    const vol = Math.PI * d.D ** 2 / 4 * d.L + 2 * Math.PI * d.D ** 3 / 24;
    d.vol = vol;
    out.massEmpty = area * t / 1000 * 7850 * (e.type === 'column' ? 1.55 : 1.3);
    out.massOp = out.massEmpty + vol * wettedFrac * rhoL; out.massTest = out.massEmpty + vol * 1000;
    add('Shell and head thickness', p.basis.codes.vessels + ' UG-27(c)(1), UG-32 (2:1 heads)', [
      row('Design pressure P', out.dp, 'barg'), row('Design temperature', out.dt, 'degC'), row('Material', mat),
      row('Allowable stress S', S, 'MPa', 'Verify against ASME II-D, edition in force'), row('Joint efficiency E', E, '', 'Spot radiography'),
      row('Corroded inside radius R', Ri, 'mm'), row('Corrosion allowance', ca, 'mm'),
      row('Shell t = P.R/(S.E - 0.6P) + CA', ts, 'mm'), row('Head t = P.D/(2S.E - 0.2P) + CA', th, 'mm'),
    ], `Use ${t} mm plate for shell and heads`, Number.isNaN(S) ? 'Design temperature is above the built-in stress table.' : undefined);
    d.liqFrac = wettedFrac; d.vert = vertical ? 1 : 0; d.latent = v('latent'); d.mwr = v('mwr');
  };
  const gasRow = () => vap ? { rhoV: rhoOf(vap.stream), Qv: vap.stream.flow / rhoOf(vap.stream) / 3600 } : { rhoV: 0, Qv: 0 };

  switch (e.type) {
    case 'vessel_v': {
      const { rhoV, Qv } = gasRow(), K = v('K') - 0.003 * Math.max(0, (opP - 7) / 7);
      const vm = vap ? C.soudersBrown(K, rhoL, rhoV) : 0, Dmin = vap ? Math.sqrt(4 * Qv / (Math.PI * vm * 0.8)) : 0;
      d.D = fixed('D') ? v('D') : Math.max(0.6, up(Dmin, 0.1));
      const hl = Ql * v('tret') / 60 / (Math.PI * d.D ** 2 / 4);
      d.L = fixed('L') ? v('L') : up(Math.max(2.5 * d.D, hl + 0.6 + 0.6 + 0.5 * d.D + 0.4), 0.1); d.h0 = v('h0');
      add('Vapour-liquid separator, vertical', 'GPSA Engineering Data Book, Section 7 (Souders-Brown)', [
        row('Vapour flow', vap?.stream.flow ?? 0, 'kg/h'), row('Vapour density', rhoV, 'kg/m3'), row('Liquid density', rhoL, 'kg/m3'),
        row('K, pressure corrected', K, 'm/s'), row('Maximum velocity', vm, 'm/s'), row('Design at 80 %: minimum diameter', Dmin, 'm'),
        row('Liquid rate', Ql, 'm3/h'), row('Hold-up', v('tret'), 'min'), row('Liquid height for hold-up', hl, 'm'),
      ], `${f(d.D)} m ID x ${f(d.L)} m T/T`, fixed('D') && d.D < Dmin ? `Entered diameter is below the ${f(Dmin)} m required.` : undefined);
      pressureVessel(Math.min(0.9, Math.max(0.2, hl / d.L)), true);
      break;
    }
    case 'vessel_h': {
      const { rhoV, Qv } = gasRow(), K0 = v('K') - 0.003 * Math.max(0, (opP - 7) / 7);
      const Vl = Ql * v('tret') / 60;
      let D = fixed('D') ? v('D') : Math.max(0.6, up((4 * 2 * Vl / (Math.PI * 3.5)) ** (1 / 3), 0.1));
      const chk = (x: number) => { const L = fixed('L') ? v('L') : up(3.5 * x, 0.1), K = K0 * (L / 3.05) ** 0.56, vm = vap ? C.soudersBrown(K, rhoL, rhoV) : Infinity; return { L, K, vm, va: Qv / (Math.PI * x * x / 8), hold: Math.PI * x * x / 8 * L / Math.max(Ql, 1e-9) * 60 }; };
      let c = chk(D);
      if (!fixed('D')) while ((c.va > 0.8 * c.vm || c.hold < v('tret')) && D < 6) { D = r2(D + 0.1); c = chk(D); }
      d.D = D; d.L = c.L; d.h0 = v('h0');
      add('Separator / drum, horizontal, half full', 'GPSA Engineering Data Book, Section 7; retention time', [
        row('Liquid rate', Ql, 'm3/h'), row('Retention time required', v('tret'), 'min'), row('Retention available at half full', c.hold, 'min'),
        row('Vapour density', rhoV, 'kg/m3'), row('Vapour velocity', c.va, 'm/s'), row('Maximum velocity', Number.isFinite(c.vm) ? c.vm : '-', 'm/s', 'K x (L/3.05)^0.56'),
      ], `${f(d.D)} m ID x ${f(d.L)} m T/T`, c.hold < v('tret') || c.va > c.vm ? 'Entered dimensions do not meet retention or vapour velocity.' : undefined);
      pressureVessel(0.5, false);
      break;
    }
    case 'column': {
      const { rhoV, Qv } = gasRow(), vf = vap ? C.soudersBrown(v('K'), rhoL, rhoV) : 1;
      const Dmin = vap ? Math.sqrt(4 * Qv / (0.9 * Math.PI * vf * v('flood') / 100)) : 1;
      d.D = fixed('D') ? v('D') : Math.max(0.8, up(Dmin, 0.1));
      d.L = fixed('L') ? v('L') : up(v('trays') * v('spacing') + 1.2 + 3 + 0.6, 0.1); d.h0 = v('h0'); d.trays = v('trays');
      add('Column diameter and height', 'Souders-Brown flooding check at the overhead', [
        row('Overhead vapour', vap?.stream.flow ?? 0, 'kg/h'), row('Vapour density', rhoV, 'kg/m3'), row('Liquid density', rhoL, 'kg/m3'),
        row('Flooding velocity', vf, 'm/s'), row('Percent of flood', v('flood'), '%'), row('Net area', 90, '% of total'), row('Minimum diameter', Dmin, 'm'),
        row('Trays x spacing', `${v('trays')} x ${v('spacing')} m`), row('Top + sump + feed allowance', 4.8, 'm'),
      ], `${f(d.D)} m ID x ${f(d.L)} m T/T. Tray count is an input; confirm with a rigorous distillation model.`, fixed('D') && d.D < Dmin ? 'Entered diameter exceeds the flooding limit.' : undefined);
      pressureVessel(0.2, true);
      break;
    }
    case 'reactor': {
      const V = Ql * v('tau') / 60 / (v('fill') / 100);
      d.D = fixed('D') ? v('D') : Math.max(0.6, up((4 * V / (Math.PI * 1.3)) ** (1 / 3), 0.1));
      d.L = fixed('L') ? v('L') : up(V / (Math.PI * d.D ** 2 / 4), 0.1); d.h0 = v('h0');
      const work = Math.PI * d.D ** 2 / 4 * d.L * v('fill') / 100;
      out.absorbed = v('agit') * work; out.motor = out.absorbed ? nextMotor(out.absorbed * 1.2) : 0;
      const jin = ins.find(l => l.to.port === 'jin'), jout = outs.find(l => l.from.port === 'jout');
      const rows = [row('Volumetric feed', Ql, 'm3/h'), row('Residence time', v('tau'), 'min', 'Input; confirm from kinetics'), row('Fill level', v('fill'), '%'), row('Required gross volume', V, 'm3'), row('Agitator', v('agit'), 'kW/m3', 'Input')];
      let warn: string | undefined;
      if (jin && jout && v('duty') > 0) {
        const a = Math.PI * d.D * d.L * v('fill') / 100, lm = C.lmtd(opT, opT, jin.stream.t, jout.stream.t), need = v('duty') * 1000 / (v('U') * lm);
        rows.push(row('Jacket duty', v('duty'), 'kW'), row('Jacket LMTD', lm, 'K'), row('Jacket area required', need, 'm2'), row('Jacket area available', a, 'm2'));
        if (need > a) warn = `Jacket is short of area by ${f(need - a)} m2: add an internal coil or an external cooler, or increase the volume.`;
      }
      add('Stirred-tank reactor volume', 'Residence-time sizing', rows, `${f(d.D)} m ID x ${f(d.L)} m T/T, agitator motor ${out.motor} kW`, warn);
      if (jin || jout) d.jp = designP(Math.max(jin?.stream.p ?? 0, jout?.stream.p ?? 0));
      pressureVessel(v('fill') / 100, true);
      break;
    }
    case 'filter': {
      const kind = filterKind(e);
      if (kind) { // elements of 1.42 m (56 in) stand on a plate; a separator stage takes a third more places
        const rate = fixed('rate') ? v('rate') : rule(p, kind === 2 ? 'av.coalescer' : 'av.micronic'), len = 1.42, n = Math.max(1, Math.ceil(Ql * 1.1 / (rate * len))), places = kind === 2 ? n + Math.max(1, Math.ceil(n / 3)) : n;
        d.rate = rate; d.elements = n; d.sep = places - n; d.D = fixed('D') ? v('D') : Math.max(0.4, up(Math.sqrt(4 * places * 0.17 ** 2 / 0.65 / Math.PI), 0.05)); d.L = fixed('L') ? v('L') : kind === 2 ? 2.1 : 1.9; d.h0 = 0.9; d.relax = v('relax'); d.latent = 350; d.mwr = 100;
        add(kind === 2 ? 'Filter / water separator' : 'Micronic filter', kind === 2 ? 'EI 1581, flow per metre of coalescer' : 'EI 1590, flow per metre of element', [row('Flow', Ql, 'm3/h'), row('Rated flow (110 %)', Ql * 1.1, 'm3/h'), row('Flow per metre of element', rate, 'm3/h', fixed('rate') ? 'Input' : 'Design rule; the qualified element decides'), row('Element length', len, 'm'), row(kind === 2 ? 'Coalescer elements' : 'Elements', n), ...(kind === 2 ? [row('Separator elements', d.sep)] : []), row('Clean pressure drop', 0.15, 'bar', 'Assumed'), row('Change elements at', 1, 'bar', 'Differential pressure at full flow')], `${n} elements${d.sep ? ` and ${d.sep} separators` : ''} in a ${f(d.D)} m vessel`);
        pressureVessel(1, true); break;
      }
      const A = Ql / v('flux');
      d.D = fixed('D') ? v('D') : Math.max(0.4, up(Math.sqrt(A / 6), 0.1)); d.L = v('L'); d.h0 = 1;
      add('Cartridge filter area', 'Design flux', [row('Flow', Ql, 'm3/h'), row('Design flux', v('flux'), 'm3/h.m2', 'Input; confirm with vendor'), row('Filter area', A, 'm2')], `${f(A)} m2 in a ${f(d.D)} m housing`);
      pressureVessel(1, true);
      break;
    }
    case 'tank': {
      const Qin = Math.max(ins.reduce((s, l) => s + l.stream.flow / rhoOf(l.stream), 0), Ql), roof = e.params.roof === 1 || e.params.roof === 2 ? e.params.roof : 0, days = Qin * 24 * v('days'), low = roof ? 1.2 : 0, top = roof ? 1 : 0, cap = rule(p, 'tank.hmax'), V = roof ? 0 : days / 0.9;
      d.D = fixed('D') ? v('D') : Math.max(2, up((4 * (roof ? days / 0.75 : V) / (Math.PI * 0.8)) ** (1 / 3), 0.5)); const need = (D: number) => roof ? days / (Math.PI * D ** 2 / 4) + low + top : V / (Math.PI * D ** 2 / 4);
      if (!fixed('D') && !fixed('H') && need(d.D) > cap) d.D = up(Math.sqrt(4 * (roof ? days / (cap - low - top) : V / cap) / Math.PI), 0.5);
      d.H = fixed('H') ? v('H') : Math.max(roof ? 4 : 2, up(need(d.D), 0.5)); const A = Math.PI * d.D ** 2 / 4; d.vol = A * d.H;
      d.roof = roof; d.rh = roof === 2 ? 1.1 : d.D * 0.08; d.hmin = roof ? low : 1; d.hmax = roof ? d.H - top : d.H * 0.95; d.work = A * (roof ? d.hmax - d.hmin : d.H * 0.9); d.course = rule(p, 'tank.course');
      if (roof || all.some(l => streamHazard(l).h !== 'none')) d.zin = 0.85;
      d.sg = Math.max(rhoL, 1) / 1000; d.Sd = family(e.material) === 'SS' ? 145 : 160; d.ca = ca;
      const cs = C.shellCourses(d.D, d.H, d.sg, d.Sd, ca, d.course), one = cs[0]; d.t = one.t;
      { const cp = (ins[0] ?? outs[0])?.stream.comp ?? {}, tot = Object.values(cp).reduce((x, y) => x + y, 0), wet = !tot || (cp.Water ?? 0) > 0.5 * tot; d.aqueous = wet ? 1 : 0; d.latent = v('latent') || (wet ? 2257 : 350); d.mwr = v('mwr') || (wet ? 18 : 100); }
      d.mixers = Math.round(v('mixers')); if (d.mixers) { out.motor = nextMotor(Math.max(5, 0.0022 * d.vol / d.mixers)); out.absorbed = out.motor * 0.85; }
      const shell = cs.reduce((s, c) => s + c.mass, 0), bottom = A * (6 + ca) / 1000 * 7850, cone = roof === 2 ? 0 : A * 65, deck = roof === 2 ? A * (d.D <= 15 ? 110 : 75) : roof === 1 ? A * (e.params.deck === 1 ? 75 : 15) : 0;
      out.massEmpty = (shell + bottom + cone + deck) * 1.12; out.massOp = out.massEmpty + A * d.hmax * rhoL; out.massTest = out.massEmpty + d.vol * 1000;
      add('Storage tank', `${p.basis.codes.tanks}, one-foot method`, [
        row('Throughput', Qin, 'm3/h'), row('Storage time', v('days'), 'days'), ...(roof ? [row('Volume between lowest and highest level', d.work, 'm3', `${f(d.hmin)} m to ${f(d.hmax)} m`), row('Volume needed', days, 'm3')] : [row('Working fraction', 90, '%'), row('Required gross volume', V, 'm3')]),
        row('Specific gravity', d.sg), row('Allowable design stress Sd', d.Sd, 'MPa'), row('Bottom course, design', one.design, 'mm'), row('Bottom course, hydrotest', one.test, 'mm'), row('Minimum by diameter', one.min, 'mm'), row('Courses, bottom to top', cs.map(c => c.t).join(' / '), 'mm', `${cs.length} courses, ${f(d.course)} m plates`),
      ], `${f(d.D)} m dia x ${f(d.H)} m high, ${f(d.vol)} m3 gross, bottom course ${d.t} mm`, d.D > 61 ? 'Above 61 m diameter API 650 asks for the variable-design-point method.' : one.t > 45 ? 'Shell is thicker than 45 mm. Use a stronger plate or a lower tank.' : roof && fixed('H') && d.H < 4 ? 'Too low for a floating roof.' : undefined);
      break;
    }
    case 'tank_h': {
      const Qin = Math.max(ins.reduce((s, l) => s + l.stream.flow / rhoOf(l.stream), 0), Ql), V = Qin * 24 * v('days') / 0.87; d.h0 = v('h0');
      d.D = fixed('D') ? v('D') : Math.min(3, Math.max(1.2, up((4 * V / (Math.PI * 4)) ** (1 / 3), 0.1))); d.L = fixed('L') ? v('L') : up(Math.max(1.5 * d.D, V / (Math.PI * d.D ** 2 / 4)), 0.1);
      d.vol = Math.PI * d.D ** 2 / 4 * d.L; d.work = d.vol * 0.87; d.H = d.D; d.hmin = d.h0 + 0.1 * d.D; d.hmax = d.h0 + 0.95 * d.D; d.t = d.D <= 1.6 ? 5 : d.D <= 2.5 ? 6 : d.D <= 2.9 ? 7 : 9; d.sg = Math.max(rhoL, 1) / 1000; d.aqueous = 0; d.latent = v('latent') || 350; d.mwr = v('mwr') || 100;
      out.massEmpty = (Math.PI * d.D * d.L + Math.PI * d.D ** 2 / 2) * (d.t + 4) / 1000 * 7850 * 1.15; out.massOp = out.massEmpty + d.vol * 0.97 * rhoL; out.massTest = out.massEmpty + d.vol * 1000;
      add('Horizontal tank', 'EN 12285-2 or UL 142, double wall', [row('Throughput', Qin, 'm3/h'), row('Gross volume', d.vol, 'm3'), row('Working volume', d.work, 'm3', '10 to 97 % full'), row('Inner shell', d.t, 'mm', 'Usual plate for the diameter; the maker confirms'), row('Outer shell', 4, 'mm', 'Space between the walls is watched for leaks')], `${f(d.D)} m dia x ${f(d.L)} m long, ${f(d.vol)} m3 gross`, d.L > 8 * d.D ? 'Longer than eight diameters. Use a larger diameter or two tanks.' : undefined);
      break;
    }
    case 'load': case 'unload': {
      const q = e.type === 'load' ? ins.reduce((s, l) => s + l.stream.flow / rhoOf(l.stream), 0) : Ql, b = Math.max(1, Math.round(v('bays'))), hs = Math.max(1, Math.round(v('hoses'))); Object.assign(d, { L: 15, W: 4.5 * b + 1.5, H: 5.6, bays: b, hoses: hs, q, qh: q / b / hs }); out.massEmpty = 3500 * b;
      const lim = rule(p, 'av.hose'); add(e.type === 'load' ? 'Loading island' : 'Unloading island', 'Flow per bay and per hose', [row('Flow', q, 'm3/h'), row('Bays in use', b), row('Per bay', q / b * 1000 / 60, 'L/min'), row('Per hose', q / b / hs * 1000 / 60, 'L/min'), row('Limit for a hose', lim, 'L/min', 'NPS 4 bottom-loading coupler'), row('Time for a 40 m3 tanker', 40 / Math.max(0.1, q / b) * 60, 'min')], `${b} bay${b > 1 ? 's' : ''}, ${f(q / b * 1000 / 60)} L/min each`, q / b / hs * 1000 / 60 > lim * 1.001 ? 'Too much flow for the hoses. Add bays or hoses.' : undefined);
      break;
    }
    case 'bl_in': d.pmax = v('pmax') || (outs[0] ? designP(outs[0].stream.p) : 0); break;
    case 'pump': {
      const s = ins[0], o = outs[0]; Object.assign(d, { L: 1.8, W: 0.8, H: 1.15 });
      if (s && o) {
        const rho = rhoOf(s.stream), r = C.pumpPower(s.stream.flow * 1.1, rho, Math.max(0.1, o.stream.p - s.stream.p), v('eff') / 100);
        out.absorbed = r.bhp; out.motor = r.motor; Object.assign(d, { q: r.q, head: r.head, dpb: o.stream.p - s.stream.p });
        out.dp = e.designP ?? designP(s.stream.p + (o.stream.p - s.stream.p) * 1.25);
        out.massEmpty = 250 + 14 * r.motor;
        add('Pump duty and driver', `${p.basis.codes.pumps} driver margins`, [
          row('Normal flow', s.stream.flow / rho, 'm3/h'), row('Rated flow (110 %)', r.q, 'm3/h'), row('Suction pressure', s.stream.p, 'barg'), row('Discharge pressure', o.stream.p, 'barg'),
          row('Differential head', r.head, 'm'), row('Hydraulic power', r.hyd, 'kW'), row('Efficiency', v('eff'), '%', 'Assumed'), row('Shaft power', r.bhp, 'kW'), row('Driver margin', r.margin),
          row('NPSH required', v('npshr'), 'm', 'Assumed; NPSH available needs vapour pressure and suction isometric'),
        ], `${f(r.q)} m3/h at ${f(r.head)} m, ${r.motor} kW motor`, o.stream.p <= s.stream.p ? 'Discharge pressure is not above suction pressure.' : undefined);
      }
      break;
    }
    case 'compressor': {
      const s = ins[0], o = outs[0]; Object.assign(d, { L: 5.5, W: 2.6, H: 2.4 });
      if (s && o) {
        const r = C.compressor(s.stream.flow * 1.1, s.stream.p, o.stream.p, s.stream.t, s.stream.mw ?? 20, s.stream.z ?? 1, v('k'), v('eff') / 100);
        out.absorbed = r.shaft; out.motor = r.motor; d.ratio = r.ratio; d.head = r.head; d.q = s.stream.flow * 1.1 / rhoOf(s.stream);
        out.massEmpty = 8000 + 12 * r.motor;
        add('Compressor power', 'Isentropic compression', [
          row('Rated flow (110 %)', s.stream.flow * 1.1, 'kg/h'), row('Actual suction volume', d.q, 'm3/h'), row('Pressure ratio', r.ratio), row('Isentropic head', r.head, 'kJ/kg'),
          row('Efficiency', v('eff'), '%', 'Assumed'), row('Gas power', r.gas, 'kW'), row('Shaft power', r.shaft, 'kW', '3 % mechanical loss'), row('Discharge temperature', r.t2, 'degC'),
        ], `${f(r.shaft)} kW shaft, ${r.motor} kW motor, discharge about ${f(r.t2)} degC`,
        r.t2 > 180 ? 'Discharge temperature is above 180 degC: consider intercooling.' : Math.abs(r.t2 - o.stream.t) > 15 ? `Stream table shows ${o.stream.t} degC at the discharge; calculated ${f(r.t2)} degC.` : undefined);
      }
      break;
    }
    case 'hx': {
      const side = (k: string, name: string) => {
        const ls = all.filter(l => (l.to.eq === e.id && l.to.port.startsWith(k)) || (l.from.eq === e.id && l.from.port.startsWith(k)));
        const P = ls.length ? Math.max(...ls.map(l => l.stream.p)) : 0, T = ls.length ? Math.max(...ls.map(l => l.stream.t)) : p.basis.ambientMax;
        return { name, p: P, t: T, dp: e.designP ?? designP(P), dt: e.designT ?? designT(T), lines: ls };
      };
      out.sides = [side('sh', 'Shell side'), side('tb', 'Tube side')];
      const temps = out.sides.map(s => ({ i: s.lines.find(l => l.to.eq === e.id)?.stream.t, o: s.lines.find(l => l.from.eq === e.id)?.stream.t }));
      const [a, b] = temps; let lm = NaN, A = 0;
      if (a.i !== undefined && a.o !== undefined && b.i !== undefined && b.o !== undefined) lm = a.i + a.o > b.i + b.o ? C.lmtd(a.i, a.o, b.i, b.o) : C.lmtd(b.i, b.o, a.i, a.o);
      A = v('duty') * 1000 / (v('U') * v('F') * lm) * 1.1;
      const known = Number.isFinite(A) && A > 0; if (!known) A = 20;
      const Lt = v('Lt'), ds = (x: number) => 0.637 * Math.sqrt(0.87 / 0.9) * Math.sqrt(x * 1.333 ** 2 * 0.01905 / Lt);
      const shells = Math.max(1, Math.ceil(A / 700)); d.shells = shells; d.area = A; d.D = Math.max(0.3, up(ds(A / shells), 0.05)); d.L = Lt + 0.9; d.h0 = 1.3; d.lm = lm;
      d.tubes = Math.ceil(A / shells / (Math.PI * 0.01905 * Lt));
      out.massEmpty = shells * (A / shells * 28 + d.D * d.L * 900); out.massOp = out.massEmpty * 1.35; out.massTest = out.massEmpty * 1.45;
      add('Exchanger area', `LMTD method, ${p.basis.codes.exchangers}`, [
        row('Duty', v('duty'), 'kW', 'Input'), row('Shell side in / out', `${a.i ?? '-'} / ${a.o ?? '-'}`, 'degC'), row('Tube side in / out', `${b.i ?? '-'} / ${b.o ?? '-'}`, 'degC'),
        row('LMTD, counter-current', lm, 'K'), row('Correction factor F', v('F')), row('Overall U', v('U'), 'W/m2.K', 'Assumed'), row('Area incl. 10 % margin', known ? A : '-', 'm2'),
        row('Tubes', `${d.tubes} x 19.05 mm OD x ${Lt} m`, '', '25.4 mm triangular pitch'), row('Shell inside diameter', d.D, 'm'),
      ], known ? `${f(A)} m2 in ${shells} shell${shells > 1 ? 's in parallel' : ''}, ${f(d.D * 1000)} mm x ${Lt} m tubes` : 'Not sized', known ? undefined : 'Temperatures are missing or cross; check the connected streams.');
      break;
    }
    case 'aircooler': {
      const i = ins[0]?.stream.t ?? 100, o = outs[0]?.stream.t ?? 60, air = p.basis.ambientDesign, ao = air + 18;
      const lm = C.lmtd(i, o, air, Math.min(ao, i - 3)), A = v('duty') * 1000 / (v('U') * 0.95 * lm) * 1.1, ok = Number.isFinite(A);
      const plan = (ok ? A : 100) / (1.257 * v('rows'));
      d.area = ok ? A : 0; d.L = Math.max(3, Math.min(9.1, up(Math.sqrt(plan * 1.5), 0.5))); d.W = Math.max(2, up(plan / d.L, 0.5)); d.h0 = e.el > 3 ? 0.8 : 4; d.lm = lm;
      out.absorbed = d.L * d.W * 0.65; out.motor = nextMotor(out.absorbed * 1.15 / 2); out.massEmpty = d.L * d.W * 550; out.massOp = out.massEmpty * 1.08; out.massTest = out.massEmpty * 1.1;
      d.fans = 2;
      add('Air cooler area', 'LMTD method, API 661', [
        row('Duty', v('duty'), 'kW', 'Input'), row('Process in / out', `${i} / ${o}`, 'degC'), row('Design air temperature', air, 'degC'), row('Air outlet', Math.min(ao, i - 3), 'degC', 'Assumed'),
        row('LMTD', lm, 'K'), row('U, bare tube', v('U'), 'W/m2.K', 'Assumed'), row('Bare-tube area', ok ? A : '-', 'm2'), row('Plan size', `${f(d.L)} x ${f(d.W)}`, 'm'), row('Fan power', out.absorbed, 'kW', 'Estimate, 0.65 kW per m2 plan'),
      ], ok ? `${f(A)} m2 bare tube, ${f(d.L)} x ${f(d.W)} m bay, 2 fans at ${out.motor} kW` : 'Not sized', ok ? undefined : 'Outlet temperature is too close to the design air temperature.');
      break;
    }
    case 'heater': {
      const fired = v('duty') / (v('eff') / 100), Ar = v('duty') * 0.65 / v('flux');
      d.W = Math.max(2.5, up(Math.sqrt(Ar / 6), 0.5)); d.H = up(d.W * 1.8, 0.5); d.area = Ar; d.fired = fired; out.massEmpty = 6000 + v('duty') * 9; out.massOp = out.massTest = out.massEmpty * 1.05;
      add('Fired heater', 'API 560, preliminary', [row('Absorbed duty', v('duty'), 'kW'), row('Efficiency (LHV)', v('eff'), '%'), row('Fired duty', fired, 'kW'), row('Radiant share', 65, '%'), row('Average radiant flux', v('flux'), 'kW/m2'), row('Radiant area', Ar, 'm2'), row('Fuel gas at 47 MJ/kg', fired * 3.6 / 47, 'kg/h')], `${f(fired)} kW fired, ${f(Ar)} m2 radiant`);
      break;
    }
  }
  if (!out.massOp) { out.massOp = out.massEmpty * 1.05; out.massTest = out.massEmpty * 1.05; }
  out.summary = summarise(out);
  return out;
}

function summarise(e: REq): [string, string][] {
  const d = e.dims, m = (x: number) => f(x);
  switch (e.type) {
    case 'vessel_v': case 'vessel_h': case 'reactor': return [['Size', `${m(d.D)} m ID x ${m(d.L)} m T/T`], ['Volume', `${m(d.vol)} m3`]];
    case 'column': return [['Size', `${m(d.D)} m ID x ${m(d.L)} m T/T`], ['Internals', `${d.trays} trays`]];
    case 'tank': return [['Size', `${m(d.D)} m dia x ${m(d.H)} m H`], ['Volume', `${m(d.vol)} m3`], ['Roof', ['Fixed cone', 'Internal floating', 'External floating'][d.roof]]];
    case 'filter': return [['Size', `${m(d.D)} m ID x ${m(d.L)} m T/T`], d.elements ? ['Elements', `${d.elements}${d.sep ? ` + ${d.sep} separators` : ' elements'}`] : ['Volume', `${m(d.vol)} m3`]];
    case 'tank_h': return [['Size', `${m(d.D)} m dia x ${m(d.L)} m long`], ['Volume', `${m(d.vol)} m3`]];
    case 'load': case 'unload': return [['Flow', `${m(d.q)} m3/h`], ['Bays', `${d.bays} bay${d.bays > 1 ? 's' : ''}`]];
    case 'pump': return [['Rated', `${m(d.q)} m3/h x ${m(d.head)} m`], ['Motor', `${e.motor} kW`]];
    case 'compressor': return [['Flow', `${m(d.q)} m3/h act.`], ['Motor', `${m(e.motor)} kW`]];
    case 'hx': return [['Duty', `${m(e.params.duty ?? 1000)} kW`], ['Area', `${m(d.area)} m2`]];
    case 'aircooler': return [['Duty', `${m(e.params.duty ?? 1000)} kW`], ['Area', `${m(d.area)} m2 bare`]];
    case 'heater': return [['Duty', `${m(e.params.duty ?? 5000)} kW`], ['Fired', `${m(d.fired)} kW`]];
    default: return [];
  }
}

function criteria(l: Line, from: Equipment, to: Equipment, feedsPump = false): C.Criteria {
  if (l.stream.phase === 'V') return l.fluid === 'LS' ? 'steam' : 'vapour';
  if (l.stream.phase === 'M') return 'two-phase';
  if (to.type === 'pump' || to.type === 'tee' && feedsPump) return 'suction';
  if (from.type === 'pump' || from.type === 'bl_in' || from.type === 'tee') return 'liquid';
  return isVessel(from.type) && l.stream.p < 1 ? 'gravity' : 'liquid';
}

/** A tee whose branches lead to a pump, also through other tees */
function feedsPump(p: Project, id: string, n = 0): boolean { return n < 6 && p.lines.some(q => { if (q.from.eq !== id) return false; const e = p.equipment.find(x => x.id === q.to.eq); return e?.type === 'pump' || e?.type === 'tee' && feedsPump(p, e.id, n + 1); }); }
function sizeLineItem(l: Line, p: Project, eq: Map<string, REq>): RLine {
  const a = eq.get(l.from.eq)!, b = eq.get(l.to.eq)!;
  const rho = rhoOf(l.stream), crit = criteria(l, a, b, b.type === 'tee' && feedsPump(p, b.id));
  const ends = [a, b].filter(e => isVessel(e.type) || e.type === 'pump' && e.id === l.from.eq);
  const dp = Math.max(designP(l.stream.p), ...ends.map(e => e.dp)), dt = Math.max(designT(l.stream.t), 65);
  const fam = l.cls ? pipeClass(l.cls)?.family ?? 'CS' : lineFamily(l, a, b);
  const rating = l.cls ? pipeClass(l.cls)?.rating ?? 150 : pickRating(fam, dp, dt) ?? 900;
  const cls = pipeClass(l.cls ?? `${({ 150: 'A', 300: 'B', 600: 'D', 900: 'E' } as Record<number, string>)[rating]}${fam === 'CS' ? '1A' : '3K'}`)!;
  const s0 = C.sizeLine(l.stream.flow, rho, l.stream.mu, crit, fam === 'SS' ? '10S' : '40');
  const nps = l.nps ?? s0.pick.nps;
  const sc = C.pickSchedule(dp, dt, nps, cls.pipe, cls.ca);
  const hyd = C.hydraulics(l.stream.flow, rho, l.stream.mu, od(nps) - 2 * wall(nps, sc.sch));
  const ins = l.insulation === 'N' ? '' : `-${l.insulation}`;
  const out: RLine = {
    ...l, size: nps, sch: sc.sch, reqThk: sc.req, clsCode: cls.code, rating, mat: cls.pipe, od: od(nps), thk: wall(nps, sc.sch), rho, hyd, crit,
    adequate: s0.adequate && sc.adequate, dp, dt, testP: r2(1.5 * dp * Math.min(6.5, allowable(cls.pipe, 38) / allowable(cls.pipe, dt))),
    mass: pipeMass(nps, sc.sch), fromEq: a, toEq: b, tag: `${npsLabel(nps)}"-${l.fluid}-${p.area + l.no}-${cls.code}${ins}`, ends: { from: nps, to: nps }, body: {}, valves: {},
  };
  // Pump nozzles and control valve bodies are often smaller than the line: up to two sizes, never below NPS 1
  const least = NPS[Math.max(NPS.indexOf(1), NPS.indexOf(nps) - 2)], sizes = NPS.filter(n => n >= least && n <= nps), q = l.stream.flow * 1.1 / rho / 3600;
  const noz = (v: number) => sizes.find(n => q / (Math.PI / 4 * ((od(n) - 2 * wall(n, '40')) / 1000) ** 2) <= v) ?? nps;
  if (b.type === 'pump') out.ends.to = noz(2.5); if (a.type === 'pump') out.ends.from = noz(4.5);
  return out;
}
const lineFamily = (l: Line, a: Equipment, b: Equipment) => {
  if (/^(CW|HO|LS|LC|FG)/.test(l.fluid)) return 'CS' as const;
  return [a, b].some(e => !isNode(e.type) && family(e.material) === 'SS') ? 'SS' as const : 'CS' as const;
};

function lineCalc(ls: RLine[]): CalcSheet {
  return {
    id: 'LINES', subject: 'All lines', title: 'Line sizing and wall thickness', ref: 'Darcy-Weisbach with Swamee-Jain; ASME B31.3 eq. (3a), 12.5 % mill tolerance',
    rows: ls.map(l => ({ label: l.tag, value: `${f(l.hyd.v)} m/s, ${f(l.hyd.dp100)} bar/100 m`, unit: '', note: `${C.LIMITS[l.crit].text}. Wall ${f(l.thk)} mm, ${f(l.reqThk)} mm required${l.adequate ? '' : '. NOT ADEQUATE'}` })),
    result: `${ls.length} lines, ${ls.filter(l => !l.adequate).length} outside criteria`,
  };
}
