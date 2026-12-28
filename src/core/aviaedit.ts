/** Edits to the airport part of a project. Each returns a new project. */
import type { AviaConfig, HydrantConfig, Project, Stand } from './types';
import { patchProject } from './edit';
import { lineGrade } from './hazard';
import { plotExtents } from '../drawings/layout';

const tidy = <T extends object>(o: T): T => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as T;
export const setAvia = (p: Project, o: Partial<AviaConfig>) => patchProject(p, { avia: tidy({ ...p.avia, ...o }) });
export const setHydrant = (p: Project, o: Partial<HydrantConfig>) => p.avia?.hydrant ? setAvia(p, { hydrant: tidy({ ...p.avia.hydrant, ...o }) }) : p;
const stands = (p: Project, l: Stand[]) => setHydrant(p, { stands: l });
export const patchStand = (p: Project, id: string, o: Partial<Stand>) => stands(p, p.avia!.hydrant!.stands.map(s => s.id === id ? tidy({ ...s, ...o }) : s));
export function addStand(p: Project): Project { const l = p.avia!.hydrant!.stands; let k = l.length + 1; while (l.some(s => s.id === `S${k}` || s.name === String(k))) k++; return stands(p, [...l, { id: `S${k}`, name: String(k), code: l.at(-1)?.code ?? 'C' }]); }
export const removeStand = (p: Project, id: string) => stands(p, p.avia!.hydrant!.stands.filter(s => s.id !== id));
/** Swap a stand with its neighbour to the west (-1) or east (1) */
export function moveStand(p: Project, id: string, d: -1 | 1): Project { const l = [...p.avia!.hydrant!.stands], i = l.findIndex(s => s.id === id), j = i + d; if (i < 0 || j < 0 || j >= l.length) return p; [l[i], l[j]] = [l[j], l[i]]; return stands(p, l); }
/** Outgoing battery limits that could feed hydrants, jet fuel first */
export const sources = (p: Project) => p.equipment.filter(e => e.type === 'bl_out').map(e => ({ e, l: p.lines.find(l => l.to.eq === e.id) })).filter(q => q.l).sort((a, b) => Number(lineGrade(b.l!) === 'jet') - Number(lineGrade(a.l!) === 'jet')).map(q => q.e);
export function startHydrant(p: Project): Project | null { const s = sources(p)[0]; if (!s) return null; const x = plotExtents(p); return setAvia(p, { hydrant: { source: s.id, e: x.e0, n: x.n1 + 60, together: 2, stands: [1, 2, 3].map(i => ({ id: `S${i}`, name: String(i), code: 'C' })) } }); }
export const dropHydrant = (p: Project) => setAvia(p, { hydrant: undefined });
