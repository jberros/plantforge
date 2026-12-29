/** Pure edit operations on a project. Each returns a new project. */
import type { Equipment, EqType, Line, LineItem, Project, Stream, Vec3 } from './types';
import { isNode } from './types';
import { CATALOG, port, boxToWorld, localBoxes, type Box } from './catalog';
import { resolve, rhoOf, type REq } from './resolve';
import { spareOffset } from './piping';
import { relief } from './relief';
import { applyRules } from './rules';
import { cleanFire } from './fireedit';
import { cleanFarm } from './farmedit';
import { cleanAvia } from './avia';
import { cleanSite } from './site';
import { cleanInputs } from './airport';
import { cleanIso } from './isoedit';
import { cleanReviews, readPhase } from './review';
import { cleanRules } from './ruleset';
import { RADII } from './hac';

export type Result = { ok: true; project: Project; id?: string } | { ok: false; error: string };
const touch = (p: Project): Project => ({ ...p, updated: new Date().toISOString() });
/** After a change to equipment or connections, refresh rule-made valves and instruments unless they are locked */
const relink = (p: Project) => touch(settle(p.rulesLocked ? p : applyRules(p)));
export const patchProject = (p: Project, o: Partial<Project>) => touch({ ...p, ...o });

export function nextTag(p: Project, type: EqType) {
  const pre = CATALOG[type].prefix, used = new Set(p.equipment.map(e => e.tag)); let n = p.area + 1; while (used.has(`${pre}-${n}`)) n++; return `${pre}-${n}`;
}
const near = (a: Box, b: Box, g: number) => a.min[0] - g < b.max[0] && a.max[0] + g > b.min[0] && a.min[1] - g < b.max[1] && a.max[1] + g > b.min[1];
/** Envelope including the standby unit */
const footprint = (q: REq): Box[] => { if (!q.spared || isNode(q.type)) return q.boxes; const [dx, dy] = spareOffset(q); return [...q.boxes, ...q.boxes.map(b => ({ min: [b.min[0] + dx, b.min[1] + dy, b.min[2]] as Vec3, max: [b.max[0] + dx, b.max[1] + dy, b.max[2]] as Vec3 }))]; };
/** Equipment grows when flows are set. Move app-placed items that no longer clear their neighbours. */
function settle(p: Project): Project {
  for (const { id } of p.equipment.filter(e => e.autoPos && !isNode(e.type))) {
    const r = resolve(p), me = footprint(r.eq.get(id)!), k = p.rack, hw = k.width / 2;
    if (me.some(b => r.equipment.some(o => o.id !== id && footprint(o).some(x => near(b, x, 1.5))) || (b.max[1] > k.n - hw - 1 && b.min[1] < k.n + hw + 1))) p = { ...p, equipment: p.equipment.map(e => e.id === id ? { ...e, ...freeSpot(p, e) } : e) };
  }
  return p;
}
/** First plant position where the new item clears its neighbours and the pipe rack by 2 m */
function freeSpot(p: Project, eq: Equipment): Pick<Equipment, 'e' | 'n' | 'el' | 'rot'> {
  const k = p.rack, step = 0.9;
  if (eq.type === 'bl_in' || eq.type === 'bl_out') {
    const west = eq.type === 'bl_in', e = west ? k.e0 - 2 : k.e1 + 2, taken = p.equipment.filter(q => isNode(q.type) && Math.abs(q.e - e) < 1).map(q => q.n);
    let n = k.n - k.width / 2 + 0.8; while (taken.some(t => Math.abs(t - n) < step - 0.05) && n < k.n + k.width) n += step; return { e, n: Math.round(n * 100) / 100, el: k.el, rot: west ? 0 : 180 };
  }
  if (eq.type === 'tee') return { e: Math.round((k.e0 + k.e1) / 2), n: k.n, el: k.el + 1.2, rot: 0 };
  const r = resolve(p), boxes = r.equipment.filter(q => q.id !== eq.id).flatMap(q => footprint(q)), me = r.eq.get(eq.id)!;
  for (const n of [k.n + 10, k.n - 9, k.n + 20, k.n - 22, k.n + 32, k.n - 36]) for (let e = k.e0 + 5; e < k.e1 + 60; e += 2) {
    const own = footprint({ ...me, e, n, el: 0, rot: 0, boxes: localBoxes(me.type, me.dims).map(b => boxToWorld(b, { e, n, el: 0, rot: 0 })) });
    if (own.every(b => !boxes.some(o => near(b, o, 2)) && (b.min[1] > k.n + k.width / 2 + 1.5 || b.max[1] < k.n - k.width / 2 - 1.5))) return { e, n, el: 0, rot: 0 };
  }
  return { e: k.e1 + 60, n: k.n + 10, el: 0, rot: 0 };
}
export function addEquipment(p: Project, type: EqType, x: number, y: number): Result {
  const tag = nextTag(p, type); let id = tag; while (p.equipment.some(e => e.id === id)) id += '_';
  const c = CATALOG[type], eq: Equipment = { id, tag, type, service: isNode(type) ? c.name.split(',')[0] : c.name, x, y, e: 0, n: 0, el: 0, rot: 0, autoPos: true, params: {}, material: p.equipment.find(e => !isNode(e.type))?.material ?? 'Carbon steel (SA-516-70)', ...(type === 'pump' && { spared: true }) };
  const q = { ...p, equipment: [...p.equipment, eq] };
  return { ok: true, id, project: relink({ ...p, equipment: [...p.equipment, { ...eq, ...freeSpot(q, eq) }] }) };
}
export function removeEquipment(p: Project, id: string): Project {
  const lines = p.lines.filter(l => l.from.eq !== id && l.to.eq !== id), keep = new Set(lines.map(l => l.id));
  return relink({ ...p, equipment: p.equipment.filter(e => e.id !== id), lines, instruments: p.instruments.filter(i => i.on.kind === 'eq' ? i.on.id !== id : keep.has(i.on.id)) });
}
export const removeLine = (p: Project, id: string) => relink({ ...p, iso: p.iso && Object.fromEntries(Object.entries(p.iso).filter(([k]) => k.split('~')[0] !== id)), lines: p.lines.filter(l => l.id !== id), instruments: p.instruments.filter(i => !(i.on.kind === 'line' && i.on.id === id)) });
export const moveEquipment = (p: Project, id: string, x: number, y: number) => touch({ ...p, equipment: p.equipment.map(e => e.id === id ? { ...e, x, y } : e) });

