import { useState } from 'react';
import type { ItemKind, Project } from '../core/types';
import { isNode, isTank } from '../core/types';
import { CATALOG, FILTERS, filterKind, inputsOf, typeName } from '../core/catalog';
import { resolve } from '../core/resolve';
import { FLUIDS, MATERIALS, NPS, PIPE_CLASSES, npsLabel } from '../core/data';
import { patchEquipment, patchLine, patchStream, removeEquipment, removeLine, setItems } from '../core/edit';
import { applyRules } from '../core/rules';
import { sig } from '../core/calc';
import { relief } from '../core/relief';
import { pumpHydraulics } from '../core/hydraulics';
import { commit, toast } from './store';
import { Num, Pick, Text } from './fields';

export type Sel = { kind: 'eq' | 'line'; id: string } | null;
export function Inspector({ p, sel, onSelect }: { p: Project; sel: Sel; onSelect: (s: Sel) => void }) {
  if (!sel) return null;
  return <aside className="inspector" aria-label="Properties"><button className="close" onClick={() => onSelect(null)}>Close</button>{sel.kind === 'eq' ? <EqPanel key={sel.id} p={p} id={sel.id} onSelect={onSelect} /> : <LinePanel key={sel.id} p={p} id={sel.id} onSelect={onSelect} />}</aside>;
}

function EqPanel({ p, id, onSelect }: { p: Project; id: string; onSelect: (s: Sel) => void }) {
  const r = resolve(p), e = r.eq.get(id); if (!e) return null; const c = CATALOG[e.type], node = isNode(e.type);
  const set = (o: Parameters<typeof patchEquipment>[2]) => { const q = patchEquipment(p, id, o); if (q.ok) commit(q.project); else toast(q.error, true); };
  const calcs = [...e.calcs, ...pumpHydraulics(p).filter(h => h.pump.id === e.id).map(h => h.calc), ...relief(p).calcs.filter(q => q.subject === e.tag)];
  return <>
    <h2>{e.fullTag}</h2><p className="sub">{typeName(e)}</p>
    {!!e.summary.length && <dl className="facts">{e.summary.map(([a, b]) => <div key={a}><dt>{a}</dt><dd>{b}</dd></div>)}<div><dt>Design</dt><dd>{isTank(e.type) ? 'Atmospheric' : e.sides ? e.sides.map(s => `${sig(s.dp)} barg / ${s.dt} °C`).join(', ') : `${sig(e.dp)} barg / ${e.dt} °C`}</dd></div></dl>}
    <Text label="Tag" value={e.tag} onChange={v => set({ tag: v })} /><Text label="Service" value={e.service} onChange={v => set({ service: v })} />
    {!node && <Pick label="Material" value={e.material} options={MATERIALS} onChange={v => set({ material: v })} />}
    {e.type === 'tank' && <Pick label="Roof" value={String(e.dims.roof)} options={[['0', 'Fixed cone roof'], ['1', 'Fixed roof with internal floating roof'], ['2', 'External floating roof']]} onChange={v => { const q = { ...e.params }; if (v === '0') delete q.roof; else q.roof = Number(v); set({ params: q }); }} />}
    {e.type === 'filter' && <Pick label="Filter type" value={String(filterKind(e))} options={FILTERS.map((n, i) => [String(i), n] as [string, string])} onChange={v => { const q = { ...e.params }; if (v === '0') delete q.kind; else q.kind = Number(v); const r = patchEquipment(p, id, { params: q }); if (r.ok) commit(p.rulesLocked ? r.project : applyRules(r.project)); }} />}
    {!!c.inputs.length && <fieldset><legend>Sizing inputs</legend><p className="hint">Leave a field empty to use the calculated or default value.</p><div className="two">{inputsOf(e).map(([k, l, u, d]) => <Num key={k} label={l} unit={u} optional min={k === 'mixers' || k === 'turn' || k === 'relax' ? 0 : k === 'eff' || k === 'fill' || k === 'flood' ? 1 : 0.0001} max={k === 'eff' || k === 'fill' || k === 'flood' ? 100 : k === 'F' ? 1 : undefined} value={e.params[k]} placeholder={d === null ? sig(e.dims[k]) : String(d)} onChange={v => { const q = { ...e.params }; if (v === undefined) delete q[k]; else q[k] = v; set({ params: q }); }} />)}</div></fieldset>}
    {!node && !isTank(e.type) && <div className="two"><Num label="Design pressure" unit="barg" optional value={p.equipment.find(q => q.id === id)!.designP} placeholder={sig(e.dp)} onChange={v => set({ designP: v })} /><Num label="Design temperature" unit="°C" optional value={p.equipment.find(q => q.id === id)!.designT} placeholder={String(e.dt)} onChange={v => set({ designT: v })} /></div>}
    {e.type === 'pump' && <label className="check"><input type="checkbox" checked={!!e.spared} onChange={v => set({ spared: v.target.checked })} />Standby unit (A/B)</label>}
    <fieldset><legend>Plant position</legend><div className="two"><Num label="East" unit="m" value={e.e} onChange={v => set({ e: v })} /><Num label="North" unit="m" value={e.n} onChange={v => set({ n: v })} /><Num label="Base elevation" unit="m" min={0} value={e.el} onChange={v => set({ el: v })} />{e.type !== 'tee' && <Pick label="Rotation" value={String(e.rot)} options={[['0', '0°'], ['90', '90°'], ['180', '180°'], ['270', '270°']]} onChange={v => set({ rot: Number(v) as 0 })} />}</div></fieldset>
    {calcs.map(q => <details key={q.id}><summary>{q.title}</summary><table className="mini"><tbody>{q.rows.map((w, i) => <tr key={i}><td>{w.label}{w.note && <em>{w.note}</em>}</td><td>{w.value} {w.unit}</td></tr>)}</tbody></table><p>{q.result}</p>{q.warn && <p className="warn">{q.warn}</p>}<p className="hint">{q.ref}</p></details>)}
    <button className="danger" onClick={() => { commit(removeEquipment(p, id)); onSelect(null); toast(`${e.tag} deleted. Undo brings it back.`); }}>Delete {e.tag}</button>
  </>;
}
const KINDS: [ItemKind, string, string][] = [['gate', 'Gate valve', 'HV'], ['globe', 'Globe valve', 'HV'], ['ball', 'Ball valve', 'HV'], ['butterfly', 'Butterfly valve', 'HV'], ['check', 'Check valve', 'CK'], ['strainer', 'Strainer', 'ST'], ['cv', 'Control valve', 'XV'], ['sdv', 'Shutdown valve', 'SDV'], ['fe', 'Flow element', 'FE'], ['blind', 'Spectacle blind', 'SB']];

