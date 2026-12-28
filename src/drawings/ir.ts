/** Drawing primitives in millimetres on the sheet (origin top left, y down).
 *  Every drawing is built once as a Sheet, then rendered to SVG, PDF or DXF. */
export type Layer = 'FRAME' | 'EQUIP' | 'PROCESS' | 'UTILITY' | 'INSTR' | 'SIGNAL' | 'TEXT' | 'DIM' | 'GRID' | 'STRUCT' | 'NOTE' | 'FIRE' | 'FOAM' | 'DETECT' | 'ZONE0' | 'ZONE1' | 'ZONE2';
export type Prim =
  | { t: 'poly'; pts: [number, number][]; l: Layer; w?: number; dash?: boolean; closed?: boolean; fill?: string }
  | { t: 'circle'; c: [number, number]; r: number; l: Layer; w?: number; fill?: string; dash?: boolean }
  | { t: 'text'; x: number; y: number; s: string; h: number; l: Layer; a?: 'l' | 'c' | 'r'; rot?: number; b?: boolean; bg?: boolean };
export interface TitleBlock { project: string; client: string; contractor: string; unit: string; title: string; number: string; rev: string; status: string; sheet: string; scale: string; date: string }
/** Things on a sheet that can be picked or dropped on. `gap` is a free place on a line. */
export type Hit =
  | { k: 'item'; id: string; line: string; tag: string; x: number; y: number; r: number }
  | { k: 'inst'; id: string; tag: string; x: number; y: number; r: number }
  | { k: 'gap'; line: string; before?: string; side: 'from' | 'to'; x: number; y: number; r: number }
  | { k: 'seg'; id: string; x: number; y: number; r: number }
  | { k: 'eq'; id: string; x: number; y: number; r: number }
  | { k: 'link'; id: string; x: number; y: number; r: number }
  | { k: 'fire'; id: string; tag: string; x: number; y: number; r: number };
export interface Sheet { key: string; w: number; h: number; prims: Prim[]; tb: TitleBlock; hits?: Hit[]; /** Sheet mm for plant coordinates: x = ox + (E - e0).k, y = oy + (n1 - N).k */ plan?: { ox: number; oy: number; k: number; e0: number; n1: number } }

/** Layer -> [screen colour, line weight mm, AutoCAD colour index] */
export const LAYERS: Record<Layer, [string, number, number]> = {
  FRAME: ['#111111', 0.35, 7], EQUIP: ['#111111', 0.5, 7], PROCESS: ['#1b4f9c', 0.6, 5], UTILITY: ['#1a7a45', 0.35, 3], INSTR: ['#111111', 0.25, 7],
  SIGNAL: ['#9a3412', 0.2, 1], TEXT: ['#111111', 0.18, 7], DIM: ['#5b6470', 0.18, 8], GRID: ['#c3c9d1', 0.13, 9], STRUCT: ['#7a6a55', 0.3, 30], NOTE: ['#9a3412', 0.18, 1],
  FIRE: ['#c0182b', 0.5, 1], FOAM: ['#b06a00', 0.45, 30], DETECT: ['#6d28a8', 0.3, 6],
  ZONE0: ['#b3123b', 0.35, 1], ZONE1: ['#c56a00', 0.35, 30], ZONE2: ['#0b7285', 0.35, 4],
};

