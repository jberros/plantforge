import { describe, expect, it } from 'vitest';
import { TEMPLATES, blank, oilGas, petrochem } from '../src/core/templates';
import { resolve } from '../src/core/resolve';
import { piping, legs, mto, pcf, lineBom, lineTaps } from '../src/core/piping';
import { balances, checks } from '../src/core/checks';
import { inPhase, register } from '../src/docs/register';
import { getDoc } from '../src/docs/reports';
import { getSheet } from '../src/drawings';
import { toDxf, toSvg } from '../src/drawings/ir';
import { trips } from '../src/core/rules';
import * as E from '../src/core/edit';
import * as P from '../src/core/pidedit';
import { relief } from '../src/core/relief';
import { pumpHydraulics } from '../src/core/hydraulics';
import { branchFitting } from '../src/core/data';
import { pidItems } from '../src/drawings/pid';
import type { Project } from '../src/core/types';

const samples = TEMPLATES.filter(t => t.id !== 'new');
describe.each(samples.map(t => [t.name, t.make()] as [string, Project]))('%s', (_n, p) => {
  it('closes the mass balance on every item', () => expect(balances(p).filter(b => !b.ok)).toEqual([]));
  it('has no errors and no warnings', () => expect(checks(p).filter(c => c.level !== 'info')).toEqual([]));
  it('gives every relief device a governing case, the largest one', () => { const r = relief(p); expect(r.missing).toEqual([]); expect(r.devices.length).toBeGreaterThan(2); for (const d of r.devices) { expect(d.gov, d.tag).toBeTruthy(); for (const c of d.cases.filter(q => q.status === 'sized')) { expect(Number.isFinite(d.isVent ? c.vent : c.area)).toBe(true); expect(d.isVent ? c.vent! : c.area).toBeLessThanOrEqual(d.isVent ? d.gov!.vent! : d.gov!.area); } } });
  it('offers every item on each P&ID for editing, inside the frame', () => { const seen = new Set<string>(); for (const e of pidItems(p)) for (const h of getSheet(p, `PID:${e.tag}`)!.hits!) { expect(h.x).toBeGreaterThan(10); expect(h.x).toBeLessThan(584); if (h.k === 'item' || h.k === 'inst') seen.add(h.id); } expect([...p.lines.flatMap(l => l.items), ...p.instruments].filter(i => !seen.has(i.id)).map(i => i.id)).toEqual([]); });
  it('routes every line orthogonally between its nozzles without clashes', () => {
    const pp = piping(p), r = resolve(p); expect(pp.clashes).toEqual([]); expect(pp.runs.size).toBe(p.lines.length);
    for (const q of [...pp.runs.values()].flatMap(legs)) {
      expect(q.fallback).toBe(false); expect(q.unplaced).toEqual([]);
      for (let i = 1; i < q.pts.length; i++) expect([0, 1, 2].filter(a => Math.abs(q.pts[i][a] - q.pts[i - 1][a]) > 1e-3).length).toBe(1);
      if (q.name) continue;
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
  it('counts the same pipe in the take-off as on the isometrics', () => { const a = [...piping(p).runs.values()].flatMap(legs).flatMap(g => lineBom(g)).filter(b => b.item === 'Pipe').reduce((s, b) => s + b.qty, 0), b = mto(p).filter(x => x.item === 'Pipe').reduce((s, x) => s + x.qty, 0); expect(a).toBeCloseTo(b, 0); });
  it('writes a PCF whose components join end to end', () => {
    for (const run of [...piping(p).runs.values()].flatMap(legs)) { const ends = pcf(run, p).split('\r\n').filter(l => l.startsWith('    END-POINT')).map(l => l.trim().split(' ').slice(1, 4).map(Number)); for (let i = 1; i + 1 < ends.length; i += 2) expect(Math.hypot(...ends[i].map((v, k) => v - ends[i + 1][k])), run.line.tag).toBeLessThan(1.2); }
  });
  it('writes balanced DXF groups', () => { const l = toDxf(getSheet(p, 'PFD')!).trimEnd().split('\r\n'); expect(l.length % 2).toBe(0); expect(l.at(-1)).toBe('EOF'); });
});

describe('fittings and standby pumps', () => {
  const p = oilGas(), pp = piping(p), run = (id: string) => pp.runs.get(id)!;
  it('routes both pumps from one tee on suction and discharge', () => { for (const e of p.equipment.filter(q => q.spared)) for (const l of p.lines.filter(q => q.from.eq === e.id || q.to.eq === e.id)) { const r = run(l.id); expect(r.taps.filter(t => t.kind === 'tee').length, l.id).toBe(1); expect(r.spare, l.id).toBeTruthy(); const t = r.taps.find(q => q.kind === 'tee')!.at, end = l.to.eq === e.id ? r.spare!.pts[0] : r.spare!.pts.at(-1)!; end.forEach((v, i) => expect(v).toBeCloseTo(t[i], 3)); } });
  it('gives the standby pump its own valves and leaves the control valve common', () => { const b = run('L9').spare!; expect(b.placed.map(q => q.item.kind)).toEqual(['check', 'gate']); expect(b.placed.every(q => q.item.tag.endsWith('B'))).toBe(true); expect(run('L9').placed.find(q => q.item.kind === 'cv')!.s).toBeGreaterThan(run('L9').taps.find(q => q.kind === 'tee')!.s); });
  it('fits reducers in pairs at small control valves and flat side up at pump suction', () => { for (const r of pp.runs.values()) for (const q of r.placed.filter(x => x.item.kind === 'cv')) { const n = r.reducers.filter(x => Math.abs(x.s - q.s) < 1.5 && Math.min(x.from, x.to) === q.nps && q.nps < r.line.size); expect(n.length).toBe(q.nps < r.line.size ? 2 : 0); } expect(run('L15').reducers.at(-1)!.ecc).toBe(true); });
  it('keeps sizes continuous along every pipe', () => { for (const g of [...pp.runs.values()].flatMap(legs)) { let s = g.ends.from.k === 'noz' ? g.ends.from.nps : g.line.size; for (const q of g.reducers) { expect(q.from).toBe(s); s = q.to; } expect(s).toBe(g.ends.to.k === 'noz' ? g.ends.to.nps : g.line.size); } });
  it('puts vents at high points and drains at low points', () => { for (const g of [...pp.runs.values()].flatMap(legs)) for (const t of g.taps.filter(q => q.kind !== 'tee')) { const z = g.pts.map(q => q[2]); if (t.kind === 'vent') expect(z.some(v => v < t.at[2])).toBe(true); else expect(z.some(v => v > t.at[2])).toBe(true); } });
  it('counts one small connection for each instrument tap', () => { const id = 'L9', n = lineTaps(p, id), a = lineBom(run(id), n).find(b => b.item === 'Sockolet')?.qty ?? 0, b = lineBom(run(id)).find(q => q.item === 'Sockolet')?.qty ?? 0; expect(n).toBeGreaterThan(0); expect(a - b).toBe(n); });
  it('chooses branch fittings by size', () => { expect(branchFitting(6, 6)).toBe('Tee, equal'); expect(branchFitting(6, 4)).toBe('Tee, reducing'); expect(branchFitting(12, 2)).toBe('Weldolet'); expect(branchFitting(6, 0.75)).toBe('Sockolet'); });
  it('finds NPSH from level, vapour pressure and friction', () => {
    const h = pumpHydraulics(p).find(q => q.pump.id === 'P-101')!; expect(h.pv).toBeCloseTo(2.013, 2); expect(h.npsha).toBeCloseTo(h.level - h.centre - h.sucLoss * 1e5 / (828 * 9.80665), 6); expect(h.ok).toBe(true);
    const q = E.patchEquipment(p, 'V-103', { el: 0 }); expect(q.ok && checks(q.project).some(c => c.area === 'Pump hydraulics' && c.subject === 'P-101')).toBe(true);
    const w = E.patchStream(p, 'L11', { pv: 0.9 }); expect(pumpHydraulics(w).find(x => x.pump.id === 'P-102')!.pv).toBe(0.9);
  });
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

describe('relief', () => {
  const dev = (p: Project, fn: string, id: string) => relief(p).devices.find(d => d.fn === fn && d.inst.on.id === id)!, kase = (p: Project, fn: string, id: string, key: string) => dev(p, fn, id).cases.find(c => c.key === key)!;
  it('takes the column design pressure from the column, not from the reflux pump', () => { const c = resolve(petrochem()).eq.get('C-201')!; expect(c.opP).toBe(0.7); expect(c.dp).toBe(3.5); });
  it('sizes loss of cooling on the full overhead and leaves the open reflux drum to the column valve', () => { const p = petrochem(); expect(kase(p, 'PSV', 'C-201', 'cooling').W).toBe(70000); expect(kase(p, 'PSV', 'V-201', 'cooling').status).toBe('na'); });
  it('brings loss of cooling to the drum once a valve separates it from the column', () => { let p = petrochem(); p = P.insertItem(p, 'gate', { line: 'L4', side: 'from' }).project; expect(kase(p, 'PSV', 'V-201', 'cooling').status).toBe('sized'); });
  it('uses the 10/13 rule for tube rupture', () => { const p = oilGas(), d = relief(p).devices.find(q => q.protects.startsWith('E-101'))!; expect(d.cases.find(c => c.key === 'rupture')!.status).toBe('sized'); const q = E.patchStream(E.patchStream(p, 'L13', { p: 10 }), 'L14', { p: 9 }); expect(relief(q).devices.find(x => x.protects.startsWith('E-101'))!.cases.find(c => c.key === 'rupture')!.status).toBe('na'); });
  it('drops blocked outlet when the source cannot reach set pressure', () => { const p = E.patchEquipment(oilGas(), 'BL-101', { params: { pmax: 11 } }); expect(p.ok && kase(p.project, 'PSV', 'V-101', 'vapour').status).toBe('na'); });
  it('finds gas blowby from the separator to the atmospheric tank', () => expect(dev(oilGas(), 'ERV', 'TK-101').cases.some(c => c.key.startsWith('blowby') && c.vent! > 1000)).toBe(true));
  it('takes entered cases, keeps reasons for excluded ones, and clears the open runaway case', () => {
    const p = TEMPLATES[2].make(), k = dev(p, 'PSV', 'R-301').key; expect(checks(p).some(c => c.level === 'info')).toBe(true);
    const q = P.setRelief(p, k, { manual: [{ id: 'x', name: 'Runaway, DIERS test', phase: 'V', flow: 20000, t: 160, mw: 18 }] }); expect(dev(q, 'PSV', 'R-301').gov!.name).toBe('Runaway, DIERS test'); expect(checks(q)).toEqual([]);
    const s = P.setRelief(q, k, { skip: { fire: 'No flammable inventory' } }); expect(kase(s, 'PSV', 'R-301', 'fire').why).toBe('No flammable inventory'); expect(JSON.stringify(getDoc(s, 'RELIEF'))).toContain('No flammable inventory');
  });
  it('reports a vessel whose relief valve was deleted', () => { const p = oilGas(), q = P.removeInstruments(p, [dev(p, 'PSV', 'V-101').inst.id]); expect(checks(q).some(c => c.level === 'error' && c.area === 'Relief' && c.subject === 'V-101')).toBe(true); });
  it('splits a load too large for one valve', () => { let p = petrochem(); for (const l of ['L3', 'L4', 'L5', 'L6']) p = E.patchStream(p, l, { flow: 140000 }); expect(dev(p, 'PSV', 'C-201').count).toBeGreaterThan(1); });
});

describe('P&ID editing', () => {
  const tags = (p: Project, id: string, s: 'from' | 'to') => p.lines.find(l => l.id === id)!.items.filter(i => i.side === s).map(i => i.tag);
  it('inserts, moves, retags and deletes a valve', () => {
    const p = oilGas(), l = p.lines.find(q => q.id === 'L9')!, a = l.items.filter(i => i.side === 'from'), r = P.insertItem(p, 'globe', { line: 'L9', before: a[1].id, side: 'from' }); let q = r.project;
    expect(q.rulesLocked).toBe(true); expect(q.lines.find(x => x.id === 'L9')!.items.filter(i => i.side === 'from')[1].id).toBe(r.id);
    q = P.shiftItem(q, r.id, -1); expect(q.lines.find(x => x.id === 'L9')!.items.find(i => i.side === 'from')!.id).toBe(r.id);
    q = P.moveItem(q, r.id, { line: 'L1', side: 'to' }); expect(P.findItem(q, r.id)!.line.id).toBe('L1'); expect(tags(q, 'L9', 'from')).toEqual(tags(p, 'L9', 'from'));
    const t = P.patchItem(q, r.id, { tag: 'hv-9001' }); expect(t.ok && P.findItem(t.project, r.id)!.item.tag).toBe('HV-9001'); expect(P.patchItem(q, r.id, { tag: a[0].tag }).ok).toBe(false);
    expect(P.findItem(P.removeItem(q, r.id), r.id)).toBeUndefined();
  });
  it('leaves the project alone when an item is dropped where it was', () => { const p = oilGas(), a = p.lines[0].items; expect(P.moveItem(p, a[0].id, { line: p.lines[0].id, before: a[1].id, side: 'from' })).toBe(p); });
  it('renumbers a whole loop, control valve included', () => { const p = oilGas(), c = p.instruments.find(i => i.fn === 'LIC')!, r = P.renameLoop(p, c.loop, '901'); expect(r.ok).toBe(true); if (r.ok) { const n = r.project.instruments.find(i => i.id === c.id)!; expect(n.loop).toBe('901'); expect(n.acts).toBe('LV-901'); expect(r.project.lines.some(l => l.items.some(i => i.tag === 'LV-901'))).toBe(true); } expect(P.renameLoop(p, c.loop, p.instruments.find(i => i.loop !== c.loop)!.loop).ok).toBe(false); });
  it('adds a flow loop with its element and shows a gauge where it was placed', () => {
    let p = oilGas(); const f = P.addInstrument(p, P.PRESETS.find(q => q.id === 'fic')!, { line: 'L3', side: 'from' }); p = f.project; const i = p.instruments.find(q => q.id === f.id)!; expect(p.lines.find(l => l.id === 'L3')!.items.some(q => q.tag === `FE-${i.loop}`)).toBe(true);
    const a = p.lines.find(l => l.id === 'L15')!.items.filter(q => q.side === 'to'), g = P.addInstrument(p, P.PRESETS[0], { line: 'L15', side: 'to', before: a[1].id }); const h = getSheet(g.project, 'PID:P-101')!.hits!, x = (id: string) => h.find(q => 'id' in q && q.id === id)!.x; expect(x(g.id)).toBeGreaterThan(x(a[0].id)); expect(x(g.id)).toBeLessThan(x(a[1].id)); expect(getSheet(g.project, 'PID:V-103')!.hits!.some(q => 'id' in q && q.id === g.id)).toBe(false);
  });
  it('unlinks a controller from a deleted valve', () => { const p = oilGas(), c = p.instruments.find(i => i.fn === 'LIC')!, v = p.lines.flatMap(l => l.items).find(i => i.tag === c.acts)!; expect(P.removeItem(p, v.id).instruments.find(i => i.id === c.id)!.acts).toBeUndefined(); });
});
