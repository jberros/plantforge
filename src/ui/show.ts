import type { RegItem } from '../docs/register';
import type { Go, Tab } from './App';
const PAGE: Record<string, Tab> = { PFD: 'pfd', PLOT: 'layout', M3D: 'model', PID: 'pid', RELIEF: 'relief', FPL: 'fire', FGL: 'fire', FWP: 'fire', FWR: 'fire', FFP: 'fire', HAC: 'areas', HACS: 'areas', TKF: 'tanks', TKG: 'tanks', AHL: 'apron', AHP: 'apron', AHT: 'apron', AVP: 'apron', SIT: 'site', BLD: 'site', UTW: 'site', ARC: 'control', LOG: 'control', HMI: 'control', CRL: 'control', INL: 'control', LOOP: 'control', REV: 'reviews', ISO: 'iso' };
/** Opens a document on the page where it is drawn or edited */
export const showDoc = (go: Go, i: RegItem) => { const t = PAGE[i.type.key]; if (t) go(t); else go('docs', undefined, i.key); };
