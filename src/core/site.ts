/** Site infrastructure round the process area: roads, gates, parking, fence, assembly points and the utilities that people need.
 *  Sizes are planning values. The local building, road and health codes decide. */
import type { Project, SiteConfig } from './types';
import { isIsland, isNode } from './types';
import { resolve } from './resolve';
import { fire, grow, gapR, type Rect, type Room } from './fire';
import { bunds, footprintOf, hits } from './tankfarm';
import { fleet, hydrant, isAviation } from './avia';
import { CREWS, FACE, VERGE, firstBuildings, ownSite, ownStation, people, posts, roadW, welfare, type People, type Welfare } from './compound';
import { nextMotor } from './data';
import { sig as f } from './calc';

export { ownSite, ownStation } from './compound';
export type P2 = [number, number];
export interface Road { id: string; name: string; use: 'ring' | 'street' | 'gate' | 'emergency' | 'tanker' | 'airside'; w: number; pts: P2[]; closed?: boolean; len: number; oneWay?: boolean }
export interface Bays { id: string; name: string; what: string; n: number; e: number; n0: number; /** width of one space along the row, depth away from the road */ w: number; d: number; dir: 1 | -1 }
export interface Yard { id: string; tag: string; name: string; e: number; n: number; L: number; W: number; H: number; kind: 'gen' | 'tr' | 'box' | 'tank' | 'pit' | 'open' }
export interface Gate { id: string; name: string; e: number; n: number; w: number }
export interface Spot { tag: string; e: number; n: number }
export interface SiteIssue { level: 'error' | 'warning' | 'info'; subject: string; text: string }
export interface Truck { name: string; n: number; spec: string }
export interface Util { water: { day: number; peak: number; tank: number; pump: number; safety: number }; sewage: { day: number; plant: number }; oily: { area: number; flow: number }; rain: { area: number; flow: number }; air: { valves: number; flow: number; motor: number }; heat: number; cooling: number; light: { poles: number; high: number; kw: number }; power: { name: string; kw: number }[]; services: number; gen: { items: [string, number][]; kw: number; kva: number; fuel: number; hours: number } }
export interface Site { on: boolean; q: People; w: Welfare; roads: Road[]; parks: Bays[]; yard: Yard[]; gates: Gate[]; fence: Rect; muster: Spot[]; wash: Spot[]; socks: Spot[]; cams: Spot[]; poles: Spot[]; rooms: Room[]; trucks: Truck[]; u: Util; issues: SiteIssue[]; inner: number; ring: Rect }

const memo = new WeakMap<Project, Site>();
export function site(p: Project): Site { const h = memo.get(p); if (h) return h; const v = design(p); memo.set(p, v); return v; }
const r1 = (x: number) => Math.round(x * 10) / 10, dist = (a: P2, b: P2) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const length = (q: P2[], closed?: boolean) => q.slice(1).reduce((s, b, i) => s + dist(b, q[i]), 0) + (closed ? dist(q[0], q[q.length - 1]) : 0);
export const roomRect = (b: { e: number; n: number; L: number; W: number }): Rect => ({ x0: b.e - b.L / 2, x1: b.e + b.L / 2, y0: b.n - b.W / 2, y1: b.n + b.W / 2 });
export const parkRect = (b: Bays): Rect => ({ x0: b.e, x1: b.e + b.n * b.w, y0: Math.min(b.n0, b.n0 + b.dir * b.d), y1: Math.max(b.n0, b.n0 + b.dir * b.d) });
/** Straight pieces of a road as rectangles; all roads run along the plant axes */
export const roadRects = (r: Road): Rect[] => { const q = r.closed ? [...r.pts, r.pts[0]] : r.pts, h = r.w / 2; return q.slice(1).map((b, i) => ({ x0: Math.min(b[0], q[i][0]) - (b[0] === q[i][0] ? h : 0), x1: Math.max(b[0], q[i][0]) + (b[0] === q[i][0] ? h : 0), y0: Math.min(b[1], q[i][1]) - (b[1] === q[i][1] ? h : 0), y1: Math.max(b[1], q[i][1]) + (b[1] === q[i][1] ? h : 0) })); };
/** Inside and outside turning radius of a fire truck, clear height, longest dead end, longest hose lay from a road */
export const TRUCK = { inside: 9, outside: 15, height: 4.5, dead: 45, reach: 60, width: 6 };

