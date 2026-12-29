/** Consistency checks across the model. */
import { bodies } from './place';
import type { Project } from './types';
import { isIsland, isNode, isTank } from './types';
import { CATALOG } from './catalog';
import { resolve } from './resolve';
import { legs, legTag, piping } from './piping';
import { elbow, flangeRating } from './data';
import { dist } from './router';
import { pumpHydraulics } from './hydraulics';
import { controlValves } from './cv';
import { openCases, relief } from './relief';
import { fire } from './fire';
import { hac } from './hac';
import { farmChecks } from './tankfarm';
import { aviaChecks } from './avia';
import { site } from './site';
import { rule } from './ruleset';
import { lostBom } from './isoedit';
import { C } from './checkutil';

export interface Issue { level: 'error' | 'warning' | 'info'; area: string; subject: string; text: string }
export interface Balance { tag: string; in: number; out: number; diff: number; comps: { name: string; in: number; out: number }[]; ok: boolean; reactive: boolean; /** why in and out need not match */ free?: string }

export function balances(p: Project): Balance[] {
  return p.equipment.filter(e => e.type !== 'bl_in' && e.type !== 'bl_out' && !isIsland(e.type)).map(e => {
    const i = p.lines.filter(l => l.to.eq === e.id), o = p.lines.filter(l => l.from.eq === e.id);
    const sum = (ls: typeof i) => ls.reduce((s, l) => s + l.stream.flow, 0), a = sum(i), b = sum(o), names = [...new Set([...i, ...o].flatMap(l => Object.keys(l.stream.comp)))];
    const comps = names.map(name => ({ name, in: i.reduce((s, l) => s + (l.stream.comp[name] ?? 0), 0), out: o.reduce((s, l) => s + (l.stream.comp[name] ?? 0), 0) }));
    const turn = e.type === 'tee' && e.params.turn === 1, max = (ls: typeof i) => Math.max(0, ...ls.map(l => l.stream.flow)), free = isTank(e.type) && p.industry === 'Aviation fuel' ? 'Storage: receipt and delivery run at different times' : turn && Math.abs(max(i) - max(o)) <= 0.005 * max(i) ? 'Branches used one at a time' : undefined, reactive = e.type === 'reactor' || e.type === 'heater', bad = (x: number, y: number) => Math.abs(x - y) > 0.005 * Math.max(a, 1);
    return { tag: e.tag, in: a, out: b, diff: b - a, comps, reactive, ...(free && { free }), ok: !!free || !bad(a, b) && (reactive || comps.every(c => !bad(c.in, c.out))) };
  });
}

