/** Pump suction and discharge hydraulics from the routed pipe: NPSH available, system curve, pressure left for control. */
import type { Project } from './types';
import { TANKER, isNode, isTank } from './types';
import { resolve, type CalcRow, type CalcSheet, type REq, type RLine } from './resolve';
import { legs, piping, type Leg } from './piping';
import { isVessel } from './catalog';
import * as C from './calc';

/** Equivalent lengths in pipe diameters (Crane TP-410 order of magnitude) */
const EQ: Record<string, number> = { gate: 8, ball: 3, globe: 340, butterfly: 45, check: 100, strainer: 250, sdv: 3, fe: 60, blind: 2, elbow: 16, tee: 60, entry: 25, reducer: 15 };
/** Friction pressure loss of a leg at `x` times normal flow, bar; control valves are left out */
export function friction(g: Leg, x = 1): { dp: number; Le: number } {
  const l = g.line, id = (l.od - 2 * l.thk) / 1000, n = g.placed.concat(g.unplaced.map(i => ({ item: i }) as Leg['placed'][number])).reduce((s, q) => s + (EQ[q.item.kind] ?? 0), 0) + (g.pts.length - 2) * EQ.elbow + g.taps.filter(t => t.kind === 'tee').length * 20 + g.reducers.length * EQ.reducer + (g.ends.from.k === 'tee' ? EQ.tee : 0);
  const Le = g.length + n * id, h = C.hydraulics(l.stream.flow * x, l.rho, l.stream.mu, id * 1000); return { dp: h.dp100 * Le / 100, Le };
}
/** Vapour pressure at pump suction, bar(a), and where it comes from */
function vapourPressure(l: RLine, src: REq | undefined, pAbs: number): { p: number; why: string } {
  const s = l.stream; if (s.pv !== undefined) return { p: s.pv, why: 'Entered' };
  const t = s.t, water = 0.0061078 * Math.exp(17.27 * t / (t + 237.3)) * 1, tot = Object.values(s.comp).reduce((a, b) => a + b, 0), aq = !tot && l.fluid !== 'PL' || (s.comp.Water ?? 0) + (s.comp['Cooling water'] ?? 0) > 0.5 * tot;
  if (aq) return { p: Math.min(pAbs, water), why: 'Water at the stream temperature' };
  if (src && isVessel(src.type)) return { p: pAbs, why: 'Liquid at its boiling point in the vessel' };
  return { p: Math.min(pAbs, 0.7), why: 'Assumed 0.7 bar(a) for stabilised hydrocarbon' };
}
/** Lowest working level above grade, m */
const lowLevel = (e: REq) => isTank(e.type) ? e.el + (e.dims.hmin ?? 1) : e.type === 'unload' ? e.el + TANKER : e.type === 'vessel_h' ? e.el + e.dims.h0 + 0.2 * e.dims.D : e.el + e.dims.h0 + 0.3;

