import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import type { Project } from '../core/types';
import { piping } from '../core/piping';
import { buildModel, LAYER_NAMES, V3, type LayerName } from '../three/model';
import { Exports } from './Exports';
import type { Sel } from './Inspector';
import { Inspector } from './Inspector';
import { mover, type Mover } from './mover';
import { patchEquipment } from '../core/edit';
import { resolve } from '../core/resolve';
import { isNode } from '../core/types';
import { shift } from '../core/place';
import { changedDocs } from '../docs/changed';
import { checks, type Issue } from '../core/checks';
import type { RegItem } from '../docs/register';
import { showDoc } from './show';
import { commit, undo, useStore } from './store';
import type { Go } from './App';

type View = 'Depot' | 'Isometric' | 'Top' | 'South' | 'East';

export function Model3D({ p, sel, onSelect, go }: { p: Project; sel: Sel; onSelect: (s: Sel) => void; go: Go }) {
  const host = useRef<HTMLDivElement>(null), gl = useRef<{ r: THREE.WebGLRenderer; s: THREE.Scene; c: THREE.PerspectiveCamera; o: OrbitControls; m: THREE.Group | null; mark: THREE.Group; draw: () => void } | null>(null), move = useRef<Mover | null>(null), now = useRef(p), framed = useRef(''); now.current = p;
  const [layers, setLayers] = useState<Record<LayerName, boolean>>({ Equipment: true, Piping: true, Structure: true, Fire: true, Zones: false, Civil: true, Site: true, Apron: true }), [error, setError] = useState(''), pp = useMemo(() => piping(p), [p]), pick = useRef(onSelect); pick.current = onSelect;
  useEffect(() => {
    const el = host.current!; let r: THREE.WebGLRenderer; try { r = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: false }); } catch { setError('This browser has no WebGL, so the 3D view cannot be drawn. The GLB file can still be downloaded.'); return; }
    const s = new THREE.Scene(), dark = matchMedia('(prefers-color-scheme: dark)').matches; s.background = new THREE.Color(dark ? 0x26313a : 0xcfd8da); s.add(new THREE.HemisphereLight(0xffffff, 0x8a8f86, 1.9)); const sun = new THREE.DirectionalLight(0xffffff, 2.4); sun.position.set(-40, 80, 50); s.add(sun);
    const c = new THREE.PerspectiveCamera(42, 1, 0.3, 12000), o = new OrbitControls(c, r.domElement); o.maxPolarAngle = Math.PI / 2 - 0.02; o.enableDamping = false; const mark = new THREE.Group(); s.add(mark); r.setPixelRatio(Math.min(2, devicePixelRatio)); el.append(r.domElement); r.domElement.setAttribute('aria-label', '3D plant model. Drag to turn, scroll or pinch to zoom.');
    let q = 0; const draw = () => { cancelAnimationFrame(q); q = requestAnimationFrame(() => { move.current?.scale(); r.render(s, c); }); }; o.addEventListener('change', draw); gl.current = { r, s, c, o, m: null, mark, draw };
    const size = () => { r.setSize(el.clientWidth, el.clientHeight); c.aspect = el.clientWidth / Math.max(1, el.clientHeight); c.updateProjectionMatrix(); draw(); }, ro = new ResizeObserver(size); ro.observe(el); size();
    let at: [number, number] = [0, 0]; const dn = (e: PointerEvent) => { at = [e.clientX, e.clientY]; }, up = (e: PointerEvent) => { if (Math.hypot(e.clientX - at[0], e.clientY - at[1]) <= 5) tap(e); }, tap = (e: PointerEvent) => { if (!gl.current?.m) return; const b = r.domElement.getBoundingClientRect(), ray = new THREE.Raycaster(); ray.setFromCamera(new THREE.Vector2((e.clientX - b.left) / b.width * 2 - 1, 1 - (e.clientY - b.top) / b.height * 2), c); let h: THREE.Object3D | null = ray.intersectObjects(gl.current.m.children.filter(x => x.visible && x.name !== 'Fire' && x.name !== 'Site' && x.name !== 'Zones'), true)[0]?.object ?? null; while (h && !h.userData.kind) h = h.parent; pick.current(h ? { kind: h.userData.kind, id: h.userData.id } : null); };
    move.current = mover(gl.current, el, (id, e, n) => { const q = patchEquipment(now.current, id, { e, n }); if (q.ok) commit(q.project); }, tap);
    r.domElement.addEventListener('pointerdown', dn); r.domElement.addEventListener('pointerup', up);
    return () => { move.current?.dispose(); move.current = null; ro.disconnect(); cancelAnimationFrame(q); o.dispose(); s.traverse(x => { if (x instanceof THREE.Mesh) x.geometry.dispose(); }); r.dispose(); r.domElement.remove(); gl.current = null; };
  }, []);
  const look = (pick: View) => { const g = gl.current; if (!g?.m) return; const near = pick === 'Depot', v = near ? 'Isometric' : pick, b = new THREE.Box3(); g.m.children.filter(x => x.visible && x.name !== 'Civil' && x.name !== 'Site' && x.name !== 'Zones' && !(near && x.name === 'Apron')).forEach(x => b.expandByObject(x)); if (b.isEmpty()) b.setFromObject(g.m); const c = b.getCenter(new THREE.Vector3()), z = b.getSize(new THREE.Vector3()), t = Math.tan(g.c.fov * Math.PI / 360), k = (w: number, h: number) => Math.max(h / 2 / t, w / 2 / t / g.c.aspect), d = { Isometric: k((z.x + z.z) * 0.72, z.y + (z.x + z.z) * 0.32) * 1.18, Top: k(z.x, z.z) * 1.1 + z.y, South: k(z.x, z.y) * 1.1 + z.z / 2, East: k(z.z, z.y) * 1.1 + z.x / 2 }[v], dir = { Isometric: [-0.62, 0.55, 0.78], Top: [0, 1, 0.001], South: [0, 0.05, 1], East: [1, 0.05, 0] }[v]; const to = new THREE.Vector3(...dir as [number, number, number]).normalize(), at = (x: number) => { g.o.target.copy(c); g.c.position.copy(c).addScaledVector(to, x); g.o.update(); g.c.updateMatrixWorld(); };
    // Step back until every corner of the plant is in the picture
    const corner = [b.min, b.max].flatMap(p1 => [b.min, b.max].flatMap(p2 => [b.min, b.max].map(p3 => new THREE.Vector3(p1.x, p2.y, p3.z)))); let D = d; for (let n = 0; n < 24; n++, D *= 1.08) { at(D); if (corner.every(q => { const v = q.clone().project(g.c); return v.z < 1 && Math.abs(v.x) < 0.97 && Math.abs(v.y) < 0.97; })) break; } g.draw(); };
  /** Moves the camera close to the selected item, from the side it looks from now */
  const near = () => { const g = gl.current; if (!g?.m || !sel) return; const b = new THREE.Box3(); g.m.updateMatrixWorld(true); g.m.traverse(o => { if (o.userData.kind === sel.kind && o.userData.id === sel.id) b.expandByObject(o); }); if (b.isEmpty()) return; const c = b.getCenter(new THREE.Vector3()), r = Math.max(9, b.getSize(new THREE.Vector3()).length() * 0.85), to = g.c.position.clone().sub(g.o.target).normalize(); if (to.y < 0.35) to.setY(0.35).normalize(); g.o.target.copy(c); g.c.position.copy(c).addScaledVector(to, r / Math.tan(g.c.fov * Math.PI / 360) / Math.min(1, g.c.aspect)); g.o.update(); g.draw(); };
  useEffect(() => { const g = gl.current; if (!g) return; if (g.m) { g.s.remove(g.m); g.m.traverse(x => { if (x instanceof THREE.Mesh) x.geometry.dispose(); }); } g.m = buildModel(p); g.s.add(g.m); g.mark.clear(); for (const c of pp.clashes) { const b = new THREE.Mesh(new THREE.SphereGeometry(0.45, 16, 12), new THREE.MeshBasicMaterial({ color: 0xe0245e, transparent: true, opacity: 0.7, depthTest: false })); b.position.copy(V3(c.at)); g.mark.add(b); } if (framed.current !== p.id) { look(p.avia?.hydrant ? 'Depot' : 'Isometric'); framed.current = p.id; } g.draw(); }, [p, pp]); // eslint-disable-line
  useEffect(() => { const g = gl.current; if (!g?.m) return; for (const n of LAYER_NAMES) g.m.getObjectByName(n)!.visible = layers[n]; g.m.traverse(x => { if (x instanceof THREE.Mesh && x.userData.base) { x.material = x.userData.base; delete x.userData.base; } }); if (sel) { const hot = new THREE.MeshStandardMaterial({ color: 0xff7a00, emissive: 0x7a3300, roughness: 0.5 }); g.m.traverse(o => { if (o.userData.kind === sel.kind && o.userData.id === sel.id) o.traverse(x => { if (x instanceof THREE.Mesh) { x.userData.base = x.material; x.material = hot; } }); }); } move.current?.aim(p, sel?.kind === 'eq' ? sel.id : null); g.draw(); }, [layers, sel, p]);
  const one = sel?.kind === 'eq' ? resolve(p).eq.get(sel.id) : undefined;
  return <div className={`work${sel ? ' editing' : ''}`}>
    <div className="tools"><div className="seg" role="group" aria-label="View">{((p.avia?.hydrant ? ['Depot', 'Isometric', 'Top', 'South', 'East'] : ['Isometric', 'Top', 'South', 'East']) as View[]).map(v => <button key={v} onClick={() => look(v)}>{v === 'Isometric' && p.avia?.hydrant ? 'All' : v}</button>)}{sel && <button onClick={near}>Zoom to item</button>}</div><div className="layers">{LAYER_NAMES.filter(n => n !== 'Apron' || p.avia?.hydrant).map(n => <label key={n} className="check"><input type="checkbox" checked={layers[n]} onChange={e => setLayers({ ...layers, [n]: e.target.checked })} />{n === 'Zones' ? 'Hazardous zones' : n === 'Apron' ? 'Apron and aircraft' : n === 'Site' ? 'Roads and parking' : n}</label>)}</div><Exports p={p} k="M3D" /><p role="status" className="keep">{one && !isNode(one.type) ? `Drag ${one.tag} or its arrows to move it. ` : 'Tap an item to change or move it. '}{pp.clashes.length ? `${pp.clashes.length} clash${pp.clashes.length > 1 ? 'es' : ''}, marked in red` : 'No clashes in process piping'}</p></div>
    <div className="split"><div className="canvas3d" ref={host}>{error && <p className="empty">{error}</p>}<LastChange p={p} go={go} /></div><Inspector p={p} sel={sel} onSelect={onSelect} /></div>
  </div>;
}

