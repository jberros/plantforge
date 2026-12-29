/** Aviation fuel: apron hydrant system, fuel quality, product recovery, vehicles and airport fire cover.
 *  Numbers marked assumed are starting points. The operator's standard and the authority decide. */
import type { AviaConfig, Project, Stand, StandCode } from './types';
import { isTank } from './types';
import { resolve, type CalcRow, type CalcSheet, type REq, type RLine } from './resolve';
import { filterKind } from './catalog';
import { piping } from './piping';
import { sourceMax } from './relief';
import { grow, onRing, type Rect } from './fire';
import { gradeOf, lineGrade, type Grade } from './hazard';
import { rule } from './ruleset';
import { flangeRating, nextMotor, npsLabel, od, pipeMass, wall } from './data';
import { hydraulics, pumpPower, sig as f } from './calc';

export type { Grade } from './hazard';
export const GRADE: Record<Grade, string> = { jet: 'Jet A-1', avgas: 'Avgas 100LL' };

// ---------------------------------------------------------------- Aircraft
/** Largest aircraft of each ICAO code letter: span and length, m; fuselage width; fuelling point behind the nose and beside the centreline */
export const PLANE: Record<StandCode, { span: number; len: number; body: number; back: number; side: number; gap: number; like: string; pits: number; rff: number }> = {
  T: { span: 28.5, len: 33, body: 2.8, back: 14, side: 7, gap: 4.5, like: 'ATR 72, Dash 8', pits: 0, rff: 6 },
  C: { span: 36, len: 44.5, body: 4, back: 19, side: 9, gap: 4.5, like: 'A320, B737', pits: 1, rff: 7 }, D: { span: 52, len: 55, body: 5.6, back: 24, side: 12, gap: 7.5, like: 'B767, A300', pits: 1, rff: 8 },
  E: { span: 65, len: 74, body: 6.2, back: 31, side: 13, gap: 7.5, like: 'A330, A350, B777, B787', pits: 2, rff: 9 }, F: { span: 80, len: 76.3, body: 7.2, back: 33, side: 15, gap: 7.5, like: 'A380, B747-8', pits: 2, rff: 10 },
};
/** Rescue and fire fighting by aerodrome category, ICAO Annex 14 table for foam of performance level B: water L, foam solution L/min, powder kg, vehicles */
export const RFF: Record<number, [number, number, number, number]> = { 6: [7900, 4000, 225, 2], 7: [12100, 5300, 225, 2], 8: [18200, 7200, 450, 3], 9: [24300, 9000, 450, 3], 10: [32300, 11200, 450, 3] };
/** Aircraft size in words for tables */
export const codeName = (c: StandCode) => c === 'T' ? 'C, turboprop' : c;
export const flowOf = (p: Project, s: Stand) => s.flow ?? rule(p, `av.flow${s.code}`);
export const pitsOf = (s: Stand) => s.pits ?? PLANE[s.code].pits;

// ---------------------------------------------------------------- Layout
type Pt = [number, number];
export interface Bay { stand: Stand; e: number; w: number; nose: number; flow: number; pits: Pit[]; rate: number }
export interface Pit { tag: string; e: number; n: number; s: number; on: Pt; len: number; nps: number; flow: number }
export interface Chamber { tag: string; e: number; n: number; s: number | null; valves: number; what: string }
export interface Section { name: string; from: number; to: number; stands: string[] }
export interface HydCase { name: string; low: number; at: string; vmax: number; q: number; served: number }
export interface Hydrant {
  line: RLine; src: REq; bays: Bay[]; /** stands with hydrant pits */ wet: Bay[]; ring: Rect; P: number; edge: Rect; /** terminal front */ face: number;
  feeds: { tag: string; pts: Pt[]; len: number; s: number }[]; chambers: Chamber[]; sections: Section[];
  drains: { tag: string; e: number; n: number }[]; vents: { tag: string; e: number; n: number }[]; esd: { tag: string; e: number; n: number }[]; fire: { tag: string; e: number; n: number }[]; wheeled: { tag: string; e: number; n: number }[];
  nps: number; id: number; ownNps: boolean; together: number; busy: string[]; demand: number; supply: number; cases: HydCase[]; flush: number; volume: number;
  surge: { a: number; tp: number; tc: number; dv: number; dp: number; one: number; shut: number; by: string; peak: number }; dp: number; rating: number; test: number; area: number; cp: number; toBldg: number; calcs: CalcSheet[];
}
const memo = new WeakMap<Project, Hydrant | null>();
export function hydrant(p: Project): Hydrant | null { if (memo.has(p)) return memo.get(p)!; const v = design(p); memo.set(p, v); return v; }
const len = (q: Pt[]) => q.slice(1).reduce((s, b, i) => s + Math.hypot(b[0] - q[i][0], b[1] - q[i][1]), 0), r1 = (x: number) => Math.round(x * 10) / 10;

/** Pressures (bar, relative to node 0) and flows (m3/s) in a looped main, Darcy-Weisbach */
export function loop(n: number, pipes: { a: number; b: number; L: number }[], draw: number[], id: number, rho: number, mu: number): { p: number[]; q: number[] } {
  const A = Math.PI * (id / 1000) ** 2 / 4, k = (q: number) => { const h = hydraulics(Math.max(1e-5, Math.abs(q)) * 3600 * rho, rho, mu, id); return h.dp100 / 100 / Math.max(1e-5, Math.abs(q)); };
  let q = pipes.map(() => A), P = Array(n).fill(0) as number[];
  for (let it = 0; it < 80; it++) {
    const M = Array.from({ length: n - 1 }, () => Array(n).fill(0) as number[]), g = pipes.map((x, i) => 1 / (k(q[i]) * Math.max(0.1, x.L)));
    pipes.forEach(({ a, b }, i) => { for (const [m, o] of [[a, b], [b, a]]) if (m) { M[m - 1][m - 1] += g[i]; if (o) M[m - 1][o - 1] -= g[i]; } });
    for (let i = 1; i < n; i++) { M[i - 1][n - 1] = -(draw[i] ?? 0); if (!M[i - 1][i - 1]) M[i - 1][i - 1] = 1; }
    for (let i = 0; i < n - 1; i++) { let m = i; for (let j = i + 1; j < n - 1; j++) if (Math.abs(M[j][i]) > Math.abs(M[m][i])) m = j; [M[i], M[m]] = [M[m], M[i]]; const v = M[i][i] || 1e-12; for (let j = i + 1; j < n - 1; j++) { const t = M[j][i] / v; if (t) for (let c = i; c < n; c++) M[j][c] -= t * M[i][c]; } }
    const x = Array(n - 1).fill(0) as number[]; for (let i = n - 2; i >= 0; i--) { let s = M[i][n - 1]; for (let c = i + 1; c < n - 1; c++) s -= M[i][c] * x[c]; x[i] = s / (M[i][i] || 1e-12); }
    P = [0, ...x]; let err = 0; q = pipes.map(({ a, b }, i) => { const w = (P[a] - P[b]) * g[i], z = it ? (w + q[i]) / 2 : w; err = Math.max(err, Math.abs(z - q[i])); return z; }); if (err < 1e-7) break;
  }
  return { p: P, q };
}

