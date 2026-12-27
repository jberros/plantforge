import { useMemo, useRef, useState, type PointerEvent as PE } from 'react';
import type { EqType, Project } from '../core/types';
import { CATALOG } from '../core/catalog';
import { pfd, pfdRoutes } from '../drawings/pfd';
import { addEquipment, connect, moveEquipment, type End } from '../core/edit';
import { SheetView, type ViewApi } from './SheetView';
import { Inspector, type Sel } from './Inspector';
import { commit, toast } from './store';
import { Exports } from './Exports';

const TYPES = Object.values(CATALOG).map(c => [c.type, c.name] as [EqType, string]);
export function PfdEditor({ p, sel, onSelect }: { p: Project; sel: Sel; onSelect: (s: Sel) => void }) {
  const routes = useMemo(() => pfdRoutes(p), [p]), sheet = useMemo(() => pfd(p, routes), [p, routes]), api = useRef<ViewApi | null>(null);
  const [joining, setJoining] = useState(false), [start, setStart] = useState<End | null>(null), [drag, setDrag] = useState<{ id: string; dx: number; dy: number; ox: number; oy: number; moved: boolean } | null>(null);
  const tapEq = (id: string) => (e: PE) => {
    if (joining) return; if (e.pointerType === 'touch' && !(sel?.kind === 'eq' && sel.id === id)) return; // on touch, the first tap selects and the next drag moves
    e.preventDefault(); e.stopPropagation(); (e.currentTarget as Element).setPointerCapture(e.pointerId); const [x, y] = api.current!.toSheet(e); setDrag({ id, ox: x, oy: y, dx: 0, dy: 0, moved: false });
  };
  const moveEq = (e: PE) => { if (!drag) return; const [x, y] = api.current!.toSheet(e), dx = x - drag.ox, dy = y - drag.oy; setDrag({ ...drag, dx, dy, moved: drag.moved || Math.hypot(dx, dy) > 2 }); };
  const dropEq = () => { if (!drag) return; const q = p.equipment.find(x => x.id === drag.id)!; if (drag.moved) commit(moveEquipment(p, drag.id, Math.min(815, Math.max(26, Math.round(q.x + drag.dx))), Math.min(490, Math.max(48, Math.round(q.y + drag.dy))))); else onSelect({ kind: 'eq', id: drag.id }); setDrag(null); };
  const tapPort = (end: End) => { if (!start) return setStart(end); const r = connect(p, start, end); setStart(null); if (r.ok) { commit(r.project); onSelect({ kind: 'line', id: r.id! }); setJoining(false); toast('Line added. Check its flow and conditions.'); } else toast(r.error, true); };
  const add = (t: EqType) => { const [x, y] = api.current?.centre() ?? [420, 250], r = addEquipment(p, t, Math.min(790, Math.max(50, Math.round(x))), Math.min(440, Math.max(70, Math.round(y)))); if (r.ok) { commit(r.project); onSelect({ kind: 'eq', id: r.id! }); } };
  const taken = new Set(p.lines.flatMap(l => [`${l.from.eq}|${l.from.port}`, `${l.to.eq}|${l.to.port}`]));
  const overlay = <>
    {p.lines.map(l => { const r = routes.get(l.id); return r && !joining && <path key={l.id} className={`hitline${sel?.kind === 'line' && sel.id === l.id ? ' on' : ''}`} d={`M${r.map(q => q.join(' ')).join('L')}`} onClick={() => onSelect({ kind: 'line', id: l.id })} />; })}
    {p.equipment.map(e => { const c = CATALOG[e.type], w = Math.max(c.w, 10) + 4, h = Math.max(c.h, 10) + 4, d = drag?.id === e.id && drag.moved ? drag : null; return <rect key={e.id} className={`hiteq${sel?.kind === 'eq' && sel.id === e.id ? ' on' : ''}${d ? ' drag' : ''}`} x={e.x - w / 2 + (d?.dx ?? 0)} y={e.y - h / 2 + (d?.dy ?? 0)} width={w} height={h} onPointerDown={tapEq(e.id)} onPointerMove={moveEq} onPointerUp={dropEq} onPointerCancel={() => setDrag(null)} onClick={() => !joining && onSelect({ kind: 'eq', id: e.id })} />; })}
    {joining && p.equipment.flatMap(e => CATALOG[e.type].ports.filter(q => !taken.has(`${e.id}|${q.id}`)).map(q => <g key={`${e.id}|${q.id}`} className={`port${start?.eq === e.id && start.port === q.id ? ' on' : ''}`} onClick={() => tapPort({ eq: e.id, port: q.id })}><circle cx={e.x + q.x} cy={e.y + q.y} r={7.5} className="ring" /><circle cx={e.x + q.x} cy={e.y + q.y} r={3.4} /><title>{`${e.tag}, ${q.label}`}</title></g>))}
  </>;
  const xs = p.equipment.map(e => e.x), ys = p.equipment.map(e => e.y), focus = xs.length ? { x: Math.min(...xs) - 30, y: Math.min(...ys) - 90, w: Math.min(420, Math.max(...xs) - Math.min(...xs) + 60), h: Math.max(...ys) - Math.min(...ys) + 150 } : undefined;
  return <div className="work">
    <div className="tools"><select aria-label="Add equipment" value="" onChange={e => e.target.value && add(e.target.value as EqType)}><option value="">Add equipment</option>{TYPES.map(([t, n]) => <option key={t} value={t}>{n}</option>)}</select>
      <button aria-pressed={joining} onClick={() => { setJoining(!joining); setStart(null); onSelect(null); }}>{joining ? 'Cancel connecting' : 'Connect'}</button><Exports p={p} k="PFD" />
      {joining && <p role="status">{start ? 'Now pick the second port.' : 'Pick a free port to start the line.'}</p>}</div>
    <div className="split"><SheetView sheet={sheet} api={api} overlay={overlay} label={`Process flow diagram of ${p.name}`} focus={focus} /><Inspector p={p} sel={sel} onSelect={onSelect} /></div>
    {!p.equipment.length && <p className="empty">Add a battery limit and your first equipment item, then connect their ports.</p>}
  </div>;
}
