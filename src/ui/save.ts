import { toast } from './store';
import { MIME, fileName, render, type Format } from '../export/package';
import type { Project } from '../core/types';

interface Host { use?: (n: string) => Promise<{ save: (o: { filename: string; data: Blob }) => Promise<unknown> } | null> }
/** Saves through the browser, or through the host when the app runs inside a Claude artifact */
export async function saveFile(name: string, data: Uint8Array | string, mime: string) {
  const blob = new Blob([data as BlobPart], { type: mime }), host = (window as unknown as { claude?: Host }).claude;
  if (host?.use) {
    const d = await host.use('downloads'); if (!d) { toast('Downloads are not available in this view.', true); return; }
    try { await d.save({ filename: name, data: blob }); } catch { toast(`${name} was not saved.`, true); } return;
  }
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 20000);
}
export async function exportDoc(p: Project, key: string, f: Format) {
  try { await saveFile(fileName(p, key, f), await render(p, key, f), MIME[f]); } catch (e) { console.error(e); toast(`Export failed: ${(e as Error).message}`, true); }
}
