/** Control and safety system: hardware from the signal list, junction boxes and cables, alarm settings, loops and shutdown logic. */
import type { Instrument, LineItem, Project } from './types';
import { isTank, isIsland } from './types';
import { ioPoints, loads, type Io } from '../docs/lists';
import { resolve } from './resolve';
import { fire } from './fire';
import { hits, footprintOf } from './tankfarm';
import { esdEffects, hydrant } from './avia';
import { site } from './site';
import { filterKind } from './catalog';
import { instTag, trips } from './rules';
import { sig as f } from './calc';

export type Sys = 'DCS' | 'SIS' | 'F&G';
export const SYS: Record<Sys, { name: string; short: string; tag: string; color: string }> = { DCS: { name: 'Process control system', short: 'Control', tag: 'PCS', color: '#1b4f9c' }, SIS: { name: 'Safety shutdown system', short: 'Safety', tag: 'SIS', color: '#c0182b' }, 'F&G': { name: 'Fire and gas system', short: 'Fire and gas', tag: 'FGS', color: '#6d28a8' } };
export const CARD: Record<Io['type'], number> = { AI: 16, AO: 8, DI: 32, DO: 16 };
const r1 = (x: number) => Math.round(x * 10) / 10;

// ---------------------------------------------------------------- Hardware
export interface Box { tag: string; sys: Sys; e: number; n: number; points: Io[]; analog: boolean; cable: string; pairs: number; len: number; name: string; /** laid straight to the control building, not over the rack */ direct: boolean }
export interface Cabinet { tag: string; name: string; w: number; kind: Sys | 'net' | 'power' | 'tele' }
export interface Control { io: Io[]; count: Record<Sys, Record<Io['type'], number>>; cards: Record<Sys, Record<Io['type'], number>>; boxes: Box[]; cabinets: Cabinet[]; desks: number; screens: number; room: { e: number; n: number; name: string; known: boolean }; route: [number, number][]; tray: number; fieldCable: number; homeCable: number; links: { tag: string; name: string; via: string; what: string }[] }
const memo = new WeakMap<Project, Control>();
export function control(p: Project): Control { const h = memo.get(p); if (h) return h; const v = design(p); memo.set(p, v); return v; }
const SYSTEMS: Sys[] = ['DCS', 'SIS', 'F&G'], TYPES: Io['type'][] = ['AI', 'AO', 'DI', 'DO'];
function design(p: Project): Control {
  const io = ioPoints(p), s = site(p), x = fire(p), R = x.ring.rect, r = resolve(p), count = Object.fromEntries(SYSTEMS.map(k => [k, Object.fromEntries(TYPES.map(t => [t, io.filter(i => i.system === k && i.type === t).length]))])) as Control['count'], cards = Object.fromEntries(SYSTEMS.map(k => [k, Object.fromEntries(TYPES.map(t => [t, Math.ceil(count[k][t] * 1.2 / CARD[t])]))])) as Control['cards'];
  const cb = s.rooms.find(b => b.use === 'control') ?? s.rooms.find(b => b.use === 'electrical'), room = cb ? { e: cb.e, n: cb.n, name: cb.name, known: true } : { e: R.x0 - 20, n: R.y1, name: 'Control room', known: false };
  // Trunk: along the pipe rack to its west end, down the west side and across to the control building
  const k = p.rack, xw = R.x0 + 3, route: [number, number][] = [[k.e1, k.n], [xw, k.n], [xw, room.n < R.y0 ? R.y0 + 2 : room.n > R.y1 ? R.y1 - 2 : room.n], ...(room.n < R.y0 || room.n > R.y1 ? [[room.e, room.n < R.y0 ? R.y0 + 2 : R.y1 - 2] as [number, number]] : []), [room.e, room.n]], L = (q: [number, number][]) => q.slice(1).reduce((a, b, i) => a + Math.abs(b[0] - q[i][0]) + Math.abs(b[1] - q[i][1]), 0), west = L(route.slice(1));
  // Junction boxes: points of one system and one signal kind in the same part of the plant
  const field = io.filter(i => i.at), solid = r.equipment.filter(e => !['bl_in', 'bl_out', 'tee'].includes(e.type)).map(footprintOf), boxes: Box[] = [], taken: [number, number][] = [], num: Record<string, number> = {};
  for (const sys of SYSTEMS) for (const analog of [true, false]) {
    let left = field.filter(i => i.system === sys && (i.type === 'AI' || i.type === 'AO') === analog); const cap = 20;
    while (left.length) { // start at the west end and take the nearest points
      const a = left.reduce((m, q) => q.at![0] + q.at![1] * 0.01 < m.at![0] + m.at![1] * 0.01 ? q : m), d = (q: Io) => Math.hypot(q.at![0] - a.at![0], q.at![1] - a.at![1]), take = left.filter(q => d(q) <= (Math.abs(a.at![0]) > 260 || a.at![1] > R.y1 + 30 ? 120 : 45)).sort((u, v) => d(u) - d(v)).slice(0, cap), set = new Set(take); left = left.filter(q => !set.has(q));
      const me = take.reduce((q, i) => q + i.at![0], 0) / take.length, mn = take.reduce((q, i) => q + i.at![1], 0) / take.length; let at: [number, number] = [r1(me), r1(mn)]; const ok = (e: number, n: number) => solid.every(b => !hits(b, { x0: e - 1, x1: e + 1, y0: n - 1, y1: n + 1 })) && taken.every(t => Math.hypot(t[0] - e, t[1] - n) > 2.4); for (let ring = 0; ring < 14 && !ok(...at); ring++) for (let g = 0; g < 12; g++) { const t = g / 12 * 2 * Math.PI, q: [number, number] = [r1(me + Math.cos(t) * (ring + 1) * 1.5), r1(mn + Math.sin(t) * (ring + 1) * 1.5)]; if (ok(...q)) { at = q; break; } } taken.push(at);
      const pre = `JB-${SYS[sys].tag[0]}${analog ? 'A' : 'D'}`; num[pre] = (num[pre] ?? 0) + 1; const pairs = [5, 10, 20, 24, 30].find(q => q >= take.length * 1.2) ?? 30, direct = room.n < R.y0 ? at[1] < R.y0 + 6 : room.n > R.y1 && at[1] > R.y1 - 6, toRack = Math.abs(at[1] - k.n) + Math.max(0, at[0] - k.e1, k.e0 - at[0]), along = Math.max(0, Math.min(at[0], k.e1) - xw);
      boxes.push({ tag: `${pre}${p.area + num[pre]}`, sys, e: at[0], n: at[1], points: take, analog, pairs, cable: `${pairs} pair ${analog ? '1.0' : '1.5'} mm2, screened${analog ? ', each pair and overall' : ' overall'}, armoured`, direct, len: Math.ceil((direct ? Math.abs(at[0] - room.e) + Math.abs(at[1] - room.n) + 15 : toRack + along + west + 15) / 5) * 5, name: `${SYS[sys].short}, ${analog ? '4-20 mA' : '24 V DC'}` });
    }
  }
  const tot = (q: Sys) => io.filter(i => i.system === q).length, need = (q: Sys, per: number) => tot(q) ? Math.max(1, Math.ceil(tot(q) * 1.2 / per)) : 0, cabinets: Cabinet[] = [], cab = (n: number, tag: string, name: string, kind: Cabinet['kind'], w = 0.8) => { for (let i = 0; i < n; i++) cabinets.push({ tag: n > 1 ? `${tag}-${i + 1}` : tag, name, kind, w }); };
  cab(tot('DCS') ? 1 : 0, 'PCS-C', 'Controllers, two in parallel', 'DCS'); cab(need('DCS', 256), 'PCS-M', 'Signal cards and terminals', 'DCS'); cab(tot('SIS') ? 1 : 0, 'SIS-C', 'Safety controllers', 'SIS'); cab(need('SIS', 192), 'SIS-M', 'Safety cards and terminals', 'SIS'); cab(tot('F&G') ? 1 : 0, 'FGS-C', 'Fire and gas panel', 'F&G'); cab(need('F&G', 192), 'FGS-M', 'Fire and gas terminals', 'F&G'); cab(1, 'NET', 'Network switches and firewall', 'net'); cab(1, 'SRV', 'Servers and history', 'net'); cab(1, 'TEL', 'Radio, telephone, cameras', 'tele'); cab(2, 'PDB', 'Power supply, two feeds', 'power');
  const links: Control['links'] = [{ tag: `MCC-${p.area + 1}`, name: 'Motor control centre', via: 'Wired signals, and data link for current and hours', what: `${loads(p).filter(q => q.motor).length} motors` }, { tag: 'FWP', name: 'Fire pump controllers', via: 'Wired signals', what: `${x.station.pumps.count} main pumps, one jockey` }];
  if (r.equipment.some(e => isTank(e.type))) links.unshift({ tag: 'TGS', name: 'Tank gauging', via: 'Modbus, two lines', what: `${r.equipment.filter(e => isTank(e.type)).length} tanks: level, temperature, water` }); if (r.equipment.some(e => isIsland(e.type))) links.unshift({ tag: 'BCU', name: 'Tanker bay controllers', via: 'Ethernet', what: `${r.equipment.filter(e => isIsland(e.type)).reduce((a, e) => a + e.dims.bays, 0)} bays: preset, meter, ticket` });
  if (hydrant(p)) links.push({ tag: 'ESB', name: 'Apron emergency stops', via: 'Fail-safe loops to the safety system', what: `${hydrant(p)!.esd.length} buttons` }, { tag: 'CP', name: 'Cathodic protection', via: 'Data link', what: 'Current and potential' }); if (r.equipment.some(e => e.type === 'compressor')) links.push({ tag: 'UCP', name: 'Compressor panel', via: 'Modbus, trips wired', what: `${r.equipment.filter(e => e.type === 'compressor').length} machine` }); if (s.on) links.push({ tag: 'GEN', name: 'Standby generator', via: 'Wired signals', what: `${s.u.gen.kva} kVA` });
  const desks = Math.max(1, Math.min(4, Math.ceil(io.length / 220))) + 0, homeCable = boxes.reduce((a, b) => a + b.len, 0), fieldCable = boxes.reduce((a, b) => a + b.points.reduce((c, i) => c + Math.abs(i.at![0] - b.e) + Math.abs(i.at![1] - b.n) + 8, 0), 0);
  return { io, count, cards, boxes, cabinets, desks, screens: 4, room, route, tray: r1(L(route)), fieldCable: Math.ceil(fieldCable / 10) * 10, homeCable, links };
}

