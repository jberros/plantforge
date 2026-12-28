/** Fine tuning of one isometric: route, places of valves, material. Each edit returns a new project or a reason why it cannot be done. */
import type { BomExtra, IsoEdit, Project, Vec3 } from './types';
import { patchProject, type Result } from './edit';
import { legBom, legKey, legs, piping, tidy, type Leg } from './piping';
import { dist, unit } from './router';

export const legOf = (p: Project, key: string): Leg | undefined => [...piping(p).runs.values()].flatMap(legs).find(g => legKey(g) === key);
export function setIso(p: Project, key: string, o: Partial<IsoEdit>): Project {
  const e: IsoEdit = { ...p.iso?.[key], ...o }; if (!e.pts) delete e.pts; if (!e.at || !Object.keys(e.at).length) delete e.at; if (!e.bom?.length) delete e.bom; if (!e.extra?.length) delete e.extra; if (!e.notes) delete e.notes;
  const iso = { ...p.iso }; if (Object.keys(e).length) iso[key] = e; else delete iso[key]; return patchProject(p, { iso: Object.keys(iso).length ? iso : undefined });
}
const axis = (a: Vec3, b: Vec3) => [0, 1, 2].reduce((m, i) => Math.abs(b[i] - a[i]) > Math.abs(b[m] - a[m]) ? i : m, 0);
const mm = (v: number) => Math.round(v * 1000) / 1000, clone = (q: Vec3[]) => q.map(v => [...v] as Vec3);
const at = (q: Vec3[], s: number): Vec3 => { for (let i = 1; i < q.length; i++) { const L = dist(q[i], q[i - 1]); if (s <= L || i === q.length - 1) { const u = unit(q[i - 1], q[i]); return [0, 1, 2].map(k => q[i - 1][k] + u[k] * s) as Vec3; } s -= L; } return q[0]; };
/** Distance along the pipe of the point nearest to v */
const along = (q: Vec3[], v: Vec3): number => { let best = 0, bd = Infinity, c = 0; for (let i = 1; i < q.length; i++) { const L = dist(q[i], q[i - 1]), u = unit(q[i - 1], q[i]), t = Math.min(L, Math.max(0, [0, 1, 2].reduce((s, k) => s + (v[k] - q[i - 1][k]) * u[k], 0))), d = dist(v, [0, 1, 2].map(k => q[i - 1][k] + u[k] * t) as Vec3); if (d < bd - 1e-9) { bd = d; best = c + t; } c += L; } return best; };
const starts = (q: Vec3[]) => q.map((_, i) => q.slice(1, i + 1).reduce((s, v, j) => s + dist(v, q[j]), 0));
/** Store a new route; items placed by hand keep their place on the pipe piece they were on */
function route(p: Project, g: Leg, q: Vec3[], move: (s: number) => Vec3): Result {
  const key = legKey(g), pts = tidy(q).map(v => v.map(mm) as Vec3), old = p.iso?.[key]?.at, now = old && Object.fromEntries(Object.entries(old).map(([k, s]) => { const v = move(s), w = at(g.pts, s); return [k, mm(along(pts, [0, 1, 2].map(i => w[i] + v[i]) as Vec3))]; }));
  for (let i = 1; i < pts.length - 1; i++) { const a = unit(pts[i - 1], pts[i]), b = unit(pts[i], pts[i + 1]); if (a[0] * b[0] + a[1] * b[1] + a[2] * b[2] < -0.5) return { ok: false, error: 'The pipe would turn back on itself. Use a smaller change.' }; }
  if (pts.some(v => v[2] < g.line.od / 2000)) return { ok: false, error: 'The pipe would go below grade.' };
  return { ok: true, project: setIso(p, key, { pts, ...(now && { at: now }) }), id: key };
}
/** Type a new length for one straight piece. The rest of the pipe moves with it up to the next piece in the same direction, which takes up the difference. */
export function setLength(p: Project, key: string, seg: number, len: number): Result {
  const g = legOf(p, key); if (!g) return { ok: false, error: 'This pipe no longer exists.' }; const q = clone(g.pts), n = q.length - 1, L = dist(q[seg], q[seg + 1]), d = len - L, u = unit(q[seg], q[seg + 1]), k = axis(q[seg], q[seg + 1]); if (Math.abs(d) < 5e-4) return { ok: true, project: p }; if (len < 0.05) return { ok: false, error: 'Enter at least 50 mm.' };
  const st = starts(g.pts), same = (i: number) => axis(q[i], q[i + 1]) === k; let j = seg + 1; while (j < n && !same(j)) j++;
  const shift = [0, 1, 2].map(i => u[i] * d) as Vec3, none: Vec3 = [0, 0, 0];
  if (j < n) { for (let i = seg + 1; i <= j; i++) q[i] = q[i].map((v, c) => v + shift[c]) as Vec3; const a = unit(g.pts[j], g.pts[j + 1]), b = unit(q[j], q[j + 1]); if (dist(q[j], q[j + 1]) < 0.02 || a[k] * b[k] < 0) return { ok: false, error: `Piece ${j + 1} has to take up the difference and is too short for that.` }; return route(p, g, q, s => s > st[seg + 1] - 1e-6 && s < st[j] ? shift : none); }
  j = seg - 1; while (j >= 0 && !same(j)) j--; if (j < 0) return { ok: false, error: 'Both ends of this direction are fixed by nozzles. Move the equipment, or add an offset.' };
  const back = shift.map(v => -v) as Vec3; for (let i = j + 1; i <= seg; i++) q[i] = q[i].map((v, c) => v + back[c]) as Vec3; const a = unit(g.pts[j], g.pts[j + 1]), b = unit(q[j], q[j + 1]); if (dist(q[j], q[j + 1]) < 0.02 || a[k] * b[k] < 0) return { ok: false, error: `Piece ${j + 1} has to take up the difference and is too short for that.` }; return route(p, g, q, s => s > st[j + 1] && s < st[seg] + 1e-6 ? back : none);
}
/** Push part of a straight piece sideways. `from` and `to` are measured from the start of the piece. */
export function offset(p: Project, key: string, seg: number, from: number, to: number, ax: 0 | 1 | 2, by: number): Result {
  const g = legOf(p, key); if (!g) return { ok: false, error: 'This pipe no longer exists.' }; const q = clone(g.pts), n = q.length - 1, L = dist(q[seg], q[seg + 1]), u = unit(q[seg], q[seg + 1]);
  if (axis(q[seg], q[seg + 1]) === ax) return { ok: false, error: 'Choose a direction across the pipe.' }; if (!by) return { ok: false, error: 'Enter how far to move it.' }; if (from < 0 || to > L + 1e-6 || to - from < 0.1) return { ok: false, error: `The part to move must lie between 0 and ${Math.round(L * 1000)} mm and be at least 100 mm long.` };
  if (seg === 0 && from < 0.1 || seg === n - 1 && to > L - 0.1) return { ok: false, error: 'Leave at least 100 mm of straight pipe at a nozzle.' };
  const pt = (c: number) => [0, 1, 2].map(i => q[seg][i] + u[i] * c) as Vec3, d: Vec3 = [0, 0, 0]; d[ax] = by; const a = pt(from), b = pt(to), add = (v: Vec3) => v.map((x, i) => x + d[i]) as Vec3, st = starts(g.pts);
  return route(p, g, [...q.slice(0, seg + 1), a, add(a), add(b), b, ...q.slice(seg + 1)], s => s >= st[seg] + from && s <= st[seg] + to ? d : [0, 0, 0]);
}
/** Put the centre of a valve, or of the tee to the standby pump, at a distance from the start of its piece */
export function placeItem(p: Project, key: string, item: string, seg: number, c: number): Result {
  const g = legOf(p, key); if (!g) return { ok: false, error: 'This pipe no longer exists.' }; const s = mm(starts(g.pts)[seg] + c), q = setIso(p, key, { at: { ...p.iso?.[key]?.at, [item]: s } }), ng = legOf(q, key)!, left = ng.unplaced.filter(i => !g.unplaced.some(o => o.id === i.id)), ok = item === 'tee' ? ng.taps.some(t => t.kind === 'tee' && Math.abs(t.s - s) < 2e-3) : ng.placed.some(i => ng.keys[i.item.id] === item && Math.abs(i.s - s) < 2e-3);
  if (!ok) return { ok: false, error: 'It does not fit there. Elbows, nozzles and other valves need their own room.' }; if (left.length) return { ok: false, error: `That leaves no room for ${left.map(i => i.tag).join(', ')}.` }; return { ok: true, project: q };
}
export function freeItem(p: Project, key: string, item: string): Project { const a = { ...p.iso?.[key]?.at }; delete a[item]; return setIso(p, key, { at: a }); }
export const resetRoute = (p: Project, key: string) => setIso(p, key, { pts: undefined, at: undefined });
export const resetIso = (p: Project, key: string) => { const iso = { ...p.iso }; delete iso[key]; return patchProject(p, { iso: Object.keys(iso).length ? iso : undefined }); };

