import { beforeEach, describe, expect, it, vi } from 'vitest';
import { airport, blank, oilGas, tankFarm } from '../src/core/templates';
import { patchEquipment, patchLine, patchProject, setItems, patchStream, parseProject } from '../src/core/edit';
import { PLANE, RFF, aviaChecks, auxiliaries, esdEffects, fleet, hydrant, hydrantItems, isAviation, loop, recovery, relaxation, rescue, stock, tankCycle } from '../src/core/avia';
import { addStand, moveStand, patchStand, removeStand, setAvia, setHydrant, startHydrant, dropHydrant } from '../src/core/aviaedit';
import { hydraulics } from '../src/core/calc';
import { checks, balances } from '../src/core/checks';
import { resolve } from '../src/core/resolve';
import { streamHazard } from '../src/core/hazard';
import { trips } from '../src/core/rules';
import { getSheet } from '../src/drawings';
import { getDoc } from '../src/docs/reports';
import { inPhase, register } from '../src/docs/register';
import type { Project, Stand } from '../src/core/types';

const ok = (r: { ok: true; project: Project } | { ok: false; error: string }) => { if (!r.ok) throw new Error(r.error); return r.project; }, ROW: Stand[] = Array.from({ length: 7 }, (_, i) => ({ id: `S${i + 1}`, name: String(i + 1), code: i < 4 ? 'C' : 'E' }));
/** The depot with a short row of seven stands, easy to follow by hand */
const P = setHydrant(airport(), { e: -100, together: 4, peak: undefined, stands: ROW }), H = hydrant(P)!;

describe('hydrant main', () => {
  it('agrees with a single pipe worked by hand', () => { const q = 0.1, h = hydraulics(q * 3600 * 800, 800, 1.6, 300), z = loop(2, [{ a: 0, b: 1, L: 400 }], [0, q], 300, 800, 1.6); expect(-z.p[1]).toBeCloseTo(h.dp100 * 4, 4); expect(z.q[0]).toBeCloseTo(q, 6); });
  it('splits the flow evenly round a symmetric ring, and loses what one half loses', () => { const z = loop(3, [{ a: 0, b: 1, L: 0.1 }, { a: 1, b: 2, L: 500 }, { a: 2, b: 1, L: 500 }], [0, 0, 0.2], 300, 800, 1.6), h = hydraulics(0.1 * 3600 * 800, 800, 1.6, 300); expect(z.q[1]).toBeCloseTo(0.1, 5); expect(z.p[1] - z.p[2]).toBeCloseTo(h.dp100 * 5, 3); });
  it('keeps flow in balance at every node of a loop with two feeds', () => { const pipes = [{ a: 0, b: 1, L: 200 }, { a: 0, b: 3, L: 350 }, { a: 1, b: 2, L: 100 }, { a: 2, b: 3, L: 180 }, { a: 3, b: 4, L: 90 }, { a: 4, b: 1, L: 240 }], d = [0, 0, 0.05, 0, 0.08], z = loop(5, pipes, d, 250, 800, 1.6); for (let n = 1; n < 5; n++) expect(pipes.reduce((s, x, i) => s + (x.b === n ? z.q[i] : 0) - (x.a === n ? z.q[i] : 0), 0)).toBeCloseTo(d[n], 5); });
  it('picks the smallest main that meets pressure and velocity in every case', () => { expect(H.cases.every(c => c.low >= 7 && c.vmax <= 3)).toBe(true); const small = hydrant(setHydrant(P, { nps: 10 }))!; expect(small.cases.some(c => c.low < 7 || c.vmax > 3)).toBe(true); expect(small.calcs[0].warn).toBeTruthy(); expect(hydrant(setHydrant(P, { nps: 16 }))!.cases[0].low).toBeGreaterThan(H.cases[0].low); });
  it('puts every stand in one section, and losing it takes out only that section', () => { const s = H.sections.flatMap(q => q.stands); expect([...s].sort()).toEqual(H.bays.map(b => b.stand.name).sort()); for (const q of H.sections) expect(H.cases.find(c => c.name === `${q.name} shut`)!.served).toBeGreaterThan(0); });
  it('takes the largest stands as the demand', () => { expect(H.demand).toBe(3 * 3600 + 1200); expect(hydrant(setHydrant(P, { together: 7 }))!.demand).toBe(3 * 3600 + 4 * 1200); });
  it('estimates surge from the velocity that is stopped', () => { const { a, dv, tp, tc, dp, peak } = H.surge; expect(a).toBeGreaterThan(1000); expect(a).toBeLessThan(1300); expect(dp).toBeCloseTo(800 * a * dv * Math.min(1, tp / tc) / 1e5, 6); expect(H.dp).toBeGreaterThanOrEqual(peak); const fast = hydrant(patchProject(P, { rules: { name: '', values: { 'av.close': 1 } } }))!; expect(fast.surge.dp).toBeCloseTo(800 * a * dv / 1e5, 4); expect(fast.calcs[1].warn).toMatch(/surge absorbers/); });
  it('puts pits under the wings and inside the stand, clear of the terminal', () => { for (const b of H.bays) for (const t of b.pits) { expect(Math.abs(t.e - b.e)).toBeLessThan(PLANE[b.stand.code].span / 2); expect(t.n).toBeLessThan(b.nose); expect(t.len).toBeGreaterThan(5); } expect(H.toBldg).toBeGreaterThan(15.2); });
  it('has a low point at the end of every fall', () => { expect(H.drains.length).toBeGreaterThanOrEqual(4); expect(H.vents.length).toBeGreaterThanOrEqual(2); });
});

