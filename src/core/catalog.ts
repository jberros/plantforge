import type { EqType, Vec3 } from './types';

export type Dir2 = 'L' | 'R' | 'U' | 'D';
export interface Port { id: string; label: string; x: number; y: number; dir: Dir2; io: 'in' | 'out' | 'any' }
export interface CatalogEntry {
  type: EqType; name: string; prefix: string;
  /** PFD symbol size, mm */ w: number; h: number;
  ports: Port[];
  /** Editable sizing inputs: key, label, unit, default */
  inputs: [string, string, string, number | null][];
}
const p = (id: string, label: string, x: number, y: number, dir: Dir2, io: Port['io'] = 'any'): Port => ({ id, label, x, y, dir, io });

export const CATALOG: Record<EqType, CatalogEntry> = {
  bl_in: { type: 'bl_in', name: 'Battery limit, incoming', prefix: 'BL', w: 34, h: 12, ports: [p('o', 'Outlet', 17, 0, 'R', 'out')], inputs: [['pmax', 'Maximum source pressure', 'barg', null]] },
  bl_out: { type: 'bl_out', name: 'Battery limit, outgoing', prefix: 'BL', w: 34, h: 12, ports: [p('i', 'Inlet', -17, 0, 'L', 'in')], inputs: [['preq', 'Pressure needed here', 'barg', null]] },
  tee: { type: 'tee', name: 'Tee / junction', prefix: 'T', w: 3, h: 3, ports: [p('a', 'A', -1.5, 0, 'L'), p('b', 'B', 1.5, 0, 'R'), p('c', 'C', 0, -1.5, 'U'), p('d', 'D', 0, 1.5, 'D')], inputs: [['turn', 'Branches used one at a time (1 = yes)', '', 0]] },
  vessel_v: {
    type: 'vessel_v', name: 'Vertical vessel', prefix: 'V', w: 24, h: 62,
    ports: [p('in', 'Feed', -12, -4, 'L', 'in'), p('gas', 'Vapour outlet', 0, -31, 'U', 'out'), p('liq', 'Liquid outlet', 0, 31, 'D', 'out')],
    inputs: [['h0', 'Skirt height', 'm', 2], ['D', 'Inside diameter', 'm', null], ['L', 'Tan-tan length', 'm', null], ['tret', 'Liquid hold-up', 'min', 3], ['K', 'Souders-Brown K', 'm/s', 0.107], ['latent', 'Latent heat (fire case)', 'kJ/kg', 300], ['mwr', 'Relief vapour MW', 'kg/kmol', 60]],
  },
  vessel_h: {
    type: 'vessel_h', name: 'Horizontal vessel', prefix: 'V', w: 76, h: 26,
    ports: [p('in', 'Feed', -28, -13, 'U', 'in'), p('gas', 'Vapour outlet', 24, -13, 'U', 'out'), p('liq', 'Liquid outlet', 26, 13, 'D', 'out'), p('water', 'Heavy liquid outlet', -8, 13, 'D', 'out')],
    inputs: [['h0', 'Saddle height', 'm', 1.5], ['D', 'Inside diameter', 'm', null], ['L', 'Tan-tan length', 'm', null], ['tret', 'Liquid retention', 'min', 5], ['K', 'Souders-Brown K', 'm/s', 0.107], ['latent', 'Latent heat (fire case)', 'kJ/kg', 300], ['mwr', 'Relief vapour MW', 'kg/kmol', 60]],
  },
  column: {
    type: 'column', name: 'Trayed column', prefix: 'C', w: 26, h: 150,
    ports: [p('feed', 'Feed', -13, 5, 'L', 'in'), p('ovhd', 'Overhead vapour', 0, -75, 'U', 'out'), p('reflux', 'Reflux', 13, -58, 'R', 'in'), p('rb_in', 'Reboiler return', 13, 44, 'R', 'in'), p('rb_out', 'Reboiler draw', 13, 62, 'R', 'out'), p('btms', 'Bottoms', 0, 75, 'D', 'out')],
    inputs: [['h0', 'Skirt height', 'm', 4], ['D', 'Inside diameter', 'm', null], ['L', 'Tan-tan height', 'm', null], ['trays', 'Number of trays', '', 30], ['spacing', 'Tray spacing', 'm', 0.6], ['flood', 'Percent of flood', '%', 80], ['K', 'Flooding factor', 'm/s', 0.085], ['latent', 'Latent heat (fire case)', 'kJ/kg', 360], ['mwr', 'Relief vapour MW', 'kg/kmol', 85]],
  },
  tank: {
    type: 'tank', name: 'Storage tank', prefix: 'TK', w: 58, h: 46,
    ports: [p('in', 'Inlet', -29, -14, 'L', 'in'), p('out', 'Outlet', 29, 17, 'R', 'out')],
    inputs: [['D', 'Diameter', 'm', null], ['H', 'Shell height', 'm', null], ['days', 'Storage time', 'days', 1], ['latent', 'Latent heat (fire case)', 'kJ/kg', null], ['mwr', 'Relief vapour MW', 'kg/kmol', null], ['mixers', 'Side-entry mixers', '', 0]],
  },
  tank_h: {
    type: 'tank_h', name: 'Horizontal tank, double wall', prefix: 'TK', w: 70, h: 24,
    ports: [p('in', 'Inlet', -24, -12, 'U', 'in'), p('out', 'Outlet', 26, 12, 'D', 'out')],
    inputs: [['h0', 'Saddle height', 'm', 1.2], ['D', 'Diameter', 'm', null], ['L', 'Length', 'm', null], ['days', 'Storage time', 'days', 1], ['latent', 'Latent heat (fire case)', 'kJ/kg', null], ['mwr', 'Relief vapour MW', 'kg/kmol', null]],
  },
  load: {
    type: 'load', name: 'Tanker loading island', prefix: 'LD', w: 50, h: 24, ports: [p('in', 'Product in', -25, 4, 'L', 'in')],
    inputs: [['bays', 'Bays', '', 1], ['hoses', 'Loading hoses or arms per bay', '', 1]],
  },
  unload: {
    type: 'unload', name: 'Tanker unloading island', prefix: 'UL', w: 50, h: 24, ports: [p('out', 'Product out', 25, 4, 'R', 'out')],
    inputs: [['bays', 'Bays', '', 1], ['hoses', 'Hoses per bay', '', 2]],
  },
  pump: {
    type: 'pump', name: 'Centrifugal pump', prefix: 'P', w: 18, h: 18,
    ports: [p('suc', 'Suction', -9, 0, 'L', 'in'), p('dis', 'Discharge', 4, -9, 'U', 'out')],
    inputs: [['eff', 'Pump efficiency', '%', 65], ['npshr', 'NPSH required', 'm', 3]],
  },
  compressor: {
    type: 'compressor', name: 'Compressor', prefix: 'K', w: 30, h: 26,
    ports: [p('suc', 'Suction', -15, 0, 'L', 'in'), p('dis', 'Discharge', 15, 0, 'R', 'out')],
    inputs: [['eff', 'Isentropic efficiency', '%', 75], ['k', 'Cp/Cv', '', 1.25]],
  },
  hx: {
    type: 'hx', name: 'Shell and tube exchanger', prefix: 'E', w: 44, h: 18,
    ports: [p('tb_l', 'Tube side, end 1', -22, 0, 'L'), p('tb_r', 'Tube side, end 2', 22, 0, 'R'), p('sh_t', 'Shell side, top', 10, -9, 'U'), p('sh_b', 'Shell side, bottom', -10, 9, 'D')],
    inputs: [['duty', 'Duty', 'kW', 1000], ['U', 'Overall U', 'W/m2.K', 500], ['F', 'LMTD correction', '', 0.9], ['Lt', 'Tube length', 'm', 6.1]],
  },
  aircooler: {
    type: 'aircooler', name: 'Air cooler', prefix: 'E', w: 46, h: 22,
    ports: [p('in', 'Inlet', -23, -5, 'L', 'in'), p('out', 'Outlet', 23, -5, 'R', 'out')],
    inputs: [['duty', 'Duty', 'kW', 1000], ['U', 'Overall U (bare)', 'W/m2.K', 400], ['rows', 'Tube rows', '', 4]],
  },
  heater: {
    type: 'heater', name: 'Fired heater', prefix: 'H', w: 42, h: 62,
    ports: [p('in', 'Process inlet', -21, -6, 'L', 'in'), p('out', 'Process outlet', 21, 8, 'R', 'out'), p('fuel', 'Fuel gas', -10, 31, 'D', 'in')],
    inputs: [['duty', 'Absorbed duty', 'kW', 5000], ['eff', 'Thermal efficiency (LHV)', '%', 87], ['flux', 'Radiant flux', 'kW/m2', 31]],
  },
  reactor: {
    type: 'reactor', name: 'Stirred-tank reactor', prefix: 'R', w: 42, h: 58,
    ports: [p('in1', 'Feed 1', -10, -29, 'U', 'in'), p('in2', 'Feed 2', 10, -29, 'U', 'in'), p('out', 'Product', 0, 29, 'D', 'out'), p('jin', 'Jacket inlet', -21, 14, 'L', 'in'), p('jout', 'Jacket outlet', 21, -8, 'R', 'out')],
    inputs: [['h0', 'Leg height', 'm', 2.2], ['D', 'Inside diameter', 'm', null], ['L', 'Tan-tan length', 'm', null], ['tau', 'Residence time', 'min', 30], ['fill', 'Fill level', '%', 75], ['agit', 'Agitator power', 'kW/m3', 0.8], ['duty', 'Jacket duty', 'kW', 0], ['U', 'Jacket U', 'W/m2.K', 450], ['latent', 'Latent heat (fire case)', 'kJ/kg', 2200], ['mwr', 'Relief vapour MW', 'kg/kmol', 18]],
  },
  filter: {
    type: 'filter', name: 'Filter', prefix: 'F', w: 20, h: 36,
    ports: [p('in', 'Inlet', -10, -6, 'L', 'in'), p('out', 'Outlet', 10, 6, 'R', 'out')],
    inputs: [['D', 'Inside diameter', 'm', null], ['L', 'Tan-tan length', 'm', 1.5], ['rate', 'Flow per metre of element', 'm3/h', null], ['relax', 'Relaxation chamber after it', 'm3', 0], ['flux', 'Design flux', 'm3/h.m2', 5], ['mwr', 'Relief vapour MW', 'kg/kmol', 18], ['latent', 'Latent heat (fire case)', 'kJ/kg', 2200]],
  },
};
/** What the filter is: a plain cartridge filter, or one of the two aviation fuel types */
export const FILTERS = ['Cartridge filter', 'Micronic filter, EI 1590', 'Filter / water separator, EI 1581'] as const;
export const filterKind = (e: { type: EqType; params: Record<string, number> }): 0 | 1 | 2 => e.type === 'filter' && (e.params.kind === 1 || e.params.kind === 2) ? e.params.kind : 0;
/** Sizing inputs that matter for this item */
export const inputsOf = (e: { type: EqType; params: Record<string, number> }) => CATALOG[e.type].inputs.filter(([k]) => e.type !== 'filter' || (filterKind(e) ? k !== 'flux' : k !== 'rate' && k !== 'relax'));
export const typeName = (e: { type: EqType; params: Record<string, number> }) => filterKind(e) ? FILTERS[filterKind(e)] : CATALOG[e.type].name;
export const entry = (t: EqType) => CATALOG[t];
export const port = (t: EqType, id: string) => CATALOG[t].ports.find(q => q.id === id) ?? CATALOG[t].ports[0];
/** Port as drawn: a tank with a low inlet has it near the bottom */
export const portAt = (e: { type: EqType; dims: Record<string, number> }, id: string) => { const q = port(e.type, id); return e.type === 'tank' && id === 'in' && e.dims.zin < 2 ? { ...q, y: 17 } : q; };
export const isVessel = (t: EqType) => t === 'vessel_v' || t === 'vessel_h' || t === 'column' || t === 'reactor' || t === 'filter';
export const isRotating = (t: EqType) => t === 'pump' || t === 'compressor';