// ---------------------------------------------------------------- Bill of material
export function setQty(p: Project, key: string, row: string, qty: number | undefined, why?: string): Project {
  const e = p.iso?.[key]; if (row.startsWith('+')) return setIso(p, key, { extra: qty === undefined ? e?.extra?.filter(x => `+${x.id}` !== row) : e?.extra?.map(x => `+${x.id}` === row ? { ...x, qty, ...(why !== undefined && { why }) } : x) });
  const rest = e?.bom?.filter(b => b.k !== row) ?? [], old = e?.bom?.find(b => b.k === row), w = why ?? old?.why; return setIso(p, key, { bom: qty === undefined ? rest : [...rest, { k: row, qty, ...(w && { why: w }) }] });
}
export const addRow = (p: Project, key: string, x: Omit<BomExtra, 'id'>) => { const l = p.iso?.[key]?.extra ?? []; let n = l.length + 1; while (l.some(q => q.id === `x${n}`)) n++; return setIso(p, key, { extra: [...l, { ...x, id: `x${n}` }] }); };
export interface HandBom { key: string; line: string; item: string; size: string; desc: string; auto: number | null; qty: number; unit: string; why: string }
/** All quantities that differ from the model */
export const handBom = (p: Project): HandBom[] => [...piping(p).runs.values()].flatMap(legs).flatMap(g => legBom(p, g).filter(b => b.hand).map(b => ({ key: legKey(g), line: g.line.tag + (g.name ? ' (standby)' : ''), item: b.item, size: b.size, desc: b.desc, auto: b.auto, qty: b.qty, unit: b.unit, why: b.why ?? '' })));
/** Bill entries whose item is no longer in the model */
export const lostBom = (p: Project) => Object.entries(p.iso ?? {}).flatMap(([k, e]) => { const g = legOf(p, k); if (!g) return e.bom?.length || e.pts || e.extra?.length ? [{ line: k, item: '' }] : []; const have = new Set(legBom(p, g).map(b => b.key)); return (e.bom ?? []).filter(b => !have.has(b.k)).map(b => ({ line: g.line.tag, item: b.k.split('|')[0] })); });

