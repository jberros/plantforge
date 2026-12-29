/** Starting projects, one per industry. Illustrative data with closed mass balances; not a design. */
import type { Equipment, EqType, Line, Project, Stream, Industry, Basis } from './types';
import { applyRules } from './rules';
import { makeAirport } from './airport';

export const basis = (o: Partial<Basis> = {}): Basis => ({
  site: 'Coastal, industrial atmosphere', ambientMin: 2, ambientMax: 42, ambientDesign: 35, windSpeed: 45, seismic: 'To be confirmed for site',
  soilBearing: 150, corrosionAllowance: 3, designLife: 25,
  codes: { vessels: 'ASME BPVC VIII-1', piping: 'ASME B31.3', tanks: 'API 650', pumps: 'API 610', exchangers: 'TEMA R / API 660', electrical: 'IEC', relief: 'API 520 / 521' },
  voltageMV: 6600, voltageLV: 400, frequency: 50, northDeg: 0, ...o,
});
export type EqIn = [tag: string, type: EqType, service: string, x: number, y: number, e: number, n: number, el?: number, rot?: 0 | 90 | 180 | 270, params?: Record<string, number>, extra?: Partial<Equipment>];
const CS = 'Carbon steel (SA-516-70)', SS = 'Stainless steel (SA-240-316L)';
export const mkEq = (rows: EqIn[], material = CS): Equipment[] => rows.map(([tag, type, service, x, y, e, n, el = 0, rot = 0, params = {}, extra = {}]) => ({ id: tag, tag, type, service, x, y, e, n, el, rot, params, material, ...extra }));
export type LnIn = [no: number, from: string, to: string, fluid: string, stream: Stream, extra?: Partial<Line>];
export const mkLn = (rows: LnIn[]): Line[] => rows.map(([no, from, to, fluid, stream, extra = {}]) => {
  const [fe, fp] = from.split('.'), [te, tp] = to.split('.');
  return { id: `L${no}`, no, from: { eq: fe, port: fp }, to: { eq: te, port: tp }, fluid, stream, items: [], insulation: 'N', ...extra };
});
const L = (flow: number, t: number, p: number, rho: number, mu: number, comp: Stream['comp']): Stream => ({ phase: 'L', flow, t, p, rho, mu, comp });
const V = (flow: number, t: number, p: number, mw: number, z: number, mu: number, comp: Stream['comp']): Stream => ({ phase: 'V', flow, t, p, mw, z, mu, comp });
const M = (flow: number, t: number, p: number, rho: number, mu: number, comp: Stream['comp']): Stream => ({ phase: 'M', flow, t, p, rho, mu, comp });

export const base = (o: { name: string; number: string; industry: Industry; unit: string; area: number; description: string; rack: Project['rack']; equipment: Equipment[]; lines: Line[]; farm?: Project['farm']; avia?: Project['avia']; basis?: Basis }): Project => applyRules({
  schema: 1, id: crypto.randomUUID(), client: 'Client name', contractor: 'Contractor name', location: 'Site location', phase: 'FEED', basis: basis(), instruments: [], docs: {}, updated: new Date().toISOString(), ...o,
});