describe('fuel quality and equipment', () => {
  it('has a clean sample', () => { expect(checks(P)).toEqual([]); });
  it('treats Jet A-1 as combustible when cool and flammable near its flash point', () => { const s = P.lines[0]; expect(streamHazard(s).h).toBe('combustible'); expect(streamHazard({ ...s, stream: { ...s.stream, t: 35 } }).h).toBe('flammable'); expect(streamHazard(P.lines.find(l => l.id === 'L25')!).h).toBe('flammable'); });
  it('counts settling, stock and the time after a filter', () => { const c = tankCycle(P); expect(c.find(q => q.tank.tag === 'TK-501')!.settle).toBe(2); expect(c.find(q => q.tank.tag === 'TK-504')!.settle).toBeCloseTo(0.8 * 0.85 * 2.6, 6); const s = stock(P).find(q => q.grade === 'jet')!; expect(s.days).toBeCloseTo(3 * Math.PI * 64 * 12.5 * 0.9 / 1200, 2); const f = ok(patchEquipment(P, 'F-505', { params: { kind: 2 } })); expect(relaxation(f).find(q => q.filter.tag === 'F-505')!.time).toBeLessThan(relaxation(P).find(q => q.filter.tag === 'F-505')!.time); });
  it('warns when the filter is too close, a grade has one tank, or the grades meet', () => {
    const near = ok(patchEquipment(P, 'F-507', { params: { kind: 2 }, e: 164, n: 84 })); expect(aviaChecks(near).some(i => i.subject === 'F-507' && /static/.test(i.text))).toBe(true);
    const mix = patchStream(P, 'L8', { comp: { 'Avgas 100LL': 320000 } }); expect(aviaChecks(mix).some(i => i.level === 'error' && /Keep the grades/.test(i.text))).toBe(true);
    const one: Project = { ...P, equipment: P.equipment.filter(e => e.id !== 'TK-505'), lines: P.lines.filter(l => l.id !== 'L28' && l.id !== 'L30') }; expect(aviaChecks(one).some(i => /One tank cannot/.test(i.text))).toBe(true);
    const dirty: Project = { ...P, equipment: P.equipment.map(e => e.id === 'F-505' ? { ...e, params: {} } : e) }; expect(aviaChecks(dirty).some(i => i.subject === 'LD-501' && /without passing a filter/.test(i.text))).toBe(true);
  }, 40000);
  it('sizes filters from the flow per metre of element', () => { const e = resolve(P).equipment.find(q => q.tag === 'F-503')!; expect(e.dims.elements).toBe(Math.ceil(504 * 1.1 / (9 * 1.42))); expect(e.dims.sep).toBeGreaterThan(0); });
  it('gives interlocks at the bays an effect', () => { const t = trips(P).filter(q => ['LD-501', 'UL-501', 'LD-502'].includes(q.cause.on.id)); expect(t.length).toBeGreaterThan(5); expect(t.every(q => q.effects.length)).toBe(true); expect(t.find(q => q.cause.on.id === 'UL-501')!.effects.join()).toMatch(/Stop P-501A\/B/); });
  it('does not ask storage or one-at-a-time branches to balance, but still checks the rest', () => { const b = balances(P); expect(b.find(q => q.tag === 'TK-501')!.free).toMatch(/Storage/); expect(b.find(q => q.tag === 'T-502')!.free).toMatch(/one at a time/); expect(b.find(q => q.tag === 'T-501')!.free).toBeUndefined(); expect(balances(patchStream(P, 'L4', { flow: 1000 })).find(q => q.tag === 'T-501')!.ok).toBe(false); expect(balances(tankFarm()).every(q => !q.free)).toBe(true); });
  it('lists recovery, vehicles and the emergency shutdown', () => { expect(recovery(P).map(r => r.grade)).toEqual(['jet', 'avgas']); const v = fleet(P); expect(v.need).toBe(7); expect(v.dispensers).toBe(8); expect(aviaChecks(setAvia(P, { fleet: { dispensers: 3 } })).some(i => i.subject === 'Vehicles')).toBe(true); expect(esdEffects(P)[0].effects).toEqual(expect.arrayContaining(['Stop P-502A/B', 'Stop P-503A/B', 'Close XV-F1', 'Close XV-F2'])); expect(hydrantItems(P, H).find(i => i.item === 'Hydrant pit valve')!.qty).toBe(10); expect(auxiliaries(P).length).toBeGreaterThan(15); expect(auxiliaries(oilGas())).toEqual([]); });
  it('sets the fire category from the largest aircraft', () => { expect(rescue(P)).toMatchObject({ cat: 9, water: RFF[9][0] }); expect(rescue(patchStand(P, 'S7', { code: 'F' }))!.cat).toBe(10); });
});

