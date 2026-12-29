/** Builds a complete airport fuel facility from a short list of design inputs. */
import type { Equipment, Line, Project, Stand, StandCode, Stream } from './types';
import { PLANE } from './avia';
import { applyRules } from './rules';
import { rule } from './ruleset';
import { base, basis, liq, mkEq, mkLn, type EqIn, type LnIn } from './templates';

/** Everything a person must decide before the facility can be laid out */
export interface AirportInputs {
  kind: 'airport';
  jet: { /** size the tanks from a volume or from days of sales */ by: 'capacity' | 'days'; /** gross volume of all tanks, m3 */ capacity: number; days: number; tanks: number; /** sales a day entered, or worked out from the flights */ sales: 'entered' | 'flights'; daily: number; /** supply */ pipeline: boolean; road: number; /** refueller loading bays */ load: number };
  avgas: { /** gross volume, m3; 0 leaves Avgas out */ capacity: number; daily: number };
  stands: Record<StandCode, number>; flights: Record<StandCode, number>; /** stands in use on a busy day, percent */ busy: number; /** stands fuelling at the same time, percent */ share: number;
  climate: { min: number; max: number }; /** fire water duration, h */ fireHours: number;
}
export const CODES: StandCode[] = ['T', 'C', 'D', 'E', 'F'];
export const AIRPORT: AirportInputs = {
  kind: 'airport', jet: { by: 'capacity', capacity: 7540, days: 5, tanks: 3, sales: 'entered', daily: 1200, pipeline: true, road: 1, load: 1 }, avgas: { capacity: 31, daily: 0.5 },
  stands: { T: 10, C: 10, D: 0, E: 5, F: 0 }, flights: { T: 2, C: 1, D: 1, E: 1, F: 1 }, busy: 75, share: 50, climate: { min: 5, max: 32 }, fireHours: 4,
};
const r5 = (x: number) => Math.round(x * 2) / 2, up = (x: number, s: number) => Math.ceil(x / s - 1e-9) * s;
export interface Sizing { /** m3 a day from the flights */ flown: number; flightsADay: number; daily: number; tanks: number; D: number; H: number; each: number; gross: number; days: number; together: Record<StandCode, number>; peak: number; hydrant: number; sets: number; pump: number; load: number; pipe: number; road: number; receipt: number; avgas: { D: number; L: number; each: number } | null; pits: boolean }
/** The main sizes that follow from the inputs. Quick, so the page can show them while the inputs are typed. */
export function sizeAirport(i: AirportInputs, p: Pick<Project, 'rules'> = {}): Sizing {
  const sum = (f: (c: StandCode) => number) => CODES.reduce((s, c) => s + f(c), 0), flightsADay = sum(c => i.stands[c] * i.busy / 100 * i.flights[c]), flown = sum(c => i.stands[c] * i.busy / 100 * i.flights[c] * rule(p, `av.load${c}`)), daily = i.jet.sales === 'flights' ? flown : i.jet.daily;
  const want = i.jet.by === 'days' ? Math.max(60, i.jet.days * daily / 0.9) : i.jet.capacity, V = want / i.jet.tanks, D = Math.max(4, r5(Math.cbrt(4 * V * 1.28 / Math.PI))), H = Math.min(20, Math.max(4, r5(V / (Math.PI * D * D / 4)))), each = Math.PI * D * D / 4 * H;
  const together = Object.fromEntries(CODES.map(c => [c, Math.ceil(i.stands[c] * i.share / 100 - 1e-9)])) as Record<StandCode, number>, hydrant = sum(c => PLANE[c].pits ? together[c] * rule(p, `av.flow${c}`) : 0), peak = hydrant * 0.06, sets = peak ? Math.min(4, Math.max(2, Math.ceil(peak / 620))) : 0, pits = sum(c => PLANE[c].pits ? i.stands[c] : 0) > 0;
  const road = i.jet.road * 100, pipe = i.jet.pipeline ? Math.max(100, up(daily / 4, 50)) : 0, av = i.avgas.capacity / 2, aD = av < 9 ? 1.6 : av < 20 ? 2 : av < 45 ? 2.5 : 3;
  return { flown, flightsADay, daily, tanks: i.jet.tanks, D, H, each, gross: each * i.jet.tanks, days: daily ? each * i.jet.tanks * 0.9 / daily : 0, together, peak, hydrant, sets, pump: sets ? Math.round(peak / sets) : 0, load: i.jet.load * 100, pipe, road, receipt: pipe + road, avgas: i.avgas.capacity > 0 ? { D: aD, L: Math.max(2, r5(av / (Math.PI * aD * aD / 4))), each: av } : null, pits };
}
export function inputIssues(i: AirportInputs): string[] {
  const o: string[] = [], s = sizeAirport(i); if (!i.jet.pipeline && !i.jet.road) o.push('Jet A-1 needs a pipeline or at least one road tanker bay.'); if (!s.pits && !i.jet.load) o.push('Without hydrant stands, trucks need at least one loading bay.');
  if (s.H >= 20) o.push('The tanks would be higher than 20 m. Use more tanks.'); if (s.D > 40) o.push('The tanks would be wider than 40 m. Use more tanks.'); if (s.days && s.days < 1) o.push('Storage lasts less than a day. Use more storage.'); if (!CODES.some(c => i.stands[c])) o.push('Enter at least one aircraft stand.'); return o;
}

