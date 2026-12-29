import type { Project } from '../core/types';
import type { Sheet } from './ir';
import { pfd } from './pfd';
import { pid, pidItems } from './pid';
import { plotPlan } from './layout';
import { isometric, legByKey } from './iso';
import { pumpCurve } from './curve';
import { tankFarmLayout, tankGa } from './tanks';
import { hydrantDetails, hydrantLayout, hydrantPid, recoveryPid } from './avia';
import { architecture, controlRoom, instrumentLayout, logicDiagram, loopDiagram, operatorScreen } from './control';
import { buildingPlans, siteLayout, utilityDiagram } from './site';
import { singleLine } from './sld';
import { hacPlan, hacSections } from './hac';
import { detectionLayout, fireLayout, foamPid, pumpStationPid, ringPid } from './fire';
/** Any drawing by register key; null when the key is not a drawing. */
export function getSheet(p: Project, key: string): Sheet | null {
  const [k, sub] = key.split(':');
  if (k === 'PFD') return pfd(p); if (k === 'PLOT') return plotPlan(p); if (k === 'SLD') return singleLine(p);
  if (k === 'PID') { const e = pidItems(p).find(x => x.tag === sub); return e ? pid(p, e.id) : null; }
  if (k === 'ISO') return p.lines.some(l => l.id === sub.split('~')[0]) && legByKey(p, sub) ? isometric(p, sub) : null;
  if (k === 'FPL') return fireLayout(p); if (k === 'FGL') return detectionLayout(p); if (k === 'FWP') return pumpStationPid(p); if (k === 'FWR') return ringPid(p); if (k === 'FFP') return foamPid(p);
  if (k === 'TKF') return tankFarmLayout(p); if (k === 'TKG') return tankGa(p, sub);
  if (k === 'AHL') return hydrantLayout(p); if (k === 'AHP') return hydrantPid(p); if (k === 'AHT') return hydrantDetails(p); if (k === 'AVP') return recoveryPid(p);
  if (k === 'ARC') return architecture(p); if (k === 'LOG') return logicDiagram(p); if (k === 'HMI') return operatorScreen(p); if (k === 'CRL') return controlRoom(p); if (k === 'INL') return instrumentLayout(p); if (k === 'LOOP') return loopDiagram(p, sub);
  if (k === 'SIT') return siteLayout(p); if (k === 'BLD') return buildingPlans(p); if (k === 'UTW') return utilityDiagram(p);
  if (k === 'HAC') return hacPlan(p); if (k === 'HACS') return hacSections(p);
  if (k === 'HYD') return pumpCurve(p, sub);
  return null;
}