function design(p: Project): Hydrant | null {
  const c = p.avia?.hydrant; if (!c || !c.stands.length) return null; const r = resolve(p), src = r.eq.get(c.source), line = r.lines.find(l => l.to.eq === c.source); if (!src || !line || src.type !== 'bl_out') return null;
  const rho = line.rho, mu = line.stream.mu, supply = line.stream.flow / rho * 1000 / 60, minPit = rule(p, 'av.pit'), vmax = rule(p, 'av.vmax');
  // Stands from west to east
  const big = Math.max(...c.stands.map(s => PLANE[s.code].len)), nose = c.n + 12 + big, deep = Math.max(...c.stands.filter(pitsOf).map(s => PLANE[s.code].back), 0), yN = nose - deep - 12, place: { stand: Stand; e: number; w: number }[] = []; let x = c.e; for (const stand of c.stands) { const w = PLANE[stand.code].span + PLANE[stand.code].gap; place.push({ stand, e: x + w / 2, w }); x += w; }
  const piped = place.filter(q => pitsOf(q.stand)); if (!piped.length) return null; // the ring only passes the stands that have pits
  const width = x - c.e, ring: Rect = { x0: piped[0].e - piped[0].w / 2 + 4, x1: piped.at(-1)!.e + piped.at(-1)!.w / 2 - 4, y0: c.n + 5, y1: yN }, W = ring.x1 - ring.x0, H = ring.y1 - ring.y0, P = 2 * (W + H), sN = (e: number) => W + H + ring.x1 - e;
  const all: Bay[] = place.map(({ stand, e, w }) => {
    const a = PLANE[stand.code], n = pitsOf(stand), flow = flowOf(p, stand), py = nose - a.back;
    const off = !n ? [] : n === 1 ? [a.side] : n === 2 ? [-a.side, a.side] : n === 3 ? [-a.side, a.side, a.side + 7] : [-a.side - 7, -a.side, a.side, a.side + 7], q = flow / Math.max(1, n);
    const nps = [6, 8].find(s => q / 60000 / (Math.PI * ((od(s) - 2 * wall(s, '40')) / 1000) ** 2 / 4) <= 3.5) ?? 8;
    return { stand, e, w, nose, flow, rate: q, pits: off.map((o, i): Pit => ({ tag: `HP-${stand.name}${n > 1 ? 'ABCD'[i] : ''}`, e: r1(e + o), n: r1(py), s: sN(e + o), on: [e + o, ring.y1], len: py - ring.y1, nps, flow: q })) };
  });
  const bays = all.filter(b => b.pits.length), edge: Rect = { x0: c.e, x1: c.e + width, y0: c.n, y1: nose + 8 }, face = edge.y1 + 12;
  // Two feeds run from the depot in separate trenches
  const feeds = [1, 2].map(i => { const e = ring.x0 + W * i / 3, o = 3 * (i - 1), back = c.n - 12 - o, pts: Pt[] = [[src.e, src.n + 0], [src.e + o, src.n], [src.e + o, back], [e, back], [e, ring.y0]]; return { tag: `Feed ${i}`, pts: pts.filter((q, k, a) => !k || Math.hypot(q[0] - a[k - 1][0], q[1] - a[k - 1][1]) > 0.01), len: 0, s: e - ring.x0 }; }); feeds.forEach(q => { q.len = len(q.pts); });
  // Valve chambers: three valves where a feed joins, one between groups of stands and at both ends of the north leg
  const chambers: Chamber[] = [], put = (s: number | null, at: Pt, valves: number, what: string) => chambers.push({ tag: '', e: r1(at[0]), n: r1(at[1]), s, valves, what }), group = Math.round(rule(p, 'av.valves'));
  for (const q of feeds) put(q.s, onRing(ring, q.s), 3, `${q.tag} joins the ring; one valve on each leg`); put(W + H - 6, onRing(ring, W + H - 6), 1, 'East end of the stand leg'); const cuts: number[] = [];
  for (let i = group; i < bays.length; i += group) { const s = sN(bays[i].e - bays[i].w / 2); cuts.push(s); put(s, onRing(ring, s), 1, `Between stands ${bays[i - 1].stand.name} and ${bays[i].stand.name}`); } put(2 * W + H + 6, onRing(ring, 2 * W + H + 6), 1, 'West end of the stand leg'); chambers.forEach((q, i) => { q.tag = `VC-${i + 1}`; });
  const vs = [...feeds.flatMap(q => [q.s - 3, q.s + 3]), W + H - 6, ...cuts, 2 * W + H + 6].sort((a, b) => a - b), within = (s: number, a: number, b: number) => b > a ? s > a && s < b : s > a || s < b;
  const sections: Section[] = vs.map((a, i) => { const b = vs[(i + 1) % vs.length]; return { a, b }; }).filter(q => ((q.b - q.a + P) % P) > 6.5).map((q, i) => ({ name: `Section ${i + 1}`, from: q.a, to: q.b, stands: bays.filter(b => b.pits.some(t => within(t.s, q.a, q.b))).map(b => b.stand.name) }));
  // Low points on the south corners, high points on the north corners, alternating in between
  const far = rule(p, 'av.slope'), low: Pt[] = [], high: Pt[] = [], along = (s0: number, L: number, a: 'L' | 'H', b: 'L' | 'H') => { let k = a === b ? 1 : 0; if (a === b && L <= far * 0.6) k = 0; while (k && L / (k + 1) > far || !k && a !== b && L > far && (k = 2)) k += 2; for (let i = 1; i <= k; i++) (((i % 2 === 1) === (a === 'L')) ? high : low).push(onRing(ring, s0 + L * i / (k + 1))); };
  low.push([ring.x0, ring.y0], [ring.x1, ring.y0]); high.push([ring.x1, ring.y1], [ring.x0, ring.y1]); along(0, W, 'L', 'L'); along(W, H, 'L', 'H'); along(W + H, W, 'H', 'H'); along(2 * W + H, H, 'H', 'L'); feeds.forEach(q => { const a = q.pts[q.pts.length - 3] ?? q.pts[0]; low.push([a[0], a[1]]); });
  // Which stands fuel at the same time: the largest flows, and every group of neighbours
  const N0 = c.together ?? Math.ceil(bays.length * 0.6), N = Math.min(bays.length, Math.max(1, Math.round(N0))), top = [...bays].sort((a, b) => b.flow - a.flow || Math.abs(b.e - src.e) - Math.abs(a.e - src.e)).slice(0, N), runs = (l: Bay[], n: number) => { const m = l.length - n; return [...new Set([0, Math.round(m / 2), m])].map(i => l.slice(i, i + n)); };
  const groups = c.peak && (Object.keys(PLANE) as StandCode[]).map(k => ({ l: bays.filter(b => b.stand.code === k), n: c.peak![k] ?? 0 })).map(g => ({ ...g, n: Math.min(g.n, g.l.length) })).filter(g => g.n > 0), mixed = groups?.length ? groups : null;
  const sets = mixed ? mixed.reduce<Bay[][]>((a, g) => a.flatMap(s => runs(g.l, g.n).map(r => [...s, ...r])), [[]]) : [top, ...bays.slice(0, bays.length - N + 1).map((_, i) => bays.slice(i, i + N))], sum = (s: Bay[]) => s.reduce((t, b) => t + b.flow, 0), busy = mixed ? sets.reduce((a, s) => sum(s) > sum(a) ? s : a) : top, demand = sum(busy);
  const nodes = [...feeds.map((q, i) => ({ s: q.s, feed: i, pit: null as Pit | null })), ...bays.flatMap(b => b.pits.map(t => ({ s: t.s, feed: -1, pit: t as Pit | null })))].sort((a, b) => a.s - b.s), FIT = 1.1;
  const run = (id: number, set: Bay[], shut: { feed?: number; section?: Section } = {}): { low: number; at: string; vmax: number; q: number; served: number } => {
    const pipes = nodes.map((a, i) => { const b = nodes[(i + 1) % nodes.length]; return { a: i + 1, b: (i + 1) % nodes.length + 1, L: ((b.s - a.s + P) % P) * FIT, s0: a.s, s1: b.s }; }).filter(q => { const z = shut.section; if (!z) return true; const m = [0.02, 0.25, 0.5, 0.75, 0.98].map(t => (q.s0 + ((q.s1 - q.s0 + P) % P) * t) % P); return !m.some(s => within(s, z.from + 0.5, z.to - 0.5)); }) as { a: number; b: number; L: number }[];
    nodes.forEach((q, i) => { if (q.feed >= 0 && q.feed !== shut.feed) pipes.push({ a: 0, b: i + 1, L: feeds[q.feed].len * FIT }); });
    const live = new Set([0]); for (let again = true; again;) { again = false; for (const q of pipes) if (live.has(q.a) !== live.has(q.b)) { live.add(q.a); live.add(q.b); again = true; } }
    const on = nodes.map((q, i) => q.pit && live.has(i + 1) && set.some(b => b.pits.includes(q.pit!)) && !(shut.section && within(q.s, shut.section.from, shut.section.to)) ? q.pit.flow / 60000 : 0), z = loop(nodes.length + 1, pipes.filter(q => live.has(q.a)), [0, ...on], id, rho, mu), Ax = Math.PI * (id / 1000) ** 2 / 4;
    let least = Infinity, at = '-'; nodes.forEach((q, i) => { if (!on[i]) return; const t = q.pit!, h = hydraulics(t.flow * 60 / 1000 * rho, rho, mu, od(t.nps) - 2 * wall(t.nps, '40')), v = line.stream.p + z.p[i + 1] - h.dp100 / 100 * (t.len * FIT + 8); if (v < least) { least = v; at = t.tag; } });
    return { low: least, at, vmax: Math.max(...z.q.map(q => Math.abs(q) / Ax)), q: on.reduce((a, b) => a + b, 0) * 60000, served: on.filter(Boolean).length };
  };
  const casesAt = (nps: number, quick = false): HydCase[] => { const id = od(nps) - 2 * wall(nps, '40'), worst = (name: string, o: Parameters<typeof run>[2]) => { const l = sets.map(s => run(id, s, o)).filter(q => q.served); if (!l.length) return []; const w = l.reduce((a, b) => b.low < a.low ? b : a); return [{ name, ...w, vmax: Math.max(...l.map(q => q.vmax)) }]; };
    return [...worst('All valves open', {}), ...feeds.flatMap((q, i) => worst(`${q.tag} shut`, { feed: i })), ...(quick ? [] : sections).flatMap(s => worst(`${s.name} shut`, { section: s }))]; };
  const sizes = [6, 8, 10, 12, 14, 16, 18, 20, 24], fits = (k: HydCase[]) => k.every(q => q.vmax <= vmax + 1e-6 && q.low >= minPit - 1e-6); let nps = c.nps ?? 24, cases: HydCase[] = []; if (!c.nps) for (const s of sizes) { if (s < 24 && !fits(casesAt(s, true))) continue; const k = casesAt(s); if (fits(k) || s === 24) { nps = s; cases = k; break; } } else cases = casesAt(nps);
  const id = od(nps) - 2 * wall(nps, '40'), Ax = Math.PI * (id / 1000) ** 2 / 4, laterals = bays.flatMap(b => b.pits), flush = Math.min(supply, demand) / 60000 / Ax, volume = (P + feeds.reduce((s, q) => s + q.len, 0)) * Ax + laterals.reduce((s, t) => s + t.len * Math.PI * ((od(t.nps) - 2 * wall(t.nps, '40')) / 1000) ** 2 / 4, 0);
  // Surge, first estimate
  const K = 1.3e9, E = 2.07e11, a = Math.sqrt(K / rho / (1 + K * (id / 1000) / (E * wall(nps, '40') / 1000))), L = Math.max(...feeds.map(q => q.len)) + P / 2, tp = 2 * L / a, tc = rule(p, 'av.close'), dv = cases[0].vmax, part = Math.min(1, tp / tc), dpS = rho * a * dv * part / 1e5, one = rho * a * Math.max(...laterals.map(t => t.flow)) / 60000 / Ax * part / 1e5, sh = sourceMax(r, line), peak = Math.max(sh.p, line.stream.p + dpS);
  const dt = Math.max(line.dt, 65), rating = flangeRating('CS', 150, dt), dp = Math.max(line.dp, Math.ceil(peak * 2) / 2), area = Math.PI * (od(nps) / 1000 * (P + feeds.reduce((s, q) => s + q.len, 0)) + laterals.reduce((s, t) => s + od(t.nps) / 1000 * t.len, 0)), toBldg = Math.min(...laterals.map(t => face - t.n));
  const tagAll = (pre: string, l: Pt[]) => l.map((q, i) => ({ tag: `${pre}-${i + 1}`, e: r1(q[0]), n: r1(q[1]) })), posts = (l: Bay[]) => l.map(b => [b.e - b.w / 2 + 1.5, edge.y1 - 2] as Pt), nf = Math.max(2, Math.ceil(width / rule(p, 'av.fh')) + 1);
  const row = (label: string, value: number | string, unit = '', note = ''): CalcRow => ({ label, value: typeof value === 'number' ? f(value) : value, unit, note });
  const calcs: CalcSheet[] = [
    { id: 'HYS-1', subject: 'Hydrant main', title: 'Size and pressure', ref: 'Darcy-Weisbach on the looped main, 10 % added for fittings', rows: [row('Stands fuelled together', busy.length, '', busy.map(b => b.stand.name).join(', ')), row('Flow for them', demand, 'L/min', `${f(demand * 0.06)} m3/h`), row('Flow of the supply stream', supply, 'L/min', `Stream ${line.no}`), row('Pressure at the depot outlet', line.stream.p, 'barg'), row('Main size', npsLabel(nps), 'NPS', c.nps ? 'Entered' : 'Smallest that meets every case'), row('Inside diameter', id, 'mm'), ...cases.map(q => row(q.name, `${f(q.low)} barg, ${f(q.vmax)} m/s`, '', `Lowest at ${q.at}, ${f(q.q)} L/min taken`)), row('Pressure wanted at a pit', minPit, 'barg'), row('Highest velocity allowed', vmax, 'm/s')], result: `NPS ${npsLabel(nps)} ring, ${f(P)} m, with two feeds`, warn: fits(cases) ? undefined : `${cases.filter(q => q.low < minPit || q.vmax > vmax).map(q => q.name).join(', ')}: ${cases.some(q => q.low < minPit) ? `pressure falls to ${f(Math.min(...cases.map(q => q.low)))} barg at the pit` : `velocity reaches ${f(Math.max(...cases.map(q => q.vmax)))} m/s`}. Use a larger main or a higher supply pressure.` },
    { id: 'HYS-2', subject: 'Hydrant main', title: 'Pressure surge, first estimate', ref: 'Joukowsky, reduced by the wave period over the closing time (Michaud)', rows: [row('Bulk modulus of the fuel', 1300, 'MPa', 'Assumed'), row('Wave speed', a, 'm/s'), row('Longest path', L, 'm', 'Longest feed and half the ring'), row('Wave period 2L/a', tp, 's'), row('Closing time', tc, 's', 'Design rule'), row('Velocity stopped, all pits together', dv, 'm/s'), row('Pressure rise, all pits together', dpS, 'bar'), row('Pressure rise, one dispenser', one, 'bar'), row('Pumps at shut-off', sh.p, 'barg', sh.by), row('Highest pressure', peak, 'barg'), row('Class 150 rating', rating, 'barg', `At ${dt} degC`)], result: `Highest pressure ${f(peak)} barg; system designed for ${f(dp)} barg`, warn: dp > rating ? `The system would see ${f(dp)} barg, above the Class 150 rating of ${f(rating)} barg. Close the valves more slowly, use a larger main, or fit surge absorbers.` : undefined },
  ];
  return { line, src, bays: all, wet: bays, ring, P, edge, face, feeds, chambers, sections, drains: tagAll('LPD', low), vents: tagAll('HPV', high), esd: tagAll('ESB', posts(bays)), fire: tagAll('AH', Array.from({ length: nf }, (_, i) => [edge.x0 + width * i / (nf - 1), edge.y1 + 3] as Pt)), wheeled: tagAll('AW', posts(all).map(q => [q[0], q[1] - 1.5] as Pt)), nps, id, ownNps: !!c.nps, together: busy.length, busy: bays.filter(b => busy.includes(b)).map(b => b.stand.name), demand, supply, cases, flush, volume, surge: { a, tp, tc, dv, dp: dpS, one, shut: sh.p, by: sh.by, peak }, dp, rating, test: Math.ceil(dp * 1.5 * 2) / 2, area, cp: area * rule(p, 'av.cp') / 1000, toBldg, calcs };
}

