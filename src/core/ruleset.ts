/** Design rules that a company or client may set differently. Defaults are common public values.
 *  A rule file holds only the changed values, so it can be kept private and loaded into any project. */
import type { Project } from './types';

export interface Rule { key: string; group: string; label: string; unit: string; def: number; min: number; max: number; ref: string }
const G = { T: 'Tank spacing', B: 'Bunds', F: 'Fire water and foam', L: 'Layout and tanks', H: 'Hazardous area distances', M: 'Materials' };
const r = (key: string, group: string, label: string, unit: string, def: number, min: number, max: number, ref: string): Rule => ({ key, group, label, unit, def, min, max, ref });
export const RULES: Rule[] = [
  r('gap.fixed', G.T, 'Fixed roof, up to 45 m diameter', 'x (D1 + D2)', 0.167, 0.05, 2, 'NFPA 30'), r('gap.fixedBig', G.T, 'Fixed roof, above 45 m', 'x (D1 + D2)', 0.333, 0.05, 2, 'NFPA 30, open bund'),
  r('gap.float', G.T, 'Floating roof, up to 45 m diameter', 'x (D1 + D2)', 0.167, 0.05, 2, 'NFPA 30'), r('gap.floatBig', G.T, 'Floating roof, above 45 m', 'x (D1 + D2)', 0.25, 0.05, 2, 'NFPA 30, open bund'), r('gap.min', G.T, 'Least distance between shells', 'm', 0.9, 0.5, 60, 'NFPA 30'),
  r('prop.fixed', G.T, 'Fixed roof to property line', 'x D', 0.5, 0.05, 5, 'NFPA 30, foam on the tank'), r('prop.crude', G.T, 'Fixed roof, crude oil, to property line', 'x D', 1, 0.05, 5, 'NFPA 30, boil-over liquids'), r('prop.float', G.T, 'Floating roof to property line', 'x D', 0.5, 0.05, 5, 'NFPA 30'),
  r('bldg.fixed', G.T, 'Fixed roof to buildings', 'x D', 0.167, 0.05, 5, 'NFPA 30'), r('bldg.crude', G.T, 'Fixed roof, crude oil, to buildings', 'x D', 0.333, 0.05, 5, 'NFPA 30'), r('bldg.float', G.T, 'Floating roof to buildings', 'x D', 0.167, 0.05, 5, 'NFPA 30'),
  r('bund.pct', G.B, 'Bund volume, share of the largest tank', '%', 110, 50, 300, 'Common practice; NFPA 30 asks for 100 %'), r('bund.target', G.B, 'Wall height to aim for', 'm', 1.5, 0.3, 4, 'Common practice'), r('bund.max', G.B, 'Highest wall without extra measures', 'm', 1.8, 0.5, 6, 'NFPA 30'),
  r('bund.free', G.B, 'Freeboard inside the wall', 'm', 0.15, 0, 1, 'Common practice'), r('bund.shell', G.B, 'Least distance, shell to wall', 'm', 1.5, 0.5, 30, 'NFPA 30'),
  r('fire.foamTank', G.F, 'Foam on a fixed-roof tank', 'L/min.m2', 4.1, 1, 30, 'NFPA 11'), r('fire.foamRim', G.F, 'Foam on a rim seal', 'L/min.m2', 12.2, 1, 50, 'NFPA 11'), r('fire.foamBund', G.F, 'Foam in the bund', 'L/min.m2', 4.1, 1, 30, 'NFPA 11'), r('fire.bundPart', G.F, 'Largest part of a bund covered with foam at one time', 'm2', 2000, 200, 20000, 'Common practice; low walls divide the floor'), r('fire.rimSpace', G.F, 'Rim seal foam outlets, spacing', 'm', 24.4, 5, 60, 'NFPA 11, 610 mm foam dam'), r('fire.tank', G.F, 'Shell cooling, tanks', 'L/min.m2', 4.1, 1, 30, 'API 2030'),
  r('fire.shell', G.F, 'Water spray, vessels and exchangers', 'L/min.m2', 10.2, 2, 50, 'NFPA 15, API 2030'), r('fire.machine', G.F, 'Water spray, pumps and compressors', 'L/min.m2', 20.4, 2, 60, 'NFPA 15, API 2030'), r('fire.space', G.F, 'Hydrant spacing', 'm', 50, 20, 100, 'Common practice'),
  r('lay.access', G.L, 'Clear access between equipment', 'm', 1.5, 0.5, 20, 'Common practice'), r('tank.course', G.L, 'Shell plate width', 'm', 2.4, 1, 4, 'Mill sizes'), r('tank.hmax', G.L, 'Highest tank shell when sized by the app', 'm', 20, 5, 30, 'Common practice'),
  r('hac.vessel', G.H, 'Vessels and exchangers', 'm', 3, 0.1, 60, 'API RP 505'), r('hac.shell', G.H, 'Tank shell and roof', 'm', 3, 0.1, 60, 'API RP 505'), r('hac.vent1', G.H, 'Tank vent, Zone 1', 'm', 1.5, 0.1, 60, 'API RP 505'), r('hac.vent2', G.H, 'Tank vent, Zone 2', 'm', 3, 0.1, 60, 'API RP 505'), r('hac.joint', G.H, 'Valves and flanges', 'm', 1, 0.1, 60, 'Typical value'), r('hac.jointLight', G.H, 'Valves and flanges, light gas', 'm', 3, 0.1, 60, 'Typical value'),
  ...(['pump', 'grade', 'light', 'lightUp'] as const).flatMap((k, i) => ['low', 'moderate', 'high'].map((n, j) => r(`hac.${k}.${j}`, G.H, `${['Pumps and heavy gas, around', 'Pumps and heavy gas, at grade', 'Light-gas compressors, around', 'Light-gas compressors, above'][i]}, ${n} release`, 'm', [[3, 7.5, 15], [3, 15, 30], [3, 4.5, 4.5], [3, 7.5, 7.5]][i][j], 0.1, 100, 'API RP 505'))),
  r('bom.margin', G.M, 'Order margin on bulk piping', '%', 10, 0, 50, 'Common practice'),
];
const DEF = new Map(RULES.map(q => [q.key, q]));
export const rule = (p: Pick<Project, 'rules'>, key: string): number => p.rules?.values[key] ?? DEF.get(key)!.def;
export const ruleName = (p: Pick<Project, 'rules'>) => p.rules?.name || 'Company rules';
/** Keep known rules with values in range */
export function cleanRules(x: unknown): Project['rules'] {
  if (!x || typeof x !== 'object') return undefined; const c = x as { name?: unknown; values?: unknown }; if (!c.values || typeof c.values !== 'object') return undefined;
  const v = Object.entries(c.values).filter(([k, n]) => { const q = DEF.get(k); return q && typeof n === 'number' && Number.isFinite(n) && n >= q.min && n <= q.max && n !== q.def; }) as [string, number][];
  const name = typeof c.name === 'string' ? c.name.slice(0, 60) : ''; return v.length || name ? { name, values: Object.fromEntries(v) } : undefined;
}
export const RULE_FILE = 'plantforge-rules';
export const rulesFile = (p: Project) => JSON.stringify({ kind: RULE_FILE, name: p.rules?.name ?? '', values: p.rules?.values ?? {} }, null, 1);
export function readRules(text: string): { ok: true; rules: Project['rules']; dropped: number } | { ok: false; error: string } {
  let d: { kind?: string; values?: object }; try { d = JSON.parse(text); } catch { return { ok: false, error: 'This file is not valid JSON.' }; }
  if (!d || d.kind !== RULE_FILE) return { ok: false, error: 'This is not a PlantForge rules file.' };
  const rules = cleanRules(d), known = Object.entries(d.values ?? {}).filter(([k, n]) => n !== DEF.get(k)?.def).length; return { ok: true, rules, dropped: known - Object.keys(rules?.values ?? {}).length };
}
