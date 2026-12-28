import { describe, expect, it } from 'vitest';
import { airport, tankFarm } from '../src/core/templates';
import { placeNotes, shift, tidy } from '../src/core/place';
import { patchEquipment } from '../src/core/edit';
import { resolve } from '../src/core/resolve';
import { checks } from '../src/core/checks';
import { fleet, hydrant } from '../src/core/avia';
import { setAvia, setHydrant, patchStand } from '../src/core/aviaedit';
import { changedDocs, made } from '../src/docs/changed';
import type { Project } from '../src/core/types';

const T = tankFarm(), A = airport(), put = (p: Project, id: string, e: number, n: number) => { const r = patchEquipment(p, id, { e, n }); if (!r.ok) throw new Error(r.error); return r.project; }, yes = () => true;

describe('moving equipment by hand', () => {
  it('lands on half metres, or in line with a neighbour that is closer', () => { expect(tidy(T, 'P-402', 60.13, 40.31)).toMatchObject({ e: 60, n: 40.5 }); const q = put(T, 'P-403', 104.2, 50); expect(tidy(q, 'P-402', 104.4, 40)).toMatchObject({ e: 104.2, inLineE: 'P-403' }); expect(tidy(T, 'P-402', 61, 50.1)).toMatchObject({ n: 50, inLineN: 'P-403' }); });
  it('says nothing about an item that stays where it is in a clean project', () => { for (const p of [T, A]) for (const e of resolve(p).equipment) expect(placeNotes(p, e.id, e.e, e.n), e.tag).toEqual([]); });
  it('warns before the item is put down, and the full checks agree', () => {
    const a = resolve(T).eq.get('P-403')!, over = placeNotes(T, 'P-402', a.e, a.n); expect(over[0]).toEqual({ bad: true, text: 'Overlaps P-403' }); expect(checks(put(T, 'P-402', a.e, a.n), false).some(i => /overlap/.test(i.text) && /P-402/.test(i.subject))).toBe(true);
    expect(placeNotes(T, 'P-402', 60, 14).some(n => n.bad && /Inside Product tank bund/.test(n.text))).toBe(true); expect(placeNotes(T, 'TK-404', 78, 60).some(n => /pipe rack/.test(n.text))).toBe(true); expect(placeNotes(A, 'P-504', 0, 250).some(n => /apron/.test(n.text))).toBe(true);
  });
  it('counts the standby pump as part of the pair', () => { const a = resolve(T).eq.get('P-403')!; expect(placeNotes(T, 'P-402', a.e - 2.4, a.n).some(n => n.bad)).toBe(true); expect(checks(put(T, 'P-402', a.e - 2.4, a.n), false).some(i => i.subject === 'P-402 / P-403' && /overlap/.test(i.text))).toBe(true); });
  it('describes the move in words', () => { expect(shift(3.5, -2)).toBe('3.5 m east, 2 m south'); expect(shift(0, 0.5)).toBe('0.5 m north'); expect(shift(0, 0)).toBe(''); });
});

describe('documents that follow a move', () => {
  it('finds none when nothing changed', async () => { expect((await changedDocs(T, { ...T }, yes))!.list).toEqual([]); });
  it('lists the drawings and lists that show the pump, and leaves the others alone', async () => {
    const r = (await changedDocs(T, put(T, 'P-402', 60, 46), yes))!, k = new Set(r.list.map(i => i.type.key)); expect(r.of).toBe(made(T).length); for (const x of ['PLOT', 'M3D', 'ISO', 'MTO', 'HAC', 'FDN', 'FPL']) expect(k.has(x), x).toBe(true); for (const x of ['PFD', 'HMB', 'SLD', 'EQL']) expect(k.has(x), x).toBe(false);
  });
  it('can be stopped', async () => { expect(await changedDocs(A, put(A, 'P-503', 87, 44), () => false)).toBeNull(); });
});

describe('half of each aircraft size at the peak', () => {
  const h = hydrant(A)!;
  it('is delivered by the pumps with every section shut in turn', () => { expect(h.demand).toBe(5 * 1200 + 3 * 3600); expect(h.supply).toBeCloseTo(h.demand, 0); expect(Math.min(...h.cases.map(c => c.low))).toBeGreaterThanOrEqual(7); expect(Math.max(...h.cases.map(c => c.vmax))).toBeLessThanOrEqual(3); expect(checks(A)).toEqual([]); });
  it('gives each truck-fuelled aircraft its own truck, and one in reserve', () => { expect(fleet(A)).toMatchObject({ trucks: 5, refuellers: 6, avgas: 1 }); expect(fleet(patchStand(A, 'S10', { pits: 1 })).trucks).toBe(4); expect(fleet(setHydrant(A, { peak: undefined })).trucks).toBe(2); expect(checks(setAvia(A, { fleet: { refuellers: 3 } })).some(i => /5 refuelling trucks/.test(i.text))).toBe(true); });
});
