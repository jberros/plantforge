/** Hazardous area schedule and what it means for electrical equipment. */
import type { Project } from '../core/types';
import { EPL, MAG, T_LIMIT, hac, type Zone } from '../core/hac';
import { sig as f } from '../core/calc';
import { note, para, table, kv, type Cell, type Doc } from './doc';

export function hacSchedule(p: Project): Doc {
  const x = hac(p), zn = (z: Zone | null) => z === null ? 'None' : `Zone ${z}`;
  return { key: 'HACL', title: 'Hazardous area source schedule and equipment requirements', landscape: true, blocks: [
    para(x.sources.length ? `The plant is outdoors with natural ventilation. The degree of dilution is taken as medium and the availability of ventilation as good. All certified equipment suits gas group ${x.group} and temperature class ${x.tclass}.` : 'No flammable material is handled above its limits, so this unit has no hazardous areas.'),
    ...(x.sources.length ? [
      table(['Substance', 'Gas group', 'Temperature class', 'Status'], x.substances.map(s => [s.name, s.group, s.t, s.known ? 'From table, confirm' : 'Assumed, not in table']), 'Substances'),
      table(['No', 'Item', 'Source of release', 'Quantity', 'Grade', 'Fluid', 'State', 'T degC', 'P barg', 'Vapour against air', 'Release size', 'Extent of zone', 'Basis'], x.sources.map((s): Cell[] => [s.no, s.tag, s.what, s.count, s.grade, s.fluid, s.state, s.t, f(s.p), s.density, s.mag === null ? '-' : MAG[s.mag], s.zones, s.basis]), 'Sources of release'),
      table(['Item', 'Equipment', 'Quantity', 'Zone', 'Set by', 'Protection level', 'Suitable types', 'Marking to ask for'], x.items.map((i): Cell[] => [i.tag, i.what, i.count, zn(i.zone), i.where, i.zone === null ? 'Industrial' : EPL[i.zone].epl, i.zone === null ? 'No certificate needed' : EPL[i.zone].types, i.zone === null ? '-' : `${i.zone === 0 ? 'Ex ia' : 'Ex'} ${x.group} ${x.tclass} ${i.zone === 0 ? 'Ga' : i.zone === 1 ? 'Gb' : 'Gc'}`]), 'Electrical equipment'),
      kv([['Vessels, exchangers, air coolers', `${f(x.r.vessel)} m`], ['Pumps and heavy-gas compressors: low, moderate, high', `${x.r.pump.join(', ')} m; at grade ${x.r.grade.join(', ')} m`], ['Light-gas compressors: low, moderate, high', `${x.r.light.join(', ')} m around, ${x.r.lightUp.join(', ')} m above`], ['Tank vents', `Zone 1 ${f(x.r.vent1)} m, Zone 2 ${f(x.r.vent2)} m`], ['Tank shell and roof', `${f(x.r.shell)} m`], ['Flanged joints and valves', `${f(x.r.joint)} m, light gas ${f(x.r.jointLight)} m`], ['Release size', 'Moderate from 100 psi or 100 US gpm, high above 500 psi or 500 US gpm'], ['Temperature limit', `${x.tclass}: ${T_LIMIT[x.tclass]} degC`]], 'Distances used')] : []),
    note('Classified by the source-of-release method with typical distances as found in NFPA 497, API RP 505 and IEC 60079-10-1 practice. Confirm the distances, ventilation and substance data with the area classification team. Drains, sample points, pits and temporary openings need to be added.')] };
}