describe('the sample with 25 stands', () => {
  const A = airport(), h = hydrant(A)!;
  it('has no open checks', () => { expect(checks(A)).toEqual([]); });
  it('fuels turboprops by truck and leaves them off the ring', () => { expect(h.bays).toHaveLength(25); expect(h.wet).toHaveLength(15); expect(h.bays.filter(b => !b.pits.length).every(b => b.stand.code === 'T' && b.e + b.w / 2 <= h.ring.x0)).toBe(true); expect(h.sections.flatMap(s => s.stands).sort()).toEqual(h.wet.map(b => b.stand.name).sort()); expect(h.esd).toHaveLength(15); expect(h.wheeled).toHaveLength(25); expect(fleet(A).refuellers).toBe(6); expect(fleet(P).refuellers).toBe(2); });
  it('takes the peak by aircraft size', () => { expect(h.demand).toBe(5 * 1200 + 3 * 3600); expect(h.busy).toHaveLength(8); const all = setHydrant(A, { peak: { C: 6, E: 5 } }); expect(hydrant(all)!.demand).toBe(6 * 1200 + 5 * 3600); expect(checks(all).some(i => /fuelling together/.test(i.text))).toBe(true); expect(hydrant(setHydrant(A, { peak: { C: 99 } }))!.busy).toHaveLength(10); });
  it('gives a turboprop stand a pit when asked, and says so when no stand has one', () => { const q = patchStand(A, 'S10', { pits: 1 }); expect(hydrant(q)!.wet).toHaveLength(16); expect(hydrant(q)!.ring.x0).toBeLessThan(h.ring.x0); const dry = setHydrant(A, { stands: A.avia!.hydrant!.stands.filter(s => s.code === 'T') }); expect(hydrant(dry)).toBeNull(); expect(aviaChecks(dry).some(i => /No stand has a hydrant pit/.test(i.text))).toBe(true); });
  it('keeps truck stands and the peak in the project file', () => { const q = patchStand(A, 'S20', { pits: 0 }), r = parseProject(JSON.stringify(q)); expect(r.ok && r.project.avia).toEqual(q.avia); });
  it('draws and describes all stands', () => { const s = getSheet(A, 'AHL')!; for (const m of s.prims) for (const [x, y] of m.t === 'poly' ? m.pts : m.t === 'circle' ? [m.c] : [[m.x, m.y]]) { expect(x).toBeGreaterThanOrEqual(9); expect(x).toBeLessThanOrEqual(832); expect(y).toBeGreaterThanOrEqual(9); expect(y).toBeLessThanOrEqual(585); } expect(JSON.stringify(getDoc(A, 'AHB'))).toMatch(/By truck/); expect(getSheet(A, 'AHP')).toBeTruthy(); });
});

