/** Fire protection design: hazards, fire zones, firewater and foam demand, ring main, pumps, tanks, foam, sprinklers and detection.
 *  Rates follow common NFPA 11, 13, 15, 20, 24 and API 2030 values. The fire engineer confirms them against the editions in force. */
import type { BuildingUse, FireBuilding, FireConfig, FireItem, FireKind, Hazard, Project, Vec3 } from './types';
import { isIsland, isNode } from './types';
import { resolve, type CalcSheet, type REq, type RLine } from './resolve';
import { spareOffset } from './piping';
import { nextMotor, od, wall, npsLabel } from './data';
import { sig as f } from './calc';
import { streamHazard } from './hazard';
import { rule } from './ruleset';
import { DAM, bundOf, rimSeal } from './tankfarm';
import { firstBuildings } from './compound';
export { streamHazard } from './hazard';

// ---------------------------------------------------------------- Constants
export const HYDRANT = 1900, MONITOR = 1900, RESIDUAL = 7, NOZZLE_P = 2.5, STANDOFF = 18;
const K_SPRAY = [18, 26, 35, 41, 51, 64, 81, 103, 116];
/** NFPA 13 design points: density L/min.m2, area m2, cover per head m2, head K, hose L/min, minutes */
export const SPRINKLER: Record<string, { name: string; dens: number; area: number; cover: number; K: number; hose: number; min: number }> = {
  LH: { name: 'Light hazard', dens: 4.1, area: 139, cover: 20.9, K: 80, hose: 380, min: 30 }, OH1: { name: 'Ordinary hazard group 1', dens: 6.1, area: 139, cover: 12.1, K: 80, hose: 950, min: 90 },
  OH2: { name: 'Ordinary hazard group 2', dens: 8.1, area: 139, cover: 12.1, K: 80, hose: 950, min: 90 }, EH1: { name: 'Extra hazard group 1', dens: 12.2, area: 232, cover: 9.3, K: 115, hose: 1900, min: 120 }, EH2: { name: 'Extra hazard group 2', dens: 16.3, area: 232, cover: 9.3, K: 161, hose: 1900, min: 120 },
};
/** Sprinkler class, or none where inert gas protects the rooms with electrical equipment; `part` is the share of the building they take */
export const BUILDING: Record<BuildingUse | 'pumphouse', { name: string; cls: string | null; part?: number }> = { pumphouse: { name: 'Fire pump house', cls: 'EH2' }, electrical: { name: 'Switchroom and control room', cls: null }, office: { name: 'Office', cls: 'LH' }, workshop: { name: 'Workshop', cls: 'OH2' }, warehouse: { name: 'Warehouse, low storage', cls: 'OH2' }, chemstore: { name: 'Flammable liquid store', cls: 'EH2' }, control: { name: 'Control building', cls: null, part: 0.4 }, amenity: { name: 'Staff building', cls: 'LH' }, lab: { name: 'Laboratory', cls: 'OH1' }, firestation: { name: 'Fire station', cls: 'OH1' } };
export const KIND: Record<FireKind, { name: string; pre: string }> = { hydrant: { name: 'Hydrant', pre: 'FH' }, monitor: { name: 'Water monitor', pre: 'FM' }, foam_monitor: { name: 'Water / foam monitor', pre: 'FM' }, hose_reel: { name: 'Hose reel', pre: 'HR' }, powder: { name: 'Powder extinguisher, 9 kg', pre: 'FE' }, wheeled: { name: 'Wheeled powder unit, 50 kg', pre: 'FW' }, co2: { name: 'CO2 extinguisher, 5 kg', pre: 'FC' }, flame: { name: 'Flame detector', pre: 'FD' }, gas: { name: 'Gas detector', pre: 'GD' }, mcp: { name: 'Manual call point', pre: 'MC' }, siren: { name: 'Siren and beacon', pre: 'SB' } };
const PUMP_GPM = [500, 750, 1000, 1250, 1500, 2000, 2500, 3000, 3500, 4000, 4500, 5000], LPM = 3.785;

// ---------------------------------------------------------------- Types
export interface Rect { x0: number; y0: number; x1: number; y1: number }
export interface HazardEq { eq: REq; hazard: Hazard; why: string; liquid: boolean; auto: Hazard; rect: Rect; spray: boolean; sprayAuto: boolean; area: number; rate: number; sprayBasis: string; nozzles: number; K: number; flow: number; top: number }
export interface FireZone { id: string; key: string; name: string; rect: Rect; items: HazardEq[]; tank?: TankFoam; spray: number }
export interface TankFoam { eq: REq; D: number; H: number; /** foam goes to the rim seal, not the whole surface */ rim: boolean; /** outlet name */ outlet: string; area: number; rate: number; cool: number; /** carries the pourers of the bund it shares */ lead: boolean; bundName: string; mates: string[]; chambers: number; perChamber: number; foam: number; foamMin: number; hoses: number; hoseMin: number; bund: Rect; bundArea: number; /** compartments made by low walls; foam covers one at a time */ parts: number; pourers: number; bundFoam: number; ring: number; ringNozzles: number; ringK: number; near: string[] }
export interface Part { name: string; /** water L/min */ water: number; /** foam solution L/min */ solution?: number; min: number; need: number; at: string }
export interface Scenario { id: string; name: string; parts: Part[]; flow: number; volume: number; concentrate: number; basis: string }
export interface Placed extends FireItem { tag: string; targets: string[]; s?: number }
export interface Deluge { tag: string; zone: FireZone; e: number; n: number; flow: number; nps: number; need: number; gap: number; s: number }
export interface Room extends Omit<FireBuilding, 'use'> { use: BuildingUse | 'pumphouse'; heads?: number; design?: number; flow?: number; headFlow?: number; headP?: number; gas?: { volume: number; cylinders: number } }
interface Take { id: string; tag: string; kind: 'hydrant' | 'monitor' | 'deluge' | 'foam' | 'feed'; e: number; n: number; s: number; on: [number, number]; len: number }
export interface Ring { rect: Rect; length: number; nps: number; id: number; C: number; takes: Take[]; valves: { tag: string; s: number; at: [number, number] }[]; feeds: Take[]; feedLen: number[]; loss: number; lossCut: number; v: number; cut: string; tried: { nps: number; normal: number; cut: number; v: number }[] }
export interface PumpSet { duty: number; rated: number; gpm: number; p: number; head: number; motor: number; diesel: number; fuel: number; jockey: { q: number; p: number; motor: number }; starts: [string, number][]; shutoff: number; count: number }
export interface Station { e: number; n: number; house: Room; tanks: { tag: string; e: number; n: number; D: number; H: number; vol: number }[]; work: number; refill: number; pumps: PumpSet }
export interface Foam { pct: number; type: string; e: number; n: number; s: number; solution: number; needed: number; line: number; working: number; reserve: number; tank: number; totes: number }
export interface Issue { level: 'error' | 'warning' | 'info'; subject: string; text: string }
export interface Fire { cfg: Required<Pick<FireConfig, 'hours' | 'foamPct' | 'main' | 'storage' | 'reach'>>; auto: boolean; hazards: HazardEq[]; zones: FireZone[]; scenarios: Scenario[]; govern: Scenario; largest: Scenario; items: Placed[]; deluges: Deluge[]; ring: Ring; station: Station; foam: Foam | null; rooms: Room[]; passive: Passive[]; issues: Issue[]; calcs: CalcSheet[] }
export interface Passive { item: string; what: string; area: number; why: string }

