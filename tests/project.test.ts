import { describe, expect, it } from 'vitest';
import { TEMPLATES, blank, oilGas, petrochem } from '../src/core/templates';
import { resolve } from '../src/core/resolve';
import { piping, mto, pcf, lineBom } from '../src/core/piping';
import { balances, checks } from '../src/core/checks';
import { inPhase, register } from '../src/docs/register';
import { getDoc } from '../src/docs/reports';
import { getSheet } from '../src/drawings';
import { toDxf, toSvg } from '../src/drawings/ir';
import { trips } from '../src/core/rules';
import * as E from '../src/core/edit';
import type { Project } from '../src/core/types';

const samples = TEMPLATES.filter(t => t.id !== 'new');
describe.each(samples.map(t => [t.name, t.make()] as [string, Project]))('%s', (_n, p) => {
  it('closes the mass balance on every item', () => expect(balances(p).filter(b => !b.ok)).toEqual([]));
  it('has no errors and no warnings', () => expect(checks(p)).toEqual([]));
  it('routes every line orthogonally between its nozzles without clashes', () => {
    const pp = piping(p), r = resolve(p); expect(pp.clashes).toEqual([]); expect(pp.runs.size).toBe(p.lines.length);
    for (const q of pp.runs.values()) {
      expect(q.fallback).toBe(false); expect(q.unplaced).toEqual([]);
      for (let i = 1; i < q.pts.length; i++) expect([0, 1, 2].filter(a => Math.abs(q.pts[i][a] - q.pts[i - 1][a]) > 1e-3).length).toBe(1);
      for (const [end, pt] of [[q.line.from, q.pts[0]], [q.line.to, q.pts.at(-1)!]] as const) { const nz = r.eq.get(end.eq)!.nozzles.find(n => n.port === end.port && n.line === q.line.id)!; nz.pos.forEach((v, a) => expect(pt[a]).toBeCloseTo(v, 3)); }
    }
  });
  it('gives every document a unique number and issues all of them', () => {
    const items = register({ ...p, phase: 'EPC' }); expect(new Set(items.map(i => i.number)).size).toBe(items.length);
    for (const i of inPhase({ ...p, phase: 'EPC' }).filter(x => x.type.source !== 'external' && x.key !== 'M3D')) {
      const s = getSheet(p, i.key), d = getDoc(p, i.key); expect(s || d, i.key).toBeTruthy();
      const text = s ? toSvg(s) : JSON.stringify(d); expect(text, i.key).not.toMatch(/NaN|undefined|Infinity|\[object/); if (d) expect(d.blocks.length).toBeGreaterThan(0);
      if (s) for (const q of s.prims) if (q.t === 'text') { expect(q.x).toBeGreaterThan(0); expect(q.x).toBeLessThan(s.w); expect(q.y).toBeGreaterThan(0); expect(q.y).toBeLessThan(s.h); }
    }
  });
  it('gives every safety trip an effect, except where the unit has no source to isolate', () => { const t = trips(p).filter(x => !x.effects.length); expect(t.map(x => `${x.cause.fn} ${x.cause.on.id}`)).toEqual([]); });
  it('uses unique tags for valves and instruments', () => { const t = [...p.lines.flatMap(l => l.items.map(i => i.tag)), ...p.instruments.map(i => `${i.fn}-${i.loop}`)]; expect(t.filter((x, i) => t.indexOf(x) !== i)).toEqual([]); });
  it('counts the same pipe in the take-off as on the isometrics', () => { const a = [...piping(p).runs.values()].flatMap(lineBom).filter(b => b.item === 'Pipe').reduce((s, b) => s + b.qty, 0), b = mto(p).filter(x => x.item === 'Pipe').reduce((s, x) => s + x.qty, 0); expect(a).toBeCloseTo(b, 0); });
  it('writes a PCF whose components join end to end', () => {
    for (const run of piping(p).runs.values()) { const ends = pcf(run, p).split('\r\n').filter(l => l.startsWith('    END-POINT')).map(l => l.trim().split(' ').slice(1, 4).map(Number)); for (let i = 1; i + 1 < ends.length; i += 2) expect(Math.hypot(...ends[i].map((v, k) => v - ends[i + 1][k])), run.line.tag).toBeLessThan(1.2); }
  });
  it('writes balanced DXF groups', () => { const l = toDxf(getSheet(p, 'PFD')!).trimEnd().split('\r\n'); expect(l.length % 2).toBe(0); expect(l.at(-1)).toBe('EOF'); });
});

describe('editing', () => {
  it('builds a small unit from an empty project', () => {
    let p = blank(); const add = (t: Parameters<typeof E.addEquipment>[1], x: number) => { const r = E.addEquipment(p, t, x, 250); if (!r.ok) throw new Error(r.error); p = r.project; return r.id!; };
    const a = add('bl_in', 80), t = add('tank', 250), u = add('pump', 400), b = add('bl_out', 600);
    const join = (f: [string, string], g: [string, string]) => { const r = E.connect(p, { eq: f[0], port: f[1] }, { eq: g[0], port: g[1] }); if (!r.ok) throw new Error(r.error); p = r.project; };
    join([a, 'o'], [t, 'in']); join([u, 'suc'], [t, 'out']); join([u, 'dis'], [b, 'i']); // second is drawn backwards
    expect(p.lines[1].from.eq).toBe(t); expect(checks(p).filter(c => c.level === 'error')).toEqual([]); expect(piping(p).clashes).toEqual([]);
    expect(p.instruments.some(i => i.fn === 'LT' && i.on.id === t)).toBe(true); expect(resolve(p).eq.get(u)!.motor).toBeGreaterThan(0);
    for (const k of ['PFD', 'PLOT', 'SLD', ...p.equipment.map(e => `PID:${e.tag}`)]) { const s = getSheet(p, k); if (s) expect(toSvg(s)).not.toMatch(/NaN/); }
  });
  it('refuses bad connections', () => { const p = petrochem(); expect(E.connect(p, { eq: 'C-201', port: 'feed' }, { eq: 'P-201', port: 'suc' }).ok).toBe(false); expect(E.connect(p, { eq: 'C-201', port: 'feed' }, { eq: 'C-201', port: 'ovhd' }).ok).toBe(false); });
  it('refuses duplicate and unusable tags', () => { const p = oilGas(); expect(E.patchEquipment(p, 'V-101', { tag: 'V-102' }).ok).toBe(false); expect(E.patchEquipment(p, 'V-101', { tag: 'V:1' }).ok).toBe(false); });
  it('removes lines and instruments with their equipment', () => { const p = E.removeEquipment(oilGas(), 'V-101'); expect(p.lines.some(l => l.from.eq === 'V-101' || l.to.eq === 'V-101')).toBe(false); expect(p.instruments.some(i => i.on.id === 'V-101')).toBe(false); for (const i of inPhase(p).filter(x => x.type.source !== 'external' && x.key !== 'M3D')) expect(getSheet(p, i.key) ?? getDoc(p, i.key)).toBeTruthy(); });
  it('keeps manual valve edits when equipment changes', () => { let p = oilGas(); const l = p.lines[0]; p = E.setItems(p, l.id, l.items.slice(1)); const r = E.addEquipment(p, 'filter', 300, 300); expect(r.ok && r.project.lines[0].items.length).toBe(l.items.length - 1); });
  it('round-trips the project file and rejects others', () => { const p = oilGas(), r = E.parseProject(JSON.stringify(p)); expect(r.ok && r.project).toEqual(JSON.parse(JSON.stringify(p))); expect(E.parseProject('{}').ok).toBe(false); expect(E.parseProject('x').ok).toBe(false); });
  it('round-trips streams through CSV', () => { const p = oilGas(), r = E.importStreams(p, E.streamsToCsv(p).replace('\n1,M,100000,25,', '\n1,M,100000,30,')); expect(r.ok && r.count).toBe(p.lines.length); if (r.ok) { expect(r.project.lines[0].stream.t).toBe(30); expect(r.project.lines[0].stream.comp).toEqual(p.lines[0].stream.comp); } expect(E.importStreams(p, 'a,b\n1,2').ok).toBe(false); });
  it('reports a broken balance, an undersized vessel and a clash', () => {
    let p = oilGas(); p = E.patchStream(p, 'L8', { flow: 50000 }); expect(checks(p).some(c => c.area === 'Mass balance' && c.subject === 'V-101')).toBe(true);
    const q = E.patchEquipment(oilGas(), 'V-102', { params: { D: 0.3 } }); expect(q.ok && checks(q.project).some(c => c.area === 'Sizing' && c.subject === 'V-102')).toBe(true);
    const s = E.patchEquipment(oilGas(), 'V-102', { e: 18, n: 31 }); expect(s.ok && checks(s.project).some(c => c.area === 'Layout')).toBe(true);
  });
  it('escapes user text in SVG', () => { const r = E.patchEquipment(oilGas(), 'V-101', { service: '<img src=x onerror=alert(1)>' }); expect(r.ok && toSvg(getSheet(r.project, 'PFD')!)).not.toContain('<img'); });
});