/** After a change made here: what moved, undo, and which documents are now different */
function LastChange({ p, go }: { p: Project; go: Go }) {
  const { past } = useStore(), seen = useRef(p), [from, setFrom] = useState<{ a: Project; b: Project } | null>(null), [found, setFound] = useState<{ list: RegItem[]; of: number; news: Issue[] } | null>(null), [run, setRun] = useState(''), job = useRef(0), prev = past.at(-1);
  useEffect(() => { if (seen.current === p) return; const was = seen.current; seen.current = p; job.current++; setFound(null); setRun(''); setFrom(prev === was ? { a: was, b: p } : null); }, [p, prev]); useEffect(() => () => { job.current++; }, []);
  if (!from || from.b !== p) return null; const { a, b } = from, m = b.equipment.map(e => ({ e, o: a.equipment.find(q => q.id === e.id) })).find(q => q.o && (q.o.e !== q.e.e || q.o.n !== q.e.n)), what = m ? `${m.e.tag} moved ${shift(m.e.e - m.o!.e, m.e.n - m.o!.n)}` : 'Change made';
  const look = async () => { const id = ++job.current; setRun('Comparing the documents'); await new Promise(r => setTimeout(r, 30)); const r = await changedDocs(a, b, (d, n) => { if (job.current !== id) return false; setRun(`Comparing the documents, ${Math.round(d / n * 100)} %`); return true; }); if (!r || job.current !== id) return; const key = (i: Issue) => `${i.area}|${i.subject}|${i.text}`, old = new Set(checks(a).map(key)); setFound({ ...r, news: checks(b).filter(i => i.level !== 'info' && !old.has(key(i))) }); setRun(''); };
  const card = <div className={`changed${found ? ' open' : ''}`}><p><b>{what}</b></p><div className="row"><button onClick={undo}>Undo</button>{!found && <button onClick={look} disabled={!!run}>What changed</button>}<button aria-label="Close this message" onClick={() => { job.current++; setFrom(null); }}>Close</button></div>
    {run && <p role="status">{run}</p>}
    {found && <><p>{found.list.length} of {found.of} documents updated.{!found.news.length && ' No new warnings.'}</p>{!!found.news.length && <ul className="news">{found.news.slice(0, 5).map((i, k) => <li key={k} className={i.level}><b>{i.subject}</b> {i.text}</li>)}{found.news.length > 5 && <li><button className="link" onClick={() => go('checks')}>All checks</button></li>}</ul>}<ul className="hit">{found.list.map(i => <li key={i.key}><button className="link" onClick={() => showDoc(go, i)}>{i.title}</button></li>)}</ul></>}</div>;
  return found && matchMedia('(max-width: 820px)').matches ? createPortal(card, document.body) : card;
}