// ---------------------------------------------------------------- Geometry
const rectOf = (bs: { min: Vec3; max: Vec3 }[]): Rect => ({ x0: Math.min(...bs.map(b => b.min[0])), y0: Math.min(...bs.map(b => b.min[1])), x1: Math.max(...bs.map(b => b.max[0])), y1: Math.max(...bs.map(b => b.max[1])) });
const join = (a: Rect, b: Rect): Rect => ({ x0: Math.min(a.x0, b.x0), y0: Math.min(a.y0, b.y0), x1: Math.max(a.x1, b.x1), y1: Math.max(a.y1, b.y1) });
export const grow = (a: Rect, g: number): Rect => ({ x0: a.x0 - g, y0: a.y0 - g, x1: a.x1 + g, y1: a.y1 + g });
export const gapR = (a: Rect, b: Rect) => Math.hypot(Math.max(0, a.x0 - b.x1, b.x0 - a.x1), Math.max(0, a.y0 - b.y1, b.y0 - a.y1));
export const gapP = (a: Rect, e: number, n: number) => Math.hypot(Math.max(0, a.x0 - e, e - a.x1), Math.max(0, a.y0 - n, n - a.y1));
const mid = (a: Rect): [number, number] => [(a.x0 + a.x1) / 2, (a.y0 + a.y1) / 2], r1 = (x: number) => Math.round(x * 10) / 10;
const footprint = (e: REq): Rect => { const a = rectOf(e.boxes); if (!e.spared) return a; const [dx, dy] = spareOffset(e); return join(a, { x0: a.x0 + dx, x1: a.x1 + dx, y0: a.y0 + dy, y1: a.y1 + dy }); };
/** Point at distance s along the ring, from its south-west corner, anticlockwise */
export function onRing(r: Rect, s: number): [number, number] { const w = r.x1 - r.x0, h = r.y1 - r.y0, P = 2 * (w + h); s = ((s % P) + P) % P; return s <= w ? [r.x0 + s, r.y0] : s <= w + h ? [r.x1, r.y0 + s - w] : s <= 2 * w + h ? [r.x1 - (s - w - h), r.y1] : [r.x0, r.y1 - (s - 2 * w - h)]; }
function nearestS(r: Rect, e: number, n: number) { const w = r.x1 - r.x0, h = r.y1 - r.y0, cl = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v)), x = cl(e, r.x0, r.x1), y = cl(n, r.y0, r.y1); return ([[x - r.x0, x, r.y0], [w + y - r.y0, r.x1, y], [w + h + r.x1 - x, x, r.y1], [2 * w + h + r.y1 - y, r.x0, y]] as const).map(([s, a, b]) => ({ s, on: [a, b] as [number, number], len: Math.hypot(a - e, b - n) })).sort((a, b) => a.len - b.len)[0]; }
/** Move a ring point inwards */
const inward = (r: Rect, [x, y]: [number, number], g: number): [number, number] => [x <= r.x0 + 1e-6 ? x + g : x >= r.x1 - 1e-6 ? x - g : x, y <= r.y0 + 1e-6 ? y + g : y >= r.y1 - 1e-6 ? y - g : y];

// ---------------------------------------------------------------- Hazards
const RANK: Record<Hazard, number> = { none: 0, combustible: 1, flammable: 2 };
function hazardOf(e: REq, lines: RLine[], cfg: FireConfig, p: Project): HazardEq {
  const ls = lines.filter(l => l.from.eq === e.id || l.to.eq === e.id).map(l => ({ l, ...streamHazard(l) })).sort((a, b) => RANK[b.h] - RANK[a.h]);
  const top = ls[0] ?? { h: 'none' as Hazard, why: 'no lines connected' }, hazard = cfg.hazard?.[e.id] ?? top.h, d = e.dims, zt = Math.max(...e.boxes.map(b => b.max[2]));
  const liquid = ls.some(x => x.h !== 'none' && x.l.stream.phase !== 'V') || (hazard !== 'none' && top.h === 'none');
  let area = 0, rate = rule(p, 'fire.shell'), basis = '';
  if (e.type === 'tank_h') { area = Math.PI * d.D * d.L + Math.PI * d.D ** 2 / 2; basis = 'whole shell and ends'; }
  else if (isIsland(e.type)) { area = d.L * d.W; basis = 'tanker bays, spray from the canopy'; }
  else if (e.type === 'vessel_h') { area = Math.PI * d.D * d.L + 2.17 * d.D ** 2; basis = 'whole shell and heads'; }
  else if (e.type === 'hx') { area = (Math.PI * d.D * d.L + 1.57 * d.D ** 2) * (d.shells ?? 1); basis = 'whole shell and heads'; }
  else if (['vessel_v', 'column', 'reactor', 'filter'].includes(e.type)) { const z0 = e.el + (d.h0 ?? 1), wet = Math.max(0, Math.min(d.L, 12 - z0)); area = Math.PI * d.D * wet + 1.084 * d.D ** 2 * (wet >= d.L ? 2 : 1); basis = wet < d.L ? 'shell up to 12 m above grade' : 'whole shell and heads'; }
  else if (e.type === 'pump') { area = 3 * 2 * (e.spared ? 2 : 1); rate = rule(p, 'fire.machine'); basis = e.spared ? 'both baseplates plus 0.6 m around' : 'baseplate plus 0.6 m around'; }
  else if (e.type === 'compressor') { area = (d.L + 1.2) * (d.W + 1.2); rate = rule(p, 'fire.machine'); basis = 'skid plus 0.6 m around'; }
  else if (e.type === 'aircooler') { area = d.L * d.W; basis = 'plan area'; }
  const sprayAuto = isIsland(e.type) ? hazard !== 'none' : hazard === 'flammable' && area > 0 && (e.type === 'compressor' || liquid && e.type !== 'aircooler'), spray = area > 0 && hazard !== 'none' && (cfg.spray?.[e.id] ?? sprayAuto);
  let n = Math.max(e.type === 'pump' ? (e.spared ? 4 : 2) : 4, Math.ceil(area / 4.5)); const need = area * rate; while (need / n / Math.sqrt(NOZZLE_P) > 116) n++;
  const K = K_SPRAY.find(k => k >= need / n / Math.sqrt(NOZZLE_P)) ?? 116;
  return { eq: e, hazard, auto: top.h, why: top.why, liquid, rect: footprint(e), spray, sprayAuto, area, rate, sprayBasis: basis, nozzles: n, K, flow: Math.round(n * K * Math.sqrt(NOZZLE_P)), top: zt };
}
/** NFPA 11 tables for fixed-roof tanks */
export const foamChambers = (D: number) => D <= 24 ? 1 : D <= 36 ? 2 : D <= 42 ? 3 : D <= 48 ? 4 : D <= 54 ? 5 : D <= 60 ? 6 : 6 + Math.ceil((Math.PI * (D * D - 3600) / 4) / 465);
export const foamHoses = (D: number): [number, number] => [D <= 19.5 ? 1 : D <= 36 ? 2 : 3, D <= 10.5 ? 10 : D <= 28.5 ? 20 : 30];
/** Part of a shared bund around one tank, for the zone outline */
const cell = (t: TankFoam, r: Rect): Rect => { const g = 3, q = grow(r, g), b = t.bund; return { x0: Math.max(q.x0, b.x0), y0: Math.max(q.y0, b.y0), x1: Math.min(q.x1, b.x1), y1: Math.min(q.y1, b.y1) }; };
function tankFoam(p: Project, h: HazardEq, hot: HazardEq[]): TankFoam {
  const { D, H } = h.eq.dims, rim = rimSeal(h.eq), A = rim ? Math.PI * (D * D - (D - 2 * DAM) ** 2) / 4 : Math.PI * D * D / 4, rate = rule(p, rim ? 'fire.foamRim' : 'fire.foamTank'), cool = rule(p, 'fire.tank'), ch = rim ? Math.max(1, Math.ceil(Math.PI * D / rule(p, 'fire.rimSpace'))) : Math.max(D > 12 ? 2 : 1, foamChambers(D)), sol = A * rate, [hoses, hoseMin] = foamHoses(D);
  const b = bundOf(p, h.eq.id)!, bund = b.rect, burn = b.tanks.filter(t => hot.some(q => q.eq.id === t.id)), net = b.area - b.tanks.reduce((s, t) => s + Math.PI * t.dims.D ** 2 / 4, 0), per = 2 * (bund.x1 - bund.x0 + bund.y1 - bund.y0), kb = rule(p, 'fire.foamBund'), parts = Math.max(1, Math.ceil(net / rule(p, 'fire.bundPart'))), part = net / parts, partFoam = Math.ceil(part * kb / 10) * 10;
  const shell = Math.PI * D * H, rn = Math.max(8, Math.ceil(Math.PI * D / 2.4)), ringK = K_SPRAY.find(k => k >= shell * cool / rn / Math.sqrt(NOZZLE_P)) ?? 116;
  const perChamber = Math.max(rim ? 100 : 190, Math.ceil(sol / ch / 10) * 10);
  return { eq: h.eq, D, H, rim, outlet: rim ? 'rim seal foam outlet' : 'foam chamber', area: A, rate, cool, lead: burn[0]?.id === h.eq.id, bundName: b.name, mates: burn.filter(t => t.id !== h.eq.id).map(t => t.tag), chambers: ch, perChamber, foam: perChamber * ch, foamMin: rim ? 20 : h.hazard === 'flammable' ? 55 : 30, hoses, hoseMin, bund, bundArea: net, parts, pourers: parts === 1 ? Math.max(2, Math.ceil(per / 9), Math.ceil(net * kb / 225)) : parts * Math.max(2, Math.ceil(partFoam / 500), Math.ceil(4 * Math.sqrt(part) / 18)), bundFoam: partFoam, ring: Math.round(Math.max(rn * ringK * Math.sqrt(NOZZLE_P), shell * cool)), ringNozzles: rn, ringK, near: [] };
}
function makeZones(p: Project, hz: HazardEq[]): FireZone[] {
  let g = hz.filter(h => h.eq.type !== 'tank').map(h => ({ rect: h.rect, items: [h] }));
  for (;;) { // join the closest neighbours while they are within 15 m and the zone stays below 30 m a side
    let best: [number, number, number] | null = null;
    for (let i = 0; i < g.length; i++) for (let j = i + 1; j < g.length; j++) { const d = gapR(g[i].rect, g[j].rect), u = join(g[i].rect, g[j].rect); if (d < 15 && Math.max(u.x1 - u.x0, u.y1 - u.y0) <= 30 && (!best || d < best[0])) best = [d, i, j]; }
    if (!best) break; const [, i, j] = best; g[i] = { rect: join(g[i].rect, g[j].rect), items: [...g[i].items, ...g[j].items] }; g = g.filter((_, k) => k !== j);
  }
  const all: Omit<FireZone, 'id' | 'name'>[] = [...g.map(q => ({ ...q, key: q.items.map(h => h.eq.id).sort()[0], spray: q.items.reduce((s, h) => s + (h.spray ? h.flow : 0), 0) })), ...hz.filter(h => h.eq.type === 'tank').map(h => { const t = tankFoam(p, h, hz); return { rect: t.mates.length ? cell(t, h.rect) : t.bund, items: [h], key: h.eq.id, tank: t, spray: t.ring }; })];
  const z = all.sort((a, b) => a.rect.x0 - b.rect.x0 || a.rect.y0 - b.rect.y0).map((q, i) => ({ ...q, id: `FZ-${i + 1}`, name: q.items.map(h => h.eq.tag).join(', ') }));
  for (const a of z) if (a.tank) a.tank.near = z.filter(b => b !== a && b.tank && gapR(b.items[0].rect, a.items[0].rect) < Math.max(15, a.tank!.D)).map(b => b.items[0].eq.tag);
  return z;
}

