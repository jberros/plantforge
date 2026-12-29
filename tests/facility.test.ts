import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { TEMPLATES, airport, blank, tankFarm } from '../src/core/templates';
import { AIRPORT, applyInputs, cleanInputs, inputIssues, makeAirport, sizeAirport, type AirportInputs } from '../src/core/airport';
import { parseProject, patchEquipment } from '../src/core/edit';
import { checks } from '../src/core/checks';
import { fire } from '../src/core/fire';
import { patchBuilding } from '../src/core/fireedit';
import { hydrant, stock } from '../src/core/avia';
import { roadRects, roomRect, setSite, site } from '../src/core/site';
import { CREWS, people, posts, welfare } from '../src/core/compound';
import { CARD, alarms, control, logic, loops } from '../src/core/control';
import { getDoc } from '../src/docs/reports';
import { getSheet } from '../src/drawings';
import { register } from '../src/docs/register';
import { buildModel } from '../src/three/model';

const inp = (o: Partial<AirportInputs> = {}, jet: Partial<AirportInputs['jet']> = {}): AirportInputs => ({ ...AIRPORT, ...o, jet: { ...AIRPORT.jet, ...jet } });
const ok = (r: ReturnType<typeof patchEquipment>) => { if (!r.ok) throw new Error(r.error); return r.project; }, bad = (p: ReturnType<typeof airport>) => checks(p).filter(i => i.level === 'error');
const text = (o: unknown) => JSON.stringify(o), hit = (a: { x0: number; x1: number; y0: number; y1: number }, b: typeof a) => a.x0 < b.x1 - 0.01 && b.x0 < a.x1 - 0.01 && a.y0 < b.y1 - 0.01 && b.y0 < a.y1 - 0.01;
const P = airport();

describe('design inputs', () => {
  it('keeps three Jet A-1 tanks of 2,513 m3, small Avgas and 1,200 m3 a day by default', () => { const t = P.equipment.filter(e => e.type === 'tank'); expect(t).toHaveLength(3); expect(t.every(e => e.params.D === 16 && e.params.H === 12.5)).toBe(true); const s = stock(P); expect(s.find(q => q.grade === 'jet')!.daily).toBe(1200); expect(s.find(q => q.grade === 'avgas')!.work).toBeLessThan(35); expect(checks(P).filter(i => i.level !== 'info')).toEqual([]); });
  it('works out the fuel of the day from flights, stands in use and fuel for one flight', () => { const s = sizeAirport(inp({}, { sales: 'flights' })); expect(s.flown).toBeCloseTo(10 * 0.75 * 2 * 2.5 + 10 * 0.75 * 10 + 5 * 0.75 * 70, 6); expect(s.daily).toBe(s.flown); const more = sizeAirport(inp({}, { sales: 'flights' }), { rules: { name: '', values: { 'av.loadE': 100 } } }); expect(more.flown).toBeGreaterThan(s.flown); });
  it('sizes the tanks for days in stock', () => { const s = sizeAirport(inp({}, { by: 'days', days: 6, tanks: 4 })); expect(s.days).toBeGreaterThan(5.7); expect(s.days).toBeLessThan(6.6); });
  it('builds other facilities without errors', () => { for (const i of [inp({}, { tanks: 2, capacity: 1500 }), inp({}, { tanks: 5, capacity: 15000 }), inp({}, { pipeline: false, road: 2, daily: 300 }), inp({ avgas: { capacity: 0, daily: 0.5 } }), inp({ stands: { T: 8, C: 0, D: 0, E: 0, F: 0 } }, { capacity: 600, daily: 60 })]) { expect(inputIssues(i)).toEqual([]); const p = makeAirport(i); expect(bad(p)).toEqual([]); expect(p.equipment.filter(e => e.type === 'tank')).toHaveLength(i.jet.tanks); expect(!!hydrant(p)).toBe(sizeAirport(i).pits); } }, 60000);
  it('says what is missing before it builds', () => { expect(inputIssues(inp({}, { pipeline: false, road: 0 }))).toHaveLength(1); expect(inputIssues(inp({ stands: { T: 0, C: 0, D: 0, E: 0, F: 0 } })).length).toBeGreaterThan(0); });
  it('keeps changes made by hand when the inputs change', () => {
    const e = P.equipment.find(q => q.tag === 'P-503')!, moved = ok(patchEquipment(P, e.id, { n: e.n - 2 })), named = { ...moved, name: 'My airport' }, r = applyInputs(named, inp({}, { tanks: 4, capacity: 10000 }));
    expect(r.added).toContain('TK-507'); expect(r.removed).toEqual([]); expect(r.kept).toEqual(['P-503']); expect(r.project.name).toBe('My airport'); expect(r.project.equipment.find(q => q.tag === 'P-503')!.n).toBe(e.n - 2);
    const back = applyInputs(r.project, AIRPORT); expect(back.removed).toContain('TK-507'); expect(back.project.equipment.find(q => q.tag === 'P-503')!.n).toBe(e.n - 2); expect(back.project.equipment).toHaveLength(P.equipment.length); });
  it('follows a new fuel for one flight when the tanks are sized in days', () => { const i = inp({}, { by: 'days', sales: 'flights' }), p = makeAirport(i), r = applyInputs(p, i, { name: '', values: { 'av.loadE': 200 } }), D = (q: typeof p) => q.equipment.find(e => e.tag === 'TK-501')!.params; expect(D(r.project).D! * D(r.project).H!).toBeGreaterThan(D(p).D! * D(p).H!); expect(r.project.rules!.values['av.loadE']).toBe(200); });
  it('stores the inputs in the project file and cleans values out of range', () => { const r = parseProject(text(P)); if (!r.ok) throw new Error(r.error); expect(r.project.inputs).toEqual(AIRPORT); expect(cleanInputs({ kind: 'airport', jet: { tanks: 99, daily: 'x' }, busy: -4 })).toEqual(AIRPORT); expect(cleanInputs({ kind: 'other' })).toBeUndefined(); });
});

