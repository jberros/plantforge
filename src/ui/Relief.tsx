import { useState } from 'react';
import type { Project } from '../core/types';
import { contingencies, relief, type Device, type ReliefCase } from '../core/relief';
import { setRelief } from '../core/pidedit';
import { sig } from '../core/calc';
import { commit, toast } from './store';
import { Exports } from './Exports';
import { Num, Pick, Text } from './fields';

export function ReliefView({ p }: { p: Project }) {
  const r = relief(p), [key, setKey] = useState(''), cur = r.devices.find(d => d.key === key) ?? r.devices.find(d => !d.isVent) ?? r.devices[0], load = contingencies(p), top = Math.max(1, ...load.map(c => c.W));
  return <div className="page wide relief"><h1>Relief</h1><p>Every relief valve and tank vent is checked against its overpressure cases. The largest area governs the size.</p><div className="row"><Exports p={p} k="RELIEF" /></div>
    {r.missing.map((m, i) => <p key={i} className="warn">{m.subject}: {m.text}.</p>)}
    {!cur ? <p className="empty">No relief devices yet. Add a vessel, tank or compressor on the PFD.</p> : <div className="rel">
      <ul className="devs" aria-label="Relief devices">{r.devices.map(d => <li key={d.key}><button aria-current={d === cur} onClick={() => setKey(d.key)}><b>{d.tag}</b><span>{d.protects}</span><span>{!d.gov ? 'Open' : d.isVent ? `${sig(d.gov.vent!)} Nm³/h` : `${d.count > 1 ? `${d.count} × ` : ''}${d.orifice === 'Below D' ? 'NPS 3/4' : `Orifice ${d.orifice}`}`}</span></button></li>)}</ul>
      <DevicePanel key={cur.key} p={p} d={cur} /></div>}
    {!!load.length && <section><h2>Loads to the flare</h2><div className="bars flare">{load.map(c => <div key={c.name}><span>{c.name}<em>{c.valves.join(', ')}. {c.basis}.</em></span><i><b style={{ width: `${c.W / top * 100}%` }} /></i><span>{Math.round(c.W).toLocaleString('en-US')} kg/h</span></div>)}</div></section>}
    {!!r.toOthers.length && <section><h2>Gas blowby past the battery limit</h2><p>The receiving system needs these loads.</p><ul>{r.toOthers.map(g => <li key={g.valve}>{g.valve} fails open: {Math.round(g.W)} kg/h of gas from {g.from} at {sig(g.p)} barg to {g.to.toLowerCase()}</li>)}</ul></section>}
    <p className="hint">Loads use normal flows and simplified properties. Confirm the governing cases by simulation at relieving conditions before you buy a valve.</p></div>;
}
const ORDER = { sized: 0, data: 1, skip: 2, na: 3 };
function DevicePanel({ p, d }: { p: Project; d: Device }) {
  const [add, setAdd] = useState(false), cases = [...d.cases].sort((a, b) => ORDER[a.status] - ORDER[b.status] || b.area - a.area || (b.vent ?? 0) - (a.vent ?? 0));
  const facts: [string, string][] = d.isVent ? [['Capacity', d.gov ? `${sig(d.gov.vent!)} Nm³/h air` : 'Open'], ['Governed by', d.gov?.name ?? 'Open']] : [['Set pressure', `${sig(d.set)} barg`], ['Governed by', d.gov?.name ?? 'Open'], ['Required area', d.gov ? `${sig(d.area)} mm²` : 'Open'], ['Selected', d.gov ? `${d.count > 1 ? `${d.count} × ` : ''}${d.orifice}, NPS ${d.size}` : 'Open'], ['Type', d.type], ['Back pressure', `${sig(d.backPct)} % of set`]];
  return <div className="dev"><h2>{d.tag}, {d.protects}</h2><dl className="facts">{facts.map(([a, b]) => <div key={a}><dt>{a}</dt><dd>{b}</dd></div>)}</dl>
    <ul className="cases">{cases.map(c => <CaseRow key={c.key} p={p} d={d} c={c} />)}</ul>
    {!d.isVent && (add ? <AddCase p={p} d={d} done={() => setAdd(false)} /> : <button onClick={() => setAdd(true)}>Add a case from another study</button>)}</div>;
}
function CaseRow({ p, d, c }: { p: Project; d: Device; c: ReliefCase }) {
  const [ask, setAsk] = useState(false), [why, setWhy] = useState(''), inp = p.relief?.[d.key] ?? {}, gov = c === d.gov;
  const restore = () => { const s = { ...inp.skip }; delete s[c.key]; commit(setRelief(p, d.key, { skip: s })); };
  return <li className={`${c.status}${gov ? ' gov' : ''}`}><div className="top"><b>{c.name}</b><span>{c.status === 'sized' ? c.vent !== undefined ? `${sig(c.vent)} Nm³/h` : `${sig(c.W)} kg/h, ${sig(c.area)} mm²` : { na: 'Does not apply', data: 'Needs data', skip: 'Excluded' }[c.status]}</span></div>
    {gov && <p><strong>Governs</strong></p>}{c.why && <p>{c.why}{c.status === 'skip' ? '' : '.'}</p>}
    {c.status === 'sized' && <details><summary>Calculation</summary><table className="mini"><tbody>{c.rows.map((w, i) => <tr key={i}><td>{w.label}{w.note && <em>{w.note}</em>}</td><td>{w.value} {w.unit}</td></tr>)}</tbody></table>{c.note && <p className="note2">{c.note}</p>}</details>}
    {ask ? <div className="row"><input aria-label={`Reason to exclude ${c.name}`} placeholder="Reason, kept in the report" value={why} onChange={e => setWhy(e.target.value)} /><button disabled={why.trim().length < 5} onClick={() => { commit(setRelief(p, d.key, { skip: { ...inp.skip, [c.key]: why.trim() } })); setAsk(false); }}>Exclude case</button><button onClick={() => setAsk(false)}>Cancel</button></div>
      : c.manual ? <button className="link" onClick={() => { commit(setRelief(p, d.key, { manual: inp.manual!.filter(m => m.id !== c.manual) })); toast(`${c.name} removed. Undo brings it back.`); }}>Remove case</button>
      : inp.skip?.[c.key] ? <button className="link" onClick={restore}>Include again</button> : (c.status === 'sized' || c.status === 'data') && <button className="link" onClick={() => setAsk(true)}>Exclude with a reason</button>}</li>;
}
function AddCase({ p, d, done }: { p: Project; d: Device; done: () => void }) {
  const [m, set] = useState<{ name: string; phase: 'V' | 'L'; flow?: number; t?: number; mw?: number; rho?: number }>({ name: '', phase: 'V' }), ok = m.name.trim() && m.flow && m.t !== undefined && (m.phase === 'V' ? m.mw : m.rho);
  return <fieldset className="addcase"><legend>New case</legend><Text label="Name" value={m.name} onChange={v => set({ ...m, name: v })} /><div className="two"><Pick label="Phase" value={m.phase} options={[['V', 'Vapour'], ['L', 'Liquid']]} onChange={v => set({ ...m, phase: v })} /><Num label="Relief load" unit="kg/h" min={0.1} optional value={m.flow} onChange={v => set({ ...m, flow: v })} /><Num label="Relieving temperature" unit="°C" min={-200} optional value={m.t} onChange={v => set({ ...m, t: v })} />{m.phase === 'V' ? <Num label="Molecular weight" min={1} optional value={m.mw} onChange={v => set({ ...m, mw: v })} /> : <Num label="Density" unit="kg/m³" min={1} optional value={m.rho} onChange={v => set({ ...m, rho: v })} />}</div>
    <div className="row"><button className="primary" disabled={!ok} onClick={() => { const old = p.relief?.[d.key]?.manual ?? []; commit(setRelief(p, d.key, { manual: [...old, { id: crypto.randomUUID().slice(0, 8), name: m.name.trim(), phase: m.phase, flow: m.flow!, t: m.t!, mw: m.mw, rho: m.rho }] })); done(); }}>Add case</button><button onClick={done}>Cancel</button></div></fieldset>;
}
