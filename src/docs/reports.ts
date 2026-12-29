/** Narrative documents, datasheets, requisitions and worksheets. */
import type { Project } from '../core/types';
import { isIsland, isNode, isTank } from '../core/types';
import { resolve, rhoOf, type REq } from '../core/resolve';
import { CATALOG, filterKind, isVessel, typeName } from '../core/catalog';
import { fluid, npsLabel, plateMat } from '../core/data';
import { sig as f } from '../core/calc';
import { instTag, trips } from '../core/rules';
import { balances } from '../core/checks';
import { mto } from '../core/piping';
import { relief } from '../core/relief';
import { pumpHydraulics } from '../core/hydraulics';
import { controlValves } from '../core/cv';
import { streamRows } from '../drawings/pfd';
import { h, para, ul, table, kv, note, type Block, type Doc } from './doc';
import { CATEGORIES, docNumber, docItem, pidKey } from './register';
import * as L from './lists';
import * as FP from './fire';
import { hacSchedule } from './hac';
import { hac } from '../core/hac';
import { fire } from '../core/fire';
import { spec } from './specs';
import * as AV from './avia';
import * as SITE from './site';
import * as OPS from './ops';
import { auxiliaries, aviaTankFacts, hydrant, hydrantItems } from '../core/avia';
import { reviewRecord, rulesDoc, tankFarmDoc } from './tanks';
import { roofFacts, roofOf, tankNozzles } from '../core/tankfarm';
import { rule } from '../core/ruleset';
import { phaseLabel } from '../core/review';

const n0 = (x: number) => Math.round(x).toLocaleString('en-US');

export function basisOfDesign(p: Project): Doc {
  const b = p.basis, r = resolve(p), feeds = r.lines.filter(l => r.eq.get(l.from.eq)?.type === 'bl_in' && !fluid(l.fluid).utility), prods = r.lines.filter(l => r.eq.get(l.to.eq)?.type === 'bl_out' && !fluid(l.fluid).utility);
  const st = (ls: typeof feeds, inc: boolean) => ls.map(l => [inc ? l.fromEq.service : l.toEq.service, l.no, n0(l.stream.flow), l.stream.t, f(l.stream.p), l.stream.phase]);
  return { key: 'BOD', title: 'Basis of design', blocks: [
    h('1 Project'), kv([['Project', `${p.number}, ${p.name}`], ['Client', p.client], ['Contractor', p.contractor], ['Location', p.location], ['Industry', p.industry], ['Unit', p.unit], ['Phase', phaseLabel(p.phase)]]), para(p.description),
    h('2 Capacity and products'), table(['Feed', 'Stream', 'kg/h', 'degC', 'barg', 'Phase'], st(feeds, true)), table(['Product / effluent', 'Stream', 'kg/h', 'degC', 'barg', 'Phase'], st(prods, false)),
    h('3 Site data'), kv([['Environment', b.site], ['Minimum ambient', `${b.ambientMin} degC`], ['Maximum ambient', `${b.ambientMax} degC`], ['Air-cooler design temperature', `${b.ambientDesign} degC`], ['Basic wind speed', `${b.windSpeed} m/s`], ['Seismic', b.seismic], ['Allowable soil bearing', `${b.soilBearing} kPa`]]),
    h('4 Design criteria'), kv([['Design life', `${b.designLife} years`], ['Design pressure', 'Operating + 10 % or + 1.8 bar, whichever is greater; 3.5 barg minimum'], ['Design temperature', 'Operating + 28 degC, 65 degC minimum'], ['Corrosion allowance', `${b.corrosionAllowance} mm carbon steel, 0 mm stainless steel`], ['Pump rated flow', '110 % of normal'], ['Exchanger area margin', '10 %'], ['Pump sparing', 'Two at 100 % where shown as A/B'], ['Utility design margin', '20 %']]),
    h('5 Codes and standards'), kv([['Pressure vessels', b.codes.vessels], ['Piping', b.codes.piping], ['Tanks', b.codes.tanks], ['Pumps', b.codes.pumps], ['Exchangers', b.codes.exchangers], ['Relief systems', b.codes.relief], ['Electrical', b.codes.electrical], ['Instrument identification', 'ISA-5.1'], ['Fire protection', 'NFPA 10, 11, 13, 15, 20, 22, 24, 30, 72; API RP 2030 and 2218']]),
    h('6 Utilities'), kv([['Fire water', `${n0(fire(p).govern.flow)} L/min at ${f(fire(p).station.pumps.p)} barg from two tanks, ${n0(fire(p).station.work)} m3 for ${fire(p).cfg.hours} h`], ['Power', `${b.voltageMV} V / ${b.voltageLV} V, 3 phase, ${b.frequency} Hz`], ...[...new Set(r.lines.filter(l => fluid(l.fluid).utility && l.fromEq.type === 'bl_in').map(l => l.fluid))].map(c => { const l = r.lines.find(q => q.fluid === c)!; return [fluid(c).name, `${f(l.stream.p)} barg, ${l.stream.t} degC`] as [string, string]; })]),
    h('7 Hazardous areas'), para(hac(p).sources.length ? `Classified in zones to IEC 60079-10-1. Electrical equipment in a zone suits gas group ${hac(p).group} and temperature class ${hac(p).tclass}.` : 'The unit handles no material that needs hazardous area classification.'),
    h('8 Open points'), ul('Confirm feed composition range, turndown and future capacity.', 'Confirm site seismic, soil, wind and rainfall data.', 'Confirm utility battery-limit conditions, including minimum and maximum values.', 'Confirm emission, effluent and noise limits with the authorities.', 'Replace the stream table with a validated process simulation.'),
  ] };
}