export const oilGas = () => base({
  name: 'Wellstream separation, compression and crude storage', number: 'PF-1001', industry: 'Oil & Gas', unit: 'Unit 100, Separation', area: 100,
  description: 'Wellstream is heated against hot oil and separated into gas, oil and produced water. Gas is scrubbed, compressed and cooled for export. Oil is flashed in a low-pressure separator, stored in a crude tank and pumped to the export pipeline. Produced water is held in a tank and pumped to disposal.',
  rack: { e0: 2, e1: 80, n: 20, width: 6, el: 5.5 },
  equipment: mkEq([
    ['BL-101', 'bl_in', 'Wellstream from manifold', 50, 250, 0, 18, 5.5],
    ['BL-102', 'bl_in', 'Hot oil supply', 50, 150, 0, 21.6, 5.5],
    ['BL-103', 'bl_out', 'Hot oil return', 60, 340, 0, 22.4, 5.5],
    ['BL-104', 'bl_out', 'Export gas', 792, 100, 82, 21.6, 5.5, 180],
    ['BL-105', 'bl_out', 'Export oil', 792, 310, 82, 18, 5.5, 180],
    ['BL-106', 'bl_out', 'Produced water to disposal', 792, 412, 82, 18.8, 5.5, 180],
    ['BL-107', 'bl_out', 'Closed drain', 520, 225, 82, 20, 5.5, 180],
    ['BL-108', 'bl_out', 'LP gas to fuel or flare', 560, 262, 82, 19.2, 5.5, 180],
    ['E-101', 'hx', 'Wellstream heater', 140, 250, 8, 30, 0, 90, { duty: 1917, U: 300 }],
    ['V-101', 'vessel_h', 'Three-phase separator', 265, 250, 18, 31.5, 0, 90, { tret: 8 }],
    ['V-103', 'vessel_h', 'Low-pressure separator', 420, 285, 60, 31, 5, 90, { tret: 5, mwr: 58 }],
    ['V-102', 'vessel_v', 'Compressor suction scrubber', 385, 150, 28, 28, 0, 0, { mwr: 44 }],
    ['K-101', 'compressor', 'Export gas compressor', 510, 100, 38, 29, 0, 0, { k: 1.22 }],
    ['E-102', 'aircooler', 'Export gas cooler', 640, 105, 51, 31, 0, 0, { duty: 584, U: 350 }],
    ['P-101', 'pump', 'Crude transfer pumps', 520, 340, 60, 12, 0, 90, {}, { spared: true }],
    ['TK-102', 'tank', 'Crude oil tank', 645, 336, 76, -3, 0, 0, { days: 0.5 }],
    ['P-103', 'pump', 'Crude export pumps', 730, 353, 88, 12, 0, 90, {}, { spared: true }],
    ['TK-101', 'tank', 'Produced water tank', 400, 410, 30, 5, 0, 0, { days: 1 }],
    ['P-102', 'pump', 'Produced water pumps', 560, 427, 47, 11, 0, 0, {}, { spared: true }],
  ]),
  lines: mkLn([
    [1, 'BL-101.o', 'E-101.tb_l', 'PM', M(100000, 25, 12, 118, 1.1, { 'Light gas (C1-C4)': 8000, 'Oil (C5+)': 72000, Water: 20000 })],
    [2, 'E-101.tb_r', 'V-101.in', 'PM', M(100000, 55, 10.4, 98, 0.8, { 'Light gas (C1-C4)': 8000, 'Oil (C5+)': 72000, Water: 20000 }), { insulation: 'H' }],
    [3, 'V-101.gas', 'V-102.in', 'PG', V(8000, 55, 10, 22, 0.96, 0.012, { 'Light gas (C1-C4)': 7400, 'Oil (C5+)': 500, Water: 100 })],
    [4, 'V-102.gas', 'K-101.suc', 'PG', V(7640, 54, 9.2, 21.6, 0.96, 0.012, { 'Light gas (C1-C4)': 7400, 'Oil (C5+)': 200, Water: 40 })],
    [5, 'K-101.dis', 'E-102.in', 'PG', V(7640, 172, 40, 21.6, 0.96, 0.016, { 'Light gas (C1-C4)': 7400, 'Oil (C5+)': 200, Water: 40 }), { insulation: 'P' }],
    [6, 'E-102.out', 'BL-104.i', 'PG', V(7640, 55, 39.5, 21.6, 0.9, 0.013, { 'Light gas (C1-C4)': 7400, 'Oil (C5+)': 200, Water: 40 })],
    [7, 'V-102.liq', 'BL-107.i', 'CD', L(360, 54, 9.2, 760, 0.6, { 'Oil (C5+)': 300, Water: 60 })],
    [8, 'V-101.liq', 'V-103.in', 'PL', L(72400, 55, 10, 815, 3.2, { 'Light gas (C1-C4)': 600, 'Oil (C5+)': 71400, Water: 400 })],
    [9, 'P-101.dis', 'TK-102.in', 'PL', L(71700, 52, 4, 828, 3.6, { 'Light gas (C1-C4)': 40, 'Oil (C5+)': 71270, Water: 390 })],
    [10, 'V-101.water', 'TK-101.in', 'PW', L(19600, 55, 10, 1010, 0.55, { 'Oil (C5+)': 100, Water: 19500 })],
    [11, 'TK-101.out', 'P-102.suc', 'PW', L(19600, 45, 0.5, 1012, 0.62, { 'Oil (C5+)': 100, Water: 19500 })],
    [12, 'P-102.dis', 'BL-106.i', 'PW', L(19600, 45, 6, 1012, 0.62, { 'Oil (C5+)': 100, Water: 19500 })],
    [15, 'V-103.liq', 'P-101.suc', 'PL', L(71700, 52, 1, 828, 3.6, { 'Light gas (C1-C4)': 40, 'Oil (C5+)': 71270, Water: 390 })],
    [16, 'TK-102.out', 'P-103.suc', 'PL', { ...L(71700, 45, 0.5, 832, 4.4, { 'Light gas (C1-C4)': 40, 'Oil (C5+)': 71270, Water: 390 }), pv: 0.55 }],
    [17, 'P-103.dis', 'BL-105.i', 'PL', L(71700, 47, 32, 832, 4.4, { 'Light gas (C1-C4)': 40, 'Oil (C5+)': 71270, Water: 390 })],
    [18, 'V-103.gas', 'BL-108.i', 'PG', V(700, 52, 1, 38, 0.98, 0.01, { 'Light gas (C1-C4)': 560, 'Oil (C5+)': 130, Water: 10 })],
    [13, 'BL-102.o', 'E-101.sh_t', 'HOS', L(75000, 180, 6, 765, 0.9, { 'Hot oil': 75000 }), { insulation: 'H' }],
    [14, 'E-101.sh_b', 'BL-103.i', 'HOR', L(75000, 140, 4.2, 795, 1.3, { 'Hot oil': 75000 }), { insulation: 'H' }],
  ]),
});