const JET = 'Jet A-1', AV = 'Avgas 100LL', jet = (m3: number, p: number): Stream => liq(m3 * 800, JET, p, 800, 1.6, 0.01), av = (m3: number, p: number): Stream => liq(m3 * 715, AV, p, 715, 0.6, 0.35);
/** Equipment and stream numbers belong to a duty, not to a place in the list, so they stay the same when the inputs change */
export function makeAirport(i: AirportInputs = AIRPORT, rules?: Project['rules']): Project {
  const s = sizeAirport(i, { rules }), nT = s.tanks, eq: EqIn[] = [], ln: LnIn[] = [], K3 = { cls: 'A3K' }, turn = new Set<string>();
  const TK = ['TK-501', 'TK-502', 'TK-503', 'TK-507', 'TK-508', 'TK-509'], IN = [7, 8, 9, 34, 35, 36], OUT = [10, 11, 12, 37, 38, 39], TI = ['T-502', 'T-508', 'T-509', 'T-510'], TO = ['T-503', 'T-511', 'T-512', 'T-513'], PH = ['P-502', 'P-503', 'P-507', 'P-508'], FH = ['F-503', 'F-504', 'F-508', 'F-509'];
  // Plan positions grow with the tanks and the pump sets
  const gap = Math.max(10, r5(s.D * 0.6)), pitch = s.D + gap, e0 = 26 + s.D / 2, tn = r5(86 + Math.max(0, s.D - 16) * 0.5 + s.D / 2), end = 26 + nT * s.D + (nT - 1) * gap, shift = Math.max(0, up(end + Math.max(24, s.D) - 118, 2)), tankE = (k: number) => e0 + k * pitch, sets = s.sets, cons = sets + (s.load ? 1 : 0), eR = 76 + 10 * sets, lastF = eR + 12 + 8 * Math.max(0, sets - 1), e505 = Math.max(130, lastF + 14), eLD = Math.max(136, eR + 40), e1 = Math.max((s.avgas ? 150 : 140) + shift, e505 + 20, sets ? 0 : 120);
  const pt = nT > 3 ? Math.max(50, 240 / (nT - 1)) : 80, y0 = nT > 3 ? 62 : 80, ty = (k: number) => y0 + pt * k, mid = Math.max(0, nT - 2);
  const stag = s.peak + s.load > 1120 ? 2.5 : 0, fn = sets > 2 ? 51 : 48, fgap = s.receipt > 700 ? 12 : 8;
  // Receipt
  const both = i.jet.pipeline && i.jet.road > 0; if (i.jet.pipeline) eq.push(['BL-501', 'bl_in', 'Jet A-1 from pipeline', 46, 153, 0, 61, 5.5]);
  if (i.jet.road) eq.push(['UL-501', 'unload', 'Jet A-1 road tanker unloading', 50, 250, 16, 20, 0, 0, { bays: i.jet.road, hoses: 1 }], ['P-501', 'pump', 'Jet A-1 unloading pumps', 122, 254, Math.max(34, 30 + 4 * i.jet.road), 34, 0, 90, { eff: 70 }, { spared: true }]); if (both) eq.push(['T-501', 'tee', 'Jet A-1 receipt header', 132, 153, 30, 61, 6.7]);
  eq.push(['F-501', 'filter', 'Jet A-1 receipt, micronic filter', 164, 159, 42, 48, 0, 0, { kind: 1 }, { designP: 10 }], ['F-502', 'filter', 'Jet A-1 receipt, filter / water separator', 206, 171, 42 + fgap, 48, 0, 0, { kind: 2, relax: Math.max(1.5, Math.round(s.receipt * 0.0075 * 2) / 2) }, { designP: 10 }]);
  if (both) ln.push([1, 'BL-501.o', 'T-501.a', 'PL', jet(s.pipe, 5)], [2, 'UL-501.out', 'P-501.suc', 'PL', jet(s.road, 0.05)], [3, 'P-501.dis', 'T-501.d', 'PL', jet(s.road, 5)], [4, 'T-501.b', 'F-501.in', 'PL', jet(s.receipt, 4.6)]);
  else if (i.jet.pipeline) ln.push([4, 'BL-501.o', 'F-501.in', 'PL', jet(s.receipt, 4.6)]); else ln.push([2, 'UL-501.out', 'P-501.suc', 'PL', jet(s.road, 0.05)], [4, 'P-501.dis', 'F-501.in', 'PL', jet(s.receipt, 4.6)]);
  ln.push([5, 'F-501.out', 'F-502.in', 'PL', jet(s.receipt, 4.2)]);
  // Tanks with a receipt header and a delivery header; each header is a row of tees
  const nHead = Math.max(1, nT - 2), draw = s.peak + s.load; for (let k = 0; k < nT; k++) eq.push([TK[k], 'tank', 'Jet A-1 tank', 304, ty(k), tankE(k), tn, 0, 0, { D: s.D, H: s.H }]);
  ln.push([6, 'F-502.out', 'T-502.a', 'PL', jet(s.receipt, 3.8)]);
  for (let k = 0; k < nHead; k++) {
    const lv = Math.min(k + 1, nT - 1), last = k === nHead - 1; eq.push([TI[k], 'tee', 'Jet A-1 to any tank', 246, ty(lv) + 17, r5(tankE(lv) - 2), 61.5, 6.7], [TO[k], 'tee', 'Jet A-1 from any tank', 372, ty(lv) + 17, r5(tankE(lv) - pitch / 2 - 2), 74 - k * stag, 0.85]); turn.add(TI[k]).add(TO[k]);
    if (!k) ln.push([IN[0], `${TI[0]}.c`, `${TK[0]}.in`, 'PL', jet(s.receipt, 2)], [OUT[0], `${TK[0]}.out`, `${TO[0]}.c`, 'PL', jet(draw, 0.6)]); else ln.push([41 + k, `${TI[k - 1]}.d`, `${TI[k]}.c`, 'PL', jet(s.receipt, 3.4)], [45 + k, `${TO[k - 1]}.d`, `${TO[k]}.c`, 'PL', jet(draw, 0.58)]);
    if (nT > 1) ln.push([IN[lv], `${TI[k]}.b`, `${TK[lv]}.in`, 'PL', jet(s.receipt, 2)], [OUT[lv], `${TK[lv]}.out`, `${TO[k]}.a`, 'PL', jet(draw, 0.6)]); if (last && nT > 2) ln.push([IN[nT - 1], `${TI[k]}.d`, `${TK[nT - 1]}.in`, 'PL', jet(s.receipt, 2)], [OUT[nT - 1], `${TK[nT - 1]}.out`, `${TO[k]}.d`, 'PL', jet(draw, 0.6)]);
  }
  // Pump sets: hydrant pairs, then the pair that loads trucks
  const cy = (k: number) => cons === 3 ? [120, 210, 296][k] : cons === 1 ? 180 : 90 + k * 206 / (cons - 1), fy = (k: number) => cy(k) - 20, from = TO[nHead - 1], yOut = ty(Math.min(Math.max(1, mid), nT - 1)) + 17, name = (k: number) => k < sets ? PH[k] : 'P-504', flow = (k: number) => k < sets ? s.pump : s.load, no = (k: number) => k < sets ? [14, 15, 48, 49][k] : 16, WORD = ['first', 'second', 'third', 'fourth'];
  if (cons > 1) {
    const heads = cons === 3 ? 1 : Math.max(1, cons - 2), TS = ['T-504', 'T-514', 'T-515']; let left = draw; ln.push([13, `${from}.b`, 'T-504.a', 'PL', jet(draw, 0.55)]);
    if (cons === 3) { eq.push(['T-504', 'tee', 'Jet A-1 pump suction header', 398, yOut, 84, 52, 0.85]); ln.push([no(0), 'T-504.c', `${name(0)}.suc`, 'PL', jet(flow(0), 0.5)], [no(1), 'T-504.d', `${name(1)}.suc`, 'PL', jet(flow(1), 0.5)], [no(2), 'T-504.b', `${name(2)}.suc`, 'PL', jet(flow(2), 0.5)]); }
    else for (let k = 0; k < heads; k++) { const lv = k + 1; eq.push([TS[k], 'tee', 'Jet A-1 pump suction header', 398 + k * 6, cy(lv) + 17, 84 + 10 * k, 52, 0.85]); if (!k) { ln.push([no(0), 'T-504.c', `${name(0)}.suc`, 'PL', jet(flow(0), 0.5)]); left -= flow(0); } ln.push([no(lv), `${TS[k]}.b`, `${name(lv)}.suc`, 'PL', jet(flow(lv), 0.5)]); left -= flow(lv); if (k < heads - 1) ln.push([50 + k, `${TS[k]}.d`, `${TS[k + 1]}.c`, 'PL', jet(left, 0.52)]); else if (cons > 2) ln.push([no(cons - 1), `${TS[k]}.d`, `${name(cons - 1)}.suc`, 'PL', jet(flow(cons - 1), 0.5)]); }
  } else ln.push([13, `${from}.b`, `${name(0)}.suc`, 'PL', jet(draw, 0.5)]);
  for (let k = 0; k < sets; k++) { eq.push([PH[k], 'pump', `Hydrant pumps, ${WORD[k]} pair`, 440, cy(k), 76 + 10 * k, 44, 0, 90, { eff: 76 }, { spared: true }], [FH[k], 'filter', 'Hydrant delivery, filter / water separator', 510, fy(k), eR + 12 + 8 * k, fn, 0, 0, { kind: 2 }, { designP: 13 }]); ln.push([[17, 18, 52, 53][k], `${PH[k]}.dis`, `${FH[k]}.in`, 'PL', jet(s.pump, 9.5)]); }
  if (s.load) { eq.push(['P-504', 'pump', 'Refueller loading pumps', 440, cy(cons - 1), eR, 44, 0, 90, { eff: 72 }, { spared: true }], ['F-505', 'filter', 'Refueller loading, filter / water separator', 510, fy(cons - 1), eR + 8, 30, 0, 0, { kind: 2, relax: i.jet.load }, { designP: 10 }], ['LD-501', 'load', 'Jet A-1 refueller loading', 700, 278, eLD, 20, 0, 0, { bays: i.jet.load }]); ln.push([19, 'P-504.dis', 'F-505.in', 'PL', jet(s.load, 6)], [23, 'F-505.out', 'LD-501.in', 'PL', jet(s.load, 4.3), K3]); }
  if (sets) {
    eq.push(['BL-502', 'bl_out', 'Jet A-1 to apron hydrants', 792, 140, e1 + 4, 61, 5.5, 180]); const DN = [20, 21, 54, 55];
    if (sets === 2) { eq.push(['T-505', 'tee', 'Jet A-1 hydrant supply header', 580, 140, e505, 61, 6.7]); ln.push([20, 'F-503.out', 'T-505.c', 'PL', jet(s.pump, 9), K3], [21, 'F-504.out', 'T-505.d', 'PL', jet(s.pump, 9), K3]); }
    else { const TD = ['T-505', 'T-516'], tail = TD[sets - 3]; for (let k = 0; k <= sets - 3; k++) { eq.push([TD[k], 'tee', 'Jet A-1 hydrant supply header', 580 + k * 8, fy(k + 1) + 6, e505 - (sets - 3 - k) * 8, 61, 6.7]); if (!k) ln.push([DN[0], `${FH[0]}.out`, `${TD[0]}.c`, 'PL', jet(s.pump, 9), K3]); else ln.push([56, `${TD[0]}.d`, `${TD[1]}.c`, 'PL', jet(2 * s.pump, 8.95), K3]); ln.push([DN[k + 1], `${FH[k + 1]}.out`, `${TD[k]}.a`, 'PL', jet(s.pump, 9), K3]); } ln.push([DN[sets - 1], `${FH[sets - 1]}.out`, `${tail}.d`, 'PL', jet(s.pump, 9), K3]); }
    ln.push([22, `${sets === 4 ? 'T-516' : 'T-505'}.b`, 'BL-502.i', 'PL', jet(s.pump * sets, 8.8), K3]);
  }
  if (s.avgas) {
    const x = shift, a = s.avgas, P = { D: a.D, L: a.L }; turn.add('T-506').add('T-507');
    eq.push(['UL-502', 'unload', 'Avgas road tanker unloading', 50, 400, 126 + x, 112, 0, 0, { bays: 1, hoses: 1 }], ['P-505', 'pump', 'Avgas unloading pump', 126, 404, 142 + x, 98, 0, 0, { eff: 55 }], ['F-506', 'filter', 'Avgas receipt, micronic filter', 172, 396, 148 + x, 88, 0, 0, { kind: 1, relax: 0.3 }, { designP: 10 }],
      ['T-506', 'tee', 'Avgas to either tank', 220, 402, 138 + x, 84, 3.6], ['TK-504', 'tank_h', 'Avgas tank', 300, 366, 122 + x, 91, 0, 0, P], ['TK-505', 'tank_h', 'Avgas tank', 300, 440, 122 + x, 81, 0, 0, P], ['T-507', 'tee', 'Avgas from either tank', 384, 406, 132 + x, 78, 0.6], ['P-506', 'pump', 'Avgas loading pump', 440, 406, 140 + x, 74, 0, 0, { eff: 55 }], ['F-507', 'filter', 'Avgas loading, filter / water separator', 510, 396, 150 + x, 74, 0, 0, { kind: 2, relax: 0.3 }, { designP: 10 }], ['LD-502', 'load', 'Avgas refueller loading', 700, 398, 176 + x, 84, 0, 0, { bays: 1 }]);
    ln.push([24, 'UL-502.out', 'P-505.suc', 'PL', av(30, 0.05)], [25, 'P-505.dis', 'F-506.in', 'PL', av(30, 3.5)], [26, 'F-506.out', 'T-506.a', 'PL', av(30, 3)], [27, 'T-506.c', 'TK-504.in', 'PL', av(30, 1)], [28, 'T-506.d', 'TK-505.in', 'PL', av(30, 1)], [29, 'TK-504.out', 'T-507.c', 'PL', av(30, 0.1)], [30, 'TK-505.out', 'T-507.d', 'PL', av(30, 0.1)], [31, 'T-507.b', 'P-506.suc', 'PL', av(30, 0.08)], [32, 'P-506.dis', 'F-507.in', 'PL', av(30, 5)], [33, 'F-507.out', 'LD-502.in', 'PL', av(30, 3.4), K3]);
  }
  // Apron, centred on the depot and clear of it to the north
  let n = 0; const stands: Stand[] = CODES.flatMap(c => Array.from({ length: i.stands[c] }, () => ({ id: `S${++n}`, name: String(n), code: c }))), width = stands.reduce((q, b) => q + PLANE[b.code].span + PLANE[b.code].gap, 0), north = Math.max(s.avgas ? 133 : 120, tn + s.D / 2 + 25);
  const peak = Object.fromEntries(CODES.filter(c => i.stands[c]).map(c => [c, s.together[c]])), sale = i.jet.sales === 'entered' ? { jet: i.jet.daily } : {}, daily = { ...sale, ...(s.avgas && { avgas: i.avgas.daily }) };
  const way = [i.jet.pipeline && 'by pipeline', i.jet.road && 'by road tanker'].filter(Boolean).join(' and '), NUM = ['', 'one', 'two', 'three', 'four', 'five', 'six'];
  const description = `Jet A-1 arrives ${way}. It passes a micronic filter and a filter / water separator into ${NUM[nT]} fixed roof tank${nT > 1 ? 's' : ''} with sloped floors and floating suction. ${sets ? `After settling and release, ${NUM[sets]} pump sets deliver it through filter / water separators to the hydrant system on the apron, where dispensers connect the pits to the aircraft. ` : ''}${s.load ? `${sets ? 'A further' : 'A'} pump set loads refuelling trucks. ` : ''}${s.avgas ? 'Avgas 100LL arrives by road tanker, is stored in two horizontal double-wall tanks, and is filtered again when a refuelling truck is loaded.' : ''}`.trim();
  return { ...base({
    name: 'Airport fuel depot and hydrant system', number: 'PF-5001', industry: 'Aviation fuel', unit: 'Unit 500, Aviation fuel', area: 500, description, rack: { e0: 2, e1, n: 60, width: 6, el: 5.5 },
    basis: basis({ site: 'Airport, open terrain', ambientMin: i.climate.min, ambientMax: i.climate.max, ambientDesign: i.climate.max - 4, codes: { ...basis().codes, piping: 'ASME B31.3' } }),
    equipment: mkEq(eq).map(e => turn.has(e.tag) ? { ...e, params: { turn: 1 } } : e), lines: mkLn(ln.sort((a, b) => a[0] - b[0])), farm: { bunds: [{ id: 'B1', name: 'Jet A-1 tank bund', tanks: TK.slice(0, nT) }] },
    avia: { ...(Object.keys(daily).length && { daily }), flights: Object.fromEntries(CODES.filter(c => i.stands[c]).map(c => [c, i.flights[c]])), busy: i.busy, ...(sets && { hydrant: { source: 'BL-502', e: Math.round((-11 - width / 2) / 10) * 10, n: up(north + 67, 10), peak, stands } }) },
  }), inputs: i, ...(i.fireHours !== 4 && { fire: { hours: i.fireHours } }), ...(rules && { rules }) };
}

