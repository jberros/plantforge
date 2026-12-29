/** Dimensional and material tables. Values are indicative and must be verified against the code edition in force. */

/** NPS -> [OD, sch10S, sch40, sch80, sch160] in inches (ASME B36.10M / B36.19M). */
const PIPE_IN: Record<number, [number, number, number, number, number]> = {
  0.5: [0.84, 0.083, 0.109, 0.147, 0.188], 0.75: [1.05, 0.083, 0.113, 0.154, 0.219],
  1: [1.315, 0.109, 0.133, 0.179, 0.25], 1.5: [1.9, 0.109, 0.145, 0.2, 0.281],
  2: [2.375, 0.109, 0.154, 0.218, 0.344], 3: [3.5, 0.12, 0.216, 0.3, 0.438],
  4: [4.5, 0.12, 0.237, 0.337, 0.531], 6: [6.625, 0.134, 0.28, 0.432, 0.719],
  8: [8.625, 0.148, 0.322, 0.5, 0.906], 10: [10.75, 0.165, 0.365, 0.594, 1.125],
  12: [12.75, 0.18, 0.406, 0.688, 1.312], 14: [14, 0.188, 0.438, 0.75, 1.406],
  16: [16, 0.188, 0.5, 0.844, 1.594], 18: [18, 0.188, 0.562, 0.938, 1.781],
  20: [20, 0.218, 0.594, 1.031, 1.969], 24: [24, 0.25, 0.688, 1.219, 2.344],
  // No schedule 80 or 160 is made in these sizes, so the check must see no extra wall
  32: [32, 0.312, 0.688, 0.688, 0.688], 36: [36, 0.312, 0.75, 0.75, 0.75],
};
export const NPS = Object.keys(PIPE_IN).map(Number).sort((a, b) => a - b);
export type Sch = '10S' | '40' | '80' | '160';
export const SCHEDULES: Sch[] = ['10S', '40', '80', '160'];
/** Outside diameter, mm */
export const od = (nps: number) => PIPE_IN[nps][0] * 25.4;
/** Wall thickness, mm */
export const wall = (nps: number, sch: Sch) => PIPE_IN[nps][1 + SCHEDULES.indexOf(sch)] * 25.4;
/** Steel pipe mass, kg/m */
export const pipeMass = (nps: number, sch: Sch) => { const t = wall(nps, sch); return 0.0246615 * t * (od(nps) - t); };
export const npsLabel = (n: number) => ({ 0.5: '1/2', 0.75: '3/4', 1.5: '1-1/2' } as Record<number, string>)[n] ?? String(n);

const tableAt = (nps: number, t: Record<number, number>) => {
  const k = Object.keys(t).map(Number).sort((a, b) => a - b).find(x => x >= nps);
  return k === undefined ? Math.max(...Object.values(t)) : t[k];
};
const F2F150 = { 0.5: 108, 0.75: 117, 1: 127, 1.5: 165, 2: 178, 3: 203, 4: 229, 6: 267, 8: 292, 10: 330, 12: 356, 14: 381, 16: 406, 18: 432, 20: 457, 24: 508, 32: 660, 36: 711 };
const F2F300 = { 0.5: 140, 0.75: 152, 1: 165, 1.5: 190, 2: 216, 3: 283, 4: 305, 6: 403, 8: 419, 10: 457, 12: 502, 14: 762, 16: 838, 18: 914, 20: 991, 24: 1143, 32: 1524, 36: 1727 };
/** Valve face-to-face, mm (gate valve lengths used for all in-line valves). */
export const f2f = (nps: number, rating: number) => tableAt(nps, rating <= 150 ? F2F150 : F2F300);
const WN = { 0.5: 48, 0.75: 52, 1: 56, 1.5: 62, 2: 64, 3: 70, 4: 76, 6: 89, 8: 102, 10: 102, 12: 114, 14: 127, 16: 127, 18: 140, 20: 145, 24: 152, 32: 143, 36: 156 };
/** Weld-neck flange length through hub, mm (Class 150). */
export const wnLen = (nps: number) => tableAt(nps, WN);
/** Long-radius elbow centre-to-end, mm (ASME B16.9). */
export const elbow = (nps: number) => nps === 0.5 || nps === 0.75 ? 38 : nps * 38.1;