const bt = (b: number, t: number) => ({ Benzene: b, Toluene: t });
export const petrochem = () => base({
  name: 'Benzene / toluene splitter', number: 'PF-2001', industry: 'Petrochemicals', unit: 'Unit 200, BT fractionation', area: 200,
  description: 'A benzene / toluene mixture is preheated with LP steam and fractionated in a 40-tray column. Overhead vapour is condensed with cooling water, collected in a reflux drum, and split between reflux and benzene product. Toluene leaves as bottoms product. A steam thermosiphon reboiler supplies column heat.',
  rack: { e0: 2, e1: 62, n: 20, width: 6, el: 5.5 },
  equipment: mkEq([
    ['BL-201', 'bl_in', 'BT feed from storage', 50, 260, 0, 18, 5.5],
    ['BL-202', 'bl_in', 'LP steam to preheater', 60, 170, 0, 21.4, 5.5],
    ['BL-203', 'bl_out', 'Condensate from preheater', 70, 345, 0, 22.2, 5.5],
    ['BL-204', 'bl_in', 'Cooling water supply', 420, 62, 64, 21, 5.5, 180],
    ['BL-205', 'bl_out', 'Cooling water return', 620, 62, 64, 22, 5.5, 180],
    ['BL-206', 'bl_out', 'Benzene product', 792, 215, 64, 18, 5.5, 180],
    ['BL-207', 'bl_out', 'Toluene product', 792, 406, 64, 18.8, 5.5, 180],
    ['BL-208', 'bl_in', 'LP steam to reboiler', 362, 388, 64, 19.6, 5.5, 180],
    ['BL-209', 'bl_out', 'Condensate from reboiler', 640, 345, 64, 20.3, 5.5, 180],
    ['E-201', 'hx', 'Feed preheater', 160, 260, 8, 30, 0, 90, { duty: 1670, U: 550, F: 1 }],
    ['C-201', 'column', 'BT splitter', 290, 255, 20, 28.5, 0, 0, { trays: 40, h0: 5.5 }],
    ['E-203', 'hx', 'BT splitter reboiler', 470, 345, 21.05, 36.5, 0, 0, { duty: 7900, U: 900, F: 1 }],
    ['E-202', 'hx', 'Overhead condenser', 440, 118, 35, 29, 9.5, 0, { duty: 7660, U: 700 }],
    ['V-201', 'vessel_h', 'Reflux drum', 570, 160, 36, 29, 4.5, 0, { mwr: 78, latent: 390 }],
    ['P-201', 'pump', 'Reflux and product pumps', 610, 240, 42, 12, 0, 90, {}, { spared: true }],
    ['T-201', 'tee', 'Reflux / product split', 660, 215, 46, 19, 6.7],
    ['P-202', 'pump', 'Toluene product pumps', 420, 420, 26, 12, 0, 90, {}, { spared: true }],
  ]),
  lines: mkLn([
    [1, 'BL-201.o', 'E-201.tb_l', 'PL', L(50000, 30, 4, 870, 0.6, bt(25000, 25000))],
    [2, 'E-201.tb_r', 'C-201.feed', 'PL', L(50000, 95, 1.2, 798, 0.31, bt(25000, 25000)), { insulation: 'H' }],
    [3, 'C-201.ovhd', 'E-202.sh_t', 'PG', V(70000, 90, 0.4, 78.2, 0.96, 0.009, bt(69650, 350)), { insulation: 'H' }],
    [4, 'E-202.sh_b', 'V-201.in', 'PL', L(70000, 75, 0.25, 820, 0.34, bt(69650, 350))],
    [5, 'V-201.liq', 'P-201.suc', 'PL', L(70000, 75, 0.25, 820, 0.34, bt(69650, 350))],
    [6, 'P-201.dis', 'T-201.d', 'PL', L(70000, 76, 6, 820, 0.34, bt(69650, 350))],
    [7, 'T-201.a', 'C-201.reflux', 'PL', L(45000, 76, 5.8, 820, 0.34, bt(44775, 225))],
    [8, 'T-201.b', 'BL-206.i', 'PL', L(25000, 76, 5.8, 820, 0.34, bt(24875, 125))],
    [9, 'C-201.rb_out', 'E-203.sh_b', 'PL', L(320000, 128, 0.7, 775, 0.25, bt(1600, 318400)), { insulation: 'H' }],
    [10, 'E-203.sh_t', 'C-201.rb_in', 'PM', M(320000, 129, 0.7, 17.3, 0.2, bt(1600, 318400)), { insulation: 'H' }],
    [11, 'C-201.btms', 'P-202.suc', 'PL', L(25000, 128, 0.7, 775, 0.25, bt(125, 24875)), { insulation: 'H' }],
    [12, 'P-202.dis', 'BL-207.i', 'PL', L(25000, 129, 5, 775, 0.25, bt(125, 24875)), { insulation: 'H' }],
    [13, 'BL-202.o', 'E-201.sh_t', 'LS', V(2852, 155, 4, 18.02, 0.96, 0.014, { Steam: 2852 }), { insulation: 'H' }],
    [14, 'E-201.sh_b', 'BL-203.i', 'LC', L(2852, 150, 3.8, 917, 0.18, { Steam: 2852 }), { insulation: 'H' }],
    [15, 'BL-204.o', 'E-202.tb_l', 'CWS', L(659700, 30, 4, 996, 0.8, { 'Cooling water': 659700 })],
    [16, 'E-202.tb_r', 'BL-205.i', 'CWR', L(659700, 40, 2.2, 992, 0.65, { 'Cooling water': 659700 })],
    [17, 'BL-208.o', 'E-203.tb_l', 'LS', V(13490, 155, 4, 18.02, 0.96, 0.014, { Steam: 13490 }), { insulation: 'H' }],
    [18, 'E-203.tb_r', 'BL-209.i', 'LC', L(13490, 150, 3.8, 917, 0.18, { Steam: 13490 }), { insulation: 'H' }],
  ]),
});

