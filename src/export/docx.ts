/** Word output */
import { AlignmentType, BorderStyle, Document, Footer, Header, HeadingLevel, LevelFormat, Packer, PageNumber, PageOrientation, Paragraph, ShadingType, Table, TableCell, TableRow, TextRun, WidthType } from 'docx';
import type { Project } from '../core/types';
import type { Cell, Doc } from '../docs/doc';
import { docItem } from '../docs/register';

export function wordDoc(p: Project, doc: Doc): Document {
  const land = !!doc.landscape, it = docItem(p, doc.key), W = (land ? 23811 : 11906) - 2 * 1020, line = { style: BorderStyle.SINGLE, size: 4, color: 'C3C9D1' }, borders = { top: line, bottom: line, left: line, right: line };
  const kids: (Paragraph | Table)[] = [new Paragraph({ heading: HeadingLevel.TITLE, children: [new TextRun(doc.title)] }), new Paragraph({ spacing: { after: 240 }, children: [new TextRun({ text: `${it?.number ?? doc.key}   Rev ${it?.control.rev ?? 'A'}   ${it?.control.status ?? ''}`, color: '5B6470' })] })];
  const tbl = (head: string[] | null, rows: Cell[][]) => {
    const n = head?.length ?? 2, need = Array.from({ length: n }, (_, i) => Math.min(40, Math.max(n > 12 ? 6 : 9, ...[head?.[i] ?? '', ...rows.map(r => r[i] ?? '')].map(c => String(c).length)))), sum = need.reduce((a, b) => a + b, 0), w = head ? need.map(x => Math.floor(x / sum * W)) : [Math.floor(W * 0.34), Math.floor(W * 0.66)], sz = n > 12 ? 13 : n > 7 ? 15 : 18;
    const cell = (c: Cell, i: number, h: boolean) => new TableCell({ borders, width: { size: w[i], type: WidthType.DXA }, margins: { top: 50, bottom: 50, left: 80, right: 80 }, ...(h && { shading: { fill: 'E8EBEF', type: ShadingType.CLEAR, color: 'auto' } }), children: [new Paragraph({ alignment: typeof c === 'number' ? AlignmentType.RIGHT : AlignmentType.LEFT, children: [new TextRun({ text: typeof c === 'number' ? c.toLocaleString('en-US') : c, bold: h, size: sz })] })] });
    return new Table({ width: { size: w.reduce((a, b) => a + b, 0), type: WidthType.DXA }, columnWidths: w, rows: [...(head ? [new TableRow({ tableHeader: true, cantSplit: true, children: head.map((c, i) => cell(c, i, true)) })] : []), ...rows.map(r => new TableRow({ cantSplit: true, children: r.map((c, i) => cell(c, i, !head && !i)) }))] });
  };
  for (const b of doc.blocks) {
    if (b.t === 'h') kids.push(new Paragraph({ heading: b.level === 1 ? HeadingLevel.HEADING_1 : HeadingLevel.HEADING_2, children: [new TextRun(b.s)] }));
    else if (b.t === 'p') kids.push(new Paragraph({ spacing: { after: 140 }, children: [new TextRun(b.s)] })); else if (b.t === 'note') kids.push(new Paragraph({ spacing: { before: 80, after: 140 }, children: [new TextRun({ text: b.s, color: '9A3412' })] }));
    else if (b.t === 'ul') b.items.forEach(i => kids.push(new Paragraph({ numbering: { reference: 'bul', level: 0 }, children: [new TextRun(i)] })));
    else { if (b.title) kids.push(new Paragraph({ keepNext: true, spacing: { before: 160, after: 80 }, children: [new TextRun({ text: b.title, bold: true })] })); kids.push(b.t === 'kv' ? tbl(null, b.rows) : tbl(b.head, b.rows), new Paragraph({ spacing: { after: 120 }, children: [] })); }
  }
  const hs = (size: number, before: number) => ({ run: { size, bold: true, color: '16181D', font: 'Arial' }, paragraph: { spacing: { before, after: 120 }, keepNext: true } });
  return new Document({
    creator: p.contractor, title: doc.title, styles: { default: { document: { run: { font: 'Arial', size: 20 } }, title: hs(36, 0), heading1: hs(26, 280), heading2: hs(22, 200) } },
    numbering: { config: [{ reference: 'bul', levels: [{ level: 0, format: LevelFormat.BULLET, text: '\u2022', alignment: AlignmentType.LEFT, style: { paragraph: { indent: { left: 460, hanging: 260 }, spacing: { after: 60 } } } }] }] },
    sections: [{ properties: { page: { size: land ? { width: 16838, height: 23811, orientation: PageOrientation.LANDSCAPE } : { width: 11906, height: 16838 }, margin: { top: 1300, bottom: 1100, left: 1020, right: 1020 } } }, headers: { default: new Header({ children: [new Paragraph({ children: [new TextRun({ text: `${p.number}  ${p.name}  |  ${p.client}`, size: 16, color: '5B6470' })] })] }) }, footers: { default: new Footer({ children: [new Paragraph({ children: [new TextRun({ text: 'Preliminary. For review by a qualified engineer before use.   Page ', size: 15, color: '5B6470' }), new TextRun({ children: [PageNumber.CURRENT, ' of ', PageNumber.TOTAL_PAGES], size: 15, color: '5B6470' })] })] }) }, children: kids }],
  });
}
export const docxBlob = (p: Project, doc: Doc) => Packer.toBlob(wordDoc(p, doc));
export const docxBuffer = (p: Project, doc: Doc) => Packer.toArrayBuffer(wordDoc(p, doc));
