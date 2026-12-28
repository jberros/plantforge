/** Adds valves, instruments, control loops and trips to the process model, following common P&ID practice.
 *  Everything created here is flagged `auto`; entries the user adds or edits are kept when the rules run again. */
import type { Equipment, Instrument, ItemKind, Line, LineItem, Project } from './types';
import { isIsland, isTank } from './types';
import { fluid } from './data';
import { filterKind, isVessel } from './catalog';
import { resolve } from './resolve';
import { exchangerNeeds } from './relief';
import { roofOf } from './tankfarm';
import { gradeOf } from './hazard';

export function applyRules(p: Project): Project {
  const lines: Line[] = p.lines.map(l => ({ ...l, items: l.items.filter(i => !i.auto) }));
  const inst: Instrument[] = p.instruments.filter(i => !i.auto);
  const eq = new Map(p.equipment.map(e => [e.id, e]));
  const ins = (id: string, port?: string) => lines.filter(l => l.to.eq === id && (!port || l.to.port === port));
  const outs = (id: string, port?: string) => lines.filter(l => l.from.eq === id && (!port || l.from.port === port));
  let loop = p.area; let hv = p.area * 10; let n = 0;
  const used = new Set([...inst.map(i => i.loop), ...lines.flatMap(l => l.items.map(i => i.tag.split('-')[1]))]);
  const nextLoop = () => { do loop++; while (used.has(String(loop))); return String(loop); };
  const manual = (k: ItemKind) => k === 'gate' || k === 'globe' || k === 'ball' || k === 'butterfly';
  const item = (l: Line, kind: ItemKind, side: 'from' | 'to', o: { loop?: string; fn?: string; fail?: LineItem['fail'] } = {}) => {
    if (!manual(kind) && kind !== 'cv' && l.items.some(i => i.kind === kind && i.side === side)) return l.items.find(i => i.kind === kind && i.side === side)!;
    const pre = { gate: 'HV', globe: 'HV', ball: 'HV', butterfly: 'HV', check: 'CK', strainer: 'ST', cv: o.fn ?? 'XV', sdv: 'SDV', fe: 'FE', blind: 'SB' }[kind];
    const num = o.loop ?? (kind === 'sdv' || kind === 'fe' ? nextLoop() : String(++hv));
    const it: LineItem = { id: `a${++n}`, kind, tag: `${pre}-${num}`, side, auto: true, ...(o.loop && { loop: o.loop }), ...(o.fail ? { fail: o.fail } : kind === 'sdv' ? { fail: 'FC' as const } : {}) };
    l.items.push(it); return it;
  };
  const add = (fn: string, lp: string, loc: Instrument['loc'], on: Instrument['on'], service: string, acts?: string) => { inst.push({ id: `i${++n}`, fn, loop: lp, loc, on, service, auto: true, ...(acts && { acts }) }); };
  const onEq = (e: Equipment) => ({ kind: 'eq' as const, id: e.id }), onLine = (l: Line) => ({ kind: 'line' as const, id: l.id });
  const isUtil = (l: Line) => fluid(l.fluid).utility;
  /** The line where a level valve belongs: past the pump, and past a tee to the product branch. */
  const controlled = (l: Line): Line => {
    let c = l;
    if (eq.get(c.to.eq)?.type === 'pump') c = outs(c.to.eq)[0] ?? c;
    if (eq.get(c.to.eq)?.type === 'tee') c = outs(c.to.eq).find(x => eq.get(x.to.eq)?.type === 'bl_out') ?? outs(c.to.eq)[0] ?? c;
    return c;
  };
  const cv = (l: Line, fn: string, lp: string, fail: 'FC' | 'FO') => { if (l.items.filter(i => i.side === 'from').at(-1)?.kind !== 'gate') item(l, 'gate', 'from'); const c = item(l, 'cv', 'from', { fn, loop: lp, fail }); item(l, 'gate', 'from'); return c.tag; };
  /** Utility inlet on the other side of the exchanger from line `l` */
  const utilityInto = (x: Equipment) => ins(x.id).find(isUtil);

  // Pumps: discharge check and block valves come first along the line, before any control valve
  for (const e of p.equipment.filter(x => x.type === 'pump')) {
    for (const s of ins(e.id)) { item(s, 'gate', 'to'); item(s, 'strainer', 'to'); }
    for (const d of outs(e.id)) { item(d, 'check', 'from'); item(d, 'gate', 'from'); add('PG', nextLoop(), 'local', onLine(d), `${e.service}, discharge pressure`); }
  }
  // Battery limits
  for (const e of p.equipment.filter(x => x.type === 'bl_in')) for (const l of outs(e.id)) {
    item(l, 'blind', 'from'); item(l, 'gate', 'from');
    if (!isUtil(l)) { item(l, 'sdv', 'from'); const t = nextLoop(); item(l, 'fe', 'from', { loop: t }); add('FT', t, 'field', onLine(l), `${e.service}, flow`); add('FI', t, 'dcs', onLine(l), `${e.service}, flow`); }
  }
  for (const e of p.equipment.filter(x => x.type === 'bl_out')) for (const l of ins(e.id)) {
    if (!isUtil(l)) { const t = nextLoop(); item(l, 'fe', 'to', { loop: t }); add('FT', t, 'field', onLine(l), `${e.service}, flow`); add('FQI', t, 'dcs', onLine(l), `${e.service}, flow and total`); item(l, 'sdv', 'to'); }
    item(l, 'gate', 'to'); item(l, 'blind', 'to');
  }
  for (const e of p.equipment) {
    const level = (l: Line, label: string) => {
      const t = nextLoop();
      add('LT', t, 'field', onEq(e), `${e.tag} ${label}`); add('LIC', t, 'dcs', onEq(e), `${e.tag} ${label}`, cv(controlled(l), 'LV', t, 'FC'));
    };
    const trip = (fn: string, service: string) => { const t = nextLoop(); add(fn, t, 'field', onEq(e), service); return t; };
    if (e.type === 'vessel_v' || e.type === 'vessel_h' || e.type === 'column' || e.type === 'reactor') {
      const liq = outs(e.id, e.type === 'column' ? 'btms' : e.type === 'reactor' ? 'out' : 'liq')[0], water = outs(e.id, 'water')[0];
      if (liq) level(liq, water ? 'oil level' : 'level');
      if (water) level(water, 'interface level');
      add('LG', nextLoop(), 'local', onEq(e), `${e.tag} level gauge`);
      const t = trip('LZT', `${e.tag} level, safety`); add('LZAHH', t, 'sis', onEq(e), `${e.tag} high-high level`); add('LZALL', t, 'sis', onEq(e), `${e.tag} low-low level`);
      const pt = nextLoop(); add('PT', pt, 'field', onEq(e), `${e.tag} pressure`);
      const gas = outs(e.id, 'gas')[0], ovhd = outs(e.id, 'ovhd')[0];
      const cond = ovhd && eq.get(ovhd.to.eq);
      const comp = gas && eq.get(gas.to.eq)?.type === 'compressor' ? eq.get(gas.to.eq) : undefined;
      if (gas && !comp) add('PIC', pt, 'dcs', onEq(e), `${e.tag} pressure`, cv(gas, 'PV', pt, 'FO'));
      else if (comp) add('PIC', pt, 'dcs', onEq(e), `${e.tag} pressure, compressor speed`, `SC-${comp.tag}`);
      else if (cond?.type === 'hx' && utilityInto(cond)) add('PIC', pt, 'dcs', onEq(e), `${e.tag} pressure`, cv(utilityInto(cond)!, 'PV', pt, 'FO'));
      else if (cond?.type === 'aircooler') add('PIC', pt, 'dcs', onEq(e), `${e.tag} pressure, fan speed`, `SC-${cond.tag}`);
      else add('PI', pt, 'dcs', onEq(e), `${e.tag} pressure`);
      const pz = trip('PZT', `${e.tag} pressure, safety`); add('PZAHH', pz, 'sis', onEq(e), `${e.tag} high-high pressure`);
    }
    if (isVessel(e.type)) add('PSV', nextLoop(), 'local', onEq(e), `${e.tag} overpressure protection`);
    if (e.type === 'column') {
      const rb = outs(e.id, 'rb_out')[0], x = rb && eq.get(rb.to.eq), u = x && utilityInto(x), t = nextLoop();
      add('TT', t, 'field', onEq(e), `${e.tag} control tray temperature`);
      if (u) add('TIC', t, 'dcs', onEq(e), `${e.tag} control tray temperature`, cv(u, 'TV', t, 'FC')); else add('TI', t, 'dcs', onEq(e), `${e.tag} tray temperature`);
      const rf = ins(e.id, 'reflux')[0];
      if (rf) { const f = nextLoop(); item(rf, 'fe', 'from', { loop: f }); add('FT', f, 'field', onLine(rf), 'Reflux flow'); add('FIC', f, 'dcs', onLine(rf), 'Reflux flow', cv(rf, 'FV', f, 'FO')); }
      const d = nextLoop(); add('PDT', d, 'field', onEq(e), `${e.tag} differential pressure`); add('PDI', d, 'dcs', onEq(e), `${e.tag} differential pressure`);
    }
    if (e.type === 'reactor') {
      const t = nextLoop(), j = ins(e.id, 'jin')[0]; add('TT', t, 'field', onEq(e), `${e.tag} temperature`);
      if (j) add('TIC', t, 'dcs', onEq(e), `${e.tag} temperature`, cv(j, 'TV', t, 'FO')); else add('TI', t, 'dcs', onEq(e), `${e.tag} temperature`);
      const tz = trip('TZT', `${e.tag} temperature, safety`); add('TZAHH', tz, 'sis', onEq(e), `${e.tag} high-high temperature`);
      for (const [i, port] of ['in1', 'in2'].entries()) for (const l of ins(e.id, port)) {
        const f = l.items.find(x => x.kind === 'fe')?.loop ?? nextLoop(); item(l, 'fe', 'from', { loop: f });
        if (!inst.some(x => x.fn === 'FT' && x.loop === f)) add('FT', f, 'field', onLine(l), `${e.tag} feed ${i + 1} flow`);
        add(i ? 'FFIC' : 'FIC', f, 'dcs', onLine(l), `${e.tag} feed ${i + 1} ${i ? 'ratio' : 'flow'}`, cv(l, 'FV', f, 'FC'));
      }
    }
    if (e.type === 'hx') {
      const u = utilityInto(e), po = outs(e.id).find(l => !isUtil(l)), t = nextLoop();
      if (po) {
        add('TT', t, 'field', onLine(po), `${e.tag} process outlet temperature`);
        if (u && !u.items.some(i => i.kind === 'cv') && !outs(e.id).some(l => l.to.port === 'rb_in') && !ins(e.id).some(l => l.from.port === 'ovhd'))
          add('TIC', t, 'dcs', onLine(po), `${e.tag} process outlet temperature`, cv(u, 'TV', t, /^(LS|HO)/.test(u.fluid) ? 'FC' : 'FO'));
        else add('TI', t, 'dcs', onLine(po), `${e.tag} process outlet temperature`);
      }
    }
    if (e.type === 'aircooler') for (const l of outs(e.id)) { const t = nextLoop(); add('TT', t, 'field', onLine(l), `${e.tag} outlet temperature`); add('TIC', t, 'dcs', onLine(l), `${e.tag} outlet temperature, fan speed`, `SC-${e.tag}`); add('VSHH', nextLoop(), 'field', onEq(e), `${e.tag} fan vibration`); }
    if (e.type === 'heater') {
      const l = outs(e.id, 'out')[0], fu = ins(e.id, 'fuel')[0], t = nextLoop();
      if (l) { add('TT', t, 'field', onLine(l), `${e.tag} outlet temperature`); if (fu) { item(fu, 'sdv', 'to'); add('TIC', t, 'dcs', onLine(l), `${e.tag} outlet temperature`, cv(fu, 'TV', t, 'FC')); } else add('TI', t, 'dcs', onLine(l), `${e.tag} outlet temperature`); const z = nextLoop(); add('TZT', z, 'field', onEq(e), `${e.tag} coil temperature, safety`); add('TZAHH', z, 'sis', onEq(e), `${e.tag} high-high coil temperature`); }
      add('BZA', nextLoop(), 'sis', onEq(e), `${e.tag} flame failure`);
    }
    if (e.type === 'compressor') {
      if (outs(e.id).length) add('PSV', nextLoop(), 'local', onEq(e), `${e.tag} discharge overpressure protection`);
      for (const l of ins(e.id)) { item(l, 'sdv', 'to'); item(l, 'strainer', 'to'); }
      for (const l of outs(e.id)) { item(l, 'check', 'from'); item(l, 'sdv', 'from'); }
      const s = trip('PZT', `${e.tag} suction pressure, safety`); add('PZALL', s, 'sis', onEq(e), `${e.tag} low-low suction pressure`);
      const d = trip('PZT', `${e.tag} discharge pressure, safety`); add('PZAHH', d, 'sis', onEq(e), `${e.tag} high-high discharge pressure`);
      const t = trip('TZT', `${e.tag} discharge temperature, safety`); add('TZAHH', t, 'sis', onEq(e), `${e.tag} high-high discharge temperature`);
      const v = trip('VT', `${e.tag} vibration`); add('VZAHH', v, 'sis', onEq(e), `${e.tag} high-high vibration`);
    }
    if (isTank(e.type)) {
      // Tanks that share a header each get their own shutdown valves
      for (const l of ins(e.id)) { if (eq.get(l.from.eq)?.type === 'tee') item(l, 'sdv', 'to'); item(l, 'gate', 'to'); }
      for (const l of outs(e.id)) { item(l, 'gate', 'from'); if (eq.get(l.to.eq)?.type === 'tee') item(l, 'sdv', 'from'); }
      const t = nextLoop(); add('LT', t, 'field', onEq(e), `${e.tag} level`); add('LI', t, 'dcs', onEq(e), `${e.tag} level`);
      const z = trip('LZT', `${e.tag} level, safety`); add('LZAHH', z, 'sis', onEq(e), `${e.tag} high-high level`); add('LZALL', z, 'sis', onEq(e), `${e.tag} low-low level`);
      if (!roofOf(e)) { add('PVRV', nextLoop(), 'local', onEq(e), `${e.tag} pressure / vacuum relief`); add('ERV', nextLoop(), 'local', onEq(e), `${e.tag} emergency venting`); }
      if (e.type === 'tank_h') { const s = nextLoop(); add('LST', s, 'field', onEq(e), `${e.tag} space between the walls`); add('LAH', s, 'dcs', onEq(e), `${e.tag} space between the walls, leak`); }
      else if (gradeOf(p, e.id) === 'jet') add('ZI', nextLoop(), 'local', onEq(e), `${e.tag} floating suction position`);
    }
    if (e.type === 'filter') {
      for (const l of ins(e.id)) item(l, 'gate', 'to');
      for (const l of outs(e.id)) item(l, 'gate', 'from');
      const t = nextLoop(); add('PDT', t, 'field', onEq(e), `${e.tag} differential pressure`); add('PDI', t, 'dcs', onEq(e), `${e.tag} differential pressure`);
      if (filterKind(e)) { for (const l of ins(e.id)) add('SP', nextLoop(), 'local', onLine(l), `${e.tag} inlet sample point`); for (const l of outs(e.id)) add('SP', nextLoop(), 'local', onLine(l), `${e.tag} outlet sample point`); }
      if (filterKind(e) === 2) { const w = trip('LZT', `${e.tag} water in the sump, safety`); add('LZAHH', w, 'sis', onEq(e), `${e.tag} high water in the sump`); for (const l of outs(e.id)) item(l, 'sdv', 'from'); }
    }
    if (isIsland(e.type)) {
      const load = e.type === 'load';
      for (const l of ins(e.id)) { item(l, 'gate', 'to'); item(l, 'sdv', 'to'); const f = nextLoop(); item(l, 'fe', 'to', { loop: f }); add('FT', f, 'field', onLine(l), `${e.tag} volume loaded`); add('FQI', f, 'dcs', onLine(l), `${e.tag} volume loaded, preset`); }
      for (const l of outs(e.id)) { item(l, 'gate', 'from'); item(l, 'check', 'from'); item(l, 'strainer', 'from'); item(l, 'sdv', 'from'); }
      const h = trip('HS', `${e.tag} deadman handle and emergency stop`); add('HZA', h, 'sis', onEq(e), `${e.tag} deadman released or emergency stop`);
      const g = trip('XZT', `${e.tag} earthing clamp`); add('XZA', g, 'sis', onEq(e), `${e.tag} earthing not proved`);
      if (load) { const o = trip('LZT', `${e.tag} tanker overfill sensor`); add('LZAHH', o, 'sis', onEq(e), `${e.tag} tanker compartment full`); }
    }
  }
  const q = { ...p, lines, instruments: inst };
  for (const n of exchangerNeeds(resolve(q))) add(n.fn, nextLoop(), 'local', onLine(n.line), `${n.hx.tag} ${n.side === 'sh' ? 'shell' : 'tube'} side, ${n.why}`);
  return { ...q, instruments: [...inst] };
}

