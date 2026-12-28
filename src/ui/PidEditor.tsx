import { useMemo, useState } from 'react';
import type { InstLoc, ItemKind, Project } from '../core/types';
import type { Hit } from '../drawings/ir';
import { pid, pidItems } from '../drawings/pid';
import { rebuildRules, type Result } from '../core/edit';
import * as E from '../core/pidedit';
import { pidKey } from '../docs/register';
import { commit, toast } from './store';
import { SheetView, type SheetEditor } from './SheetView';
import { Exports } from './Exports';
import { Num, Pick, Text } from './fields';
import { controlValves, flowState } from '../core/cv';
import { NPS, npsLabel } from '../core/data';
import { sig } from '../core/calc';
import { Empty, Stepper } from './Views';
import type { Go } from './App';

type Pt = [number, number];
type Placing = { kind: 'item'; item: ItemKind } | { kind: 'inst'; preset: E.Preset } | null;
export const KIND_NAMES: [ItemKind, string][] = [['gate', 'Gate valve'], ['globe', 'Globe valve'], ['ball', 'Ball valve'], ['butterfly', 'Butterfly valve'], ['check', 'Check valve'], ['strainer', 'Strainer'], ['cv', 'Control valve'], ['sdv', 'Shutdown valve'], ['fe', 'Flow element'], ['blind', 'Spectacle blind']];
const FAIL: [string, string][] = [['FC', 'Closed'], ['FO', 'Open'], ['FL', 'In last position']], LOCS: [InstLoc, string][] = [['field', 'Field'], ['local', 'Local gauge or device'], ['dcs', 'Control system'], ['sis', 'Safety system']];
const near = <H extends Hit>(hits: H[], pt: Pt, tol: number): H | undefined => hits.map(h => ({ h, d: Math.hypot(h.x - pt[0], h.y - pt[1]) })).filter(q => q.d < Math.max(q.h.r, tol)).sort((a, b) => a.d - b.d)[0]?.h;

