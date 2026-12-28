/** One P&ID sheet per equipment item, with its lines, valves, instruments and control signals. */
import type { Instrument, Line, LineItem, Project } from '../core/types';
import { isIsland, isNode, isTank } from '../core/types';
import { CATALOG, filterKind, portAt } from '../core/catalog';
import { resolve, type REq, type RLine } from '../core/resolve';
import { fluid, npsLabel } from '../core/data';
import { pumpItems } from '../core/piping';
import { sig } from '../core/calc';
import { trips } from '../core/rules';
import { relief } from '../core/relief';
import { Pen, frame, wrap, textW, type Hit, type Sheet } from './ir';
import { drawEquipment, drawItem, bubble, psvSymbol } from './symbols';
import { titleBlock, docNumber, pidKey } from '../docs/register';

const SCALE: Partial<Record<string, number>> = { column: 1.15, vessel_h: 1.6, vessel_v: 1.6, pump: 2, compressor: 1.8, hx: 1.8, aircooler: 1.7, tank: 1.6, reactor: 1.7, filter: 1.9, heater: 1.5, tank_h: 1.7, load: 1.7, unload: 1.7 };
export const pidItems = (p: Project) => p.equipment.filter(e => !isNode(e.type));

type Slot = { item?: LineItem; insts: Instrument[]; tee?: boolean };
interface Lane { line: RLine; side: 'L' | 'R'; y: number; px: number; py: number; dir: string; incoming: boolean; slots: Slot[]; end: string[]; link?: string; both: boolean; branches: Lane[] }

/** Equipment sheet that shows a tee and its branches */
export function teeOwner(p: Project, tee: string): string | undefined {
  const major = (id: string) => { const e = p.equipment.find(q => q.id === id); return !!e && !isNode(e.type); }, ins = p.lines.filter(x => x.to.eq === tee), out = p.lines.filter(x => x.from.eq === tee);
  // Where a battery limit joins other lines, only the sheet downstream shows them all
  if (ins.length > 1 && out.length === 1 && major(out[0].to.eq) && ins.some(x => !major(x.from.eq))) return out[0].to.eq;
  const l = p.lines.find(x => x.to.eq === tee && major(x.from.eq)) ?? p.lines.find(x => x.from.eq === tee && major(x.to.eq)); if (!l) return;
  return l.to.eq === tee ? l.from.eq : l.to.eq;
}