export function processDescription(p: Project): Doc {
  const r = resolve(p), out: Block[] = [h('1 Overview'), para(p.description), h('2 Equipment and control')];
  for (const e of L.majors(p)) {
    const i = r.lines.filter(l => l.to.eq === e.id), o = r.lines.filter(l => l.from.eq === e.id), s: string[] = [];
    const nm = (x: { tag: string; type: string; service: string }) => x.type.startsWith('bl') ? x.service.toLowerCase() : x.tag;
    s.push(`${e.fullTag} (${e.service.toLowerCase()}) receives ${i.map(l => `stream ${l.no} from ${nm(l.fromEq)}`).join(', ') || 'no connected stream'} and sends ${o.map(l => `stream ${l.no} to ${nm(l.toEq)}`).join(', ') || 'no connected stream'}.`);
    s.push(`${typeName(e)}: ${e.summary.map(q => `${q[0].toLowerCase()} ${q[1]}`).join(', ')}.`);
    if (e.spared) s.push('Two identical units are installed, one running and one on standby.');
    out.push(h(e.fullTag, 2), para(s.join(' ')));
    const c = p.instruments.filter(q => q.acts && (q.on.id === e.id || (o.some(l => l.id === q.on.id)))).map(q => `${instTag(q)} controls ${q.service.replace(/^\S+-\d+ /, '')} by acting on ${q.acts}.`);
    const t = trips(p).filter(q => q.cause.on.id === e.id && q.effects.length).map(q => `${instTag(q.cause)} (${q.cause.service.replace(/^\S+-\d+ /, '')}): ${q.effects.join(', ')}.`);
    if (c.length || t.length) out.push(ul(...new Set([...c, ...t])));
  }
  out.push(note('Written from the model connections and loops. Start-up, shutdown and emergency operation are in the operating documents.'));
  return { key: 'PDESC', title: 'Process description and control narrative', blocks: out };
}

export function heatMassBalance(p: Project): Doc {
  const { head, rows } = streamRows(p), out: Block[] = []; const n = head.length - 2, step = 9;
  for (let i = 0; i < n; i += step) out.push(table([head[0], 'Unit', ...head.slice(2 + i, 2 + i + step)], rows.map(r => [r[0], r[1], ...r.slice(2 + i, 2 + i + step)]), n > step ? `Streams ${head[2 + i]} to ${head[Math.min(n + 1, 1 + i + step)]}` : 'Streams'));
  out.push(table(['Equipment', 'In kg/h', 'Out kg/h', 'Difference kg/h', 'Result'], balances(p).filter(b => b.in || b.out).map(b => [b.tag, n0(b.in), n0(b.out), f(b.diff), b.free ? b.free : b.ok ? (b.reactive ? 'Closed (total mass)' : 'Closed') : 'NOT CLOSED']), 'Mass balance check, 0.5 % tolerance'));
  out.push(note('Stream values are inputs, entered by hand or imported from a simulator. This app checks the mass balance; it does not simulate phase equilibrium or enthalpy.'));
  return { key: 'HMB', title: 'Heat and mass balance', landscape: true, blocks: out };
}
export const calculations = (p: Project): Doc => ({ key: 'CALC', title: 'Sizing calculations', blocks: [...resolve(p).calcs, ...pumpHydraulics(p).map(h => h.calc), ...controlValves(p).map(v => v.calc), ...relief(p).calcs].flatMap(c => [h(`${c.subject}: ${c.title}`, 2), para(`Method: ${c.ref}`), table(['Quantity', 'Value', 'Unit', 'Remark'], c.rows.map(r => [r.label, r.value, r.unit ?? '', r.note ?? ''])), para(`Result: ${c.result}`), ...(c.warn ? [note(c.warn)] : [])]) });

