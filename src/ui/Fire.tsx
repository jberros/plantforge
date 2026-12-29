import { useMemo, useState } from 'react';
import type { BuildingUse, FireKind, Hazard, Project } from '../core/types';
import { BUILDING, KIND, SPRINKLER, fire, type Fire } from '../core/fire';
import * as E from '../core/fireedit';
import { npsLabel } from '../core/data';
import { sig } from '../core/calc';
import { detectionLayout, fireLayout, foamPid, pumpStationPid, ringPid } from '../drawings/fire';
import type { Hit } from '../drawings/ir';
import { commit, toast } from './store';
import { SheetView, type SheetEditor } from './SheetView';
import { Exports } from './Exports';
import { Num, Pick, Text } from './fields';
import { Stepper } from './Views';
import type { Go } from './App';

type Mode = 'design' | 'layout' | 'detect' | 'pid';
type Pt = [number, number];
const MODES: [Mode, string][] = [['design', 'Design'], ['layout', 'Layout'], ['detect', 'Detection'], ['pid', 'P&IDs']], n0 = (x: number) => Math.round(x).toLocaleString('en-US');
const FIRE_KINDS: FireKind[] = ['hydrant', 'monitor', 'foam_monitor', 'hose_reel', 'powder', 'wheeled', 'co2'], DET_KINDS: FireKind[] = ['flame', 'gas', 'mcp', 'siren'];

export function FireView({ p, go }: { p: Project; go: Go }) {
  const [mode, setMode] = useState<Mode>('design'), seg = <div className="seg" role="group" aria-label="Fire protection view">{MODES.map(([k, n]) => <button key={k} aria-pressed={mode === k} onClick={() => setMode(k)}>{n}</button>)}</div>;
  return mode === 'design' ? <Design p={p} go={go} seg={seg} setMode={setMode} /> : mode === 'pid' ? <Pids p={p} seg={seg} /> : <Layout key={mode} p={p} det={mode === 'detect'} seg={seg} />;
}

