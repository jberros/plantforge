/** Document numbering, revision control and the deliverables matrix by project phase. */
import type { DocControl, Project, ProjectPhase } from '../core/types';
import { isNode } from '../core/types';
import type { TitleBlock } from '../drawings/ir';

export type Discipline = 'Project' | 'Process' | 'Mechanical' | 'Piping' | 'Instrument' | 'Electrical' | 'Civil' | 'HSE' | 'Procurement' | 'Construction';
export const DISC: Record<Discipline, string> = { Project: 'GN', Process: 'PR', Mechanical: 'ME', Piping: 'PI', Instrument: 'IN', Electrical: 'EL', Civil: 'CV', HSE: 'HS', Procurement: 'PC', Construction: 'CN' };
export type Source = 'generated' | 'starter' | 'external';
export interface DocType { key: string; code: string; title: string; disc: Discipline; phases: ProjectPhase[]; source: Source; per?: 'major' | 'line' | 'category' }
const ALL: ProjectPhase[] = ['Concept', 'FEED', 'EPC', 'EPCm'], F: ProjectPhase[] = ['FEED', 'EPC', 'EPCm'], E: ProjectPhase[] = ['EPC', 'EPCm'];
const d = (key: string, code: string, title: string, disc: Discipline, phases: ProjectPhase[], source: Source = 'generated', per?: DocType['per']): DocType => ({ key, code, title, disc, phases, source, per });

/** generated = issued by the app; starter = app gives a structured first draft; external = tracked here, prepared elsewhere */
export const DOC_TYPES: DocType[] = [
  d('BOD', 'BOD', 'Basis of design', 'Process', ALL), d('PDESC', 'DES', 'Process description and control narrative', 'Process', ALL),
  d('PFD', 'PFD', 'Process flow diagram', 'Process', ALL), d('HMB', 'HMB', 'Heat and mass balance', 'Process', ALL),
  d('PID', 'PID', 'Piping and instrumentation diagram', 'Process', F, 'generated', 'major'), d('EQL', 'LST', 'Equipment list', 'Process', ALL), d('CALC', 'CAL', 'Sizing calculations', 'Process', F),
  d('UTIL', 'LST', 'Utility summary', 'Process', ALL), d('RELIEF', 'CAL', 'Relief valve sizing and flare loads', 'Process', F), d('SIM', 'CAL', 'Process simulation report', 'Process', ALL, 'external'), d('FLARE', 'CAL', 'Flare and blowdown study', 'Process', F, 'external'),
  d('DS', 'DSH', 'Equipment datasheet', 'Mechanical', F, 'generated', 'major'), d('SPEC-VES', 'SPC', 'Specification, pressure vessels', 'Mechanical', F, 'starter'), d('SPEC-TNK', 'SPC', 'Specification, storage tanks', 'Mechanical', F, 'starter'), d('SPEC-HX', 'SPC', 'Specification, heat exchangers', 'Mechanical', F, 'starter'), d('SPEC-ROT', 'SPC', 'Specification, rotating equipment', 'Mechanical', F, 'starter'), d('SPEC-COAT', 'SPC', 'Specification, painting and insulation', 'Mechanical', F, 'starter'),
  d('PLOT', 'PLT', 'Plot plan and equipment layout', 'Piping', ALL), d('M3D', 'MDL', '3D model', 'Piping', F), d('LL', 'LST', 'Line list', 'Piping', F), d('PMC', 'SPC', 'Piping material classes', 'Piping', F), d('VL', 'LST', 'Valve list', 'Piping', F), d('MTO', 'MTO', 'Piping material take-off', 'Piping', F), d('ISO', 'ISO', 'Piping isometric', 'Piping', E, 'generated', 'line'), d('SPEC-PIP', 'SPC', 'Specification, piping fabrication and testing', 'Piping', F, 'starter'), d('STRESS', 'CAL', 'Pipe stress analysis', 'Piping', E, 'external'), d('GA', 'DWG', 'Piping general arrangements', 'Piping', E, 'external'), d('SUP', 'DWG', 'Pipe support drawings', 'Piping', E, 'external'),
  d('IL', 'IDX', 'Instrument index', 'Instrument', F), d('IO', 'LST', 'I/O list', 'Instrument', F), d('IDS', 'DSH', 'Control and relief valve datasheets', 'Instrument', F), d('CE', 'CHT', 'Cause and effect chart', 'Instrument', F, 'starter'), d('SPEC-INS', 'SPC', 'Specification, instrumentation and control', 'Instrument', F, 'starter'), d('LOOP', 'DWG', 'Loop diagrams and hook-ups', 'Instrument', E, 'external'),
  d('ELL', 'LST', 'Electrical load list', 'Electrical', F), d('SLD', 'SLD', 'Single-line diagram', 'Electrical', F), d('CABLE', 'LST', 'Power cable schedule', 'Electrical', E, 'starter'), d('SPEC-ELE', 'SPC', 'Specification, electrical', 'Electrical', F, 'starter'), d('HAC', 'DWG', 'Hazardous area classification', 'Electrical', F, 'external'),
  d('FDN', 'LST', 'Foundation loading schedule', 'Civil', F), d('SPEC-CIV', 'SPC', 'Specification, civil and structural', 'Civil', F, 'starter'), d('GEO', 'REP', 'Geotechnical report', 'Civil', F, 'external'), d('STR', 'DWG', 'Foundation and steelwork drawings', 'Civil', E, 'external'),
  d('HAZOP', 'WKS', 'HAZOP worksheet', 'HSE', F, 'starter'), d('SIL', 'REP', 'SIL assessment and verification', 'HSE', F, 'external'), d('FIRE', 'REP', 'Fire protection and gas detection study', 'HSE', F, 'external'), d('ENV', 'REP', 'Environmental impact assessment', 'HSE', F, 'external'),
  d('MR', 'REQ', 'Material requisition', 'Procurement', F, 'starter', 'category'), d('TBE', 'TBE', 'Technical bid evaluation', 'Procurement', E, 'starter', 'category'), d('EXP', 'REP', 'Expediting and inspection plan', 'Procurement', E, 'external'),
  d('MDR', 'MDR', 'Master document register', 'Project', F), d('SCH', 'SCH', 'Project schedule', 'Project', ALL, 'external'), d('CE-EST', 'EST', 'Cost estimate', 'Project', ALL, 'external'), d('PEP', 'PRO', 'Project execution plan', 'Project', F, 'external'),
  d('COMM', 'PRO', 'Pre-commissioning and commissioning procedures', 'Construction', E, 'external'), d('CWP', 'PKG', 'Construction work packages', 'Construction', E, 'external'),
];

