/** Projects kept in this browser, the one that is open, and its undo history. */
import { useSyncExternalStore } from 'react';
import type { Project } from '../core/types';
import { airport, tankFarm } from '../core/templates';
import { parseProject } from '../core/edit';

export interface Entry { id: string; number: string; name: string; updated: string }
interface State { project: Project; past: Project[]; future: Project[]; saved: boolean; list: Entry[] }
/** The single project kept by versions up to 0.5 */
const OLD = 'plantforge.project.v1', LIB = 'plantforge.projects.v1', key = (id: string) => `plantforge.project.${id}`;
/** Projects by id; also what is used when the browser does not store anything */
const open = new Map<string, { project: Project; past: Project[]; future: Project[] }>();
const entry = (p: Project): Entry => ({ id: p.id, number: p.number, name: p.name, updated: p.updated });
const read = (k: string): Project | null => { try { const s = localStorage.getItem(k), r = s ? parseProject(s) : null; return r?.ok ? r.project : null; } catch { return null; } };
const write = (k: string, v: string) => { try { localStorage.setItem(k, v); return true; } catch { return false; } };
const libOf = (s: State) => JSON.stringify({ current: s.project.id, list: s.list });

function start(): State {
  try {
    const l = JSON.parse(localStorage.getItem(LIB) ?? 'null') as { current: string; list: Entry[] } | null, list = Array.isArray(l?.list) ? l.list.filter(e => e && typeof e.id === 'string' && localStorage.getItem(key(e.id))) : [];
    for (const e of [...list].sort((a, b) => Number(b.id === l!.current) - Number(a.id === l!.current))) { const p = read(key(e.id)); if (p) return { project: p, past: [], future: [], saved: true, list }; }
  } catch { /* storage not available */ }
  // First visit: the project of an older version if there is one, the tank farm and the airport depot
  const old = read(OLD), seeds = [...(old ? [old] : []), ...(old?.number === 'PF-4001' ? [] : [tankFarm()]), airport()], s: State = { project: seeds.at(-1)!, past: [], future: [], saved: true, list: seeds.map(entry) };
  for (const p of seeds) open.set(p.id, { project: p, past: [], future: [] });
  if (seeds.every(p => write(key(p.id), JSON.stringify(p))) && write(LIB, libOf(s))) try { localStorage.removeItem(OLD); } catch { /* nothing to clean up */ }
  return s;
}
let state = start(), timer = 0; const subs = new Set<() => void>(), tell = () => subs.forEach(f => f());
function save() { clearTimeout(timer); timer = 0; const ok = write(key(state.project.id), JSON.stringify(state.project)) && write(LIB, libOf(state)); if (ok !== state.saved) { state = { ...state, saved: ok }; tell(); } }
function set(s: State) {
  const e = entry(s.project); state = { ...s, list: s.list.some(q => q.id === e.id) ? s.list.map(q => q.id === e.id ? e : q) : [...s.list, e] };
  open.set(e.id, { project: s.project, past: s.past, future: s.future }); tell(); clearTimeout(timer); timer = window.setTimeout(save, 300);
}
if (typeof window !== 'undefined') window.addEventListener('pagehide', () => { if (timer) save(); });
export const commit = (p: Project) => { if (p !== state.project) set({ ...state, project: p, past: [...state.past.slice(-60), state.project], future: [] }); };
export const undo = () => { const p = state.past.at(-1); if (p) set({ ...state, project: p, past: state.past.slice(0, -1), future: [state.project, ...state.future] }); };
export const redo = () => { const p = state.future[0]; if (p) set({ ...state, project: p, past: [...state.past, state.project], future: state.future.slice(1) }); };
export const useStore = () => useSyncExternalStore(f => { subs.add(f); return () => subs.delete(f); }, () => state);

/** Put a project next to the others and open it. A project that is already here comes in as a copy. */
export function addProject(p: Project): { copy: boolean } {
  if (timer) save(); const copy = state.list.some(e => e.id === p.id), q = copy || !p.id ? { ...p, id: crypto.randomUUID(), name: copy ? `${p.name} (copy)` : p.name } : p;
  set({ ...state, project: q, past: [], future: [] }); return { copy };
}
export const duplicate = () => addProject(state.project);
export function openProject(id: string): boolean {
  if (id === state.project.id) return true; if (timer) save(); const m = open.get(id), p = m?.project ?? read(key(id)); if (!p) return false;
  set({ ...state, project: p, past: m?.past ?? [], future: m?.future ?? [] }); return true;
}
/** The open project can be deleted as long as another one is left */
export function deleteProject(id: string): boolean {
  if (state.list.length < 2) return false; if (id === state.project.id) { const next = state.list.filter(e => e.id !== id).find(e => openProject(e.id)); if (!next) return false; }
  open.delete(id); try { localStorage.removeItem(key(id)); } catch { /* nothing stored */ } state = { ...state, list: state.list.filter(e => e.id !== id) }; tell(); save(); return true;
}

// Messages
export interface Toast { id: number; text: string; bad?: boolean }
let toasts: Toast[] = []; const tsubs = new Set<() => void>(); let tid = 0;
export const toast = (text: string, bad = false) => { const id = ++tid; toasts = [...toasts.slice(-2), { id, text, bad }]; tsubs.forEach(f => f()); setTimeout(() => { toasts = toasts.filter(t => t.id !== id); tsubs.forEach(f => f()); }, bad ? 6000 : 3200); };
export const useToasts = () => useSyncExternalStore(f => { tsubs.add(f); return () => tsubs.delete(f); }, () => toasts);