// ---------------------------------------------------------------- Hydraulics
/** Hazen-Williams loss, bar per metre. Q L/min, d mm */
export const hw = (Q: number, C: number, d: number) => 6.05e5 * Math.abs(Q) ** 1.85 / (C ** 1.85 * d ** 4.87);
export interface NetPipe { a: number; b: number; L: number }
/** Pressures (relative to node 0, bar) and flows in a looped network, by the gradient method. `draw` in L/min per node. */
export function network(n: number, pipes: NetPipe[], draw: number[], C: number, d: number): { p: number[]; q: number[] } {
  const r = pipes.map(x => hw(1, C, d) * Math.max(0.1, x.L)), q = pipes.map(() => 500); let p = Array(n).fill(0) as number[];
  for (let it = 0; it < 60; it++) {
    const A = Array.from({ length: n - 1 }, () => Array(n).fill(0) as number[]);
    pipes.forEach(({ a, b }, i) => { const g = 1.85 * r[i] * Math.max(1e-3, Math.abs(q[i])) ** 0.85, y = 1 / g, w = q[i] - q[i] / 1.85; // linearised: q = w + y (pa - pb)
      for (const [m, o, s] of [[a, b, 1], [b, a, -1]] as const) if (m) { A[m - 1][m - 1] += y; if (o) A[m - 1][o - 1] -= y; A[m - 1][n - 1] -= s * w; } });
    for (let i = 1; i < n; i++) A[i - 1][n - 1] -= draw[i] ?? 0;
    for (let i = 0; i < n - 1; i++) { let m = i; for (let k = i + 1; k < n - 1; k++) if (Math.abs(A[k][i]) > Math.abs(A[m][i])) m = k; [A[i], A[m]] = [A[m], A[i]]; const v = A[i][i] || 1e-12; for (let k = i + 1; k < n - 1; k++) { const t = A[k][i] / v; if (t) for (let c = i; c < n; c++) A[k][c] -= t * A[i][c]; } }
    const x = Array(n - 1).fill(0) as number[]; for (let i = n - 2; i >= 0; i--) { let s = A[i][n - 1]; for (let c = i + 1; c < n - 1; c++) s -= A[i][c] * x[c]; x[i] = s / (A[i][i] || 1e-12); }
    p = [0, ...x]; let err = 0;
    pipes.forEach(({ a, b }, i) => { const g = 1.85 * r[i] * Math.max(1e-3, Math.abs(q[i])) ** 0.85, nq = q[i] - q[i] / 1.85 + (p[a] - p[b]) / g; err = Math.max(err, Math.abs(nq - q[i])); q[i] = nq; });
    if (err < 0.01) break;
  }
  return { p, q };
}

// ---------------------------------------------------------------- Design
const memo = new WeakMap<Project, Fire>();
export function fire(p: Project): Fire { const h = memo.get(p); if (h) return h; const v = design(p); memo.set(p, v); return v; }
const DIESEL_LK = 5.07;

