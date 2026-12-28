/** Which documents differ between two states of a project. Each one is built twice and compared. */
import type { Project } from '../core/types';
import { resolve } from '../core/resolve';
import { piping } from '../core/piping';
import { getSheet } from '../drawings';
import { getDoc } from './reports';
import { inPhase, type RegItem } from './register';

const kept = new WeakMap<Project, Map<string, string>>();
const hash = (s: string) => { let a = 0x811c9dc5, b = 0x1000193; for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); a = Math.imul(a ^ c, 0x01000193); b = Math.imul(b ^ c, 0x5bd1e995) ^ (b >>> 13); } return `${s.length}:${a >>> 0}:${b >>> 0}`; };
export function print(p: Project, key: string): string {
  let m = kept.get(p); if (!m) kept.set(p, m = new Map()); const h = m.get(key); if (h) return h;
  const s = key === 'M3D' ? JSON.stringify([resolve(p).equipment.map(e => [e.tag, e.e, e.n, e.el, e.rot, e.spared, e.dims]), [...piping(p).runs.values()].map(r => [r.line.tag, r.line.size, r.pts, r.placed.map(v => [v.item.kind, v.at])])]) : (() => { const d = getSheet(p, key); return JSON.stringify(d ? d.prims : getDoc(p, key)?.blocks ?? ''); })();
  const v = hash(s); m.set(key, v); return v;
}
export const made = (p: Project) => inPhase(p).filter(i => i.type.source !== 'external');
/** Works through the documents in small steps so the page stays usable. Returns null when stopped.
 *  One project at a time: the pipe layout is kept for the project that was asked for last. */
export async function changedDocs(a: Project, b: Project, step: (done: number, of: number) => boolean): Promise<{ list: RegItem[]; of: number } | null> {
  const was = made(a).map(i => i.key), now = made(b), of = was.length + now.length, old = new Map<string, string>(), list: RegItem[] = []; let t = performance.now(), done = 0;
  const rest = async () => { done++; if (performance.now() - t < 30) return true; if (!step(done, of)) return false; await new Promise(r => setTimeout(r)); t = performance.now(); return true; };
  for (const k of was) { old.set(k, print(a, k)); if (!await rest()) return null; }
  for (const i of now) { if (old.get(i.key) !== print(b, i.key)) list.push(i); if (!await rest()) return null; }
  return step(of, of) ? { list, of: now.length } : null;
}
