/** Placing equipment by hand: tidy coordinates, and what the new place does to its neighbours. */
import type { Project } from './types';
import { isNode } from './types';
import { resolve, type REq } from './resolve';
import { spareOffset } from './piping';
import { bunds, footprintOf, hits } from './tankfarm';
import { hydrant } from './avia';
import { rule } from './ruleset';
import { sig } from './calc';

const GRID = 0.5, NEAR = 0.35, r2 = (x: number) => Math.round(x * 100) / 100;
export interface Placed { e: number; n: number; /** equipment that shares the east or north coordinate */ inLineE: string | null; inLineN: string | null }
/** Nearest half metre, or the centre line of another piece of equipment when that is closer */
export function tidy(p: Project, id: string, e: number, n: number): Placed {
  const o = resolve(p).equipment.filter(q => q.id !== id && !isNode(q.type)), pick = (v: number, k: 'e' | 'n') => { const c = o.reduce<REq | null>((a, q) => Math.abs(q[k] - v) < (a ? Math.abs(a[k] - v) : NEAR) ? q : a, null); return c ? c[k] : r2(Math.round(v / GRID) * GRID); };
  const x = pick(e, 'e'), y = pick(n, 'n'), by = (k: 'e' | 'n', v: number, w: number, m: 'e' | 'n') => o.filter(q => Math.abs(q[k] - v) < 0.005).sort((a, b) => Math.abs(a[m] - w) - Math.abs(b[m] - w))[0]?.tag ?? null;
  return { e: x, n: y, inLineE: by('e', x, y, 'n'), inLineN: by('n', y, x, 'e') };
}

type B3 = { min: number[]; max: number[] };
/** Envelopes of an item together with its standby unit */
export const bodies = (e: REq): B3[] => { if (!e.spared) return e.boxes; const [dx, dy] = spareOffset(e); return [...e.boxes, ...e.boxes.map(b => ({ min: [b.min[0] + dx, b.min[1] + dy, b.min[2]], max: [b.max[0] + dx, b.max[1] + dy, b.max[2]] }))]; };
export interface PlaceNote { bad: boolean; text: string }
/** Quick checks while an item is being moved. The full checks run once it is put down. */
export function placeNotes(p: Project, id: string, e: number, n: number): PlaceNote[] {
  const r = resolve(p), q = r.eq.get(id); if (!q || isNode(q.type)) return []; const de = e - q.e, dn = n - q.n, o: PlaceNote[] = [], access = rule(p, 'lay.access');
  const mine = bodies(q).map(b => ({ min: [b.min[0] + de, b.min[1] + dn, b.min[2]], max: [b.max[0] + de, b.max[1] + dn, b.max[2]] }));
  for (const x of r.equipment) {
    if (x.id === id || isNode(x.type)) continue; let gap = Infinity, over = false;
    for (const a of mine) for (const b of bodies(x)) { const d = [0, 1, 2].map(i => Math.max(0, a.min[i] - b.max[i], b.min[i] - a.max[i])); gap = Math.min(gap, Math.hypot(d[0], d[1])); if (!d[0] && !d[1] && !d[2]) over = true; }
    if (over) o.push({ bad: true, text: `Overlaps ${x.tag}` }); else if (gap < access && Math.abs(q.el - x.el) < 1) o.push({ bad: false, text: `${gap.toFixed(1)} m from ${x.tag}, ${sig(access)} m wanted` });
  }
  const f = footprintOf(q), at = { x0: f.x0 + de, x1: f.x1 + de, y0: f.y0 + dn, y1: f.y1 + dn }, k = p.rack;
  if (q.type === 'tank') { if (p.lines.length && hits(at, { x0: k.e0, x1: k.e1, y0: k.n - k.width / 2, y1: k.n + k.width / 2 })) o.push({ bad: true, text: 'Stands in the pipe rack' }); }
  else for (const b of bunds(p)) if (hits(at, b.rect)) o.push({ bad: true, text: `Inside ${b.name}` });
  const h = p.avia?.hydrant && hydrant(p); if (h && hits(at, h.edge)) o.push({ bad: true, text: 'On the apron' });
  return o.sort((a, b) => Number(b.bad) - Number(a.bad));
}
/** "3.5 m east, 2 m south" */
export const shift = (de: number, dn: number) => [Math.abs(de) > 0.005 && `${sig(r2(Math.abs(de)))} m ${de > 0 ? 'east' : 'west'}`, Math.abs(dn) > 0.005 && `${sig(r2(Math.abs(dn)))} m ${dn > 0 ? 'north' : 'south'}`].filter(Boolean).join(', ');
