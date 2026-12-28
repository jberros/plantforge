/** Edits made on the P&ID. Any of them switches the automatic rules off for the project. */
import type { InstLoc, Instrument, ItemKind, Line, LineItem, Project } from './types';
import type { Result } from './edit';

export interface Place { line: string; before?: string; side: 'from' | 'to' }
const done = (p: Project): Project => ({ ...p, rulesLocked: true, updated: new Date().toISOString() });
const uid = () => `m${crypto.randomUUID().slice(0, 8)}`;
export const PREFIX: Record<ItemKind, string> = { gate: 'HV', globe: 'HV', ball: 'HV', butterfly: 'HV', check: 'CK', strainer: 'ST', cv: 'XV', sdv: 'SDV', fe: 'FE', blind: 'SB' };
const ordered = (l: Line) => [...l.items.filter(i => i.side === 'from'), ...l.items.filter(i => i.side === 'to')];
const withLine = (p: Project, id: string, f: (l: Line) => LineItem[]): Project => ({ ...p, lines: p.lines.map(l => l.id === id ? { ...l, items: f(l) } : l) });
const allTags = (p: Project) => new Set([...p.lines.flatMap(l => l.items.map(i => i.tag)), ...p.instruments.map(i => `${i.fn}-${i.loop}`)]);
export const findItem = (p: Project, id: string) => { for (const line of p.lines) { const item = line.items.find(i => i.id === id); if (item) return { line, item }; } };
export function freeLoop(p: Project) { const u = new Set([...p.instruments.map(i => i.loop), ...p.lines.flatMap(l => l.items.map(i => i.tag.slice(i.tag.indexOf('-') + 1)))]); let n = p.area + 1; while (u.has(String(n))) n++; return String(n); }

function put(l: Line, it: LineItem, at: Place): LineItem[] {
  const o = ordered(l).filter(i => i.id !== it.id), k = at.before && at.before !== it.id ? o.findIndex(i => i.id === at.before) : -1, x = { ...it, side: at.side };
  if (k >= 0) return [...o.slice(0, k), x, ...o.slice(k)];
  return at.side === 'from' ? [...o.filter(i => i.side === 'from'), x, ...o.filter(i => i.side === 'to')] : [...o, x];
}
export function insertItem(p: Project, kind: ItemKind, at: Place): { project: Project; id: string } {
  const tags = allTags(p), loop = kind === 'cv' || kind === 'sdv' || kind === 'fe' ? freeLoop(p) : undefined; let n = p.area * 10 + 1; while (tags.has(`${PREFIX[kind]}-${n}`)) n++;
  const it: LineItem = { id: uid(), kind, tag: `${PREFIX[kind]}-${loop ?? n}`, side: at.side, ...(loop && kind !== 'sdv' && { loop }), ...((kind === 'cv' || kind === 'sdv') && { fail: 'FC' as const }) };
  return { id: it.id, project: done(withLine(p, at.line, l => put(l, it, at))) };
}
/** Moves an item to another place, on the same line or another */
export function moveItem(p: Project, id: string, at: Place): Project {
  const f = findItem(p, id); if (!f || at.before === id && f.line.id === at.line) return p;
  const cleared = f.line.id === at.line ? p : withLine(p, f.line.id, l => l.items.filter(i => i.id !== id));
  const q = withLine(cleared, at.line, l => put(l, { ...f.item, auto: undefined }, at));
  const same = JSON.stringify(ordered(q.lines.find(l => l.id === at.line)!).map(i => [i.id, i.side])) === JSON.stringify(ordered(f.line).map(i => [i.id, i.side])); return same ? p : done(q);
}
/** One step along the flow: -1 upstream, 1 downstream */
export function shiftItem(p: Project, id: string, by: -1 | 1): Project {
  const f = findItem(p, id); if (!f) return p; const o = ordered(f.line), i = o.findIndex(q => q.id === id), n = o[i + by];
  if (!n) return p; if (n.side !== o[i].side) return done(withLine(p, f.line.id, () => o.map(q => q.id === id ? { ...q, side: n.side } : q)));
  const x = [...o]; [x[i], x[i + by]] = [x[i + by], x[i]]; return done(withLine(p, f.line.id, () => x));
}
export function patchItem(p: Project, id: string, o: Partial<Pick<LineItem, 'tag' | 'kind' | 'fail' | 'body' | 'rated'>>): Result {
  const f = findItem(p, id); if (!f) return { ok: false, error: 'This item no longer exists.' };
  if (o.tag !== undefined) { const t = o.tag.trim().toUpperCase(); if (!/^[A-Z][A-Z0-9]*-[A-Z0-9./]{1,12}$/.test(t)) return { ok: false, error: 'Write a tag as letters, a dash and a number, such as HV-1001.' }; if (t !== f.item.tag && allTags(p).has(t)) return { ok: false, error: `${t} is already used.` }; o = { ...o, tag: t }; }
  if (o.kind && o.kind !== f.item.kind && f.item.tag.startsWith(`${PREFIX[f.item.kind]}-`) && PREFIX[o.kind] !== PREFIX[f.item.kind]) { const t = `${PREFIX[o.kind]}-${f.item.tag.split('-').slice(1).join('-')}`; if (!allTags(p).has(t)) o = { ...o, tag: t }; }
  const act = (o.kind ?? f.item.kind) === 'cv' || (o.kind ?? f.item.kind) === 'sdv', q = withLine(p, f.line.id, l => l.items.map(i => i.id === id ? { ...i, ...o, fail: act ? o.fail ?? i.fail ?? 'FC' : undefined, auto: undefined } : i));
  return { ok: true, project: done({ ...q, instruments: o.tag ? p.instruments.map(i => i.acts === f.item.tag ? { ...i, acts: o.tag } : i) : p.instruments }) };
}
export function removeItem(p: Project, id: string): Project {
  const f = findItem(p, id); if (!f) return p; const o = ordered(f.line), nx = o[o.findIndex(i => i.id === id) + 1];
  return done({ ...withLine(p, f.line.id, l => l.items.filter(i => i.id !== id)), instruments: p.instruments.map(i => ({ ...i, ...(i.acts === f.item.tag && { acts: undefined }), ...(i.at?.before === id && { at: { side: i.at.side, before: nx?.side === i.at.side ? nx.id : undefined } }) })) });
}

