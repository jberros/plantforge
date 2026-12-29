import { describe, expect, it } from 'vitest';
import { chemical, oilGas, petrochem } from '../src/core/templates';
import { areaOf, field, hac, magnitude, outline, substance, union, zoneAt, type Volume } from '../src/core/hac';
import { controlValves } from '../src/core/cv';
import { ffOf, gasCv, liquidCv, travel } from '../src/core/valve';
import { resolve } from '../src/core/resolve';
import { relief } from '../src/core/relief';
import { checks } from '../src/core/checks';
import * as E from '../src/core/edit';
import { patchItem } from '../src/core/pidedit';
import { addBuilding, patchBuilding, setFire } from '../src/core/fireedit';
import { getSheet } from '../src/drawings';
import { toDxf, toSvg } from '../src/drawings/ir';
import { getDoc } from '../src/docs/reports';
import { docItem } from '../src/docs/register';
import { zoneModel } from '../src/three/zones';

describe('control valve equations', () => {
  it('gives Kv = Q for water at 1 bar', () => expect(liquidCv(10, 1000, 10, 9, 0.02, 221).cv / 1.156).toBeCloseTo(10, 6));
  it('stops at choked flow for boiling liquid', () => { const a = liquidCv(100, 800, 11, 2, 11, 33), m = 0.81 * (11 - ffOf(11, 33) * 11); expect(ffOf(11, 33)).toBeCloseTo(0.96 - 0.28 * Math.sqrt(1 / 3), 9); expect(a.dpMax).toBeCloseTo(m, 9); expect(a.choked && a.flashing).toBe(true); expect(liquidCv(100, 800, 11, 1, 11, 33).cv).toBeCloseTo(a.cv, 9); });
  it('stops at choked flow for gas', () => { const a = gasCv(1000, 10, 3, 8, 1.4), b = gasCv(1000, 10, 1, 8, 1.4); expect(a.dpMax).toBeCloseTo(7.2, 9); expect(a.choked).toBe(false); expect(b.choked).toBe(true); expect(b.cv).toBeCloseTo(1000 / (27.3 * (2 / 3) * Math.sqrt(0.72 * 10 * 8)), 6); });
  it('has equal-percentage travel', () => { expect(travel(50, 50)).toBeCloseTo(100, 9); expect(travel(1, 50)).toBeCloseTo(0, 9); expect(travel(Math.sqrt(50), 50)).toBeCloseTo(50, 9); });
});
for (const [n, make] of [['oil and gas', oilGas], ['petrochemical', petrochem], ['chemical', chemical]] as const) describe(`control valves, ${n}`, () => {
  const p = make(), v = controlValves(p);
  it('covers every control valve without warnings', () => { expect(v.length).toBe(p.lines.flatMap(l => l.items.filter(i => i.kind === 'cv')).length); expect(v.filter(q => q.warn).map(q => `${q.tag} ${q.warn}`)).toEqual([]); });
  it('opens further at higher flow and stays inside its range', () => { for (const q of v) { const { min, norm, max } = q.points; expect(min.travel, q.tag).toBeLessThan(norm.travel); expect(norm.travel).toBeLessThan(max.travel); expect(max.travel).toBeLessThanOrEqual(92); expect(q.pick.body).toBeLessThanOrEqual(q.line.size); expect(q.pick.rated).toBeLessThanOrEqual(q.pick.full + 1e-9); } });
  it('balances the pressures along the system', () => { for (const q of v.filter(x => !x.sys.assumed)) { const s = q.sys, g = 9.80665 * (q.line.stream.phase === 'V' ? 0 : q.line.rho) / 1e5; expect(s.pUp - s.upLoss - q.points.max.dp - s.downLoss - s.lift * g, q.tag).toBeCloseTo(s.pDown!, 6); } });
  it('uses the same body in the routed pipe', () => { for (const q of v) expect(resolve(p).line.get(q.line.id)!.body[q.tag]).toBe(q.pick.body); });
});
describe('control valve edits', () => {
  it('takes a delivery pressure at the battery limit', () => { const p = petrochem(), a = controlValves(p).find(v => v.line.toEq.tag === 'BL-206')!, r = E.patchEquipment(p, 'BL-206', { params: { preq: 3 } }); expect(a.sys.assumed).toBe(true); if (!r.ok) throw r.error; const b = controlValves(r.project).find(v => v.tag === a.tag)!; expect(b.sys.assumed).toBe(false); expect(b.sys.pDown).toBe(3); });
  it('keeps a body and trim set by hand and warns when they are too small', () => { const p = oilGas(), v = controlValves(p).find(q => q.tag.startsWith('LV') && q.line.id === 'L9')!, r = patchItem(p, v.item.id, { body: 2, rated: 30 }); if (!r.ok) throw r.error; const w = controlValves(r.project).find(q => q.tag === v.tag)!; expect(w.pick).toMatchObject({ body: 2, rated: 30, auto: false }); expect(w.warn).toMatch(/larger valve/); });
  it('reports a system without pressure for the valve', () => { const p = E.patchStream(oilGas(), 'L4', { p: 9.95 }), l = E.patchStream(p, 'L7', { p: 9.95 }); expect(checks(l).some(c => c.area === 'Control valves')).toBe(true); });
  it('feeds the installed trim to the relief cases', () => { const p = oilGas(), v = resolve(p).line.get('L8')!.valves, rated = Object.values(v)[0].pick.rated, row = relief(p).devices.flatMap(d => d.cases).flatMap(c => c.rows).find(r => r.label === 'Installed Cv' && Number(r.value.replace(/,/g, '')) === rated); expect(row).toBeTruthy(); });
});
describe('zone geometry', () => {
  const v = (o: Partial<Volume>): Volume => ({ zone: 2, src: 1, base: { c: [0, 0], R: 0 }, z0: 5, z1: 5, r: 3, up: 3, down: false, ...o });
  it('measures a sphere, a column to grade and a layer', () => { expect(field(v({}), 0, 0, 7.9)).toBeLessThan(0); expect(field(v({}), 0, 0, 8.1)).toBeGreaterThan(0); expect(field(v({}), 2.9, 0, 1)).toBeGreaterThan(0); expect(field(v({ down: true }), 2.9, 0, 0)).toBeLessThan(0); const f = v({ z0: 0, z1: 0.6, r: 15, flat: true }); expect(field(f, 14.9, 0, 0.5)).toBeLessThan(0); expect(field(f, 1, 0, 0.7)).toBeGreaterThan(0); });
  it('traces outlines with the right area, holes included', () => { const c = (r: number) => (x: number, y: number) => Math.hypot(x, y) - r, b = { x0: -12, x1: 12, y0: -12, y1: 12 }; expect(areaOf(outline(c(10), b, 0.3))).toBeCloseTo(Math.PI * 100, -0.5); const ring = outline((x, y) => Math.max(c(10)(x, y), -c(5)(x, y)), b, 0.3); expect(ring.length).toBe(2); expect(areaOf(ring) / (Math.PI * 75)).toBeCloseTo(1, 2); });
  it('merges overlapping zones', () => { const a = v({}), b = v({ base: { c: [3, 0], R: 0 } }); expect(outline(union([a, b]), { x0: -4, x1: 8, y0: -4, y1: 4 }, 0.2).length).toBe(1); });
});
describe('hazardous areas', () => {
  const p = oilGas(), x = hac(p);
  it('sets the zones of a fixed-roof tank', () => { const t = resolve(p).eq.get('TK-102')!, [e, n, H] = [t.e, t.n, t.dims.H], top = H + t.dims.D * 0.08; expect(zoneAt(x, e, n, H / 2).zone).toBe(0); expect(zoneAt(x, e, n, top + 1).zone).toBe(1); expect(zoneAt(x, e, n, top + 3).zone).toBe(2); expect(zoneAt(x, e + t.dims.D / 2 + 2.9, n, 5).zone).toBe(2); expect(zoneAt(x, e, n - t.dims.D / 2 - 4, 0.5).zone).toBe(2); expect(zoneAt(x, e, n - t.dims.D / 2 - 4, 3).zone).toBeNull(); });
  it('reaches further at grade around pumps with heavy vapour', () => { const e = resolve(p).eq.get('P-101')!; expect(magnitude(e)).toBe(1); expect(zoneAt(x, e.e, e.n - 10, 0.3).zone).toBe(2); expect(zoneAt(x, e.e - 10, e.n, 2).zone).toBeNull(); });
  it('picks the worst gas group and class', () => { expect([x.group, x.tclass]).toEqual(['IIA', 'T3']); const h = hac(petrochem()); expect([h.group, h.tclass]).toEqual(['IIA', 'T1']); expect(substance('Hydrogen')).toMatchObject({ group: 'IIC', t: 'T1' }); expect(substance('Hydrogen sulphide')).toMatchObject({ group: 'IIB', t: 'T3' }); expect(substance('Mystery')).toMatchObject({ group: 'IIB', known: false }); const q = E.patchStream(p, 'L3', { comp: { Hydrogen: 7000, 'Light gas (C1-C4)': 1000 } }); expect(hac(q).group).toBe('IIC'); });
  it('leaves a unit with nothing flammable unclassified', () => { const q = hac(chemical()); expect(q.volumes).toEqual([]); expect(q.items.every(i => i.zone === null)).toBe(true); });
  it('warns when a building stands in a zone', () => { const w = addBuilding(p, 'office'), q = patchBuilding(w, w.fire!.buildings!.at(-1)!.id, { e: 52, n: 2 }); expect(hac(q).issues.some(i => /Office/.test(i.subject) && /Zone 2/.test(i.text))).toBe(true); });
  it('follows the hazard list and changed distances', () => { const q = setFire(p, { hazard: { 'TK-102': 'none' } }); expect(hac(q).volumes.some(v => v.zone === 0)).toBe(false); const w = E.patchProject(p, { hac: { radii: { vessel: 6 }, mag: { 'P-101': 2 } } }), r = E.parseProject(JSON.stringify({ ...w, hac: { ...w.hac, radii: { vessel: 6, pump: ['x'], evil: 3 } } })); if (!r.ok) throw r.error; expect(r.project.hac).toEqual({ radii: { vessel: 6 }, mag: { 'P-101': 2 } }); const y = hac(r.project); expect(zoneAt(y, 18, 40, 1).zone).toBe(2); expect(zoneAt(x, 18, 40, 1).zone).toBeNull(); expect(y.sources.find(s => s.eq === 'P-101')!.mag).toBe(2); });
  it('issues the drawings, schedule and 3D bodies', () => { for (const q of [p, petrochem(), chemical()]) { for (const k of ['HAC', 'HACS']) { const s = getSheet(q, k)!; expect(toSvg(s)).not.toMatch(/NaN|undefined|Infinity/); expect(toDxf(s)).not.toMatch(/NaN/); expect(docItem(q, k)).toBeTruthy(); } expect(JSON.stringify(getDoc(q, 'HACL'))).not.toMatch(/NaN|undefined/); } expect(zoneModel(p).children.length).toBe(x.volumes.length); });
});
