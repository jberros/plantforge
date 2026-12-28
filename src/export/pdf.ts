/** Vector PDF output for drawings and documents. */
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import type { Project } from '../core/types';
import { LAYERS, type Sheet } from '../drawings/ir';
import type { Doc } from '../docs/doc';
import { docItem } from '../docs/register';

const MM_PT = 2.834646;
/** Characters outside the built-in PDF fonts are replaced so that text never turns to noise */
const safe = (s: string) => s.replace(/[\u2013\u2014]/g, '-').replace(/[^\x00-\xff]/g, '?');
function drawSheet(d: jsPDF, s: Sheet) {
  d.setLineJoin('round'); d.setLineCap('round');
  for (const p of s.prims) {
    const [col, lw] = LAYERS[p.l];
    if (p.t === 'text') {
      const sz = p.h * 1.35 * MM_PT; d.setFont('helvetica', p.b ? 'bold' : 'normal'); d.setFontSize(sz); const t = safe(p.s);
      if (p.bg && !p.rot) { const w = d.getTextWidth(t), x = p.x - (p.a === 'c' ? w / 2 : p.a === 'r' ? w : 0); d.setFillColor('#ffffff'); d.rect(x - 0.4, p.y - p.h * 1.1, w + 0.8, p.h * 1.35, 'F'); }
      d.setTextColor(col);
      if (p.rot) { const a = -p.rot * Math.PI / 180, w = d.getTextWidth(t), k = p.a === 'c' ? w / 2 : p.a === 'r' ? w : 0; d.text(t, p.x - k * Math.cos(a), p.y + k * Math.sin(a), { angle: -p.rot }); }
      else d.text(t, p.x, p.y, { align: ({ l: 'left', c: 'center', r: 'right' } as const)[p.a ?? 'l'] });
      continue;
    }
    d.setDrawColor(col); d.setLineWidth(p.w ?? lw); d.setLineDashPattern(p.dash ? [2, 1.4] : [], 0); if (p.fill) d.setFillColor(p.fill);
    const st = p.fill ? 'FD' : 'S';
    if (p.t === 'circle') d.circle(p.c[0], p.c[1], p.r, st);
    else if (p.pts.length === 2) d.line(...p.pts[0], ...p.pts[1]);
    else d.lines(p.pts.slice(1).map((q, i) => [q[0] - p.pts[i][0], q[1] - p.pts[i][1]]), p.pts[0][0], p.pts[0][1], [1, 1], st, !!p.closed);
  }
  d.setLineDashPattern([], 0);
}
export function sheetsPdf(sheets: Sheet[]): ArrayBuffer {
  let d: jsPDF | null = null;
  for (const s of sheets) { const o = s.w > s.h ? 'landscape' : 'portrait'; if (!d) d = new jsPDF({ unit: 'mm', format: [s.w, s.h], orientation: o, compress: true }); else d.addPage([s.w, s.h], o); drawSheet(d, s); }
  return d!.output('arraybuffer');
}

export function docPdf(p: Project, doc: Doc): ArrayBuffer {
  const land = !!doc.landscape, d = new jsPDF({ unit: 'mm', format: land ? 'a3' : 'a4', orientation: land ? 'landscape' : 'portrait', compress: true });
  const W = d.internal.pageSize.getWidth(), H = d.internal.pageSize.getHeight(), m = 15, it = docItem(p, doc.key); let y = 34;
  const last = () => (d as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY;
  const room = (h: number) => { if (y + h > H - 18) { d.addPage(); y = 34; } };
  const text = (s: string, size: number, o: { b?: boolean; col?: string; ind?: number; gap?: number } = {}) => { d.setFont('helvetica', o.b ? 'bold' : 'normal'); d.setFontSize(size); const ls = d.splitTextToSize(safe(s), W - 2 * m - (o.ind ?? 0)) as string[], lh = size * 0.46; for (const l of ls) { room(lh); d.setFont('helvetica', o.b ? 'bold' : 'normal'); d.setFontSize(size); d.setTextColor(o.col ?? '#16181d'); d.text(l, m + (o.ind ?? 0), y); y += lh; } y += o.gap ?? 2; };
  const st = { font: 'helvetica' as const, fontSize: 8, cellPadding: 1.4, lineColor: '#c3c9d1', lineWidth: 0.1, textColor: '#16181d', overflow: 'linebreak' as const };
  for (const [i, b] of doc.blocks.entries()) {
    const next = doc.blocks[i + 1]?.t; // keep headings with the start of a table
    if (b.t === 'h') { room(next === 'table' || next === 'kv' ? 38 : 20); y += b.level === 1 ? 3 : 1; text(b.s, b.level === 1 ? 13 : 11, { b: true }); }
    else if (b.t === 'p') text(b.s, 10, { gap: 3 }); else if (b.t === 'note') text(b.s, 9, { col: '#9a3412', gap: 3 });
    else if (b.t === 'ul') { for (const i of b.items) { room(6); d.setFontSize(10); d.setTextColor('#16181d'); d.text('\u2022', m + 1, y); text(i, 10, { ind: 5, gap: 0.8 }); } y += 2; }
    else {
      if (b.title) { room(28); text(b.title, 10.5, { b: true, gap: 0 }); }
      room(20); const kv = b.t === 'kv', head = kv ? [] : [b.head.map(safe)], body = (kv ? b.rows : b.rows).map(r => r.map(c => safe(typeof c === 'number' ? c.toLocaleString('en-US') : c)));
      const wide = !kv && b.head.length > 12; autoTable(d, { startY: y, head, body, margin: { left: m, right: m, top: 34, bottom: 18 }, theme: 'grid', styles: { ...st, fontSize: wide ? 6.5 : 8 }, headStyles: { fillColor: '#e8ebef', textColor: '#16181d', fontStyle: 'bold', lineColor: '#c3c9d1', lineWidth: 0.1 }, ...(kv ? { columnStyles: { 0: { cellWidth: land ? 80 : 55, fontStyle: 'bold' as const } } } : {}) }); y = last() + 7;
    }
  }
  const n = d.getNumberOfPages();
  for (let i = 1; i <= n; i++) {
    d.setPage(i); d.setDrawColor('#16181d'); d.setLineWidth(0.4); d.line(m, 26, W - m, 26); d.line(m, H - 13, W - m, H - 13); d.setTextColor('#16181d');
    d.setFont('helvetica', 'bold'); d.setFontSize(13); d.text(safe(doc.title).slice(0, land ? 120 : 62), m, 16); d.setFont('helvetica', 'normal'); d.setFontSize(8.5); d.text(safe(`${p.number}  ${p.name}  |  ${p.client}`), m, 22);
    d.text(`${it?.number ?? doc.key}   Rev ${it?.control.rev ?? 'A'}   ${it?.control.status ?? ''}`, W - m, 22, { align: 'right' });
    d.setFontSize(7.5); d.text('Preliminary. For review by a qualified engineer before use.', m, H - 8.5); d.text(`Page ${i} of ${n}`, W - m, H - 8.5, { align: 'right' });
  }
  return d.output('arraybuffer');
}
