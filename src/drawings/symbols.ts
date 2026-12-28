import type { EqType, InstLoc, LineItem } from '../core/types';
import { CATALOG } from '../core/catalog';
import type { Pen } from './ir';

const W = '#ffffff';
/** Equipment symbol centred on the pen origin */
export function drawEquipment(p: Pen, t: EqType, label = '', roof = 0, kind = 0) {
  const { w, h } = CATALOG[t], x = w / 2, y = h / 2;
  switch (t) {
    case 'bl_in': case 'bl_out': p.poly([[-x, -y], [x - 6, -y], [x, 0], [x - 6, y], [-x, y]], 'EQUIP', { closed: true, w: 0.35, fill: W }); break;
    case 'tee': p.circle(0, 0, 1, 'PROCESS', { fill: '#1b4f9c' }); break;
    case 'vessel_v': case 'filter': {
      const c = x * 0.5;
      p.line(-x, -y + c, -x, y - c).line(x, -y + c, x, y - c).arc(0, -y + c, x, c, 180, 360).arc(0, y - c, x, c, 0, 180);
      p.line(-x, -y + c, x, -y + c, 'EQUIP', { w: 0.18 }).line(-x, y - c, x, y - c, 'EQUIP', { w: 0.18 });
      if (t === 'vessel_v') { p.rect(-x, -y + c + 5, w, 3, 'EQUIP', { w: 0.18 }); for (let i = -x + 1; i < x - 2; i += 3) p.line(i, -y + c + 8, i + 3, -y + c + 5, 'EQUIP', { w: 0.13 }); }
      else if (kind === 2) { // coalescers low, separators high, water sump
        p.line(-x, 2, x, 2, 'EQUIP', { w: 0.25 }); for (const i of [-5, 0, 5]) p.rect(i - 1.5, -y + c + 4, 3, y - c - 4, 'EQUIP', { w: 0.18 }); p.line(-x, y - c - 4, x, y - c - 4, 'EQUIP', { w: 0.18, dash: true }).text(0, y - c + 2, 'W', 1.4, 'c').line(0, y, 0, y + 3, 'EQUIP', { w: 0.3 });
      } else for (let i = -2; i <= 2; i++) p.line(i * 3, -y + c + 3, i * 3, y - c - 3, 'EQUIP', { w: 0.18, dash: true });
      break;
    }
    case 'vessel_h': {
      const c = y * 0.5;
      p.line(-x + c, -y, x - c, -y).line(-x + c, y, x - c, y).arc(-x + c, 0, c, y, 90, 270).arc(x - c, 0, c, y, -90, 90);
      p.line(-x + c, -y, -x + c, y, 'EQUIP', { w: 0.18 }).line(x - c, -y, x - c, y, 'EQUIP', { w: 0.18 }).line(-x + c, 2, x - c, 2, 'EQUIP', { w: 0.18, dash: true });
      break;
    }
    case 'column': {
      const c = x * 0.5;
      p.line(-x, -y + c, -x, y - c).line(x, -y + c, x, y - c).arc(0, -y + c, x, c, 180, 360).arc(0, y - c, x, c, 0, 180);
      for (let i = -y + c + 8, k = 0; i < y - c - 20; i += 7, k++) { const s = k % 2 ? 1 : -1; p.line(-x * s, i, x * 0.55 * s, i, 'EQUIP', { w: 0.2 }).line(x * 0.55 * s, i - 1.5, x * 0.55 * s, i + 4, 'EQUIP', { w: 0.2 }); }
      break;
    }
    case 'tank':
      if (roof === 2) { p.poly([[-x, -y + 4], [-x, y]], 'EQUIP').line(x, -y + 4, x, y).line(-x - 2, y, x + 2, y, 'EQUIP', { w: 0.7 }).line(-x - 2, -y + 7, -x, -y + 7).line(x, -y + 7, x + 2, -y + 7).rect(-x + 1, -y + 16, 8, 3, 'EQUIP', { w: 0.35, fill: W }).rect(x - 9, -y + 16, 8, 3, 'EQUIP', { w: 0.35, fill: W }).line(-x + 9, -y + 18, x - 9, -y + 18, 'EQUIP', { w: 0.35 }).line(-x + 1.5, -y + 5, x * 0.2, -y + 17, 'EQUIP', { w: 0.25 }); break; }
      if (roof === 1) p.rect(-x + 1, -y + 16, 2 * x - 2, 2, 'EQUIP', { w: 0.35, fill: W });
      p.line(-x, -y + 8, -x, y).line(x, -y + 8, x, y).line(-x - 2, y, x + 2, y, 'EQUIP', { w: 0.7 }).poly([[-x, -y + 8], [0, -y], [x, -y + 8]], 'EQUIP', { closed: true });
      if (!roof) p.line(-x, -y + 16, x, -y + 16, 'EQUIP', { w: 0.18, dash: true }); break;
    case 'tank_h': p.rect(-x, -y, w, h, 'EQUIP', { fill: W }).rect(-x + 1.4, -y + 1.4, w - 2.8, h - 2.8, 'EQUIP', { w: 0.2 }).line(-x + 1.4, -3, x - 1.4, -3, 'EQUIP', { w: 0.18, dash: true }); for (const i of [-1, 1]) p.poly([[i * x * 0.6 - 4, y], [i * x * 0.6 - 5, y + 4], [i * x * 0.6 + 5, y + 4], [i * x * 0.6 + 4, y]], 'EQUIP', { w: 0.3 }); break;
    case 'load': case 'unload': { // road tanker on its bay
      const s = t === 'load' ? 1 : -1; p.line(-x, y, x, y, 'EQUIP', { w: 0.7 }).rect(s > 0 ? -x : x - 7, -2, 7, y + 2, 'EQUIP', { w: 0.4, fill: W }).poly([[s * (-x + 7), -1], [s * (-x + 11), -5], [s * (-x + 14), 1]], 'EQUIP', { w: 0.35 });
      p.arc(s * 0.5 - 6, -1, 3, 6, 90, 270).arc(s * 0.5 + 8, -1, 3, 6, -90, 90).line(s * 0.5 - 6, -7, s * 0.5 + 8, -7).line(s * 0.5 - 6, 5, s * 0.5 + 8, 5).rect(s > 0 ? 13 : -20, -4, 7, 9, 'EQUIP', { w: 0.35 }); for (const i of [-5, 0, 9, 17]) p.circle(s * i + (s > 0 ? 0 : 1), 8.5, 2.2, 'EQUIP', { w: 0.35, fill: W }); break; }
    case 'pump': p.circle(0, 0, 9, 'EQUIP', { fill: W }).poly([[-5.8, 6.9], [-10, 12], [10, 12], [5.8, 6.9]]).line(4, -9, 4, -8.06).line(-9, 0, 0, 0, 'EQUIP', { w: 0.2 }).circle(0, 0, 1.6, 'EQUIP', { w: 0.2 }); break;
    case 'compressor': p.poly([[-x, -5], [x, -y], [x, y], [-x, 5]].map(q => [q[0] === -x ? -x : x, q[1]]) as [number, number][], 'EQUIP', { closed: true, fill: W }); p.line(0, 13 * 0.7, 0, y + 2, 'EQUIP', { w: 0.3 }).circle(0, y + 5, 3.4, 'EQUIP', { fill: W, w: 0.3 }).text(0, y + 6.1, 'M', 2.6, 'c'); break;
    case 'hx':
      p.rect(-x + 5, -y, w - 10, h, 'EQUIP', { fill: W }).arc(-x + 5, 0, 5, y, 90, 270).arc(x - 5, 0, 5, y, -90, 90);
      p.line(-x, 0, -x + 7, 0, 'EQUIP', { w: 0.25 }).poly([[-x + 7, 0], [-x + 11, -5], [-x + 17, 5], [-x + 23, -5], [-x + 29, 5], [-x + 34, -4], [x - 7, 0], [x, 0]], 'EQUIP', { w: 0.3 }); break;
    case 'aircooler':
      p.rect(-x + 3, -y, w - 6, 9, 'EQUIP', { fill: W }).poly([[-x, -5], [-x + 6, -5], [-x + 10, -9], [-x + 15, -2.5], [-x + 20, -9], [-x + 25, -2.5], [-x + 30, -9], [-x + 35, -2.5], [x - 6, -5], [x, -5]], 'EQUIP', { w: 0.3 });
      p.poly([[-x + 3, -y + 9], [-8, 5], [8, 5], [x - 3, -y + 9]], 'EQUIP', { w: 0.3 }).arc(-4, 7, 4, 1.4, 0, 360, 'EQUIP', { w: 0.3 }).arc(4, 7, 4, 1.4, 0, 360, 'EQUIP', { w: 0.3 }).line(0, 7, 0, y + 1); break;
    case 'heater':
      p.poly([[-x, y], [-x, -6], [-6, -18], [-6, -y], [6, -y], [6, -18], [x, -6], [x, y]], 'EQUIP', { closed: true, fill: W });
      p.poly([[-x, -6], [-10, -6], [-10, 0], [8, 0], [8, 8], [-8, 8], [-8, 14], [10, 14], [10, 8], [x, 8]], 'EQUIP', { w: 0.3 }).poly([[-13, y], [-10, y - 8], [-7, y]], 'EQUIP', { w: 0.3 }).poly([[7, y], [10, y - 8], [13, y]], 'EQUIP', { w: 0.3 }); break;
    case 'reactor': {
      const c = 8, r = x - 4;
      p.line(-r, -y + c + 4, -r, y - c).line(r, -y + c + 4, r, y - c).arc(0, -y + c + 4, r, c, 180, 360).arc(0, y - c, r, c, 0, 180);
      p.poly([[-r, -10], [-x, -10], [-x, y - c]], 'EQUIP', { w: 0.35 }).poly([[r, -10], [x, -10], [x, y - c]], 'EQUIP', { w: 0.35 }).arc(0, y - c, x, c + 3, 0, 180, 'EQUIP', { w: 0.35 });
      p.line(-10, -y, -10, -y + 7).line(10, -y, 10, -y + 7).line(0, -y + 4, 0, 12, 'EQUIP', { w: 0.35 }).line(-9, 12, 9, 12, 'EQUIP', { w: 0.8 }).line(-7, 2, 7, 2, 'EQUIP', { w: 0.6 }).circle(0, -y - 1, 3.4, 'EQUIP', { fill: W, w: 0.35 }).text(0, -y + 0.1, 'M', 2.6, 'c'); break;
    }
  }
  if (label && (t === 'bl_in' || t === 'bl_out')) p.text(-2, 1, label, 2.4, 'c');
}