function LinePanel({ p, id, onSelect }: { p: Project; id: string; onSelect: (s: Sel) => void }) {
  const l = resolve(p).line.get(id), [kind, setKind] = useState<ItemKind>('gate'), [side, setSide] = useState<'from' | 'to'>('from'), [cn, setCn] = useState(''); if (!l) return null; const s = l.stream;
  const raw = p.lines.find(q => q.id === id)!, st = (o: Parameters<typeof patchStream>[2]) => commit(patchStream(p, id, o));
  const add = () => { const pre = KINDS.find(k => k[0] === kind)![2], used = new Set(p.lines.flatMap(q => q.items.map(i => i.tag))); let n = p.area * 10 + 500; while (used.has(`${pre}-${n}`)) n++; const it = { id: `m${crypto.randomUUID().slice(0, 8)}`, kind, tag: `${pre}-${n}`, side, ...(kind === 'cv' || kind === 'sdv' ? { fail: 'FC' as const } : {}) }; commit(setItems(p, id, side === 'from' ? [...l.items.filter(i => i.side === 'from'), it, ...l.items.filter(i => i.side === 'to')] : [...l.items, it])); };
  return <>
    <h2>{l.tag}</h2><p className="sub">Stream {l.no}, {l.fromEq.tag} to {l.toEq.tag}</p>
    <dl className="facts"><div><dt>Size</dt><dd>NPS {npsLabel(l.size)}, Sch {l.sch}</dd></div><div><dt>Velocity</dt><dd>{sig(l.hyd.v)} m/s</dd></div><div><dt>Pressure drop</dt><dd>{sig(l.hyd.dp100)} bar/100 m</dd></div><div><dt>Design</dt><dd>{sig(l.dp)} barg / {l.dt} °C</dd></div></dl>
    {!l.adequate && <p className="warn">Outside the sizing criteria. Choose a larger size or split the flow.</p>}
    <Pick label="Fluid" value={l.fluid} options={FLUIDS.map(f => [f.code, `${f.code}, ${f.name}`] as [string, string])} onChange={v => commit(patchLine(p, id, { fluid: v }))} />
    <fieldset><legend>Stream</legend><Pick label="Phase" value={s.phase} options={[['L', 'Liquid'], ['V', 'Vapour'], ['M', 'Mixed']]} onChange={v => st({ phase: v, ...(v === 'V' && !s.mw ? { mw: 20, z: 0.97, mu: 0.012, rho: undefined } : v !== 'V' && !s.rho ? { rho: 1000, mu: 1 } : {}) })} />
      <div className="two"><Num label="Mass flow" unit="kg/h" min={0} value={s.flow} onChange={v => { const sum = Object.values(s.comp).reduce((a, b) => a + b, 0), k = sum && s.flow ? v! / s.flow : 1; st({ flow: v!, comp: Object.fromEntries(Object.entries(s.comp).map(([a, b]) => [a, Math.round(b * k * 1000) / 1000])) }); }} /><Num label="Temperature" unit="°C" min={-200} value={s.t} onChange={v => st({ t: v! })} /><Num label="Pressure" unit="barg" min={-1} value={s.p} onChange={v => st({ p: v! })} /><Num label="Density" unit="kg/m³" min={0.01} optional={s.phase === 'V'} value={s.rho} placeholder={sig(l.rho)} onChange={v => st({ rho: v })} /><Num label="Viscosity" unit="cP" min={0.0001} value={s.mu} onChange={v => st({ mu: v! })} />{s.phase === 'L' && <Num label="Vapour pressure" unit="bar(a)" min={0} optional value={s.pv} placeholder="Estimated" onChange={v => st({ pv: v })} />}{s.phase === 'V' && <><Num label="Molecular weight" min={1} value={s.mw} onChange={v => st({ mw: v })} /><Num label="Compressibility" min={0.1} max={2} value={s.z ?? 1} onChange={v => st({ z: v })} /></>}</div></fieldset>
    <fieldset><legend>Components, kg/h</legend>{Object.entries(s.comp).map(([k, v]) => <Num key={k} label={k} value={v} min={0} optional onChange={x => { const c = { ...s.comp }; if (x === undefined) delete c[k]; else c[k] = x; st({ comp: c }); }} />)}<div className="row"><input aria-label="New component name" placeholder="Component name" value={cn} onChange={e => setCn(e.target.value)} /><button disabled={!cn.trim() || cn.trim() in s.comp} onClick={() => { st({ comp: { ...s.comp, [cn.trim()]: 0 } }); setCn(''); }}>Add</button></div></fieldset>
    <fieldset><legend>Piping</legend><div className="two"><Pick label="Size" value={raw.nps ? String(raw.nps) : ''} options={[['', 'Calculated'], ...NPS.map(n => [String(n), `NPS ${npsLabel(n)}`] as [string, string])]} onChange={v => commit(patchLine(p, id, { nps: v ? Number(v) : undefined }))} /><Pick label="Piping class" value={raw.cls ?? ''} options={[['', `Selected: ${l.clsCode}`], ...PIPE_CLASSES.map(c => [c.code, `${c.code}, Class ${c.rating} ${c.family}`] as [string, string])]} onChange={v => commit(patchLine(p, id, { cls: v || undefined }))} /></div><Pick label="Insulation" value={l.insulation} options={[['N', 'None'], ['H', 'Heat conservation'], ['C', 'Cold'], ['P', 'Personnel protection']]} onChange={v => commit(patchLine(p, id, { insulation: v }))} /></fieldset>
    <fieldset><legend>Valves and in-line items</legend><ul className="items">{l.items.map(i => <li key={i.id}><span><b>{i.tag}</b> {KINDS.find(k => k[0] === i.kind)?.[1]}, {i.side === 'from' ? `near ${l.fromEq.tag}` : `near ${l.toEq.tag}`}</span><button aria-label={`Remove ${i.tag}`} onClick={() => commit(setItems(p, id, l.items.filter(q => q.id !== i.id)))}>Remove</button></li>)}</ul>
      <div className="row"><Pick bare label="Item type" value={kind} options={KINDS.map(k => [k[0], k[1]] as [ItemKind, string])} onChange={setKind} /><Pick bare label="Position" value={side} options={[['from', `Near ${l.fromEq.tag}`], ['to', `Near ${l.toEq.tag}`]]} onChange={setSide} /><button onClick={add}>Add</button></div>{!p.rulesLocked && <p className="hint">Changing this list turns off automatic valves and instruments. You can rebuild them on the P&amp;ID page.</p>}</fieldset>
    <button className="danger" onClick={() => { commit(removeLine(p, id)); onSelect(null); toast(`Stream ${l.no} deleted. Undo brings it back.`); }}>Delete stream {l.no}</button>
  </>;
}
