import { describe, expect, it } from 'vitest';
import { oilGas, tankFarm } from '../src/core/templates';
import { addRow, handBom, legOf, lostBom, offset, placeItem, resetIso, setIso, setLength, setQty } from '../src/core/isoedit';
import { legBom, legs, mto, pcf, piping } from '../src/core/piping';
import { dist } from '../src/core/router';
import { isoKeys, isometric } from '../src/drawings/iso';
import { toSvg } from '../src/drawings/ir';
import { parseProject, patchEquipment, patchProject, type Result } from '../src/core/edit';
import { addComment, addReview, approvalOf, changes, decide, gate, issue, openComments, patchComment, setInPhase, startPhase } from '../src/core/review';
import { inPhase } from '../src/docs/register';
import { getDoc } from '../src/docs/reports';
import { checks } from '../src/core/checks';
import type { Project } from '../src/core/types';

const ok = (r: Result): Project => { if (!r.ok) throw new Error(r.error); return r.project; };
const square = (p: Project, k: string) => { const q = legOf(p, k)!.pts; for (let i = 1; i < q.length; i++) expect([0, 1, 2].filter(a => Math.abs(q[i][a] - q[i - 1][a]) > 1e-6), `${k} piece ${i}`).toHaveLength(1); };
/** A piece whose length can change */
const free = (p: Project) => { for (const { key, leg } of isoKeys(p)) for (let i = 0; i < leg.pts.length - 1; i++) { const L = dist(leg.pts[i], leg.pts[i + 1]), r = setLength(p, key, i, L + 0.3); if (r.ok) return { key, i, L, r }; } throw new Error('none'); };