/** In-line component centred at (x, y) on a horizontal run (or vertical when `v`). `flip` puts the actuator below. */
export function drawItem(p0: Pen, i: Pick<LineItem, 'kind' | 'fail'>, x: number, y: number, o: { v?: boolean; flip?: boolean; k?: number; rev?: boolean } = {}) {
  const p = p0.at(p0.ox + x * p0.k, p0.oy + y * p0.k, p0.k * (o.k ?? 1)), s = o.flip ? -1 : 1, V = o.v;
  const T = (a: number, b: number): [number, number] => V ? [b * s, a] : [a, b * s];
  const poly = (pts: [number, number][], c = true, fill?: string, w = 0.3) => p.poly(pts.map(q => T(...q)), 'INSTR', { closed: c, w, ...(fill && { fill }) });
  const body = (fill = W) => { poly([[-4, -2.3], [-4, 2.3], [0, 0]], true, fill); poly([[4, -2.3], [4, 2.3], [0, 0]], true, fill); };
  const m = o.rev ? -1 : 1;
  switch (i.kind) {
    case 'gate': body(); poly([[0, -2], [0, 2]], false); break;
    case 'globe': body(); p.circle(0, 0, 1.2, 'INSTR', { fill: '#111' }); break;
    case 'ball': body(); p.circle(0, 0, 1.4, 'INSTR', { fill: W, w: 0.3 }); break;
    case 'butterfly': poly([[-2.5, -2.3], [-2.5, 2.3]], false); poly([[2.5, -2.3], [2.5, 2.3]], false); poly([[-2.2, 1.8], [2.2, -1.8]], false); break;
    case 'check': poly([[-3, -2.3], [-3, 2.3]], false, undefined, 0.4); poly([[3, -2.3], [3, 2.3]], false, undefined, 0.4); poly([[-3 * m, -2.3], [3 * m, 2.3]], false); poly([[0.4 * m, 1.6], [3 * m, 2.3], [1.4 * m, -0.2]], true, '#111', 0.1); break;
    case 'strainer': poly([[-3.4, -2], [-3.4, 2]], false); poly([[3.4, -2], [3.4, 2]], false); poly([[-0.5, 0], [2.6, 4.4]], false); poly([[1.6, 5.1], [3.6, 3.7]], false); break;
    case 'cv': body(); poly([[0, 0], [0, -5]], false); p.poly([[-3.4, -5], [-2.6, -7], [0, -8], [2.6, -7], [3.4, -5]].map(q => T(q[0], q[1])), 'INSTR', { closed: true, fill: W, w: 0.3 }); break;
    case 'sdv': body(); poly([[0, 0], [0, -4]], false); poly([[-2.6, -4], [2.6, -4], [2.6, -8.6], [-2.6, -8.6]], true, W); if (!V) p.text(0, -5.4 * s + (s < 0 ? 2 : 0), 'S', 2.2, 'c'); break;
    case 'fe': poly([[-1, -3], [-1, 3]], false, undefined, 0.35); poly([[1, -3], [1, 3]], false, undefined, 0.35); break;
    case 'blind': p.circle(...T(-1.6, -3.2), 1.6, 'INSTR', { w: 0.3, fill: W }).circle(...T(1.6, -3.2), 1.6, 'INSTR', { w: 0.3, fill: '#111' }); poly([[0, -3], [0, 2.4]], false, undefined, 0.4); break;
  }
}