export function patchEquipment(p: Project, id: string, o: Partial<Equipment>): Result {
  if (o.tag !== undefined) { const t = o.tag.trim(); if (!/^[A-Za-z0-9][\w./-]{0,19}$/.test(t)) return { ok: false, error: 'Use letters, digits and - . / for a tag, 20 characters at most.' }; if (p.equipment.some(e => e.id !== id && e.tag === t)) return { ok: false, error: `${t} is already used.` }; o = { ...o, tag: t }; }
  const old = p.equipment.find(e => e.id === id); let docs = p.docs;
  if (old && o.tag && o.tag !== old.tag) { docs = Object.fromEntries(Object.entries(docs).map(([k, v]) => [['PID', 'DS', 'HYD', 'TKG'].includes(k.split(':')[0]) && k.split(':')[1] === old.tag ? `${k.split(':')[0]}:${o.tag}` : k, v])); }
  if (['e', 'n', 'el', 'rot'].some(k => k in o)) o = { ...o, autoPos: false };
  const q = { ...p, docs, equipment: p.equipment.map(e => e.id === id ? { ...e, ...o } : e) };
  const roof = !!o.params && old?.type === 'tank' && (o.params.roof ?? 0) !== (old.params.roof ?? 0);
  if (roof && o.params!.roof) q.instruments = q.instruments.filter(i => !(i.on.id === id && (i.fn === 'PVRV' || i.fn === 'ERV')));
  return { ok: true, project: 'tag' in o || 'spared' in o || roof ? relink(q) : touch(settle(q)) };
}
export function patchLine(p: Project, id: string, o: Partial<Line>): Project { const q = { ...p, lines: p.lines.map(l => l.id === id ? { ...l, ...o } : l) }; return 'fluid' in o ? relink(q) : touch(q); }
export const patchStream = (p: Project, id: string, o: Partial<Stream>) => touch(settle({ ...p, lines: p.lines.map(l => l.id === id ? { ...l, stream: { ...l.stream, ...o } } : l) }));