describe('one model behind every document', () => {
  const p = tankFarm(), text = (q: Project, k: string) => JSON.stringify(getSheet(q, k)?.prims ?? getDoc(q, k)?.blocks), all = (q: Project, ks: string[]) => ks.map(k => text(q, k));
  const differs = (q: Project, ks: string[]) => { const a = all(p, ks), b = all(q, ks); ks.forEach((k, i) => expect(b[i], k).not.toBe(a[i])); };
  it('carries a new tank size into drawings, lists and requisition', () => differs(ok(patchEquipment(p, 'TK-404', { params: { D: 26, H: 14.5 } })), ['PFD', 'PID:TK-404', 'PLOT', 'TKF', 'TKG:TK-404', 'DS:TK-404', 'EQL', 'FDN', 'FPL', 'MR:TNK']));
  it('carries a new pipe size into the P&ID, line list, isometric and material', () => differs(patchLine(p, 'L10', { nps: 8 }), ['PID:P-402', 'LL', 'ISO:L10', 'MTO', 'VL', 'MR:PIP']));
  it('carries an added valve into the P&ID, isometric, valve list and material', () => differs(setItems(p, 'L10', [...p.lines.find(l => l.id === 'L10')!.items, { id: 'x', kind: 'globe', tag: 'HV-9999', side: 'to' }]), ['PID:P-402', 'ISO:L10', 'VL', 'MTO', 'MR:VLV']));
});

describe('editing the airport', () => {
  it('adds, moves and removes stands', () => { let q = addStand(P); expect(q.avia!.hydrant!.stands).toHaveLength(8); expect(q.avia!.hydrant!.stands[7]).toMatchObject({ name: '8', code: 'E' }); q = moveStand(q, 'S1', 1); expect(q.avia!.hydrant!.stands.slice(0, 2).map(s => s.id)).toEqual(['S2', 'S1']); q = removeStand(q, 'S8'); expect(q.avia!.hydrant!.stands).toHaveLength(7); expect(hydrant(setHydrant(P, { stands: [] }))).toBeNull(); });
  it('starts and drops a hydrant system, and works without one', () => { const bare = dropHydrant(P); expect(hydrant(bare)).toBeNull(); expect(isAviation(bare)).toBe(true); expect(register(bare).some(i => i.key === 'AHL')).toBe(false); expect(checks(bare).filter(i => i.level === 'error')).toEqual([]); expect(startHydrant(bare)!.avia!.hydrant!.source).toBe('BL-502'); expect(startHydrant(blank())).toBeNull(); });
  it('reports a lost source and an apron on top of the depot', () => { expect(aviaChecks(setHydrant(P, { source: 'gone' })).some(i => i.level === 'error')).toBe(true); expect(aviaChecks(setHydrant(P, { n: 60 })).some(i => /covers/.test(i.text))).toBe(true); });
  it('keeps the airport in the project file and drops damaged parts', () => { const r = parseProject(JSON.stringify(P)); expect(r.ok && r.project.avia).toEqual(P.avia); const d = parseProject(JSON.stringify({ ...P, avia: { daily: { jet: -4, avgas: 2 }, hydrant: { source: 'BL-502', e: 0, n: 200, together: 'x', stands: [{ id: 'S1', name: '1', code: 'Z' }, { id: 'S2', name: 'A', code: 'C', pits: 99 }] } } })); expect(d.ok && d.project.avia).toEqual({ daily: { avgas: 2 }, hydrant: { source: 'BL-502', e: 0, n: 200, stands: [{ id: 'S2', name: 'A', code: 'C' }] } }); });
});