function design(p: Project): Fire {
  const cfgIn = p.fire ?? {}, cfg = { hours: cfgIn.hours ?? 4, foamPct: cfgIn.foamPct ?? 3 as const, main: cfgIn.main ?? 'buried' as const, storage: cfgIn.storage ?? '2x50' as const, reach: cfgIn.reach ?? 40 };
  const r = resolve(p), majors = r.equipment.filter(e => !isNode(e.type)), issues: Issue[] = [], calcs: CalcSheet[] = [];
  const hazards = majors.map(e => hazardOf(e, r.lines, cfgIn, p)), hot = hazards.filter(h => h.hazard !== 'none'), zones = makeZones(p, hot), bundRect = (e: REq) => bundOf(p, e.id)!.rect, pct = cfg.foamPct / 100;
  // Ring main: outside every hazard by the stand-off, and clear of everything else
  const rk = p.rack; let R: Rect = grow({ x0: rk.e0, x1: rk.e1, y0: rk.n - rk.width / 2, y1: rk.n + rk.width / 2 }, 5);
  for (const h of hazards) R = join(R, grow(h.eq.type === 'tank' ? bundRect(h.eq) : h.rect, h.hazard === 'none' ? 6 : h.eq.type === 'tank' ? 10 : STANDOFF)); for (const z of zones) R = join(R, grow(z.items.map(i => i.rect).reduce(join), STANDOFF));
  R = { x0: Math.floor(R.x0), y0: Math.floor(R.y0), x1: Math.ceil(R.x1), y1: Math.ceil(R.y1) };
  const P = 2 * (R.x1 - R.x0 + R.y1 - R.y0), sWest = (n: number) => P - (n - R.y0);

  // ---- Buildings and sprinklers
  const place = cfgIn.place ?? {}, [ste, stn] = place.ST ?? [R.x0 - 10, Math.min((R.y0 + R.y1) / 2 - 6, R.y1 - 26)];
  const sprinkle = (b: Room): Room => { const c = BUILDING[b.use].cls; if (!c) { const V = b.L * b.W * b.H * (BUILDING[b.use].part ?? 1), gas = V * Math.log(100 / 60); return { ...b, gas: { volume: gas, cylinders: Math.ceil(gas / 22) } }; } const s = SPRINKLER[c], A = b.L * b.W, act = Math.min(A, s.area), des = Math.max(1, Math.ceil(act / s.cover)), across = Math.ceil(b.L / Math.sqrt(s.cover)) * Math.ceil(b.W / Math.sqrt(s.cover)), q = Math.max(s.dens * act / des, s.K * Math.sqrt(0.5)); return { ...b, heads: across, design: des, headFlow: q, headP: (q / s.K) ** 2, flow: Math.round(q * des * 1.1) }; };
  const house = (n: number): Room => sprinkle({ id: 'PH', name: 'Fire pump house', use: 'pumphouse', e: ste - (4.5 * n + 4) / 2, n: stn, L: 4.5 * n + 4, W: 9, H: 4.5 });
  const extra: Room[] = (cfgIn.buildings ?? firstBuildings(p, R)).map(sprinkle), ph = house(2);
  // ---- Movable items
  const auto = !cfgIn.items, raw = cfgIn.items ?? autoItems(p, hazards, zones, R, P, cfg.reach, [ph, ...extra]), count: Record<string, number> = {};
  const items: Placed[] = raw.map(i => { const k = KIND[i.kind].pre; count[k] = (count[k] ?? 0) + 1; return { ...i, tag: `${k}-${p.area + count[k]}`, targets: i.kind === 'monitor' || i.kind === 'foam_monitor' ? hot.filter(h => gapP(h.rect, i.e, i.n) <= cfg.reach).map(h => h.eq.tag) : [] }; });
  const hyd = items.filter(i => i.kind === 'hydrant'), mons = items.filter(i => i.kind === 'monitor' || i.kind === 'foam_monitor');

  // ---- Deluge valves and foam station
  const free = (e: number, n: number, g: number) => zones.every(z => z.items.every(h => gapP(h.rect, e, n) >= g)) && hazards.every(h => gapP(h.rect, e, n) >= 2);
  const spot = (to: [number, number], g: number, taken: [number, number][]) => { let best: [number, number] = inward(R, onRing(R, 0), 3), bd = Infinity; for (let s = 1; s < P; s += 1.5) { const q = inward(R, onRing(R, s), 3), d = Math.hypot(q[0] - to[0], q[1] - to[1]); if (d < bd && Math.abs(q[1] - rk.n) > rk.width / 2 + 2 && free(q[0], q[1], g) && taken.every(t => Math.hypot(t[0] - q[0], t[1] - q[1]) > 5)) { bd = d; best = q; } } return [r1(best[0]), r1(best[1])] as [number, number]; };
  const taken: [number, number][] = [...hyd, ...mons].map(i => [i.e, i.n]), deluges: Deluge[] = [];
  for (const z of zones.filter(q => q.spray > 0)) {
    const at = place[`DV:${z.key}`] ?? spot(mid(z.rect), 15, taken); taken.push(at); const nps = [2, 3, 4, 6, 8, 10].find(q => z.spray / 60000 / (Math.PI * ((od(q) - 2 * wall(q, '40')) / 1000) ** 2 / 4) <= 5) ?? 10, top = z.tank ? z.tank.H : Math.max(...z.items.filter(h => h.spray).map(h => h.top));
    deluges.push({ tag: `DV-${p.area + deluges.length + 1}`, zone: z, e: at[0], n: at[1], flow: z.spray, nps, need: NOZZLE_P + top * 0.0981 + 0.7 + 1.5, gap: Math.min(...z.items.map(h => gapP(h.rect, ...at))), s: nearestS(R, ...at).s });
  }
  const tanks = zones.filter(z => z.tank), fsAt = tanks.length ? place.FS ?? spot([tanks.reduce((s, z) => s + mid(z.rect)[0], 0) / tanks.length, tanks.reduce((s, z) => s + mid(z.rect)[1], 0) / tanks.length], 15, taken) : null;

  // ---- Fire scenarios
  const near = (z: FireZone) => [...mons].sort((a, b) => gapP(z.rect, a.e, a.n) - gapP(z.rect, b.e, b.n)), T = cfg.hours * 60, sc: Scenario[] = [];
  const add = (id: string, name: string, parts: Part[], basis: string) => { const k = parts.filter(q => q.water > 0 || q.solution); sc.push({ id, name, parts: k, flow: k.reduce((s, q) => s + q.water, 0), volume: k.reduce((s, q) => s + q.water * q.min, 0) / 1000, concentrate: k.reduce((s, q) => s + (q.solution ?? 0) * pct * q.min, 0), basis }); };
  const foamPart = (name: string, sol: number, min: number, need: number): Part => ({ name, solution: sol, water: sol * (1 - pct), min, need, at: 'foam' }), hose = (n = 1): Part => ({ name: n > 1 ? `${n} hydrants` : 'Hose streams, 1 hydrant', water: HYDRANT * n, min: T, need: RESIDUAL, at: 'hose' });
  for (const z of zones) {
    const dv = deluges.find(d => d.zone === z), m = near(z).slice(0, z.spray ? 2 : 3);
    if (!z.tank) add(z.id, `Fire in ${z.id}: ${z.name}`, [...(dv ? [{ name: 'Water spray, whole zone', water: dv.flow, min: T, need: dv.need, at: dv.tag }] : []), ...m.map(q => ({ name: `Monitor ${q.tag}`, water: MONITOR, min: T, need: RESIDUAL, at: q.tag })), hose()], z.spray ? 'All spray in the zone, two monitors and one hydrant together' : 'Three monitors and one hydrant together');
    else {
      const t = z.tank, cool: Part[] = [{ name: `Shell cooling, ${t.eq.tag}`, water: t.ring, min: T, need: dv!.need, at: dv!.tag }, ...t.near.map(n => { const o = deluges.find(d => d.zone.tank?.eq.tag === n)!; return { name: `Exposure cooling, ${n}, half ring`, water: o.flow / 2, min: T, need: o.need, at: o.tag }; })], up = 3.5 + t.H * 0.0981 + 2.5;
      add(z.id, `${t.rim ? 'Rim seal fire' : 'Tank fire'}: ${t.eq.tag}`, [foamPart(`${t.chambers} ${t.outlet}${t.chambers > 1 ? 's' : ''}`, t.foam, t.foamMin, up), foamPart(`${t.hoses} foam hose${t.hoses > 1 ? 's' : ''}`, t.hoses * 189, t.hoseMin, 6), ...cool, hose()], `Foam on the ${t.rim ? 'rim seal' : 'full liquid surface'}, supplementary foam hoses, shell cooling and one hydrant`);
      if (t.lead) add(`${z.id}B`, `Bund fire: ${[t.eq.tag, ...t.mates].join(', ')}`, [foamPart(t.parts > 1 ? `${t.pourers / t.parts} bund foam pourers, one of ${t.parts} compartments` : `${t.pourers} bund foam pourers`, t.bundFoam, 30, 5.5), foamPart(`${t.hoses} foam hose${t.hoses > 1 ? 's' : ''}`, t.hoses * 189, t.hoseMin, 6), ...cool, ...t.mates.filter(n => !t.near.includes(n)).map(n => { const o = deluges.find(d => d.zone.tank?.eq.tag === n)!; return { name: `Shell cooling, ${n}`, water: o.flow, min: T, need: o.need, at: o.tag }; }), hose()], `Foam over ${t.parts > 1 ? 'one compartment of the bund' : 'the bund floor'}, shell cooling and one hydrant`);
    }
  }
  for (const b of [ph, ...extra].filter(q => q.flow)) { const c = SPRINKLER[BUILDING[b.use].cls!]; add(b.id, `Fire in ${b.name.toLowerCase()}`, [{ name: `${b.design} sprinklers, ${c.name.toLowerCase()}`, water: b.flow!, min: c.min, need: b.headP! + b.H * 0.0981 + 1.5, at: b.id }, { name: 'Hose allowance', water: c.hose, min: c.min, need: RESIDUAL, at: 'hose' }], `${c.dens} L/min.m2 over ${f(Math.min(b.L * b.W, c.area))} m2`); }
  if (!zones.length) add('SITE', 'Fire on the site, no flammable equipment', [hose(2)], 'Two hydrants together');
  const govern = sc.reduce((a, b) => b.flow > a.flow ? b : a), largest = sc.reduce((a, b) => b.volume > a.volume ? b : a);

  // ---- Ring main hydraulics
  const takes: Take[] = [], on = (id: string, tag: string, kind: Take['kind'], e: number, n: number) => { const q = nearestS(R, e, n); takes.push({ id, tag, kind, e, n, ...q }); };
  hyd.forEach(i => on(i.id, i.tag, 'hydrant', i.e, i.n)); mons.forEach(i => on(i.id, i.tag, 'monitor', i.e, i.n)); deluges.forEach(d => on(d.tag, d.tag, 'deluge', d.e, d.n)); if (fsAt) on('foam', 'FOAM', 'foam', ...fsAt);
  const h3 = (R.y1 - R.y0) / 4, fN = (sgn: number) => { let n = Math.min(R.y1 - 4, Math.max(R.y0 + 4, (R.y0 + R.y1) / 2 + sgn * h3)); if (Math.abs(n - rk.n) < rk.width / 2 + 3) n = rk.n + sgn * (rk.width / 2 + 3); return n; };
  const feeds: Take[] = [-1, 1].map((g, i) => { const n = fN(g), s = sWest(n); return { id: `feed${i}`, tag: `Feed ${i + 1}`, kind: 'feed', e: R.x0, n, s, on: [R.x0, n], len: 0 }; }), feedLen = feeds.map(q => Math.abs(q.e - ph.e) + Math.abs(q.n - ph.n));
  const nodes = [...takes, ...feeds].sort((a, b) => a.s - b.s), idx = new Map(nodes.map((q, i) => [q.id, i + 1])), byTag = new Map(nodes.map(q => [q.tag, q]));
  const loop: NetPipe[] = nodes.map((q, i) => { const w = nodes[(i + 1) % nodes.length]; return { a: i + 1, b: (i + 1) % nodes.length + 1, L: ((w.s - q.s + P) % P) }; }), feedPipe: NetPipe[] = feeds.map((q, i) => ({ a: 0, b: idx.get(q.id)!, L: feedLen[i] }));
  const dist2 = (q: Take) => Math.min(...feeds.map(w => { const d = Math.abs(q.s - w.s); return Math.min(d, P - d); })), remote = takes.filter(q => q.kind === 'hydrant').sort((a, b) => dist2(b) - dist2(a))[0], C = cfg.main === 'buried' ? 140 : 120, idOf = (n: number) => od(n) - 2 * wall(n, '40');
  /** Pressure wanted at the pump discharge for one scenario, and the friction to the worst user */
  const run = (s: Scenario, nps: number, cut: number) => {
    const draw = Array(nodes.length + 1).fill(0) as number[], use: { node: number; need: number }[] = [];
    for (const q of s.parts) { const t = q.at === 'foam' ? takes.find(x => x.kind === 'foam') : q.at === 'hose' ? remote : byTag.get(q.at); if (!t) continue; const lat = hw(q.water, C, idOf(q.at === 'hose' || t.kind === 'monitor' ? 6 : 8)) * (t.len + 5), i = idx.get(t.id)!; draw[i] += q.water; use.push({ node: i, need: q.need + lat }); }
    const v = network(nodes.length + 1, [...loop.filter((_, i) => i !== cut), ...feedPipe], draw, C, idOf(nps)), w = use.map(u => ({ req: u.need - v.p[u.node], loss: -v.p[u.node] })).sort((a, b) => b.req - a.req)[0] ?? { req: RESIDUAL, loss: 0 };
    return { ...w, q: Math.max(0, ...v.q.map(Math.abs)) };
  };
  const live = sc.filter(s => s.parts.some(q => byTag.has(q.at) || q.at === 'foam' || q.at === 'hose')), tried: Ring['tried'] = [], check = (nps: number) => {
    let normal = 0, cutLoss = 0, req = 0, cutAt = '', q = 0;
    for (const s of live) { const a = run(s, nps, -1); normal = Math.max(normal, a.loss); q = Math.max(q, a.q); req = Math.max(req, a.req); }
    const top = [...live].sort((a, b) => b.flow - a.flow).slice(0, 3); for (const s of top) for (let i = 0; i < loop.length; i++) { if (loop[i].L < 0.5) continue; const a = run(s, nps, i); if (a.loss > cutLoss) { cutLoss = a.loss; cutAt = `${nodes[loop[i].a - 1].tag} to ${nodes[loop[i].b - 1].tag}`; } req = Math.max(req, a.req); }
    const v = q / 60000 / (Math.PI * (idOf(nps) / 1000) ** 2 / 4); tried.push({ nps, normal, cut: cutLoss, v }); return { nps, normal, cut: cutLoss, req, cutAt, v };
  };
  let best = check(8); for (const n of [10, 12, 14, 16, 18, 20, 24]) { if (best.normal <= 1 && best.cut <= 2.5 && best.v <= 3.5) break; best = check(n); }
  if (best.normal > 1 || best.cut > 2.5 || best.v > 3.5) issues.push({ level: 'warning', subject: 'Ring main', text: 'NPS 24 is still too small. Add a cross connection or a second pump station.' });
  // Sectional valves: both sides of each feed, and never more than four users between two valves
  const valves: Ring['valves'] = [], order = [...nodes], start = order.findIndex(q => q.kind === 'feed'), seq = [...order.slice(start), ...order.slice(0, start)], add2 = (s: number) => valves.push({ tag: '', s: (s + P) % P, at: onRing(R, s) });
  let run4 = 0; seq.forEach((q, i) => { const nx = seq[(i + 1) % seq.length], g = (nx.s - q.s + P) % P, m = q.s + g / 2; if (q.kind === 'feed') { add2(nx.kind === 'feed' ? m : q.s + Math.min(2, g / 2)); run4 = 0; return; } run4++; if (nx.kind === 'feed') add2(nx.s - Math.min(2, g / 2)); else if (run4 >= 4) { add2(m); run4 = 0; } });
  valves.sort((a, b) => a.s - b.s).forEach((v, i) => { v.tag = `SV-${p.area + i + 1}`; });
  const ring: Ring = { rect: R, length: P, nps: best.nps, id: idOf(best.nps), C, takes, valves, feeds, feedLen, loss: best.normal, lossCut: best.cut, v: best.v, cut: best.cutAt, tried };

  // ---- Pumps and water storage
  const demand = govern.flow, duty = Math.max(1, Math.ceil(demand / (5000 * LPM) - 1e-9)), gpm = PUMP_GPM.find(g => g * LPM * duty >= demand) ?? 5000, rated = Math.round(gpm * LPM), pr = Math.max(8, Math.ceil((best.req + 0.5) * 2) / 2), head = pr / 0.0981;
  const shaft = rated / 60000 * pr * 1e5 / 1000 / 0.7, need150 = shaft * 1.5 * 0.65 / (0.62 / 0.7) * 1.05, motor = nextMotor(Math.max(shaft * 1.1, need150)), diesel = Math.ceil(motor * 1.1 / 5) * 5, jq = Math.max(60, Math.ceil(rated * 0.01 / 10) * 10), jp = r1(pr + 0.7);
  const pumps: PumpSet = { duty, rated, gpm, p: pr, head, motor, diesel, fuel: Math.ceil(diesel * DIESEL_LK * 1.1 / 50) * 50, jockey: { q: jq, p: jp, motor: nextMotor(jq / 60000 * jp * 1e5 / 1000 / 0.45) }, shutoff: r1(Math.min(16, pr * 1.4)), count: 2 * duty, starts: [['Jockey pump stops', r1(jp)], ['Jockey pump starts', r1(jp - 0.7)], ['Electric pump starts', r1(jp - 1.4)], ['Diesel pump starts', r1(jp - 2.1)]] };
  const work = largest.volume, each = cfg.storage === '2x50' ? work / 2 : work, tD = Math.max(4, Math.ceil(Math.cbrt(4 * each / (0.8 * Math.PI)) * 2) / 2), tH = Math.ceil((each / (Math.PI * tD * tD / 4) + 1) * 2) / 2, hs = house(2 * duty), te = hs.e - hs.L / 2 - 3 - tD / 2;
  const station: Station = { e: ste, n: stn, house: hs, pumps, work, refill: work / 8, tanks: [-1, 1].map((g, i) => ({ tag: `TK-F${p.area + i + 1}`, e: r1(te), n: r1(stn + g * (tD / 2 + 1.5)), D: tD, H: tH, vol: each })) };
  if (pr * 1.2 > 16) issues.push({ level: 'warning', subject: 'Fire pumps', text: `Rated pressure ${f(pr)} barg takes the shut-off pressure above 16 barg. Use a larger main or pressure control.` });
  if (duty > 2) issues.push({ level: 'warning', subject: 'Fire pumps', text: `${duty} duty pumps are needed. Split the largest fire zone or cut the simultaneous spray.` });

  // ---- Foam
  let foam: Foam | null = null; const monFoam = items.filter(i => i.kind === 'foam_monitor').length;
  if (fsAt) { const m = sc.reduce((a, b) => b.concentrate > a.concentrate ? b : a), need = m.concentrate, line = need * 0.1, w = Math.ceil((need + line) / 100) * 100; foam = { pct: cfg.foamPct, type: 'Synthetic fluorine-free foam (SFFF)', e: fsAt[0], n: fsAt[1], s: nearestS(R, ...fsAt).s, solution: Math.max(...sc.map(s => s.parts.reduce((x, q) => x + (q.solution ?? 0), 0))), needed: need, line, working: w, reserve: w, tank: Math.ceil(w * 1.1 / 500) * 500, totes: monFoam }; }
  else if (monFoam) foam = { pct: cfg.foamPct, type: 'Synthetic fluorine-free foam (SFFF)', e: NaN, n: NaN, s: 0, solution: 0, needed: 0, line: 0, working: 0, reserve: monFoam * 1000, tank: 0, totes: monFoam };

  // ---- Coverage checks
  for (const h of hot) {
    const m = mons.filter(i => i.targets.includes(h.eq.tag)), hy = hyd.filter(i => gapP(h.rect, i.e, i.n) <= 60), ex = items.filter(i => (i.kind === 'powder' || i.kind === 'wheeled') && gapP(h.eq.type === 'tank' ? bundRect(h.eq) : h.rect, i.e, i.n) <= 15);
    if (m.length < 2) issues.push({ level: 'warning', subject: h.eq.tag, text: `Reached by ${m.length} monitor${m.length === 1 ? '' : 's'}; two are wanted` });
    if (hy.length < 2) issues.push({ level: 'warning', subject: h.eq.tag, text: `${hy.length} hydrant${hy.length === 1 ? '' : 's'} within 60 m; two are wanted` });
    if (!ex.length) issues.push({ level: 'warning', subject: h.eq.tag, text: 'No powder extinguisher within 15 m' });
  }
  for (const i of [...hyd, ...mons]) { const c = Math.min(Infinity, ...hot.map(h => gapP(h.rect, i.e, i.n))); if (c < 12) issues.push({ level: 'warning', subject: i.tag, text: `Only ${f(c)} m from flammable equipment; keep 15 m so that people can reach it` }); }
  for (const d of deluges) if (d.gap < 12) issues.push({ level: 'warning', subject: d.tag, text: `Only ${f(d.gap)} m from the equipment it protects; keep 15 m` });
  if (!hyd.length) issues.push({ level: 'error', subject: 'Hydrants', text: 'There are no hydrants' });
  else { const ss = takes.filter(q => q.kind === 'hydrant').map(q => q.s).sort((a, b) => a - b), g = Math.max(...ss.map((s, i) => i ? s - ss[i - 1] : s + P - ss[ss.length - 1])); if (g > 60) issues.push({ level: 'warning', subject: 'Hydrants', text: `Two hydrants are ${Math.round(g)} m apart along the main; keep them within 60 m` }); }
  const flam = hot.filter(h => h.hazard === 'flammable'), stGap = Math.min(Infinity, ...flam.flatMap(h => [hs, ...extra.filter(b => b.use === 'electrical')].map(b => gapR(h.rect, { x0: b.e - b.L / 2, x1: b.e + b.L / 2, y0: b.n - b.W / 2, y1: b.n + b.W / 2 })))); if (stGap < 25) issues.push({ level: 'warning', subject: 'Pump house and switchroom', text: `Only ${f(stGap)} m from flammable equipment. Move them away or check blast and heat loads.` });
  const rooms = [hs, ...extra], out: Fire = { cfg, auto, hazards, zones, scenarios: sc, govern, largest, items, deluges, ring, station, foam, rooms, passive: passive(p, hot), issues, calcs };
  out.calcs = calcSheets(out); return out;
}