export function pid(p: Project, id: string): Sheet {
  const r = resolve(p), e = r.eq.get(id)!, cat = CATALOG[e.type], k = SCALE[e.type] ?? 1.5;
  const W = 594, H = 420, cx = 268, cy = e.type === 'column' ? 194 : 178, hw = cat.w * k / 2, hh = cat.h * k / 2;
  const hits: Hit[] = [], pen = new Pen(), tb = titleBlock(p, pidKey(e.tag), `Piping and instrumentation diagram, ${e.fullTag} ${e.service}`);
  frame(pen, W, H, tb);
  const others = (l: Line, inc: boolean) => r.eq.get(inc ? l.from.eq : l.to.eq)!;
  const connector = (o: REq): string[] => isNode(o.type) && o.type !== 'tee' ? ['BATTERY LIMIT', o.service] : o.type === 'tee' ? [`${o.tag} ${o.service}`, docNumber(p, pidKey(r.eq.get(teeOwner(p, o.id) ?? '')?.tag ?? ''))] : [`${o.fullTag} ${o.service}`, docNumber(p, pidKey(o.tag))];
  const linkOf = (o: REq) => o.type === 'tee' ? teeOwner(p, o.id) : isNode(o.type) ? undefined : o.id;
  const slotsFor = (l: RLine, inc: boolean, showBoth: boolean): Slot[] => {
    const its = l.items.filter(i => showBoth || (inc ? i.side === 'to' : i.side === 'from'));
    const order = [...its.filter(i => i.side === 'from'), ...its.filter(i => i.side === 'to')];
    const li = p.instruments.filter(i => i.on.kind === 'line' && i.on.id === l.id), used = new Set<string>();
    const slots: Slot[] = order.map(i => { const m = i.kind === 'fe' ? li.filter(q => q.loop === i.loop) : []; m.forEach(q => used.add(q.id)); return { item: i, insts: m }; });
    // Instruments with a chosen position sit there; the rest go to the start of the line
    for (const lp of new Set(li.filter(q => q.at && !used.has(q.id)).map(q => q.loop))) {
      const g = li.filter(q => q.loop === lp && !used.has(q.id)), at = g.find(q => q.at)!.at!; if (!showBoth && at.side !== (inc ? 'to' : 'from')) { g.forEach(q => used.add(q.id)); continue; }
      let i = at.before ? slots.findIndex(s => s.item?.id === at.before) : -1; if (i < 0) { i = slots.findLastIndex(s => s.item?.side === at.side) + 1 || (at.side === 'from' ? 0 : slots.length); } slots.splice(i, 0, { insts: g }); g.forEach(q => used.add(q.id));
    }
    if (showBoth || !inc) { const loops = [...new Set(li.filter(q => !used.has(q.id) && !l.items.some(i => i.kind === 'fe' && i.loop === q.loop)).map(q => q.loop))]; for (const lp of loops) slots.splice(e.type === 'pump' ? Math.min(1, slots.length) : 0, 0, { insts: li.filter(q => q.loop === lp && !used.has(q.id)) }); }
    return slots;
  };
  const mk = (l: RLine, inc: boolean): Lane => {
    const pt = portAt(e, inc ? l.to.port : l.from.port), o = others(l, inc), side = pt.dir === 'L' ? 'L' : pt.dir === 'R' ? 'R' : inc ? 'L' : 'R';
    const owned = o.type === 'tee' && teeOwner(p, o.id) === e.id;
    // A line to a tee shows both ends here, unless the sheet that owns the tee draws it as a branch
    const own = o.type === 'tee' ? teeOwner(p, o.id) : undefined, both = o.type === 'tee' ? owned || p.lines.some(x => x.to.eq === o.id && x.from.eq === own) !== inc : isNode(o.type);
    const lane: Lane = { line: l, side, y: 0, px: cx + pt.x * k, py: cy + pt.y * k, dir: pt.dir, incoming: inc, slots: slotsFor(l, inc, both), both, end: connector(o), link: linkOf(o), branches: [] };
    if (e.type === 'pump' && e.spared) { // place for the tee to the standby pump, next to this pump's own items
      const own = new Set(pumpItems(l, inc ? 'to' : 'from').map(i => i.id)), at = inc ? lane.slots.findIndex(s => s.item && own.has(s.item.id)) : lane.slots.findLastIndex(s => s.item && own.has(s.item.id)) + 1; lane.slots.splice(at < 0 ? lane.slots.length : at, 0, { insts: [], tee: true });
    }
    if (owned) lane.branches = r.lines.filter(x => x.id !== l.id && (inc ? x.to.eq : x.from.eq) === o.id).map(x => {
      const far = r.eq.get(inc ? x.from.eq : x.to.eq)!; return { ...lane, line: x, slots: slotsFor(x, inc, isNode(far.type) && far.type !== 'tee'), both: isNode(far.type) && far.type !== 'tee', end: connector(far), link: linkOf(far), branches: [] };
    });
    return lane;
  };
  const lanes = r.lines.flatMap(l => [...(l.to.eq === id ? [mk(l, true)] : []), ...(l.from.eq === id ? [mk(l, false)] : [])]);
  // Lane elevations
  const GAP = 38, flat: Lane[] = [];
  for (const side of ['L', 'R'] as const) {
    const s = lanes.filter(l => l.side === side), sg = side === 'R' ? 1 : -1, n = (l: Lane) => Math.max(1, l.branches.length);
    let y = cy - hh - 16; for (const l of s.filter(q => q.dir === 'U').sort((a, b) => (b.px - a.px) * sg)) { y -= (n(l) - 1) * GAP; l.y = y; y -= GAP; }
    y = cy + hh + 18; for (const l of s.filter(q => q.dir === 'D').sort((a, b) => (b.px - a.px) * sg)) { l.y = y; y += GAP * n(l); }
    let last = -Infinity; for (const l of s.filter(q => q.dir === 'L' || q.dir === 'R').sort((a, b) => a.py - b.py)) { l.y = Math.max(l.py, last + GAP); last = l.y + (n(l) - 1) * GAP; }
    const up = s.filter(q => q.dir === 'U'), mid = s.filter(q => q.dir === 'L' || q.dir === 'R'), dn = s.filter(q => q.dir === 'D');
    if (mid.length && up.length) { const d = Math.max(...up.map(q => q.y + (n(q) - 1) * GAP)) + 27 - Math.min(...mid.map(q => q.y)); if (d > 0) up.forEach(q => { q.y -= d; }); }
    if (mid.length && dn.length) { const d = Math.max(...mid.map(q => q.y + (n(q) - 1) * GAP)) + GAP - Math.min(...dn.map(q => q.y)); if (d > 0) dn.forEach(q => { q.y += d; }); }
  }
  const cvAt = new Map<string, { x: number; y: number; flip: boolean; lane: Lane; item: LineItem }>();
  const xL = 14, xR = W - 14, CW = 50, eqL = cx - hw, eqR = cx + hw;
  const teeAt: { in?: { x: number; y: number; lane: Lane }; out?: { x: number; y: number; lane: Lane } } = {};
  /** Free places on a lane. `seq` runs outward from the equipment, so incoming lines are in reverse flow order. */
  const gaps = (l: Lane, seq: Slot[], at: (k: number) => number, y: number) => {
    const end = l.incoming ? 'to' as const : l.both && !seq.some(q => q.item?.side === 'from') ? 'to' as const : 'from' as const;
    for (let k = 0; k <= seq.length; k++) { const next = l.incoming ? seq.slice(0, k).reverse().find(q => q.item)?.item : seq.slice(k).find(q => q.item)?.item, last = l.incoming ? undefined : [...seq].reverse().find(q => q.item)?.item; hits.push({ k: 'gap', line: l.line.id, before: next?.id, side: next?.side ?? last?.side ?? end, x: at(k), y, r: 6 }); }
  };
  const drawLane = (l: Lane, x0: number, y: number, x1: number) => {
    // x0 = equipment end, x1 = connector end; both sides share the same geometry mirrored
    const ly = fluid(l.line.fluid).utility ? 'UTILITY' : 'PROCESS', s = x1 > x0 ? 1 : -1, slots = l.incoming === (s < 0) ? (s < 0 ? l.slots : l.slots) : [...l.slots].reverse();
    const cEnd = x1 - s * CW; pen.line(x0, y, cEnd, y, ly);
    const box: [number, number][] = [[cEnd, y - 5], [x1, y - 5], [x1, y + 5], [cEnd, y + 5]];
    const out = l.incoming ? -1 : 1; // pointed end follows flow
    if (out > 0) { box[1][0] -= s * 5; box[2][0] -= s * 5; box.splice(2, 0, [x1, y]); } else { box.push([cEnd - s * 0, y]); box[0][0] += s * 5; box[3][0] += s * 5; }
    pen.poly(out > 0 ? box : [[cEnd, y], [cEnd + s * 5, y - 5], [x1, y - 5], [x1, y + 5], [cEnd + s * 5, y + 5]], 'EQUIP', { closed: true, w: 0.3, fill: '#ffffff' });
    if (l.link) hits.push({ k: 'link', id: l.link, x: (cEnd + x1) / 2, y, r: CW / 2 });
    const mx = (cEnd + x1) / 2 + s * (out > 0 ? -1.5 : 1.5), wmax = CW - 8;
    l.end.forEach((t, i) => { const h = Math.min(2.1, wmax / Math.max(1, t.length) / 0.56); pen.text(mx, y + (i ? 3.4 : -0.9), t, h, 'c'); });
    const tag = l.line.tag, tw = textW(tag, 2.4) * 0.95, tx = cEnd - s * (4 + tw / 2);
    pen.text(tx, y - 1.6, tag, 2.4, 'c', { bg: true }).text(tx, y + 4, `Stream ${l.line.no}`, 1.9, 'c', { l: 'DIM' });
    pen.arrow(l.incoming ? cEnd - s * (tw + 9) : cEnd, y, l.incoming ? -s : s, 0, 3, ly);
    // slots run in flow direction: nearest the equipment first for outgoing, last for incoming
    const seq = l.incoming ? [...slots].reverse() : slots, from = x0 + s * 12, to = cEnd - s * (tw + 14), pitch = Math.min(15, Math.abs(to - from) / Math.max(1, seq.length));
    gaps(l, seq, k => from + s * k * pitch, y);
    seq.forEach((sl, i) => {
      const x = from + s * (i + 0.5) * pitch; if (sl.tee) teeAt[l.incoming ? 'in' : 'out'] = { x, y, lane: l };
      if (sl.item) {
        const it = sl.item, rev = (l.incoming ? -s : s) < 0;
        hits.push({ k: 'item', id: it.id, line: l.line.id, tag: it.tag, x, y, r: 6 });
        if (it.kind === 'cv') cvAt.set(it.tag, { x, y, flip: false, lane: l, item: it });
        else { drawItem(pen, it, x, y, { rev, k: 0.9 }); pen.text(x, y + (it.kind === 'strainer' ? 7.6 : 5.4), it.tag, 1.6, 'c', { bg: true }); if (it.fail && it.kind === 'sdv') pen.text(x, y + 7.6, it.fail, 1.6, 'c'); }
      }
      sl.insts.forEach((q, j) => {
        hits.push({ k: 'inst', id: q.id, tag: `${q.fn}-${q.loop}`, x: x + (q.fn === 'PSV' || q.fn === 'TSV' ? 0 : s * j * 12.5), y: y - 14, r: 6 });
        if (q.fn === 'PSV' || q.fn === 'TSV') { pen.line(x, y, x, y - 8, 'INSTR'); psvSymbol(pen, x, y - 12); pen.text(x + 5, y - 14, `${q.fn}-${q.loop}`, 2, 'l', { bg: true }); return; }
        const by = y - 14 - (j ? 0 : 0), bx = x + s * j * 12.5;
        if (!j) pen.line(x, y - (sl.item ? 2.7 : 0), x, by + 5.2, 'INSTR'); else pen.line(bx - s * 7.3, by, bx - s * 5.2, by, 'SIGNAL', { dash: true });
        bubble(pen, bx, by, q.fn, q.loop, q.loc); if (q.acts) ctrl.push({ x: bx, y: by, i: q, from: 'line', s });
      });
    });
  };
  const ctrl: { x: number; y: number; i: Instrument; from: 'line' | 'L' | 'R' | 'U' | 'D'; s: number }[] = [];
  for (const [n, l] of lanes.entries()) {
    const s = l.side === 'R' ? 1 : -1, ly = fluid(l.line.fluid).utility ? 'UTILITY' : 'PROCESS'; let x0: number;
    if (l.dir === 'U' || l.dir === 'D') { pen.line(l.px, l.py, l.px, l.y, ly); x0 = l.px; }
    else if (Math.abs(l.y - l.py) < 0.5) x0 = l.px;
    else { x0 = l.px + s * (8 + 4 * (n % 3)); pen.poly([[l.px, l.py], [x0, l.py], [x0, l.y]], ly); }
    if (l.incoming) pen.arrow(l.px, l.py, l.dir === 'L' ? 1 : l.dir === 'R' ? -1 : 0, l.dir === 'U' ? 1 : l.dir === 'D' ? -1 : 0, 3, ly);
    const start = s > 0 ? Math.max(x0, eqR) : Math.min(x0, eqL), x1 = s > 0 ? xR : xL;
    if (x0 !== start) pen.line(x0, l.y, start, l.y, ly);
    flat.push(l);
    if (l.branches.length) {
      const xt = start + s * (14 + l.slots.length * 15);
      { const seq = l.incoming ? [...l.slots].reverse() : l.slots; gaps(l, seq, k => start + s * (12 + k * 15), l.y); }
      (l.incoming ? [...l.slots].reverse() : l.slots).forEach((sl, i) => { const x = start + s * (12 + (i + 0.5) * 15); if (sl.tee) teeAt[l.incoming ? 'in' : 'out'] = { x, y: l.y, lane: l }; sl.insts.forEach(q => hits.push({ k: 'inst', id: q.id, tag: `${q.fn}-${q.loop}`, x, y: l.y - 14, r: 6 })); if (sl.item) hits.push({ k: 'item', id: sl.item.id, line: l.line.id, tag: sl.item.tag, x, y: l.y, r: 6 }); if (!sl.item) { sl.insts.forEach(q => { pen.line(x, l.y, x, l.y - 8.8, 'INSTR'); bubble(pen, x, l.y - 14, q.fn, q.loop, q.loc); }); return; } drawItem(pen, sl.item, x, l.y, { k: 0.9, rev: (l.incoming ? -s : s) < 0 }); pen.text(x, l.y + 5.4, sl.item.tag, 1.6, 'c', { bg: true }); });
      pen.text(start + s * 14, l.y - 3.4 - (l.slots.some(q => q.insts.length) ? 18 : 6), l.line.tag, 2.4, s > 0 ? 'l' : 'r', { bg: true });
      pen.line(start, l.y, xt, l.y, ly).circle(xt, l.y, 1.1, 'PROCESS', { fill: '#1b4f9c' });
      l.branches.forEach((b, i) => { b.y = l.y + i * GAP; if (i) pen.line(xt, l.y, xt, b.y, ly); drawLane(b, xt, b.y, x1); flat.push(b); });
    } else drawLane(l, start, l.y, x1);
  }
  drawEquipment(pen.at(cx, cy, k), e.type, '', e.dims.roof, filterKind(e)); hits.push({ k: 'eq', id, x: cx, y: cy, r: Math.min(hw, hh) });

  // Instruments on the equipment, grouped by loop
  const groups = [...new Map(p.instruments.filter(i => i.on.kind === 'eq' && i.on.id === id).map(i => [i.loop, 0])).keys()].map(lp => p.instruments.filter(i => i.loop === lp && i.on.kind === 'eq' && i.on.id === id));
  const casing = (x: number) => 5 * k + (hh - 5 * k) * Math.min(1, Math.max(0, (x - cx + hw) / (2 * hw)));
  const level = (g: Instrument[]) => /^L/.test(g[0].fn);
  const draw = (g: Instrument[], x: number, y: number, dx: number, dy: number, side: 'L' | 'R' | 'U' | 'D') => g.forEach((q, j) => {
    const bx = x + dx * j * 13, by = y + dy * j * 13; hits.push({ k: 'inst', id: q.id, tag: `${q.fn}-${q.loop}`, x: bx, y: by, r: 6 });
    if (q.fn === 'PSV') { psvSymbol(pen, bx, by); pen.text(bx + 6, by - 2, `${q.fn}-${q.loop}`, 2, 'l'); return; }
    if (j) pen.line(bx - dx * 7.8, by - dy * 7.8, bx - dx * 5.2, by - dy * 5.2, 'SIGNAL', { dash: true });
    bubble(pen, bx, by, q.fn, q.loop, q.loc); if (q.acts) ctrl.push({ x: bx, y: by, i: q, from: side, s: dx || 1 });
  });
  const lying = e.type === 'vessel_h' || e.type === 'tank_h';
  if (lying || isIsland(e.type) || e.type === 'compressor' || e.type === 'aircooler' || e.type === 'hx' || e.type === 'pump') {
    const bottom = lying ? groups.filter(level) : groups.filter(g => g[0].fn !== 'PSV'), top = lying ? groups.filter(g => !level(g)) : groups.filter(g => g[0].fn === 'PSV');
    const bx0 = lying ? cx - hw + 2.5 : cx - (bottom.length - 1) * 8, wp = lying && lanes.some(l => l.dir === 'D' && l.px < cx) ? 12.2 : 16;
    bottom.forEach((g, i) => { const x = bx0 + i * wp, yb = cy + hh + (e.type === 'compressor' ? 26 : 14); pen.line(x, e.type === 'compressor' ? cy + casing(x) : lying ? cy + hh * Math.sqrt(Math.max(0, 1 - Math.max(0, (cx - hw + 10.4 - x) / 10.4) ** 2)) : cy + hh * 0.96, x, yb - 5.2, 'INSTR'); draw(g, x, yb, 0, 1, 'D'); });
    top.forEach((g, i) => { const x = e.type === 'compressor' ? cx + hw - 10 : cx - 24 + i * 17, yb = cy - hh - 15; pen.line(x, e.type === 'compressor' ? cy - casing(x) : cy - hh, x, g[0].fn === 'PSV' ? yb + 4 : yb + 5.2, 'INSTR'); draw(g, x, yb, 0, -1, 'U'); });
  } else {
    const taken: Record<'L' | 'R', [number, number][]> = { L: [], R: [] };
    for (const l of flat) { taken[l.side].push([l.y - 28, l.y + 13]); if (Math.abs(l.y - l.py) > 0.5 && (l.dir === 'L' || l.dir === 'R')) taken[l.side].push([Math.min(l.y, l.py) - 7, Math.max(l.y, l.py) + 7]); }
    const slots = (s: 'L' | 'R') => { const o: number[] = []; for (let y = cy - hh + (e.type === 'tank' ? 9 * k : e.type === 'reactor' ? 9 * k : 6); y < cy + hh + 60; y += 1) if (!taken[s].some(t => y > t[0] && y < t[1])) { o.push(y); y += 14.5; } return o; };
    const free = { L: slots('L'), R: slots('R') };
    const sorted = [...groups].sort((a, b) => rank(a) - rank(b));
    for (const g of sorted) {
      if (g[0].fn === 'PSV' && e.type !== 'reactor') { const x = cx - hw * (e.type === 'filter' ? 0 : 0.55); hits.push({ k: 'inst', id: g[0].id, tag: `PSV-${g[0].loop}`, x, y: cy - hh - 12, r: 6 }); const yt = cy - hh + (e.type === 'filter' ? 0 : hw * 0.09); pen.line(x, yt, x, cy - hh - 8, 'INSTR'); psvSymbol(pen, x, cy - hh - 12); pen.text(x - 4, cy - hh - 13, `PSV-${g[0].loop}`, 2, 'r'); continue; }
      const pref: 'L' | 'R' = level(g) || g[0].fn === 'PVRV' || g[0].fn === 'ERV' ? 'R' : 'L'; let s = pref;
      const inside = (q: 'L' | 'R') => free[q].filter(y => y < cy + hh - 2).length; if (!inside(s) && inside(s === 'L' ? 'R' : 'L')) s = s === 'L' ? 'R' : 'L';
      const y = (level(g) && inside(s) ? free[s].splice(inside(s) - 1, 1)[0] : free[s].shift()) ?? cy + hh + 80, sg = s === 'R' ? 1 : -1, ex = cx + sg * (e.type === 'reactor' && y < cy - 10 * k ? hw - 4 * k : hw), x = ex + sg * 14, ty = Math.min(y, cy + hh - 6);
      pen.poly(ty === y ? [[ex, y], [x - sg * 5.2, y]] : [[ex, ty], [ex + sg * 5, ty], [ex + sg * 5, y], [x - sg * 5.2, y]], 'INSTR'); draw(g, x, y, sg, 0, s);
    }
  }
  // Reducers at pump nozzles, and the standby pump with its own piping
  const reducer = (x: number, y: number, a: number, b: number, v = false) => { const t = `${npsLabel(Math.max(a, b))}x${npsLabel(Math.min(a, b))}`, [p1, p2] = a > b ? [2, 1] : [1, 2]; pen.poly(v ? [[x - p1, y + 1.8], [x + p1, y + 1.8], [x + p2, y - 1.8], [x - p2, y - 1.8]] : [[x - 1.8, y - p1], [x - 1.8, y + p1], [x + 1.8, y + p2], [x + 1.8, y - p2]], 'INSTR', { closed: true, w: 0.3, fill: '#ffffff' }).text(x + (v ? 3.4 : 0), y + (v ? 0.8 : -3), t, 1.6, v ? 'l' : 'c', { bg: true }); };
  if (e.type === 'pump') {
    const DY = 96, si = lanes.find(l => l.incoming), so = lanes.find(l => !l.incoming), noz = (dy: number) => { if (si && si.line.ends.to < si.line.size) reducer(si.px - 6, si.py + dy, si.line.size, si.line.ends.to); if (so && so.line.ends.from < so.line.size) reducer(so.px, so.py - 7 + dy, so.line.ends.from, so.line.size, true); };
    noz(0); if (e.spared) pen.text(cx - 14, cy - hh - 6, `${e.tag}A`, 3, 'r', { b: true, bg: true });
    if (e.spared && si && so && teeAt.in && teeAt.out) {
      const a = teeAt.in, b = teeAt.out, by = cy + DY, own = (l: Lane) => new Set(pumpItems(l.line, l.incoming ? 'to' : 'from').map(i => i.id));
      pen.poly([[a.x, a.y], [a.x, a.y + DY], [si.px, a.y + DY]], 'PROCESS').circle(a.x, a.y, 1.1, 'PROCESS', { fill: '#1b4f9c' }).arrow(si.px, si.py + DY, 1, 0, 3, 'PROCESS');
      pen.poly([[so.px, so.py + DY], [so.px, b.y + DY], [b.x, b.y + DY], [b.x, b.y]], 'PROCESS').circle(b.x, b.y, 1.1, 'PROCESS', { fill: '#1b4f9c' });
      drawEquipment(pen.at(cx, by, k), 'pump'); noz(DY); pen.text(cx - 14, by - hh - 6, `${e.tag}B`, 3, 'r', { b: true, bg: true });
      for (const l of [si, so]) for (const h of hits.filter(q => q.k === 'item' && q.line === l.line.id)) { const it = l.line.items.find(i => i.id === (h as { id: string }).id)!; if (!own(l).has(it.id)) continue; drawItem(pen, it, h.x, h.y + DY, { k: 0.9 }); pen.text(h.x, h.y + DY + (it.kind === 'strainer' ? 7.6 : 5.4), `${it.tag}B`, 1.6, 'c', { bg: true }); }
      for (const h of hits.filter(q => q.k === 'inst' && /^PG/.test((q as { tag: string }).tag))) { const q = p.instruments.find(i => i.id === (h as { id: string }).id)!; if (q.on.id !== so.line.id || h.x > b.x) continue; pen.line(h.x, b.y + DY, h.x, h.y + DY + 5.2, 'INSTR'); bubble(pen, h.x, h.y + DY, q.fn, `${q.loop}B`, q.loc); }
    }
  }
  // Control valves and signals
  const done = new Set<string>(); let ch = 0;
  for (const c of ctrl) {
    const v = cvAt.get(c.i.acts!);
    if (!v) { // final element is on another sheet, or is a speed controller
      const s = c.from === 'L' ? -1 : 1, vert = c.from === 'U' || c.from === 'D', where = sheetOf(p, c.i.acts!);
      const t1 = `To ${c.i.acts}`, t2 = where ? docNumber(p, pidKey(where)) : '';
      if (vert) { const d = c.from === 'U' ? -1 : 1; pen.line(c.x, c.y + d * 5.2, c.x, c.y + d * 9, 'SIGNAL', { dash: true }).text(c.x, c.y + d * 12 + 0.6, t1, 1.8, 'c', { l: 'SIGNAL' }); if (t2) pen.text(c.x, c.y + d * 12 + 0.6 + d * 3, t2, 1.6, 'c', { l: 'SIGNAL' }); }
      else { pen.line(c.x + s * 5.2, c.y, c.x + s * 9, c.y, 'SIGNAL', { dash: true }).text(c.x + s * 10, c.y, t1, 1.8, s > 0 ? 'l' : 'r', { l: 'SIGNAL' }); if (t2) pen.text(c.x + s * 10, c.y + 2.9, t2, 1.6, s > 0 ? 'l' : 'r', { l: 'SIGNAL' }); }
      continue;
    }
    const flip = c.from !== 'line' && c.y > v.y + 4; v.flip = flip; done.add(c.i.acts!);
    const ty = v.y + (flip ? 7.2 : -7.2), O = { dash: true };
    if (c.from === 'line') pen.poly(c.y < ty ? [[c.x + (v.x > c.x ? 5.2 : -5.2), c.y], [v.x, c.y], [v.x, ty]] : [[c.x, c.y - 5.2], [c.x, Math.max(34, v.y - 22 - 4 * ch)], [v.x, Math.max(34, v.y - 22 - 4 * ch++)], [v.x, ty]], 'SIGNAL', O);
    else if (c.from === 'D') { const y = Math.max(...flat.map(l => l.y), c.y) + 14 + 4 * ch++; v.flip = true; pen.poly([[c.x, c.y + 5.2], [c.x, y], [v.x, y], [v.x, v.y + 7.2]], 'SIGNAL', O); }
    else if (c.from === 'U') { const y = Math.min(...flat.map(l => l.y), c.y) - 24 - 4 * ch++; v.flip = false; pen.poly([[c.x, c.y - 5.2], [c.x, Math.max(y, 34)], [v.x, Math.max(y, 34)], [v.x, v.y - 7.2]], 'SIGNAL', O); }
    else {
      const right = v.x > cx, same = (c.from === 'R') === right, s = c.from === 'R' ? 1 : -1;
      if (same) pen.poly([[c.x + s * 5.2, c.y], [v.x, c.y], [v.x, ty]], 'SIGNAL', O);
      else { const y = Math.max(34, Math.min(...flat.map(l => l.y)) - 24 - 4 * ch++); v.flip = false; pen.poly([[c.x + s * 5.2, c.y], [c.x + s * 11, c.y], [c.x + s * 11, y], [v.x, y], [v.x, v.y - 7.2]], 'SIGNAL', O); }
    }
  }
  for (const [tag, v] of cvAt) {
    drawItem(pen, v.item, v.x, v.y, { k: 0.9, flip: v.flip }); pen.text(v.x, v.y + (v.flip ? -3.4 : 5.4), tag, 1.7, 'c', { bg: true }).text(v.x, v.y + (v.flip ? -5.6 : 7.6), v.item.fail ?? '', 1.6, 'c');
    { const n = v.lane.line.body[tag], z = v.lane.line.size; if (n && n < z) { reducer(v.x - 6.2, v.y, z, n); reducer(v.x + 6.2, v.y, n, z); } }
    if (!done.has(tag)) { const src = p.instruments.find(i => i.acts === tag); if (src) pen.line(v.x, v.y - 7.2, v.x, v.y - 11, 'SIGNAL', { dash: true }).text(v.x, v.y - 12, `From ${src.fn}-${src.loop}`, 1.7, 'c', { l: 'SIGNAL' }); }
  }
  // Header data and notes
  pen.text(16, 18, e.fullTag, 4.5, 'l', { b: true }).text(16, 23, e.service, 2.8);
  const data: string[] = [...e.summary.map(s => `${s[0]}: ${s[1]}`), e.sides ? e.sides.map(s => `${s.name}: ${sig(s.dp)} barg / ${s.dt} degC`).join('   ') : `Design: ${isTank(e.type) ? 'atmospheric' : `${sig(e.dp)} barg`} / ${e.dt} degC`, `Material: ${e.material}`, ...(e.motor && !e.summary.some(s => s[0] === 'Motor') ? [`Motor: ${e.motor} kW`] : [])];
  data.forEach((s, i) => pen.text(16, 28 + i * 3.8, s, 2.2));
  const notes = ['1. Symbols and identification per ISA-5.1.', '2. Valves, instruments and trips are proposed by rule and need HAZOP and vendor confirmation.', '3. High-point vents and low-point drains are on the isometrics. Control-valve bypasses are not shown.'];
  if (e.spared) notes.push(`${notes.length + 1}. ${e.tag}B is identical to ${e.tag}A. Edit valves on the A side; the B side follows.`);
  for (const d of relief(p).devices.filter(q => q.eqId === id && q.gov)) notes.push(`${notes.length + 1}. ${d.tag}: ${d.isVent ? `${sig(d.gov!.vent!)} Nm3/h air` : `set ${sig(d.set)} barg, ${d.count > 1 ? `${d.count} x ` : ''}orifice ${d.orifice}, NPS ${d.size}`}, governed by ${d.gov!.name.charAt(0).toLowerCase()}${d.gov!.name.slice(1)}.`);
  const tr = trips(p).filter(t => t.cause.on.id === id && t.effects.length);
  tr.forEach(t => notes.push(`${notes.length + 1}. ${t.cause.fn}-${t.cause.loop}: ${t.effects.join(', ')}.`));
  const lines = notes.flatMap(s => wrap(s, 2.2, 370).map((q, i) => i ? `    ${q}` : q)), top = 408 - lines.length * 3.9;
  pen.text(16, top - 4.6, 'NOTES', 2.6, 'l', { b: true });
  lines.forEach((s, i) => pen.text(16, top + i * 3.9, s, 2.2));
  return { key: pidKey(e.tag), w: W, h: H, prims: pen.prims, tb, hits };
}
const rank = (g: Instrument[]) => ({ PSV: 0, PVRV: 0, ERV: 0, PT: 1, PZT: 2, TT: 3, TZT: 4, PDT: 5, LZT: 6, LG: 7, LT: 8 } as Record<string, number>)[g[0].fn] ?? 9;
/** Tag of the equipment whose sheet shows a final element */
function sheetOf(p: Project, tag: string): string | undefined {
  const l = p.lines.find(x => x.items.some(i => i.tag === tag)); if (!l) return;
  const it = l.items.find(i => i.tag === tag)!, eq = new Map(p.equipment.map(e => [e.id, e])); let a = eq.get(it.side === 'from' ? l.from.eq : l.to.eq)!;
  if (a.type === 'bl_in' || a.type === 'bl_out') a = eq.get(it.side === 'from' ? l.to.eq : l.from.eq)!;
  if (a.type === 'tee') a = eq.get(teeOwner(p, a.id) ?? '') ?? a;
  return a.tag;
}
