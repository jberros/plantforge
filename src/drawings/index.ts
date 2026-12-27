import type { Project } from '../core/types';
import type { Sheet } from './ir';
import { pfd } from './pfd';
import { pid, pidItems } from './pid';
import { plotPlan } from './layout';
import { isometric } from './iso';
import { singleLine } from './sld';
/** Any drawing by register key; null when the key is not a drawing. */
export function getSheet(p: Project, key: string): Sheet | null {
  const [k, sub] = key.split(':');
  if (k === 'PFD') return pfd(p); if (k === 'PLOT') return plotPlan(p); if (k === 'SLD') return singleLine(p);
  if (k === 'PID') { const e = pidItems(p).find(x => x.tag === sub); return e ? pid(p, e.id) : null; }
  if (k === 'ISO') return p.lines.some(l => l.id === sub) ? isometric(p, sub) : null;
  return null;
}
