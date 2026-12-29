/** Document numbering, revision control and the deliverables matrix by project phase. */
import type { DocControl, Project, ProjectPhase } from '../core/types';
import { isNode } from '../core/types';
import { fire } from '../core/fire';
import { hydrant, isAviation, recovery } from '../core/avia';
import { loops } from '../core/control';
import type { TitleBlock } from '../drawings/ir';

export type Discipline = 'Project' | 'Process' | 'Mechanical' | 'Piping' | 'Instrument' | 'Electrical' | 'Civil' | 'HSE' | 'Fire protection' | 'Procurement' | 'Construction' | 'Operations';
export const DISC: Record<Discipline, string> = { Project: 'GN', Process: 'PR', Mechanical: 'ME', Piping: 'PI', Instrument: 'IN', Electrical: 'EL', Civil: 'CV', HSE: 'HS', 'Fire protection': 'FP', Procurement: 'PC', Construction: 'CN', Operations: 'OP' };
export type Source = 'generated' | 'starter' | 'external';
export interface DocType { key: string; code: string; title: string; disc: Discipline; phases: ProjectPhase[]; source: Source; per?: 'major' | 'line' | 'category' | 'pump' | 'tank' | 'loop' }
/** A from the first study, D from the detailed preliminary design, F from the FEED, E in detail design */
const ALL: ProjectPhase[] = ['Concept', 'Preliminary Design', 'Detailed Preliminary Design', 'FEED', 'EPC', 'EPCm'], D: ProjectPhase[] = ['Detailed Preliminary Design', 'FEED', 'EPC', 'EPCm'], F: ProjectPhase[] = ['FEED', 'EPC', 'EPCm'], E: ProjectPhase[] = ['EPC', 'EPCm'];
const d = (key: string, code: string, title: string, disc: Discipline, phases: ProjectPhase[], source: Source = 'generated', per?: DocType['per']): DocType => ({ key, code, title, disc, phases, source, per });