// ---------------------------------------------------------------- Alarms and trips
export type Priority = 'Critical' | 'High' | 'Medium' | 'Low';
export interface Alarm { tag: string; service: string; kind: string; set: string; unit: string; pri: Priority; sys: Sys; act: string; mins: string }
/** Settings taken from the sizes and design limits in the model. The alarm review confirms them. */
export function alarms(p: Project): Alarm[] {
  const r = resolve(p), o: Alarm[] = [], add = (tag: string, service: string, kind: string, set: number | string, unit: string, pri: Priority, sys: Sys, act: string, mins = '10') => o.push({ tag, service, kind, set: typeof set === 'number' ? f(set) : set, unit, pri, sys, act, mins });
  const has = (id: string, fn: string) => p.instruments.find(i => i.on.id === id && i.fn === fn);
  for (const i of p.instruments) {
    if (i.loc !== 'field') continue; const t = instTag(i), e = i.on.kind === 'eq' ? r.eq.get(i.on.id) : undefined, l = i.on.kind === 'line' ? r.line.get(i.on.id) : undefined;
    if (e && isTank(e.type) && i.fn === 'LT') {
      const d = e.dims, A = e.type === 'tank' ? Math.PI * d.D ** 2 / 4 : d.D * d.L * 0.8, q = Math.max(0, ...r.lines.filter(k => k.to.eq === e.id).map(k => k.stream.flow / k.rho)), out = Math.max(0, ...r.lines.filter(k => k.from.eq === e.id).map(k => k.stream.flow / k.rho)), dh = Math.min((d.hmax - d.hmin) * 0.12, q * 0.25 / A), dl = Math.min((d.hmax - d.hmin) * 0.12, out * 0.25 / A);
      add(t, i.service, 'High', d.hmax - dh, 'm', 'High', 'DCS', 'Stop the receipt or change to the next tank', q ? f(dh * A / q * 60) : '10'); add(t, i.service, 'Low', d.hmin + dl, 'm', 'Medium', 'DCS', 'Change to the next tank', out ? f(dl * A / out * 60) : '10');
    } else if (e && isTank(e.type) && i.fn === 'LZT') { if (has(e.id, 'LZAHH')) add(t, i.service, 'High-high, trip', e.dims.hmax, 'm', 'Critical', 'SIS', 'Check that the inlet valve closed and the receipt stopped', '5'); if (has(e.id, 'LZALL')) add(t, i.service, 'Low-low, trip', e.dims.hmin, 'm', 'High', 'SIS', 'Change to a full tank and check the pumps', '5'); }
    else if (e && i.fn === 'LZT' && filterKind(e)) add(t, i.service, 'High, trip', 50, '% of sump', 'Critical', 'SIS', 'Stop delivery, drain the sump, find where the water comes from', '5');
    else if (e && i.fn === 'LZT' && isIsland(e.type)) add(t, i.service, 'Compartment full, trip', 97, '% of compartment', 'High', 'SIS', 'Check the preset volume before loading again', '5');
    else if (e && i.fn === 'LT') { add(t, i.service, 'High', 80, '%', 'Medium', 'DCS', 'Check the level valve and the outlet'); add(t, i.service, 'Low', 20, '%', 'Medium', 'DCS', 'Check the level valve and the inlet'); }
    else if (e && i.fn === 'LZT') { add(t, i.service, 'High-high, trip', 90, '%', 'Critical', 'SIS', 'Check that the feed stopped', '5'); add(t, i.service, 'Low-low, trip', 10, '%', 'High', 'SIS', 'Check that the outlet closed', '5'); }
    else if (e && i.fn === 'PT') { add(t, i.service, 'High', e.opP + (e.dp - e.opP) * 0.4, 'barg', 'High', 'DCS', 'Check the pressure valve and the outlet'); add(t, i.service, 'Low', Math.max(0, e.opP * 0.8), 'barg', 'Low', 'DCS', 'Check for a leak or loss of feed'); }
    else if (e && i.fn === 'PZT') { if (has(e.id, 'PZAHH')) add(t, i.service, 'High-high, trip', e.opP + (e.dp - e.opP) * 0.75, 'barg', 'Critical', 'SIS', 'Check that the feed valves closed', '5'); }
    else if (i.fn === 'PDT') { const g = e && filterKind(e); add(t, i.service, 'High', g ? 0.7 : 0.5, 'bar', 'Medium', 'DCS', g ? 'Plan an element change' : 'Check for blockage', '60'); if (g) add(t, i.service, 'High-high', 1, 'bar', 'High', 'DCS', 'Take the filter out of service and change the elements', '30'); }
    else if (i.fn === 'FT' && l) { const q = l.stream.flow / l.rho, u = l.stream.phase === 'L' ? 'm3/h' : 'kg/h', v = l.stream.phase === 'L' ? q : l.stream.flow; add(t, i.service, 'High', v * 1.1, u, 'Medium', 'DCS', 'Compare with the pump and the valve positions'); if (r.eq.get(l.from.eq)?.type === 'bl_in' || r.eq.get(l.to.eq)?.type === 'bl_out') add(t, i.service, 'Low while running', v * 0.3, u, 'Medium', 'DCS', 'Check for a closed valve or a tripped pump'); }
    else if (i.fn === 'TT' || i.fn === 'TZT') { const T = e?.opT ?? l?.stream.t ?? 25, D = e?.dt ?? l?.dt ?? T + 30; if (i.fn === 'TT') { add(t, i.service, 'High', T + (D - T) * 0.35, 'degC', 'Medium', 'DCS', 'Check cooling or heating'); add(t, i.service, 'Low', T - Math.max(5, Math.abs(T) * 0.1), 'degC', 'Low', 'DCS', 'Check cooling or heating'); } else add(t, i.service, 'High-high, trip', T + (D - T) * 0.75, 'degC', 'Critical', 'SIS', 'Check that heat and feed stopped', '5'); }
    else if (i.fn === 'LST') add(t, i.service, 'Leak', 'Liquid found', '', 'High', 'DCS', 'Stop using the tank and find the leak', '30');
    else if (i.fn === 'HS') add(t, i.service, 'Released', 'Contact open', '', 'High', 'SIS', 'Speak to the bay operator', '2'); else if (i.fn === 'XZT') add(t, i.service, 'Not proved', 'Above 10 ohm', '', 'Medium', 'SIS', 'Connect the clamp again', '5');
    else if (i.fn === 'VT' || i.fn === 'VSHH') add(t, i.service, 'High-high, trip', 'Maker states', 'mm/s', 'High', 'SIS', 'Leave the machine stopped until it is checked', '5');
  }
  for (const m of loads(p).filter(q => q.motor && q.eq)) add(`${m.tag}-FLT`, `${m.desc}, motor fault`, 'Fault', 'Contact', '', 'Medium', 'DCS', 'Start the standby unit');
  const h = hydrant(p); if (h) { h.feeds.forEach((q, i) => add(`PT-F${i + 1}`, `Hydrant ${q.tag.toLowerCase()}, pressure`, 'Low, trip', Math.max(1, h.line.stream.p * 0.5), 'barg', 'Critical', 'SIS', 'Treat as a leak: stop fuelling and search the apron', '2')); add(`${h.esd[0].tag} to ${h.esd.at(-1)!.tag}`, 'Emergency stop on the apron', 'Pressed', 'Contact open', '', 'Critical', 'SIS', 'Call the stand, call the fire station', '1'); add(`LSH-${h.chambers[0].tag} to ${h.chambers.at(-1)!.tag}`, 'Fuel or water in a valve chamber', 'High', 'Contact', '', 'Medium', 'DCS', 'Send the hydrant service vehicle', '30'); }
  const x = fire(p), k = x.items.filter(i => i.kind === 'gas').length, n = x.items.filter(i => i.kind === 'flame').length; if (k) { add(`GD, ${k} detectors`, 'Flammable gas', 'High', 20, '% LEL', 'High', 'F&G', 'Send a crew with gas meters, stop hot work', '5'); add(`GD, ${k} detectors`, 'Flammable gas, two in one area', 'High-high, trip', 40, '% LEL', 'Critical', 'F&G', 'Start the emergency plan', '1'); } if (n) add(`FD, ${n} detectors`, 'Flame, two in one area', 'Trip', 'Contact', '', 'Critical', 'F&G', 'Start the emergency plan', '1'); add('PT-FWM', 'Fire main pressure', 'Low', x.station.pumps.jockey.p - 1, 'barg', 'High', 'F&G', 'Check for a leak and that a fire pump is ready', '10');
  const s = site(p); if (p.lines.length) add(`PT-IA${p.area + 1}`, 'Instrument air pressure', 'Low', 5.5, 'barg', 'High', 'DCS', 'Start the standby compressor; valves close at about 4 barg', '10'); if (s.on) add(`LT-W${p.area + 1}`, 'Drinking water tank level', 'Low', 30, '%', 'Low', 'DCS', 'Check the town supply; keep water for the safety showers', '60');
  return o;
}

