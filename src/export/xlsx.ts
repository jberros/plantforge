/** Minimal Office Open XML workbook writer: styled header rows, frozen panes, filters, numeric cells. */
import { zipSync, strToU8 } from 'fflate';
import type { Doc } from '../docs/doc';

const esc = (s: string) => s.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const col = (n: number) => { let s = ''; for (n++; n; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + (n - 1) % 26) + s; return s; };
/** Style ids: 0 body, 1 header, 2 title, 3 section, 4 number, 5 note */
const STYLES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="4"><font><sz val="10"/><name val="Arial"/></font><font><b/><sz val="10"/><name val="Arial"/></font><font><b/><sz val="14"/><name val="Arial"/></font><font><i/><sz val="9"/><color rgb="FF9A3412"/><name val="Arial"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFE8EBEF"/></patternFill></fill></fills><borders count="2"><border/><border><left style="thin"><color rgb="FFC3C9D1"/></left><right style="thin"><color rgb="FFC3C9D1"/></right><top style="thin"><color rgb="FFC3C9D1"/></top><bottom style="thin"><color rgb="FFC3C9D1"/></bottom></border></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="6"><xf fontId="0" borderId="1" applyBorder="1" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf><xf fontId="1" fillId="2" borderId="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf><xf fontId="2" applyFont="1"/><xf fontId="1" applyFont="1"/><xf numFmtId="0" fontId="0" borderId="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="top"/></xf><xf fontId="3" applyFont="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;

function sheet(doc: Doc, sub: string): string {
  const rows: string[] = [], widths: number[] = []; let r = 0, freeze = 0, filter = '';
  const tables = doc.blocks.filter(b => b.t === 'table').length;
  const row = (cells: [string | number, number][]) => { r++; rows.push(`<row r="${r}">${cells.map(([v, s], i) => { if (v === '') return s ? `<c r="${col(i)}${r}" s="${s}"/>` : `<c r="${col(i)}${r}" s="0"/>`; const n = typeof v === 'number' && Number.isFinite(v); return n ? `<c r="${col(i)}${r}" s="${s || 4}"><v>${v}</v></c>` : `<c r="${col(i)}${r}" s="${s}" t="inlineStr"><is><t xml:space="preserve">${esc(String(v))}</t></is></c>`; }).join('')}</row>`); };
  const grow = (cells: (string | number)[]) => cells.forEach((c, i) => { widths[i] = Math.min(48, Math.max(widths[i] ?? 9, String(c).length * 1.05 + 2)); });
  row([[doc.title, 2]]); row([[sub, 5]]); r++;
  for (const b of doc.blocks) {
    if (b.t === 'h' || b.t === 'p') row([[b.s, b.t === 'h' ? 3 : 5]]); else if (b.t === 'note') row([[b.s, 5]]); else if (b.t === 'ul') b.items.forEach(i => row([[i, 5]]));
    else {
      if (b.title) row([[b.title, 3]]);
      if (b.t === 'table') { row(b.head.map(h => [h, 1])); grow(b.head); const h = r; b.rows.forEach(c => { row(c.map(v => [typeof v === 'string' && /^-?\d{1,3}(,\d{3})+(\.\d+)?$|^-?\d+(\.\d+)?$/.test(v) ? Number(v.replace(/,/g, '')) : v, 0])); grow(c); }); if (tables === 1) { freeze = h; if (b.rows.length) filter = `<autoFilter ref="A${h}:${col(b.head.length - 1)}${r}"/>`; } }
      else b.rows.forEach(c => { row([[c[0], 1], [c[1], 0]]); grow(c); });
      r++;
    }
  }
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetPr><pageSetUpPr fitToPage="1"/></sheetPr><sheetViews><sheetView workbookViewId="0">${freeze ? `<pane ySplit="${freeze}" topLeftCell="A${freeze + 1}" activePane="bottomLeft" state="frozen"/>` : ''}</sheetView></sheetViews>${widths.length ? `<cols>${widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w.toFixed(1)}" customWidth="1"/>`).join('')}</cols>` : ''}<sheetData>${rows.join('')}</sheetData>${filter}<pageSetup paperSize="8" orientation="landscape" fitToWidth="1" fitToHeight="0"/></worksheet>`;
}

export function workbook(docs: Doc[], sub: string): Uint8Array {
  const used = new Set<string>(), names = docs.map(d => { const b = d.title.replace(/[\\/?*[\]:]/g, ' ').slice(0, 28).trim(); let n = b, i = 2; while (used.has(n.toLowerCase())) n = `${b.slice(0, 26)} ${i++}`; used.add(n.toLowerCase()); return n; });
  const X = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>', R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships', P = 'http://schemas.openxmlformats.org/package/2006';
  const f: Record<string, Uint8Array> = {
    '[Content_Types].xml': strToU8(`${X}<Types xmlns="${P}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${docs.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}</Types>`),
    '_rels/.rels': strToU8(`${X}<Relationships xmlns="${P}/relationships"><Relationship Id="rId1" Type="${R}/officeDocument" Target="xl/workbook.xml"/></Relationships>`),
    'xl/workbook.xml': strToU8(`${X}<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="${R}"><sheets>${names.map((n, i) => `<sheet name="${esc(n)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>`),
    'xl/_rels/workbook.xml.rels': strToU8(`${X}<Relationships xmlns="${P}/relationships">${docs.map((_, i) => `<Relationship Id="rId${i + 1}" Type="${R}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId${docs.length + 1}" Type="${R}/styles" Target="styles.xml"/></Relationships>`),
    'xl/styles.xml': strToU8(STYLES),
  };
  docs.forEach((d, i) => { f[`xl/worksheets/sheet${i + 1}.xml`] = strToU8(sheet(d, sub)); });
  return zipSync(f);
}
export const csv = (d: Doc) => '\ufeff' + d.blocks.flatMap(b => b.t === 'table' ? [b.head, ...b.rows, []] : b.t === 'kv' ? [...b.rows, []] : []).map(r => r.map(c => { let s = String(c); if (typeof c === 'string' && /^[=+@]/.test(s)) s = `'${s}`; return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; }).join(',')).join('\r\n');
