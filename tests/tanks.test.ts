import { describe, expect, it } from 'vitest';
import { oilGas, tankFarm, chemical } from '../src/core/templates';
import { bundOf, bunds, courses, farmChecks, rimSeal, roofOf, setbacks, spacing, tankNozzles, tanksOf } from '../src/core/tankfarm';
import { moveTank, patchBund, resetBunds, setFarm } from '../src/core/farmedit';
import { parseProject, patchEquipment, patchProject } from '../src/core/edit';
import { RULES, cleanRules, readRules, rule, rulesFile } from '../src/core/ruleset';
import { fire } from '../src/core/fire';
import { hac, zoneAt } from '../src/core/hac';
import { relief } from '../src/core/relief';
import { checks } from '../src/core/checks';
import { resolve } from '../src/core/resolve';
import { shellCourses } from '../src/core/calc';
import { getDoc } from '../src/docs/reports';
import type { Project } from '../src/core/types';

const ok = (r: ReturnType<typeof patchEquipment>): Project => { if (!r.ok) throw new Error(r.error); return r.project; };
const tank = (p: Project, t: string) => tanksOf(p).find(e => e.tag === t)!;
const roof = (p: Project, t: string, v: number, more = {}) => ok(patchEquipment(p, t, { params: { ...p.equipment.find(e => e.tag === t)!.params, roof: v, ...more } }));

