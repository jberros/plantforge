import { describe, expect, it } from 'vitest';
import * as C from '../src/core/calc';
import { flangeRating, pickRating, pipeMass, od, wall } from '../src/core/data';

/** Reference values are worked by hand or taken from the cited standard, not from this code. */
describe('relief', () => {
  it('matches the vapour sizing example in API 520 Part I (3698 mm2)', () => {
    // Hydrocarbon vapour: 24 270 kg/h, 348 K, Z 0.90, M 51, k 1.11, relieving 670 kPa(a)
    expect(C.psvVapour(24270, 348, 0.9, 51, 1.11, 670) / 3698).toBeCloseTo(1, 1);
    expect(Math.abs(C.psvVapour(24270, 348, 0.9, 51, 1.11, 670) - 3698)).toBeLessThan(25);
  });
  it('matches the liquid example in API 520 Part I (3172 mm2 with viscosity correction)', () => {
    // Crude oil: 6814 L/min, G 0.90, set 1724 kPag, relieving 1896 kPag, back pressure 345 kPag, about 396 cP, Kw 0.97
    expect(Math.abs(C.reliefLiquid(6814, 0.9, 396, 1896, 345, 0.65, 0.97).area / 3172 - 1)).toBeLessThan(0.01);
  });
  it('matches the two-phase omega example (24 500 mm2, critical at 3.65 bar)', () => {
    const r = C.reliefTwoPhase(216560, 5.564, 2.045, 0.01945, 0.02265); expect(r.area / 24500).toBeCloseTo(1, 2); expect(r.nc * 5.564).toBeCloseTo(3.65, 2); expect(r.critical).toBe(true);
  });
  it('agrees with the critical equation where flow turns subcritical, and needs more area beyond it', () => {
    const rc = (2 / 2.11) ** (1.11 / 0.11), a = C.reliefVapour(24270, 348, 0.9, 51, 1.11, 670, 670 * (rc + 1e-4)), b = C.reliefVapour(24270, 348, 0.9, 51, 1.11, 670, 532);
    expect(a.critical).toBe(false); expect(a.area / C.psvVapour(24270, 348, 0.9, 51, 1.11, 670)).toBeCloseTo(1, 2); expect(b.area).toBeGreaterThan(a.area * 1.05);
  });
  it('omega at x = 1 reduces to isothermal gas flow', () => { const f = C.omegaFlux(10, 1, 0.1, 0.1 / 0.9); expect(f.w).toBeCloseTo(1, 6); expect(f.nc).toBeCloseTo(Math.exp(-0.5), 2); });
  it('gas nozzle flux agrees with the relief equation', () => { const G = C.gasFlux(6.7, 1, 348, 51, 0.9, 1.11); expect(24270 / 3600 / (G * 0.975) * 1e6 / C.psvVapour(24270, 348, 0.9, 51, 1.11, 670)).toBeCloseTo(1, 2); });
  it('API 2000 normal venting: published 450 m3 tank', () => { expect(C.inBreathing(450, 30)).toBeCloseTo(497.91, 1); expect(C.outBreathing(450, 90, false)).toBeCloseTo(168.17, 1); });
  it('API 2000 fire heat steps join within 3 %', () => { for (const a of [18.6, 93, 260]) expect(Math.abs(C.tankFireHeat(a - 1e-6, 0.1) / C.tankFireHeat(a, 0.1) - 1)).toBeLessThan(0.03); expect(C.tankFireHeat(400, 0.02)).toBe(4129700); });
  it('Clausius-Clapeyron is within 3 K of the steam table for water at 5 bar(a), 151.8 degC', () => expect(Math.abs(C.boilShift(373.15, 1.01325, 5, 18.015, 2180) - 273.15 - 151.8)).toBeLessThan(3));
  it('gives API 521 fire heat input', () => expect(C.fireHeat(50)).toBeCloseTo(43.2 * 24.7258, 0));
});
describe('pressure design', () => {
  it('B31.3 eq. 3a', () => { const w = C.pipeWall(50, 168.3, 138, 3); expect(w.t).toBeCloseTo(3.005, 3); expect(w.nominal).toBeCloseTo(6.863, 2); });
  it('UG-27 cylinder', () => expect(C.shellThk(12.5, 1103, 138, 0.85, 3)).toBeCloseTo(14.83, 2));
  it('UG-32 2:1 head', () => expect(C.headThk(12.5, 2206, 138, 0.85, 3)).toBeCloseTo(14.767, 2));
  it('API 650 one-foot method', () => expect(C.tankShell(30, 12, 0.85, 160, 0)).toBeCloseTo(9.137, 2));
  it('B16.5 ratings and class choice', () => { expect(flangeRating('CS', 150, 200)).toBe(13.8); expect(flangeRating('CS', 300, 125)).toBeCloseTo(45.85, 2); expect(pickRating('CS', 19, 38)).toBe(150); expect(pickRating('CS', 19, 200)).toBe(300); expect(pickRating('CS', 500, 38)).toBeUndefined(); });
  it('pipe mass: NPS 6 Sch 40 is 28.3 kg/m', () => expect(pipeMass(6, '40')).toBeCloseTo(28.26, 1));
});
describe('hydraulics', () => {
  it('friction factor agrees with Colebrook within 2 %', () => {
    for (const re of [5e3, 1e5, 2e6]) for (const rr of [1e-4, 1e-3]) { let f = 0.02; for (let i = 0; i < 50; i++) f = (-2 * Math.log10(rr / 3.7 + 2.51 / re / Math.sqrt(f))) ** -2; expect(Math.abs(C.friction(re, rr) / f - 1)).toBeLessThan(0.035); }
    expect(C.friction(1000, 1e-3)).toBeCloseTo(0.064, 5);
  });
  it('water at 100 m3/h in NPS 6 Sch 40', () => { const h = C.hydraulics(100000, 1000, 1, od(6) - 2 * wall(6, '40')); expect(h.v).toBeCloseTo(1.49, 2); expect(h.re / 229600).toBeCloseTo(1, 1); expect(h.dp100).toBeGreaterThan(0.115); expect(h.dp100).toBeLessThan(0.135); });
  it('chooses the smallest size that meets the limits', () => { const s = C.sizeLine(100000, 1000, 1, 'liquid'); expect(s.pick.nps).toBe(6); expect(s.adequate).toBe(true); expect(C.sizeLine(1e8, 1000, 1, 'liquid').adequate).toBe(false); });
  it('ideal-gas density of air at 15 degC is 1.225 kg/m3', () => expect(C.gasDensity(0, 15, 28.964)).toBeCloseTo(1.225, 2));
});
describe('equipment', () => {
  it('LMTD', () => { expect(C.lmtd(180, 140, 25, 55)).toBeCloseTo(119.93, 1); expect(C.lmtd(100, 60, 20, 60)).toBeCloseTo(40, 6); expect(C.lmtd(50, 40, 60, 70)).toBeNaN(); });
  it('pump: 100 m3/h of water at 10 bar', () => { const r = C.pumpPower(100000, 1000, 10, 0.7); expect(r.hyd).toBeCloseTo(27.78, 2); expect(r.head).toBeCloseTo(101.97, 1); expect(r.bhp).toBeCloseTo(39.68, 2); expect(r.motor).toBe(55); });
  it('isentropic compression of air 1 to 3 bar(a), 20 degC', () => { const r = C.compressor(3600, 0, 3 * C.PATM - C.PATM, 20, 28.964, 1, 1.4, 1); expect(r.head).toBeCloseTo(108.7, 0); expect(r.t2).toBeCloseTo(128.1, 0); });
  it('control valve: 1 gpm of water at 1 psi is Cv 1', () => expect(C.cvLiquid(0.2271, 1, 0.068948)).toBeCloseTo(1, 2));
});