describe('airport documents', () => {
  it('draws every sheet inside the frame', () => { for (const [q, k] of [[P, ''], [patchStand(patchStand(P, 'S1', { code: 'F', pits: 4 }), 'S3', { code: 'D' }), 'mixed'], [setHydrant(P, { stands: [{ id: 'S1', name: '1', code: 'C' }] }), 'one'], [setHydrant(P, { stands: Array.from({ length: 16 }, (_, i) => ({ id: `S${i}`, name: String(i + 1), code: i % 5 ? 'C' as const : 'E' as const })) }), 'many']] as [Project, string][]) for (const key of ['AHL', 'AHP', 'AHT', 'AVP']) { const s = getSheet(q, key)!; expect(s, k + key).toBeTruthy(); for (const m of s.prims) for (const [x, y] of m.t === 'poly' ? m.pts : m.t === 'circle' ? [m.c] : [[m.x, m.y]]) { expect(Number.isFinite(x) && Number.isFinite(y), `${k} ${key}`).toBe(true); expect(x, `${k} ${key} x`).toBeGreaterThanOrEqual(9); expect(x, `${k} ${key} x`).toBeLessThanOrEqual(832); expect(y, `${k} ${key} y`).toBeGreaterThanOrEqual(9); expect(y, `${k} ${key} y`).toBeLessThanOrEqual(585); } } });
  it('writes every document without gaps', () => { for (const i of inPhase(P).filter(q => q.type.source !== 'external' && q.key !== 'M3D')) { const d = getSheet(P, i.key) ? null : getDoc(P, i.key); if (d === null && getSheet(P, i.key)) continue; expect(d, i.key).toBeTruthy(); expect(JSON.stringify(d), i.key).not.toMatch(/NaN|undefined|Infinity/); } });
  it('has the aviation documents only where they apply', () => { const k = (p: Project) => new Set(register(p).map(i => i.type.key)); for (const x of ['AHL', 'AHP', 'AHT', 'AHB', 'AVQ', 'AVP', 'AVA', 'AVD', 'AVR', 'SPEC-FIL', 'SPEC-HYS']) { expect(k(P).has(x), x).toBe(true); expect(k(tankFarm()).has(x), x).toBe(false); } });
});

describe('phase names', () => {
  it('reads files that still use the old short names', () => { const t = tankFarm(), r = parseProject(JSON.stringify({ ...t, phase: 'APD', scope: { APS: { add: ['PID'], drop: [] } }, reviews: [{ id: 'R1', phase: 'APS', kind: 'final', date: '2026-12-01', title: 'APS final review', people: '', comments: [] }] })); expect(r.ok && r.project.phase).toBe('Detailed Preliminary Design'); expect(r.ok && r.project.reviews![0]).toMatchObject({ phase: 'Preliminary Design', title: 'Preliminary Design final review' }); expect(r.ok && r.project.scope).toEqual({ 'Preliminary Design': { add: ['PID'], drop: [] } }); });
});

describe('projects kept in the browser', () => {
  let box: Map<string, string>; const load = () => { vi.resetModules(); return import('../src/ui/store'); };
  beforeEach(() => { box = new Map(); vi.stubGlobal('localStorage', { getItem: (k: string) => box.get(k) ?? null, setItem: (k: string, v: string) => { box.set(k, v); }, removeItem: (k: string) => { box.delete(k); } }); vi.stubGlobal('window', globalThis); vi.stubGlobal('addEventListener', () => {}); });
  const lib = () => JSON.parse(box.get('plantforge.projects.v1')!) as { current: string; list: { id: string; number: string; name: string }[] };
  it('starts with the tank farm and the airport, and opens the airport', async () => { await load(); expect(lib().list.map(e => e.number)).toEqual(['PF-4001', 'PF-5001']); expect(lib().list.find(e => e.id === lib().current)!.number).toBe('PF-5001'); });
  it('keeps the project of an older version', async () => { const mine = { ...tankFarm(), name: 'My tank farm', phase: 'APS' }; box.set('plantforge.project.v1', JSON.stringify(mine)); await load(); expect(lib().list.map(e => e.name)).toEqual(['My tank farm', 'Airport fuel depot and hydrant system']); expect(box.has('plantforge.project.v1')).toBe(false); });
  it('opens, copies and deletes projects without losing the others', async () => {
    vi.useFakeTimers(); const s = await load(), farm = lib().list[0].id, air = lib().list[1].id; expect(s.openProject(farm)).toBe(true); s.commit(patchProject(JSON.parse(box.get(`plantforge.project.${farm}`)!), { name: 'Renamed' })); s.openProject(air); expect(lib().list[0].name).toBe('Renamed'); s.duplicate(); vi.runAllTimers(); expect(lib().list).toHaveLength(3); expect(lib().list[2].name).toMatch(/copy/);
    expect(s.deleteProject(lib().current)).toBe(true); expect(lib().list).toHaveLength(2); const again = await load(); expect(again.deleteProject(farm)).toBe(true); expect(again.deleteProject(air)).toBe(false); vi.useRealTimers(); });
  it('brings in a file twice as a copy', async () => { const s = await load(), t = tankFarm(); expect(s.addProject(t).copy).toBe(false); expect(s.addProject(t).copy).toBe(true); });
});
