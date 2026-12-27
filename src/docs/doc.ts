/** Format-neutral document: rendered on screen and exported to Word, Excel, PDF and CSV. */
export type Cell = string | number;
export type Block =
  | { t: 'h'; level: 1 | 2; s: string } | { t: 'p'; s: string } | { t: 'ul'; items: string[] } | { t: 'note'; s: string }
  | { t: 'table'; head: string[]; rows: Cell[][]; widths?: number[]; title?: string } | { t: 'kv'; rows: [string, string][]; title?: string };
export interface Doc { key: string; title: string; landscape?: boolean; blocks: Block[] }
export const h = (s: string, level: 1 | 2 = 1): Block => ({ t: 'h', level, s });
export const para = (s: string): Block => ({ t: 'p', s });
export const ul = (...items: string[]): Block => ({ t: 'ul', items });
export const note = (s: string): Block => ({ t: 'note', s });
export const table = (head: string[], rows: Cell[][], title?: string, widths?: number[]): Block => ({ t: 'table', head, rows, title, widths });
export const kv = (rows: [string, string][], title?: string): Block => ({ t: 'kv', rows, title });