export function datasheet(p: Project, tag: string): Doc | null {
  const r = resolve(p), e = r.equipment.find(x => x.tag === tag && !isNode(x.type)); if (!e) return null;
  const d = e.dims, i = r.lines.filter(l => l.to.eq === e.id), o = r.lines.filter(l => l.from.eq === e.id), all = [...i, ...o], b = p.basis, V = 'Vendor to state';
  const blocks: Block[] = [kv([['Tag', e.fullTag], ['Service', e.service], ['Type', typeName(e)], ['Number required', e.spared ? '2 (one running, one standby)' : e.type === 'hx' && d.shells > 1 ? `1 item, ${d.shells} shells` : '1'], ['P&ID', docNumber(p, pidKey(e.tag))], ['Location', `${p.location}; E ${e.e}, N ${e.n}, EL +${e.el}`]], 'General')];
  blocks.push(table(['Process data', 'Unit', ...all.map(l => `${l.to.eq === e.id ? 'In' : 'Out'}: ${CATALOG[e.type].ports.find(q => q.id === (l.to.eq === e.id ? l.to.port : l.from.port))?.label ?? ''}`)], [
    ['Stream', '', ...all.map(l => l.no)], ['Fluid', '', ...all.map(l => fluid(l.fluid).name)], ['Flow', 'kg/h', ...all.map(l => n0(l.stream.flow))], ['Temperature', 'degC', ...all.map(l => l.stream.t)], ['Pressure', 'barg', ...all.map(l => f(l.stream.p))], ['Density', 'kg/m3', ...all.map(l => f(rhoOf(l.stream)))], ['Viscosity', 'cP', ...all.map(l => l.stream.mu)],
  ], 'Process data'));
  const des: [string, string][] = e.sides ? e.sides.flatMap(s => [[`${s.name} design`, `${f(s.dp)} barg / ${s.dt} degC`]] as [string, string][]) : [['Design pressure', isTank(e.type) ? roofOf(e) ? 'Atmospheric, vented to air' : 'Atmospheric, +20 / -5 mbar(g)' : `${f(e.dp)} barg`], ['Design temperature', `${e.dt} / ${Math.min(b.ambientMin, 0)} degC (max / min)`]];
  const mech: [string, string][] = [], hy = e.type === 'pump' ? pumpHydraulics(p).find(q => q.pump.id === e.id) : undefined;
  if (isVessel(e.type)) mech.push(['Inside diameter', `${n0(d.D * 1000)} mm`], ['Tangent to tangent', `${n0(d.L * 1000)} mm`], ['Orientation', e.type === 'vessel_h' ? 'Horizontal, two saddles' : e.type === 'reactor' || e.type === 'filter' ? 'Vertical, on lugs or legs' : 'Vertical, skirt'], ['Heads', '2:1 semi-ellipsoidal'], ['Shell / head thickness', `${d.t} mm (preliminary)`], ['Joint efficiency', '0.85, spot radiography'], ['Shell and head material', `${plateMat(e.material)}${/clad/.test(e.material) ? ' with 3 mm 316L clad' : ''}`], ['Total volume', `${f(d.vol)} m3`]);
  if (e.type === 'column') mech.push(['Trays', `${d.trays}, valve type, 600 mm spacing or as calculated`], ['Tray material', '410S or 316L']);
  if (e.type === 'reactor') mech.push(['Agitator', `${e.motor} kW, ${f(e.absorbed)} kW absorbed`], ['Jacket', `Plain or half-pipe, design ${f(d.jp ?? e.dp)} barg; check the inner shell for this as external pressure`], ['Shaft seal', 'Double mechanical seal']);
  if (e.type === 'vessel_v' || (e.type === 'vessel_h' && o.some(l => l.from.port === 'gas'))) mech.push(['Demister', 'Wire mesh, 150 mm, 316L']);
  if (e.type === 'tank') mech.push(['Diameter x height', `${f(d.D)} x ${f(d.H)} m`], ['Gross volume', `${f(d.vol)} m3`], ['Working volume', `${f(d.work)} m3, ${f(d.hmin)} to ${f(d.hmax)} m level`], ['Bottom course', `${d.t} mm (preliminary)`], ...roofFacts(e), ...(d.mixers ? [['Mixers', `${d.mixers} side-entry, ${f(e.motor)} kW each`] as [string, string]] : []), ['Material', e.material], ...aviaTankFacts(p, e));
  if (e.type === 'tank_h') mech.push(['Diameter x length', `${f(d.D)} x ${f(d.L)} m`], ['Gross volume', `${f(d.vol)} m3`], ['Working volume', `${f(d.work)} m3`], ['Construction', 'Double wall, shop-built, EN 12285-2 or UL 142'], ['Inner / outer shell', `${d.t} / 4 mm (maker confirms)`], ['Leak detection', 'Space between the walls, alarm at the control room'], ['Supports', `Two saddles, ${f(d.h0)} m high, sloped 1:100 to the sump`], ['Openings', 'Manway NPS 24, dip hatch, vent, overfill sensor, sump drain'], ['Material', e.material], ...aviaTankFacts(p, e));
  if (filterKind(e)) mech.push(['Standard', filterKind(e) === 2 ? 'EI 1581, vessel to EI 1596' : 'EI 1590, vessel to EI 1596'], [filterKind(e) === 2 ? 'Coalescer / separator elements' : 'Elements', d.sep ? `${d.elements} / ${d.sep}` : String(d.elements)], ['Flow per metre of element', `${f(d.rate)} m3/h (${e.params.rate === undefined ? 'assumed' : 'input'})`], ['Clean pressure drop', '0.15 bar at rated flow (assumed)'], ['Change elements', 'At 1 bar at full flow, or after three years (confirm with the operator)'], ['Inside of the vessel', 'White epoxy lining to EI 1541, or stainless steel'], ['Fittings', `Differential pressure gauge, air eliminator, relief valve, sample points before and after${filterKind(e) === 2 ? ', sump with drain, sight glass and water probe' : ', sump drain'}`], ['Cover', 'Swing bolts and davit, element change without hot work'], ...(d.relax ? [['Relaxation chamber', `${f(d.relax)} m3 after the outlet`] as [string, string]] : []));
  if (isIsland(e.type)) mech.push(['Bays', String(d.bays)], ['Hoses or arms per bay', String(d.hoses)], ['Flow per bay', `${f(d.q / d.bays * 1000 / 60)} L/min`], ['Coupling', e.type === 'load' ? 'Selective dry-break coupler for the grade, bottom loading' : 'Dry-break coupling for the grade, hose with swivel'], ['Meter', e.type === 'load' ? 'Positive displacement or turbine, with preset and temperature correction' : 'At the unloading pump'], ['Interlocks', `Deadman handle, earthing clamp${e.type === 'load' ? ', tanker overfill sensor' : ''}, emergency stop`], ['Canopy', `${f(d.L)} x ${f(d.W)} m, 5.2 m clear`], ['Paving', 'Sealed concrete, falls to a gully with an interceptor; holds one tanker compartment']);
  if (e.type === 'pump') mech.push(['Rated flow', `${f(d.q)} m3/h`], ['Differential head', `${f(d.head)} m`], ['Differential pressure', `${f(d.dpb)} bar`], ['Shaft power', `${f(e.absorbed)} kW at ${e.params.eff ?? 65} % efficiency (assumed)`], ['Motor', `${e.motor} kW, ${e.motor >= 200 ? b.voltageMV : b.voltageLV} V, ${b.frequency} Hz`], ['Type', 'Horizontal centrifugal, API 610 OH2 (confirm)'], ['Speed', V], ['NPSH available', hy ? `${f(hy.npsha)} m` : V], ['NPSH required', `${e.params.npshr ?? 3} m or less (${e.params.npshr === undefined ? 'assumed' : 'input'})`], ['Seal', 'API 682, arrangement and plan to be selected'], ['Casing / impeller', /316/.test(e.material) ? 'CF3M / CF3M (A-8)' : 'WCB / CA6NM (S-6)']);
  if (e.type === 'compressor') mech.push(['Actual suction flow', `${f(d.q)} m3/h`], ['Pressure ratio', f(d.ratio)], ['Isentropic head', `${f(d.head)} kJ/kg`], ['Shaft power', `${f(e.absorbed)} kW`], ['Driver', `${n0(e.motor)} kW electric motor, ${b.voltageMV} V`], ['Type', 'Reciprocating or centrifugal, vendor to propose'], ['Seal system', 'Dry gas seals or packing with vent recovery'], ['Standard', 'API 617 or API 618']);
  if (e.type === 'hx') mech.push(['Duty', `${n0(e.params.duty ?? 1000)} kW`], ['LMTD x F', `${f(d.lm)} x ${e.params.F ?? 0.9} K`], ['Overall U', `${e.params.U ?? 500} W/m2.K (assumed)`], ['Area', `${f(d.area)} m2 incl. 10 % margin`], ['Shell inside diameter', `${n0(d.D * 1000)} mm`], ['Tubes', `${n0(d.tubes)} per shell, 19.05 mm OD x ${e.params.Lt ?? 6.1} m`], ['TEMA type', 'AES or BEM, vendor to propose'], ['Fouling', 'To project criteria'], ['Allowable pressure drop', '0.5 bar liquid, 0.1 bar low-pressure vapour'], ['Material', e.material]);
  if (e.type === 'aircooler') mech.push(['Duty', `${n0(e.params.duty ?? 1000)} kW`], ['Bare-tube area', `${f(d.area)} m2`], ['Bay size', `${f(d.L)} x ${f(d.W)} m`], ['Fans', `${d.fans} at ${e.motor} kW, one with variable speed as a minimum`], ['Design air temperature', `${b.ambientDesign} degC`], ['Standard', 'API 661']);
  if (e.type === 'heater') mech.push(['Absorbed duty', `${n0(e.params.duty ?? 5000)} kW`], ['Fired duty', `${n0(d.fired)} kW`], ['Radiant area', `${f(d.area)} m2`], ['Burners', 'Low NOx, vendor to propose'], ['Standard', 'API 560']);
  blocks.push(kv([...des, ['Corrosion allowance', /316/.test(e.material) && !/clad/.test(e.material) ? '0 mm' : `${b.corrosionAllowance} mm`], ['Insulation', all.some(l => l.insulation === 'H') ? 'Heat conservation' : 'None'], ...mech], 'Design and construction'));
  const psv = relief(p).devices.find(q => q.eqId === e.id && q.fn === 'PSV');
  if (e.type === 'tank') blocks.push(table(['Mark', 'Qty', 'NPS', 'Rating', 'Service', 'Height m', 'From north deg', 'Remark'], tankNozzles(p, e).map(q => [q.mark, q.qty, q.nps, q.rating, q.service, q.el === null ? 'Roof' : f(q.el), q.deg, q.note ?? '']), 'Nozzle schedule'));
  else if (all.length) { const instN = isVessel(e.type) ? [['PSV', String(psv?.count ?? 1), psv?.size.split(' x ')[0] ?? 'By sizing', '', psv ? `Relief valve ${psv.tag}` : 'Relief valve'], ...(filterKind(e) ? [['A1', '1', '1', '', 'Air eliminator'], ['S1, S2', '2', '1/2', '', 'Sample points'], ['DP1', '1', '1/2', '', 'Differential pressure gauge']] : [['L1 to L4', '4', '2', '', 'Level instruments']]), ['P1, T1', '2', '2 / 1-1/2', '', 'Pressure, thermowell'], ['M1', '1', d.D >= 1 ? '24' : '18', '', 'Manway'], ['V1, D1', '2', '2', '', 'Vent, drain']] : [];
    blocks.push(table(['Mark', 'Qty', 'NPS', 'Rating', 'Service'], [...all.map((l, k) => [`N${k + 1}`, e.type === 'pump' && e.spared ? '1 each' : '1', npsLabel(l.to.eq === e.id ? l.ends.to : l.ends.from), `Class ${l.rating} RF`, `${CATALOG[e.type].ports.find(q => q.id === (l.to.eq === e.id ? l.to.port : l.from.port))?.label}, line ${l.tag}`]), ...instN], 'Nozzle schedule')); }
  if (e.massEmpty) blocks.push(table(['Weight', 'kg'], [['Empty', n0(e.massEmpty)], ['Operating', n0(e.massOp)], ['Hydrotest', n0(e.massTest)]], 'Estimated weights'));
  const c = r.calcs.filter(q => q.subject === e.tag && q.warn); if (c.length) blocks.push(note(c.map(q => q.warn).join(' ')));
  blocks.push(note('Preliminary. Items marked assumed, confirm or vendor to state are open and must be closed before purchase.'));
  return { key: `DS:${tag}`, title: `Datasheet, ${e.fullTag} ${e.service}`, blocks };
}