export interface Nozzle { port: string; pos: Vec3; dir: Vec3 }
export interface Box { min: Vec3; max: Vec3 }
type D = Record<string, number>;

/** Local nozzle positions: x along the equipment axis, y across, z up from the base. */
export function localNozzles(t: EqType, d: D): Nozzle[] {
  const X: Vec3 = [1, 0, 0], Xm: Vec3 = [-1, 0, 0], Y: Vec3 = [0, 1, 0], Ym: Vec3 = [0, -1, 0], U: Vec3 = [0, 0, 1], Dn: Vec3 = [0, 0, -1];
  const n = (port: string, x: number, y: number, z: number, dir: Vec3): Nozzle => ({ port, pos: [x, y, z], dir });
  const r = d.D / 2;
  switch (t) {
    case 'bl_in': return [n('o', 0, 0, 0, X)];
    case 'bl_out': return [n('i', 0, 0, 0, X)];
    case 'tee': return [];
    case 'vessel_v': return [n('in', -r - 0.2, 0, d.h0 + 0.6 * d.L, Xm), n('gas', 0, 0, d.h0 + d.L + d.D / 4 + 0.2, U), n('liq', r + 0.25, 0, d.h0 - 0.7, X)];
    case 'vessel_h': return [n('in', -0.4 * d.L, 0, d.h0 + d.D + 0.2, U), n('gas', 0.38 * d.L, 0, d.h0 + d.D + 0.2, U), n('liq', 0.4 * d.L, 0, d.h0 - 0.2, Dn), n('water', -0.05 * d.L, 0, d.h0 - 0.2, Dn)];
    case 'column': return [n('feed', -r - 0.2, 0, d.h0 + 0.5 * d.L, Xm), n('ovhd', 0, 0, d.h0 + d.L + d.D / 4 + 0.2, U), n('reflux', r + 0.2, 0, d.h0 + d.L - 0.8, X), n('rb_in', 0, r + 0.2, d.h0 + 2.6, Y), n('rb_out', 0, r + 0.2, d.h0 + 0.4, Y), n('btms', r + 0.25, 0, d.h0 - 1, X)];
    case 'tank': return [n('in', -r - 0.2, 0, d.zin ?? d.H - 0.6, Xm), n('out', r + 0.2, 0, 0.85, X)];
    case 'tank_h': return [n('in', -0.35 * d.L, 0, d.h0 + d.D + 0.25, U), n('out', 0.4 * d.L, 0, d.h0 - 0.2, Dn)];
    case 'load': return [n('in', -2.2, 0, 0.85, Xm)];
    case 'unload': return [n('out', 2.2, 0, 0.85, X)];
    case 'pump': return [n('suc', -0.95, 0, 0.85, Xm), n('dis', -0.6, 0, 1.25, U)];
    case 'compressor': return [n('suc', -d.L / 4, 0, d.H + 0.15, U), n('dis', d.L / 4, 0, d.H + 0.15, U)];
    case 'hx': return [n('tb_l', -d.L / 2 + 0.3, 0, d.h0 + d.D + 0.2, U), n('tb_r', -d.L / 2 + 0.3, 0, d.h0 - 0.2, Dn), n('sh_t', 0.32 * d.L, 0, d.h0 + d.D + 0.2, U), n('sh_b', -0.15 * d.L, 0, d.h0 - 0.2, Dn)];
    case 'aircooler': return [n('in', -d.L / 2 - 0.2, 0, d.h0 + 1.2, Xm), n('out', d.L / 2 + 0.2, 0, d.h0 + 0.8, X)];
    case 'heater': return [n('in', -d.W / 2 - 0.2, 0, 0.7 * d.H, Xm), n('out', d.W / 2 + 0.2, 0, 0.35 * d.H, X), n('fuel', 0, -d.W / 2 - 0.2, 0.8, Ym)];
    case 'reactor': return [n('in1', -0.3 * d.D, 0, d.h0 + d.L + 0.4 + 0.1 * d.D, U), n('in2', 0.3 * d.D, 0, d.h0 + d.L + 0.4 + 0.1 * d.D, U), n('out', r + 0.35, 0, d.h0 - 0.7, X), n('jin', 0, -r - 0.3, d.h0 + 0.4, Ym), n('jout', 0, -r - 0.3, d.h0 + 0.8 * d.L, Ym)];
    case 'filter': return [n('in', -r - 0.2, 0, d.h0 + 0.7 * d.L, Xm), n('out', r + 0.2, 0, d.h0 + 0.2, X)];
  }
}
/** Local envelope boxes used for routing obstacles and clash checks. */
export function localBoxes(t: EqType, d: D): Box[] {
  const r = d.D / 2;
  const c = (hx: number, hy: number, z0: number, z1: number, x = 0): Box => ({ min: [x - hx, -hy, z0], max: [x + hx, hy, z1] });
  switch (t) {
    case 'bl_in': case 'bl_out': case 'tee': return [];
    case 'vessel_v': case 'column': case 'filter': return [c(r, r, 0, d.h0 + d.L + d.D / 4)];
    case 'reactor': return [c(r + 0.1, r + 0.1, 0, d.h0 + d.L + 0.1 * d.D), c(0.3, 0.3, d.h0 + d.L, d.h0 + d.L + d.D / 4 + 1.4)];
    case 'vessel_h': return [c(d.L / 2 + d.D / 4, r, d.h0, d.h0 + d.D), c(0.25, r * 0.9, 0, d.h0, -0.28 * d.L), c(0.25, r * 0.9, 0, d.h0, 0.24 * d.L)];
    case 'tank': return [c(r, r, 0, d.H + (d.rh ?? d.D * 0.08))];
    case 'tank_h': return [c(d.L / 2, r, d.h0, d.h0 + d.D), c(0.25, r * 0.9, 0, d.h0, -0.28 * d.L), c(0.25, r * 0.9, 0, d.h0, 0.24 * d.L)];
    case 'load': case 'unload': return [c(2, 0.6, 0, 2.2), c(d.L / 2, d.W / 2, 5.2, 5.6)];
    case 'pump': return [c(0.9, 0.4, 0, 1.15)];
    case 'compressor': return [c(d.L / 2, d.W / 2, 0, d.H)];
    case 'hx': return [c(d.L / 2 + 0.3, r, d.h0, d.h0 + d.D), c(0.2, r * 0.9, 0, d.h0, -0.3 * d.L), c(0.2, r * 0.9, 0, d.h0, 0.2 * d.L)];
    case 'aircooler': return [c(d.L / 2, d.W / 2, d.h0 - 0.6, d.h0 + 1.6)];
    case 'heater': return [c(d.W / 2, d.W / 2, 0, d.H), c(0.6, 0.6, d.H, d.H * 1.8)];
  }
}
export function toWorld(v: Vec3, eq: { e: number; n: number; el: number; rot: number }, isDir = false): Vec3 {
  const a = eq.rot * Math.PI / 180, cs = Math.round(Math.cos(a)), sn = Math.round(Math.sin(a));
  const x = v[0] * cs - v[1] * sn, y = v[0] * sn + v[1] * cs;
  return isDir ? [x, y, v[2]] : [x + eq.e, y + eq.n, v[2] + eq.el];
}
export function boxToWorld(b: Box, eq: { e: number; n: number; el: number; rot: number }): Box {
  const a = toWorld(b.min, eq), c = toWorld(b.max, eq);
  return { min: [Math.min(a[0], c[0]), Math.min(a[1], c[1]), a[2]], max: [Math.max(a[0], c[0]), Math.max(a[1], c[1]), c[2]] };
}
