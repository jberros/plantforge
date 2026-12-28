/** Electrical single-line diagram built from the load list. */
import type { Project } from '../core/types';
import { loads, transformer } from '../docs/lists';
import { Pen, frame, type Sheet } from './ir';
import { titleBlock } from '../docs/register';

export function singleLine(p: Project): Sheet {
  const W = 594, H = 420, pen = new Pen(), tb = titleBlock(p, 'SLD', 'Electrical single-line diagram'); frame(pen, W, H, tb);
  const ls = loads(p), mv = ls.filter(l => l.kv > 1), lv = ls.filter(l => l.kv <= 1), t = transformer(p), b = p.basis;
  const breaker = (x: number, y: number, s = '') => { pen.rect(x - 2, y - 3, 4, 6, 'EQUIP', { w: 0.35, fill: '#ffffff' }).line(x - 2, y - 3, x + 2, y + 3, 'EQUIP', { w: 0.25 }); if (s) pen.text(x + 4, y + 1, s, 2.2); };
  const feeder = (x: number, y: number, l: (typeof ls)[number]) => {
    pen.line(x, y, x, y + 14).line(x, y + 14, x, y + 34); breaker(x, y + 14); if (l.vsd) pen.rect(x - 4, y + 23, 8, 8, 'EQUIP', { w: 0.35, fill: '#ffffff' }).line(x - 4, y + 31, x + 4, y + 23, 'EQUIP', { w: 0.25 }); else pen.circle(x, y + 26, 2.4, 'EQUIP', { w: 0.35, fill: '#ffffff' });
    pen.line(x, y + 34, x, y + 40); if (l.motor) pen.circle(x, y + 46, 6, 'EQUIP', { fill: '#ffffff' }).text(x, y + 47.4, 'M', 3.6, 'c'); else pen.poly([[x - 3, y + 40], [x + 3, y + 40], [x, y + 46]], 'EQUIP', { closed: true });
    pen.text(x + 0.9, y + 56, l.tag, 2.3, 'r', { rot: -90, b: true }).text(x + 4.2, y + 56, `${l.rated} kW${l.duty === 'Standby' ? ', standby' : l.duty === 'Fire only' ? ', fire' : ''}`, 2, 'r', { rot: -90 });
  };
  const row = (y: number, items: typeof ls, x0: number, x1: number, name: string) => {
    pen.line(x0, y, x1, y, 'EQUIP', { w: 1.2 }).text(x0, y - 2.6, name, 2.8, 'l', { b: true }); const n = items.length, d = Math.min(26, (x1 - x0 - 20) / Math.max(1, n)); items.forEach((l, i) => feeder(x0 + 14 + i * d, y, l));
  };
  const cx = 200; pen.text(cx + 6, 34, 'Incoming supply', 2.8, 'l').arrow(cx, 40, 0, 1, 4, 'EQUIP').line(cx, 28, cx, 62); breaker(cx, 52, `Main incomer, ${b.voltageMV / 1000} kV`);
  const y1 = 70; row(y1, mv, 60, mv.length ? 420 : 340, `MV SWITCHGEAR  ${b.voltageMV / 1000} kV, 3 ph, ${b.frequency} Hz`);
  const tx = mv.length ? 330 : 200, yT = y1; pen.line(tx, yT, tx, yT + 36); breaker(tx, yT + 14); pen.circle(tx, yT + 41, 6).circle(tx, yT + 50, 6).line(tx, yT + 56, tx, 200); breaker(tx, yT + 80, 'LV incomer'); pen.text(tx + 10, yT + 44, `TR-${p.area + 1}`, 2.8, 'l', { b: true }).text(tx + 10, yT + 49, `${t.kva} kVA, ${b.voltageMV / 1000} / ${b.voltageLV / 1000} kV, Dyn11`, 2.4);
  row(200, lv, 30, 560, `MOTOR CONTROL CENTRE MCC-${p.area + 1}  ${b.voltageLV} V, 3 ph, ${b.frequency} Hz`);
  const n = ['1. Transformer sized on calculated demand with 25 % margin.', '2. Protection, metering, cable sizes, fault levels and earthing are not shown.', '3. Standby motors are connected but excluded from demand. The fire pump is included.', `4. LV demand ${Math.round(t.demand)} kVA. MV connected ${Math.round(mv.reduce((s, l) => s + l.rated, 0))} kW.`];
  pen.text(16, 368, 'NOTES', 2.6, 'l', { b: true }); n.forEach((s, i) => pen.text(16, 373 + i * 4.2, s, 2.3));
  return { key: 'SLD', w: W, h: H, prims: pen.prims, tb };
}