/** generated = issued by the app; starter = app gives a structured first draft; external = tracked here, prepared elsewhere */
export const DOC_TYPES: DocType[] = [
  d('BOD', 'BOD', 'Basis of design', 'Process', ALL), d('PDESC', 'DES', 'Process description and control narrative', 'Process', ALL),
  d('PFD', 'PFD', 'Process flow diagram', 'Process', ALL), d('HMB', 'HMB', 'Heat and mass balance', 'Process', ALL),
  d('PID', 'PID', 'Piping and instrumentation diagram', 'Process', D, 'generated', 'major'), d('EQL', 'LST', 'Equipment list', 'Process', ALL), d('CALC', 'CAL', 'Sizing calculations', 'Process', D),
  d('HYD', 'CAL', 'Pump and system curve', 'Process', D, 'generated', 'pump'), d('UTIL', 'LST', 'Utility summary', 'Process', ALL), d('RELIEF', 'CAL', 'Relief valve sizing and flare loads', 'Process', D), d('AHB', 'CAL', 'Hydrant system design', 'Process', ALL), d('AHP', 'PID', 'P&ID, apron hydrant system', 'Process', D), d('AVP', 'PID', 'P&ID, product recovery and sampling', 'Process', D), d('AVQ', 'PRO', 'Fuel quality, filtration and settling plan', 'Process', D), d('SIM', 'CAL', 'Process simulation report', 'Process', ALL, 'external'), d('FLARE', 'CAL', 'Flare and blowdown study', 'Process', D, 'external'),
  d('DS', 'DSH', 'Equipment datasheet', 'Mechanical', D, 'generated', 'major'), d('TKD', 'LST', 'Tank farm design', 'Mechanical', ALL), d('TKG', 'DWG', 'Tank general arrangement', 'Mechanical', D, 'generated', 'tank'), d('SPEC-VES', 'SPC', 'Specification, pressure vessels', 'Mechanical', F, 'starter'), d('SPEC-TNK', 'SPC', 'Specification, storage tanks', 'Mechanical', F, 'starter'), d('SPEC-HX', 'SPC', 'Specification, heat exchangers', 'Mechanical', F, 'starter'), d('SPEC-ROT', 'SPC', 'Specification, rotating equipment', 'Mechanical', F, 'starter'), d('SPEC-COAT', 'SPC', 'Specification, painting and insulation', 'Mechanical', F, 'starter'),
  d('SPEC-FIL', 'SPC', 'Specification, filters and tanker islands', 'Mechanical', F, 'starter'), d('AVA', 'LST', 'Aviation equipment and hydrant material list', 'Mechanical', D), d('AVD', 'DSH', 'Hydrant, vehicle and recovery datasheets', 'Mechanical', F),
  d('AHL', 'PLT', 'Apron hydrant system layout', 'Piping', ALL), d('AHT', 'DWG', 'Hydrant pit, valve chamber, drain and vent, typical details', 'Piping', D), d('SPEC-HYS', 'SPC', 'Specification, apron hydrant system', 'Piping', F, 'starter'), d('SURGE', 'CAL', 'Hydrant surge study', 'Piping', F, 'external'), d('CPD', 'CAL', 'Cathodic protection design', 'Piping', E, 'external'),
  d('PLOT', 'PLT', 'Plot plan and equipment layout', 'Piping', ALL), d('M3D', 'MDL', '3D model', 'Piping', D), d('LL', 'LST', 'Line list', 'Piping', D), d('PMC', 'SPC', 'Piping material classes', 'Piping', D), d('VL', 'LST', 'Valve list', 'Piping', F), d('MTO', 'MTO', 'Piping material take-off', 'Piping', D), d('ISO', 'ISO', 'Piping isometric', 'Piping', D, 'generated', 'line'), d('SPEC-PIP', 'SPC', 'Specification, piping fabrication and testing', 'Piping', F, 'starter'), d('STRESS', 'CAL', 'Pipe stress analysis', 'Piping', E, 'external'), d('GA', 'DWG', 'Piping general arrangements', 'Piping', E, 'external'), d('SUP', 'DWG', 'Pipe support drawings', 'Piping', E, 'external'),
  d('IL', 'IDX', 'Instrument index', 'Instrument', D), d('IO', 'LST', 'I/O list', 'Instrument', F), d('IDS', 'DSH', 'Control and relief valve datasheets', 'Instrument', F), d('CE', 'CHT', 'Cause and effect chart', 'Instrument', F, 'starter'), d('SPEC-INS', 'SPC', 'Specification, instrumentation and control', 'Instrument', F, 'starter'), d('CTL', 'PHI', 'Control and automation philosophy', 'Instrument', D), d('ARC', 'DWG', 'Control system architecture', 'Instrument', D), d('LOG', 'DWG', 'Shutdown logic diagram', 'Instrument', D), d('HMI', 'DWG', 'Operator screen, overview', 'Instrument', F), d('CRL', 'PLT', 'Control room and equipment room layout', 'Instrument', D), d('INL', 'PLT', 'Instrument, junction box and cable route layout', 'Instrument', F), d('ALM', 'LST', 'Alarm and trip settings', 'Instrument', F), d('CBI', 'LST', 'Junction boxes and instrument cables', 'Instrument', F), d('LOOP', 'DWG', 'Loop diagram', 'Instrument', E, 'generated', 'loop'), d('HOOK', 'DWG', 'Instrument hook-up drawings', 'Instrument', E, 'external'),
  d('ELL', 'LST', 'Electrical load list', 'Electrical', D), d('SLD', 'SLD', 'Single-line diagram', 'Electrical', D), d('CABLE', 'LST', 'Power cable schedule', 'Electrical', E, 'starter'), d('SPEC-ELE', 'SPC', 'Specification, electrical', 'Electrical', F, 'starter'), d('HAC', 'DWG', 'Hazardous area classification, plan', 'Electrical', D), d('HACS', 'DWG', 'Hazardous area classification, sections', 'Electrical', D), d('HACL', 'LST', 'Hazardous area source schedule and equipment requirements', 'Electrical', F),
  d('TKF', 'PLT', 'Tank farm layout', 'Civil', ALL), d('FDN', 'LST', 'Foundation loading schedule', 'Civil', F), d('SPEC-CIV', 'SPC', 'Specification, civil and structural', 'Civil', F, 'starter'), d('GEO', 'REP', 'Geotechnical report', 'Civil', D, 'external'), d('STR', 'DWG', 'Foundation and steelwork drawings', 'Civil', E, 'external'),
  d('SIT', 'PLT', 'Site layout: roads, parking, buildings and gates', 'Civil', ALL), d('BLD', 'DWG', 'Buildings, floor plans', 'Civil', D), d('UTW', 'PID', 'Water, drainage and air, utility diagram', 'Civil', D), d('FAC', 'BOD', 'Site facilities and utilities, design basis', 'Civil', ALL), d('SPEC-BLD', 'SPC', 'Specification, buildings, roads and site services', 'Civil', F, 'starter'),
  d('HAZOP', 'WKS', 'HAZOP worksheet', 'HSE', D, 'starter'), d('SIL', 'REP', 'SIL assessment and verification', 'HSE', F, 'external'), d('ENV', 'REP', 'Environmental impact assessment', 'HSE', D, 'external'),
  d('FPB', 'BOD', 'Fire protection design basis', 'Fire protection', ALL), d('AVR', 'REP', 'Airport rescue and fire cover', 'Fire protection', ALL), d('FPL', 'PLT', 'Fire protection layout', 'Fire protection', ALL), d('FWP', 'PID', 'P&ID, fire water storage and pumps', 'Fire protection', D), d('FWR', 'PID', 'P&ID, fire water ring main', 'Fire protection', D), d('FFP', 'PID', 'P&ID, foam system', 'Fire protection', D), d('FGL', 'PLT', 'Fire and gas detection layout', 'Fire protection', D), d('FPC', 'CAL', 'Fire water, foam and sprinkler calculations', 'Fire protection', D), d('FPE', 'LST', 'Fire protection equipment list and take-off', 'Fire protection', D), d('FPD', 'DSH', 'Fire protection datasheets', 'Fire protection', F), d('FGC', 'CHT', 'Fire and gas cause and effect', 'Fire protection', F, 'starter'), d('PFP', 'LST', 'Passive fire protection schedule', 'Fire protection', F, 'starter'), d('SPEC-FIRE', 'SPC', 'Specification, fire protection systems', 'Fire protection', F, 'starter'),
  d('FIRE', 'REP', 'Fire and explosion risk assessment', 'Fire protection', F, 'external'), d('FGM', 'REP', 'Fire and gas detector mapping study', 'Fire protection', E, 'external'),
  d('MR', 'REQ', 'Material requisition', 'Procurement', F, 'starter', 'category'), d('TBE', 'TBE', 'Technical bid evaluation', 'Procurement', E, 'starter', 'category'), d('EXP', 'REP', 'Expediting and inspection plan', 'Procurement', E, 'external'),
  d('MDR', 'MDR', 'Master document register', 'Project', D), d('REV', 'LOG', 'Design review record', 'Project', ALL), d('RUL', 'LST', 'Design rules in use', 'Project', ALL), d('SCH', 'SCH', 'Project schedule', 'Project', ALL, 'external'), d('CE-EST', 'EST', 'Cost estimate', 'Project', ALL, 'external'), d('PEP', 'PRO', 'Project execution plan', 'Project', F, 'external'),
  d('OPM', 'MAN', 'Operating manual', 'Operations', F, 'starter'), d('SUS', 'PRO', 'Start-up, shutdown and isolation procedures', 'Operations', F, 'starter'), d('STF', 'PLN', 'Staffing, shift and training plan', 'Operations', F, 'starter'), d('ERP', 'PLN', 'Emergency response plan', 'Operations', F, 'starter'), d('MNT', 'PLN', 'Maintenance, inspection and spare parts plan', 'Operations', F, 'starter'), d('CHK', 'FRM', 'Operator rounds and daily log sheets', 'Operations', F, 'starter'),
  d('COMM', 'PRO', 'Pre-commissioning and commissioning procedures', 'Construction', E, 'external'), d('CWP', 'PKG', 'Construction work packages', 'Construction', E, 'external'),
];

