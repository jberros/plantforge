/** Hazardous area classification: sources of release, zone volumes, gas group, temperature class and what they mean for equipment.
 *  Distances are typical industry values and can all be changed. The area classification team confirms them. */
import { isIsland } from './types';
import type { HacRadii, Project, Vec3 } from './types';
import { resolve, type REq, type RLine } from './resolve';
import { fire, streamHazard, type Rect } from './fire';
import { bundOf, roofOf } from './tankfarm';
import { rule } from './ruleset';
import { legs, piping, spareOffset } from './piping';
import { sig as f } from './calc';

export const RADII: HacRadii = { vessel: 3, pump: [3, 7.5, 15], grade: [3, 15, 30], light: [3, 4.5, 4.5], lightUp: [3, 7.5, 7.5], vent1: 1.5, vent2: 3, shell: 3, joint: 1, jointLight: 3 };
export const GRADE_H = 0.6, HIGH = 7.5, MAG = ['Low', 'Moderate', 'High'] as const;
export type Zone = 0 | 1 | 2;
/** A zone in space. `base` is a rectangle or a circle in plan; the zone reaches `r` around it. */
export interface Volume { zone: Zone; src: number; base: { rect: Rect } | { c: [number, number]; R: number }; z0: number; z1: number; r: number; /** reach above z1 */ up: number; /** goes down to grade */ down: boolean; /** thin layer at grade */ flat?: boolean }
export interface Source { no: number; tag: string; what: string; at: [number, number, number]; grade: 'Continuous' | 'Primary' | 'Secondary'; fluid: string; t: number; p: number; state: 'Liquid' | 'Gas' | 'Gas and liquid'; density: 'Lighter' | 'Heavier'; mag: 0 | 1 | 2 | null; zones: string; basis: string; eq?: string; count: number }
export interface Substance { name: string; group: 'IIA' | 'IIB' | 'IIC'; t: 'T1' | 'T2' | 'T3' | 'T4'; known: boolean }
export interface ExItem { tag: string; what: string; count: number; zone: Zone | null; where: string }
export interface Hac { r: HacRadii; sources: Source[]; volumes: Volume[]; substances: Substance[]; group: Substance['group']; tclass: Substance['t']; extent: Rect | null; items: ExItem[]; issues: { level: 'warning' | 'info'; subject: string; text: string }[] }

/** Gas group and temperature class by component name (values as listed in ISO/IEC 80079-20-1 and makers' tables) */
const TABLE: [RegExp, Substance['group'], Substance['t']][] = [[/hydrogen sul|h2s/i, 'IIB', 'T3'], [/^hydrogen$|\bh2\b/i, 'IIC', 'T1'], [/acetylene/i, 'IIC', 'T2'], [/diethyl ether/i, 'IIB', 'T4'], [/acetaldehyde/i, 'IIA', 'T4'], [/ethylene oxide/i, 'IIB', 'T2'], [/ethylene glycol/i, 'IIB', 'T2'], [/ethylene/i, 'IIB', 'T2'], [/propylene/i, 'IIA', 'T2'], [/butadiene/i, 'IIB', 'T2'], [/carbon monoxide/i, 'IIB', 'T1'], [/ethanol/i, 'IIB', 'T2'], [/methanol|propanol/i, 'IIA', 'T2'], [/ethylbenzene/i, 'IIA', 'T2'], [/benzene|toluene|xylene|styrene|cumene|phenol|acetone|ammonia|acetic/i, 'IIA', 'T1'], [/light gas|natural gas|methane|fuel gas|ethane/i, 'IIA', 'T1'], [/propane|butane|lpg/i, 'IIA', 'T2'], [/crude|oil|c5|naphtha|gasoline|avgas|condensate|kerosene|diesel|pentane|hexane|heptane|octane|jet/i, 'IIA', 'T3']];
export const substance = (name: string): Substance => { const q = TABLE.find(x => x[0].test(name)); return q ? { name, group: q[1], t: q[2], known: true } : { name, group: 'IIB', t: 'T3', known: false }; };
export const T_LIMIT: Record<string, number> = { T1: 450, T2: 300, T3: 200, T4: 135 };
const worst = <T extends string>(l: T[], none: T) => l.reduce((a, b) => b > a ? b : a, none);