describe('site', () => {
  it('gives every sample roads and buildings that do not overlap', () => { for (const t of TEMPLATES) { const p = t.make(), s = site(p); expect(s.issues.filter(i => i.level !== 'info'), t.id).toEqual([]); const roads = s.roads.flatMap(roadRects); s.rooms.forEach((a, i) => { expect(roads.some(r => hit(r, roomRect(a))), `${t.id} ${a.name}`).toBe(false); s.rooms.slice(i + 1).forEach(b => expect(hit(roomRect(a), roomRect(b))).toBe(false)); }); } }, 30000);
  it('has a ring road for fire trucks, two ways in, parking and a fire station', () => { const s = site(P); expect(s.roads.find(r => r.use === 'ring')!.w).toBeGreaterThanOrEqual(6); expect(s.gates.length).toBeGreaterThanOrEqual(3); expect(s.trucks.length).toBe(3); expect(s.parks.some(k => k.id === 'cars')).toBe(true); for (const u of ['control', 'amenity', 'lab', 'firestation', 'workshop', 'office', 'electrical']) expect(s.rooms.some(r => r.use === u), u).toBe(true); });
  it('sizes the staff rooms, water and parking for the people', () => { const more = setSite(P, { people: { shift: 60, day: 40 } }), a = site(P), b = site(more); expect(b.w.lockers).toBeGreaterThan(a.w.lockers); expect(b.u.water.day).toBeGreaterThan(a.u.water.day); expect(b.parks.filter(k => /^cars/.test(k.id)).reduce((x, k) => x + k.n, 0)).toBeGreaterThan(80); expect(welfare(more).area).toBeGreaterThan(welfare(P).area); });
  it('counts the payroll from the posts', () => { const l = posts(P), q = people(P); expect(q.shift).toBe(l.reduce((s, z) => s + z.shift, 0)); expect(q.staff).toBe(q.shift * CREWS + q.day); });
  it('leaves roads to the larger plant and moves with a building', () => { const s = site(setSite(P, { own: false })); expect(s.on).toBe(false); expect(s.trucks).toEqual([]); const b = fire(P).rooms.find(r => r.use === 'office')!, q = patchBuilding(P, b.id, { n: b.n - 6 }); expect(site(q).roads.find(r => r.id === 'street')!.pts).not.toEqual(site(P).roads.find(r => r.id === 'street')!.pts); expect(site(patchBuilding(P, b.id, { n: fire(P).ring.rect.y0 - 4 })).issues.some(i => /Stands on/.test(i.text))).toBe(true); });
  it('draws the site in 3D', () => { for (const p of [P, blank()]) { const m = buildModel(p), g = m.getObjectByName('Site')!, b = new THREE.Box3().setFromObject(g); expect(b.isEmpty()).toBe(false); expect(Number.isFinite(b.max.x + b.min.z)).toBe(true); let n = 0; g.traverse(o => { if (o instanceof THREE.Mesh) n++; }); expect(n).toBeLessThan(25); } });
});