export type End = { eq: string; port: string };
export function connect(p: Project, a: End, b: End): Result {
  const E = (e: End) => p.equipment.find(q => q.id === e.eq)!, io = (e: End) => port(E(e).type, e.port).io;
  if (a.eq === b.eq) return { ok: false, error: 'Pick a port on another item.' };
  for (const e of [a, b]) if (p.lines.some(l => [l.from, l.to].some(q => q.eq === e.eq && q.port === e.port))) return { ok: false, error: `${E(e).tag} ${port(E(e).type, e.port).label.toLowerCase()} already has a line.` };
  if (io(a) !== 'any' && io(a) === io(b)) return { ok: false, error: `Both ports are ${io(a) === 'in' ? 'inlets' : 'outlets'}.` };
  const [from, to] = io(a) === 'in' || io(b) === 'out' ? [b, a] : [a, b], no = Math.max(0, ...p.lines.map(l => l.no)) + 1;
  const src = p.lines.find(l => l.to.eq === from.eq), ft = E(from).type, vap = from.port === 'gas' || from.port === 'ovhd';
  let s: Stream = src ? { ...src.stream, comp: { ...src.stream.comp } } : { phase: 'L', flow: 10000, t: 30, p: 4, rho: 1000, mu: 1, comp: {} };
  if (vap && s.phase !== 'V') s = { phase: 'V', flow: s.flow * 0.1, t: s.t, p: s.p, mw: 20, z: 0.97, mu: 0.012, comp: {} };
  else if (isNode(ft) === false && s.phase === 'M' && (from.port === 'liq' || from.port === 'water')) s = { ...s, phase: 'L', rho: 850, flow: s.flow * 0.5, comp: {} };
  if (ft === 'pump') s.p = Math.round((s.p + 5) * 10) / 10;
  const fluid = src && !vap ? src.fluid : s.phase === 'V' ? 'PG' : s.phase === 'M' ? 'PM' : 'PL'; let id = `L${no}`; while (p.lines.some(l => l.id === id)) id += '_';
  return { ok: true, id, project: relink({ ...p, lines: [...p.lines, { id, no, from, to, fluid, stream: s, items: [], insulation: 'N' }] }) };
}
/** Manual edits to valves switch the rules off so that nothing is overwritten */
export const setItems = (p: Project, id: string, items: LineItem[]) => touch({ ...p, rulesLocked: true, lines: p.lines.map(l => l.id === id ? { ...l, items } : l) });
export const setInstruments = (p: Project, instruments: Project['instruments']) => touch({ ...p, rulesLocked: true, instruments });
export const rebuildRules = (p: Project) => touch(applyRules({ ...p, rulesLocked: false, lines: p.lines.map(l => ({ ...l, items: [] })), instruments: [] }));