// ---------------------------------------------------------------- Distance fields
const hyp = Math.hypot, pos = (x: number) => Math.max(0, x);
const plan = (v: Volume, e: number, n: number) => 'rect' in v.base ? hyp(pos(v.base.rect.x0 - e), pos(e - v.base.rect.x1), pos(v.base.rect.y0 - n), pos(n - v.base.rect.y1)) : pos(hyp(e - v.base.c[0], n - v.base.c[1]) - v.base.R);
/** Signed distance to the edge inside a shape without reach, so that contours fall on its boundary */
const inner = (v: Volume, e: number, n: number) => 'rect' in v.base ? Math.max(v.base.rect.x0 - e, e - v.base.rect.x1, v.base.rect.y0 - n, n - v.base.rect.y1) : hyp(e - v.base.c[0], n - v.base.c[1]) - v.base.R;
/** Negative inside the zone. Without z the zone is seen from above. */
export function field(v: Volume, e: number, n: number, z?: number): number {
  const h = v.r ? plan(v, e, n) - v.r : inner(v, e, n); if (z === undefined) return h; if (z < 0) return Math.max(h, -z);
  if (v.flat || !v.r) return Math.max(h, z - v.z1, v.z0 - z);
  const g = plan(v, e, n), a = z > v.z1 ? (z - v.z1) * v.r / v.up : !v.down && z < v.z0 ? v.z0 - z : 0; return hyp(g, a) - v.r;
}
export const zoneAt = (x: Pick<Hac, 'volumes'>, e: number, n: number, z?: number): { zone: Zone | null; by: Volume[] } => { const by = x.volumes.filter(v => field(v, e, n, z) <= 0), zone = by.length ? Math.min(...by.map(v => v.zone)) as Zone : null; return { zone, by: by.filter(v => v.zone === zone) }; };
/** Closed outlines where the function is zero (marching squares with linear interpolation) */
export function outline(fn: (x: number, y: number) => number, b: Rect, step: number): [number, number][][] {
  const nx = Math.ceil((b.x1 - b.x0) / step) + 2, ny = Math.ceil((b.y1 - b.y0) / step) + 2, X = (i: number) => b.x0 + (i - 1) * step, Y = (j: number) => b.y0 + (j - 1) * step, V = new Float64Array((nx + 1) * (ny + 1)); // one ring of cells outside keeps outlines closed
  for (let i = 0; i <= nx; i++) for (let j = 0; j <= ny; j++) { const v = i === 0 || j === 0 || i === nx || j === ny ? 1 : fn(X(i), Y(j)); V[i * (ny + 1) + j] = v === 0 ? 1e-9 : v; }
  const at = (i: number, j: number) => V[i * (ny + 1) + j], next = new Map<string, string>(), pt = new Map<string, [number, number]>();
  const edge = (i: number, j: number, h: boolean) => { const k = `${i},${j},${h ? 0 : 1}`; if (!pt.has(k)) { const a = at(i, j), c = h ? at(i + 1, j) : at(i, j + 1), t = a / (a - c); pt.set(k, h ? [X(i) + t * step, Y(j)] : [X(i), Y(j) + t * step]); } return k; };
  for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) {
    const c = (at(i, j) < 0 ? 1 : 0) | (at(i + 1, j) < 0 ? 2 : 0) | (at(i + 1, j + 1) < 0 ? 4 : 0) | (at(i, j + 1) < 0 ? 8 : 0); if (!c || c === 15) continue;
    const B = () => edge(i, j, true), R = () => edge(i + 1, j, false), T = () => edge(i, j + 1, true), L = () => edge(i, j, false), go = (a: string, z: string) => next.set(a, z); // inside is kept on the left
    switch (c) { case 1: go(B(), L()); break; case 2: go(R(), B()); break; case 3: go(R(), L()); break; case 4: go(T(), R()); break; case 5: go(B(), L()); go(T(), R()); break; case 6: go(T(), B()); break; case 7: go(T(), L()); break; case 8: go(L(), T()); break; case 9: go(B(), T()); break; case 10: go(R(), B()); go(L(), T()); break; case 11: go(R(), T()); break; case 12: go(L(), R()); break; case 13: go(B(), R()); break; case 14: go(L(), B()); break; }
  }
  const out: [number, number][][] = []; while (next.size) { const s = next.keys().next().value!, ring: [number, number][] = []; let k: string | undefined = s; while (k !== undefined && next.has(k)) { ring.push(pt.get(k)!); const m: string = next.get(k)!; next.delete(k); k = m; } if (ring.length > 3) out.push(thin(ring, step * 0.02)); } return out;
}
/** Drop points that lie on the line between their neighbours */
function thin(r: [number, number][], tol: number) { const o: [number, number][] = []; for (let i = 0; i < r.length; i++) { const a = o.at(-1) ?? r.at(-1)!, b = r[i], c = r[(i + 1) % r.length], L = hyp(c[0] - a[0], c[1] - a[1]) || 1, d = Math.abs((c[0] - a[0]) * (a[1] - b[1]) - (a[0] - b[0]) * (c[1] - a[1])) / L; if (d > tol || hyp(b[0] - a[0], b[1] - a[1]) > 8) o.push(b); } return o.length > 2 ? o : r; }
/** Area enclosed; holes count negative */
export const areaOf = (rs: [number, number][][]) => rs.reduce((s, r) => s + r.reduce((q, a, i) => { const b = r[(i + 1) % r.length]; return q + (a[0] * b[1] - b[0] * a[1]) / 2; }, 0), 0);
export const union = (vs: Volume[]) => (e: number, n: number, z?: number) => { let m = Infinity; for (const v of vs) { const d = field(v, e, n, z); if (d < m) m = d; } return m; };

