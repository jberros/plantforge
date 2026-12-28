/** Pan and zoom viewer for one drawing sheet: wheel, drag, pinch, keyboard. */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type PointerEvent as PE } from 'react';
import { toSvg, type Sheet } from '../drawings/ir';

export interface ViewApi { toSheet: (e: { clientX: number; clientY: number }) => [number, number]; centre: () => [number, number] }
/** Pointer work handed to an editor. Points are in sheet mm; `mm` is the size of one screen pixel. */
export interface SheetEditor { tap: (pt: [number, number], mm: number) => void; grab: (pt: [number, number], mm: number, touch: boolean) => boolean; drag: (pt: [number, number], mm: number) => void; drop: (pt: [number, number], mm: number) => void; cancel: () => void }
interface Box { x: number; y: number; w: number; h: number }
export function SheetView({ sheet, overlay, api, label, focus, editor, show }: { /** Keep this point in view */ show?: [number, number]; editor?: SheetEditor; sheet: Sheet; overlay?: ReactNode; api?: { current: ViewApi | null }; label: string; focus?: Box }) {
  const ref = useRef<SVGSVGElement>(null), [box, setBox] = useState<Box>({ x: 0, y: 0, w: sheet.w, h: sheet.h }), pts = useRef(new Map<number, [number, number]>()), held = useRef<number | null>(null), start = useRef<[number, number, boolean]>([0, 0, false]);
  const html = useMemo(() => ({ __html: toSvg(sheet, false) }), [sheet]);
  const fit = useCallback((f?: Box) => { const el = ref.current; if (!el) return; const a = el.clientWidth / Math.max(1, el.clientHeight), t = f ?? { x: 0, y: 0, w: sheet.w, h: sheet.h }, w = Math.max(t.w, t.h * a) * 1.02, h = w / a; setBox({ x: t.x - (w - t.w) / 2, y: t.y - (h - t.h) / 2, w, h }); }, [sheet.w, sheet.h]);
  useLayoutEffect(() => { fit(ref.current && ref.current.clientWidth < 620 ? focus : undefined); }, [sheet.key, fit]); // eslint-disable-line
  useEffect(() => { const el = ref.current!, ro = new ResizeObserver(() => setBox(b => { const a = el.clientWidth / Math.max(1, el.clientHeight), h = b.w / a; return Math.abs(h - b.h) < 0.01 ? b : { ...b, y: b.y + (b.h - h) / 2, h }; })); ro.observe(el); return () => ro.disconnect(); }, []);
  const toSheet = useCallback((e: { clientX: number; clientY: number }): [number, number] => { const m = ref.current?.getScreenCTM()?.inverse(); if (!m) return [0, 0]; const q = new DOMPoint(e.clientX, e.clientY).matrixTransform(m); return [q.x, q.y]; }, []);
  if (api) api.current = { toSheet, centre: () => [box.x + box.w / 2, box.y + box.h / 2] };
  const zoom = useCallback((k: number, at?: [number, number]) => setBox(b => { const w = Math.min(sheet.w * 4, Math.max(20, b.w * k)), r = w / b.w, c = at ?? [b.x + b.w / 2, b.y + b.h / 2]; return { x: c[0] - (c[0] - b.x) * r, y: c[1] - (c[1] - b.y) * r, w, h: b.h * r }; }), [sheet.w]);
  useEffect(() => { const el = ref.current!, f = (e: WheelEvent) => { e.preventDefault(); zoom(Math.exp(Math.max(-60, Math.min(60, e.deltaY)) * 0.0028), toSheet(e)); }; el.addEventListener('wheel', f, { passive: false }); return () => el.removeEventListener('wheel', f); }, [zoom, toSheet]);
  const sx = show?.[0], sy = show?.[1];
  useEffect(() => { if (sx === undefined || sy === undefined) return; const t = setTimeout(() => setBox(b => sx > b.x + b.w * 0.08 && sx < b.x + b.w * 0.92 && sy > b.y + b.h * 0.12 && sy < b.y + b.h * 0.72 ? b : { ...b, x: sx - b.w / 2, y: sy - b.h * 0.42 }), 60); return () => clearTimeout(t); }, [sx, sy]);
  const mm = () => box.w / Math.max(1, ref.current!.clientWidth);
  const down = (e: PE) => { if (e.defaultPrevented) return; start.current = [e.clientX, e.clientY, false]; if (editor && !pts.current.size && editor.grab(toSheet(e), mm(), e.pointerType === 'touch')) { held.current = e.pointerId; ref.current!.setPointerCapture(e.pointerId); return; } pts.current.set(e.pointerId, [e.clientX, e.clientY]); };
  const move = (e: PE) => {
    if (Math.hypot(e.clientX - start.current[0], e.clientY - start.current[1]) > 5) start.current[2] = true;
    if (held.current === e.pointerId) { if (start.current[2]) editor?.drag(toSheet(e), mm()); return; }
    const m = pts.current, prev = m.get(e.pointerId); if (!prev) return; const el = ref.current!, s = box.w / el.clientWidth;
    // Capture only once it is a drag: capturing on press would take the click away from items on the sheet
    if (!el.hasPointerCapture(e.pointerId)) { if (e.pointerType === 'mouse' && !e.buttons) { m.delete(e.pointerId); return; } if (m.size === 1 && Math.hypot(e.clientX - prev[0], e.clientY - prev[1]) < 5) return; el.setPointerCapture(e.pointerId); }
    if (m.size === 1) setBox(b => ({ ...b, x: b.x - (e.clientX - prev[0]) * s, y: b.y - (e.clientY - prev[1]) * s }));
    else { const other = [...m.entries()].find(q => q[0] !== e.pointerId)![1], d0 = Math.hypot(prev[0] - other[0], prev[1] - other[1]), d1 = Math.hypot(e.clientX - other[0], e.clientY - other[1]); if (d1 > 1) zoom(d0 / d1, toSheet({ clientX: (e.clientX + other[0]) / 2, clientY: (e.clientY + other[1]) / 2 })); }
    m.set(e.pointerId, [e.clientX, e.clientY]);
  };
  const up = (e: PE) => { const moved = start.current[2]; if (held.current === e.pointerId) { held.current = null; if (moved) editor?.drop(toSheet(e), mm()); else editor?.cancel(); } pts.current.delete(e.pointerId); };
  const lost = (e: PE) => { if (held.current === e.pointerId) { held.current = null; editor?.cancel(); } pts.current.delete(e.pointerId); };
  const key = (e: React.KeyboardEvent) => { const d = box.w * 0.08, k: Record<string, () => void> = { '+': () => zoom(0.8), '=': () => zoom(0.8), '-': () => zoom(1.25), '0': () => fit(), ArrowLeft: () => setBox(b => ({ ...b, x: b.x - d })), ArrowRight: () => setBox(b => ({ ...b, x: b.x + d })), ArrowUp: () => setBox(b => ({ ...b, y: b.y - d })), ArrowDown: () => setBox(b => ({ ...b, y: b.y + d })) }; if (k[e.key]) { e.preventDefault(); k[e.key](); } };
  return (
    <div className="sheetview">
      <svg ref={ref} viewBox={`${box.x} ${box.y} ${box.w} ${box.h}`} role="img" aria-label={label} tabIndex={0} onKeyDown={key} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={lost} onClick={e => { if (!start.current[2]) editor?.tap(toSheet(e), mm()); /* on click, not on release: a panel opened on release would catch the click */ }}>
        <g dangerouslySetInnerHTML={html} />{overlay}
      </svg>
      <div className="zoom"><button onClick={() => zoom(0.75)} aria-label="Zoom in">+</button><button onClick={() => zoom(1.33)} aria-label="Zoom out">−</button><button onClick={() => fit()}>Fit</button></div>
    </div>
  );
}
