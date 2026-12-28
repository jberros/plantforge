import { useEffect, useId, useState, type ReactNode } from 'react';
export function Field({ label, unit, children, hint }: { label: string; unit?: string; children: (id: string) => ReactNode; hint?: string }) { const id = useId(); return <div className="field"><label htmlFor={id}>{label}{unit && <span className="unit">{unit}</span>}</label>{children(id)}{hint && <p className="hint">{hint}</p>}</div>; }
/** Commits on Enter or when focus leaves; keeps the old value when the entry is not a number */
export function Num({ label, unit, value, onChange, placeholder, min, max, optional, bare }: { label: string; unit?: string; value: number | undefined; onChange: (v: number | undefined) => void; placeholder?: string; min?: number; max?: number; optional?: boolean; bare?: boolean }) {
  const [s, setS] = useState(value === undefined ? '' : String(value)), [bad, setBad] = useState(''); useEffect(() => { setS(value === undefined ? '' : String(value)); setBad(''); }, [value]);
  const done = () => { const t = s.trim().replace(',', '.'); if (t === '') { if (optional) { setBad(''); if (value !== undefined) onChange(undefined); } else setS(String(value ?? '')); return; } const n = Number(t); if (!Number.isFinite(n)) return setBad('Enter a number.'); if (min !== undefined && n < min) return setBad(`Enter ${min} or more.`); if (max !== undefined && n > max) return setBad(`Enter ${max} or less.`); setBad(''); if (n !== value) onChange(n); };
  const input = (id?: string) => <input id={id} aria-label={bare ? label : undefined} inputMode="decimal" value={s} placeholder={placeholder} aria-invalid={!!bad} title={bad || undefined} onChange={e => setS(e.target.value)} onBlur={done} onKeyDown={e => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }} />;
  return bare ? input() : <Field label={label} unit={unit} hint={bad}>{id => input(id)}</Field>;
}
export function Text({ label, value, onChange, area, bare, placeholder }: { placeholder?: string; label: string; value: string; onChange: (v: string) => void; area?: boolean; bare?: boolean }) {
  const [s, setS] = useState(value); useEffect(() => setS(value), [value]); const done = () => { if (s !== value) onChange(s); };
  if (bare) return <input aria-label={label} placeholder={placeholder} value={s} onChange={e => setS(e.target.value)} onBlur={done} onKeyDown={e => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }} />;
  return <Field label={label}>{id => area ? <textarea id={id} rows={4} value={s} onChange={e => setS(e.target.value)} onBlur={done} /> : <input id={id} value={s} onChange={e => setS(e.target.value)} onBlur={done} onKeyDown={e => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }} />}</Field>;
}
export function Pick<T extends string>({ label, value, options, onChange, bare }: { label: string; value: T; options: readonly (T | [T, string])[]; onChange: (v: T) => void; bare?: boolean }) {
  const el = (id?: string) => <select id={id} aria-label={bare ? label : undefined} value={value} onChange={e => onChange(e.target.value as T)}>{options.map(o => { const [v, t] = Array.isArray(o) ? o : [o, o]; return <option key={v} value={v}>{t}</option>; })}</select>;
  return bare ? el() : <Field label={label}>{id => el(id)}</Field>;
}