// ---------------------------------------------------------------- Classification
const memo = new WeakMap<Project, Hac>();
export function hac(p: Project): Hac { const h = memo.get(p); if (h) return h; const v = build(p); memo.set(p, v); return v; }
/** Typical values, then the company rules, then what was typed for this project */
export const radii = (p: Pick<Project, 'hac' | 'rules'>): HacRadii => { const o = Object.fromEntries(Object.entries(RADII).map(([k, v]) => [k, Array.isArray(v) ? v.map((_, i) => rule(p, `hac.${k}.${i}`)) : rule(p, `hac.${k}`)])) as unknown as HacRadii; return { ...o, ...p.hac?.radii }; };
/** Size, pressure and flow classes as used for process equipment: 100 and 500 psi, 100 and 500 US gpm */
export const magnitude = (e: REq): 0 | 1 | 2 => { const c = (x: number, a: number, b: number) => x > b ? 2 : x >= a ? 1 : 0, psi = e.opP * 14.504, gpm = e.type === 'compressor' ? 0 : (e.dims.q ?? 0) / 0.2271; return Math.max(c(psi, 100, 500), c(gpm, 100, 500)) as 0 | 1 | 2; };

function build(p: Project): Hac {
  const res = resolve(p), x = fire(p), R = radii(p), sources: Source[] = [], volumes: Volume[] = [], subs = new Map<string, Substance>(), hot = x.hazards.filter(h => h.hazard === 'flammable');
  const flam = (l: RLine) => streamHazard(l).h === 'flammable', linesOf = (e: REq) => res.lines.filter(l => (l.from.eq === e.id || l.to.eq === e.id) && flam(l));
  const note = (ls: RLine[]) => { for (const l of ls) { const t = Object.values(l.stream.comp).reduce((a, b) => a + b, 0); for (const [n, v] of Object.entries(l.stream.comp)) if (t && v / t > 0.01 && streamHazard({ fluid: l.fluid, stream: { ...l.stream, comp: { [n]: 1 } } }).h !== 'none') subs.set(n, substance(n)); } };
  const src = (o: Omit<Source, 'no'>, ...vs: Omit<Volume, 'src'>[]) => { const no = sources.length + 1; sources.push({ no, ...o }); for (const v of vs) volumes.push({ ...v, src: no }); };
  const mw = (ls: RLine[]) => { const g = ls.filter(l => l.stream.phase === 'V'); return g.length ? Math.max(...g.map(l => l.stream.mw ?? 30)) : 60; };
  for (const h of hot) {
    const e = h.eq, ls = linesOf(e); note(ls); const liq = h.liquid, light = !liq && mw(ls) / 28.96 < 0.8, state = liq ? ls.some(l => l.stream.phase === 'V') ? 'Gas and liquid' as const : 'Liquid' as const : 'Gas' as const, m = p.hac?.mag?.[e.id] ?? magnitude(e), fluid = [...new Set(ls.flatMap(l => Object.entries(l.stream.comp).sort((a, b) => b[1] - a[1]).slice(0, 1).map(c => c[0])))].slice(0, 2).join(', ') || 'Process fluid', top = h.top, base = { rect: h.rect }, at: Vec3 = [e.e, e.n, e.el];
    const common = { tag: e.fullTag, at, fluid, t: e.opT, p: e.opP, state, density: light ? 'Lighter' as const : 'Heavier' as const, eq: e.id, count: 1 };
    if (e.type === 'tank') {
      const { H, rh } = e.dims, vz = e.el + H + rh + 0.4, c: [number, number] = [e.e, e.n], D = e.dims.D / 2, kind = roofOf(e), b = bundOf(p, e.id)!, first = b.tanks.find(t => hot.some(q => q.eq.id === t.id))?.id === e.id, name = ['Fixed roof tank', 'Internal floating roof tank', 'External floating roof tank'][kind];
      if (kind < 2) src({ ...common, what: kind ? 'Space between the floating deck and the fixed roof' : 'Vapour space above the liquid', grade: 'Continuous', mag: null, zones: 'Zone 0 inside', basis: name }, { zone: 0, base: { c, R: D }, z0: e.el, z1: e.el + H, r: 0, up: 0, down: false });
      else src({ ...common, what: 'Rim seal, above the floating roof inside the shell', at: [e.e + D, e.n, e.el + H], grade: 'Primary', mag: null, zones: 'Zone 1 inside the shell above the roof', basis: name }, { zone: 1, base: { c, R: D }, z0: e.el, z1: e.el + H, r: 0, up: 0, down: false });
      if (kind === 1) src({ ...common, what: 'Open circulation vents round the top of the shell', at: [e.e + D, e.n, e.el + H], grade: 'Primary', mag: null, zones: `Zone 1, ${f(R.vent1)} m; Zone 2, ${f(R.vent2)} m`, basis: name }, { zone: 1, base: { c, R: D }, z0: e.el + H - 0.5, z1: e.el + H, r: R.vent1, up: R.vent1, down: false }, { zone: 2, base: { c, R: D }, z0: e.el + H - 0.5, z1: e.el + H, r: R.vent2, up: R.vent2, down: false });
      if (kind < 2) src({ ...common, what: kind ? 'Centre vent on the fixed roof' : 'Vents on the roof', at: [e.e, e.n, vz], grade: 'Primary', mag: null, zones: `Zone 1, ${f(R.vent1)} m; Zone 2, ${f(R.vent2)} m`, basis: `${name} vent` }, { zone: 1, base: { c, R: 0 }, z0: vz, z1: vz, r: R.vent1, up: R.vent1, down: false }, { zone: 2, base: { c, R: 0 }, z0: vz, z1: vz, r: R.vent2, up: R.vent2, down: false });
      src({ ...common, what: 'Shell fittings, roof and spill in the bund', grade: 'Secondary', mag: null, zones: `Zone 2, ${f(R.shell)} m from shell and roof, and the bund to the top of its wall`, basis: `${name} in a bund` }, { zone: 2, base: { c, R: D }, z0: e.el, z1: e.el + H, r: R.shell, up: R.shell, down: true }, ...(first ? [{ zone: 2 as const, base: { rect: b.rect }, z0: 0, z1: b.wall, r: 0, up: 0, down: false, flat: true }] : []));
    } else if (e.type === 'pump' || e.type === 'compressor') {
      const what = `${e.type === 'pump' ? 'Shaft seals' : 'Seals and valves'}, flanges, vents and drains`;
      if (light) src({ ...common, what, grade: 'Secondary', mag: m, zones: `Zone 2, ${f(R.light[m])} m around, ${f(R.lightUp[m])} m above`, basis: 'Outdoor source, lighter than air' }, { zone: 2, base, z0: e.el, z1: top, r: R.light[m], up: R.lightUp[m], down: true });
      else src({ ...common, what, grade: 'Secondary', mag: m, zones: `Zone 2, ${f(R.pump[m])} m around, ${f(Math.min(R.pump[m], HIGH))} m above${R.grade[m] > R.pump[m] ? `; at grade ${f(R.grade[m])} m, ${GRADE_H} m high` : ''}`, basis: 'Outdoor source, heavier than air' }, { zone: 2, base, z0: e.el, z1: top, r: R.pump[m], up: Math.min(R.pump[m], HIGH), down: true }, ...(R.grade[m] > R.pump[m] ? [{ zone: 2 as const, base, z0: 0, z1: GRADE_H, r: R.grade[m], up: 0, down: false, flat: true }] : []));
    } else if (e.type === 'tank_h') {
      const { D, h0 } = e.dims, vz = e.el + h0 + D + 2.5; src({ ...common, what: 'Vapour space above the liquid', grade: 'Continuous', mag: null, zones: 'Zone 0 inside', basis: 'Horizontal tank' }, { zone: 0, base, z0: e.el + h0, z1: e.el + h0 + D, r: 0, up: 0, down: false });
      src({ ...common, what: 'Vent pipe', at: [e.e, e.n, vz], grade: 'Primary', mag: null, zones: `Zone 1, ${f(R.vent1)} m; Zone 2, ${f(R.vent2)} m`, basis: 'Horizontal tank vent' }, { zone: 1, base: { c: [e.e, e.n], R: 0 }, z0: vz, z1: vz, r: R.vent1, up: R.vent1, down: false }, { zone: 2, base: { c: [e.e, e.n], R: 0 }, z0: vz, z1: vz, r: R.vent2, up: R.vent2, down: false });
      src({ ...common, what: 'Fittings on the tank', grade: 'Secondary', mag: null, zones: `Zone 2, ${f(R.vessel)} m around, down to grade`, basis: 'Horizontal tank' }, { zone: 2, base, z0: e.el, z1: top, r: R.vessel, up: R.vessel, down: true });
    } else if (isIsland(e.type)) {
      const c: [number, number] = [e.e, e.n]; src({ ...common, what: 'Hose couplings and tanker vents', grade: 'Primary', mag: null, zones: `Zone 1, ${f(R.vent1)} m around the couplings; Zone 2, the bays and ${f(R.vessel)} m around`, basis: 'Outdoor tanker bay' }, { zone: 1, base: { c, R: 1.5 }, z0: 0.6, z1: 1.2, r: R.vent1, up: R.vent1, down: true }, { zone: 2, base, z0: 0, z1: 4.5, r: R.vessel, up: R.vessel, down: true });
    } else src({ ...common, what: 'Flanges, instrument connections, vents and drains', grade: 'Secondary', mag: null, zones: `Zone 2, ${f(R.vessel)} m around${light ? '' : ', down to grade'}`, basis: 'Outdoor process vessel or exchanger' }, { zone: 2, base, z0: e.el, z1: top, r: R.vessel, up: R.vessel, down: !light || e.el < R.vessel });
  }
  // Valves and flanged joints on flammable lines
  for (const run of piping(p).runs.values()) {
    const l = run.line; if (!flam(l) || l.stream.phase === 'L' && l.stream.t < 0) continue; note([l]); const light = l.stream.phase === 'V' && (l.stream.mw ?? 30) / 28.96 < 0.8, r = light ? R.jointLight : R.joint, q = legs(run).flatMap(g => g.placed); if (!q.length) continue;
    src({ tag: l.tag, what: `Valves and flanged joints, ${l.fromEq.tag} to ${l.toEq.tag}`, at: q[0].at, grade: 'Secondary', fluid: Object.entries(l.stream.comp).sort((a, b) => b[1] - a[1])[0]?.[0] ?? 'Process fluid', t: l.stream.t, p: l.stream.p, state: { L: 'Liquid' as const, V: 'Gas' as const, M: 'Gas and liquid' as const }[l.stream.phase], density: light ? 'Lighter' : 'Heavier', mag: null, zones: `Zone 2, ${f(r)} m around each`, basis: 'Outdoor joint', count: q.length }, ...q.map(i => ({ zone: 2 as const, base: { c: [i.at[0], i.at[1]] as [number, number], R: 0 }, z0: i.at[2], z1: i.at[2], r, up: r, down: false })));
  }
  const substances = [...subs.values()], issues: Hac['issues'] = [], out: Hac = { r: R, sources, volumes, substances, group: worst(substances.map(s => s.group), 'IIA'), tclass: worst(substances.map(s => s.t), 'T1'), extent: null, items: [], issues };
  if (volumes.length) out.extent = volumes.reduce<Rect>((a, v) => { const b = 'rect' in v.base ? v.base.rect : { x0: v.base.c[0] - v.base.R, x1: v.base.c[0] + v.base.R, y0: v.base.c[1] - v.base.R, y1: v.base.c[1] + v.base.R }; return { x0: Math.min(a.x0, b.x0 - v.r), x1: Math.max(a.x1, b.x1 + v.r), y0: Math.min(a.y0, b.y0 - v.r), y1: Math.max(a.y1, b.y1 + v.r) }; }, { x0: Infinity, x1: -Infinity, y0: Infinity, y1: -Infinity });
  for (const s of substances) if (!s.known) issues.push({ level: 'info', subject: s.name, text: `Gas group and temperature class are not in the table; taken as ${s.group} ${s.t}. Confirm from the safety data sheet` });
  // Electrical equipment
  const put = (tag: string, what: string, count: number, e: number, n: number, z: number) => { const q = zoneAt(out, e, n, z); out.items.push({ tag, what, count, zone: q.zone, where: q.by.length ? `${sources[q.by[0].src - 1].tag}` : 'Outside all zones' }); };
  for (const e of res.equipment) {
    if (e.type === 'tank' && e.dims.mixers) put(e.tag, `Mixer motors, ${f(e.motor)} kW`, e.dims.mixers, e.e + e.dims.D / 2 + 1.5, e.n, 1); if (e.motor && (e.type === 'pump' || e.type === 'compressor' || e.type === 'reactor')) { put(e.spared ? `${e.tag}A` : e.tag, `Motor, ${f(e.motor)} kW`, 1, e.e, e.n, e.el + (e.type === 'reactor' ? (e.dims.h0 ?? 0) + e.dims.L : 0.85)); if (e.spared) { const [dx, dy] = spareOffset(e); put(`${e.tag}B`, `Motor, ${f(e.motor)} kW`, 1, e.e + dx, e.n + dy, e.el + 0.85); } }
    if (e.type === 'aircooler' && e.motor) put(e.tag, `Fan motors, ${f(e.motor)} kW`, 2, e.e, e.n, e.el + (e.dims.h0 ?? 3) - 0.35);
    const ins = p.instruments.filter(i => i.on.kind === 'eq' && i.on.id === e.id && i.loc === 'field').length; if (ins) { const b = x.hazards.find(h => h.eq.id === e.id)?.rect; put(e.tag, 'Field instruments', ins, b ? b.x1 + 0.3 : e.e, e.n, e.el + 1.2); }
    if (e.type === 'tank' && hot.some(h => h.eq.id === e.id)) out.items.push({ tag: e.tag, what: roofOf(e) ? 'Level probe in the guide pole' : 'Level probe in the vapour space', count: 1, zone: 0, where: e.tag }, { tag: e.tag, what: roofOf(e) === 2 ? 'Instruments on the gauger platform and roof' : 'Instruments at the roof vents', count: 1, zone: 1, where: e.tag });
  }
  for (const run of piping(p).runs.values()) for (const g of legs(run)) for (const i of g.placed) if (i.item.kind === 'cv' || i.item.kind === 'sdv') put(i.item.tag, i.item.kind === 'cv' ? 'Positioner' : 'Solenoid and limit switches', 1, ...i.at);
  for (const [k, w, z] of [['flame', 'Flame detectors', 4], ['gas', 'Gas detectors', 0.5], ['mcp', 'Manual call points', 1.2], ['siren', 'Sirens and beacons', 3.2]] as const) { const m = new Map<Zone | null, number>(); for (const i of x.items.filter(q => q.kind === k)) { const zn = zoneAt(out, i.e, i.n, z).zone; m.set(zn, (m.get(zn) ?? 0) + 1); } for (const [zn, c] of m) out.items.push({ tag: '-', what: w, count: c, zone: zn, where: zn === null ? 'Outside all zones' : 'Several' }); }
  // Ignition sources and rooms
  const hit = (b: Rect) => { const q: Zone[] = []; for (let e = b.x0; e <= b.x1 + 1e-6; e += Math.max(0.5, (b.x1 - b.x0) / 12)) for (let n = b.y0; n <= b.y1 + 1e-6; n += Math.max(0.5, (b.y1 - b.y0) / 12)) { const z = zoneAt(out, e, n, 0.3).zone; if (z !== null) q.push(z); } return q.length ? Math.min(...q) : null; };
  for (const b of x.rooms) { const z = hit({ x0: b.e - b.L / 2, x1: b.e + b.L / 2, y0: b.n - b.W / 2, y1: b.n + b.W / 2 }); if (z !== null) issues.push({ level: 'warning', subject: b.name, text: `Stands in Zone ${z}. Move it, or pressurise it and use certified equipment` }); }
  for (const h of x.hazards.filter(q => q.eq.type === 'heater')) { const own = out.volumes.filter(v => sources[v.src - 1].eq !== h.eq.id), z = zoneAt({ volumes: own }, h.eq.e, h.eq.n, 0.3).zone; if (z !== null) issues.push({ level: 'warning', subject: h.eq.tag, text: `Fired heater stands in Zone ${z} of ${sources[zoneAt({ volumes: own }, h.eq.e, h.eq.n, 0.3).by[0].src - 1].tag}. Move it at least 15 m away` }); }
  for (const h of hot) if (h.eq.opT >= T_LIMIT[out.tclass]) issues.push({ level: 'warning', subject: h.eq.tag, text: `Runs at ${f(h.eq.opT)} degC, above the ${T_LIMIT[out.tclass]} degC limit of ${out.tclass}. Its bare surface can ignite a leak; insulate it` });
  return out;
}
/** Protection to ask for in each zone (IEC 60079-14) */
export const EPL: Record<Zone, { epl: string; types: string }> = { 0: { epl: 'Ga', types: 'Ex ia' }, 1: { epl: 'Gb or Ga', types: 'Ex db, eb, ib, mb or pxb' }, 2: { epl: 'Gc, Gb or Ga', types: 'Ex ec, ic, nR, or any type for Zone 1' } };