const ac = (a: number, n: number, s: number, w: number) => Object.fromEntries(Object.entries({ 'Acetic acid': a, 'Sodium hydroxide': n, 'Sodium acetate': s, Water: w }).filter(x => x[1]));
export const chemical = () => base({
  name: 'Sodium acetate reaction unit', number: 'PF-3001', industry: 'Chemicals', unit: 'Unit 300, Reaction', area: 300,
  description: 'Dilute acetic acid is pumped from storage to a cooled stirred-tank reactor and neutralised with caustic soda. Sodium acetate solution is pumped through a product cooler and filter to product storage, then transferred to the battery limit.',
  rack: { e0: 2, e1: 68, n: 20, width: 6, el: 5.5 },
  equipment: mkEq([
    ['BL-301', 'bl_in', 'Acetic acid, 30 wt%', 50, 300, 0, 18, 5.5],
    ['BL-302', 'bl_in', 'Caustic soda, 20 wt%', 130, 90, 0, 21, 5.5],
    ['BL-303', 'bl_in', 'Cooling water to jacket', 200, 210, 0, 21.8, 5.5],
    ['BL-304', 'bl_out', 'Cooling water from jacket', 470, 180, 0, 22.4, 6.3],
    ['BL-305', 'bl_in', 'Cooling water to E-301', 480, 235, 70, 21.8, 5.5, 180],
    ['BL-306', 'bl_out', 'Cooling water from E-301', 610, 365, 70, 22.4, 5.5, 180],
    ['BL-307', 'bl_out', 'Sodium acetate product', 792, 398, 70, 18, 5.5, 180],
    ['TK-301', 'tank', 'Acetic acid tank', 140, 314, 10, 5, 0, 0, { days: 2 }],
    ['P-301', 'pump', 'Acid feed pumps', 235, 331, 23.5, 12, 0, 0, {}, { spared: true }],
    ['R-301', 'reactor', 'Neutralisation reactor', 340, 200, 26, 29, 0, 0, { tau: 60, duty: 250, U: 550, agit: 0.8 }],
    ['P-302', 'pump', 'Reactor discharge pumps', 420, 300, 34, 12, 0, 90, {}, { spared: true }],
    ['E-301', 'hx', 'Product cooler', 540, 300, 41, 30, 0, 90, { duty: 317, U: 800, F: 0.9, Lt: 4.9 }],
    ['F-301', 'filter', 'Product filter', 625, 306, 49, 28],
    ['TK-302', 'tank', 'Product tank', 696, 326, 52, 3, 0, 0, { days: 1.5 }],
    ['P-303', 'pump', 'Product transfer pumps', 700, 412, 62, 10, 0, 90, {}, { spared: true }],
  ], SS),
  lines: mkLn([
    [1, 'BL-301.o', 'TK-301.in', 'PL', L(10000, 25, 3, 1037, 1.5, ac(3000, 0, 0, 7000))],
    [2, 'TK-301.out', 'P-301.suc', 'PL', L(10000, 25, 0.5, 1037, 1.5, ac(3000, 0, 0, 7000))],
    [3, 'P-301.dis', 'R-301.in1', 'PL', L(10000, 25, 4, 1037, 1.5, ac(3000, 0, 0, 7000))],
    [4, 'BL-302.o', 'R-301.in2', 'CH', L(9991.5, 25, 5, 1219, 4.5, ac(0, 1998.3, 0, 7993.2))],
    [5, 'R-301.out', 'P-302.suc', 'PL', L(19991.5, 50, 1, 1085, 1.1, ac(0, 0, 4098.1, 15893.4))],
    [6, 'P-302.dis', 'E-301.tb_l', 'PL', L(19991.5, 50, 5, 1085, 1.1, ac(0, 0, 4098.1, 15893.4))],
    [7, 'E-301.tb_r', 'F-301.in', 'PL', L(19991.5, 35, 4.4, 1092, 1.5, ac(0, 0, 4098.1, 15893.4))],
    [8, 'F-301.out', 'TK-302.in', 'PL', L(19991.5, 35, 3.4, 1092, 1.5, ac(0, 0, 4098.1, 15893.4))],
    [9, 'TK-302.out', 'P-303.suc', 'PL', L(19991.5, 35, 0.5, 1092, 1.5, ac(0, 0, 4098.1, 15893.4))],
    [10, 'P-303.dis', 'BL-307.i', 'PL', L(19991.5, 35, 6, 1092, 1.5, ac(0, 0, 4098.1, 15893.4))],
    [11, 'BL-303.o', 'R-301.jin', 'CWS', L(43060, 28, 4, 996, 0.83, { 'Cooling water': 43060 })],
    [12, 'R-301.jout', 'BL-304.i', 'CWR', L(43060, 33, 2.3, 994, 0.75, { 'Cooling water': 43060 })],
    [13, 'BL-305.o', 'E-301.sh_t', 'CWS', L(54600, 28, 4, 996, 0.83, { 'Cooling water': 54600 })],
    [14, 'E-301.sh_b', 'BL-306.i', 'CWR', L(54600, 33, 2.3, 994, 0.75, { 'Cooling water': 54600 })],
  ]),
});