describe('automation', () => {
  it('has cards and junction boxes for every signal', () => { for (const t of TEMPLATES) { const c = control(t.make()); for (const s of ['DCS', 'SIS', 'F&G'] as const) for (const k of ['AI', 'AO', 'DI', 'DO'] as const) expect(c.cards[s][k] * CARD[k]).toBeGreaterThanOrEqual(c.count[s][k]); expect(new Set(c.boxes.map(b => b.tag)).size).toBe(c.boxes.length); expect(c.boxes.every(b => b.points.length <= b.pairs && b.len > 0)).toBe(true); } });
  it('stops pumps on the desk stop and on fire', () => { const a = logic(P).find(q => /P-502/.test(q.effect))!; expect(a.causes.some(c => c.tag === 'HS-ESD')).toBe(true); expect(a.causes.some(c => c.tag === 'FGS')).toBe(true); });
  it('gives each alarm a setting and an action, and each loop a drawing', () => { const a = alarms(P); expect(a.length).toBeGreaterThan(40); expect(a.every(q => q.set !== '' && q.act.length > 5)).toBe(true); const l = loops(P); expect(new Set(l.map(q => q.no)).size).toBe(l.length); expect(l.every(q => getSheet(P, `LOOP:${q.no}`))).toBe(true); });
});

describe('documents for the site and its operation', () => {
  it('writes and draws all of them for every sample without gaps', () => { for (const t of TEMPLATES) { const p = t.make(); for (const k of ['FAC', 'SPEC-BLD', 'CTL', 'ALM', 'CBI', 'OPM', 'SUS', 'STF', 'ERP', 'MNT', 'CHK']) { const d = getDoc(p, k); expect(d, `${t.id} ${k}`).not.toBeNull(); expect(text(d)).not.toMatch(/undefined|NaN|Infinity/); } for (const k of ['SIT', 'BLD', 'UTW', 'ARC', 'LOG', 'HMI', 'CRL', 'INL']) expect(text(getSheet(p, k)!.prims), `${t.id} ${k}`).not.toMatch(/undefined|NaN|Infinity|null/); } }, 60000);
  it('names real valves in the start-up and isolation steps', () => { const s = text(getDoc(P, 'SUS')), tags = new Set(P.lines.flatMap(l => l.items.map(i => i.tag))); const used = s.match(/\b(HV|SDV)-\d+/g)!; expect(used.length).toBeGreaterThan(30); expect(used.every(t => tags.has(t))).toBe(true); });
  it('lists them in the register', () => { const k = register(tankFarm()).map(i => i.type.key); for (const q of ['SIT', 'ARC', 'OPM', 'ERP', 'STF', 'CHK']) expect(k).toContain(q); });
});