const catItems = (p: Project, id: string): REq[] => { const c = CATEGORIES.find(q => q.id === id)!; return L.majors(p).filter(e => c.types.includes(e.type)); };
const lead: Record<string, string> = { FIL: '20 to 32', LDG: '18 to 28', HYS: '24 to 40', VES: '30 to 44', TNK: '26 to 40', HX: '30 to 42', PMP: '28 to 40', CMP: '52 to 70', PIP: '12 to 20', VLV: '20 to 32', INS: '24 to 36', FIR: '26 to 40' };
export function requisition(p: Project, id: string): Doc | null {
  const c = CATEGORIES.find(q => q.id === id); if (!c) return null; const extra = new Set(Object.values(p.iso ?? {}).flatMap(q => q.extra?.map(x => x.item) ?? [])), eq = catItems(p, id), r = resolve(p), blocks: Block[] = [];
  blocks.push(kv([['Requisition', docNumber(p, `MR:${id}`)], ['Description', c.name], ['Project', `${p.number}, ${p.name}`], ['Client', p.client], ['Issued for', p.phase.startsWith('EPC') ? 'Enquiry' : 'Budget enquiry'], ['Delivery point', `${p.location} (confirm Incoterm)`]]), h('1 Scope of supply'));
  if (eq.length) blocks.push(table(['Item', 'Tag', 'Description', 'Qty', 'Size / rating', 'Material', 'Datasheet'], eq.map((e, i) => [i + 1, e.fullTag, e.service, e.spared ? 2 : 1, e.summary.map(s => s[1]).join(', '), e.material, docNumber(p, `DS:${e.tag}`)])));
  else if (id === 'PIP') blocks.push(table(['Item', 'Material', 'Description', 'Size', 'Class', 'Net qty', `Order qty (+${f(rule(p, 'bom.margin'))} %)`, 'Unit'], mto(p).filter(m => /^(Pipe|Elbow|Tee|Weldolet|Sockolet|Reducer|Nipple|Flange|Gasket|Stud)/.test(m.item) || extra.has(m.item)).map((m, i) => [i + 1, m.item, m.desc, m.size, m.cls, m.qty, Math.ceil(m.qty * (1 + rule(p, 'bom.margin') / 100)), m.unit])));
  else if (id === 'VLV') { const g = new Map<string, (string | number)[]>(); for (const l of r.lines) for (const i of l.items.filter(q => ['gate', 'globe', 'ball', 'butterfly', 'check', 'strainer', 'blind'].includes(q.kind))) { const k = `${i.kind}|${l.size}|${l.clsCode}`, o = g.get(k); if (o) o[4] = Number(o[4]) + 1; else g.set(k, [0, { gate: 'Gate valve', globe: 'Globe valve', ball: 'Ball valve', butterfly: 'Butterfly valve', check: 'Check valve', strainer: 'Strainer', blind: 'Spectacle blind' }[i.kind as 'gate'], `NPS ${npsLabel(l.size)}`, `${l.clsCode}, Class ${l.rating} RF`, 1]); } blocks.push(table(['Item', 'Description', 'Size', 'Class', 'Qty'], [...g.values()].sort((a, b) => String(a[1]).localeCompare(String(b[1]))).map((v, i) => [i + 1, ...v.slice(1)]))); }
  else if (id === 'FIR') blocks.push(...FP.fireItems(p));
  else if (id === 'HYS') { const x = hydrant(p); blocks.push(table(['Item', 'Tag', 'Description', 'Size', 'Qty', 'Unit', 'Requirement'], [...(x ? hydrantItems(p, x) : []).map(q => [q.tag, q.item, q.size, q.qty, q.unit, q.spec]), ...auxiliaries(p).filter(q => q.group !== 'Hydrant system' && q.group !== 'Site').map(q => [q.tag, q.what, q.size, q.qty, 'ea', q.spec])].map((r, i) => [i + 1, ...r]))); }
  else blocks.push(...L.instrumentSheets(p).blocks.filter(b => b.t === 'table'));
  const isBulk = id === 'PIP' || id === 'VLV';
  blocks.push(ul(...(isBulk ? ['Materials as listed, marked with size, class, heat number and item code.', 'Material certificates to EN 10204 type 3.1.'] : ['Complete equipment as listed, with internals, supports, lifting points, nameplate and earthing lugs.', 'Special tools for installation and maintenance.', 'Spare parts for commissioning, and a priced list for two years of operation.', 'Shop inspection, testing, painting, preservation and packing.'])),
    h('2 Not included'), ul('Foundations and anchor bolts', 'Interconnecting piping and wiring beyond the equipment limits', 'Site unloading and erection', 'Fluids and first fills, unless stated'),
    h('3 Attached documents'), table(['Document', 'Number', 'Rev'], [docItem(p, c.spec), docItem(p, 'SPEC-COAT'), docItem(p, 'BOD'), ...eq.map(e => docItem(p, `DS:${e.tag}`)), ...(id === 'HYS' ? ['AHB', 'AHL', 'AHP', 'AHT', 'AVD', 'AVA'].map(k => docItem(p, k)) : []), ...(id === 'FIR' ? ['FPB', 'FPD', 'FPL', 'FWP', 'FWR', 'FFP', 'FGL', 'FGC'].map(k => docItem(p, k)) : [])].filter(x => !!x).map(x => [x!.title, x!.number, x!.control.rev])),
    h('4 Documents from the vendor'), table(['Code', 'Document', 'With bid', 'For approval', 'Final'], [['A01', 'Completed datasheets', 'Yes', '3 weeks', 'With shipment'], ['A02', 'General arrangement and loads', 'Typical', '4 weeks', 'With shipment'], ['A03', isBulk ? 'Material certificates' : 'Design calculations', '-', isBulk ? '-' : '6 weeks', 'With shipment'], ['A04', 'Inspection and test plan', 'Typical', '4 weeks', 'With shipment'], ['A05', 'Manufacturing schedule, updated monthly', 'Yes', '2 weeks', '-'], ['A06', 'Exceptions and deviations list', 'Yes', '-', '-'], ['A07', 'Manufacturing data book', '-', '-', '2 weeks after shipment'], ['A08', 'Operating and maintenance manual, spare parts list', '-', '-', 'With shipment']]), note('Weeks count from the purchase order date.'),
    h('5 Inspection'), ul('Pre-inspection meeting before fabrication starts.', 'Purchaser or third-party witness at the points marked in the approved inspection and test plan.', 'No shipment without a signed release note.'),
    h('6 Bid requirements'), ul('Quote each item separately, with weights and shipping dimensions.', 'State the delivery time ex works in weeks. Planning allowance for this category: ' + lead[id] + ' weeks; confirm against the current market.', 'List every exception to the specification. Silence means full compliance.', 'State bid validity, warranty and payment terms.'));
  return { key: `MR:${id}`, title: `Material requisition, ${c.name}`, blocks };
}
export function bidEvaluation(p: Project, id: string): Doc | null {
  const c = CATEGORIES.find(q => q.id === id); if (!c) return null; const eq = catItems(p, id);
  const rows: [string, string][] = [...eq.flatMap(e => e.summary.map(s => [`${e.fullTag}, ${s[0].toLowerCase()}`, s[1]] as [string, string])), ...eq.map(e => [`${e.fullTag}, material`, e.material] as [string, string]), ...(id === 'HYS' && hydrant(p) ? hydrantItems(p, hydrant(p)!).map(q => [q.item, `${q.qty} ${q.unit}${q.size ? `, ${q.size}` : ''}`] as [string, string]) : []), ...(id === 'FIR' ? FP.fireEquipment(p).map(q => [`${q.item}${q.tag ? `, ${q.tag}` : ''}`, `${q.qty} x ${q.size}`] as [string, string]) : []), ['Applicable codes', 'As specification'], ['Inspection and testing', 'As specification'], ['Exceptions', 'None'], ['Documents and schedule', 'As requisition Section 4'], ['Spare parts', 'Commissioning included'], ['References in similar service', 'Two in the last five years'], ['Delivery, weeks ex works', lead[id]]];
  return { key: `TBE:${id}`, title: `Technical bid evaluation, ${c.name}`, landscape: true, blocks: [kv([['Requisition', docNumber(p, `MR:${id}`)], ['Project', `${p.number}, ${p.name}`]]), table(['Requirement', 'Specified', 'Bidder 1', 'Bidder 2', 'Bidder 3', 'Clarification needed'], rows.map(r => [r[0], r[1], '', '', '', ''])), table(['Result', 'Bidder 1', 'Bidder 2', 'Bidder 3'], [['Technically acceptable (yes / no / conditional)', '', '', ''], ['Conditions', '', '', ''], ['Cost adjustment for technical differences', '', '', '']]), note('Fill in from the bids received. Bidder columns are left blank on purpose.')] };
}