// ---------------------------------------------------------------- Fuel quality
export const isAviation = (p: Project) => p.industry === 'Aviation fuel' || !!p.avia;
export interface FlightRow { code: StandCode; stands: number; flights: number; each: number; volume: number }
/** Jet A-1 a day from the flights: stands of each size, the share in use, flights at each stand and fuel for each flight */
export function flightPlan(p: Project): { rows: FlightRow[]; busy: number; flights: number; volume: number } | null {
  const c = p.avia, s = c?.hydrant?.stands; if (!c?.flights || !s?.length) return null; const busy = c.busy ?? 100;
  const rows = (Object.keys(PLANE) as StandCode[]).flatMap(k => { const n = s.filter(q => q.code === k).length, per = c.flights![k] ?? 0; if (!n || !per) return []; const flights = n * busy / 100 * per, each = rule(p, `av.load${k}`); return [{ code: k, stands: n, flights, each, volume: flights * each }]; });
  return rows.length ? { rows, busy, flights: rows.reduce((a, q) => a + q.flights, 0), volume: rows.reduce((a, q) => a + q.volume, 0) } : null;
}
/** Sales a day, m3: entered, or for Jet A-1 worked out from the flights */
export const dailyOf = (p: Project, g: Grade): number | undefined => p.avia?.daily?.[g] ?? (g === 'jet' ? flightPlan(p)?.volume : undefined);
export interface TankQ { tank: REq; grade: Grade; floating: boolean; work: number; depth: number; settle: number; fill: number; ready: number; lasts: number | null }
/** Receipt, settling, test and delivery of each tank */
export function tankCycle(p: Project): TankQ[] {
  const r = resolve(p); return r.equipment.filter(e => isTank(e.type)).flatMap(e => {
    const grade = gradeOf(p, e.id); if (!grade) return []; const d = e.dims, floating = grade === 'jet' && e.type === 'tank', depth = d.hmax - d.hmin, settle = grade === 'avgas' ? depth * rule(p, 'av.settleAv') : floating ? rule(p, 'av.settleFloat') : depth * rule(p, 'av.settleJet');
    const q = Math.max(1e-6, ...r.lines.filter(l => l.to.eq === e.id).map(l => l.stream.flow / l.rho)), fill = d.work / q, day = dailyOf(p, grade); return [{ tank: e, grade, floating, work: d.work, depth, settle, fill, ready: fill + settle + rule(p, 'av.test'), lasts: day ? d.work / day * 24 : null }];
  });
}
export interface Stock { grade: Grade; tanks: number; work: number; daily?: number; days: number | null; /** stock with one tank out for cleaning */ less: number | null }
export const stock = (p: Project): Stock[] => (['jet', 'avgas'] as Grade[]).flatMap(g => { const t = tankCycle(p).filter(q => q.grade === g); if (!t.length) return []; const work = t.reduce((s, q) => s + q.work, 0), daily = dailyOf(p, g), big = Math.max(...t.map(q => q.work)); return [{ grade: g, tanks: t.length, work, daily, days: daily ? work / daily : null, less: daily ? (work - big) / daily : null }]; });
export interface Relax { filter: REq; time: number; need: number; to: string; volume: number; more: number }
/** Time the fuel spends in pipe between a filter and the next tank or tanker, for static charge */
export function relaxation(p: Project): Relax[] {
  const r = resolve(p), pp = piping(p), need = rule(p, 'av.relax'), o: Relax[] = [];
  for (const e of r.equipment.filter(q => filterKind(q))) {
    let l = r.lines.find(q => q.from.eq === e.id); if (!l) continue; const q0 = l.stream.flow / l.rho / 3600; let t = (e.dims.relax ?? 0) / q0, v = e.dims.relax ?? 0, end = '';
    for (let i = 0; l && i < 10; i++) { const c: RLine = l, A = Math.PI * ((c.od - 2 * c.thk) / 1000) ** 2 / 4, L = pp.runs.get(c.id)?.length ?? 0; v += A * L; t += A * L / (c.stream.flow / c.rho / 3600); const n: REq = r.eq.get(c.to.eq)!; end = n.tag; if (n.type !== 'tee') { if (filterKind(n) || n.type === 'pump') end = ''; break; } l = r.lines.filter(q => q.from.eq === n.id).sort((a, b) => (pp.runs.get(a.id)?.length ?? 0) - (pp.runs.get(b.id)?.length ?? 0))[0]; }
    if (!end) continue; const h = hydrant(p); if (h && end === h.src.tag) t += Math.min(...h.feeds.map(q => q.len)) * Math.PI * (h.id / 1000) ** 2 / 4 / (Math.max(1, h.demand) / 60000); o.push({ filter: e, time: t, need, to: end, volume: v, more: Math.max(0, (need - t) * q0) });
  }
  return o;
}
/** What a Jet A-1 or Avgas tank needs beyond an ordinary one */
export function aviaTankFacts(p: Project, e: REq): [string, string][] {
  const g = gradeOf(p, e.id); if (!g) return []; if (e.type === 'tank_h') return [['Grade', GRADE[g]], ['Floor', 'Sloped 1:100 to a sump at the low end'], ['Suction', '150 mm above the bottom, clear of the sump'], ['Fill pipe', 'To 150 mm from the bottom, with a diffuser'], ['Sampling', 'From the sump and by dip hatch'], ['Marking', 'Grade marking to EI 1542']];
  const c = Math.max(0, e.dims.D / 2 / 30);
  return [['Grade', GRADE[g]], ['Floor', `Cone down to a centre sump, 1:30 (${f(c * 1000)} mm)`], ['Suction', g === 'jet' ? 'Floating suction arm with position indicator, bonded to the shell' : 'Fixed, clear of the sump'], ['Inlet', 'Low, with a diffuser; below 1 m/s until covered'], ['Lining', 'Light-coloured epoxy to EI 1541 on floor, shell and roof'], ['Materials', 'No copper, zinc or cadmium in contact with the fuel'], ['Sampling', 'Sump line NPS 2 in stainless steel to the recovery vessel; top, middle and bottom samples'], ['Marking', 'Grade marking to EI 1542']];
}
/** The filter that a delivery passes last, and the one on the way into storage */
function filterBefore(p: Project, id: string, seen = new Set<string>()): boolean { if (seen.has(id)) return false; seen.add(id); const r = resolve(p); return r.lines.filter(l => l.to.eq === id).every(l => { const e = r.eq.get(l.from.eq)!; return filterKind(e) > 0 || !isTank(e.type) && e.type !== 'bl_in' && e.type !== 'unload' && filterBefore(p, e.id, seen); }); }

