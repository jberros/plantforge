import { useMemo, useState } from 'react';
import type { Project } from '../core/types';
import { SYS, alarms, control, loops } from '../core/control';
import { architecture, controlRoom, instrumentLayout, logicDiagram, loopDiagram, operatorScreen } from '../drawings/control';
import { SheetView } from './SheetView';
import { Exports } from './Exports';
import { Stepper } from './Views';
import type { Go } from './App';

type Mode = 'ARC' | 'LOG' | 'HMI' | 'CRL' | 'INL' | 'LOOP' | 'data';
const MODES: [Mode, string][] = [['ARC', 'System'], ['LOG', 'Shutdown logic'], ['HMI', 'Operator screen'], ['CRL', 'Control room'], ['INL', 'Instrument layout'], ['LOOP', 'Loops'], ['data', 'Alarms and documents']], MAKE = { ARC: architecture, LOG: logicDiagram, HMI: operatorScreen, CRL: controlRoom, INL: instrumentLayout };
export function ControlView({ p, go }: { p: Project; go: Go }) {
  const [mode, setMode] = useState<Mode>('ARC'), all = useMemo(() => loops(p), [p]), [no, setNo] = useState(''), cur = all.find(l => l.no === no) ?? all[0], sheet = useMemo(() => mode === 'data' ? null : mode === 'LOOP' ? cur ? loopDiagram(p, cur.no) : null : MAKE[mode](p), [p, mode, cur?.no]);
  const seg = <div className="seg wrap" role="group" aria-label="Automation view">{MODES.map(([k, n]) => <button key={k} ref={b => { if (b && mode === k) b.parentElement!.scrollLeft = b.offsetLeft - b.parentElement!.offsetLeft - 60; }} aria-pressed={mode === k} onClick={() => setMode(k)}>{n}</button>)}</div>;
  if (mode === 'data') return <Data p={p} go={go} seg={seg} />; const key = mode === 'LOOP' ? `LOOP:${cur?.no}` : mode;
  return <div className="work"><div className="tools">{seg}{mode === 'LOOP' && !!all.length && <Stepper label="Loop" list={all.map(l => [l.no, `${l.no}: ${l.title}`])} value={cur!.no} onChange={setNo} />}{sheet && <Exports p={p} k={key} />}</div>{sheet ? <SheetView key={mode} sheet={sheet} label={sheet.tb.title} focus={mode === 'LOOP' ? { x: 14, y: 14, w: 220, h: 200 } : { x: 14, y: 14, w: 400, h: 300 }} /> : <p className="empty">There are no instrument loops yet. Add instruments on the P&amp;ID.</p>}</div>;
}
function Data({ p, go, seg }: { p: Project; go: Go; seg: React.ReactNode }) {
  const c = control(p), a = alarms(p), sum = (s: 'DCS' | 'SIS' | 'F&G') => Object.values(c.count[s]).reduce((x, y) => x + y, 0), DOCS: [string, string][] = [['CTL', 'Control philosophy'], ['CE', 'Cause and effect'], ['IO', 'Signal list'], ['ALM', 'Alarm and trip settings'], ['CBI', 'Junction boxes and cables'], ['OPM', 'Operating manual'], ['SUS', 'Start-up and shutdown'], ['MNT', 'Maintenance plan'], ['CHK', 'Daily log sheets']];
  return <div className="page wide firepage"><div className="row">{seg}</div><h1>Automation and operation</h1><p>Three separate systems run the plant: control, safety shutdown, and fire and gas. Settings come from the tanks, flows and design limits in the model.</p>
    <dl className="facts three">{(['DCS', 'SIS', 'F&G'] as const).map(s => <div key={s}><dt>{SYS[s].name}</dt><dd>{sum(s)} signals</dd></div>)}<div><dt>Operator desks</dt><dd>{c.desks}</dd></div><div><dt>Junction boxes</dt><dd>{c.boxes.length}</dd></div><div><dt>Alarms</dt><dd>{a.length}</dd></div></dl>
    <section><h2>Documents to run the facility</h2><div className="row">{DOCS.map(([k, n]) => <button key={k} onClick={() => go('docs', undefined, k)}>{n}</button>)}</div><p className="hint">These are first drafts with the tags and volumes of this project. The operator, the equipment makers and the safety adviser complete and approve them.</p></section>
    <section><h2>Alarms and trips</h2><div className="scroll"><table className="grid"><thead><tr><th>Tag</th><th>Service</th><th>Alarm</th><th>Setting</th><th>Priority</th><th>What the operator does</th></tr></thead><tbody>{a.map((q, i) => <tr key={i}><th className="name">{q.tag}</th><td className="wrap">{q.service}</td><td>{q.kind}</td><td>{q.set} {q.unit}</td><td>{q.pri}</td><td className="wrap">{q.act}</td></tr>)}</tbody></table></div></section></div>;
}
