import { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import type { Project } from '../core/types';
import { piping } from '../core/piping';
import { buildModel, LAYER_NAMES, V3, type LayerName } from '../three/model';
import { Exports } from './Exports';
import type { Sel } from './Inspector';
import { Inspector } from './Inspector';

type View = 'Isometric' | 'Top' | 'South' | 'East';
export function Model3D({ p, sel, onSelect }: { p: Project; sel: Sel; onSelect: (s: Sel) => void }) {
  const host = useRef<HTMLDivElement>(null), gl = useRef<{ r: THREE.WebGLRenderer; s: THREE.Scene; c: THREE.PerspectiveCamera; o: OrbitControls; m: THREE.Group | null; mark: THREE.Group; draw: () => void } | null>(null), framed = useRef('');
  const [layers, setLayers] = useState<Record<LayerName, boolean>>({ Equipment: true, Piping: true, Structure: true, Fire: true, Civil: true }), [error, setError] = useState(''), pp = useMemo(() => piping(p), [p]), pick = useRef(onSelect); pick.current = onSelect;
  useEffect(() => {
    const el = host.current!; let r: THREE.WebGLRenderer; try { r = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: false }); } catch { setError('This browser has no WebGL, so the 3D view cannot be drawn. The GLB file can still be downloaded.'); return; }
    const s = new THREE.Scene(), dark = matchMedia('(prefers-color-scheme: dark)').matches; s.background = new THREE.Color(dark ? 0x26313a : 0xcfd8da); s.add(new THREE.HemisphereLight(0xffffff, 0x8a8f86, 1.9)); const sun = new THREE.DirectionalLight(0xffffff, 2.4); sun.position.set(-40, 80, 50); s.add(sun);
    const c = new THREE.PerspectiveCamera(42, 1, 0.1, 2000), o = new OrbitControls(c, r.domElement); o.maxPolarAngle = Math.PI / 2 - 0.02; o.enableDamping = false; const mark = new THREE.Group(); s.add(mark); r.setPixelRatio(Math.min(2, devicePixelRatio)); el.append(r.domElement); r.domElement.setAttribute('aria-label', '3D plant model. Drag to turn, scroll or pinch to zoom.');
    let q = 0; const draw = () => { cancelAnimationFrame(q); q = requestAnimationFrame(() => r.render(s, c)); }; o.addEventListener('change', draw); gl.current = { r, s, c, o, m: null, mark, draw };
    const size = () => { r.setSize(el.clientWidth, el.clientHeight); c.aspect = el.clientWidth / Math.max(1, el.clientHeight); c.updateProjectionMatrix(); draw(); }, ro = new ResizeObserver(size); ro.observe(el); size();
    let at: [number, number] = [0, 0]; const dn = (e: PointerEvent) => { at = [e.clientX, e.clientY]; }, up = (e: PointerEvent) => { if (Math.hypot(e.clientX - at[0], e.clientY - at[1]) > 5 || !gl.current?.m) return; const b = r.domElement.getBoundingClientRect(), ray = new THREE.Raycaster(); ray.setFromCamera(new THREE.Vector2((e.clientX - b.left) / b.width * 2 - 1, 1 - (e.clientY - b.top) / b.height * 2), c); let h: THREE.Object3D | null = ray.intersectObjects(gl.current.m.children.filter(x => x.visible && x.name !== 'Fire'), true)[0]?.object ?? null; while (h && !h.userData.kind) h = h.parent; pick.current(h ? { kind: h.userData.kind, id: h.userData.id } : null); };
    r.domElement.addEventListener('pointerdown', dn); r.domElement.addEventListener('pointerup', up);
    return () => { ro.disconnect(); cancelAnimationFrame(q); o.dispose(); s.traverse(x => { if (x instanceof THREE.Mesh) x.geometry.dispose(); }); r.dispose(); r.domElement.remove(); gl.current = null; };
  }, []);
  const look = (v: View) => { const g = gl.current; if (!g?.m) return; const b = new THREE.Box3(); g.m.children.filter(x => x.name !== 'Civil').forEach(x => b.expandByObject(x)); if (b.isEmpty()) b.setFromObject(g.m); const c = b.getCenter(new THREE.Vector3()), z = b.getSize(new THREE.Vector3()), t = Math.tan(g.c.fov * Math.PI / 360), k = (w: number, h: number) => Math.max(h / 2 / t, w / 2 / t / g.c.aspect), d = { Isometric: k((z.x + z.z) * 0.72, z.y + (z.x + z.z) * 0.32) * 1.18, Top: k(z.x, z.z) * 1.1 + z.y, South: k(z.x, z.y) * 1.1 + z.z / 2, East: k(z.z, z.y) * 1.1 + z.x / 2 }[v], dir = { Isometric: [-0.62, 0.55, 0.78], Top: [0, 1, 0.001], South: [0, 0.05, 1], East: [1, 0.05, 0] }[v]; g.o.target.copy(c); g.c.position.copy(c).addScaledVector(new THREE.Vector3(...dir as [number, number, number]).normalize(), d); g.o.update(); g.draw(); };
  useEffect(() => { const g = gl.current; if (!g) return; if (g.m) { g.s.remove(g.m); g.m.traverse(x => { if (x instanceof THREE.Mesh) x.geometry.dispose(); }); } g.m = buildModel(p); g.s.add(g.m); g.mark.clear(); for (const c of pp.clashes) { const b = new THREE.Mesh(new THREE.SphereGeometry(0.45, 16, 12), new THREE.MeshBasicMaterial({ color: 0xe0245e, transparent: true, opacity: 0.7, depthTest: false })); b.position.copy(V3(c.at)); g.mark.add(b); } if (framed.current !== p.id) { look('Isometric'); framed.current = p.id; } g.draw(); }, [p, pp]); // eslint-disable-line
  useEffect(() => { const g = gl.current; if (!g?.m) return; for (const n of LAYER_NAMES) g.m.getObjectByName(n)!.visible = layers[n]; g.m.traverse(x => { if (x instanceof THREE.Mesh && x.userData.base) { x.material = x.userData.base; delete x.userData.base; } }); if (sel) { const hot = new THREE.MeshStandardMaterial({ color: 0xff7a00, emissive: 0x7a3300, roughness: 0.5 }); g.m.traverse(o => { if (o.userData.kind === sel.kind && o.userData.id === sel.id) o.traverse(x => { if (x instanceof THREE.Mesh) { x.userData.base = x.material; x.material = hot; } }); }); } g.draw(); }, [layers, sel, p]);
  return <div className="work">
    <div className="tools"><div className="seg" role="group" aria-label="View">{(['Isometric', 'Top', 'South', 'East'] as View[]).map(v => <button key={v} onClick={() => look(v)}>{v}</button>)}</div><div className="layers">{LAYER_NAMES.map(n => <label key={n} className="check"><input type="checkbox" checked={layers[n]} onChange={e => setLayers({ ...layers, [n]: e.target.checked })} />{n}</label>)}</div><Exports p={p} k="M3D" /><p role="status">{pp.clashes.length ? `${pp.clashes.length} clash${pp.clashes.length > 1 ? 'es' : ''}, marked in red` : 'No clashes in process piping'}</p></div>
    <div className="split"><div className="canvas3d" ref={host}>{error && <p className="empty">{error}</p>}</div><Inspector p={p} sel={sel} onSelect={onSelect} /></div>
  </div>;
}