export function PidEditor({ p, go }: { p: Project; go: Go }) {
  const list = pidItems(p), [id, setId] = useState(''), cur = list.find(e => e.id === id) ?? list[0], sheet = useMemo(() => cur && pid(p, cur.id), [p, cur]), [sel, setSel] = useState(''), [placing, setPlacing] = useState<Placing>(null), [drag, setDrag] = useState<{ id: string; at: Pt; gap?: Hit } | null>(null);
  if (!cur || !sheet) return <Empty go={go} />;
  const hits = sheet.hits!, picks = hits.filter(h => h.k === 'item' || h.k === 'inst') as Extract<Hit, { k: 'item' | 'inst' }>[], gaps = hits.filter(h => h.k === 'gap'), eq = hits.find(h => h.k === 'eq')!, on = picks.find(h => h.id === sel);
  const open = (x: string) => { setId(x); setSel(''); setPlacing(null); };
  const targets = !placing ? [] : placing.kind === 'item' || placing.preset.on === 'line' ? gaps : placing.preset.on === 'eq' ? [eq] : [...gaps, eq];
  const place = (h: Hit | undefined) => {
    if (!placing || !h) return; const at = h.k === 'gap' ? { line: h.line, side: h.side, ...(h.before && { before: h.before }) } : null;
    const r = placing.kind === 'item' ? at && E.insertItem(p, placing.item, at) : E.addInstrument(p, placing.preset, at ?? { eq: cur.id }); if (!r) return; commit(r.project); setSel(r.id); setPlacing(null);
  };
  const editor: SheetEditor = {
    tap: (pt, mm) => { const tol = mm * 20; if (placing) return place(near(targets, pt, tol * 1.5)); const h = near(picks, pt, tol); if (h) return setSel(h.id); const l = near(hits.filter(q => q.k === 'link'), pt, 0); if (l && Math.abs(l.y - pt[1]) < 7) return open((l as { id: string }).id); setSel(''); },
    grab: (pt, mm, touch) => { if (placing) return false; const h = near(picks, pt, mm * (touch ? 20 : 8)); if (!h || touch && h.id !== sel || h.k === 'inst' && p.instruments.find(i => i.id === h.id)?.on.kind !== 'line') return false; setDrag({ id: h.id, at: [h.x, h.y] }); return true; },
    drag: (pt, mm) => setDrag(d => d && { ...d, at: pt, gap: near(gaps, pt, Math.max(16, mm * 30)) }),
    drop: (pt, mm) => { const g = near(gaps, pt, Math.max(16, mm * 30)), d = drag; setDrag(null); if (!d || !g || g.k !== 'gap') return; const at = { line: g.line, side: g.side, ...(g.before && { before: g.before }) }, h = picks.find(q => q.id === d.id)!; setSel(d.id); if (h.k === 'item') commit(E.moveItem(p, d.id, at)); else { const i = p.instruments.find(q => q.id === d.id)!; if (p.lines.some(l => l.items.some(q => q.kind === 'fe' && q.loop === i.loop))) toast('Move the flow element; its transmitter follows.', true); else commit(E.placeInstrument(p, i.loop, at)); } },
    cancel: () => setDrag(null),
  };
  const overlay = <g className="pidmarks">
    {on && !drag && <circle cx={on.x} cy={on.y} r={8.5} className="ring" />}
    {(placing ? targets : drag ? gaps : []).map((h, i) => h.k === 'eq' ? <circle key="eq" cx={h.x} cy={h.y} r={Math.max(9, h.r * 0.5)} className="spot" /> : <circle key={i} cx={h.x} cy={h.y} r={drag?.gap === h || drag?.gap && drag.gap.x === h.x && drag.gap.y === h.y ? 4 : 2.6} className={`spot${drag?.gap?.x === h.x && drag.gap.y === h.y ? ' on' : ''}`} />)}
    {drag && <circle cx={drag.at[0]} cy={drag.at[1]} r={7} className="ghost" />}
  </g>;
  const choose = (v: string) => { setSel(''); const [k, x] = v.split(':'); setPlacing(k === 'i' ? { kind: 'item', item: x as ItemKind } : { kind: 'inst', preset: E.PRESETS.find(q => q.id === x)! }); };
  return <div className={`work${on ? ' editing' : ''}`}><div className="tools"><Stepper label="P&ID sheet" list={list.map(e => [e.id, `${e.tag}, ${e.service}`])} value={cur.id} onChange={open} />
    {placing ? <button aria-pressed onClick={() => setPlacing(null)}>Cancel adding</button> : <select aria-label="Add to this sheet" value="" onChange={e => e.target.value && choose(e.target.value)}><option value="">Add valve or instrument</option><optgroup label="On a line">{KIND_NAMES.map(([k, n]) => <option key={k} value={`i:${k}`}>{n}</option>)}</optgroup><optgroup label="Instruments">{E.PRESETS.map(q => <option key={q.id} value={`p:${q.id}`}>{q.name}</option>)}</optgroup></select>}
    <select aria-label="Select an item on this sheet" value={sel} onChange={e => { setPlacing(null); setSel(e.target.value); }}><option value="">Select an item</option>{[...picks].sort((a, b) => a.tag.localeCompare(b.tag, 'en', { numeric: true })).map(h => <option key={h.id} value={h.id}>{h.tag}</option>)}</select>
    <button onClick={() => go('pfd', { kind: 'eq', id: cur.id })}>Edit {cur.tag}</button><Exports p={p} k={pidKey(cur.tag)} />
    <p role="status">{placing ? `Tap a marked place ${placing.kind === 'item' || placing.preset.on === 'line' ? 'on a line' : placing.preset.on === 'eq' ? `on ${cur.tag}` : `on a line or on ${cur.tag}`}.` : p.rulesLocked ? <>Edited by hand. <button className="link" onClick={() => { commit(rebuildRules(p)); setSel(''); toast('Rebuilt from rules. Undo restores your edits.'); }}>Rebuild from rules</button></> : 'Tap a valve or instrument to edit it. Drag it to move it.'}</p></div>
    <div className="split"><SheetView sheet={sheet} label={sheet.tb.title} overlay={overlay} editor={editor} show={on && !drag ? [on.x, on.y] : undefined} focus={{ x: 150, y: 70, w: 250, h: 260 }} />{on && <aside className="inspector" aria-label="Properties"><button className="close" onClick={() => setSel('')}>Close</button>{on.k === 'item' ? <ItemPanel key={on.id} p={p} id={on.id} clear={() => setSel('')} /> : <InstPanel key={on.id} p={p} id={on.id} clear={() => setSel('')} />}</aside>}</div></div>;
}
const apply = (r: Result) => { if (r.ok) commit(r.project); else toast(r.error, true); };