// ---------------------------------------------------------------- Changing the inputs of a project that has been worked on
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
type Rec = Record<string, unknown>;
/** Field by field: a value still as generated follows the new inputs, a value changed by hand stays */
function mergeRec<T extends object>(cur: T, was: T, next: T, deep: string[] = [], skip: string[] = []): T {
  const o: Rec = { ...(cur as Rec) }, C = cur as Rec, W = was as Rec, N = next as Rec;
  for (const k of new Set([...Object.keys(W), ...Object.keys(N)])) { if (skip.includes(k) || same(W[k], N[k])) continue; if (deep.includes(k) && C[k] && W[k] && N[k]) o[k] = mergeRec(C[k] as object, W[k] as object, N[k] as object); else if (same(C[k], W[k])) { if (N[k] === undefined) delete o[k]; else o[k] = N[k]; } }
  return o as T;
}
function mergeList<T extends { id: string }>(cur: T[], was: T[], next: T[], one: (c: T, w: T, n: T) => T): T[] {
  const W = new Map(was.map(q => [q.id, q])), C = new Map(cur.map(q => [q.id, q])), N = new Set(next.map(q => q.id));
  return [...next.flatMap(q => { const c = C.get(q.id), w = W.get(q.id); return c ? [w ? one(c, w, q) : c] : w ? [] : [q]; }), ...cur.filter(q => !N.has(q.id) && !W.has(q.id))];
}
export interface Applied { project: Project; added: string[]; removed: string[]; /** items with a hand change that was kept */ kept: string[] }
/** Rebuild a project for new inputs and keep the work done on it by hand */
export function applyInputs(p: Project, next: AirportInputs, rules = p.rules): Applied {
  const old = p.inputs ?? AIRPORT, a = makeAirport(old, p.rules), b = makeAirport(next, rules), eqA = new Map(a.equipment.map(e => [e.id, e])), eqB = new Set(b.equipment.map(e => e.id));
  const plain = (e: Equipment) => { const { autoPos: _, ...q } = e; return q; }, equipment = mergeList(p.equipment, a.equipment, b.equipment, (c, w, n) => mergeRec(c, w, n, ['params'])), ids = new Set(equipment.map(e => e.id));
  const bare = (l: Line): Line => ({ ...l, items: [] }), items = new Map(p.lines.map(l => [l.id, l.items])), merged = mergeList(p.lines.map(bare), a.lines.map(bare), b.lines.map(bare), (c, w, n) => { const m = mergeRec(c, w, n, [], ['stream']); return { ...m, stream: mergeRec(c.stream, w.stream, n.stream) }; }), lines = merged.filter(l => ids.has(l.from.eq) && ids.has(l.to.eq)).map(l => ({ ...l, items: items.get(l.id) ?? b.lines.find(q => q.id === l.id)?.items ?? [] })), lineIds = new Set(lines.map(l => l.id));
  const A = a.avia ?? {}, B = b.avia ?? {}, C = p.avia ?? {}, avia = mergeRec(C, A, B, ['daily', 'flights'], ['hydrant']); if (C.hydrant && A.hydrant && B.hydrant) { avia.hydrant = mergeRec(C.hydrant, A.hydrant, B.hydrant, ['peak'], ['stands']); avia.hydrant.stands = mergeList(C.hydrant.stands, A.hydrant.stands, B.hydrant.stands, (c, w, n) => mergeRec(c, w, n)); } else if (!B.hydrant && A.hydrant) delete avia.hydrant; else if (B.hydrant && !A.hydrant) avia.hydrant = B.hydrant;
  const farm = p.farm ? { ...p.farm, bunds: mergeList(p.farm.bunds ?? [], a.farm?.bunds ?? [], b.farm?.bunds ?? [], (c, w, n) => mergeRec(c, w, n)) } : b.farm, fire = mergeRec(p.fire ?? {}, a.fire ?? {}, b.fire ?? {}), inst = p.instruments.filter(i => i.on.kind === 'eq' ? ids.has(i.on.id) : lineIds.has(i.on.id));
  const { stands: _s, ...rest } = { stands: 0, ...p }, q: Project = { ...rest, equipment, lines, instruments: inst, rack: mergeRec(p.rack, a.rack, b.rack), basis: mergeRec(p.basis, a.basis, b.basis), avia, farm, rules, description: p.description === a.description ? b.description : p.description, inputs: next, updated: new Date().toISOString(), ...(Object.keys(fire).length ? { fire } : { fire: undefined }) };
  // Isometrics changed by hand lose their meaning when the pipe has gone
  if (q.iso) q.iso = Object.fromEntries(Object.entries(q.iso).filter(([k]) => lineIds.has(k.split('~')[0])));
  const touched = p.equipment.filter(e => { const w = eqA.get(e.id); return !w || !same(plain(e), plain(w)); }).map(e => e.tag), was = new Set(p.equipment.map(e => e.id));
  return { project: p.rulesLocked ? q : applyRules(q), added: equipment.filter(e => !was.has(e.id)).map(e => e.tag), removed: p.equipment.filter(e => eqA.has(e.id) && !eqB.has(e.id)).map(e => e.tag), kept: touched.filter(t => equipment.some(e => e.tag === t)) };
}
export function cleanInputs(x: unknown): AirportInputs | undefined {
  if (!x || typeof x !== 'object' || (x as AirportInputs).kind !== 'airport') return undefined; const c = x as AirportInputs, D = AIRPORT, n = (v: unknown, a: number, b: number, d: number) => typeof v === 'number' && Number.isFinite(v) && v >= a && v <= b ? v : d, w = (v: unknown, a: number, b: number, d: number) => Math.round(n(v, a, b, d)), each = (v: unknown, b: number, d: Record<StandCode, number>, whole: boolean) => Object.fromEntries(CODES.map(k => { const q = (v as Rec | undefined)?.[k]; return [k, whole ? w(q, 0, b, d[k]) : n(q, 0, b, d[k])]; })) as Record<StandCode, number>, j = c.jet ?? D.jet;
  return { kind: 'airport', jet: { by: j.by === 'days' ? 'days' : 'capacity', capacity: n(j.capacity, 60, 2e5, D.jet.capacity), days: n(j.days, 1, 60, D.jet.days), tanks: w(j.tanks, 2, 6, D.jet.tanks), sales: j.sales === 'flights' ? 'flights' : 'entered', daily: n(j.daily, 1, 1e5, D.jet.daily), pipeline: j.pipeline !== false, road: w(j.road, 0, 4, D.jet.road), load: w(j.load, 0, 4, D.jet.load) }, avgas: { capacity: n(c.avgas?.capacity, 0, 200, D.avgas.capacity), daily: n(c.avgas?.daily, 0.01, 200, D.avgas.daily) },
    stands: each(c.stands, 40, D.stands, true), flights: each(c.flights, 30, D.flights, false), busy: n(c.busy, 1, 100, D.busy), share: n(c.share, 1, 100, D.share), climate: { min: n(c.climate?.min, -40, 40, D.climate.min), max: n(c.climate?.max, 0, 60, D.climate.max) }, fireHours: n(c.fireHours, 0.5, 24, D.fireHours) };
}
