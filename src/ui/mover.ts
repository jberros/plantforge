/** Dragging the selected equipment over the ground in the 3D view, with the mouse or a finger. */
import * as THREE from 'three';
import type { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import type { Project } from '../core/types';
import { isNode } from '../core/types';
import { resolve } from '../core/resolve';
import { footprintOf } from '../core/tankfarm';
import { placeNotes, shift, tidy } from '../core/place';

export interface Scene3 { r: THREE.WebGLRenderer; s: THREE.Scene; c: THREE.PerspectiveCamera; o: OrbitControls; m: THREE.Group | null; draw: () => void }
export interface Mover { /** show the handles on this item, or on none */ aim: (p: Project, id: string | null) => void; /** keeps the handles the same size on the screen */ scale: () => void; dispose: () => void }
type Axis = 'e' | 'n' | null;

const flat = (color: number, opacity = 1) => new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthTest: false, depthWrite: false }), X = new THREE.Vector3(1, 0, 0), Z = new THREE.Vector3(0, 0, -1), UP = new THREE.Vector3(0, 1, 0);

export function mover(g: Scene3, host: HTMLElement, drop: (id: string, e: number, n: number) => void, tap: (e: PointerEvent) => void): Mover {
  let hovered = 0;
  const el = g.r.domElement, grip = new THREE.Group(), trace = new THREE.Group(), tag = document.createElement('div'), ray = new THREE.Raycaster(); tag.className = 'movetag'; tag.hidden = true; tag.setAttribute('role', 'status'); host.append(tag); grip.visible = false; grip.renderOrder = 10; g.s.add(grip, trace);
  // Four arrows on the ground: each pair moves along one direction, the middle moves freely
  const ink = { e: flat(0xd9361c), n: flat(0x1b7f3b), mid: flat(0xff7a00, 0.9) }; for (const [d, k] of [[X, 'e'], [Z, 'n']] as const) for (const s of [-1, 1]) { const v = d.clone().multiplyScalar(s), q = new THREE.Quaternion().setFromUnitVectors(UP, v), rod = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.62, 10), ink[k]), tip = new THREE.Mesh(new THREE.ConeGeometry(0.15, 0.36, 18), ink[k]), pad = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.24, 0.62, 8), flat(0, 0)); rod.position.copy(v).multiplyScalar(0.53); tip.position.copy(v).multiplyScalar(1); pad.position.copy(v).multiplyScalar(0.9); for (const m of [rod, tip, pad]) { m.quaternion.copy(q); m.renderOrder = 11; m.userData.axis = k; grip.add(m); } }
  const mid = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.06, 24), ink.mid); mid.renderOrder = 12; grip.add(mid);
  let p: Project | null = null, id: string | null = null, home = new THREE.Vector3(), reach = 1, cur: null | { ptr: number; from: THREE.Vector3; axis: Axis; line: THREE.Vector3 | null; sx: number; sy: number; on: boolean; e: number; n: number; items: { o: THREE.Object3D; at: THREE.Vector3 }[]; faded: { m: THREE.Mesh; was: THREE.Material }[] } = null;

  const clear = () => { trace.traverse(q => { if (q instanceof THREE.Mesh || q instanceof THREE.LineSegments) q.geometry.dispose(); }); trace.clear(); };
  const scale = () => { if (!grip.visible) return; const px = 2 * g.c.position.distanceTo(grip.position) * Math.tan(g.c.fov * Math.PI / 360) / Math.max(1, el.clientHeight); grip.scale.setScalar(Math.max(px * 46, Math.min(reach, px * 120))); };
  const aim = (np: Project, nid: string | null) => { if (cur) stop(false); p = np; id = nid; const q = nid ? resolve(np).eq.get(nid) : null; grip.visible = !!q && !isNode(q.type); if (!q || !grip.visible) return; const f = footprintOf({ ...q, spared: false }); reach = Math.max(f.x1 - f.x0, f.y1 - f.y0) / 2 + 1.5; home.set(q.e, q.el + 0.3, -q.n); grip.position.copy(home); };
  const cast = (e: PointerEvent) => { const b = el.getBoundingClientRect(); ray.setFromCamera(new THREE.Vector2((e.clientX - b.left) / b.width * 2 - 1, 1 - (e.clientY - b.top) / b.height * 2), g.c); return ray; };
  const onScreen = (v: THREE.Vector3) => { const q = v.clone().project(g.c); return { x: (q.x + 1) / 2 * el.clientWidth, y: (1 - q.y) / 2 * el.clientHeight, front: q.z < 1 }; };

  /** What is under the pointer: an arrow, the selected item, or nothing that can be dragged */
  const grab = (e: PointerEvent): { at: THREE.Vector3; axis: Axis } | null => {
    if (!grip.visible || !g.m) return null; scale(); grip.updateMatrixWorld(true); const c = cast(e), a = c.intersectObjects(grip.children, false).sort((u, v) => Number(v.object === mid) - Number(u.object === mid) || u.distance - v.distance)[0]; if (a) return { at: a.point.clone(), axis: a.object.userData.axis ?? null };
    let h: THREE.Object3D | null = null; const first = c.intersectObjects(g.m.children.filter(x => x.visible && x.name !== 'Fire' && x.name !== 'Zones'), true)[0]; for (h = first?.object ?? null; h && !h.userData.kind; h = h.parent); if (h?.userData.kind === 'eq' && h.userData.id === id) return { at: first.point.clone(), axis: null };
    const s = onScreen(grip.position), b = el.getBoundingClientRect(); return s.front && Math.hypot(e.clientX - b.left - s.x, e.clientY - b.top - s.y) < (e.pointerType === 'touch' ? 30 : 14) ? { at: grip.position.clone(), axis: null } : null;
  };
  /** Point on the ground plane through the grabbed point, or on a line when the view is too flat for a plane */
  const point = (e: PointerEvent): THREE.Vector3 | null => {
    const c = cast(e).ray, q = cur!; if (!q.line) { const t = (q.from.y - c.origin.y) / c.direction.y; return Number.isFinite(t) && t > 0 && t < 5 * c.origin.distanceTo(q.from) + 60 ? c.at(t, new THREE.Vector3()) : null; }
    const w = q.from.clone().sub(c.origin), b = q.line.dot(c.direction), den = 1 - b * b; if (den < 1e-4) return null; const s = (b * c.direction.dot(w) - q.line.dot(w)) / den; return Math.abs(s) < 2000 ? q.from.clone().addScaledVector(q.line, s) : null;
  };
  const begin = () => {
    const q = cur!, r = resolve(p!), eq = r.eq.get(id!)!, near = new Set(r.lines.filter(l => l.from.eq === id || l.to.eq === id).map(l => l.id)), names = new Set([`Foundation ${eq.tag}`, `Structure ${eq.tag}`]); q.on = true; host.classList.add('moving');
    g.m!.traverse(o => { if (o.userData.kind === 'eq' && o.userData.id === id || names.has(o.name)) q.items.push({ o, at: o.position.clone() }); if (o.userData.kind === 'line' && near.has(o.userData.id)) o.traverse(m => { if (m instanceof THREE.Mesh) { q.faded.push({ m, was: m.material as THREE.Material }); m.material = ghost; } }); });
  };
  const ghost = new THREE.MeshBasicMaterial({ color: 0x8a949a, transparent: true, opacity: 0.22, depthWrite: false }), amber = flat(0xd99a1c, 0.35), red = flat(0xe0245e, 0.45), dash = new THREE.LineDashedMaterial({ color: 0x15202b, dashSize: 0.8, gapSize: 0.5, depthTest: false, transparent: true }), guide = new THREE.LineBasicMaterial({ color: 0x1b4f9c, depthTest: false, transparent: true });
  const seg = (a: THREE.Vector3, b: THREE.Vector3, m: THREE.Material) => { const l = new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints([a, b]), m); l.computeLineDistances(); l.renderOrder = 9; trace.add(l); };
  const say = (rows: { t: string; c?: string }[]) => { tag.replaceChildren(...rows.map(r => { const d = document.createElement('span'); d.textContent = r.t; if (r.c) d.className = r.c; return d; })); tag.hidden = false; const s = onScreen(grip.position), w = tag.offsetWidth, h = tag.offsetHeight; tag.style.left = `${Math.max(6, Math.min(el.clientWidth - w - 6, s.x - w / 2))}px`; tag.style.top = `${s.y - h - 62 < 6 ? Math.min(el.clientHeight - h - 6, s.y + 62) : s.y - h - 62}px`; };
  const show = () => {
    const q = cur!, r = resolve(p!), eq = r.eq.get(id!)!, de = q.e - eq.e, dn = q.n - eq.n, at = tidy(p!, id!, q.e, q.n); for (const i of q.items) i.o.position.set(i.at.x + de, i.at.y, i.at.z - dn); grip.position.set(q.e, home.y, -q.n);
    const notes = placeNotes(p!, id!, q.e, q.n), f = footprintOf(eq), y = 0.12; clear();
    const w = f.x1 - f.x0 + 0.6, d = f.y1 - f.y0 + 0.6, pad = new THREE.Mesh(new THREE.PlaneGeometry(w, d), notes.some(n => n.bad) ? red : amber); pad.rotation.x = -Math.PI / 2; pad.position.set((f.x0 + f.x1) / 2 + de, y, -(f.y0 + f.y1) / 2 - dn); pad.renderOrder = 8; trace.add(pad);
    if (de || dn) seg(new THREE.Vector3(eq.e, y, -eq.n), new THREE.Vector3(q.e, y, -q.n), dash);
    const by = (t: string | null) => t ? r.equipment.find(x => x.tag === t)! : null, a = de ? by(at.inLineE) : null, b = dn ? by(at.inLineN) : null; if (a) seg(new THREE.Vector3(a.e, y, -a.n), new THREE.Vector3(q.e, y, -q.n), guide); if (b) seg(new THREE.Vector3(b.e, y, -b.n), new THREE.Vector3(q.e, y, -q.n), guide);
    say([{ t: `${eq.fullTag} at E ${q.e.toFixed(1)}, N ${q.n.toFixed(1)}`, c: 'b' }, { t: shift(de, dn) || 'Where it was' }, ...[...new Set([a?.tag, b?.tag])].filter(Boolean).slice(0, 1).map(t => ({ t: `In line with ${t}` })), ...notes.slice(0, 2).map(n => ({ t: n.text, c: n.bad ? 'bad' : 'warn' }))]); g.draw();
  };
  function stop(keep: boolean) {
    const q = cur; if (!q) return; cur = null; host.classList.remove('moving'); try { el.releasePointerCapture(q.ptr); } catch { /* already gone */ } if (!q.on) return; const eq = resolve(p!).eq.get(id!)!, moved = Math.abs(q.e - eq.e) > 0.004 || Math.abs(q.n - eq.n) > 0.004;
    if (keep && moved) { clear(); say([{ t: `${eq.fullTag} moved`, c: 'b' }, { t: 'Laying out the pipes' }]); g.draw(); const [i, e, n] = [id!, q.e, q.n]; requestAnimationFrame(() => setTimeout(() => { tag.hidden = true; drop(i, e, n); })); return; }
    for (const i of q.items) i.o.position.copy(i.at); for (const m of q.faded) m.m.material = m.was; grip.position.copy(home); clear(); tag.hidden = true; g.draw();
  }

  const down = (e: PointerEvent) => {
    if (e.target !== el) return; if (cur) { stop(false); return; } if (e.button || !e.isPrimary || !p || !id) return; const h = grab(e); if (!h) return; e.stopPropagation(); e.preventDefault(); const eq = resolve(p).eq.get(id)!, look = g.c.getWorldDirection(new THREE.Vector3());
    const side = new THREE.Vector3(1, 0, 0).applyQuaternion(g.c.quaternion).setY(0).normalize(), line = h.axis === 'e' ? X : h.axis === 'n' ? Z : Math.abs(look.y) < 0.17 ? (Math.abs(side.x) > 0.96 ? X : Math.abs(side.z) > 0.96 ? Z : side) : null;
    cur = { ptr: e.pointerId, from: h.at, axis: h.axis, line, sx: e.clientX, sy: e.clientY, on: false, e: eq.e, n: eq.n, items: [], faded: [] }; el.setPointerCapture(e.pointerId);
  };
  const move = (e: PointerEvent) => {
    if (!cur) { if (e.pointerType === 'mouse' && !e.buttons && e.target === el && e.timeStamp - hovered > 45) { hovered = e.timeStamp; host.classList.toggle('grab', !!grab(e)); } return; } if (e.pointerId !== cur.ptr) return; e.stopPropagation(); if (!cur.on) { if (Math.hypot(e.clientX - cur.sx, e.clientY - cur.sy) < 5) return; begin(); }
    const v = point(e); if (!v) return; const eq = resolve(p!).eq.get(id!)!, q = tidy(p!, id!, eq.e + v.x - cur.from.x, eq.n - (v.z - cur.from.z)), l = cur.line; if (l === X || l && Math.abs(l.z) < 1e-9) q.n = eq.n; if (l === Z || l && Math.abs(l.x) < 1e-9) q.e = eq.e; if (q.e === cur.e && q.n === cur.n && !tag.hidden) return; cur.e = q.e; cur.n = q.n; show();
  };
  const up = (e: PointerEvent) => { if (!cur || e.pointerId !== cur.ptr) return; e.stopPropagation(); const still = !cur.on; stop(true); if (still) tap(e); }, lost = (e: PointerEvent) => { if (cur && e.pointerId === cur.ptr) stop(false); };
  const esc = (e: KeyboardEvent) => { if (e.key === 'Escape' && cur) { e.preventDefault(); e.stopPropagation(); stop(false); } };
  host.addEventListener('pointerdown', down, true); host.addEventListener('pointermove', move, true); host.addEventListener('pointerup', up, true); host.addEventListener('pointercancel', lost, true); addEventListener('keydown', esc, true);
  return { aim, scale, dispose: () => { cur = null; host.removeEventListener('pointerdown', down, true); host.removeEventListener('pointermove', move, true); host.removeEventListener('pointerup', up, true); host.removeEventListener('pointercancel', lost, true); removeEventListener('keydown', esc, true); tag.remove(); clear(); } };
}