const RED = { 0.75: 38, 1: 51, 1.5: 64, 2: 76, 3: 89, 4: 102, 6: 140, 8: 152, 10: 178, 12: 203, 14: 330, 16: 356, 18: 381, 20: 508, 24: 508, 32: 610, 36: 610 };
/** Reducer end to end by large end, mm (ASME B16.9) */
export const redLen = (nps: number) => tableAt(nps, RED);
const TEE = { 0.5: 25, 0.75: 29, 1: 38, 1.5: 57, 2: 64, 3: 86, 4: 105, 6: 143, 8: 178, 10: 216, 12: 254, 14: 279, 16: 305, 18: 343, 20: 381, 24: 432, 32: 597, 36: 673 };
/** Straight tee centre to end, mm (ASME B16.9) */
export const teeLen = (nps: number) => tableAt(nps, TEE);
/** Branch connection for a run and branch size */
export const branchFitting = (run: number, br: number) => br >= run ? 'Tee, equal' : br >= 2 && NPS.indexOf(run) - NPS.indexOf(br) <= 2 ? 'Tee, reducing' : br >= 2 ? 'Weldolet' : 'Sockolet';
/** Typical rated Cv of a globe control valve by body size; for body selection only */
export const BODY_CV: [number, number][] = [[1, 12], [1.5, 28], [2, 50], [3, 110], [4, 195], [6, 420], [8, 700], [10, 1050], [12, 1500], [14, 1900], [16, 2500], [18, 3100], [20, 3900], [24, 5500]];

export type Family = 'CS' | 'SS';
/** ASME B16.5 pressure ratings, bar. CS = group 1.1, SS = group 2.3 (304L/316L). */
const RT = [38, 50, 100, 150, 200, 250, 300, 350, 400];
const RATING: Record<Family, Record<number, number[]>> = {
  CS: {
    150: [19.6, 19.2, 17.7, 15.8, 13.8, 12.1, 10.2, 8.4, 6.5],
    300: [51.1, 50.1, 46.6, 45.1, 43.8, 41.9, 39.8, 37.6, 34.7],
    600: [102.1, 100.2, 93.2, 90.2, 87.6, 83.9, 79.6, 75.1, 69.4],
    900: [153.2, 150.4, 139.8, 135.2, 131.4, 125.8, 119.5, 112.7, 104.2],
  },
  SS: {
    150: [15.9, 15.3, 13.3, 12, 11.2, 10.5, 10, 8.4, 6.5],
    300: [41.4, 40, 34.8, 31.4, 29.2, 27.5, 26.1, 25.1, 24.3],
    600: [82.7, 80, 69.6, 62.8, 58.3, 54.9, 52.1, 50.1, 48.6],
    900: [124.1, 120.1, 104.4, 94.2, 87.5, 82.4, 78.2, 75.2, 72.9],
  },
};
const interp = (x: number, xs: number[], ys: number[]) => {
  if (x <= xs[0]) return ys[0];
  for (let i = 1; i < xs.length; i++) if (x <= xs[i]) return ys[i - 1] + (ys[i] - ys[i - 1]) * (x - xs[i - 1]) / (xs[i] - xs[i - 1]);
  return NaN;
};
export const flangeRating = (f: Family, cls: number, t: number) => interp(t, RT, RATING[f][cls]);
/** Lowest flange class that holds P (barg) at T (degC); undefined when none in the table does. */
export const pickRating = (f: Family, p: number, t: number) => [150, 300, 600, 900].find(c => flangeRating(f, c, t) >= p);

/** Allowable stress, MPa. */
const ST = [38, 93, 149, 204, 260, 316, 343, 371];
const STRESS: Record<string, number[]> = {
  'A106-B': [138, 138, 138, 138, 130, 119, 117, 114],
  'A312-TP316L': [115, 115, 115, 108, 102, 96.5, 95, 93],
  'SA-516-70': [138, 138, 138, 138, 138, 134, 130, 125],
  'SA-240-316L': [115, 115, 115, 108, 102, 96.5, 95, 93],
};
export const allowable = (mat: string, t: number) => interp(t, ST, STRESS[mat] ?? STRESS['A106-B']);
export const family = (material: string): Family => /316|304|SS/i.test(material) ? 'SS' : 'CS';
export const MATERIALS = ['Carbon steel (SA-516-70)', 'Stainless steel (SA-240-316L)', 'Carbon steel + 316L clad'];
export const plateMat = (material: string) => /clad/i.test(material) ? 'SA-516-70' : family(material) === 'SS' ? 'SA-240-316L' : 'SA-516-70';