/** First layout of hydrants, monitors, extinguishers and detectors */
export function autoItems(p: Project, hazards: HazardEq[], zones: FireZone[], R: Rect, P: number, reach: number, rooms: Room[]): FireItem[] {
  const bundRect = (e: REq) => bundOf(p, e.id)!.rect, o: FireItem[] = [], rk = p.rack, hw2 = rk.width / 2, hot = hazards.filter(h => h.hazard !== 'none'), n: Record<string, number> = {}, put = (kind: FireKind, e: number, y: number) => { n[kind] = (n[kind] ?? 0) + 1; o.push({ id: `${kind}${n[kind]}`, kind, e: r1(e), n: r1(y) }); };
  const clearRack = (q: [number, number]) => Math.abs(q[1] - rk.n) > hw2 + 1.5 || q[0] < rk.e0 - 2.5 || q[0] > rk.e1 + 2.5;
  const nh = Math.max(4, Math.ceil(P / rule(p, 'fire.space'))); for (let i = 0; i < nh; i++) { let s = (i + 0.35) * P / nh, q = inward(R, onRing(R, s), 1.5); for (let k = 0; k < 12 && !clearRack(q); k++) { s += 1; q = inward(R, onRing(R, s), 1.5); } put('hydrant', ...q); }
  // Extra hydrants on branches for equipment in the middle of a wide plot
  const reach2 = (h: HazardEq) => o.filter(i => i.kind === 'hydrant' && gapP(h.rect, i.e, i.n) <= 58).length; for (let k = 0; k < 12; k++) { const far = hot.filter(h => reach2(h) < 2); if (!far.length) break; let best: [number, number] | null = null, bv = 0; for (let e = R.x0 + 6; e < R.x1 - 6; e += 3) for (let y = R.y0 + 6; y < R.y1 - 6; y += 3) { if (!clearRack([e, y]) || o.some(i => Math.hypot(i.e - e, i.n - y) < 12) || !hazards.every(h => gapP(h.eq.type === 'tank' ? bundRect(h.eq) : h.rect, e, y) >= (h.eq.type === 'tank' ? 1.5 : h.hazard === 'none' ? 2.5 : 15) && (h.eq.type !== 'tank' || gapP(h.rect, e, y) >= 15))) continue; const v = far.filter(h => gapP(h.rect, e, y) <= 58).length - nearestS(R, e, y).len / 1000; if (v > bv) { bv = v; best = [e, y]; } } if (!best || bv < 0.5) break; put('hydrant', ...best); }
  // Monitors: greedy cover, two per target from directions at least 45 degrees apart
  const cand: { at: [number, number]; pen: number }[] = []; for (let s = 0; s < P; s += 4) { const q = inward(R, onRing(R, s), 1.5); if (clearRack(q) && o.every(h => Math.hypot(h.e - q[0], h.n - q[1]) > 3)) cand.push({ at: q, pen: 0 }); }
  for (let e = R.x0 + 8; e < R.x1 - 4; e += 6) for (let y = R.y0 + 8; y < R.y1 - 4; y += 6) if (clearRack([e, y]) && hazards.every(h => gapP(h.eq.type === 'tank' ? bundRect(h.eq) : h.rect, e, y) >= (h.hazard === 'none' ? 2.5 : 15))) cand.push({ at: [e, y], pen: 0.6 });
  const got = new Map(hot.map(h => [h, [] as number[]])), dir = (h: HazardEq, q: [number, number]) => { const c = mid(h.rect); return Math.atan2(q[1] - c[1], q[0] - c[0]); }, apart = (a: number, b: number) => { const d = Math.abs(a - b) % (2 * Math.PI); return Math.min(d, 2 * Math.PI - d); };
  for (let k = 0; k < 40; k++) {
    let best: { c: (typeof cand)[number]; v: number } | null = null;
    for (const c of cand) { let v = -c.pen; for (const h of hot) { const g = got.get(h)!, d = gapP(h.rect, ...c.at); if (g.length < 2 && d <= reach - 1 && g.every(a => apart(a, dir(h, c.at)) > Math.PI / 4)) v += 1.2 - 0.5 * d / reach; } if (v > (best?.v ?? 0.05)) best = { c, v }; }
    if (!best) break; const c = best.c; let liq = false; for (const h of hot) { const g = got.get(h)!; if (gapP(h.rect, ...c.at) <= reach - 1) { liq ||= h.liquid; if (g.length < 2 && g.every(a => apart(a, dir(h, c.at)) > Math.PI / 4)) g.push(dir(h, c.at)); } }
    put(liq ? 'foam_monitor' : 'monitor', ...c.at); cand.splice(cand.indexOf(c), 1); for (let i = cand.length - 1; i >= 0; i--) if (Math.hypot(cand[i].at[0] - c.at[0], cand[i].at[1] - c.at[1]) < 6) cand.splice(i, 1);
  }
  // Hose reels and extinguishers beside the rack columns, or next to the equipment where the rack is too far
  const open = (e: number, y: number, g = 0.8) => hazards.every(h => gapP(h.eq.type === 'tank' ? bundRect(h.eq) : h.rect, e, y) >= g), cols: [number, number][] = []; for (let e = rk.e0; e <= rk.e1 + 0.01; e += 6) for (const s of [-1, 1]) if (open(e, rk.n + s * (hw2 + 0.9))) cols.push([e, rk.n + s * (hw2 + 0.9)]);
  const wide = (h: HazardEq) => h.eq.type === 'tank' ? bundRect(h.eq) : h.rect, corners = (h: HazardEq, g: number) => { const w = grow(wide(h), h.eq.type === 'tank' ? 1.5 : g); return ([[w.x0, w.y0], [w.x1, w.y0], [w.x0, w.y1], [w.x1, w.y1]] as [number, number][]).filter(q => open(...q) && Math.abs(q[1] - rk.n) > hw2 + 0.5); };
  const cover = (kind: FireKind, targets: HazardEq[], range: number, pts: [number, number][]) => { const from = (h: HazardEq) => kind === 'powder' ? wide(h) : h.rect; let left = [...targets]; const pool = [...pts]; while (left.length && pool.length) { const c = pool.map(q => ({ q, v: left.filter(h => gapP(from(h), ...q) <= range).length, d: left.reduce((s, h) => s + gapP(from(h), ...q), 0) })).sort((a, b) => b.v - a.v || a.d - b.d)[0]; if (!c.v) break; put(kind, ...c.q); left = left.filter(h => gapP(from(h), ...c.q) > range); pool.splice(pool.indexOf(c.q), 1); } };
  cover('hose_reel', hot.length ? hot : hazards, 28, cols); cover('powder', hot, 14, [...cols.map(([e, y]) => [e + 1.2, y] as [number, number]), ...hazards.flatMap(h => corners(h, 2.5))]); cover('powder', hazards.filter(h => h.hazard === 'none' && !o.some(i => i.kind === 'powder' && gapP(h.rect, i.e, i.n) <= 23)), 22, cols.map(([e, y]) => [e + 1.2, y] as [number, number]));
  for (const z of zones) { const h = z.items.find(q => ['pump', 'compressor', 'heater', 'tank', 'load', 'unload'].includes(q.eq.type)); if (h) { const c = corners(h, 4)[0]; if (c) put('wheeled', ...c); } }
  // Detection
  for (const z of zones) { const g = grow(z.rect, z.tank ? 1 : 3), c: [number, number][] = [[g.x0, g.y0], [g.x1, g.y1], [g.x0, g.y1], [g.x1, g.y0]], ok = c.filter(q => open(...q) && Math.abs(q[1] - rk.n) > hw2 + 0.3); for (const q of (ok.length >= 3 ? ok : c).slice(0, 3)) put('flame', ...q); const m = mid(z.rect); put('siren', m[0], m[1] > rk.n ? g.y1 : g.y0); }
  for (const h of hot) { const m = mid(h.rect), two = ['pump', 'compressor', 'tank'].includes(h.eq.type), w = h.eq.type === 'tank' ? grow(bundRect(h.eq), -0.6) : grow(h.rect, 1); put('gas', m[0], w.y0); if (two) put('gas', m[0], w.y1); }
  for (const h of o.filter(q => q.kind === 'hose_reel')) put('mcp', h.e - 1, h.n); put('mcp', R.x0 + 3, rk.n + hw2 + 4); put('mcp', R.x1 - 3, rk.n + hw2 + 4);
  for (const b of rooms) { const e = b.e + b.L / 2 - 1, y = b.n - b.W / 2 - 0.8; if (b.use === 'electrical') { put('co2', e, y); put('co2', e - 6, y); } else { put('powder', e, y); if (b.use === 'pumphouse') put('co2', e - 6, y); } put('mcp', e - 3, y); }
  return o;
}
/** Steel and supports that need fireproofing: within 9 m of flammable liquid, up to 9 m high */
function passive(p: Project, hot: HazardEq[]): Passive[] {
  const o: Passive[] = [], liq = hot.filter(h => h.hazard === 'flammable' && h.liquid), k = p.rack, cols: number[] = []; if (!liq.length) return o;
  for (let e = k.e0; e <= k.e1 + 0.01; e += 6) for (const s of [-1, 1]) if (liq.some(h => gapP(h.rect, e, k.n + s * k.width / 2) <= 9)) cols.push(e);
  if (cols.length) o.push({ item: 'Pipe rack columns and first-tier beams', what: `${cols.length} columns, E ${Math.min(...cols)} to E ${Math.max(...cols)}, grade to EL +${f(Math.min(9, k.el))}`, area: cols.length * 1.0 * Math.min(9, k.el) + cols.length / 2 * k.width * 1.0, why: 'Within 9 m of flammable liquid' });
  for (const h of liq) {
    const e = h.eq, d = e.dims; if ((e.type === 'column' || e.type === 'vessel_v') && d.h0 > 0.5) o.push({ item: `${e.tag} skirt`, what: `Outside${d.D >= 1.2 ? ' and inside' : ''}, height ${f(d.h0)} m`, area: Math.PI * d.D * d.h0 * (d.D >= 1.2 ? 2 : 1), why: 'Vessel support' });
    else if (e.type === 'reactor' || e.type === 'filter') o.push({ item: `${e.tag} legs`, what: `4 legs, ${f(d.h0 ?? 1)} m`, area: 4 * 0.6 * (d.h0 ?? 1), why: 'Vessel support' });
    else if ((e.type === 'vessel_h' || e.type === 'hx') && d.h0 > 0.45 && e.el < 9) o.push({ item: `${e.tag} saddles`, what: '2 steel saddles higher than 0.3 m, unless concrete', area: 2 * 2 * d.D * 0.85 * d.h0, why: 'Vessel support' });
    if (e.el > 0.5) o.push({ item: `${e.tag} support structure`, what: `Columns and beams, grade to EL +${f(Math.min(e.el, 9))}`, area: 4 * Math.min(e.el, 9) + 2 * ((h.rect.x1 - h.rect.x0) + (h.rect.y1 - h.rect.y0)), why: 'Holds liquid-filled equipment' });
  }
  return o.map(q => ({ ...q, area: Math.round(q.area) }));
}

