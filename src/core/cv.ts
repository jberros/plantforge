/** Control valves checked with the pipe as routed. */
import type { LineItem, Project } from './types';
import { resolve, type CalcRow, type CalcSheet, type RLine } from './resolve';
import { piping } from './piping';
import { friction } from './hydraulics';
import { npsLabel } from './data';
import { gasShare, turndown, valveCase, FL, XT, type Point, type ValveCase } from './valve';
import * as C from './calc';

export interface Valve extends ValveCase { tag: string; warn?: string; info?: string; calc: CalcSheet }
const memo = new WeakMap<Project, Valve[]>(), f = C.sig, pct = (x: number) => `${Math.round(x)} %`;
export const flowState = (q: Point, phase: string) => phase === 'V' ? q.f.choked ? 'Choked' : 'Subcritical' : q.f.flashing ? q.f.choked ? 'Choked, flashing' : 'Flashing' : q.f.choked ? 'Choked, cavitating' : (q.f.sigma ?? 9) < 1.7 && q.p1 > 2 ? 'Cavitation likely' : 'Turbulent';
export function controlValves(p: Project): Valve[] {
  const hit = memo.get(p); if (hit) return hit; const r = resolve(p), pp = piping(p), low = turndown(p) / 100;
  const at = (l: RLine, i: LineItem) => { const g = pp.runs.get(l.id)!, q = g.placed.find(x => x.item.id === i.id); return q ? { f: q.s / Math.max(0.1, g.length), z: q.at[2] } : { f: i.side === 'from' ? 0.1 : 0.9, z: g.pts[i.side === 'from' ? 0 : g.pts.length - 1][2] }; };
  const loss = (l: RLine, x: number) => friction(pp.runs.get(l.id)!, x).dp;
  const out = r.lines.flatMap(l => l.items.filter(i => i.kind === 'cv').map((i): Valve => {
    const c = valveCase(r, l, i, { at, loss }, low, gasShare(r, l), l.valves[i.tag].pick), { min, norm, max } = c.points, s = c.sys, ph = l.stream.phase, w: string[] = [], n: string[] = [];
    if (max.dp < 0.2) w.push(max.dp <= 0.05 ? `No pressure is left for the valve at 110 % flow (${f(max.dp)} bar). Raise the pressure at ${s.source} or lower it at ${s.dest}` : `Only ${f(max.dp)} bar is left for the valve at 110 % flow, so it controls poorly`);
    else if (max.travel > 92) w.push(`Needs ${pct(max.travel)} travel at 110 % flow. Choose a larger valve`);
    if (min.travel < 10 && max.dp >= 0.2) w.push(`Only ${pct(min.travel)} open at ${pct(low * 100)} flow. Use a smaller trim or split range`);
    if (max.mach !== undefined && max.mach > 0.3) w.push(`Outlet reaches Mach ${f(max.mach)}. Use a larger body or an expander`); if (ph === 'L' && max.v > 10 && !max.f.flashing) w.push(`Outlet velocity is ${f(max.v)} m/s. Use a larger body`);
    const st = flowState(max, ph); if (/cavit/i.test(st)) n.push('Cavitation: ask for anti-cavitation or multi-stage trim'); if (/flash/i.test(st)) n.push('Liquid flashes: hardened trim, angle body or larger outlet pipe'); if (ph === 'V' && max.dp / max.p1 > 0.4) n.push('High pressure drop: ask the maker for a noise calculation'); if (s.assumed) n.push(`Pressure at ${s.dest} is not known, so the drop is assumed. Enter it on the PFD`); if (ph === 'M') n.push('Two-phase inlet: gas and liquid coefficients are added, which is on the safe side');
    const row = (label: string, value: number | string, unit = '', note = ''): CalcRow => ({ label, value: typeof value === 'number' ? f(value) : value, unit, note }), tri = (g: (q: Point) => string) => `${g(min)} / ${g(norm)} / ${g(max)}`;
    const rows = [row('Line', l.tag), row('Upstream', s.source, '', `${f(s.pUp)} barg at 110 % flow`), row('Downstream', s.dest, '', s.pDown === null ? 'Pressure not known' : `${f(s.pDown)} barg`), row('Pipe losses at 110 %, before / after', `${f(s.upLoss)} / ${f(s.downLoss)}`, 'bar', s.equip ? `Includes ${f(s.equip)} bar assumed for exchangers and filters` : ''), row('Static lift', s.lift, 'm'),
      ...(ph === 'L' ? [row('Vapour pressure', s.pv.p, 'bar(a)', s.pv.why)] : []), row(`Flow at ${pct(low * 100)} / 100 % / 110 %`, tri(q => f(q.flow)), 'kg/h'), row('Inlet pressure', tri(q => f(q.p1)), 'bar(a)'), row('Outlet pressure', tri(q => f(q.p2)), 'bar(a)'), row('Pressure drop', tri(q => f(q.dp)), 'bar', s.assumed ? 'Assumed: greater of 0.7 bar or 25 % of inlet' : 'From the routed pipe'), row('Limit for choked flow', max.f.dpMax, 'bar', ph === 'V' ? `xT ${XT}` : `FL ${FL}`), row('Flow at 110 %', st), row('Required Cv', tri(q => f(q.f.cv))), row('Selected body', `NPS ${npsLabel(c.pick.body)}`, '', c.pick.auto ? '' : 'Set by hand'), row('Rated Cv', c.pick.rated, '', c.pick.rated < c.pick.full ? `Reduced trim; full trim ${f(c.pick.full)}` : 'Full trim'), row('Travel', tri(q => pct(q.travel)), '', 'Equal percentage, range 50:1'), row('Outlet velocity at 110 %', max.v, 'm/s', max.mach !== undefined ? `Mach ${f(max.mach)}` : '')];
    return { ...c, tag: i.tag, warn: w.length ? `${w.join('. ')}.` : undefined, info: n.length ? `${n.join('. ')}.` : undefined, calc: { id: `CV-${i.tag}`, subject: i.tag, title: 'Control valve sizing', ref: 'IEC 60534-2-1 with the pressures of the routed system', rows, result: `NPS ${npsLabel(c.pick.body)}, rated Cv ${f(c.pick.rated)}, ${pct(norm.travel)} open at normal flow${n.length ? `. ${n.join('. ')}` : ''}`, warn: w.length ? `${w.join('. ')}.` : undefined } };
  })); memo.set(p, out); return out;
}
