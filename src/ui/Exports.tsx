import { useState } from 'react';
import type { Project } from '../core/types';
import { formatsFor, type Format } from '../export/package';
import { exportDoc } from './save';
const NAMES: Record<Format, string> = { pdf: 'PDF', dxf: 'DXF', svg: 'SVG', docx: 'Word', xlsx: 'Excel', csv: 'CSV', pcf: 'PCF', glb: 'GLB', json: 'JSON' };
export function Exports({ p, k }: { p: Project; k: string }) {
  const [busy, setBusy] = useState(''); return <div className="exports" role="group" aria-label="Download as">{formatsFor(p, k).map(f => <button key={f} disabled={!!busy} onClick={async () => { setBusy(f); await exportDoc(p, k, f); setBusy(''); }}>{busy === f ? 'Preparing' : NAMES[f]}</button>)}</div>;
}