// ---------------------------------------------------------------- Recovery, sampling and vehicles
export interface Aux { tag: string; what: string; qty: number; size: string; spec: string; grade?: Grade; group: 'Recovery and sampling' | 'Hydrant system' | 'Vehicles' | 'Quality control' | 'Site'; motor?: number }
export interface Recovery { grade: Grade; vessel: string; volume: number; pump: string; q: number; motor: number; tanks: REq[]; filters: REq[] }
export function recovery(p: Project): Recovery[] {
  const r = resolve(p), v = rule(p, 'av.recover'), o: Recovery[] = [];
  for (const g of ['jet', 'avgas'] as Grade[]) { const tanks = r.equipment.filter(e => isTank(e.type) && gradeOf(p, e.id) === g), filters = r.equipment.filter(e => filterKind(e) && gradeOf(p, e.id) === g); if (!tanks.length) continue; const k = o.length + 1, vol = g === 'jet' ? v : Math.max(0.2, v / 2), q = g === 'jet' ? 6 : 3; o.push({ grade: g, vessel: `RV-${p.area + 80 + k}`, volume: vol, pump: `P-${p.area + 80 + k}`, q, motor: nextMotor(Math.max(1, pumpPower(q * 800, 800, 2.5, 0.35).bhp * 1.3)), tanks, filters }); }
  return o;
}
/** Fuelling vehicles for the busiest hour, one spare each */
export function fleet(p: Project) {
  const h = hydrant(p), c = p.avia?.fleet ?? {}, need = h ? h.bays.filter(b => h.busy.includes(b.stand.name)).reduce((s, b) => s + Math.min(b.pits.length, Math.ceil(b.flow / 2400)), 0) : 0, per = h ? Math.max(...h.wet.map(b => b.flow / Math.min(b.pits.length, Math.ceil(b.flow / 2400)))) : 0, load = resolve(p).equipment.filter(e => e.type === 'load');
  // Stands without pits: at the peak each aircraft has its own truck
  const pk = p.avia?.hydrant?.peak, trucks = h ? (Object.keys(PLANE) as StandCode[]).reduce((s, k) => { const all = h.bays.filter(b => b.stand.code === k), dry = all.filter(b => !b.pits.length).length; return s + (pk?.[k] === undefined ? Math.ceil(dry / 5) : Math.min(dry, Math.max(0, pk[k] - (all.length - dry)))); }, 0) : 0;
  return { trucks, need, dispensers: c.dispensers ?? (need ? need + 1 : 0), per, refuellers: c.refuellers ?? (load.some(e => gradeOf(p, e.id) === 'jet') ? Math.max(2, trucks + 1) : 0), avgas: c.avgas ?? (load.some(e => gradeOf(p, e.id) === 'avgas') ? 1 : 0), short: need > (c.dispensers ?? Infinity), shortTrucks: trucks > (c.refuellers ?? Infinity) };
}
export function auxiliaries(p: Project): Aux[] {
  if (!isAviation(p)) return []; const o: Aux[] = [], h = hydrant(p), rv = recovery(p), v = fleet(p), add = (group: Aux['group'], tag: string, what: string, qty: number, size: string, spec: string, grade?: Grade, motor?: number) => { if (qty) o.push({ group, tag, what, qty, size, spec, ...(grade && { grade }), ...(motor && { motor }) }); };
  for (const q of rv) { add('Recovery and sampling', q.vessel, `Product recovery vessel, ${GRADE[q.grade]}`, 1, `${f(q.volume * 1000)} L`, 'Cone-down bottom, water drain, sight glass, vent, lid with interlock; stainless steel or lined', q.grade); add('Recovery and sampling', q.pump, `Recovery return pump, ${GRADE[q.grade]}`, 1, `${f(q.q)} m3/h`, 'Returns clear fuel to the tank inlet, before the receipt filter', q.grade, q.motor); add('Recovery and sampling', '-', `Closed sampler, ${GRADE[q.grade]}`, q.tanks.length + q.filters.length, '4 L glass', 'Visual check with water detector capsule, drains to the recovery vessel', q.grade); }
  if (rv.length) add('Recovery and sampling', `SL-${p.area + 81}`, 'Slops drum', rv.length, '1,000 L', 'Double wall, for water and fuel that cannot go back');
  if (h) {
    const m = hydrantItems(p, h); for (const q of m.filter(x => x.unit === 'ea')) add('Hydrant system', q.tag, q.item, q.qty, q.size, q.spec);
    add('Hydrant system', `CP-${p.area + 1}`, 'Cathodic protection', 1, `${f(h.cp * 1.5)} A`, 'Impressed current or anodes, isolating joints at the depot and at the pits, test posts', undefined, Math.max(0.5, h.cp * 0.05)); add('Hydrant system', '-', 'Leak detection', 1, `${h.sections.length} sections`, 'Pressure step test with temperature correction, each section on its own');
  }
  add('Vehicles', '-', 'Hydrant dispenser', v.dispensers, v.per ? `${f(v.per)} L/min` : '', 'Filter / water separator to EI 1581, meter, pressure control at the nozzle, deadman, hoses to EI 1529, platform; EI 1550'); add('Vehicles', '-', 'Jet A-1 refueller', v.refuellers, '20,000 L', 'Filter / water separator, meter, deadman, bottom loading, for remote stands and as a reserve', 'jet'); add('Vehicles', '-', 'Avgas refueller', v.avgas, '3,000 L', 'Filter, meter, overwing nozzle of the size kept for Avgas, bonding reel', 'avgas'); if (h) add('Vehicles', '-', 'Hydrant service vehicle', 1, '-', 'Flushes low points and pits, pumps pit water, returns fuel to the recovery vessel');
  if (h) add('Quality control', `TR-${p.area + 1}`, 'Test rig for dispensers and refuellers', 1, `${f(v.per)} L/min`, 'Checks flow, pressure control, deadman and meters against a master meter; returns to a tank');
  add('Quality control', '-', 'Fuel laboratory', 1, '-', 'Density, appearance, water, conductivity, flash point, membrane filtration; sample store'); add('Site', `OWS-${p.area + 1}`, 'Oily water interceptor', 1, `${f(Math.max(3, resolve(p).equipment.filter(e => e.type === 'load' || e.type === 'unload').reduce((s, e) => s + e.dims.L * e.dims.W, 0) * 0.018 * 3.6))} L/s`, 'Takes bays, pump area and bund drains; fuel-safe shut-off'); add('Site', '-', 'Spill kit', Math.max(2, h ? h.bays.length : 2), '240 L', 'At the bays, and at the head of the stands');
  return o;
}
export interface HydItem { tag: string; item: string; size: string; qty: number; unit: 'm' | 'ea' | 'm2'; spec: string; mass?: number }
export function hydrantItems(p: Project, h: Hydrant): HydItem[] {
  const pits = h.bays.flatMap(b => b.pits), m = 1 + rule(p, 'bom.margin') / 100, main = h.P + h.feeds.reduce((s, q) => s + q.len, 0), n = (x: number) => npsLabel(x), lat = [...new Set(pits.map(t => t.nps))].map(s => ({ s, L: pits.filter(t => t.nps === s).reduce((a, t) => a + t.len + 2, 0) })), valves = h.chambers.reduce((s, c) => s + c.valves, 0), joints = Math.ceil((main + lat.reduce((s, q) => s + q.L, 0)) / 12), PIPE = 'API 5L Grade B or ASTM A106 B, lined inside with epoxy, coated outside with three-layer polyethylene';
  return [
    { tag: '-', item: 'Buried pipe, main and feeds', size: `NPS ${n(h.nps)}, ${f(wall(h.nps, '40'))} mm`, qty: Math.ceil(main * m), unit: 'm', spec: PIPE, mass: pipeMass(h.nps, '40') * main }, ...lat.map((q): HydItem => ({ tag: '-', item: 'Buried pipe, branches to pits', size: `NPS ${n(q.s)}, ${f(wall(q.s, '40'))} mm`, qty: Math.ceil(q.L * m), unit: 'm', spec: PIPE, mass: pipeMass(q.s, '40') * q.L })), { tag: '-', item: 'Outside coating', size: '', qty: Math.ceil(h.area), unit: 'm2', spec: 'Three-layer polyethylene, holiday tested before backfill' }, { tag: '-', item: 'Field joints', size: `about every 12 m`, qty: joints, unit: 'ea', spec: 'Butt weld, 100 % radiography, lined and wrapped' },
    { tag: `HP-${h.wet[0].stand.name} on`, item: 'Hydrant pit valve', size: `NPS ${n(pits[0].nps)} x 4`, qty: pits.length, unit: 'ea', spec: 'EI 1584 four-inch outlet, deadman pilot, dust cap, with isolating valve below' }, { tag: '-', item: 'Pit box with cover', size: '600 mm', qty: pits.length, unit: 'ea', spec: 'Aircraft load rating, sealed to the pipe, light cover with tether' },
    { tag: 'VC-1 on', item: 'Isolating valve, double block and bleed', size: `NPS ${n(h.nps)}`, qty: valves, unit: 'ea', spec: 'Expanding plug, body drain and thermal relief, operated from the surface' }, { tag: 'VC-1 on', item: 'Valve chamber', size: h.chambers.some(c => c.valves > 1) ? '3.0 x 3.0 m and 2.0 x 2.0 m' : '2.0 x 2.0 m', qty: h.chambers.length, unit: 'ea', spec: 'Watertight concrete, aircraft load rating, sump, fuel sensor' },
    { tag: 'XV-F1, XV-F2', item: 'Emergency shutdown valve on a feed', size: `NPS ${n(h.nps)}`, qty: h.feeds.length, unit: 'ea', spec: 'Fail closed, fire safe, closing time set by the surge study' }, { tag: 'LPD-1 on', item: 'Low point drain pit', size: 'NPS 2', qty: h.drains.length, unit: 'ea', spec: 'Dip pipe to the bottom of the main, valve, self-sealing coupling' }, { tag: 'HPV-1 on', item: 'High point vent pit', size: 'NPS 2', qty: h.vents.length, unit: 'ea', spec: 'Valve, self-sealing coupling, plug' },
    { tag: 'ESB-1 on', item: 'Emergency stop button', size: '', qty: h.esd.length, unit: 'ea', spec: 'Red, lit, with sign at 2.1 m or higher, outside the likely spill area' }, { tag: 'AW-1 on', item: 'Wheeled powder extinguisher', size: '50 kg', qty: h.wheeled.length, unit: 'ea', spec: 'At the head of each stand' }, { tag: 'AH-1 on', item: 'Fire hydrant on the airport main', size: '', qty: h.fire.length, unit: 'ea', spec: 'Fills the rescue vehicles; flow by the airport fire service' },
  ];
}
export function rescue(p: Project) { const h = hydrant(p); if (!h) return null; const cat = Math.max(...h.bays.map(b => PLANE[b.stand.code].rff)), [water, rate, powder, vehicles] = RFF[cat]; return { cat, water, rate, powder, vehicles, code: h.bays.reduce((a, b) => PLANE[b.stand.code].rff > PLANE[a].rff ? b.stand.code : a, 'T' as StandCode) }; }
/** Emergency shutdown of the apron and depot */
export function esdEffects(p: Project): { cause: string; effects: string[] }[] {
  const h = hydrant(p); if (!h) return []; const r = resolve(p), up: REq[] = [], seen = new Set<string>(), q = [h.src.id]; while (q.length) { const id = q.shift()!; if (seen.has(id)) continue; seen.add(id); for (const l of r.lines.filter(x => x.to.eq === id)) { const e = r.eq.get(l.from.eq)!; if (e.type === 'pump') up.push(e); else if (!isTank(e.type)) q.push(e.id); } }
  const stop = up.map(e => `Stop ${e.fullTag}`), close = h.line.items.filter(i => i.kind === 'sdv').map(i => `Close ${i.tag}`), feeds = h.feeds.map((_, i) => `Close XV-F${i + 1}`);
  return [{ cause: `Any emergency stop button, ${h.esd[0].tag} to ${h.esd.at(-1)!.tag}`, effects: [...stop, ...feeds, ...close, 'Alarm in the depot and at the airport fire station'] }, { cause: 'Emergency stop in the depot or control room', effects: [...stop, ...feeds, ...close, 'Alarm in the depot'] }, { cause: 'Pressure in the main falls fast', effects: [...feeds, 'Alarm in the depot'] }, { cause: 'Fuel in a pit or valve chamber', effects: ['Alarm in the depot'] }, { cause: 'Deadman handle released at a dispenser', effects: ['Close that pit valve and the dispenser control valve'] }];
}