export class Pen {
  prims: Prim[] = [];
  constructor(public ox = 0, public oy = 0, public k = 1) {}
  at(ox: number, oy: number, k = 1) { const q = new Pen(ox, oy, k); q.prims = this.prims; return q; }
  private p(x: number, y: number): [number, number] { return [this.ox + x * this.k, this.oy + y * this.k]; }
  line(x1: number, y1: number, x2: number, y2: number, l: Layer = 'EQUIP', o: { w?: number; dash?: boolean } = {}) { this.prims.push({ t: 'poly', pts: [this.p(x1, y1), this.p(x2, y2)], l, ...o }); return this; }
  poly(pts: [number, number][], l: Layer = 'EQUIP', o: { w?: number; dash?: boolean; closed?: boolean; fill?: string } = {}) { this.prims.push({ t: 'poly', pts: pts.map(q => this.p(...q)), l, ...o }); return this; }
  rect(x: number, y: number, w: number, h: number, l: Layer = 'EQUIP', o: { w?: number; dash?: boolean; fill?: string } = {}) { return this.poly([[x, y], [x + w, y], [x + w, y + h], [x, y + h]], l, { closed: true, ...o }); }
  circle(x: number, y: number, r: number, l: Layer = 'EQUIP', o: { w?: number; fill?: string; dash?: boolean } = {}) { this.prims.push({ t: 'circle', c: this.p(x, y), r: r * this.k, l, ...o }); return this; }
  /** Elliptical arc, degrees, 0 = +x, clockwise on screen */
  arc(x: number, y: number, rx: number, ry: number, a0: number, a1: number, l: Layer = 'EQUIP', o: { w?: number } = {}) {
    const n = Math.max(6, Math.ceil(Math.abs(a1 - a0) / 12)), pts: [number, number][] = [];
    for (let i = 0; i <= n; i++) { const a = (a0 + (a1 - a0) * i / n) * Math.PI / 180; pts.push([x + rx * Math.cos(a), y + ry * Math.sin(a)]); }
    return this.poly(pts, l, o);
  }
  text(x: number, y: number, s: string, h = 2.5, a: 'l' | 'c' | 'r' = 'l', o: { l?: Layer; rot?: number; b?: boolean; bg?: boolean } = {}) {
    const [px, py] = this.p(x, y); this.prims.push({ t: 'text', x: px, y: py, s, h: h * this.k, a, l: 'TEXT', ...o }); return this;
  }
  /** Filled arrowhead with its tip at (x, y) */
  arrow(x: number, y: number, dx: number, dy: number, s = 3, l: Layer = 'PROCESS') {
    const m = Math.hypot(dx, dy) || 1, ux = dx / m, uy = dy / m;
    return this.poly([[x, y], [x - ux * s - uy * s * 0.35, y - uy * s + ux * s * 0.35], [x - ux * s + uy * s * 0.35, y - uy * s - ux * s * 0.35]], l, { closed: true, fill: LAYERS[l][0], w: 0.1 });
  }
}
/** Approximate text width in mm for Helvetica */
export const textW = (s: string, h: number) => s.length * h * 0.72;
export function wrap(s: string, h: number, w: number): string[] {
  const out: string[] = []; let cur = '';
  for (const word of s.split(' ')) { if (cur && textW(cur + ' ' + word, h) > w) { out.push(cur); cur = word; } else cur = cur ? cur + ' ' + word : word; }
  return cur ? [...out, cur] : out;
}

export const TB_W = 180, TB_H = 58;
export function frame(pen: Pen, w: number, h: number, tb: TitleBlock, small = false) {
  const m = small ? 7 : 10, k = small ? 0.72 : 1;
  pen.rect(m, m, w - 2 * m, h - 2 * m, 'FRAME', { w: 0.7 });
  const q = pen.at(w - m - TB_W * k, h - m - TB_H * k, k);
  q.rect(0, 0, TB_W, TB_H, 'FRAME', { w: 0.5, fill: '#ffffff' });
  for (const y of [14, 26, 42]) q.line(0, y, TB_W, y, 'FRAME', { w: 0.25 });
  q.line(0, 50, TB_W, 50, 'FRAME', { w: 0.25 }); q.line(90, 0, 90, 14, 'FRAME', { w: 0.25 });
  const kv = (x: number, y: number, a: string, b: string, s = 3) => { q.text(x + 2, y + 3.4, a, 1.8, 'l', { l: 'DIM' }); q.text(x + 2, y + 9, b, s, 'l', { b: s > 3 }); };
  kv(0, 0, 'CLIENT', tb.client); kv(90, 0, 'CONTRACTOR', tb.contractor); kv(0, 14, 'PROJECT', tb.project); q.text(TB_W - 2, 23, tb.unit, 2.4, 'r');
  q.text(2, 29.4, 'TITLE', 1.8, 'l', { l: 'DIM' }); wrap(tb.title, 4.4, TB_W - 6).slice(0, 2).forEach((s, i) => q.text(2, 34.5 + i * 5.4, s, 4, 'l', { b: true }));
  const c = [0, 84, 100, 132, 156]; ['DRAWING NUMBER', 'REV', 'STATUS', 'SCALE', 'SHEET'].forEach((s, i) => { q.text(c[i] + 2, 45, s, 1.6, 'l', { l: 'DIM' }); if (i) q.line(c[i], 42, c[i], 50, 'FRAME', { w: 0.25 }); });
  [tb.number, tb.rev, tb.status, tb.scale, tb.sheet].forEach((s, i) => q.text(c[i] + 2, 48.8, s, 2.8, 'l', { b: i < 2 }));
  q.text(2, 55, tb.status === 'IFC' || tb.status === 'As-built' ? `${tb.status}. Issued under the contractor\'s document approval procedure.` : 'PRELIMINARY. Not for construction until checked and approved by a qualified engineer.', 2.2, 'l', { l: 'NOTE' }); q.text(TB_W - 2, 55, tb.date, 2.2, 'r');
}