export function cleanIso(x: unknown): Project['iso'] {
  if (!x || typeof x !== 'object') return undefined; const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v), str = (v: unknown): v is string => typeof v === 'string', o: Record<string, IsoEdit> = {};
  for (const [k, v] of Object.entries(x as Record<string, IsoEdit>)) { if (!v || typeof v !== 'object') continue; const e: IsoEdit = {}; if (Array.isArray(v.pts) && v.pts.length > 1 && v.pts.every(q => Array.isArray(q) && q.length === 3 && q.every(num))) e.pts = v.pts;
    if (v.at && typeof v.at === 'object') { const a = Object.entries(v.at).filter(q => num(q[1])); if (a.length) e.at = Object.fromEntries(a); } if (Array.isArray(v.bom)) { const b = v.bom.filter(q => q && str(q.k) && num(q.qty) && q.qty >= 0); if (b.length) e.bom = b; }
    if (Array.isArray(v.extra)) { const b = v.extra.filter(q => q && str(q.id) && str(q.item) && str(q.desc) && str(q.size) && str(q.unit) && num(q.qty)); if (b.length) e.extra = b; } if (str(v.notes) && v.notes) e.notes = v.notes; if (Object.keys(e).length) o[k] = e; }
  return Object.keys(o).length ? o : undefined;
}