// ---------------------------------------------------------------- Checks
export interface AviaIssue { level: 'error' | 'warning' | 'info'; subject: string; text: string }
export function aviaChecks(p: Project): AviaIssue[] {
  if (!isAviation(p)) return []; const o: AviaIssue[] = [], add = (level: AviaIssue['level'], subject: string, text: string) => o.push({ level, subject, text }), r = resolve(p), c = p.avia?.hydrant, h = hydrant(p);
  if (c && !h) add('error', 'Hydrant system', c.stands.length && !c.stands.some(pitsOf) ? 'No stand has a hydrant pit. Give a stand a pit, or remove the hydrant system' : c.stands.length ? 'Choose the battery limit that feeds the hydrants, and connect a line to it' : 'There are no stands yet');
  if (h) {
    if (h.demand > h.supply * 1.02) add('warning', 'Hydrant system', `${h.together} stands fuelling together take ${f(h.demand)} L/min; stream ${h.line.no} brings ${f(h.supply)} L/min`); else if (h.demand < h.supply * 0.7) add('info', 'Hydrant system', `Stream ${h.line.no} brings ${f(h.supply)} L/min; ${h.together} stands fuelling together take ${f(h.demand)} L/min`);
    for (const q of h.calcs) if (q.warn) add('warning', 'Hydrant system', q.warn); if (h.flush < rule(p, 'av.flush')) add('warning', 'Hydrant system', `The pumps reach ${f(h.flush)} m/s in the main; ${f(rule(p, 'av.flush'))} m/s is wanted for flushing`);
    if (h.toBldg < rule(p, 'av.bldg')) add('warning', 'Hydrant system', `A pit is ${f(h.toBldg)} m from the terminal building; ${f(rule(p, 'av.bldg'))} m is wanted`); if (lineGrade(h.line) === 'avgas') add('error', 'Hydrant system', 'Hydrants are for Jet A-1 only');
    const names = h.bays.map(b => b.stand.name); if (new Set(names).size < names.length) add('error', 'Hydrant system', 'Two stands have the same name');
    const site = grow(h.edge, 0), hit = r.equipment.filter(e => e.boxes.some(b => b.min[0] < site.x1 && b.max[0] > site.x0 && b.min[1] < site.y1 && b.max[1] > site.y0)); if (hit.length) add('error', 'Hydrant system', `The apron covers ${hit.map(e => e.tag).join(', ')}. Move the apron`);
    if (fleet(p).short) add('warning', 'Vehicles', `${fleet(p).need} dispensers are needed when ${h.together} stands fuel together`); if (fleet(p).shortTrucks) add('warning', 'Vehicles', `${fleet(p).trucks} refuelling trucks are needed at the peak for the stands without pits`);
  }
  for (const e of r.equipment) { const g = new Set(r.lines.filter(l => l.from.eq === e.id || l.to.eq === e.id).map(lineGrade).filter(Boolean)); if (g.size > 1) add('error', e.tag, 'Jet fuel and Avgas meet here. Keep the grades in separate systems'); }
  for (const q of relaxation(p)) if (q.time < q.need - 0.05) add('warning', q.filter.tag, `Fuel reaches ${q.to} ${f(q.time)} s after this filter; ${f(q.need)} s is wanted to lose static charge. Add a relaxation chamber of ${f(Math.ceil(((q.filter.dims.relax ?? 0) + q.more) * 10) / 10)} m3 or a longer pipe`);
  for (const e of r.equipment.filter(q => q.type === 'load' || h && q.id === h.src.id)) if (!filterBefore(p, e.id)) add('warning', e.tag, 'Fuel gets here without passing a filter after the tank'); for (const e of r.equipment.filter(q => isTank(q.type) && gradeOf(p, q.id))) if (r.lines.some(l => l.to.eq === e.id) && !filterBefore(p, e.id)) add('warning', e.tag, 'Fuel enters this tank without passing a filter');
  const cy = tankCycle(p); for (const s of stock(p)) { const t = cy.filter(q => q.grade === s.grade); if (s.tanks < 2) add('warning', GRADE[s.grade], 'One tank cannot settle and deliver at the same time. Use two or more'); else if (s.daily) { const ready = Math.max(...t.map(q => q.ready)), spare = Math.min(...t.map(q => q.lasts!)) * (s.tanks - 1); if (ready > spare) add('warning', GRADE[s.grade], `A tank needs ${f(ready)} h to fill, settle and pass its tests; the others last ${f(spare)} h`); if (s.days! < 3) add('info', GRADE[s.grade], `Storage holds ${f(s.days!)} days of sales`); } }
  if (p.basis.ambientMax >= 33 && r.lines.some(l => lineGrade(l) === 'jet' && l.stream.t < 33)) add('info', 'Jet A-1', `The site reaches ${p.basis.ambientMax} degC. Jet A-1 can then be within 5 degC of its lowest flash point, 38 degC. Set the stream temperature to 33 degC or more to design it as flammable`);
  return o;
}