export const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const n2 = (x: number) => String(Math.round(x * 100) / 100);
export function toSvg(s: Sheet, standalone = true): string {
  const body = s.prims.map(p => {
    const [col, lw] = LAYERS[p.l];
    if (p.t === 'text') {
      const an = { l: 'start', c: 'middle', r: 'end' }[p.a ?? 'l'], rot = p.rot ? ` transform="rotate(${p.rot} ${n2(p.x)} ${n2(p.y)})"` : '';
      const halo = p.bg ? ' stroke="#fff" stroke-width="1" paint-order="stroke" stroke-linejoin="round"' : '';
      return `<text x="${n2(p.x)}" y="${n2(p.y)}" font-size="${n2(p.h * 1.35)}" text-anchor="${an}" fill="${col}"${p.b ? ' font-weight="700"' : ''}${halo}${rot}>${esc(p.s)}</text>`;
    }
    const st = `stroke="${col}" stroke-width="${p.w ?? lw}" fill="${p.fill ?? 'none'}"${p.dash ? ' stroke-dasharray="2 1.4"' : ''}`;
    if (p.t === 'circle') return `<circle cx="${n2(p.c[0])}" cy="${n2(p.c[1])}" r="${n2(p.r)}" ${st}/>`;
    return `<path d="M${p.pts.map(q => `${n2(q[0])} ${n2(q[1])}`).join('L')}${p.closed ? 'Z' : ''}" ${st}/>`;
  }).join('');
  const inner = `<rect width="${s.w}" height="${s.h}" fill="#fff"/><g font-family="Helvetica, Arial, sans-serif" stroke-linejoin="round" stroke-linecap="round">${body}</g>`;
  return standalone ? `<svg xmlns="http://www.w3.org/2000/svg" width="${s.w}mm" height="${s.h}mm" viewBox="0 0 ${s.w} ${s.h}">${inner}</svg>` : inner;
}

/** AutoCAD R12 ASCII DXF, 1 unit = 1 mm on the sheet, y up. */
export function toDxf(s: Sheet): string {
  const o: (string | number)[] = [], g = (...a: (string | number)[]) => { for (let i = 0; i < a.length; i += 2) o.push(a[i], a[i + 1]); };
  const x = (v: number) => v.toFixed(3), y = (v: number) => (s.h - v).toFixed(3);
  const ascii = (t: string) => t.replace(/[^\x20-\x7e]/g, c => ({ '°': '%%d', '±': '%%p' } as Record<string, string>)[c] ?? '?');
  g(0, 'SECTION', 2, 'HEADER', 9, '$ACADVER', 1, 'AC1009', 9, '$EXTMIN', 10, '0.0', 20, '0.0', 9, '$EXTMAX', 10, x(s.w), 20, x(s.h), 0, 'ENDSEC');
  g(0, 'SECTION', 2, 'TABLES', 0, 'TABLE', 2, 'LTYPE', 70, 2, 0, 'LTYPE', 2, 'CONTINUOUS', 70, 0, 3, 'Solid', 72, 65, 73, 0, 40, '0.0', 0, 'LTYPE', 2, 'DASHED', 70, 0, 3, 'Dashed', 72, 65, 73, 2, 40, '3.4', 49, '2.0', 49, '-1.4', 0, 'ENDTAB');
  g(0, 'TABLE', 2, 'LAYER', 70, Object.keys(LAYERS).length); for (const [k, v] of Object.entries(LAYERS)) g(0, 'LAYER', 2, k, 70, 0, 62, v[2], 6, 'CONTINUOUS');
  g(0, 'ENDTAB', 0, 'ENDSEC', 0, 'SECTION', 2, 'ENTITIES');
  for (const p of s.prims) {
    if (p.t === 'circle') g(0, 'CIRCLE', 8, p.l, 10, x(p.c[0]), 20, y(p.c[1]), 30, '0.0', 40, x(p.r));
    else if (p.t === 'text') { const j = { l: 0, c: 1, r: 2 }[p.a ?? 'l']; g(0, 'TEXT', 8, p.l, 10, x(p.x), 20, y(p.y), 30, '0.0', 40, x(p.h), 1, ascii(p.s)); if (p.rot) g(50, (-p.rot).toFixed(1)); if (j) g(72, j, 11, x(p.x), 21, y(p.y), 31, '0.0'); }
    else { const lt = p.dash ? ['6', 'DASHED'] : []; g(0, 'POLYLINE', 8, p.l, ...lt, 66, 1, 10, '0.0', 20, '0.0', 30, '0.0', 70, p.closed ? 1 : 0); for (const q of p.pts) g(0, 'VERTEX', 8, p.l, 10, x(q[0]), 20, y(q[1]), 30, '0.0'); g(0, 'SEQEND', 8, p.l); }
  }
  g(0, 'ENDSEC', 0, 'EOF'); return o.join('\r\n') + '\r\n';
}