function Design({ p, go, seg, setMode }: { p: Project; go: Go; seg: React.ReactNode; setMode: (m: Mode) => void }) {
  const x = fire(p), s = x.station, u = s.pumps, [pick, setPick] = useState(''), cur = x.scenarios.find(q => q.id === pick) ?? x.govern, top = Math.max(...x.scenarios.map(q => q.flow)), set = (o: Parameters<typeof E.setFire>[1]) => commit(E.setFire(p, o));
  const facts: [string, string][] = [['Fire water demand', `${n0(x.govern.flow)} L/min`], ['Main pumps', `${u.count} x ${n0(u.rated)} L/min at ${sig(u.p)} barg`], ['Water storage', `2 x ${n0(s.tanks[0].vol)} m³`], ['Ring main', `NPS ${npsLabel(x.ring.nps)}, ${n0(x.ring.length)} m`], ['Foam', x.foam ? x.foam.tank ? `${n0(x.foam.tank)} L at ${x.foam.pct} %` : 'At the monitors' : 'Not needed'], ['Hydrants and monitors', `${x.items.filter(i => i.kind === 'hydrant').length} and ${x.items.filter(i => i.kind === 'monitor' || i.kind === 'foam_monitor').length}`]];
  return <div className="page wide firepage"><div className="row">{seg}</div><h1>Fire protection</h1><p>{x.zones.length ? `${x.govern.name} needs the most water. The system assumes one major fire at a time.` : 'Nothing in this unit burns, so hydrants, extinguishers and building systems protect it.'}</p>
    <dl className="facts three">{facts.map(([a, b]) => <div key={a}><dt>{a}</dt><dd>{b}</dd></div>)}</dl>
    {x.issues.map((i, k) => <p key={k} className="warn">{i.subject}: {i.text}.</p>)}
    <section><h2>Design fires</h2><ul className="fires">{x.scenarios.map(q => <li key={q.id}><button aria-expanded={q === cur} onClick={() => setPick(q.id)}><span><b>{q.name}</b>{q === x.govern && <em>Sets the pumps</em>}{q === x.largest && <em>Sets the storage</em>}</span><i><b style={{ width: `${q.flow / top * 100}%` }} /></i><span>{n0(q.flow)} L/min</span></button>
      {q === cur && <table className="mini"><tbody>{q.parts.map((r, k) => <tr key={k}><td>{r.name}{r.solution ? <em>{n0(r.solution)} L/min of foam solution</em> : null}</td><td>{n0(r.water)} L/min for {r.min >= 120 ? `${sig(r.min / 60)} h` : `${r.min} min`}</td></tr>)}<tr><td>Water used{q.concentrate ? <em>and {n0(q.concentrate)} L foam concentrate</em> : null}</td><td>{n0(q.volume)} m³</td></tr></tbody></table>}</li>)}</ul></section>
    <section><h2>Settings</h2><div className="cols"><Num label="Fire water duration" unit="h" min={0.5} max={24} value={x.cfg.hours} onChange={v => set({ hours: v })} /><Pick label="Storage" value={x.cfg.storage} options={[['2x50', 'Two tanks, half each'], ['2x100', 'Two tanks, full volume each']]} onChange={v => set({ storage: v })} /><Pick label="Ring main" value={x.cfg.main} options={[['buried', 'Buried'], ['above', 'Above ground']]} onChange={v => set({ main: v })} /><Pick label="Foam concentrate" value={String(x.cfg.foamPct)} options={[['1', '1 %'], ['3', '3 %'], ['6', '6 %']]} onChange={v => set({ foamPct: Number(v) as 1 })} /><Num label="Monitor throw" unit="m" min={15} max={90} value={x.cfg.reach} onChange={v => set({ reach: v })} /></div></section>
    {!!x.hazards.length && <section><h2>Hazards and water spray</h2><p>The app reads the hazard from each stream's composition. Change it where you know better.</p><div className="scroll"><table className="grid"><thead><tr><th>Equipment</th><th>Hazard</th><th>Based on</th><th>Zone</th><th>Water spray</th><th>Flow, L/min</th></tr></thead><tbody>{x.hazards.map(h => { const id = h.eq.id, z = x.zones.find(q => q.items.includes(h)), hz = { ...p.fire?.hazard }, sp = { ...p.fire?.spray }; return <tr key={id}><th className="name"><button onClick={() => go('pfd', { kind: 'eq', id })}>{h.eq.fullTag}</button></th>
      <td><Pick bare label={`${h.eq.tag} hazard`} value={hz[id] ?? 'auto'} options={[['auto', `Automatic: ${h.auto}`], ['flammable', 'Flammable'], ['combustible', 'Combustible'], ['none', 'None']]} onChange={v => { if (v === 'auto') delete hz[id]; else hz[id] = v as Hazard; set({ hazard: hz }); }} /></td><td>{h.why}</td><td>{z?.id ?? '-'}</td>
      <td>{h.eq.type === 'tank' ? h.hazard === 'none' ? '-' : 'Shell cooling' : <label className="check"><input type="checkbox" aria-label={`Water spray on ${h.eq.tag}`} checked={h.spray} disabled={h.hazard === 'none' || !h.area} onChange={e => { if (e.target.checked === h.sprayAuto) delete sp[id]; else sp[id] = e.target.checked; set({ spray: sp }); }} />{h.spray ? `${h.nozzles} nozzles` : 'No'}</label>}</td><td className="n">{h.eq.type === 'tank' ? z?.tank ? n0(z.tank.ring) : '-' : h.spray ? n0(h.flow) : '-'}</td></tr>; })}</tbody></table></div></section>}
    <Buildings p={p} x={x} />
    <section><h2>Documents</h2><div className="row">{[['FPB', 'Design basis'], ['FPC', 'Calculations'], ['FPE', 'Equipment list and take-off'], ['FPD', 'Datasheets'], ['FGC', 'Cause and effect'], ['PFP', 'Fireproofing schedule'], ['SPEC-FIRE', 'Specification'], ['MR:FIR', 'Requisition']].map(([k, n]) => <button key={k} onClick={() => go('docs', undefined, k)}>{n}</button>)}<button onClick={() => setMode('layout')}>Open the layout</button></div></section>
    <p className="hint">This is a first design from common NFPA and API rates. A fire engineer and the local authority must approve the zones, the single-fire assumption, the rates and the layout.</p></div>;
}
const USES: BuildingUse[] = ['electrical', 'control', 'office', 'amenity', 'lab', 'firestation', 'workshop', 'warehouse', 'chemstore'];
function Buildings({ p, x }: { p: Project; x: Fire }) {
  return <section><h2>Buildings, sprinklers and gas systems</h2><div className="scroll"><table className="grid"><thead><tr><th>Building</th><th>Use</th><th>Length, m</th><th>Width, m</th><th>Height, m</th><th>Protection</th><th></th></tr></thead><tbody>{x.rooms.map(b => { const set = (o: Parameters<typeof E.patchBuilding>[2]) => commit(E.patchBuilding(p, b.id, o)), fix = b.use === 'pumphouse'; return <tr key={b.id}><th className="name">{fix ? b.name : <Text bare label={`${b.name}, name`} value={b.name} onChange={v => v.trim() && set({ name: v.trim() })} />}</th><td>{fix ? 'Pump house' : <Pick bare label={`${b.name}, use`} value={b.use as BuildingUse} options={USES.map(u => [u, BUILDING[u].name])} onChange={v => set({ use: v })} />}</td>{(['L', 'W', 'H'] as const).map(k => <td key={k}>{fix ? sig(b[k]) : <Num bare label={`${b.name}, ${k}`} min={2} max={200} value={b[k]} onChange={v => set({ [k]: v! })} />}</td>)}<td>{b.gas ? `Inert gas, ${b.gas.cylinders} cylinders` : `${b.heads} sprinklers, ${SPRINKLER[BUILDING[b.use].cls!].name.toLowerCase()}, ${n0(b.flow!)} L/min`}</td><td>{!fix && <button onClick={() => { commit(E.removeBuilding(p, b.id)); toast(`${b.name} removed. Undo brings it back.`); }}>Remove</button>}</td></tr>; })}</tbody></table></div>
    <div className="row"><select aria-label="Add a building" value="" onChange={e => { if (e.target.value) { commit(E.addBuilding(p, e.target.value as BuildingUse)); toast('Building added. Move it on the layout.'); } }}><option value="">Add a building</option>{USES.map(u => <option key={u} value={u}>{BUILDING[u].name}</option>)}</select></div></section>;
}

