import { useRef } from 'react';
import type { Project } from '../core/types';
import { RULES, readRules, rule, rulesFile } from '../core/ruleset';
import { patchProject } from '../core/edit';
import { commit, toast } from './store';
import { Num, Text } from './fields';
import { saveFile } from './save';

/** Company or client values in place of the public defaults */
export function Rules({ p }: { p: Project }) {
  const file = useRef<HTMLInputElement>(null), n = Object.keys(p.rules?.values ?? {}).length;
  const set = (k: string, v: number | undefined, def: number) => { const values = { ...p.rules?.values }; if (v === undefined || v === def) delete values[k]; else values[k] = v; const name = p.rules?.name ?? ''; commit(patchProject(p, { rules: name || Object.keys(values).length ? { name, values } : undefined })); };
  const open = async (f?: File) => { if (!f) return; const r = readRules(await f.text()); if (!r.ok) return toast(r.error, true); commit(patchProject(p, { rules: r.rules })); toast(`Rules loaded${r.dropped ? `. ${r.dropped} values were out of range or unknown and were left out` : ''}.`); };
  return <fieldset><legend>Company rules</legend><p>{n ? `${n} rule${n > 1 ? 's' : ''} changed from the public default.` : 'Every rule has its public default.'} Type your company or client values below, then save them as a rules file and load that file into other projects.</p><p className="hint">Values stay in this browser and in the files you save. Project files and the issued documents contain them too, so share those with care.</p>
    <div className="row"><button type="button" onClick={() => file.current!.click()}>Open rules file</button><button type="button" disabled={!p.rules} onClick={() => saveFile(`${(p.rules?.name || 'company').replace(/[^\w-]+/g, '-')}.rules.json`, rulesFile(p), 'application/json')}>Save rules file</button>{p.rules && <button type="button" onClick={() => { commit(patchProject(p, { rules: undefined })); toast('Public defaults are back. Undo restores your rules.'); }}>Use the defaults</button>}<input ref={file} type="file" accept=".json,application/json" hidden onChange={e => { open(e.target.files?.[0]); e.target.value = ''; }} /></div>
    <Text label="Name of the rule set" value={p.rules?.name ?? ''} onChange={v => commit(patchProject(p, { rules: v.trim() || n ? { name: v.trim(), values: p.rules?.values ?? {} } : undefined }))} />
    {[...new Set(RULES.map(r => r.group))].map(g => { const l = RULES.filter(r => r.group === g), c = l.filter(r => p.rules?.values[r.key] !== undefined).length; return <details key={g} className="rules"><summary>{g}{c ? `, ${c} changed` : ''}</summary><div className="scroll"><table className="grid"><thead><tr><th>Rule</th><th>Value</th><th>Unit</th><th>Default</th><th>Default from</th></tr></thead><tbody>{l.map(r => <tr key={r.key}><th className="name">{r.label}</th><td><Num bare optional label={r.label} min={r.min} max={r.max} value={p.rules?.values[r.key]} placeholder={String(r.def)} onChange={v => set(r.key, v, r.def)} /></td><td>{r.unit}</td><td>{rule({}, r.key)}</td><td className="wrap">{r.ref}</td></tr>)}</tbody></table></div></details>; })}</fieldset>;
}
