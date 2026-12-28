/** Fire hazard of a stream from its composition */
import type { Hazard, Line } from './types';
import { sig as f } from './calc';

const INERT = /water|steam|condensate|sodium|potassium|caustic|hydroxide|acetate|chloride|nitrogen|carbon dioxide|co2|\bair\b|oxygen|salt|sulph|sulf|hydrochloric|phosphoric|catalyst|solid|ammonium/i, COMBUSTIBLE = /hot oil|thermal|diesel|glycol|lube|fuel oil|gas ?oil|amine|acetic/i;
/** Water-miscible liquids stop burning when dilute */
const limit = (n: string) => /acetic|glycol|formic/i.test(n) ? 0.5 : /ethanol|methanol|propanol|acetone/i.test(n) ? 0.2 : 0.1;
export function streamHazard(l: Pick<Line, 'fluid' | 'stream'>): { h: Hazard; why: string } {
  const c = Object.entries(l.stream.comp).filter(x => x[1] > 0), sum = c.reduce((s, x) => s + x[1], 0);
  if (!sum) return /^(PL|PG|PM|CD|FG)$/.test(l.fluid) ? { h: 'flammable', why: 'no composition given' } : /^HO/.test(l.fluid) ? { h: l.stream.t >= 60 ? 'flammable' : 'combustible', why: 'hot oil' } : { h: 'none', why: 'utility' };
  const burn = c.filter(x => !INERT.test(x[0])), frac = burn.reduce((s, x) => s + x[1], 0) / sum, hit = burn.filter(x => x[1] / sum >= limit(x[0]) || limit(x[0]) === 0.1 && frac >= 0.1);
  const pct = `${f(frac * 100)} % ${burn.sort((a, b) => b[1] - a[1]).slice(0, 2).map(x => x[0]).join(', ')}`;
  if (!hit.length) return { h: 'none', why: burn.length ? `only ${pct}` : 'nothing that burns' };
  return hit.every(x => COMBUSTIBLE.test(x[0])) && l.stream.t < 60 ? { h: 'combustible', why: pct } : { h: 'flammable', why: hit.every(x => COMBUSTIBLE.test(x[0])) ? `${pct}, handled hot` : pct };
}
