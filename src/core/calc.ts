/** Engineering calculations. Pure functions, SI units as noted, each covered by a hand-checked test. */
import { NPS, od, wall, allowable, ORIFICES, nextMotor, type Sch } from './data';

export const G = 9.80665;
export const R = 8.314462;
export const PATM = 1.01325;

/** Ideal-gas density with compressibility. p in barg, t in degC -> kg/m3 */
export const gasDensity = (p: number, t: number, mw: number, z = 1) => (p + PATM) * 100 * mw / (z * R * (t + 273.15));

/** Darcy friction factor: laminar below Re 2300, Swamee-Jain above. */
export function friction(re: number, relRough: number) {
  if (re <= 0) return 0;
  if (re < 2300) return 64 / re;
  return 0.25 / Math.log10(relRough / 3.7 + 5.74 / re ** 0.9) ** 2;
}

export interface Hydraulics { v: number; re: number; f: number; dp100: number; rhoV2: number }
/** W kg/h, rho kg/m3, mu cP, id mm. dp100 is bar per 100 m. */
export function hydraulics(W: number, rho: number, mu: number, id: number, roughness = 0.0457): Hydraulics {
  const d = id / 1000, a = Math.PI * d * d / 4;
  const v = W / 3600 / rho / a;
  const re = rho * v * d / (mu / 1000);
  const f = friction(re, roughness / id);
  return { v, re, f, dp100: f * (100 / d) * rho * v * v / 2 / 1e5, rhoV2: rho * v * v };
}

export type Criteria = 'suction' | 'liquid' | 'gravity' | 'vapour' | 'steam' | 'two-phase';
export const LIMITS: Record<Criteria, { v?: number; dp?: number; rhoV2?: number; c?: number; text: string }> = {
  suction: { v: 1.2, dp: 0.06, text: 'v <= 1.2 m/s, dP <= 0.06 bar/100 m (pump suction)' },
  gravity: { v: 1, dp: 0.05, text: 'v <= 1.0 m/s, dP <= 0.05 bar/100 m (gravity / level-controlled outlet)' },
  liquid: { v: 3, dp: 0.45, text: 'v <= 3.0 m/s, dP <= 0.45 bar/100 m (pumped liquid)' },
  vapour: { v: 20, dp: 0.25, rhoV2: 6000, text: 'v <= 20 m/s, dP <= 0.25 bar/100 m, rho.v2 <= 6000 Pa (vapour)' },
  steam: { v: 35, dp: 0.25, rhoV2: 6000, text: 'v <= 35 m/s, dP <= 0.25 bar/100 m, rho.v2 <= 6000 Pa (steam)' },
  'two-phase': { c: 100, rhoV2: 10000, text: 'v <= 0.8 x API RP 14E erosional velocity (C = 100), rho.v2 <= 10000 Pa' },
};
/** API RP 14E erosional velocity, m/s (C in US units, 1.22 converts to SI). */
export const erosional = (rho: number, c = 100) => 1.22 * c / Math.sqrt(rho);

export function sizeLine(W: number, rho: number, mu: number, crit: Criteria, sch: Sch = '40', count = 1) {
  const L = LIMITS[crit];
  const run = (n: number) => ({ nps: n, id: od(n) - 2 * wall(n, sch), ...hydraulics(W / count, rho, mu, od(n) - 2 * wall(n, sch)) });
  const ok = (h: ReturnType<typeof run>) =>
    (L.v === undefined || h.v <= L.v) && (L.dp === undefined || h.dp100 <= L.dp) &&
    (L.rhoV2 === undefined || h.rhoV2 <= L.rhoV2) && (L.c === undefined || h.v <= 0.8 * erosional(rho, L.c));
  const candidates = NPS.filter(n => n >= 1).map(run);
  const pick = candidates.find(ok);
  return { pick: pick ?? candidates[candidates.length - 1], adequate: !!pick, candidates };
}

/** ASME B31.3 eq. (3a): required thickness incl. corrosion and 12.5 % mill tolerance, mm. p barg, S MPa, D mm. */
export function pipeWall(p: number, D: number, S: number, ca: number, E = 1, W = 1, Y = 0.4) {
  const P = p / 10; // MPa
  const t = P * D / (2 * (S * E * W + P * Y));
  return { t, tm: t + ca, nominal: (t + ca) / 0.875 };
}
export function pickSchedule(p: number, t: number, nps: number, mat: string, ca: number): { sch: Sch; req: number; adequate: boolean } {
  const req = pipeWall(p, od(nps), allowable(mat, t), ca).nominal;
  // Mechanical-strength minimum: Sch 80 for small-bore carbon steel, 10S for stainless
  const ss = mat.includes('316');
  const order: Sch[] = ss ? (nps < 2 ? ['40', '80', '160'] : ['10S', '40', '80', '160']) : nps < 2 ? ['80', '160'] : ['40', '80', '160'];
  const s = order.find(x => wall(nps, x) >= req);
  return { sch: s ?? '160', req, adequate: !!s };
}

