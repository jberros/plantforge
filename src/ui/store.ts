import { useSyncExternalStore } from 'react';
import type { Project } from '../core/types';
import { oilGas } from '../core/templates';
import { parseProject } from '../core/edit';

const KEY = 'plantforge.project.v1';
function load(): Project { try { const s = localStorage.getItem(KEY); if (s) { const r = parseProject(s); if (r.ok) return r.project; } } catch { /* storage not available */ } return oilGas(); }
interface State { project: Project; past: Project[]; future: Project[]; saved: boolean }
let state: State = { project: load(), past: [], future: [], saved: true };
const subs = new Set<() => void>(); let timer = 0;
function set(s: State) {
  state = s; subs.forEach(f => f()); clearTimeout(timer);
  timer = window.setTimeout(() => { let ok = true; try { localStorage.setItem(KEY, JSON.stringify(state.project)); } catch { ok = false; } if (ok !== state.saved) { state = { ...state, saved: ok }; subs.forEach(f => f()); } }, 300);
}
export const commit = (p: Project) => { if (p !== state.project) set({ ...state, project: p, past: [...state.past.slice(-60), state.project], future: [] }); };
export const undo = () => { const p = state.past.at(-1); if (p) set({ ...state, project: p, past: state.past.slice(0, -1), future: [state.project, ...state.future] }); };
export const redo = () => { const p = state.future[0]; if (p) set({ ...state, project: p, past: [...state.past, state.project], future: state.future.slice(1) }); };
export const useStore = () => useSyncExternalStore(f => { subs.add(f); return () => subs.delete(f); }, () => state);

// Messages
export interface Toast { id: number; text: string; bad?: boolean }
let toasts: Toast[] = []; const tsubs = new Set<() => void>(); let tid = 0;
export const toast = (text: string, bad = false) => { const id = ++tid; toasts = [...toasts.slice(-2), { id, text, bad }]; tsubs.forEach(f => f()); setTimeout(() => { toasts = toasts.filter(t => t.id !== id); tsubs.forEach(f => f()); }, bad ? 6000 : 3200); };
export const useToasts = () => useSyncExternalStore(f => { tsubs.add(f); return () => tsubs.delete(f); }, () => toasts);
