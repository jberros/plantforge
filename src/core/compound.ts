/** People on site, and where the buildings, roads, parking and gates go around the process area. */
import type { FireBuilding, Project } from './types';
import { isIsland, isNode } from './types';
import { fleet, isAviation } from './avia';
import type { Rect } from './fire';

export interface Post { role: string; /** people on each shift */ shift: number; /** people who work days only */ day: number; field: boolean; why: string }
/** Posts to run the site around the clock. A starting point for the owner's staffing plan. */
export function posts(p: Project): Post[] {
  const major = p.equipment.filter(e => !isNode(e.type)), bays = major.filter(e => isIsland(e.type)), av = isAviation(p) ? fleet(p) : null, o: Post[] = [], add = (role: string, shift: number, day: number, field: boolean, why: string) => { if (shift || day) o.push({ role, shift, day, field, why }); };
  add('Shift supervisor', 1, 0, false, 'Leads the shift and any emergency until the site manager arrives'); add('Control room operator', 1, 0, false, 'Watches the control, shutdown and fire systems'); add('Field operator', Math.max(2, Math.ceil(major.length / 10)), 0, true, `One for about every ten of ${major.length} equipment items, two at least`);
  if (bays.length) add('Tanker bay operator', Math.max(1, Math.ceil(bays.length / 2)), 0, true, `${bays.length} loading and unloading bays`); if (av && av.need + av.trucks) add('Aircraft fuelling operator', av.need + av.trucks, 0, true, `${av.need} dispensers and ${av.trucks} refuelling trucks at work in the busiest hour`);
  if (ownStation(p)) add('Fire crew', 4, 0, true, 'Driver, leader and two firefighters for the first truck'); add('Gate guard', 1, 0, false, 'Main gate');
  add('Laboratory technician', 0, major.length ? 2 : 0, false, 'Product tests and records'); add('Maintenance technician', 0, Math.max(3, Math.ceil(major.length / 8)), true, 'Mechanical, electrical and instruments'); add('Safety and environment adviser', 0, 1, false, 'Permits, training and drills'); add('Site manager and administration', 0, 3, false, 'Management, accounts and stores');
  return o;
}
export const CREWS = 5;
export interface People { shift: number; day: number; visitors: number; /** at the change of shift on a weekday */ peak: number; /** persons a day */ daily: number; /** everyone on the payroll */ staff: number; field: number; own: boolean }
export function people(p: Project): People {
  const l = posts(p), c = p.site?.people ?? {}, sum = (k: 'shift' | 'day') => l.reduce((s, q) => s + q[k], 0), shift = c.shift ?? sum('shift'), day = c.day ?? sum('day'), visitors = c.visitors ?? Math.max(4, Math.ceil((shift + day) * 0.15)), field = Math.round(l.filter(q => q.field).reduce((s, q) => s + q.shift, 0) / Math.max(1, sum('shift')) * shift);
  return { shift, day, visitors, peak: 2 * shift + day + visitors, daily: 3 * shift + day + visitors, staff: CREWS * shift + day, field, own: c.shift !== undefined || c.day !== undefined };
}
/** The unit stands on a site of its own, with its own roads and buildings */
export const ownSite = (p: Project) => p.site?.own !== false;
export const ownStation = (p: Project) => ownSite(p) && p.site?.station !== false;

export interface Welfare { lockers: number; showers: number; wc: number; basins: number; seats: number; area: number }
export function welfare(p: Project): Welfare {
  const q = people(p), day = posts(p).filter(x => x.field).reduce((s, x) => s + x.day, 0), lockers = q.field * CREWS + day, showers = Math.max(2, Math.ceil(q.field / 6)), wc = Math.max(4, Math.ceil((q.shift + q.day) / 10) + 2), seats = Math.max(8, Math.ceil((q.shift + q.day) * 0.5));
  return { lockers, showers, wc, basins: wc, seats, area: Math.ceil((lockers * 0.7 + showers * 3 + wc * 2.5 + seats * 1.5 + 14 + 16) * 1.3) };
}

/** Clear strip between the fire main and the road, and the road round the process area */
export const VERGE = 1, FACE = 8;
export const roadW = (p: Project) => p.site?.road ?? 6;
export interface Frame { /** outer edge of the ring road, south side */ y: number; x0: number; x1: number; /** centre line of the street behind the buildings */ street: number; /** row of buildings, south face */ row: number }
/** Buildings in the first layout: a row south of the ring road, and the switchroom beside the pipe rack */
export function firstBuildings(p: Project, R: Rect): FireBuilding[] {
  const sw: FireBuilding = { id: 'B1', name: ownSite(p) ? 'Switchroom' : 'Switchroom and control room', use: 'electrical', e: R.x0 - 18 - (roadW(p) - 6), n: R.y1 - 8, L: 18, W: 10, H: 3.5 }; if (!ownSite(p)) return [sw];
  const w = welfare(p), staffL = Math.max(14, Math.ceil(w.area / 12)), q = people(p), out = Math.round((R.y0 - VERGE - roadW(p) - FACE) * 10) / 10, row: Omit<FireBuilding, 'e' | 'n'>[] = [
    { id: 'B2', name: 'Workshop and stores', use: 'workshop', L: 24, W: 14, H: 6 }, ...(ownStation(p) ? [{ id: 'B3', name: 'Fire station', use: 'firestation' as const, L: 18, W: 14, H: 6 }] : []),
    { id: 'B4', name: 'Control building', use: 'control', L: 24, W: 12, H: 4 }, { id: 'B5', name: 'Laboratory', use: 'lab', L: 12, W: 10, H: 3.5 }, { id: 'B6', name: 'Staff building', use: 'amenity', L: staffL, W: 12, H: 3.5 }, { id: 'B7', name: 'Offices', use: 'office', L: Math.max(12, Math.ceil((q.day * 10 + 40) / 10)), W: 10, H: 3.5 }];
  let x = R.x0 - VERGE + 3; return [sw, ...row.map(b => { const e = x + b.L / 2; x += b.L + 6; return { ...b, e: Math.round(e * 2) / 2, n: Math.round((out - b.W / 2) * 2) / 2 }; })];
}
