/** Edits to the fire protection design. Each returns a new project. */
import type { BuildingUse, FireBuilding, FireConfig, FireItem, FireKind, Project } from './types';
import { patchProject } from './edit';
import { BUILDING, KIND, fire } from './fire';

export const setFire = (p: Project, o: Partial<FireConfig>) => patchProject(p, { fire: { ...p.fire, ...o } });
/** The first change to an item keeps the whole layout as it is, so the app stops moving things */
const frozen = (p: Project): FireItem[] => p.fire?.items ?? fire(p).items.map(({ id, kind, e, n }) => ({ id, kind, e, n }));
const r1 = (x: number) => Math.round(x * 10) / 10;
export const moveFireItem = (p: Project, id: string, e: number, n: number) => setFire(p, { items: frozen(p).map(i => i.id === id ? { ...i, e: r1(e), n: r1(n) } : i) });
export const removeFireItem = (p: Project, id: string) => setFire(p, { items: frozen(p).filter(i => i.id !== id) });
export function addFireItem(p: Project, kind: FireKind, e: number, n: number) { const items = frozen(p); let k = items.length + 1; while (items.some(i => i.id === `${kind}${k}`)) k++; return { project: setFire(p, { items: [...items, { id: `${kind}${k}`, kind, e: r1(e), n: r1(n) }] }), id: `${kind}${k}` }; }
export const resetFireLayout = (p: Project) => setFire(p, { items: undefined, place: undefined });
export const placeFire = (p: Project, key: string, e: number, n: number) => setFire(p, { place: { ...p.fire?.place, [key]: [r1(e), r1(n)] } });
const buildings = (p: Project): FireBuilding[] => p.fire?.buildings ?? fire(p).rooms.filter(r => r.use !== 'pumphouse').map(({ id, name, use, e, n, L, W, H }) => ({ id, name, use: use as BuildingUse, e, n, L, W, H }));
export const patchBuilding = (p: Project, id: string, o: Partial<FireBuilding>) => setFire(p, { buildings: buildings(p).map(b => b.id === id ? { ...b, ...o } : b) });
export const removeBuilding = (p: Project, id: string) => setFire(p, { buildings: buildings(p).filter(b => b.id !== id) });
export function addBuilding(p: Project, use: BuildingUse) { const bs = buildings(p), R = fire(p).ring.rect, size: Record<BuildingUse, [number, number, number]> = { electrical: [18, 10, 3.5], office: [20, 12, 3], workshop: [20, 12, 6], warehouse: [24, 15, 6], chemstore: [10, 8, 4], control: [24, 12, 4], amenity: [20, 12, 3.5], lab: [12, 10, 3.5], firestation: [18, 14, 6] }, [L, W, H] = size[use]; let k = bs.length + 1; while (bs.some(b => b.id === `B${k}`)) k++; let e = R.x0 + L / 2; while (bs.some(b => Math.abs(b.e - e) < (b.L + L) / 2 + 4 && b.n > R.y1)) e += 2; return setFire(p, { buildings: [...bs, { id: `B${k}`, name: BUILDING[use].name, use, e: Math.round(e), n: Math.round(R.y1 + 10 + W / 2), L, W, H }] }); }

/** Keep only what this app writes, so a damaged file cannot break the design */
export function cleanFire(x: unknown): FireConfig | undefined {
  if (!x || typeof x !== 'object') return undefined; const c = x as Record<string, unknown>, o: FireConfig = {}, num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v), rec = (v: unknown) => v && typeof v === 'object' && !Array.isArray(v) ? Object.entries(v) : [];
  if (num(c.hours) && c.hours > 0) o.hours = c.hours; if (c.foamPct === 1 || c.foamPct === 3 || c.foamPct === 6) o.foamPct = c.foamPct; if (c.main === 'buried' || c.main === 'above') o.main = c.main; if (c.storage === '2x50' || c.storage === '2x100') o.storage = c.storage; if (num(c.reach) && c.reach > 0) o.reach = c.reach;
  const hz = rec(c.hazard).filter(q => ['flammable', 'combustible', 'none'].includes(q[1])); if (hz.length) o.hazard = Object.fromEntries(hz); const sp = rec(c.spray).filter(q => typeof q[1] === 'boolean'); if (sp.length) o.spray = Object.fromEntries(sp);
  const pl = rec(c.place).filter(q => Array.isArray(q[1]) && num(q[1][0]) && num(q[1][1])); if (pl.length) o.place = Object.fromEntries(pl);
  if (Array.isArray(c.items)) o.items = c.items.filter(i => i && KIND[i.kind as FireKind] && num(i.e) && num(i.n) && typeof i.id === 'string'); if (Array.isArray(c.buildings)) o.buildings = c.buildings.filter(b => b && b.use !== 'pumphouse' && BUILDING[b.use as BuildingUse] && typeof b.id === 'string' && typeof b.name === 'string' && [b.e, b.n].every(num) && [b.L, b.W, b.H].every((v: unknown) => num(v) && v > 0));
  return Object.keys(o).length ? o : undefined;
}