// ---------------------------------------------------------------- Project file
const num = (v: unknown, a: number, b: number): v is number => typeof v === 'number' && Number.isFinite(v) && v >= a && v <= b;
const peakOf = (v: unknown) => { const q = v && typeof v === 'object' ? Object.entries(v).filter(([k, n]) => k in PLANE && num(n, 0, 60)).map(([k, n]) => [k, Math.round(n as number)]) : []; return q.length ? Object.fromEntries(q) as Partial<Record<StandCode, number>> : undefined; };
export function cleanAvia(x: unknown): Project['avia'] {
  if (!x || typeof x !== 'object') return undefined; const c = x as AviaConfig, o: AviaConfig = {}, pick = <K extends string>(v: unknown, ks: K[], a: number, b: number) => { const q = v && typeof v === 'object' ? Object.fromEntries(ks.filter(k => num((v as Record<string, unknown>)[k], a, b)).map(k => [k, (v as Record<string, number>)[k]])) : {}; return Object.keys(q).length ? q as Partial<Record<K, number>> : undefined; };
  const d = pick(c.daily, ['jet', 'avgas'], 0.001, 1e6), v = pick(c.fleet, ['dispensers', 'refuellers', 'avgas'], 0, 200); if (d) o.daily = d; const fl = pick(c.flights, Object.keys(PLANE) as StandCode[], 0, 50); if (fl) o.flights = fl; if (num(c.busy, 1, 100)) o.busy = c.busy; if (v) o.fleet = v; const h = c.hydrant;
  if (h && typeof h === 'object' && typeof h.source === 'string' && num(h.e, -1e5, 1e5) && num(h.n, -1e5, 1e5) && Array.isArray(h.stands)) o.hydrant = { source: h.source, e: h.e, n: h.n, ...(num(h.together, 1, 60) && { together: Math.round(h.together) }), ...(peakOf(h.peak) && { peak: peakOf(h.peak) }), ...(num(h.nps, 4, 24) && { nps: h.nps }), stands: h.stands.filter(s => s && typeof s.id === 'string' && s.code in PLANE).slice(0, 60).map(s => ({ id: s.id, name: typeof s.name === 'string' && s.name.trim() ? s.name.slice(0, 8) : s.id, code: s.code, ...(num(s.pits, 0, 4) && { pits: Math.round(s.pits) }), ...(num(s.flow, 100, 20000) && { flow: s.flow }) })) };
  return o;
}