export interface Trip { cause: Instrument; effects: string[] }
/** Shutdown causes and their proposed effects, for the cause and effect chart. */
export function trips(p: Project): Trip[] {
  const eq = new Map(p.equipment.map(e => [e.id, e]));
  const feedSdv = p.lines.filter(l => eq.get(l.from.eq)?.type === 'bl_in' && !fluid(l.fluid).utility).flatMap(l => l.items.filter(i => i.kind === 'sdv').map(i => ({ l, tag: `Close ${i.tag}` })));
  const heat = p.lines.filter(l => /^(LS|HOS|FG)$/.test(l.fluid)).flatMap(l => l.items.filter(i => i.kind === 'cv').map(i => `Close ${i.tag}`));
  const down = (id: string) => p.lines.filter(l => l.from.eq === id).map(l => eq.get(l.to.eq)!);
  const upstreamSdv = (id: string): string[] => {
    const seen = new Set<string>(), q = [id], hit: string[] = [];
    while (q.length) { const c = q.shift()!; if (seen.has(c)) continue; seen.add(c); for (const l of p.lines.filter(x => x.to.eq === c && !fluid(x.fluid).utility)) { const s = feedSdv.find(f => f.l === l); if (s) hit.push(s.tag); else q.push(l.from.eq); } }
    return hit;
  };
  return p.instruments.filter(i => i.loc === 'sis').map(c => {
    const e = eq.get(c.on.id); const ef: string[] = [];
    if (!e) return { cause: c, effects: ef };
    const near = (d: 'to' | 'from') => p.lines.filter(l => l[d].eq === e.id).flatMap(l => l.items.filter(i => i.kind === 'sdv' && i.side === d).map(i => `Close ${i.tag}`));
    if (c.fn === 'LZAHH') { const own = isTank(e.type) || e.type === 'load' ? near('to') : e.type === 'filter' ? near('from') : []; ef.push(...(own.length ? own : upstreamSdv(e.id))); down(e.id).filter(x => x.type === 'compressor').forEach(x => ef.push(`Stop ${x.tag}`)); }
    else if (c.fn === 'LZALL') {
      if (isTank(e.type)) ef.push(...near('from'));
      down(e.id).filter(x => x.type === 'pump').forEach(x => ef.push(`Stop ${x.tag}${x.spared ? 'A/B' : ''}`));
      if (e.type === 'column') ef.push(...heat.filter(h => p.lines.some(l => l.items.some(i => h.endsWith(i.tag)) && down(e.id).some(x => x.id === l.to.eq))));
      p.lines.filter(l => l.from.eq === e.id && eq.get(l.to.eq)?.type !== 'pump').flatMap(l => l.items.filter(i => i.kind === 'cv' && i.tag.startsWith('LV'))).forEach(i => ef.push(`Close ${i.tag}`));
    } else if (c.fn === 'PZAHH' && e.type !== 'compressor') ef.push(...upstreamSdv(e.id), ...(e.type === 'column' ? heat : []));
    else if (c.fn === 'TZAHH' && e.type === 'reactor') ef.push(...upstreamSdv(e.id));
    else if (e.type === 'heater') ef.push(...p.lines.filter(l => l.to.eq === e.id && l.to.port === 'fuel').flatMap(l => l.items.filter(i => i.kind === 'sdv').map(i => `Close ${i.tag}`)));
    else if (c.fn === 'HZA' || c.fn === 'XZA') ef.push(...near('to'), ...near('from'), ...p.lines.filter(l => l.from.eq === e.id && eq.get(l.to.eq)?.type === 'pump').map(l => `Stop ${eq.get(l.to.eq)!.tag}${eq.get(l.to.eq)!.spared ? 'A/B' : ''}`));
    if (e.type === 'compressor') ef.push(`Stop ${e.tag}`, ...p.lines.filter(l => l.from.eq === e.id || l.to.eq === e.id).flatMap(l => l.items.filter(i => i.kind === 'sdv').map(i => `Close ${i.tag}`)));
    return { cause: c, effects: [...new Set(ef)] };
  });
}
export const instTag = (i: Instrument) => `${i.fn}-${i.loop}`;