const row = (label: string, value: string | number, unit = '', note = '') => ({ label, value: typeof value === 'number' ? f(value) : value, unit, note });
function calcSheets(x: Fire): CalcSheet[] {
  const o: CalcSheet[] = [], add = (subject: string, title: string, ref: string, rows: CalcSheet['rows'], result: string) => o.push({ id: `FIRE-${o.length + 1}`, subject, title, ref, rows, result }), { ring: g, station: s } = x;
  for (const h of x.hazards.filter(q => q.spray)) add(h.eq.fullTag, 'Water spray', 'NFPA 15, API 2030', [row('Protected area', h.area, 'm2', h.sprayBasis), row('Rate', h.rate, 'L/min.m2'), row('Minimum flow', h.area * h.rate, 'L/min'), row('Nozzles', h.nozzles, '', `K ${h.K} at ${NOZZLE_P} bar`)], `${h.nozzles} nozzles, ${f(h.flow)} L/min`);
  for (const z of x.zones.filter(q => q.tank)) { const t = z.tank!; add(t.eq.tag, 'Tank foam and cooling', `NFPA 11 ${t.rim ? 'rim seals of floating roofs' : 'fixed-roof tanks'}; API 2030 cooling`, [row('Diameter', t.D, 'm'), t.rim ? row('Rim seal area', t.area, 'm2', `Foam dam ${DAM} m from the shell`) : row('Liquid surface', t.area, 'm2'), row('Foam solution rate', t.rate, 'L/min.m2'), row(t.rim ? 'Rim seal foam outlets' : 'Foam chambers', t.chambers, '', t.rim ? `${t.perChamber} L/min each, round the shell` : `${t.perChamber} L/min each; two at least above 12 m diameter`), row('Application time', t.foamMin, 'min'), row('Supplementary hoses', `${t.hoses} x 189`, 'L/min', `${t.hoseMin} min`), row('Bund area less tanks', t.bundArea, 'm2', t.parts > 1 ? `${t.parts} compartments, divided by walls 0.5 m high` : ''), row('Bund foam pourers', t.pourers, '', `${t.bundFoam} L/min ${t.parts > 1 ? 'in one compartment' : 'in total'} for 30 min`), row('Shell area', Math.PI * t.D * t.H, 'm2'), row('Shell cooling', t.ring, 'L/min', `${t.ringNozzles} nozzles K ${t.ringK}`)], `${f(t.foam)} L/min foam solution to the tank, ${f(t.ring)} L/min cooling`); }
  for (const b of x.rooms.filter(q => q.flow)) { const c = SPRINKLER[BUILDING[b.use].cls!]; add(b.name, 'Sprinklers', 'NFPA 13 density / area', [row('Class', c.name), row('Floor area', b.L * b.W, 'm2'), row('Density', c.dens, 'L/min.m2'), row('Operating area', Math.min(b.L * b.W, c.area), 'm2'), row('Heads installed', b.heads!, '', `K ${c.K}, ${c.cover} m2 each at most`), row('Heads operating', b.design!), row('Flow per head', b.headFlow!, 'L/min'), row('Pressure at the last head', b.headP!, 'bar')], `${f(b.flow!)} L/min including 10 % for imbalance`); }
  add('Demand', 'Governing fire', 'One major fire at a time', x.scenarios.map(q => row(q.name, q.flow, 'L/min', `${f(q.volume)} m3${q.concentrate ? `, ${f(q.concentrate)} L concentrate` : ''}`)), `Flow: ${x.govern.name}, ${f(x.govern.flow)} L/min. Volume: ${x.largest.name}, ${f(x.largest.volume)} m3`);
  add('Ring main', 'Network calculation', `Hazen-Williams, C ${g.C}, looped network`, [row('Length', g.length, 'm'), ...g.tried.map(t => row(`NPS ${npsLabel(t.nps)}: loss to the worst user`, t.normal, 'bar', `${f(t.cut)} bar with one section shut, ${f(t.v)} m/s`)), row('Limits', '1.0 / 2.5', 'bar', 'Normal / one section shut; 3.5 m/s'), row('Worst section to lose', g.cut || '-')], `NPS ${npsLabel(g.nps)}`);
  add('Fire pumps', 'Pump selection', 'NFPA 20', [row('Demand', x.govern.flow, 'L/min'), row('Rated flow each', s.pumps.rated, 'L/min', `${s.pumps.gpm} US gpm, standard size`), row('Demand / rating', x.govern.flow / (s.pumps.rated * s.pumps.duty) * 100, '%'), row('Rated pressure', s.pumps.p, 'barg', 'Worst user with one section shut, plus 0.5 bar in the station'), row('Shut-off pressure, maximum', s.pumps.shutoff, 'barg'), row('At 150 % flow, minimum', s.pumps.p * 0.65, 'barg'), row('Motor', s.pumps.motor, 'kW', '70 % efficiency at rating, covers 150 % flow'), row('Diesel engine', s.pumps.diesel, 'kW', 'After site derating'), row('Diesel tank', s.pumps.fuel, 'L', '5.07 L/kW plus 10 %')], `${s.pumps.duty} electric + ${s.pumps.duty} diesel, ${f(s.pumps.rated)} L/min at ${f(s.pumps.p)} barg`);
  add('Fire water tanks', 'Storage', 'NFPA 22', [row('Water for the longest fire', s.work, 'm3', x.largest.name), row('Refill in 8 h', s.refill, 'm3/h'), row('Tanks', x.cfg.storage === '2x50' ? '2 x 50 %' : '2 x 100 %')], `2 tanks, ${f(s.tanks[0].D)} m diameter x ${f(s.tanks[0].H)} m, ${f(s.tanks[0].vol)} m3 working volume each`);
  if (x.foam?.tank) add('Foam', 'Concentrate', 'NFPA 11', [row('Type', x.foam.type), row('Proportion', x.foam.pct, '%'), row('Largest single need', x.foam.needed, 'L'), row('Line filling and flushing', x.foam.line, 'L', '10 % allowance'), row('Reserve', x.foam.reserve, 'L', '100 %')], `${f(x.foam.tank)} L tank, ${f(x.foam.reserve)} L reserve on site`);
  return o;
}