function ItemPanel({ p, id, clear }: { p: Project; id: string; clear: () => void }) {
  const f = E.findItem(p, id); if (!f) return null; const { item: i, line: l } = f, by = p.instruments.filter(q => q.acts === i.tag), eq = (x: string) => p.equipment.find(e => e.id === x)?.tag;
  return <><h2>{i.tag}</h2><p className="sub">{KIND_NAMES.find(k => k[0] === i.kind)![1]}, stream {l.no}, {eq(l.from.eq)} to {eq(l.to.eq)}</p>
    <Text label="Tag" value={i.tag} onChange={v => apply(E.patchItem(p, id, { tag: v }))} /><Pick label="Type" value={i.kind} options={KIND_NAMES} onChange={v => apply(E.patchItem(p, id, { kind: v }))} />
    {(i.kind === 'cv' || i.kind === 'sdv') && <Pick label="On loss of air or signal" value={i.fail ?? 'FC'} options={FAIL} onChange={v => apply(E.patchItem(p, id, { fail: v as 'FC' }))} />}
    {i.kind === 'cv' && <ValveFacts p={p} id={id} />}
    {i.kind === 'cv' && <p className={by.length ? '' : 'warn'}>{by.length ? `Driven by ${by.map(q => `${q.fn}-${q.loop}`).join(', ')}.` : 'No controller drives this valve. Select a controller and set its final element.'}</p>}
    <div className="row"><button onClick={() => commit(E.shiftItem(p, id, -1))}>Move upstream</button><button onClick={() => commit(E.shiftItem(p, id, 1))}>Move downstream</button></div>
    <button className="danger" onClick={() => { commit(E.removeItem(p, id)); clear(); toast(`${i.tag} deleted. Undo brings it back.`); }}>Delete {i.tag}</button></>;
}
function ValveFacts({ p, id }: { p: Project; id: string }) {
  const v = controlValves(p).find(q => q.item.id === id); if (!v) return null; const { min, norm, max } = v.points, set = (o: { body?: number; rated?: number }) => apply(E.patchItem(p, id, o));
  return <><dl className="facts"><div><dt>Selected</dt><dd>NPS {npsLabel(v.pick.body)}, Cv {sig(v.pick.rated)}</dd></div><div><dt>Travel, low / normal / high</dt><dd>{[min, norm, max].map(q => Math.round(q.travel)).join(' / ')} %</dd></div><div><dt>Pressure drop, normal</dt><dd>{sig(norm.dp)} bar{v.sys.assumed ? ', assumed' : ''}</dd></div><div><dt>Flow</dt><dd>{flowState(max, v.line.stream.phase)}</dd></div></dl>
    {v.warn && <p className="warn">{v.warn}</p>}{v.info && <p>{v.info}</p>}
    <div className="two"><Pick label="Body size" value={v.item.body ? String(v.item.body) : ''} options={[['', 'Calculated'], ...NPS.filter(n => n <= v.line.size && n >= 1).map(n => [String(n), `NPS ${npsLabel(n)}`] as [string, string])]} onChange={x => set({ body: x ? Number(x) : undefined })} /><Num label="Rated Cv" min={0.01} max={9000} optional value={v.item.rated} placeholder={sig(v.pick.rated)} onChange={x => set({ rated: x })} /></div>
    <details><summary>Calculation</summary><table className="mini"><tbody>{v.calc.rows.map((w, k) => <tr key={k}><td>{w.label}{w.note && <em>{w.note}</em>}</td><td>{w.value} {w.unit}</td></tr>)}</tbody></table><p className="hint">{v.calc.ref}</p></details></>;
}
function InstPanel({ p, id, clear }: { p: Project; id: string; clear: () => void }) {
  const i = p.instruments.find(q => q.id === id); if (!i) return null; const mates = p.instruments.filter(q => q.loop === i.loop), tag = `${i.fn}-${i.loop}`, finals = [...p.lines.flatMap(l => l.items.filter(q => q.kind === 'cv').map(q => q.tag)), ...p.equipment.filter(e => ['compressor', 'aircooler', 'pump'].includes(e.type)).map(e => `SC-${e.tag}`)].sort(), ctl = /C$/.test(i.fn);
  return <><h2>{tag}</h2><p className="sub">{i.service}</p>
    <div className="two"><Text label="Function letters" value={i.fn} onChange={v => apply(E.patchInstrument(p, id, { fn: v }))} /><Text label="Loop number" value={i.loop} onChange={v => apply(E.renameLoop(p, i.loop, v))} /></div>
    <Pick label="Location" value={i.loc} options={LOCS} onChange={v => apply(E.patchInstrument(p, id, { loc: v }))} /><Text label="Service" value={i.service} onChange={v => apply(E.patchInstrument(p, id, { service: v }))} />
    {(ctl || i.acts) && <Pick label="Final element" value={i.acts ?? ''} options={[['', 'Not set'], ...(i.acts && !finals.includes(i.acts) ? [[i.acts, i.acts] as [string, string]] : []), ...finals.map(t => [t, t.startsWith('SC-') ? `${t.slice(3)} speed` : t] as [string, string])]} onChange={v => apply(E.patchInstrument(p, id, { acts: v || undefined }))} />}
    {mates.length > 1 && <p>Loop {i.loop}: {mates.map(q => `${q.fn}-${q.loop}`).join(', ')}</p>}
    <button className="danger" onClick={() => { commit(E.removeInstruments(p, [id])); clear(); toast(`${tag} deleted. Undo brings it back.`); }}>Delete {tag}</button>
    {mates.length > 1 && <button className="danger" onClick={() => { commit(E.removeInstruments(p, mates.map(q => q.id))); clear(); toast(`Loop ${i.loop} deleted. Undo brings it back.`); }}>Delete loop {i.loop}</button>}</>;
}