/** ASME VIII-1 UG-27(c)(1) cylinder and UG-32(d) 2:1 head. p barg, R = inside radius mm, S MPa. */
export const shellThk = (p: number, Ri: number, S: number, E: number, ca: number) => p / 10 * Ri / (S * E - 0.6 * p / 10) + ca;
export const headThk = (p: number, Di: number, S: number, E: number, ca: number) => p / 10 * Di / (2 * S * E - 0.2 * p / 10) + ca;
/** Next commercial plate, mm */
export const plate = (t: number) => [6, 8, 10, 12, 14, 16, 18, 20, 22, 25, 28, 30, 32, 35, 38, 40, 45, 50, 55, 60, 65, 70, 75, 80, 90, 100].find(x => x >= t) ?? Math.ceil(t / 10) * 10;

/** Souders-Brown maximum vapour velocity, m/s */
export const soudersBrown = (K: number, rhoL: number, rhoV: number) => K * Math.sqrt((rhoL - rhoV) / rhoV);

/** API 650 one-foot method, shell course at bottom. D, H m; G specific gravity; Sd MPa. mm */
export const tankShell = (D: number, H: number, SG: number, Sd: number, ca: number) => 4.9 * D * (H - 0.3) * SG / Sd + ca;

export function pumpPower(Wkgh: number, rho: number, dpBar: number, eff: number) {
  const q = Wkgh / rho; // m3/h
  const hyd = q * dpBar / 36; // kW
  const bhp = hyd / eff;
  const margin = bhp < 22 ? 1.25 : bhp <= 55 ? 1.15 : 1.1; // API 610 driver margin
  return { q, head: dpBar * 1e5 / (rho * G), hyd, bhp, margin, motor: nextMotor(bhp * margin) };
}

export function compressor(Wkgh: number, p1g: number, p2g: number, t1: number, mw: number, z: number, k: number, eff: number) {
  const r = (p2g + PATM) / (p1g + PATM), T1 = t1 + 273.15, m = (k - 1) / k;
  const head = z * R / mw * T1 / m * (r ** m - 1); // kJ/kg isentropic
  const gas = Wkgh / 3600 * head / eff;
  return { ratio: r, head, gas, shaft: gas / 0.97, motor: nextMotor(gas / 0.97 * 1.1), t2: t1 + T1 * (r ** m - 1) / eff };
}

export function lmtd(hotIn: number, hotOut: number, coldIn: number, coldOut: number) {
  const a = hotIn - coldOut, b = hotOut - coldIn;
  if (a <= 0 || b <= 0) return NaN;
  return Math.abs(a - b) < 1e-6 ? a : (a - b) / Math.log(a / b);
}

/** API 521 fire heat absorption with adequate drainage and firefighting. A m2, F environment factor -> kW */
export const fireHeat = (A: number, F = 1) => 43.2 * F * A ** 0.82;
/** API 520 critical vapour relief area. W kg/h, T K, P1 kPa abs -> mm2 */
export function psvVapour(W: number, T: number, Z: number, M: number, k: number, P1: number, Kd = 0.975, Kb = 1, Kc = 1) {
  const C = 0.03948 * Math.sqrt(k * (2 / (k + 1)) ** ((k + 1) / (k - 1)));
  return W / (C * Kd * P1 * Kb * Kc) * Math.sqrt(T * Z / M);
}
export const orifice = (a: number) => ORIFICES.find(o => o[1] >= a);

/** Liquid valve Cv, non-choked. q m3/h, dp bar */
export const cvLiquid = (q: number, sg: number, dp: number) => 1.156 * q * Math.sqrt(sg / dp);
/** IEC 60534 gas Cv. W kg/h, p1/p2 bara */
export function cvGas(W: number, p1: number, p2: number, rho1: number, k = 1.3, xT = 0.7) {
  const xc = k / 1.4 * xT, x = Math.min((p1 - p2) / p1, xc), Y = 1 - x / (3 * xc);
  return W / (27.3 * Y * Math.sqrt(x * p1 * rho1));
}

/** Round to n significant figures for display */
export const sig = (x: number, n = 3) => !Number.isFinite(x) ? '-' : x === 0 ? '0' : Math.abs(x) >= 10 ** n ? Math.round(x).toLocaleString('en-US') : String(Number(x.toPrecision(n)));