// ---------------------------------------------------------------- Loops
export interface Loop { no: string; title: string; points: Io[]; parts: (Instrument | LineItem)[]; acts: string[] }
export function loops(p: Project): Loop[] {
  const io = ioPoints(p).filter(i => i.loop), ids = [...new Set(io.map(i => i.loop!))].sort((a, b) => Number(a) - Number(b)); return ids.map(no => { const inst = p.instruments.filter(i => i.loop === no), els = p.lines.flatMap(l => l.items.filter(i => (i.loop ?? i.tag.split('-')[1]) === no && ['cv', 'sdv', 'fe'].includes(i.kind))), pts = io.filter(i => i.loop === no); return { no, title: inst.find(i => i.loc === 'field')?.service ?? pts[0].service, points: pts, parts: [...inst, ...els], acts: [...new Set(inst.flatMap(i => i.acts ? [i.acts] : []))] }; });
}

// ---------------------------------------------------------------- Shutdown logic
export interface Act { effect: string; causes: { tag: string; text: string }[] }
/** Each final element with everything that trips it */
export function logic(p: Project): Act[] {
  const m = new Map<string, Act['causes']>(), put = (e: string, tag: string, text: string) => { const l = m.get(e) ?? []; if (!l.some(q => q.tag === tag)) l.push({ tag, text }); m.set(e, l); }, r = resolve(p);
  for (const t of trips(p)) for (const e of t.effects) for (const one of /A\/B$/.test(e) ? [e] : [e]) put(one, instTag(t.cause), t.cause.service);
  const h = hydrant(p); if (h) for (const [i, c] of esdEffects(p).entries()) for (const e of c.effects) if (/^(Stop|Close)/.test(e) && i < 3) put(e, ['ESB', 'ESD', 'PT-F'][i], c.cause);
  const x = fire(p); if (x.zones.length) { for (const l of r.lines) for (const it of l.items.filter(q => q.kind === 'sdv')) if (l.fromEq.type === 'bl_in' || l.toEq.type === 'bl_out' || isTank(l.fromEq.type)) put(`Close ${it.tag}`, 'FGS', 'Fire or gas confirmed in the area'); for (const e of r.equipment.filter(q => ['pump', 'compressor'].includes(q.type))) put(`Stop ${e.fullTag}`, 'FGS', 'Fire or gas confirmed in the area'); }
  for (const e of r.equipment.filter(q => ['pump', 'compressor'].includes(q.type))) if (m.has(`Stop ${e.fullTag}`)) put(`Stop ${e.fullTag}`, 'HS-ESD', 'Emergency stop at the operator desk');
  for (const l of r.lines) for (const it of l.items.filter(q => q.kind === 'sdv')) if (m.has(`Close ${it.tag}`)) put(`Close ${it.tag}`, 'HS-ESD', 'Emergency stop at the operator desk');
  return [...m].map(([effect, causes]) => ({ effect, causes })).sort((a, b) => a.effect.localeCompare(b.effect, 'en', { numeric: true }));
}