/** Aviation documents, and what a project must have for them */
const HYD = new Set(['AHB', 'AHP', 'AHL', 'AHT', 'AVR', 'SPEC-HYS', 'SURGE', 'CPD']), FUEL = new Set(['AVP', 'AVQ', 'AVA', 'AVD']);
const fits = (p: Project, k: string) => HYD.has(k) ? !!hydrant(p) : FUEL.has(k) ? isAviation(p) && recovery(p).length > 0 : k === 'SPEC-FIL' ? p.equipment.some(e => ['filter', 'load', 'unload'].includes(e.type)) : k === 'TKF' || k === 'TKD' ? p.equipment.some(e => e.type === 'tank') : true;
export const pidKey = (tag: string) => `PID:${tag}`;
export interface RegItem { key: string; number: string; title: string; type: DocType; control: DocControl; subject?: string }
export const CATEGORIES: { id: string; name: string; types: string[]; spec: string }[] = [
  { id: 'VES', name: 'Pressure vessels, columns and reactors', types: ['vessel_v', 'vessel_h', 'column', 'reactor'], spec: 'SPEC-VES' }, { id: 'FIL', name: 'Filters and filter / water separators', types: ['filter'], spec: 'SPEC-FIL' }, { id: 'LDG', name: 'Tanker loading and unloading islands', types: ['load', 'unload'], spec: 'SPEC-FIL' }, { id: 'HYS', name: 'Apron hydrant system', types: [], spec: 'SPEC-HYS' }, { id: 'TNK', name: 'Storage tanks', types: ['tank', 'tank_h'], spec: 'SPEC-TNK' },
  { id: 'HX', name: 'Heat exchangers and heaters', types: ['hx', 'aircooler', 'heater'], spec: 'SPEC-HX' }, { id: 'PMP', name: 'Pumps', types: ['pump'], spec: 'SPEC-ROT' }, { id: 'CMP', name: 'Compressors', types: ['compressor'], spec: 'SPEC-ROT' },
  { id: 'PIP', name: 'Piping bulk materials', types: [], spec: 'PMC' }, { id: 'VLV', name: 'Manual valves', types: [], spec: 'PMC' }, { id: 'INS', name: 'Control, shutdown and relief valves', types: [], spec: 'SPEC-INS' }, { id: 'FIR', name: 'Fire protection systems', types: [], spec: 'SPEC-FIRE' },
];
export const activeCategories = (p: Project) => CATEGORIES.filter(c => c.id === 'HYS' ? !!hydrant(p) : !c.types.length ? p.lines.length > 0 : p.equipment.some(e => c.types.includes(e.type)));

