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

export interface Course { no: number; h: number; z: number; design: number; test: number; min: number; t: number; mass: number }
/** API 650 shell courses by the one-foot method. `design` and `test` are the needed thicknesses at 0.3 m above each course's lower edge. */
export function shellCourses(D: number, H: number, SG: number, Sd: number, ca: number, width: number): Course[] {
  const o: Course[] = [], min = D < 15 ? 5 : D <= 36 ? 6 : D <= 60 ? 8 : 10;
  const n = Math.max(1, Math.ceil(H / width - 0.15)), h = H / n; // equal courses, no strip at the top
  for (let no = 1; no <= n; no++) { const z = (no - 1) * h, design = Math.max(ca, tankShell(D, H - z, SG, Sd, ca)), test = Math.max(0, tankShell(D, H - z, 1, Sd * 1.07, 0)), t = Math.max(min, plate(Math.max(design, test, min))); o.push({ no, h, z, design, test, min, t, mass: Math.PI * D * h * t / 1000 * 7850 }); }
  return o;
}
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
/** API 520 vapour area, critical or subcritical by back pressure P2. kPa(a) -> mm2 */
export function reliefVapour(W: number, T: number, Z: number, M: number, k: number, P1: number, P2: number) {
  const rc = (2 / (k + 1)) ** (k / (k - 1)), r = P2 / P1;
  if (r <= rc) return { area: psvVapour(W, T, Z, M, k, P1), critical: true };
  const F2 = Math.sqrt(k / (k - 1) * r ** (2 / k) * (1 - r ** ((k - 1) / k)) / (1 - r));
  return { area: 17.9 * W / (F2 * 0.975) * Math.sqrt(T * Z / (M * P1 * (P1 - P2))), critical: false };
}
/** API 520 liquid area with capacity certification. Q L/min, P kPa, mu cP -> mm2 */
export function reliefLiquid(Q: number, G: number, mu: number, P1: number, P2: number, Kd = 0.65, Kw = 1) {
  let A = 11.78 * Q / (Kd * Kw) * Math.sqrt(G / (P1 - P2)), Kv = 1; const A0 = A;
  for (let i = 0; i < 20; i++) { const Re = 18800 * Q * G / (mu * Math.sqrt(A)); Kv = 1 / (0.9935 + 2.878 / Math.sqrt(Re) + 342.75 / Re ** 1.5); Kv = Math.min(1, Kv); A = A0 / Kv; }
  return { area: A, Kv };
}
/** Homogeneous two-phase mass flux by the omega method (API 520-I Annex C). P in bar(a), v in m3/kg -> kg/s.m2 */
export function omegaFlux(P1: number, P2: number, v1: number, v9: number) {
  const w = 9 * (v9 / v1 - 1), P = P1 * 1e5;
  const nc = (1 + (1.0446 - 0.0093431 * Math.sqrt(w)) * w ** -0.56261) ** (-0.70356 + 0.014685 * Math.log(w));
  if (P2 / P1 <= nc) return { G: nc * Math.sqrt(P / (v1 * w)), w, nc, critical: true };
  const n = P2 / P1; return { G: Math.sqrt(-2 * (w * Math.log(n) + (w - 1) * (1 - n))) * Math.sqrt(P / v1) / (w * (1 / n - 1) + 1), w, nc, critical: false };
}
export const reliefTwoPhase = (W: number, P1: number, P2: number, v1: number, v9: number, Kd = 0.85) => { const f = omegaFlux(P1, P2, v1, v9); return { area: 277.8 * W / (Kd * f.G), ...f }; };
/** Mass flux of an ideal gas through a nozzle. P bar(a), T K -> kg/s.m2 */
export function gasFlux(P1: number, P2: number, T: number, M: number, Z: number, k: number) {
  const n = Math.max(P2 / P1, (2 / (k + 1)) ** (k / (k - 1))), rho = P1 * 100 * M / (Z * R * T);
  return Math.sqrt(2 * k / (k - 1) * P1 * 1e5 * rho * (n ** (2 / k) - n ** ((k + 1) / k)));
}
/** API 2000 normal venting (7th edition), Nm3/h of air. V m3, flows m3/h */
export const outBreathing = (V: number, fill: number, volatile: boolean, Y = 0.32) => fill * (volatile ? 2 : 1) + Y * V ** 0.9;
export const inBreathing = (V: number, empty: number, Cf = 6.5) => empty + Cf * V ** 0.7;
/** API 2000 fire heat input to an atmospheric tank, W */
export const tankFireHeat = (A: number, pGauge: number) => A < 18.6 ? 63150 * A : A < 93 ? 224200 * A ** 0.566 : A < 260 ? 630400 * A ** 0.338 : pGauge > 0.07 ? 43200 * A ** 0.82 : 4129700;
/** API 2000 emergency venting, Nm3/h of air. L in J/kg */
export const emergencyVent = (Q: number, L: number, T: number, M: number, F = 1) => 906.6 * Q * F / L * Math.sqrt(T / M);
/** Boiling temperature at P2 from T1 at P1 (Clausius-Clapeyron). T in K, L in kJ/kg */
export const boilShift = (T1: number, P1: number, P2: number, M: number, L: number) => 1 / (1 / T1 - R * Math.log(P2 / P1) / (M * L));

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
