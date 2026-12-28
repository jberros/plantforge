import { describe, expect, it } from 'vitest';
import { blank, chemical, oilGas, petrochem } from '../src/core/templates';
import { fire, foamChambers, foamHoses, gapP, hw, MONITOR, HYDRANT, network, onRing, streamHazard } from '../src/core/fire';
import * as F from '../src/core/fireedit';
import * as E from '../src/core/edit';
import { checks } from '../src/core/checks';
import { resolve } from '../src/core/resolve';
import { getSheet } from '../src/drawings';
import { toDxf, toSvg } from '../src/drawings/ir';
import { getDoc } from '../src/docs/reports';
import { ioPoints, loads, transformer } from '../src/docs/lists';
import { fireEquipment } from '../src/docs/fire';
import { docItem } from '../src/docs/register';

const st = (comp: Record<string, number>, t = 25, fluid = 'PL') => streamHazard({ fluid, stream: { phase: 'L', flow: 1, t, p: 1, mu: 1, comp } });
describe('fire hazards', () => {
  it('reads the hazard from the composition', () => {
    expect(st({ 'Oil (C5+)': 90, Water: 10 }).h).toBe('flammable'); expect(st({ 'Oil (C5+)': 1, Water: 99 }).h).toBe('none'); expect(st({ Water: 1 }).h).toBe('none');
    expect(st({ 'Acetic acid': 30, Water: 70 }).h).toBe('none'); expect(st({ 'Acetic acid': 95, Water: 5 }).h).toBe('combustible'); expect(st({ Methanol: 30, Water: 70 }).h).toBe('flammable');
    expect(st({ 'Hot oil': 1 }, 180).h).toBe('flammable'); expect(st({ 'Hot oil': 1 }, 30).h).toBe('combustible'); expect(st({}).h).toBe('flammable'); expect(st({}, 25, 'CWS').h).toBe('none');
  });
  it('puts a hand-set hazard first', () => { const p = F.setFire(oilGas(), { hazard: { 'TK-101': 'flammable' } }), x = fire(p); expect(x.hazards.find(h => h.eq.id === 'TK-101')!.hazard).toBe('flammable'); expect(x.zones.some(z => z.tank?.eq.id === 'TK-101')).toBe(true); });
});
describe('fire hydraulics', () => {
  it('follows Hazen-Williams', () => expect(hw(1900, 120, 154.05) * 100).toBeCloseTo(6.05e5 * 1900 ** 1.85 / (120 ** 1.85 * 154.05 ** 4.87) * 100, 9));
  it('splits flow evenly in a symmetrical loop', () => { const L = 100, r = network(4, [{ a: 0, b: 1, L }, { a: 1, b: 3, L }, { a: 0, b: 2, L }, { a: 2, b: 3, L }], [0, 0, 0, 6000], 120, 202.7); expect(r.q.map(q => Math.round(q))).toEqual([3000, 3000, 3000, 3000]); expect(-r.p[3]).toBeCloseTo(hw(3000, 120, 202.7) * 200, 4); });
  it('balances an uneven loop: same loss both ways, flows add up', () => { const r = network(3, [{ a: 0, b: 2, L: 50 }, { a: 0, b: 1, L: 300 }, { a: 1, b: 2, L: 100 }], [0, 1000, 5000], 140, 202.7), l = (i: number, L: number) => Math.sign(r.q[i]) * hw(r.q[i], 140, 202.7) * L; expect(r.q[0] + r.q[1]).toBeCloseTo(6000, 1); expect(r.q[1] - r.q[2]).toBeCloseTo(1000, 1); expect(l(0, 50)).toBeCloseTo(l(1, 300) + l(2, 100), 4); });
  it('carries all flow the long way when a section is shut', () => { const r = network(3, [{ a: 0, b: 1, L: 300 }, { a: 1, b: 2, L: 100 }], [0, 0, 5000], 140, 202.7); expect(-r.p[2]).toBeCloseTo(hw(5000, 140, 202.7) * 400, 3); });
  it('walks the ring and returns to the start', () => { const R = { x0: 0, y0: 0, x1: 10, y1: 6 }; expect(onRing(R, 0)).toEqual([0, 0]); expect(onRing(R, 13)).toEqual([10, 3]); expect(onRing(R, 20)).toEqual([6, 6]); expect(onRing(R, 32)).toEqual([0, 0]); });
});
describe('foam tables', () => { it('uses the tank diameter', () => { expect([20, 30, 40, 45, 50, 58].map(foamChambers)).toEqual([1, 2, 3, 4, 5, 6]); expect([10, 15, 25, 40].map(foamHoses)).toEqual([[1, 10], [1, 20], [2, 20], [3, 30]]); }); });