function Layout({ p, det, seg }: { p: Project; det: boolean; seg: React.ReactNode }) {
  const x = fire(p), sheet = useMemo(() => det ? detectionLayout(p) : fireLayout(p), [p, det]), [sel, setSel] = useState(''), [adding, setAdding] = useState<FireKind | ''>(''), [drag, setDrag] = useState<Pt | null>(null);
  const hits = sheet.hits as Extract<Hit, { k: 'fire' }>[], m = sheet.plan!, on = hits.find(h => h.id === sel), item = x.items.find(i => i.id === sel), toPlant = ([a, b]: Pt): Pt => [m.e0 + (a - m.ox) / m.k, m.n1 - (b - m.oy) / m.k], half = (id: string): number => id === 'ST' ? x.station.house.L / 2 : 0;
  const near = (pt: Pt, tol: number) => hits.map(h => ({ h, d: Math.hypot(h.x - pt[0], h.y - pt[1]) })).filter(q => q.d < Math.max(q.h.r, tol)).sort((a, b) => a.d - b.d)[0]?.h;
  const move = (id: string, e: number, n: number) => commit(id.startsWith('DV:') || id === 'FS' ? E.placeFire(p, id, e, n) : id === 'ST' ? E.placeFire(p, id, e + half(id), n) : id.startsWith('B:') ? E.patchBuilding(p, id.slice(2), { e: Math.round(e), n: Math.round(n) }) : E.moveFireItem(p, id, e, n));
  const editor: SheetEditor = {
    tap: (pt, mm) => { if (adding) { const r = E.addFireItem(p, adding, ...toPlant(pt)); commit(r.project); setSel(r.id); setAdding(''); return; } setSel(near(pt, mm * 16)?.id ?? ''); },
    grab: (pt, mm, touch) => { if (adding) return false; const h = near(pt, mm * (touch ? 18 : 6)); if (!h || touch && h.id !== sel) return false; setSel(h.id); setDrag([h.x, h.y]); return true; },
    drag: pt => setDrag(pt), drop: pt => { if (sel) move(sel, ...toPlant(pt)); setDrag(null); }, cancel: () => setDrag(null),
  };
  const c = drag ?? (on ? [on.x, on.y] as Pt : null), reach = item && (item.kind === 'hydrant' ? 60 : item.kind === 'monitor' || item.kind === 'foam_monitor' ? x.cfg.reach : item.kind === 'hose_reel' ? 30 : item.kind === 'powder' || item.kind === 'wheeled' ? 15 : 0), overlay = c && <g className="pidmarks">{!!reach && <circle cx={c[0]} cy={c[1]} r={reach * m.k} className="reach" />}<circle cx={c[0]} cy={c[1]} r={drag ? 4.5 : 5.5} className={drag ? 'ghost' : 'ring'} /></g>;
  const kinds = det ? DET_KINDS : FIRE_KINDS, pos = item ? [item.e, item.n] : on ? toPlant([on.x, on.y]).map(v => Math.round(v * 10) / 10) : null, moved = !x.auto || !!p.fire?.place;
  return <div className={`work${on ? ' editing' : ''}`}><div className="tools">{seg}
    {adding ? <button aria-pressed onClick={() => setAdding('')}>Cancel adding</button> : <select aria-label="Add to the layout" value="" onChange={e => { setSel(''); setAdding(e.target.value as FireKind); }}><option value="">Add equipment</option>{kinds.map(k => <option key={k} value={k}>{KIND[k].name}</option>)}</select>}
    <select aria-label="Select an item" value={sel} onChange={e => { setAdding(''); setSel(e.target.value); }}><option value="">Select an item</option>{[...hits].sort((a, b) => a.tag.localeCompare(b.tag, 'en', { numeric: true })).map(h => <option key={h.id} value={h.id}>{h.tag}</option>)}</select><Exports p={p} k={det ? 'FGL' : 'FPL'} />
    <p role="status">{adding ? `Tap the layout to place the ${KIND[adding].name.toLowerCase()}.` : moved ? <>Edited by hand. <button className="link" onClick={() => { commit(E.resetFireLayout(p)); setSel(''); toast('Placed again by the app. Undo restores your layout.'); }}>Place everything again</button></> : 'Tap an item to select it. Drag it to move it.'}</p></div>
    <div className="split"><SheetView sheet={sheet} label={sheet.tb.title} overlay={overlay} editor={editor} show={on && !drag ? [on.x, on.y] : undefined} focus={{ x: 170, y: 120, w: 330, h: 340 }} />
      {on && pos && <aside className="inspector" aria-label="Properties"><button className="close" onClick={() => setSel('')}>Close</button><h2>{on.tag}</h2><p className="sub">{item ? KIND[item.kind].name : on.id.startsWith('DV:') ? 'Deluge valve skid' : on.id === 'FS' ? 'Foam proportioning' : on.id === 'ST' ? 'Fire water tanks and pumps' : 'Building'}</p>
        <div className="two"><Num label="East" unit="m" value={pos[0]} onChange={v => move(on.id, v!, pos[1])} /><Num label="North" unit="m" value={pos[1]} onChange={v => move(on.id, pos[0], v!)} /></div>
        {item && (item.kind === 'monitor' || item.kind === 'foam_monitor') && <p>{item.targets.length ? `Reaches ${item.targets.join(', ')}.` : 'Reaches no flammable equipment.'}</p>}{!!reach && <p className="hint">The circle shows {reach} m.</p>}
        {on.id.startsWith('DV:') && (() => { const d = x.deluges.find(q => `DV:${q.zone.key}` === on.id); return d && <p>NPS {npsLabel(d.nps)}, {n0(d.flow)} L/min for {d.zone.id}: {d.zone.name}. {sig(d.gap)} m from the equipment.</p>; })()}
        {x.issues.filter(i => i.subject === on.tag).map((i, k) => <p key={k} className="warn">{i.text}.</p>)}
        {item && <button className="danger" onClick={() => { commit(E.removeFireItem(p, item.id)); setSel(''); toast(`${item.tag} deleted. Undo brings it back.`); }}>Delete {item.tag}</button>}</aside>}</div></div>;
}
function Pids({ p, seg }: { p: Project; seg: React.ReactNode }) {
  const [k, setK] = useState('FWP'), foam = !!fire(p).foam?.tank, list: [string, string][] = [['FWP', 'Water storage and pumps'], ['FWR', 'Ring main'], ...(foam ? [['FFP', 'Foam system'] as [string, string]] : [])], cur = list.some(q => q[0] === k) ? k : 'FWP', sheet = useMemo(() => cur === 'FWR' ? ringPid(p) : cur === 'FFP' ? foamPid(p)! : pumpStationPid(p), [p, cur]);
  return <div className="work"><div className="tools">{seg}<Stepper label="Fire P&ID" list={list} value={cur} onChange={setK} /><Exports p={p} k={cur} /></div><SheetView sheet={sheet} label={sheet.tb.title} focus={{ x: 60, y: 60, w: 380, h: 330 }} /></div>;
}