export interface PipeClass { code: string; rating: number; family: Family; pipe: string; ca: number; fittings: string; flanges: string; bolting: string; gasket: string; valves: string; notes: string }
export const PIPE_CLASSES: PipeClass[] = ([[150, 'A'], [300, 'B'], [600, 'D'], [900, 'E']] as [number, string][]).flatMap(([rating, l]) => [
  { code: `${l}1A`, rating, family: 'CS' as Family, pipe: 'A106-B', ca: 3, fittings: 'ASTM A234 WPB, ASME B16.9, butt weld (NPS 2 and larger); ASTM A105 Class 3000 SW (NPS 1-1/2 and smaller)', flanges: `ASTM A105, ASME B16.5, Class ${rating} RF weld neck`, bolting: 'ASTM A193 B7 / A194 2H', gasket: 'Spiral wound, 316 SS / graphite, inner and outer ring', valves: `Class ${rating} flanged, ASTM A216 WCB body, trim 8 (API 600 gate, BS 1873 globe, BS 1868 check)`, notes: 'General process, utilities, non-corrosive hydrocarbon service' },
  { code: `${l}3K`, rating, family: 'SS' as Family, pipe: 'A312-TP316L', ca: 0, fittings: 'ASTM A403 WP316L, ASME B16.9, butt weld (NPS 2 and larger); ASTM A182 F316L Class 3000 SW (NPS 1-1/2 and smaller)', flanges: `ASTM A182 F316L, ASME B16.5, Class ${rating} RF weld neck`, bolting: 'ASTM A193 B8M Cl.2 / A194 8M', gasket: 'Spiral wound, 316 SS / PTFE or graphite, inner and outer ring', valves: `Class ${rating} flanged, ASTM A351 CF3M body, 316L trim`, notes: 'Corrosive and high-purity service' },
]);
export const pipeClass = (code: string) => PIPE_CLASSES.find(c => c.code === code);

/** IEC preferred motor ratings, kW */
export const MOTORS = [0.75, 1.1, 1.5, 2.2, 3, 4, 5.5, 7.5, 11, 15, 18.5, 22, 30, 37, 45, 55, 75, 90, 110, 132, 160, 200, 250, 315, 355, 400, 450, 500, 560, 630, 710, 800, 900, 1000, 1250, 1600, 2000, 2500, 3150, 4000, 5000];
export const nextMotor = (kw: number) => MOTORS.find(m => m >= kw) ?? Math.ceil(kw / 500) * 500;
/** API 526 effective orifice areas, mm2 */
export const ORIFICES: [string, number][] = [['D', 71], ['E', 126], ['F', 198], ['G', 325], ['H', 506], ['J', 830], ['K', 1186], ['L', 1841], ['M', 2323], ['N', 2800], ['P', 4116], ['Q', 7129], ['R', 10323], ['T', 16774]];

export interface FluidDef { code: string; name: string; utility: boolean; color: string }
export const FLUIDS: FluidDef[] = [
  { code: 'PL', name: 'Process liquid', utility: false, color: '#1f5fbf' },
  { code: 'PG', name: 'Process gas', utility: false, color: '#c98a00' },
  { code: 'PM', name: 'Process, two-phase', utility: false, color: '#7a4fc0' },
  { code: 'CD', name: 'Closed drain', utility: false, color: '#6b6b6b' },
  { code: 'PW', name: 'Produced water', utility: false, color: '#0d8a8a' },
  { code: 'FG', name: 'Fuel gas', utility: true, color: '#c98a00' },
  { code: 'CH', name: 'Caustic / chemical', utility: false, color: '#b0308c' },
  { code: 'CWS', name: 'Cooling water supply', utility: true, color: '#1a9a4b' },
  { code: 'CWR', name: 'Cooling water return', utility: true, color: '#0f6e35' },
  { code: 'HOS', name: 'Hot oil supply', utility: true, color: '#c23b22' },
  { code: 'HOR', name: 'Hot oil return', utility: true, color: '#8e2a18' },
  { code: 'LS', name: 'LP steam', utility: true, color: '#c23b22' },
  { code: 'LC', name: 'LP condensate', utility: true, color: '#8e2a18' },
];
export const fluid = (c: string) => FLUIDS.find(f => f.code === c) ?? { code: c, name: c, utility: false, color: '#444' };
