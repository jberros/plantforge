/** Edits to bunds and the property line. Each returns a new project. */
import type { BundConfig, FarmConfig, Project } from './types';
import { patchProject } from './edit';
import { bunds, type Bund } from './tankfarm';

export const setFarm = (p: Project, o: Partial<FarmConfig>) => patchProject(p, { farm: { ...p.farm, ...o } });
const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const freeId = (l: BundConfig[]) => { let k = l.length + 1; while (l.some(b => b.id === `B${k}`)) k++; return `B${k}`; };
/** The stored entry for a bund; made from the automatic one on the first change */
function own(p: Project, b: Bund): { list: BundConfig[]; id: string } { const list = p.farm?.bunds ?? []; if (list.some(q => q.id === b.id)) return { list, id: b.id }; const id = freeId(list); return { list: [...list, { id, name: b.name, tanks: b.tanks.map(t => t.id) }], id }; }
export function patchBund(p: Project, id: string, o: Partial<BundConfig>): Project {
  const b = bunds(p).find(q => q.id === id); if (!b) return p; const { list, id: k } = own(p, b);
  return setFarm(p, { bunds: list.map(q => { if (q.id !== k) return q; const n = { ...q, ...o }; for (const f of ['wall', 'rect'] as const) if (n[f] === undefined) delete n[f]; return n; }) });
}
/** Put a tank in another bund, or in one of its own */
export function moveTank(p: Project, tank: string, to: string | null): Project {
  let q = p, target: string | null = null; if (to) { const b = bunds(p).find(x => x.id === to); if (!b) return p; const o = own(p, b); target = o.id; q = setFarm(p, { bunds: o.list }); }
  const from = bunds(p).find(b => b.tanks.some(t => t.id === tank)), list = (q.farm?.bunds ?? []).map(b => ({ ...b, tanks: b.tanks.filter(t => t !== tank) }));
  if (target) { const b = list.find(x => x.id === target)!; b.tanks.push(tank); } else list.push({ id: freeId(list), name: `Bund ${p.equipment.find(e => e.id === tank)?.tag ?? ''}`, tanks: [tank] });
  // Keep the tanks left behind together when the app had grouped them
  if (from && from.id.startsWith('auto:') && from.tanks.length > 2) list.push({ id: freeId(list), name: from.name, tanks: from.tanks.map(t => t.id).filter(t => t !== tank) });
  return setFarm(q, { bunds: list.filter(b => b.tanks.length) });
}
export const resetBunds = (p: Project) => setFarm(p, { bunds: undefined });

export function cleanFarm(x: unknown): FarmConfig | undefined {
  if (!x || typeof x !== 'object') return undefined; const c = x as { bunds?: unknown; property?: unknown }, o: FarmConfig = {}, box = (v: unknown): v is [number, number, number, number] => Array.isArray(v) && v.length === 4 && v.every(num) && v[2] > v[0] && v[3] > v[1];
  if (Array.isArray(c.bunds)) { const l = (c.bunds as BundConfig[]).filter(b => b && typeof b.id === 'string' && Array.isArray(b.tanks) && b.tanks.length).map(b => ({ id: b.id, name: typeof b.name === 'string' ? b.name : b.id, tanks: b.tanks.filter(t => typeof t === 'string'), ...(num(b.wall) && b.wall > 0 && { wall: b.wall }), ...(box(b.rect) && { rect: b.rect }) })); if (l.length) o.bunds = l; }
  if (box(c.property)) o.property = c.property; return Object.keys(o).length ? o : undefined;
}