/** ISA-5.1 instrument bubble */
export function bubble(p: Pen, x: number, y: number, fn: string, loop: string, loc: InstLoc, r = 5.2) {
  if (loc === 'dcs') p.rect(x - r, y - r, 2 * r, 2 * r, 'INSTR', { fill: W });
  if (loc === 'sis') p.poly([[x, y - r * 1.35], [x + r * 1.35, y], [x, y + r * 1.35], [x - r * 1.35, y]], 'INSTR', { closed: true, fill: W });
  else p.circle(x, y, r, 'INSTR', { fill: W });
  if (loc === 'dcs') p.line(x - r, y, x + r, y, 'INSTR', { w: 0.18 });
  const s = fn.length > 4 ? 1.7 : 2.1;
  p.text(x, y - 0.8, fn, s, 'c').text(x, y + 2.7, loop, 2.1, 'c');
}
export function psvSymbol(p: Pen, x: number, y: number) {
  p.poly([[x - 2.2, y + 4], [x + 2.2, y + 4], [x, y]], 'INSTR', { closed: true, fill: W, w: 0.3 }).poly([[x + 4, y - 2.2], [x + 4, y + 2.2], [x, y]], 'INSTR', { closed: true, fill: W, w: 0.3 });
  p.poly([[x, y], [x, y - 1.2], [x - 1.5, y - 1.8], [x + 1.5, y - 2.8], [x - 1.5, y - 3.8], [x + 1.5, y - 4.8], [x, y - 5.4]], 'INSTR', { w: 0.25 });
}