export const liq = (flow: number, name: string, p: number, rho: number, mu: number, pv: number, t = 25): Stream => ({ ...L(flow, t, p, rho, mu, { [name]: flow }), pv });
export const tankFarm = () => base({
  name: 'Crude and product tank farm', number: 'PF-4001', industry: 'Oil & Gas', unit: 'Unit 400, Storage', area: 400,
  description: 'Crude oil arrives by pipeline and is held in two external floating roof tanks, then pumped to the refinery. Gasoline is stored in a tank with an internal floating roof and diesel in a fixed cone roof tank; both are pumped to truck loading. Each pair of tanks shares a bund.',
  rack: { e0: 2, e1: 140, n: 60, width: 6, el: 5.5 },
  equipment: mkEq([
    ['BL-401', 'bl_in', 'Crude oil from pipeline', 50, 117, 0, 61, 5.5], ['BL-402', 'bl_out', 'Crude oil to refinery', 792, 200, 144, 61.5, 5.5, 180],
    ['BL-403', 'bl_in', 'Gasoline from refinery', 50, 347, 0, 59.4, 5.5], ['BL-404', 'bl_out', 'Gasoline to truck loading', 792, 330, 144, 59.4, 5.5, 180],
    ['BL-405', 'bl_in', 'Diesel from refinery', 50, 447, 0, 58, 5.5], ['BL-406', 'bl_out', 'Diesel to truck loading', 792, 430, 144, 58, 5.5, 180],
    ['T-401', 'tee', 'Crude to either tank', 140, 117, 14, 61.6, 6.7], ['T-402', 'tee', 'Crude from either tank', 520, 217, 63, 79, 0.85],
    ['TK-401', 'tank', 'Crude oil tank', 280, 100, 38, 120, 0, 0, { D: 30, H: 14.5, roof: 2, mixers: 1 }], ['TK-402', 'tank', 'Crude oil tank', 280, 215, 88, 120, 0, 0, { D: 30, H: 14.5, roof: 2, mixers: 1 }],
    ['TK-403', 'tank', 'Gasoline tank', 280, 330, 32, 14, 0, 0, { D: 20, H: 14.5, roof: 1 }], ['TK-404', 'tank', 'Diesel tank', 280, 430, 78, 14, 0, 0, { D: 24, H: 14.5 }],
    ['P-401', 'pump', 'Crude transfer pumps', 620, 217, 110, 70, 0, 90, {}, { spared: true }], ['P-402', 'pump', 'Gasoline loading pumps', 540, 347, 56, 50, 0, 90, {}, { spared: true }], ['P-403', 'pump', 'Diesel loading pumps', 540, 447, 104, 50, 0, 90, {}, { spared: true }],
  ]),
  lines: mkLn([
    [1, 'BL-401.o', 'T-401.a', 'PL', liq(425000, 'Crude oil', 4, 850, 8, 0.55)], [2, 'T-401.b', 'TK-401.in', 'PL', liq(212500, 'Crude oil', 2.5, 850, 8, 0.55)], [3, 'T-401.d', 'TK-402.in', 'PL', liq(212500, 'Crude oil', 2.5, 850, 8, 0.55)],
    [4, 'TK-401.out', 'T-402.c', 'PL', liq(212500, 'Crude oil', 0.6, 850, 8, 0.55)], [5, 'TK-402.out', 'T-402.a', 'PL', liq(212500, 'Crude oil', 0.6, 850, 8, 0.55)], [6, 'T-402.b', 'P-401.suc', 'PL', liq(425000, 'Crude oil', 0.5, 850, 8, 0.55)], [7, 'P-401.dis', 'BL-402.i', 'PL', liq(425000, 'Crude oil', 8, 850, 8, 0.55)],
    [8, 'BL-403.o', 'TK-403.in', 'PL', liq(111000, 'Gasoline', 3, 740, 0.5, 0.6)], [9, 'TK-403.out', 'P-402.suc', 'PL', liq(111000, 'Gasoline', 0.5, 740, 0.5, 0.6)], [10, 'P-402.dis', 'BL-404.i', 'PL', liq(111000, 'Gasoline', 5, 740, 0.5, 0.6)],
    [11, 'BL-405.o', 'TK-404.in', 'PL', liq(126000, 'Diesel', 3, 840, 3.5, 0.01)], [12, 'TK-404.out', 'P-403.suc', 'PL', liq(126000, 'Diesel', 0.5, 840, 3.5, 0.01)], [13, 'P-403.dis', 'BL-406.i', 'PL', liq(126000, 'Diesel', 5, 840, 3.5, 0.01)],
  ]),
  farm: { bunds: [{ id: 'B1', name: 'Crude tank bund', tanks: ['TK-401', 'TK-402'] }, { id: 'B2', name: 'Product tank bund', tanks: ['TK-403', 'TK-404'] }] },
});

/** Airport fuel depot: Jet A-1 and Avgas storage, filtration, apron hydrant system and tanker loading, built from design inputs */
export const airport = () => makeAirport();

export const blank = (): Project => base({
  name: 'New project', number: 'PF-0001', industry: 'Oil & Gas', unit: 'Unit 100', area: 100, description: 'Describe the process here.',
  rack: { e0: 2, e1: 52, n: 20, width: 6, el: 5.5 }, equipment: [], lines: [],
});

export const TEMPLATES: { id: string; industry: string; name: string; make: () => Project }[] = [
  { id: 'og', industry: 'Oil & Gas', name: 'Wellstream separation, compression and crude storage', make: oilGas },
  { id: 'pc', industry: 'Petrochemicals', name: 'Benzene / toluene splitter', make: petrochem },
  { id: 'ch', industry: 'Chemicals', name: 'Sodium acetate reaction unit', make: chemical },
  { id: 'tf', industry: 'Oil & Gas', name: 'Crude and product tank farm', make: tankFarm },
  { id: 'av', industry: 'Aviation fuel', name: 'Airport fuel depot and hydrant system', make: airport },
  { id: 'new', industry: 'Any', name: 'Blank project', make: blank },
];