export function hazop(p: Project): Doc {
  const r = resolve(p), blocks: Block[] = [para('First-pass worksheet. Causes and safeguards are drawn from the model; the HAZOP team completes the consequences, risk ranking and actions in the workshop.')];
  for (const e of L.majors(p)) {
    const i = r.lines.filter(l => l.to.eq === e.id), o = r.lines.filter(l => l.from.eq === e.id), ins = p.instruments.filter(q => q.on.id === e.id || [...i, ...o].some(l => l.id === q.on.id));
    const sg = (re: RegExp) => ins.filter(q => re.test(q.fn)).map(instTag).join(', ') || 'None in model', cv = (ls: typeof i) => ls.flatMap(l => l.items.filter(q => q.kind === 'cv' || q.kind === 'sdv').map(q => q.tag)), up = i.map(l => l.fromEq.tag).join(', ') || '-', dn = o.map(l => l.toEq.tag).join(', ') || '-';
    const list = (a: string[], s: string) => a.length ? `${a.join(', ')} ${s}` : '', join = (...a: string[]) => a.filter(Boolean).join('; ') || 'To be identified', rows: string[][] = [];
    const add = (d: string, c: string, q: string, s: string) => rows.push([d, c[0].toUpperCase() + c.slice(1), q, s, '', '']);
    add('No / less flow', join(list(cv(i), 'closes'), `upstream upset at ${up}`, i.some(l => l.items.some(q => q.kind === 'strainer')) ? 'strainer blocked' : ''), e.type === 'pump' ? 'Loss of suction, cavitation, seal damage' : `Loss of feed to ${dn}`, sg(/^F|^P(G|T|DT)/));
    add('More flow', join(list(cv(i), 'fails open')), `Overload of ${e.tag} and downstream`, sg(/^F|^LZ/));
    if (e.type === 'pump' || e.type === 'compressor') add('Reverse flow', 'Trip with discharge pressure present; standby unit check valve passing', 'Reverse rotation, overpressure of suction side', o.flatMap(l => l.items.filter(q => q.kind === 'check').map(q => q.tag)).join(', ') || 'None in model');
    if (isVessel(e.type) || isTank(e.type) || e.type === 'compressor') add('More pressure', join('Blocked outlet', isVessel(e.type) ? 'external fire' : '', list(cv(o), 'closes')), 'Overpressure, loss of containment', sg(/^P(SV|Z|IC|VRV)/));
    if (isVessel(e.type) || isTank(e.type)) { add('Less pressure', 'Cooling, draining, steam condensation', 'Vacuum; check vessel vacuum rating', sg(/^P(T|I|VRV)/)); add('More level', join(list(cv(o), 'closes'), 'level control failure'), e.type === 'vessel_v' ? 'Liquid carry-over to downstream gas equipment' : 'Overfill, liquid carry-over', sg(/^L/)); add('Less level', join(list(cv(o).filter(t => t.startsWith('LV')), 'fails open'), 'level control failure'), 'Gas blowby to downstream system', sg(/^L/)); }
    add('More temperature', join(e.type === 'hx' ? 'Loss of cold-side flow' : '', e.type === 'reactor' ? 'Loss of cooling, excess reactant' : '', 'upstream upset'), e.type === 'reactor' ? 'Runaway reaction' : 'Design temperature exceeded', sg(/^T/));
    if (e.type === 'hx') add('Tube leak', 'Corrosion, vibration', 'Mixing of fluids, overpressure of low-pressure side', 'Check rating of low-pressure side and relief');
    add('Composition / corrosion', 'Off-specification feed, wrong material', 'Corrosion, off-specification product', 'Material selection; sampling to be defined');
    blocks.push(h(`Node ${e.fullTag}: ${e.service}`, 2), table(['Deviation', 'Possible causes', 'Consequences', 'Safeguards in model', 'Risk', 'Action / owner'], rows));
  }
  return { key: 'HAZOP', title: 'HAZOP worksheet', landscape: true, blocks };
}