export interface PumpHyd {
  pump: REq; npsha: number; npshr: number; ok: boolean; level: number; centre: number; pSrc: number; pv: number; sucLoss: number; suctionP: number;
  /** Rated point */ q: number; head: number; shutoff: number;
  /** Discharge side at rated flow, bar */ disLoss: number; equipLoss: number; cv: number | null; destP: number | null; destEl: number; destTag: string; static: number;
  curve: (q: number) => number; system: (q: number) => number; calc: CalcSheet;
}
const memo = new WeakMap<Project, PumpHyd[]>();
export function pumpHydraulics(p: Project): PumpHyd[] {
  const h = memo.get(p); if (h) return h; const r = resolve(p), pp = piping(p), f = C.sig, out: PumpHyd[] = [];
  const row = (label: string, value: number | string, unit = '', note = ''): CalcRow => ({ label, value: typeof value === 'number' ? f(value) : value, unit, note });
  for (const e of r.equipment.filter(x => x.type === 'pump')) {
    const s = r.lines.find(l => l.to.eq === e.id), d = r.lines.find(l => l.from.eq === e.id); if (!s || !d) continue;
    const src = r.eq.get(s.from.eq), known = src && !isNode(src.type) && src.type !== 'pump', rho = s.rho, g = C.G, m = (bar: number) => bar * 1e5 / (rho * g), centre = e.el + 0.85, sz = pp.runs.get(s.id)!;
    const worst = Math.max(...legs(sz).map(x => friction(x, 1.1).dp)) + (sz.spare ? friction({ ...sz, placed: [], unplaced: [], taps: [], reducers: [] }, 1.1).dp * 0.5 : 0), entry = 0.5 * rho * (s.hyd.v * 1.1) ** 2 / 1e5;
    const pSrc = known ? (isTank(src.type) || src.type === 'unload' ? 0 : src.opP) : s.stream.p, pAbs = pSrc + C.PATM, level = known ? lowLevel(src) : centre, vp = vapourPressure(s, known ? src : undefined, pAbs), loss = worst + (known ? entry : 0);
    const npsha = m(pAbs - vp.p) + level - centre - m(loss), npshr = e.params.npshr ?? 3, suctionP = pSrc + (level - centre) * rho * g / 1e5 - loss;
    // Discharge: follow the line through exchangers, filters and tees to the first vessel, tank or battery limit
    let l: RLine | undefined = d, dis = 0, eqp = 0, hasCv = false, dest: REq | undefined, destEl = centre;
    for (let i = 0; l && i < 10; i++) { const run = pp.runs.get(l.id)!; dis += friction(run, 1.1).dp; hasCv ||= l.items.some(q => q.kind === 'cv'); dest = r.eq.get(l.to.eq)!; destEl = run.pts.at(-1)![2]; if (!['hx', 'filter', 'aircooler', 'tee', 'heater'].includes(dest.type)) break; if (dest.type !== 'tee') eqp += dest.type === 'filter' ? 1 : 0.5; const id: string = dest.id, pt: string = l.to.port; l = r.lines.filter(q => q.from.eq === id && (dest!.type !== 'hx' || q.from.port.slice(0, 2) === pt.slice(0, 2))).sort((a, b) => b.stream.flow - a.stream.flow)[0]; }
    const q = e.dims.q, H = e.dims.head, disP = suctionP + H * rho * g / 1e5, atVessel = dest && !isNode(dest.type), destP = atVessel ? (isTank(dest!.type) ? 0 : dest!.opP) : null, lift = (destEl - centre) * rho * g / 1e5, arrive = disP - dis - eqp - lift, cv = destP === null ? null : arrive - destP;
    const stat = m((destP ?? arrive) - pSrc) + destEl - level, k = Math.max(0, H - stat) / (q * q), shutoff = 1.2 * H;
    const rows = [row('Source', known ? src.tag : s.fromEq.tag), row('Pressure at source', pAbs, 'bar(a)'), row('Vapour pressure', vp.p, 'bar(a)', vp.why), row('Lowest liquid level', level, 'm EL', known ? 'Low working level' : 'Not known at the battery limit'), row('Pump centreline', centre, 'm EL'), row('Suction pipe', sz.length, 'm', 'Routed length; the longer of the two pump branches governs'), row('Suction loss at 110 % flow', loss, 'bar'),
      row('NPSH available', npsha, 'm'), row('NPSH required', npshr, 'm', e.params.npshr === undefined ? 'Assumed; vendor to confirm' : 'Input'), row('Margin', npsha - npshr, 'm', '1 m wanted'), row('Discharge loss at 110 % flow', dis, 'bar'), row('Exchangers and filters', eqp, 'bar', 'Assumed 0.5 bar each, filter 1 bar'), row('Static lift to destination', destEl - centre, 'm'),
      cv === null ? row(`Pressure delivered at ${dest?.tag ?? 'end'}`, arrive, 'barg') : row(`Left for the control valve to ${dest!.tag}`, cv, 'bar')];
    const ok = npsha - npshr >= 1 - 1e-9, warn = !ok ? `NPSH margin is ${f(npsha - npshr)} m. Raise the source vessel, shorten or enlarge the suction line, or choose a pump with lower NPSH required.` : cv !== null && cv < (hasCv ? 0.5 : 0) ? `Only ${f(cv)} bar is left at the destination. Raise the discharge pressure of stream ${d.no}.` : undefined;
    out.push({ pump: e, npsha, npshr, ok, level, centre, pSrc, pv: vp.p, sucLoss: loss, suctionP, q, head: H, shutoff, disLoss: dis, equipLoss: eqp, cv, destP, destEl, destTag: dest?.tag ?? '', static: stat, curve: x => shutoff - (shutoff - H) * (x / q) ** 2, system: x => stat + k * x * x,
      calc: { id: `HYD-${e.tag}`, subject: e.tag, title: 'Pump suction and discharge hydraulics', ref: 'Darcy-Weisbach on the routed pipe with equivalent lengths', rows, result: `NPSH available ${f(npsha)} m against ${f(npshr)} m required; ${cv === null ? `delivers ${f(arrive)} barg at the battery limit` : `${f(cv)} bar left for control`}`, warn } });
  }
  memo.set(p, out); return out;
}
