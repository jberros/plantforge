import { useMemo, useState } from 'react';
import type { HacRadii, Hazard, Project } from '../core/types';
import { EPL, MAG, T_LIMIT, hac, magnitude, radii, zoneAt, type Zone } from '../core/hac';
import { fire } from '../core/fire';
import { setFire } from '../core/fireedit';
import { patchProject } from '../core/edit';
import { resolve } from '../core/resolve';
import { sig } from '../core/calc';
import { hacPlan, hacSections } from '../drawings/hac';
import { commit } from './store';
import { SheetView, type SheetEditor } from './SheetView';
import { Exports } from './Exports';
import { Num, Pick } from './fields';
import type { Go } from './App';

type Mode = 'plan' | 'cut' | 'data';
const SINGLE: [keyof HacRadii, string][] = [['vessel', 'Vessels and exchangers'], ['shell', 'Tank shell and roof'], ['vent1', 'Tank vent, Zone 1'], ['vent2', 'Tank vent, Zone 2'], ['joint', 'Valves and flanges'], ['jointLight', 'Valves and flanges, light gas']], TRIPLE: [keyof HacRadii, string][] = [['pump', 'Pumps and heavy gas, around'], ['grade', 'Pumps and heavy gas, at grade'], ['light', 'Light-gas compressors, around'], ['lightUp', 'Light-gas compressors, above']];
export function HacView({ p, go }: { p: Project; go: Go }) {
  const [mode, setMode] = useState<Mode>('plan'), [pt, setPt] = useState<[number, number] | null>(null), x = hac(p), plan = useMemo(() => hacPlan(p), [p]), cut = useMemo(() => mode === 'cut' ? hacSections(p) : null, [p, mode]);
  const seg = <div className="seg" role="group" aria-label="Hazardous area view">{([['plan', 'Plan'], ['cut', 'Sections'], ['data', 'Sources and rules']] as [Mode, string][]).map(([k, n]) => <button key={k} aria-pressed={mode === k} onClick={() => setMode(k)}>{n}</button>)}</div>;
  if (mode === 'data') return <Data p={p} go={go} seg={seg} />;
  if (mode === 'cut') return <div className="work"><div className="tools">{seg}<Exports p={p} k="HACS" /></div><SheetView sheet={cut!} label="Hazardous area sections" focus={{ x: 24, y: 14, w: 420, h: 380 }} /></div>;
  const m = plan.plan!, editor: SheetEditor = { tap: q => { const e = m.e0 + (q[0] - m.ox) / m.k, n = m.n1 - (q[1] - m.oy) / m.k; setPt(e < m.e0 || n > m.n1 || q[0] > 625 || q[1] > 560 ? null : [e, n]); }, grab: () => false, drag: () => {}, drop: () => {}, cancel: () => {} };
  const levels = pt ? [0.3, 1.5, 4, 8, 12].map(z => ({ z, ...zoneAt(x, pt[0], pt[1], z) })) : [];
  return <div className={`work${pt ? ' editing' : ''}`}><div className="tools">{seg}<Exports p={p} k="HAC" /><p role="status">{x.sources.length ? `Gas group ${x.group}, ${x.tclass}. Tap a point to see its zone.` : 'This unit has no hazardous areas.'}</p></div>
    <div className="split"><SheetView sheet={plan} label="Hazardous area plan" editor={editor} overlay={pt && <g className="pidmarks"><circle className="ring" r={5} cx={m.ox + (pt[0] - m.e0) * m.k} cy={m.oy + (m.n1 - pt[1]) * m.k} /></g>} focus={{ x: 30, y: 120, w: 330, h: 350 }} />
      {pt && <aside className="inspector" aria-label="Zone at this point"><button className="close" onClick={() => setPt(null)}>Close</button><h2>E {pt[0].toFixed(1)}, N {pt[1].toFixed(1)}</h2><table className="mini"><thead><tr><th>Height</th><th>Zone</th><th>From</th></tr></thead><tbody>{levels.map(l => <tr key={l.z}><td>{l.z} m</td><td>{l.zone === null ? 'None' : `Zone ${l.zone}`}</td><td>{[...new Set(l.by.map(v => x.sources[v.src - 1].tag))].slice(0, 3).join(', ') || '-'}</td></tr>)}</tbody></table>
        {(() => { const z = levels.reduce<Zone | null>((a, l) => l.zone === null ? a : a === null ? l.zone : Math.min(a, l.zone) as Zone, null); return <p>{z === null ? 'Ordinary industrial equipment can stand here.' : `Electrical equipment needs protection level ${EPL[z].epl}: ${EPL[z].types}, group ${x.group}, ${x.tclass}.`}</p>; })()}</aside>}</div></div>;
}
function Data({ p, go, seg }: { p: Project; go: Go; seg: React.ReactNode }) {
  const x = hac(p), h = fire(p).hazards, res = resolve(p), set = (o: Partial<NonNullable<Project['hac']>>) => commit(patchProject(p, { hac: { ...p.hac, ...o } })), rad = (o: Partial<HacRadii>) => set({ radii: { ...p.hac?.radii, ...o } }), changed = Object.entries(p.hac?.radii ?? {}).some(([k, v]) => JSON.stringify(v) !== JSON.stringify(radii({ rules: p.rules })[k as 'vessel'])), mags = h.filter(q => q.hazard === 'flammable' && (q.eq.type === 'pump' || q.eq.type === 'compressor'));
  const count = (z: Zone | null) => x.items.filter(i => i.zone === z).reduce((s, i) => s + i.count, 0);
  return <div className="page wide firepage"><div className="row">{seg}</div><h1>Hazardous areas</h1><p>{x.sources.length ? `${x.sources.length} groups of release sources set the zones. Certified equipment must suit gas group ${x.group} and ${x.tclass}, with surfaces below ${T_LIMIT[x.tclass]} °C.` : 'Nothing in this unit forms an explosive mixture in normal handling, so no area is classified.'}</p>
    <dl className="facts three"><div><dt>Gas group and class</dt><dd>{x.sources.length ? `${x.group} ${x.tclass}` : 'Not needed'}</dd></div><div><dt>Devices in Zone 2</dt><dd>{count(2)}</dd></div><div><dt>Devices in Zone 0 or 1</dt><dd>{(count(0) + count(1))}</dd></div></dl>
    {x.issues.map((i, k) => <p key={k} className={i.level === 'warning' ? 'warn' : ''}>{i.subject}: {i.text}.</p>)}
    <section><h2>Flammable equipment</h2><p>This list is shared with the Fire page, so a change here also changes the fire design.</p><div className="scroll"><table className="grid"><thead><tr><th>Equipment</th><th>Material</th><th>Release size</th><th>Zones</th></tr></thead><tbody>{h.map(q => { const id = q.eq.id, hz = { ...p.fire?.hazard }, s = x.sources.filter(w => w.eq === id), mg = mags.includes(q), mm = { ...p.hac?.mag }; return <tr key={id}><th className="name"><button onClick={() => go('pfd', { kind: 'eq', id })}>{q.eq.fullTag}</button></th><td><Pick bare label={`${q.eq.tag} material`} value={hz[id] ?? 'auto'} options={[['auto', `Automatic: ${q.auto}`], ['flammable', 'Flammable'], ['combustible', 'Combustible'], ['none', 'None']]} onChange={v => { if (v === 'auto') delete hz[id]; else hz[id] = v as Hazard; commit(setFire(p, { hazard: hz })); }} /></td><td>{mg ? <Pick bare label={`${q.eq.tag} release size`} value={mm[id] === undefined ? 'auto' : String(mm[id])} options={[['auto', `Automatic: ${MAG[magnitude(res.eq.get(id)!)].toLowerCase()}`], ...MAG.map((n, i) => [String(i), n] as [string, string])]} onChange={v => { if (v === 'auto') delete mm[id]; else mm[id] = Number(v) as 0; set({ mag: mm }); }} /> : '-'}</td><td className="wrap">{s.map(w => w.zones).join('. ') || 'Not classified'}</td></tr>; })}</tbody></table></div></section>
    <section><h2>Distances</h2><p>{p.rules ? 'Values from the company rules, in metres.' : 'Typical values in metres.'} Changes here apply to this project only.</p><div className="cols">{SINGLE.map(([k, n]) => <Num key={k} label={n} unit="m" min={0.1} max={60} value={x.r[k] as number} onChange={v => rad({ [k]: v! })} />)}</div>
      <div className="scroll"><table className="grid"><thead><tr><th>Source</th>{MAG.map(n => <th key={n}>{n} release, m</th>)}</tr></thead><tbody>{TRIPLE.map(([k, n]) => <tr key={k}><th className="name">{n}</th>{(x.r[k] as number[]).map((v, i) => <td key={i}><Num bare label={`${n}, ${MAG[i].toLowerCase()}`} min={0.1} max={100} value={v} onChange={w => { const a = [...x.r[k] as number[]]; a[i] = w!; rad({ [k]: a as [number, number, number] }); }} /></td>)}</tr>)}</tbody></table></div>
      <p className="hint">Release size follows pressure and flow: moderate from 100 psi ({sig(6.9)} bar) or 100 US gpm (22.7 m³/h), high above five times that.</p>{changed && <div className="row"><button onClick={() => set({ radii: undefined })}>Drop the changes for this project</button></div>}</section>
    <section><h2>Documents</h2><div className="row"><button onClick={() => go('docs', undefined, 'HACL')}>Source schedule and equipment requirements</button><button onClick={() => go('model')}>See the zones in 3D</button></div></section>
    <p className="hint">This is a first classification for an outdoor plant with natural ventilation. The area classification team must confirm sources, distances and substance data.</p></div>;
}