describe('isometric route', () => {
  const p = oilGas();
  it('changes a length and lets another piece take up the difference', () => { const { key, i, L, r } = free(p), q = ok(r), a = legOf(p, key)!.pts, b = legOf(q, key)!.pts; square(q, key); expect(dist(b[i], b[i + 1])).toBeCloseTo(L + 0.3, 3); expect(dist(a[0], b[0])).toBeLessThan(2e-3); expect(dist(a.at(-1)!, b.at(-1)!)).toBeLessThan(2e-3); expect(legOf(q, key)!.hand).toBe(true); });
  it('leaves every other pipe on its route when only one length changes', () => { const { key, r } = free(p), q = ok(r), f = (x: Project) => [...piping(x).runs.values()].flatMap(legs).filter(g => g.line.id !== key.split('~')[0]); const a = f(p), b = f(q); expect(b.filter((g, i) => JSON.stringify(g.pts) !== JSON.stringify(a[i].pts)).length).toBeLessThanOrEqual(2); });
  it('pushes part of a piece sideways with four more elbows', () => { const leg = isoKeys(p).map(k => k.leg).find(g => dist(g.pts[1], g.pts[2] ?? g.pts[1]) > 6)!, k = leg.line.id + (leg.name ? '~B' : ''), u = [0, 1, 2].find(a => Math.abs(leg.pts[2][a] - leg.pts[1][a]) > 1)!, ax = u === 2 ? 0 : 2, q = ok(offset(p, k, 1, 1.5, 4, ax as 0, 1)); square(q, k); expect(legOf(q, k)!.pts.length).toBe(leg.pts.length + 4); expect(legOf(q, k)!.length).toBeCloseTo(leg.length + 2, 2); });
  it('refuses changes that cannot be built', () => { const g = isoKeys(p)[0]; expect(setLength(p, g.key, 0, 0.01).ok).toBe(false); expect(offset(p, g.key, 1, 0, 1e4, 2, 1).ok).toBe(false); expect(offset(p, g.key, 1, 0.5, 0.8, 2, -50).ok).toBe(false); });
  it('stays connected when equipment moves afterwards', () => { const { key, r } = free(p), q = ok(r), id = legOf(q, key)!.line.to.eq, e = q.equipment.find(x => x.id === id)!, m = ok(patchEquipment(q, id, { e: e.e + 0.35, n: e.n - 0.2 })), g = legOf(m, key)!, nz = piping(m).runs.get(key.split('~')[0])!; square(m, key); expect(g.pts).toEqual(nz.pts); expect(checks(m).some(c => c.area === 'Routing' && /No clear route/.test(c.text) && c.subject === g.line.tag)).toBe(false); const auto = piping(patchProject(m, { iso: undefined })).runs.get(key.split('~')[0])!; expect(dist(g.pts.at(-1)!, auto.pts.at(-1)!)).toBeLessThan(1e-6); });
  it('goes back to the automatic route', () => { const { key, r } = free(p), q = resetIso(ok(r), key); expect(q.iso).toBeUndefined(); expect(legOf(q, key)!.pts).toEqual(legOf(p, key)!.pts); });
});
describe('valve places', () => {
  const p = oilGas(), { key, leg } = isoKeys(p).find(k => k.leg.placed.some(q => dist(k.leg.pts[q.seg], k.leg.pts[q.seg + 1]) > 8))!, it0 = leg.placed.find(q => dist(leg.pts[q.seg], leg.pts[q.seg + 1]) > 8)!, name = leg.keys[it0.item.id], L = dist(leg.pts[it0.seg], leg.pts[it0.seg + 1]);
  it('puts a valve where asked and keeps the rest of the order', () => { const q = ok(placeItem(p, key, name, it0.seg, L / 2)), g = legOf(q, key)!, v = g.placed.find(x => g.keys[x.item.id] === name)!; expect(dist(v.at, g.pts[v.seg])).toBeCloseTo(L / 2, 2); expect(g.unplaced).toEqual([]); const from = (x: typeof g) => x.placed.filter(i => i.item.side === 'from').map(i => i.item.tag); expect(from(g)).toEqual(from(leg)); });
  it('refuses a place on an elbow', () => { expect(placeItem(p, key, name, it0.seg, 0.01).ok).toBe(false); });
  it('shows it on the drawing and in the piping file', () => { const q = ok(placeItem(p, key, name, it0.seg, L / 2)); expect(toSvg(isometric(q, key))).toContain('Set by hand'); expect(pcf(legOf(q, key)!, q)).not.toBe(pcf(leg, p)); });
});
describe('bill of material', () => {
  const p = oilGas(), k = isoKeys(p)[0].key, row = legBom(p, legOf(p, k)!)[0];
  it('takes a changed quantity into the take-off', () => { const total = (x: Project) => mto(x).filter(m => m.item === row.item && m.size === row.size && m.desc === row.desc).reduce((s, m) => s + m.qty, 0), q = setQty(p, k, row.key, row.qty + 5, 'Site measured'); expect(total(q)).toBeCloseTo(total(p) + 5, 1); expect(handBom(q)).toMatchObject([{ item: row.item, auto: row.qty, qty: row.qty + 5, why: 'Site measured' }]); expect(JSON.stringify(getDoc(q, 'MTO'))).toContain('Site measured'); expect(setQty(q, k, row.key, undefined).iso).toBeUndefined(); });
  it('adds items that the model does not have', () => { const q = addRow(p, k, { item: 'Pipe support', desc: 'Shoe', size: 'NPS 8', qty: 4, unit: 'ea', mass: 12 }); expect(mto(q).find(m => m.item === 'Pipe support')).toMatchObject({ qty: 4, mass: 48 }); expect(JSON.stringify(getDoc(q, 'MR:PIP'))).toContain('Pipe support'); expect(toSvg(isometric(q, k))).toContain('Pipe support'); });
  it('leaves an item out when set to zero', () => { const q = setQty(p, k, row.key, 0); expect(legBom(q, legOf(q, k)!)[0].qty).toBe(0); });
  it('warns when a changed item is gone', () => { const q = setIso(p, k, { bom: [{ k: 'Globe valve|x|NPS 99', qty: 2 }] }); expect(lostBom(q)).toHaveLength(1); expect(checks(q).some(c => c.area === 'Isometrics')).toBe(true); });
  it('keeps hand changes in the project file and drops damaged ones', () => { const q = setQty(p, k, row.key, 7), r = parseProject(JSON.stringify({ ...q, iso: { ...q.iso, bad: { pts: [[1, 2]] } } })); expect(r.ok && r.project.iso).toEqual(q.iso); });
});
describe('phases and reviews', () => {
  const start = patchProject(tankFarm(), { phase: 'Preliminary Design' });
  it('asks for more documents in each phase', () => { const n = (['Preliminary Design', 'Detailed Preliminary Design', 'FEED', 'EPC'] as const).map(phase => inPhase({ ...start, phase }).length); expect([...n].sort((a, b) => a - b)).toEqual(n); expect(new Set(n).size).toBe(4); const k = inPhase({ ...start, phase: 'Detailed Preliminary Design' }).map(i => i.type.key); expect(k).toContain('ISO'); expect(k).toContain('MTO'); });
  it('lets the project change the list', () => { const q = setInPhase(start, 'PID', true, false); expect(inPhase(q).some(i => i.type.key === 'PID')).toBe(true); expect(setInPhase(q, 'PID', false, false).scope).toBeUndefined(); expect(inPhase(setInPhase(start, 'PFD', false, true)).some(i => i.type.key === 'PFD')).toBe(false); });
  it('runs a phase from first comment to the next phase', () => {
    let { project: p, id } = addReview(start, 'final'); expect(gate(p, id)[0].ok).toBe(false); p = issue(p, id); expect(inPhase(p).filter(i => i.type.source !== 'external').every(i => i.control.status === 'IFA')).toBe(true); expect(gate(p, id)[0].ok).toBe(true);
    p = addComment(p, id, { doc: 'PFD', text: 'Show the drain', by: 'Client' }); expect(openComments(p)).toHaveLength(1); expect(gate(p, id)[1].ok).toBe(false); p = patchComment(p, id, 'C1', { status: 'Closed', reply: 'Done' }); expect(gate(p, id)[1].ok).toBe(true);
    expect(approvalOf(p, 'Preliminary Design')).toBeUndefined(); p = decide(p, id, 'Approved with comments', 'A. Client'); expect(approvalOf(p, 'Preliminary Design')?.decidedBy).toBe('A. Client'); p = startPhase(p, 'Detailed Preliminary Design'); expect(p.phase).toBe('Detailed Preliminary Design'); const c = inPhase(p).find(i => i.key === 'PFD')!.control; expect(c).toMatchObject({ rev: 'B', status: 'In progress' }); expect(inPhase(p).find(i => i.type.key === 'PID')!.control.rev).toBe('A');
    const d = JSON.stringify(getDoc(p, 'REV')); for (const s of ['Show the drain', 'Approved with comments', 'Done', 'A. Client']) expect(d).toContain(s); const r = parseProject(JSON.stringify(p)); expect(r.ok && r.project.reviews).toEqual(p.reviews);
  });
  it('lists what changed since the documents were issued', () => { let { project: p, id } = addReview(start, 'progress'); p = issue(p, id); const snap = p.reviews![0].snap!; expect(changes(p, snap)).toEqual([]); const q = ok(patchEquipment(p, 'TK-404', { params: { D: 26, H: 14.5 } })), c = changes(q, snap); expect(c.some(x => x.group === 'Equipment' && x.what === 'TK-404')).toBe(true); expect(gate({ ...q, reviews: q.reviews!.map(r => ({ ...r, kind: 'final' as const })) }, id)[0].note).toMatch(/changes since/); });
  it('drops a damaged review list instead of failing', () => { const r = parseProject(JSON.stringify({ ...start, reviews: [{ id: 'R1', phase: 'NOPE' }, 4, null], scope: 3, phase: 'odd' })); expect(r.ok && r.project.reviews).toBeUndefined(); expect(r.ok && r.project.phase).toBe('FEED'); });
});