for (const [name, make] of [['oil and gas', oilGas], ['petrochemical', petrochem], ['chemical', chemical], ['blank', blank]] as const) describe(`fire design, ${name}`, () => {
  const p = make(), x = fire(p), u = x.station.pumps;
  it('has no open points', () => expect(checks(p, false).filter(c => c.area === 'Fire protection')).toEqual([]));
  it('sizes pumps and storage above the demand', () => { expect(u.rated * u.duty).toBeGreaterThanOrEqual(x.govern.flow); expect(x.govern.flow).toBe(Math.max(...x.scenarios.map(s => s.flow))); expect(x.station.tanks.length * x.station.tanks[0].vol).toBeCloseTo(x.largest.volume, 6); const t = x.station.tanks[0]; expect(Math.PI * t.D ** 2 / 4 * (t.H - 1)).toBeGreaterThanOrEqual(t.vol - 1e-6); expect(u.p).toBeGreaterThanOrEqual(7.5); expect(u.shutoff).toBeLessThanOrEqual(16); });
  it('keeps the ring main within its limits', () => { expect(x.ring.loss).toBeLessThanOrEqual(1); expect(x.ring.lossCut).toBeLessThanOrEqual(2.5); expect(x.ring.lossCut).toBeGreaterThanOrEqual(x.ring.loss - 1e-9); });
  it('covers each hazard twice and stays clear of it', () => { for (const h of x.hazards.filter(q => q.hazard !== 'none')) { expect(x.items.filter(i => i.targets.includes(h.eq.tag)).length, h.eq.tag).toBeGreaterThanOrEqual(2); for (const i of x.items.filter(q => ['hydrant', 'monitor', 'foam_monitor'].includes(q.kind))) expect(gapP(h.rect, i.e, i.n), `${i.tag} ${h.eq.tag}`).toBeGreaterThanOrEqual(12); } });
  it('loses at most four users in one closed section', () => { const v = x.ring.valves.map(q => q.s).sort((a, b) => a - b); v.forEach((s, i) => { const e = v[(i + 1) % v.length], n = x.ring.takes.filter(t => e > s ? t.s > s && t.s < e : t.s > s || t.s < e).length; expect(n).toBeLessThanOrEqual(4); }); });
  it('issues every fire drawing and document', () => { for (const k of ['FPL', 'FGL', 'FWP', 'FWR', ...(x.foam?.tank ? ['FFP'] : [])]) { const s = getSheet(p, k)!, t = toSvg(s); expect(t, k).not.toMatch(/NaN|undefined/); expect(toDxf(s)).toContain('ENTITIES'); expect(docItem(p, k)).toBeTruthy(); } for (const k of ['FPB', 'FPC', 'FPE', 'FPD', 'FGC', 'PFP', 'SPEC-FIRE', 'MR:FIR', 'TBE:FIR']) if (!k.includes(':') || p.lines.length) expect(JSON.stringify(getDoc(p, k)), k).not.toMatch(/NaN|undefined|null|Infinity/); });
});
describe('fire scenarios', () => {
  const p = oilGas(), x = fire(p);
  it('adds spray, two monitors and a hydrant', () => { const s = x.govern, z = x.zones.find(q => q.id === s.id)!; expect(s.flow).toBe(z.spray + 2 * MONITOR + HYDRANT); expect(s.volume).toBeCloseTo(s.flow * 240 / 1000, 6); });
  it('sizes tank foam from the liquid surface', () => { const t = x.zones.find(z => z.tank)!.tank!, A = Math.PI * t.D ** 2 / 4; expect(t.foam).toBeGreaterThanOrEqual(A * 4.1); expect(t.foam).toBeLessThan(A * 4.1 + 10 * t.chambers + 190); expect(t.foamMin).toBe(55); const s = x.scenarios.find(q => q.name.startsWith('Tank fire'))!; expect(s.concentrate).toBeCloseTo(0.03 * (t.foam * 55 + t.hoses * 189 * t.hoseMin), 6); expect(x.foam!.reserve).toBeGreaterThanOrEqual(x.foam!.needed); });
  it('drops foam and spray where nothing burns', () => { const c = fire(chemical()); expect(c.zones).toEqual([]); expect(c.deluges).toEqual([]); expect(c.foam).toBeNull(); expect(docItem(chemical(), 'FFP')).toBeUndefined(); });
  it('includes the fire pump in the transformer but not in the running load', () => { const l = loads(p).find(q => q.duty === 'Fire only')!; expect(l.rated).toBe(x.station.pumps.motor); if (l.kv <= 1) expect(transformer(p).demand).toBeGreaterThan(l.kva); const c = chemical(), f = loads(c).find(q => q.duty === 'Fire only')!; expect(f.kv).toBeLessThan(1); expect(transformer(c).demand).toBeGreaterThan(f.kva); });
  it('lists every detector on the fire and gas system', () => { const n = x.items.filter(i => ['flame', 'gas', 'mcp', 'siren'].includes(i.kind)).length, io = ioPoints(p).filter(i => i.system === 'F&G'); expect(io.filter(i => /^(FD|GD|MC|SB)-/.test(i.tag)).length).toBe(n); expect(new Set(io.map(i => i.tag)).size).toBe(io.length); });
  it('counts sprinkler heads for an added warehouse', () => { const q = F.addBuilding(p, 'warehouse'), b = fire(q).rooms.find(r => r.use === 'warehouse')!; expect(b.L * b.W / b.heads!).toBeLessThanOrEqual(12.1); expect(b.flow).toBeCloseTo(8.1 * 139 * 1.1, -1); expect(fireEquipment(q).some(r => /warehouse/.test(r.item))).toBe(true); expect(fire(q).issues).toEqual([]); });
});
describe('fire layout edits', () => {
  const p = oilGas(), n = fire(p).items.length;
  it('moves, adds and removes items without touching the rest', () => { const m = fire(p).items.find(i => i.kind === 'hydrant')!, q = F.moveFireItem(p, m.id, 40, -20); expect(fire(q).items.length).toBe(n); expect(fire(q).items.find(i => i.id === m.id)).toMatchObject({ e: 40, n: -20 }); expect(fire(q).auto).toBe(false); const a = F.addFireItem(q, 'monitor', 45, 45); expect(fire(a.project).items.length).toBe(n + 1); expect(fire(F.removeFireItem(a.project, a.id)).items.length).toBe(n); expect(fire(F.resetFireLayout(q)).auto).toBe(true); });
  it('warns when protection is taken away', () => { const q = F.setFire(p, { items: fire(p).items.filter(i => i.kind !== 'foam_monitor' && i.kind !== 'hydrant') }), c = checks(q, false).filter(i => i.area === 'Fire protection'); expect(c.some(i => i.level === 'error' && i.subject === 'Hydrants')).toBe(true); expect(c.some(i => /monitor/.test(i.text))).toBe(true); expect(getSheet(q, 'FWR')).toBeTruthy(); });
  it('warns about a deluge valve next to its equipment', () => { const z = fire(p).zones[1], q = F.placeFire(p, `DV:${z.key}`, z.rect.x0 - 3, z.rect.y0); expect(fire(q).issues.some(i => /^DV/.test(i.subject))).toBe(true); });
  it('follows equipment that moves', () => { const q = E.patchEquipment(p, 'TK-102', { e: 110 }); expect(q.ok && fire(q.project).ring.rect.x1).toBeGreaterThan(fire(p).ring.rect.x1); expect(q.ok && fire(q.project).issues).toEqual([]); });
  it('survives save and open, and drops damaged entries', () => { const q = F.placeFire(F.setFire(p, { hours: 6 }), 'FS', 80, -20), r = E.parseProject(JSON.stringify(q)); expect(r.ok && r.project.fire).toEqual(q.fire); const bad = E.parseProject(JSON.stringify({ ...p, fire: { hours: 'x', items: [{ kind: 'rocket' }, { id: 'a', kind: 'hydrant', e: 1, n: 2 }], buildings: [{ use: 'pumphouse' }], place: { ST: ['a', 1] } } })); expect(bad.ok && bad.project.fire).toEqual({ items: [{ id: 'a', kind: 'hydrant', e: 1, n: 2 }], buildings: [] }); });
  it('opens a project without fire settings', () => { const { fire: _, ...old } = p as typeof p & { fire?: unknown }; const r = E.parseProject(JSON.stringify(old)); expect(r.ok && fire(r.project).zones.length).toBeGreaterThan(0); void resolve; });
});