export interface Preset { id: string; name: string; parts: [fn: string, loc: InstLoc][]; on: 'line' | 'eq' | 'both'; what: string; fe?: boolean }
export const PRESETS: Preset[] = [
  { id: 'pg', name: 'Pressure gauge', parts: [['PG', 'local']], on: 'both', what: 'pressure' }, { id: 'pt', name: 'Pressure indication', parts: [['PT', 'field'], ['PI', 'dcs']], on: 'both', what: 'pressure' }, { id: 'pic', name: 'Pressure control loop', parts: [['PT', 'field'], ['PIC', 'dcs']], on: 'both', what: 'pressure' },
  { id: 'tg', name: 'Temperature gauge', parts: [['TG', 'local']], on: 'both', what: 'temperature' }, { id: 'tt', name: 'Temperature indication', parts: [['TT', 'field'], ['TI', 'dcs']], on: 'both', what: 'temperature' }, { id: 'tic', name: 'Temperature control loop', parts: [['TT', 'field'], ['TIC', 'dcs']], on: 'both', what: 'temperature' },
  { id: 'ft', name: 'Flow indication', parts: [['FT', 'field'], ['FI', 'dcs']], on: 'line', what: 'flow', fe: true }, { id: 'fic', name: 'Flow control loop', parts: [['FT', 'field'], ['FIC', 'dcs']], on: 'line', what: 'flow', fe: true },
  { id: 'lg', name: 'Level gauge', parts: [['LG', 'local']], on: 'eq', what: 'level' }, { id: 'lt', name: 'Level indication', parts: [['LT', 'field'], ['LI', 'dcs']], on: 'eq', what: 'level' }, { id: 'lic', name: 'Level control loop', parts: [['LT', 'field'], ['LIC', 'dcs']], on: 'eq', what: 'level' },
  { id: 'pdt', name: 'Differential pressure', parts: [['PDT', 'field'], ['PDI', 'dcs']], on: 'eq', what: 'differential pressure' }, { id: 'at', name: 'Analyser', parts: [['AT', 'field'], ['AI', 'dcs']], on: 'both', what: 'composition' },
  { id: 'lzh', name: 'High-high level trip', parts: [['LZT', 'field'], ['LZAHH', 'sis']], on: 'eq', what: 'high-high level' }, { id: 'pzh', name: 'High-high pressure trip', parts: [['PZT', 'field'], ['PZAHH', 'sis']], on: 'eq', what: 'high-high pressure' }, { id: 'tzh', name: 'High-high temperature trip', parts: [['TZT', 'field'], ['TZAHH', 'sis']], on: 'eq', what: 'high-high temperature' },
  { id: 'psv', name: 'Relief valve', parts: [['PSV', 'local']], on: 'both', what: 'overpressure protection' },
];
export function addInstrument(p: Project, preset: Preset, target: { eq: string } | Place): { project: Project; id: string } {
  const loop = freeLoop(p), place = 'line' in target ? target : undefined, on = place ? { kind: 'line' as const, id: place.line } : { kind: 'eq' as const, id: (target as { eq: string }).eq };
  const tag = on.kind === 'eq' ? p.equipment.find(e => e.id === on.id)!.tag : `Line ${p.area + p.lines.find(l => l.id === on.id)!.no}`, at = place && { side: place.side, ...(place.before && { before: place.before }) };
  const list: Instrument[] = preset.parts.map(([fn, loc]) => ({ id: uid(), fn, loop, loc, on, service: `${tag} ${preset.what}`, ...(at && !preset.fe && { at }) }));
  let q: Project = { ...p, instruments: [...p.instruments, ...list] };
  if (preset.fe && place) q = withLine(q, place.line, l => put(l, { id: uid(), kind: 'fe', tag: `FE-${loop}`, loop, side: place.side }, place));
  return { project: done(q), id: list[list.length - 1].id };
}
export function patchInstrument(p: Project, id: string, o: Partial<Pick<Instrument, 'fn' | 'loc' | 'service' | 'acts'>>): Result {
  const i = p.instruments.find(q => q.id === id); if (!i) return { ok: false, error: 'This instrument no longer exists.' };
  if (o.fn !== undefined) { const t = o.fn.trim().toUpperCase(); if (!/^[A-Z]{1,6}$/.test(t)) return { ok: false, error: 'Use one to six letters, such as PIC.' }; if (t !== i.fn && allTags(p).has(`${t}-${i.loop}`)) return { ok: false, error: `${t}-${i.loop} is already used.` }; o = { ...o, fn: t }; }
  return { ok: true, project: done({ ...p, instruments: p.instruments.map(q => q.id === id ? { ...q, ...o, auto: undefined } : q) }) };
}
/** Renumbers every member of a loop: instruments, flow element and control valve */
export function renameLoop(p: Project, from: string, to: string): Result {
  const t = to.trim().toUpperCase(); if (!/^[A-Z0-9]{1,8}$/.test(t)) return { ok: false, error: 'Use letters and digits for a loop number, 8 at most.' }; if (t === from) return { ok: true, project: p };
  if (p.instruments.some(i => i.loop === t) || p.lines.some(l => l.items.some(i => i.loop === t || i.tag.endsWith(`-${t}`)))) return { ok: false, error: `Loop ${t} is already used.` };
  const map = new Map<string, string>(), lines = p.lines.map(l => ({ ...l, items: l.items.map(i => { if (i.loop !== from) return i; const tag = i.tag.endsWith(`-${from}`) ? `${i.tag.slice(0, -from.length)}${t}` : i.tag; map.set(i.tag, tag); return { ...i, loop: t, tag }; }) }));
  return { ok: true, project: done({ ...p, lines, instruments: p.instruments.map(i => ({ ...i, ...(i.loop === from && { loop: t }), ...(i.acts && map.has(i.acts) && { acts: map.get(i.acts) }) })) }) };
}
export const removeInstruments = (p: Project, ids: string[]) => done({ ...p, instruments: p.instruments.filter(i => !ids.includes(i.id)) });
export const placeInstrument = (p: Project, loop: string, at: Place) => done({ ...p, instruments: p.instruments.map(i => i.loop === loop && i.on.kind === 'line' ? { ...i, on: { kind: 'line', id: at.line }, at: { side: at.side, ...(at.before && { before: at.before }) }, auto: undefined } : i) });

// Relief input
export function setRelief(p: Project, key: string, o: Partial<NonNullable<Project['relief']>[string]>): Project { return { ...p, relief: { ...p.relief, [key]: { ...p.relief?.[key], ...o } }, updated: new Date().toISOString() }; }
