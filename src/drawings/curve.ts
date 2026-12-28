/** Pump and system curve for one pump, with NPSH figures. */
import type { Project } from '../core/types';
import { pumpHydraulics } from '../core/hydraulics';
import { sig } from '../core/calc';
import { Pen, frame, type Sheet } from './ir';
import { titleBlock } from '../docs/register';

const nice = (x: number) => { const e = 10 ** Math.floor(Math.log10(x)); return [1, 2, 2.5, 5, 10].map(k => k * e).find(k => k >= x)!; };
export function pumpCurve(p: Project, tag: string): Sheet | null {
  const h = pumpHydraulics(p).find(q => q.pump.tag === tag); if (!h) return null;
  const W = 420, H = 297, pen = new Pen(), tb = titleBlock(p, `HYD:${tag}`, `Pump and system curve, ${h.pump.fullTag} ${h.pump.service}`); frame(pen, W, H, tb, true);
  const x0 = 34, y0 = 212, w = 220, ht = 170, qs = nice(h.q * 1.5 / 6), qm = qs * 6, lo = Math.min(0, h.static), hs = nice((h.shutoff * 1.08 - lo) / 7), h0 = Math.floor(lo / hs) * hs, hm = h0 + hs * Math.ceil((h.shutoff * 1.08 - h0) / hs), X = (q: number) => x0 + q / qm * w, Y = (v: number) => y0 - (v - h0) / (hm - h0) * ht;
  for (let i = 0; i <= 6; i++) { pen.line(X(i * qs), y0, X(i * qs), y0 - ht, 'GRID').text(X(i * qs), y0 + 4.5, sig(i * qs), 2.2, 'c'); }
  for (let v = h0; v <= hm + 1e-6; v += hs) pen.line(x0, Y(v), x0 + w, Y(v), 'GRID').text(x0 - 2, Y(v) + 0.8, sig(v), 2.2, 'r');
  pen.rect(x0, y0 - ht, w, ht, 'FRAME', { w: 0.35 }).text(x0 + w / 2, y0 + 10, 'Flow, m3/h', 2.6, 'c').text(x0 - 13, y0 - ht / 2, 'Head, m', 2.6, 'c', { rot: -90 });
  const plot = (f: (q: number) => number, l: 'PROCESS' | 'SIGNAL', to: number) => { const pts: [number, number][] = []; for (let i = 0; i <= 40; i++) { const q = to * i / 40, v = f(q); if (v <= hm && v >= h0) pts.push([X(q), Y(v)]); } pen.poly(pts, l, { w: 0.7 }); return pts; };
  const a = plot(h.curve, 'PROCESS', Math.min(qm, h.q * 1.4)), b = plot(h.system, 'SIGNAL', Math.min(qm, h.q * 1.4));
  pen.text(a[2][0] + 2, a[2][1] - 2.5, 'Pump, assumed shape', 2.4, 'l', { l: 'PROCESS', b: true, bg: true }); if (b.length) pen.text(b[2][0] + 2, b[2][1] - 2.5, 'System with control valve', 2.4, 'l', { l: 'SIGNAL', b: true, bg: true });
  pen.circle(X(h.q), Y(h.head), 1.4, 'EQUIP', { fill: '#111111' }).text(X(h.q) + 3, Y(h.head) - 3, `Rated ${sig(h.q)} m3/h, ${sig(h.head)} m`, 2.4, 'l', { b: true, bg: true });
  let y = 16; pen.text(268, y, 'CALCULATION', 2.8, 'l', { b: true }); y += 1.6; pen.line(268, y, 412, y, 'FRAME', { w: 0.2 });
  for (const r of h.calc.rows) { y += 5; pen.text(268, y, r.label, 2.1, 'l', { l: 'DIM' }).text(364, y, `${r.value} ${r.unit ?? ''}`, 2.2, 'l', { b: /available|Margin/.test(r.label) }); if (r.note) { y += 3.1; pen.text(271, y, r.note, 1.7, 'l', { l: 'DIM' }); } }
  y += 8; pen.text(268, y, h.ok ? 'NPSH margin is adequate.' : 'NPSH MARGIN IS TOO SMALL.', 2.6, 'l', { b: true, l: h.ok ? 'TEXT' : 'NOTE' });
  ['Pump curve is a parabola with shut-off at 120 % of rated head; replace it with the vendor curve.', 'System curve passes through the rated point, so it includes the control valve.', 'Friction uses the routed pipe length and equivalent lengths for fittings.'].forEach((s, i) => pen.text(14, 268 + i * 3.8, `${i + 1}. ${s}`, 2));
  return { key: `HYD:${tag}`, w: W, h: H, prims: pen.prims, tb };
}