export const pidKey = (tag: string) => `PID:${tag}`;
export interface RegItem { key: string; number: string; title: string; type: DocType; control: DocControl; subject?: string }
export const CATEGORIES: { id: string; name: string; types: string[]; spec: string }[] = [
  { id: 'VES', name: 'Pressure vessels, columns and reactors', types: ['vessel_v', 'vessel_h', 'column', 'reactor', 'filter'], spec: 'SPEC-VES' }, { id: 'TNK', name: 'Storage tanks', types: ['tank'], spec: 'SPEC-TNK' },
  { id: 'HX', name: 'Heat exchangers and heaters', types: ['hx', 'aircooler', 'heater'], spec: 'SPEC-HX' }, { id: 'PMP', name: 'Pumps', types: ['pump'], spec: 'SPEC-ROT' }, { id: 'CMP', name: 'Compressors', types: ['compressor'], spec: 'SPEC-ROT' },
  { id: 'PIP', name: 'Piping bulk materials', types: [], spec: 'PMC' }, { id: 'VLV', name: 'Manual valves', types: [], spec: 'PMC' }, { id: 'INS', name: 'Control, shutdown and relief valves', types: [], spec: 'SPEC-INS' },
];
export const activeCategories = (p: Project) => CATEGORIES.filter(c => !c.types.length ? p.lines.length > 0 : p.equipment.some(e => c.types.includes(e.type)));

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
    else if (t.per === 'line') for (const l of p.lines) push(t, `${t.key}:${l.id}`, `${t.title}, line ${p.area + l.no}`, l.id);
    else if (t.per === 'category') for (const c of activeCategories(p)) push(t, `${t.key}:${c.id}`, `${t.title}, ${c.name}`, c.id);
    else push(t, t.key, t.title);
  }
  const v = { items, map: new Map(items.map(i => [i.key, i])) }; memo.set(p, v); return v;
}
export const register = (p: Project) => build(p).items;
export const inPhase = (p: Project) => register(p).filter(i => i.type.phases.includes(p.phase));
export const docItem = (p: Project, key: string) => build(p).map.get(key);
export const docNumber = (p: Project, key: string) => docItem(p, key)?.number ?? '';

export function titleBlock(p: Project, key: string, title: string, scale = 'NTS'): TitleBlock {
  const i = docItem(p, key);
  return { project: `${p.number}  ${p.name}`, client: p.client, contractor: p.contractor, unit: p.unit, title, number: i?.number ?? key, rev: i?.control.rev ?? 'A', status: i?.control.status ?? 'In progress', sheet: '1 of 1', scale, date: i?.control.date || new Date(p.updated).toLocaleDateString('sv-SE') };
}
/** Progress credit by status, percent */
export const CREDIT: Record<string, number> = { 'Not started': 0, 'In progress': 20, IDC: 40, IFR: 60, IFA: 70, IFD: 80, IFC: 100, 'As-built': 100 };