export function checks(p: Project, withPiping = true): Issue[] {
  const r = resolve(p), out: Issue[] = [], add = (level: Issue['level'], area: string, subject: string, text: string) => out.push({ level, area, subject, text });
  const tags = new Map<string, number>(); p.equipment.forEach(e => tags.set(e.tag, (tags.get(e.tag) ?? 0) + 1));
  for (const [t, n] of tags) if (n > 1) add('error', 'Tags', t, `Tag is used ${n} times`);
  for (const b of balances(p)) if (b.in && b.out && !b.ok) { const c = b.comps.filter(q => Math.abs(q.in - q.out) > 0.005 * b.in).map(q => q.name); add('error', 'Mass balance', b.tag, `In ${C(b.in)} kg/h, out ${C(b.out)} kg/h${!b.reactive && c.length ? `; ${c.join(', ')} not closed` : ''}`); }
  for (const l of r.lines) { const s = Object.values(l.stream.comp).reduce((a, b) => a + b, 0); if (s && Math.abs(s - l.stream.flow) > 0.005 * l.stream.flow) add('warning', 'Streams', `Stream ${l.no}`, `Components add up to ${C(s)} kg/h, total is ${C(l.stream.flow)} kg/h`); }
  for (const e of p.equipment) {
    const c = CATALOG[e.type], used = new Set(p.lines.flatMap(l => [l.from, l.to].filter(q => q.eq === e.id).map(q => q.port)));
    if (e.type === 'tee') { if (used.size < 3) add('warning', 'Connections', e.tag, 'Tee has fewer than three connections'); continue; }
    const need = e.type === 'vessel_v' || e.type === 'vessel_h' ? ['in'] : e.type === 'reactor' ? ['in1', 'out'] : e.type === 'column' ? ['feed', 'ovhd', 'btms'] : c.ports.map(q => q.id);
    for (const q of need) if (!used.has(q)) add('warning', 'Connections', e.tag, `${c.ports.find(x => x.id === q)!.label} is not connected`);
  }
  for (const c of r.calcs) if (c.warn) add('warning', 'Sizing', c.subject, `${c.title}: ${c.warn}`);
  for (const l of r.lines) {
    const rate = flangeRating(l.mat.includes('316') ? 'SS' : 'CS', l.rating, l.dt);
    if (Number.isNaN(rate) || rate < l.dp) add('error', 'Piping class', l.tag, `Design ${C(l.dp)} barg at ${l.dt} degC exceeds the Class ${l.rating} rating`);
    if (!l.adequate) add('warning', 'Line sizing', l.tag, 'Outside the velocity, pressure-drop or wall-thickness criteria; use parallel lines or a larger size');
  }
  // Relief
  const rf = relief(p);
  for (const m of rf.missing) add('error', 'Relief', m.subject, m.text);
  for (const d of rf.devices) { for (const c of openCases(d)) add('info', 'Relief', d.tag, `${c.name}: ${c.why}`); if (!d.isVent && !d.gov && !openCases(d).length) add('warning', 'Relief', d.tag, 'No case gives a load for this valve'); }
  for (const i of p.instruments) if (/(IC|IC[A-Z]?)$/.test(i.fn) && i.loc === 'dcs' && !i.acts) add('warning', 'Control', `${i.fn}-${i.loop}`, 'Controller has no final element');
  for (const l of p.lines) for (const i of l.items) if (i.kind === 'cv' && !p.instruments.some(q => q.acts === i.tag)) add('warning', 'Control', i.tag, 'No controller drives this control valve');
  // Fire protection
  for (const i of fire(p).issues) add(i.level, 'Fire protection', i.subject, i.text);
  for (const i of farmChecks(p)) add(i.level, 'Tank farm', i.subject, i.text);
  for (const i of aviaChecks(p)) add(i.level, 'Aviation fuel', i.subject, i.text);
  for (const i of site(p).issues) add(i.level, 'Site', i.subject, i.text);
  // Layout
  const access = rule(p, 'lay.access');
  const majors = r.equipment.filter(e => !isNode(e.type));
  for (let i = 0; i < majors.length; i++) for (let j = i + 1; j < majors.length; j++) {
    const a = majors[i], b = majors[j]; let min = Infinity, over = false;
    for (const x of bodies(a)) for (const y of bodies(b)) { const dx = Math.max(0, x.min[0] - y.max[0], y.min[0] - x.max[0]), dy = Math.max(0, x.min[1] - y.max[1], y.min[1] - x.max[1]), dz = Math.max(0, x.min[2] - y.max[2], y.min[2] - x.max[2]); min = Math.min(min, Math.hypot(dx, dy)); if (!dx && !dy && !dz) over = true; }
    if (over) add('error', 'Layout', `${a.tag} / ${b.tag}`, 'Equipment envelopes overlap');
    else if (min < access && Math.abs(a.el - b.el) < 1) add('warning', 'Layout', `${a.tag} / ${b.tag}`, `Clear distance ${min.toFixed(1)} m is below ${access} m access`);
  }
  if (withPiping) {
    const pp = piping(p);
    for (const b of lostBom(p)) add('warning', 'Isometrics', b.line, b.item ? `A quantity set by hand for ${b.item.toLowerCase()} no longer has a matching item. Check the bill of material` : 'Hand changes belong to a pipe that no longer exists');
    for (const i of hac(p).issues) add(i.level, 'Hazardous areas', i.subject, i.text);
    for (const v of controlValves(p)) if (v.warn) add('warning', 'Control valves', v.tag, v.warn);
    for (const h of pumpHydraulics(p)) if (h.calc.warn) add('warning', 'Pump hydraulics', h.pump.tag, h.calc.warn);
    for (const c of pp.clashes) add(c.hard ? 'error' : 'warning', 'Clash', `${c.a} / ${c.b}`, `${c.hard ? 'Hard clash' : 'Clearance below 25 mm'} at E ${c.at[0].toFixed(1)}, N ${c.at[1].toFixed(1)}, EL ${c.at[2].toFixed(1)}`);
    for (const q of [...pp.runs.values()].flatMap(legs)) { if (q.fallback) add('error', 'Routing', legTag(q), 'No clear route found; shown on a default path'); { const e = 2 * elbow(q.line.size) / 1000, short = q.pts.slice(2, -1).filter((v, i) => dist(v, q.pts[i + 1]) < e - 0.001).length; if (short) add('warning', 'Routing', legTag(q), `${short} offset${short > 1 ? 's' : ''} too short for back-to-back long-radius elbows`); }
      if (q.line.toEq.spared && !q.name && q.line.toEq.type === 'pump' || q.line.fromEq.spared && !q.name && q.line.fromEq.type === 'pump') { if (!q.taps.some(t => t.kind === 'tee')) add('warning', 'Routing', legTag(q), 'No straight pipe left for the tee to the standby pump'); }
      if (q.unplaced.length) add('warning', 'Routing', legTag(q), `Not enough straight pipe for ${q.unplaced.map(i => i.tag).join(', ')}`); }
  }
  return out.sort((a, b) => 'ewi'.indexOf(a.level[0]) - 'ewi'.indexOf(b.level[0]));
}