describe('shell courses', () => {
  it('follows the one-foot method', () => { const c = shellCourses(30, 14.4, 0.85, 160, 3, 2.4); expect(c).toHaveLength(6); expect(c[0].design).toBeCloseTo(4.9 * 30 * 14.1 * 0.85 / 160 + 3, 6); expect(c[0].test).toBeCloseTo(4.9 * 30 * 14.1 / 171.2, 6); for (let i = 1; i < 6; i++) expect(c[i].t).toBeLessThanOrEqual(c[i - 1].t); expect(c.reduce((s, x) => s + x.h, 0)).toBeCloseTo(14.4, 9); });
  it('never goes below the least plate for the diameter', () => { for (const [D, t] of [[10, 5], [30, 6], [50, 8], [70, 10]]) expect(shellCourses(D, 3, 0.7, 160, 0, 2.4).at(-1)!.t).toBeGreaterThanOrEqual(t); });
});
describe('roof types', () => {
  it('uses a fixed roof unless told otherwise', () => { for (const m of [oilGas, chemical]) for (const e of tanksOf(m())) expect(roofOf(e)).toBe(0); });
  it.each([1, 2])('drops the pressure vents on floating roof type %i and brings them back', v => { const p = oilGas(), has = (q: Project) => q.instruments.filter(i => i.on.id === 'TK-102' && /^(PVRV|ERV)$/.test(i.fn)).length; expect(has(p)).toBe(2); const q = roof(p, 'TK-102', v); expect(has(q)).toBe(0); expect(relief(q).missing).toEqual([]); expect(has(roof(q, 'TK-102', 0))).toBe(2); expect(checks(q).filter(c => c.level !== 'info')).toEqual([]); });
  it('drops the vents even when valves and instruments are edited by hand', () => { const q = roof({ ...oilGas(), rulesLocked: true }, 'TK-102', 2); expect(q.instruments.some(i => i.on.id === 'TK-102' && i.fn === 'PVRV')).toBe(false); expect(relief(q).missing).toEqual([]); });
  it('keeps the storage volume between the roof legs and the top', () => { const e = tank(roof(oilGas(), 'TK-102', 2), 'TK-102'), Q = 71700 / 832; expect(e.dims.work).toBeGreaterThanOrEqual(Q * 12 - 1); expect(e.dims.hmax - e.dims.hmin).toBeLessThan(e.dims.H - 2); });
  it('puts foam on the seal of a steel deck and on the whole surface of a light one', () => { const f = (v: number, deck?: number) => { const p = roof(oilGas(), 'TK-102', v, deck === undefined ? {} : { deck }); return fire(p).zones.find(z => z.tank?.eq.tag === 'TK-102')!.tank!; }; expect(rimSeal(f(1).eq)).toBe(false); expect(f(1).rate).toBe(4.1); const s = f(1, 1); expect(s.rim).toBe(true); expect(s.rate).toBe(12.2); expect(s.foamMin).toBe(20); expect(s.area).toBeCloseTo(Math.PI * (s.D ** 2 - (s.D - 1.2) ** 2) / 4, 6); expect(s.chambers).toBe(Math.ceil(Math.PI * s.D / 24.4)); expect(f(2).foam).toBeLessThan(f(0).foam * 2); });
  it('classifies the inside of each roof type', () => { const z = (v: number) => { const p = roof(oilGas(), 'TK-102', v), t = tank(p, 'TK-102'); return zoneAt(hac(p), t.e, t.n, t.dims.H / 2).zone; }; expect([z(0), z(1), z(2)]).toEqual([0, 0, 1]); });
  it('lists openings that belong to the roof', () => { const m = (v: number) => { const p = roof(oilGas(), 'TK-102', v); return new Set(tankNozzles(p, tank(p, 'TK-102')).map(n => n.mark)); }; expect(m(0).has('PV') && m(0).has('EV') && !m(0).has('RD')).toBe(true); expect(m(1).has('CV') && !m(1).has('PV')).toBe(true); expect(m(2).has('RD') && m(2).has('PM') && !m(2).has('EV')).toBe(true); });
  it('warns about liquids that boil under a floating roof', () => { const p = roof(oilGas(), 'TK-102', 2); p.lines = p.lines.map(l => l.id === 'L16' ? { ...l, stream: { ...l.stream, pv: 0.9 } } : l); expect(farmChecks({ ...p }).some(i => i.level === 'warning' && /floating roof/.test(i.text))).toBe(true); });
});
describe('bunds', () => {
  const p = tankFarm();
  it('holds 110 % of the largest tank, less the other tanks', () => { for (const b of bunds(p)) { const big = Math.max(...b.tanks.map(t => t.dims.vol)), foot = b.tanks.filter(t => t.id !== b.largest.id).reduce((s, t) => s + Math.PI * t.dims.D ** 2 / 4, 0), A = (b.rect.x1 - b.rect.x0) * (b.rect.y1 - b.rect.y0); expect(b.need).toBeCloseTo(big * 1.1, 6); expect(b.have).toBeCloseTo((A - foot) * (b.wall - 0.15), 6); expect(b.have).toBeGreaterThanOrEqual(b.need); expect(b.clear).toBeGreaterThanOrEqual(1.5); } });
  it('grows when the tank grows, and follows a set wall height', () => { const w = patchBund(p, 'B1', { wall: 1 }), b = bunds(w).find(x => x.id === 'B1')!; expect(b.wall).toBe(1); expect(b.floor).toBeGreaterThan(bunds(p).find(x => x.id === 'B1')!.floor); expect(b.have).toBeGreaterThanOrEqual(b.need); });
  it('reports a bund that is too small', () => { const q = patchBund(p, 'B1', { wall: 0.5, rect: [15, 100, 110, 140] }); expect(farmChecks(q).some(i => i.level === 'error' && /is needed/.test(i.text))).toBe(true); });
  it('moves tanks between bunds', () => { const q = moveTank(p, 'TK-404', null); expect(bunds(q)).toHaveLength(3); expect(bundOf(q, 'TK-404')!.tanks).toHaveLength(1); const back = moveTank(q, 'TK-404', bundOf(q, 'TK-403')!.id); expect(bundOf(back, 'TK-404')!.id).toBe(bundOf(back, 'TK-403')!.id); });
  it('joins tanks that stand too close for two walls', () => { let q = resetBunds(p); expect(bunds(q)).toHaveLength(4); q = ok(patchEquipment(q, 'TK-404', { e: 56 })); expect(bunds(q)).toHaveLength(3); });
  it('fights one bund fire per bund', () => { const s = fire(p).scenarios.filter(x => x.name.startsWith('Bund fire')).map(x => x.name); expect(s).toEqual(['Bund fire: TK-403, TK-404', 'Bund fire: TK-401, TK-402']); });
});
describe('spacing and rules', () => {
  const p = tankFarm(), s = spacing(p).find(x => x.a.tag === 'TK-401' && x.b.tag === 'TK-402')!;
  it('measures shell to shell and applies a sixth of the diameters', () => { expect(s.gap).toBeCloseTo(20, 6); expect(s.need).toBeCloseTo(60 * 0.167, 6); });
  it('asks for more above 45 m', () => { let q = p; for (const t of ['TK-401', 'TK-402']) q = ok(patchEquipment(q, t, { params: { ...q.equipment.find(e => e.id === t)!.params, D: 48 } })); expect(spacing(q)[0].need).toBeCloseTo(96 * 0.25, 6); });
  it('warns when tanks are too close', () => { const q = ok(patchEquipment(p, 'TK-402', { e: 74 })); expect(farmChecks(q).some(i => i.subject === 'TK-401 / TK-402' && i.level === 'warning')).toBe(true); });
  it('checks the property line', () => { const q = setFarm(p, { property: [5, -100, 300, 300] }), b = setbacks(q).find(x => x.tank.tag === 'TK-401')!; expect(b.propGap).toBeCloseTo(38 - 15 - 5, 6); expect(b.prop).toBe(15); });
  it('applies company rules everywhere and keeps them in their own file', () => {
    const q = patchProject(p, { rules: { name: 'Test rules', values: { 'gap.float': 0.5, 'bund.pct': 150, 'fire.tank': 8, 'hac.shell': 5 } } }); expect(spacing(q)[0].need).toBeCloseTo(30, 6); expect(bunds(q)[0].need / bunds(p)[0].need).toBeCloseTo(1.5 / 1.1, 6); expect(fire(q).zones.find(z => z.tank)!.tank!.ring).toBeGreaterThan(fire(p).zones.find(z => z.tank)!.tank!.ring); expect(hac(q).r.shell).toBe(5);
    const f = readRules(rulesFile(q)); expect(f.ok && f.rules).toEqual(q.rules); expect(JSON.stringify(getDoc(q, 'RUL'))).toContain('Changed');
  });
  it('refuses rules that are out of range or unknown', () => { expect(cleanRules({ name: 'x', values: { 'gap.float': 900, nope: 1, 'bund.pct': 120 } })).toEqual({ name: 'x', values: { 'bund.pct': 120 } }); expect(readRules('{}').ok).toBe(false); expect(readRules('no').ok).toBe(false); });
  it('gives every rule a default inside its limits', () => { expect(new Set(RULES.map(r => r.key)).size).toBe(RULES.length); for (const r of RULES) { expect(r.def, r.key).toBeGreaterThanOrEqual(r.min); expect(r.def, r.key).toBeLessThanOrEqual(r.max); expect(rule({}, r.key)).toBe(r.def); } });
  it('keeps the farm and rules in the project file', () => { const q = patchBund(patchProject(p, { rules: { name: 'A', values: { 'bund.pct': 120 } } }), 'B1', { wall: 1.6 }), r = parseProject(JSON.stringify(q)); expect(r.ok && r.project.farm).toEqual(q.farm); expect(r.ok && r.project.rules).toEqual(q.rules); expect(r.ok && resolve(r.project).equipment.length).toBe(q.equipment.length); });
  it('gives the shell of every tank enough plate', () => { for (const e of tanksOf(p)) for (const c of courses(e)) expect(c.t).toBeGreaterThanOrEqual(Math.max(c.design, c.test) - 1e-9); });
});