const SIMPLE: Record<string, (p: Project) => Doc> = { FAC: SITE.facilities, ALM: SITE.alarmList, CBI: SITE.cableDoc, CTL: SITE.controlPhilosophy, OPM: OPS.operatingManual, SUS: OPS.startStop, STF: OPS.staffing, ERP: OPS.emergencyPlan, MNT: OPS.maintenance, CHK: OPS.logSheets, AVQ: AV.qualityPlan, AVA: AV.aviaList, AVD: AV.aviaSheets, TKD: tankFarmDoc, RUL: rulesDoc, REV: reviewRecord, FPB: FP.designBasis, FPC: FP.fireCalcs, FPE: FP.fireList, FPD: FP.fireSheets, FGC: FP.fireCauseEffect, PFP: FP.passiveList, HACL: hacSchedule, BOD: basisOfDesign, PDESC: processDescription, HMB: heatMassBalance, CALC: calculations, HAZOP: hazop, EQL: L.equipmentList, LL: L.lineList, VL: L.valveList, MTO: L.mtoDoc, IL: L.instrumentIndex, IO: L.ioList, ELL: L.loadList, CABLE: L.cableSchedule, FDN: L.foundationList, UTIL: L.utilitySummary, RELIEF: L.reliefSummary, PMC: L.pipeClasses, CE: L.causeEffect, IDS: L.instrumentSheets, MDR: L.documentRegister };
/** Any text or table document by register key; null when the key is a drawing or is prepared elsewhere. */
export function getDoc(p: Project, key: string): Doc | null {
  const [k, sub] = key.split(':');
  if (k === 'DS') return datasheet(p, sub); if (k === 'MR') return requisition(p, sub); if (k === 'TBE') return bidEvaluation(p, sub);
  if (k === 'AHB') return AV.hydrantDoc(p); if (k === 'AVR') return AV.rescueDoc(p);
  return k.startsWith('SPEC-') ? spec(p, k) : SIMPLE[k]?.(p) ?? null;
}