const DEF: DocControl = { rev: 'A', status: 'Not started', date: '', by: '' };
const memo = new WeakMap<Project, { items: RegItem[]; map: Map<string, RegItem> }>();
function build(p: Project) {
  const hit = memo.get(p); if (hit) return hit;
  const items: RegItem[] = [], seq: Record<string, number> = {};
  const push = (t: DocType, key: string, title: string, subject?: string) => {
    const s = `${DISC[t.disc]}-${t.code}`; seq[s] = (seq[s] ?? 0) + 1;
    items.push({ key, number: `${p.number}-${p.area}-${s}-${String(seq[s]).padStart(3, '0')}`, title, type: t, subject, control: p.docs[key] ?? { ...DEF, status: t.source === 'external' ? 'Not started' : 'In progress' } });
  };
  for (const t of DOC_TYPES) {
    if (t.per === 'major') for (const e of p.equipment.filter(q => !isNode(q.type))) push(t, `${t.key}:${e.tag}`, `${t.title}, ${e.tag} ${e.service}`, e.tag);
    else if (t.per === 'line') for (const l of p.lines) { push(t, `${t.key}:${l.id}`, `${t.title}, line ${p.area + l.no}`, l.id); const e = p.equipment.find(q => (q.id === l.from.eq || q.id === l.to.eq) && q.type === 'pump' && q.spared); if (e) push(t, `${t.key}:${l.id}~B`, `${t.title}, line ${p.area + l.no}, branch to ${e.tag}B`, l.id); }
    else if (t.per === 'pump') for (const e of p.equipment.filter(q => q.type === 'pump' && p.lines.some(l => l.to.eq === q.id) && p.lines.some(l => l.from.eq === q.id))) push(t, `${t.key}:${e.tag}`, `${t.title}, ${e.tag} ${e.service}`, e.tag);
    else if (t.per === 'tank') for (const e of p.equipment.filter(q => q.type === 'tank')) push(t, `${t.key}:${e.tag}`, `${t.title}, ${e.tag} ${e.service}`, e.tag);
    else if (t.per === 'loop') for (const l of loops(p)) push(t, `${t.key}:${l.no}`, `${t.title} ${l.no}, ${l.title}`, l.no);
    else if (t.per === 'category') for (const c of activeCategories(p)) push(t, `${t.key}:${c.id}`, `${t.title}, ${c.name}`, c.id);
    else if (t.key === 'FFP' ? fire(p).foam?.tank : t.key === 'RUL' ? p.rules : fits(p, t.key)) push(t, t.key, t.title);
  }
  const v = { items, map: new Map(items.map(i => [i.key, i])) }; memo.set(p, v); return v;
}
export const register = (p: Project) => build(p).items;
/** Is a document type part of the present phase, with the project's own changes to the list */
export const typeInPhase = (p: Project, t: DocType) => { const s = p.scope?.[p.phase]; return s?.add.includes(t.key) || t.phases.includes(p.phase) && !s?.drop.includes(t.key); };
export const inPhase = (p: Project) => register(p).filter(i => typeInPhase(p, i.type));
export const docItem = (p: Project, key: string) => build(p).map.get(key);
export const docNumber = (p: Project, key: string) => docItem(p, key)?.number ?? '';

export function titleBlock(p: Project, key: string, title: string, scale = 'NTS'): TitleBlock {
  const i = docItem(p, key);
  return { project: `${p.number}  ${p.name}`, client: p.client, contractor: p.contractor, unit: p.unit, title, number: i?.number ?? key, rev: i?.control.rev ?? 'A', status: i?.control.status ?? 'In progress', sheet: '1 of 1', scale, date: i?.control.date || new Date(p.updated).toLocaleDateString('sv-SE') };
}
/** Progress credit by status, percent */
export const CREDIT: Record<string, number> = { 'Not started': 0, 'In progress': 20, IDC: 40, IFR: 60, IFA: 70, IFD: 80, IFC: 100, 'As-built': 100 };