function design(p: Project): Site {
  const x = fire(p), R = x.ring.rect, W = roadW(p), on = ownSite(p), q = people(p), w = welfare(p), issues: SiteIssue[] = [], add = (level: SiteIssue['level'], subject: string, text: string) => issues.push({ level, subject, text });
  const av = isAviation(p) ? fleet(p) : null, h = hydrant(p), c = grow(R, VERGE + W / 2), out = VERGE + W, roads: Road[] = [], parks: Bays[] = [], yard: Yard[] = [], gates: Gate[] = [];
  const road = (id: string, name: string, use: Road['use'], pts: P2[], o: Partial<Road> = {}) => roads.push({ id, name, use, w: W, pts, len: length(pts, o.closed), ...o });
  road('ring', 'Ring road', 'ring', [[c.x0, c.y0], [c.x1, c.y0], [c.x1, c.y1], [c.x0, c.y1]], { closed: true });

  // Buildings: the row south of the ring road decides where the street behind it runs
  const rooms = x.rooms, first = firstBuildings(p, R).filter(b => b.id !== 'B1'), south = rooms.filter(b => b.use !== 'pumphouse' && b.n + b.W / 2 < R.y0 - out && b.e + b.L / 2 > R.x0 - 30), row = south.length ? south.map(roomRect) : first.map(roomRect), rx1 = Math.max(...row.map(b => b.x1));
  const fence: Rect = { x0: R.x0 - out, x1: R.x1 + out, y0: R.y0 - out, y1: R.y1 + out }, take = (b: Rect, g = 4) => { const a = grow(b, g); fence.x0 = Math.min(fence.x0, a.x0); fence.x1 = Math.max(fence.x1, a.x1); fence.y0 = Math.min(fence.y0, a.y0); fence.y1 = Math.max(fence.y1, a.y1); };
  take(R, out + 3); rooms.forEach(b => take(roomRect(b))); x.station.tanks.forEach(t => take({ x0: t.e - t.D / 2, x1: t.e + t.D / 2, y0: t.n - t.D / 2, y1: t.n + t.D / 2 }));
  const muster: Spot[] = [], poles: Spot[] = [];
  if (on) {
    const bottom = Math.min(...row.map(b => b.y0)), st = r1(bottom - 5 - W / 2), xa = c.x0, xb = r1(Math.max(rx1 + 5 + W / 2, xa + 60)), end = xb > c.x1 ? c.x1 : xb;
    // The street leaves the ring road at its south-west corner and comes back at the east end of the row
    road('street', 'Service street', 'street', xb > c.x1 ? [[xa, c.y0], [xa, st], [xb, st], [xb, c.y0], [end, c.y0]] : [[xa, c.y0], [xa, st], [xb, st], [xb, c.y0]]);
    const south0 = st - W / 2, cars = p.site?.cars ?? Math.ceil((2 * q.shift + q.day) * 0.75), badge = Math.max(1, Math.ceil(cars / 25)), xg = r1(xb - 14), room = Math.max(6, Math.floor((xg - W / 2 - 8 - (xa - W / 2)) / 2.5)), rows = Math.ceil((cars + badge) / room);
    parks.push({ id: 'cars', name: 'Staff parking', what: `${cars} cars and ${badge} wide spaces near the buildings`, n: Math.min(room, cars + badge), e: xa - W / 2, n0: south0, w: 2.5, d: 5, dir: -1 });
    let deep = south0 - 5; if (rows > 1) { const left = cars + badge - room; const y = r1(deep - 6 - 5); // second and third rows share an aisle
      parks.push({ id: 'cars2', name: 'Staff parking, second row', what: 'Reached by the aisle', n: Math.min(room, left), e: xa - W / 2, n0: r1(deep - 6), w: 2.5, d: 5, dir: -1 }); road('aisle', 'Parking aisle', 'street', [[xa - W / 2, r1(deep - 3)], [xg, r1(deep - 3)]]); deep = y; if (left > room) { parks.push({ id: 'cars3', name: 'Staff parking, third row', what: 'Behind the second row', n: Math.min(room, left - room), e: xa - W / 2, n0: r1(deep - 6), w: 2.5, d: 5, dir: -1 }); road('aisle2', 'Parking aisle', 'street', [[xa - W / 2, r1(deep - 3)], [xg, r1(deep - 3)]]); deep = r1(deep - 11); } }
    const yf = r1(Math.min(deep - 5, south0 - 22)); parks.push({ id: 'visit', name: 'Visitor parking', what: 'Outside the gate', n: Math.max(4, Math.ceil(q.visitors * 0.8)), e: r1(xg - W / 2 - 6 - Math.max(4, Math.ceil(q.visitors * 0.8)) * 2.5), n0: r1(yf - 3), w: 2.5, d: 5, dir: -1 });
    road('main', 'Main entrance', 'gate', [[xg, st], [xg, yf - 26]]); gates.push({ id: 'G1', name: 'Main gate', e: xg, n: yf, w: W + 1 }); yard.push({ id: 'gate', tag: 'GH-1', name: 'Gatehouse', e: r1(xg - W / 2 - 4), n: r1(yf + 4), L: 5, W: 4, H: 3, kind: 'box' });
    // Utility yard and assembly point east of the entrance
    const ux = r1(xg + W / 2 + 4); muster.push({ tag: 'MP-1', e: r1(ux + 5), n: r1(yf + 8) });
    const yx = Math.max(xb + W / 2 + 4, ux), uy = r1(st + 4); yard.push({ id: 'water', tag: `TK-W${p.area + 1}`, name: 'Drinking water tank and pumps', e: r1(yx + 4), n: uy, L: 5, W: 5, H: 3, kind: 'tank' }, { id: 'sewage', tag: `STP-${p.area + 1}`, name: 'Sewage treatment unit', e: r1(yx + 5), n: r1(uy - 10), L: 8, W: 3, H: 2.6, kind: 'box' }, { id: 'waste', tag: 'WS-1', name: 'Waste store', e: r1(yx + 4), n: r1(uy + 9), L: 6, W: 4, H: 2.4, kind: 'open' });
    fence.y0 = yf; fence.x0 = Math.min(fence.x0, xa - W / 2 - 2); fence.x1 = Math.max(fence.x1, yx + 11);
    // Second way in, for the fire brigade, on the far side
    if (av && h) {
      const refs = av.refuellers + av.avgas, px = r1(R.x0 + 14), y0 = r1(R.y1 + out), wD = av.dispensers * 4.2, wR = refs * 5.6; parks.push({ id: 'disp', name: 'Dispenser park', what: `${av.dispensers} hydrant dispensers`, n: av.dispensers, e: px, n0: y0, w: 4.2, d: 11, dir: 1 }); if (refs) parks.push({ id: 'refs', name: 'Refueller park', what: `${av.refuellers} Jet A-1 and ${av.avgas} Avgas trucks, 3 m apart`, n: refs, e: r1(px + wD + 6), n0: y0, w: 5.6, d: 13, dir: 1 }); take({ x0: px, x1: px + wD + 6 + wR, y0, y1: y0 + 13 }, 3);
      const ga = r1(Math.max(px + wD + 6 + wR + 10, c.x1 - 30)), yN = r1(Math.min(fence.y1 + 9, h.edge.y0 - 32)), eE = r1(h.edge.x1 + 8), yT = r1(h.edge.y1 + 6), east = ga > c.x1 - W ? r1(c.x1 - W) : ga; road('air', 'Airside road to the stands', 'airside', [[east, c.y1], [east, yN], [eE, yN], [eE, yT], [h.edge.x0, yT]], { w: 8 }); gates.push({ id: 'G2', name: 'Airside gate', e: east, n: fence.y1, w: 9 });
      road('emerg', 'Emergency entrance', 'emergency', [[c.x1, r1((R.y0 + R.y1) / 2)], [r1(fence.x1 + 14), r1((R.y0 + R.y1) / 2)]]); gates.push({ id: 'G3', name: 'Emergency gate', e: fence.x1, n: r1((R.y0 + R.y1) / 2), w: W + 1 });
    } else { const e = r1(c.x1 - 12); road('emerg', 'Emergency entrance', 'emergency', [[e, c.y1], [e, r1(fence.y1 + 14)]]); gates.push({ id: 'G2', name: 'Emergency gate', e, n: fence.y1, w: W + 1 }); }
    yard.push({ id: 'gen', tag: `GEN-${p.area + 1}`, name: 'Standby generator', e: r1(R.x0 - 24), n: r1(R.y1 + 4.5), L: 7, W: 3, H: 3, kind: 'gen' }, { id: 'tr', tag: `TR-${p.area + 1}`, name: 'Transformer', e: r1(R.x0 - 14.5), n: r1(R.y1 + 4.5), L: 4, W: 3.5, H: 2.8, kind: 'tr' }); yard.forEach(b => take(roomRect(b), 3)); // the fence takes in the electrical yard
    const far = { tag: 'MP-2', e: r1(R.x0 - 40), n: r1(R.y1 - 6) }; muster.push(far); take({ x0: far.e - 5, x1: far.e + 5, y0: far.n - 5, y1: far.n + 5 }, 2); gates.forEach(g => { if (g.id === 'G2') g.n = fence.y1; if (g.id === 'G3') g.e = fence.x1; });
  }
  yard.push({ id: 'air', tag: `IA-${p.area + 1}`, name: 'Instrument air package', e: r1(R.x0 - 22 - (W - 6)), n: r1(R.y1 - 17.5), L: 6, W: 4, H: 3, kind: 'box' });

  // Tanker lanes: through each bay and out to the ring road at both ends
  const r = resolve(p), solid = [...r.equipment.filter(e => !isNode(e.type)).map(e => ({ tag: e.tag, id: e.id, q: footprintOf(e) })), ...bunds(p).map(b => ({ tag: b.name, id: b.id, q: b.rect })), ...x.items.filter(i => ['hydrant', 'monitor', 'foam_monitor', 'flame', 'siren'].includes(i.kind)).map(i => ({ tag: i.tag, id: i.id, q: { x0: i.e - 0.4, x1: i.e + 0.4, y0: i.n - 0.4, y1: i.n + 0.4 } })), ...x.deluges.map(d => ({ tag: d.tag, id: d.tag, q: { x0: d.e - 1, x1: d.e + 1, y0: d.n - 0.7, y1: d.n + 0.7 } }))], big = new Set([...r.equipment.map(e => e.id), ...bunds(p).map(b => b.id)]);
  const LW = 4; for (const e of r.equipment.filter(q0 => isIsland(q0.type))) {
    const flat = e.rot % 180 === 0, own = footprintOf(e), body = solid.filter(s => s.id !== e.id), L = Math.max(own.x1 - own.x0, own.y1 - own.y0) / 2, at: P2 = [e.e, e.n], clash = (pts: P2[], all = true) => { const rr = roadRects({ id: '', name: '', use: 'tanker', w: LW, pts, len: 0 }); return body.find(s => (all || big.has(s.id)) && rr.some(z => hits(z, s.q))); };
    const ways = (g: 1 | -1): P2[][] => { const o: P2[][] = [], far = flat ? (g > 0 ? c.x1 : c.x0) : g > 0 ? c.y1 : c.y0; o.push([at, flat ? [far, at[1]] : [at[0], far]]); for (let d = L + 11; d < Math.abs(far - (flat ? at[0] : at[1])) - 6; d += 2) { const k = (flat ? at[0] : at[1]) + g * d; for (const s of [c.y0, c.y1, c.x0, c.x1].slice(flat ? 0 : 2, flat ? 2 : 4)) o.push(flat ? [at, [k, at[1]], [k, s]] : [at, [at[0], k], [s, k]]); } return o; };
    const best = (g: 1 | -1) => { const l = ways(g).sort((a, b) => length(a) - length(b)); return l.find(z => !clash(z)) ?? l.find(z => !clash(z, false)); }; const a = best(-1), b = best(1);
    if (a && b) road(`T:${e.id}`, `Tanker lane, ${e.tag}`, 'tanker', [...a.slice(1).reverse(), ...b], { w: LW, oneWay: true }); else { const one = a ?? b; if (one) road(`T:${e.id}`, `Tanker lane, ${e.tag}`, 'tanker', [...one.slice(1).reverse(), at], { w: LW }); add('warning', e.tag, one ? 'Tankers cannot drive straight through this bay; one end is blocked' : 'No clear way for tankers to this bay'); }
  }

  // Lighting, cameras, showers, wind socks
  for (const z of roads.filter(k => k.use !== 'tanker')) { const pts = z.closed ? [...z.pts, z.pts[0]] : z.pts, step = z.use === 'airside' ? 45 : 30; let left = step / 2; for (let i = 1; i < pts.length; i++) { const [a, b] = [pts[i - 1], pts[i]], L = dist(a, b); while (left <= L) { const t = left / L, nx = -(b[1] - a[1]) / L, ny = (b[0] - a[0]) / L, o = z.use === 'ring' ? -(z.w / 2 + 0.5) : z.w / 2 + 0.5, e = a[0] + (b[0] - a[0]) * t + nx * o, n = a[1] + (b[1] - a[1]) * t + ny * o; if (!roads.some(k => k !== z && roadRects(k).some(k2 => hits(k2, { x0: e - 0.2, x1: e + 0.2, y0: n - 0.2, y1: n + 0.2 }))) && !(h && z.use === 'airside' && n > h.edge.y1)) poles.push({ tag: '', e: r1(e), n: r1(n) }); left += step; } left -= L; } }
  poles.forEach((q0, i) => { q0.tag = `LP-${i + 1}`; });
  const wash: Spot[] = r.equipment.filter(e => isIsland(e.type)).map((e, i) => { const z = footprintOf(e); return { tag: `SS-${i + 1}`, e: r1(z.x0 - 2), n: r1(z.y1 + 2.2) }; }), lab = rooms.find(b => b.use === 'lab'); if (lab) wash.push({ tag: `SS-${wash.length + 1}`, e: r1(lab.e + lab.L / 2 + 1), n: r1(lab.n + lab.W / 2 + 1) });
  const socks: Spot[] = [{ tag: 'WS-A', e: r1(x.station.house.e), n: r1(x.station.house.n + 4.5) }, ...(on ? [{ tag: 'WS-B', e: r1(rooms.find(b => b.use === 'control')?.e ?? (R.x0 + R.x1) / 2), n: r1(R.y0 - out - 4) }] : [{ tag: 'WS-B', e: R.x1, n: R.y1 }])];
  const cams: Spot[] = [...gates.map(g => ({ e: g.e + g.w / 2 + 1, n: g.n + 1 })), { e: fence.x0 + 1, n: fence.y0 + 1 }, { e: fence.x1 - 1, n: fence.y0 + 1 }, { e: fence.x1 - 1, n: fence.y1 - 1 }, { e: fence.x0 + 1, n: fence.y1 - 1 }, ...r.equipment.filter(e => isIsland(e.type)).map(e => ({ e: footprintOf(e).x1 + 2, n: footprintOf(e).y1 + 2 })), ...bunds(p).map(b => ({ e: b.rect.x1 + 1, n: b.rect.y1 + 1 }))].map((q0, i) => ({ tag: `CAM-${i + 1}`, e: r1(q0.e), n: r1(q0.n) }));

  // ---- Checks
  const all = roads.flatMap(k => roadRects(k).map(z => ({ k, z }))); const inner = TRUCK.inside;
  for (const b of rooms) { const z = roomRect(b), k = all.find(a => hits(a.z, z)); if (k) add('warning', b.name, `Stands on the ${k.k.name.toLowerCase()}. Move the building`); const over = rooms.find(o => o !== b && o.id > b.id && hits(roomRect(o), z)); if (over) add('error', b.name, `Overlaps ${over.name.toLowerCase()}`); const y = yard.find(v => hits(roomRect(v), z)); if (y) add('warning', b.name, `Overlaps ${y.name.toLowerCase()}`); const pk = parks.find(v => hits(parkRect(v), z)); if (pk) add('warning', b.name, `Overlaps ${pk.name.toLowerCase()}`);
    if (on && b.use !== 'pumphouse') { const d = Math.min(...all.filter(a => a.k.use !== 'tanker').map(a => gapR(a.z, z))); if (d > TRUCK.dead) add('warning', b.name, `Is ${f(d)} m from the nearest road; ${TRUCK.dead} m is the most for a fire truck`); } }
  if (on) {
    if (W < TRUCK.width) add('warning', 'Roads', `${f(W)} m wide; fire trucks need ${TRUCK.width} m`); if (p.lines.length && p.rack.el - 0.6 < TRUCK.height) add('warning', 'Pipe rack', `Leaves ${f(p.rack.el - 0.6)} m clear over the ring road; ${TRUCK.height} m is wanted`);
    for (const z of x.zones) { const d = Math.min(...all.filter(a => a.k.use === 'ring').map(a => gapR(a.z, z.rect))); if (d > TRUCK.reach) add('info', z.name, `Is ${f(d)} m from the ring road. Hoses reach ${TRUCK.reach} m; add a road or use the monitors and hydrants near it`); }
    const am = rooms.find(b => b.use === 'amenity'); if (!am) add('warning', 'Staff building', `There is no building with lockers, showers, toilets and a canteen for ${q.shift + q.day} people`); else if (am.L * am.W < w.area * 0.98) add('warning', am.name, `Has ${Math.round(am.L * am.W)} m2; about ${w.area} m2 is wanted for ${w.lockers} lockers, ${w.showers} showers and a canteen`);
    if (!rooms.some(b => b.use === 'control')) add('warning', 'Control building', 'There is no building for the control room'); if (ownStation(p) && !rooms.some(b => b.use === 'firestation')) add('warning', 'Fire station', 'There is no building for the fire trucks');
    const pr = p.farm?.property; if (pr && (fence.x0 < pr[0] || fence.y0 < pr[1] || fence.x1 > pr[2] || fence.y1 > pr[3])) add('warning', 'Fence', 'Roads and buildings reach past the property line entered on the Tanks page');
    const near = parks.find(k => k.id === 'refs'); if (near) { const d = Math.min(...rooms.map(b => gapR(roomRect(b), parkRect(near)))); if (d < 15.2) add('warning', 'Refueller park', `Is ${f(d)} m from a building; 15.2 m is wanted`); }
    if (h && all.some(a => a.k.use !== 'airside' && hits(a.z, h.edge))) add('error', 'Roads', 'A site road runs onto the apron. Move the apron');
  }

  // ---- Fire trucks
  const trucks: Truck[] = !ownStation(p) ? [] : [{ name: 'Foam tender', n: 1, spec: `6,000 L water, ${x.foam ? `${f(Math.max(1000, Math.ceil(x.foam.tank / 500) * 500 > 3000 ? 3000 : Math.ceil(x.foam.tank / 500) * 500))} L foam concentrate` : '500 L foam concentrate'}, 4,000 L/min pump, roof monitor` }, { name: 'Rescue and hose carrier', n: 1, spec: '1,000 m of 75 mm hose, breathing sets, cutting tools, gas meters, 50 kg powder' }, { name: 'First-aid vehicle', n: 1, spec: 'Stretcher, oxygen, defibrillator, burn kit' }];

  // ---- Utilities
  const built = rooms.filter(b => b.use !== 'pumphouse'), area = (u: string[]) => built.filter(b => u.includes(b.use)).reduce((s, b) => s + b.L * b.W, 0), day = on ? q.daily * 0.12 + (lab ? 1 : 0) + trucks.length * 0.5 : 0.5, peak = Math.max(1, day / 24 * 6), safety = 76 * 15 / 1000, cv = r.lines.flatMap(l => l.items).filter(i => i.kind === 'cv' || i.kind === 'sdv').length, airQ = Math.max(20, Math.ceil(cv * 1.6 * 1.3 / 5) * 5), airM = nextMotor(airQ * 0.13);
  const paved = r.equipment.filter(e => isIsland(e.type)).reduce((s, e) => s + e.dims.L * e.dims.W, 0) + r.equipment.filter(e => e.type === 'pump').length * 20 + parks.filter(k => k.id === 'disp' || k.id === 'refs').reduce((s, k) => s + k.n * k.w * k.d, 0), hard = roads.filter(k => k.use !== 'airside').reduce((s, k) => s + k.len * k.w, 0) + built.reduce((s, b) => s + b.L * b.W, 0) + parks.filter(k => !['disp', 'refs'].includes(k.id)).reduce((s, k) => s + k.n * k.w * k.d, 0);
  const cooling = (area(['control']) * 0.18 + area(['electrical']) * 0.2 + area(['lab']) * 0.2 + area(['office', 'amenity']) * 0.12), heat = area(['control', 'office', 'amenity', 'lab']) * 0.08 + area(['workshop', 'firestation', 'warehouse']) * 0.06, high = Math.max(2, Math.ceil(((R.x1 - R.x0) * (R.y1 - R.y0)) / 5000)), lkw = poles.length * 0.12 + high * 1.2;
  const power = ([['Heating and cooling of the buildings', Math.max(cooling, heat) / 3], ['Lights and sockets in the buildings', built.reduce((s, b) => s + b.L * b.W, 0) * 0.02], ['Canteen, showers and hot water', on ? Math.max(6, q.daily * 0.12) : 0], ['Workshop, laboratory and fire station', (area(['workshop']) + area(['lab', 'firestation'])) * 0.03], ['Drinking water pumps and sewage unit', on ? 6 : 0], ['Gates, cameras, telephones', on ? 4 : 1]] as [string, number][]).filter(k => k[1] > 0).map(([name, kw]) => ({ name, kw: r1(kw) })), services = Math.ceil(power.reduce((s, k) => s + k.kw, 0) * 0.8);
  const need: [string, number][] = [['Control, safety and fire panels on the UPS', 25], ['One instrument air compressor', airM], ['Jockey fire pump', x.station.pumps.jockey.motor], ['Emergency part of the outdoor lighting', r1(lkw * 0.4)], ['Control building, fire station, first aid, water pumps', Math.ceil(services * 0.45)]], gk = Math.ceil(need.reduce((s, k) => s + k[1], 0)), kva = [30, 45, 60, 80, 100, 125, 150, 200, 250, 315, 400, 500, 630, 800, 1000].find(v => v >= gk / 0.8 * 1.25) ?? 1000, hours = 24;
  const u: Util = { water: { day: r1(day), peak: r1(peak), tank: Math.max(2, Math.ceil(day + safety)), pump: nextMotor(Math.max(1.1, (peak + 76 * 60 / 1000 / 3) * 0.12)), safety: r1(safety) }, sewage: { day: r1(day * 0.9), plant: Math.max(1, Math.ceil(day * 0.9 * 1.25)) }, oily: { area: Math.round(paved), flow: Math.max(3, Math.ceil(paved * 0.018)) }, rain: { area: Math.round(hard), flow: Math.ceil(hard * 0.014) }, air: { valves: cv, flow: airQ, motor: airM }, heat: Math.ceil(heat), cooling: Math.ceil(cooling), light: { poles: poles.length, high, kw: r1(lkw) }, power, services, gen: { items: need, kw: gk, kva, fuel: Math.ceil(gk * 0.27 * hours / 100) * 100, hours } };
  return { on, q, w, roads, parks, yard, gates, fence, muster, wash, socks, cams, poles, rooms, trucks, u, issues, inner, ring: R };
}

export const setSite = (p: Project, o: Partial<SiteConfig>): Project => ({ ...p, site: { ...p.site, ...o }, updated: new Date().toISOString() });
export function cleanSite(x: unknown): SiteConfig | undefined {
  if (!x || typeof x !== 'object') return undefined; const c = x as SiteConfig, o: SiteConfig = {}, n = (v: unknown, a: number, b: number): v is number => typeof v === 'number' && Number.isFinite(v) && v >= a && v <= b;
  if (c.own === false) o.own = false; if (c.station === false) o.station = false; if (n(c.road, 3, 20)) o.road = c.road; if (n(c.cars, 0, 2000)) o.cars = Math.round(c.cars);
  const q = c.people && typeof c.people === 'object' ? Object.fromEntries((['shift', 'day', 'visitors'] as const).filter(k => n(c.people![k], 0, 5000)).map(k => [k, Math.round(c.people![k]!)])) : {}; if (Object.keys(q).length) o.people = q; return Object.keys(o).length ? o : undefined;
}
export { CREWS, FACE, posts };