// Stream table exchange with simulators
const BASE = ['stream', 'phase', 'flow_kgh', 'temperature_C', 'pressure_barg', 'density_kgm3', 'viscosity_cP', 'mw', 'z'];
export function streamsToCsv(p: Project): string {
  const comps = [...new Set(p.lines.flatMap(l => Object.keys(l.stream.comp)))], q = (s: string | number) => /[",]/.test(String(s)) ? `"${String(s).replace(/"/g, '""')}"` : String(s);
  return [[...BASE, ...comps], ...[...p.lines].sort((a, b) => a.no - b.no).map(l => [l.no, l.stream.phase, l.stream.flow, l.stream.t, l.stream.p, Math.round(rhoOf(l.stream) * 1000) / 1000, l.stream.mu, l.stream.mw ?? '', l.stream.z ?? '', ...comps.map(c => l.stream.comp[c] ?? '')])].map(r => r.map(q).join(',')).join('\n');
}
export function parseCsv(s: string): string[][] {
  const out: string[][] = [[]]; let cur = '', q = false; s = s.replace(/^\ufeff/, ''); const sep = (s.split('\n')[0].match(/;/g)?.length ?? 0) > (s.split('\n')[0].match(/,/g)?.length ?? 0) ? ';' : ',';
  for (let i = 0; i < s.length; i++) { const c = s[i]; if (q) { if (c === '"') { if (s[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += c; } else if (c === '"') q = true; else if (c === sep) { out.at(-1)!.push(cur); cur = ''; } else if (c === '\n') { out.at(-1)!.push(cur.replace(/\r$/, '')); cur = ''; out.push([]); } else cur += c; }
  out.at(-1)!.push(cur.replace(/\r$/, '')); return out.filter(r => r.some(c => c.trim()));
}
export function importStreams(p: Project, text: string): Result & { count?: number; skipped?: string[] } {
  const rows = parseCsv(text); if (rows.length < 2) return { ok: false, error: 'The file has no stream rows.' };
  const head = rows[0].map(h => h.trim()), miss = BASE.slice(0, 5).filter(b => !head.includes(b)); if (miss.length) return { ok: false, error: `Missing columns: ${miss.join(', ')}. Export the current table to get the right layout.` };
  const at = (r: string[], k: string) => r[head.indexOf(k)]?.trim() ?? '', skipped: string[] = [], patch = new Map<number, Stream>();
  for (const r of rows.slice(1)) {
    const no = Number(at(r, 'stream')), l = p.lines.find(q => q.no === no), ph = at(r, 'phase').toUpperCase()[0], num = (k: string) => { const v = at(r, k); return v === '' ? undefined : Number(v); };
    const [flow, t, pr] = ['flow_kgh', 'temperature_C', 'pressure_barg'].map(num);
    if (!l || !['L', 'V', 'M'].includes(ph) || [flow, t, pr].some(v => v === undefined || !Number.isFinite(v)) || flow! < 0) { skipped.push(at(r, 'stream') || '(blank)'); continue; }
    const comp: Stream['comp'] = {}; head.forEach((h, i) => { if (!BASE.includes(h) && h) { const v = Number(r[i]); if (r[i]?.trim() && Number.isFinite(v) && v) comp[h] = v; } });
    const pos = (v: number | undefined) => v !== undefined && Number.isFinite(v) && v > 0 ? v : undefined;
    patch.set(no, { phase: ph as Stream['phase'], flow: flow!, t: t!, p: pr!, rho: pos(num('density_kgm3')) ?? l.stream.rho, mu: pos(num('viscosity_cP')) ?? l.stream.mu, mw: pos(num('mw')) ?? l.stream.mw, z: pos(num('z')) ?? l.stream.z, comp });
  }
  if (!patch.size) return { ok: false, error: 'No row matched a stream number in this project.' };
  return { ok: true, count: patch.size, skipped, project: touch(settle({ ...p, lines: p.lines.map(l => patch.has(l.no) ? { ...l, stream: patch.get(l.no)! } : l) })) };
}

function cleanHac(c: unknown): Project['hac'] {
  if (!c || typeof c !== 'object') return undefined; const x = c as { radii?: Record<string, unknown>; mag?: Record<string, unknown> }, ok = (v: unknown) => typeof v === 'number' && Number.isFinite(v) && v > 0, o: NonNullable<Project['hac']> = {};
  const r = Object.entries(x.radii ?? {}).filter(([k, v]) => k in RADII && (Array.isArray(RADII[k as 'pump']) ? Array.isArray(v) && v.length === 3 && v.every(ok) : ok(v))); if (r.length) o.radii = Object.fromEntries(r);
  const m = Object.entries(x.mag ?? {}).filter(q => [0, 1, 2].includes(q[1] as number)); if (m.length) o.mag = Object.fromEntries(m) as Record<string, 0>; return Object.keys(o).length ? o : undefined;
}
const cleanScope = (x: unknown): Project['scope'] => { if (!x || typeof x !== 'object') return undefined; const s = (v: unknown) => Array.isArray(v) ? v.filter(q => typeof q === 'string') : [], o = Object.entries(x).filter(([k, v]) => v && readPhase(k)).map(([k, v]) => [readPhase(k), { add: s(v.add), drop: s(v.drop) }]); return o.length ? Object.fromEntries(o) : undefined; };
/** Accepts only a file with the shape this app writes */
export function parseProject(text: string): Result {
  let d: unknown; try { d = JSON.parse(text); } catch { return { ok: false, error: 'This file is not valid JSON.' }; }
  const p = d as Project;
  if (!p || typeof p !== 'object' || p.schema !== 1 || !Array.isArray(p.equipment) || !Array.isArray(p.lines) || !Array.isArray(p.instruments) || !p.basis?.codes || !p.rack) return { ok: false, error: 'This is not a PlantForge project file.' };
  const ids = new Set(p.equipment.map(e => e.id));
  if (p.equipment.some(e => !CATALOG[e.type] || typeof e.tag !== 'string' || typeof e.material !== 'string' || ![e.x, e.y, e.e, e.n, e.el].every(Number.isFinite) || !e.params)) return { ok: false, error: 'An equipment record in this file is damaged.' };
  if (p.lines.some(l => !ids.has(l.from?.eq) || !ids.has(l.to?.eq) || !l.stream?.comp || !Array.isArray(l.items) || !Number.isFinite(l.stream.flow))) return { ok: false, error: 'A line record in this file is damaged.' };
  const q = { ...p, docs: p.docs ?? {}, fire: cleanFire(p.fire), hac: cleanHac(p.hac), farm: cleanFarm(p.farm), avia: cleanAvia(p.avia), site: cleanSite(p.site), inputs: cleanInputs(p.inputs), rules: cleanRules(p.rules), iso: cleanIso(p.iso), reviews: cleanReviews(p.reviews), scope: cleanScope(p.scope), phase: readPhase(p.phase) ?? 'FEED' as const };
  // Files from before version 0.2 have no thermal, compressor or tank relief devices
  return { ok: true, project: !q.rulesLocked && relief(q).missing.length ? applyRules(q) : q };
}
