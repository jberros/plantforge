import { Component, lazy, Suspense, useEffect, useRef, useState, type ReactNode } from 'react';
import { TEMPLATES } from '../core/templates';
import { parseProject, patchProject } from '../core/edit';
import type { ProjectPhase } from '../core/types';
import { addProject, commit, deleteProject, duplicate, openProject, redo, toast, undo, useStore, useToasts } from './store';
import { PfdEditor } from './PfdEditor';
import { Basis, Checks, Documents, LayoutView, Overview, Register, Streams } from './Views';
import { IsoView } from './IsoEditor';
import { TanksView } from './Tanks';
import { AviaView } from './Avia';
import { InputsView } from './Inputs';
import { SiteView } from './Site';
import { ControlView } from './Control';
import { isAviation } from '../core/avia';
import { ReviewsView } from './Reviews';
import { PHASES, approvalOf, nextPhase, phaseSlug } from '../core/review';
import { PidEditor } from './PidEditor';
import { ReliefView } from './Relief';
import { FireView } from './Fire';
import { HacView } from './Hac';
import type { Sel } from './Inspector';
import { saveFile } from './save';
const Model3D = lazy(() => import('./Model3D').then(m => ({ default: m.Model3D })));

const TABS = [['overview', 'Overview'], ['inputs', 'Design inputs'], ['basis', 'Design basis'], ['pfd', 'PFD'], ['streams', 'Streams'], ['pid', 'P&ID'], ['relief', 'Relief'], ['tanks', 'Tanks'], ['apron', 'Airport'], ['fire', 'Fire'], ['areas', 'Hazardous areas'], ['site', 'Site'], ['control', 'Automation'], ['layout', 'Plot plan'], ['model', '3D model'], ['iso', 'Isometrics'], ['docs', 'Documents'], ['checks', 'Checks'], ['reviews', 'Reviews'], ['register', 'Register']] as const;
export type Tab = (typeof TABS)[number][0];
export type Go = (t: Tab, sel?: Sel, doc?: string) => void;
const fromHash = (): Tab => (TABS.find(t => t[0] === location.hash.slice(1))?.[0] ?? 'pfd');

export function App() {
  const { project: p, past, future, saved, list } = useStore(), [picked, setTab] = useState<Tab>(fromHash), tabs = TABS.filter(t => t[0] !== 'apron' && t[0] !== 'inputs' || isAviation(p)), tab: Tab = tabs.some(t => t[0] === picked) ? picked : 'overview', [sure, setSure] = useState(false), [sel, setSel] = useState<Sel>(null), [doc, setDoc] = useState('BOD'), [menu, setMenu] = useState(false), [pack, setPack] = useState(''), file = useRef<HTMLInputElement>(null), nav = useRef<HTMLElement>(null), toasts = useToasts();
  const go: Go = (t, s, d) => { setTab(t); if (s !== undefined) setSel(s); if (d) setDoc(d); try { history.replaceState(null, '', `#${t}`); } catch { /* hash not available */ } };
  useEffect(() => { const f = () => setTab(fromHash()); addEventListener('hashchange', f); return () => removeEventListener('hashchange', f); }, []);
  useEffect(() => { const n = nav.current, a = n?.querySelector<HTMLElement>('[aria-current=page]'); if (n && a) n.scrollLeft = a.offsetLeft - n.clientWidth / 2 + a.clientWidth / 2; }, [tab]);
  useEffect(() => { const f = (e: KeyboardEvent) => { if ((e.target as HTMLElement).closest?.('input,textarea,select')) return; if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); if (e.shiftKey) redo(); else undo(); } if (e.key === 'Escape') { setMenu(false); setSure(false); setSel(null); } }; addEventListener('keydown', f); return () => removeEventListener('keydown', f); }, []);
  const open = async (f?: File) => { if (!f) return; const r = parseProject(await f.text()); if (r.ok) { const { copy } = addProject(r.project); setSel(null); toast(copy ? `${r.project.name} is already here, so it was opened as a copy.` : `${r.project.name} opened.`); } else toast(r.error, true); setMenu(false); };
  const issue = async () => { setMenu(false); setPack('Preparing documents'); try { const { projectPackage } = await import('../export/package'); const z = await projectPackage(p, (d, t, n) => setPack(`${d} of ${t}: ${n}`)); await saveFile(`${p.number}-${phaseSlug(p.phase)}-package.zip`, z, 'application/zip'); } catch (e) { console.error(e); toast(`The package could not be built: ${(e as Error).message}`, true); } setPack(''); };
  return <div className="app">
    <header className="block"><div className="brand">PlantForge</div><div className="cell proj"><span>{p.number}</span><b>{p.name}</b></div><div className="cell unit"><span>Unit</span><b>{p.unit}</b></div><label className="cell phase"><span>Phase</span><select value={p.phase} onChange={e => { const v = e.target.value as ProjectPhase; commit(patchProject(p, { phase: v })); if (v === nextPhase(p.phase) && p.reviews?.length && !approvalOf(p, p.phase)) toast(`${p.phase} has no approval on record.`); }}>{PHASES.map(x => <option key={x.id}>{x.id}</option>)}</select></label>
      <div className="acts"><button onClick={undo} disabled={!past.length} aria-label="Undo">↶</button><button onClick={redo} disabled={!future.length} aria-label="Redo">↷</button><button className="primary" aria-expanded={menu} onClick={() => { setMenu(!menu); setSure(false); }}>Project</button></div>
      {menu && <><div className="shade" onClick={() => { setMenu(false); setSure(false); }} /><div className="menu"><button onClick={issue}>Download all {p.phase} documents</button><button onClick={() => { saveFile(`${p.number}-project.json`, JSON.stringify(p, null, 1), 'application/json'); setMenu(false); }}>Save project file</button><button onClick={() => file.current!.click()}>Open project file</button>
        <h3>Your projects</h3>{list.map(e => <button key={e.id} aria-current={e.id === p.id || undefined} onClick={() => { if (e.id !== p.id) { if (!openProject(e.id)) return toast('This project could not be read.', true); setSel(null); } setMenu(false); }}>{e.name}<span>{e.number}{e.id === p.id ? ', open now' : ''}</span></button>)}
        <div className="two"><button onClick={() => { duplicate(); setSel(null); setMenu(false); toast('This is the copy. The original is kept.'); }}>Copy this one</button><button className="danger" disabled={list.length < 2} onClick={() => { if (!sure) return setSure(true); const n = p.name; deleteProject(p.id); setSure(false); setSel(null); setMenu(false); toast(`${n} deleted.`); }}>{sure ? 'Delete for good?' : 'Delete this one'}</button></div>
        <h3>New project</h3>{TEMPLATES.map(t => <button key={t.id} onClick={() => { addProject(t.make()); setSel(null); setMenu(false); go(t.id === 'av' ? 'inputs' : 'pfd'); toast('New project started. The others are kept in the Project menu.'); }}>{t.name}<span>{t.id === 'new' ? 'Start with an empty PFD' : `Sample, ${t.industry}`}</span></button>)}<p>{saved ? 'Changes are kept in this browser. Save a project file to back them up.' : 'This browser is not storing changes. Save a project file before you leave.'}</p></div></>}
      <input ref={file} type="file" accept=".json,application/json" hidden onChange={e => { open(e.target.files?.[0]); e.target.value = ''; }} /></header>
    <nav className="tabs" ref={nav} aria-label="Sections">{tabs.map(([k, n]) => <a key={k} href={`#${k}`} aria-current={tab === k ? 'page' : undefined} onClick={e => { e.preventDefault(); go(k); }}>{n}</a>)}</nav>
    <main key={tab}><Guard key={`${tab}${p.id}`}>{tab === 'overview' ? <Overview p={p} go={go} /> : tab === 'basis' ? <Basis p={p} /> : tab === 'pfd' ? <PfdEditor p={p} sel={sel} onSelect={setSel} /> : tab === 'streams' ? <Streams p={p} go={go} /> : tab === 'pid' ? <PidEditor p={p} go={go} /> : tab === 'relief' ? <ReliefView p={p} /> : tab === 'tanks' ? <TanksView p={p} go={go} /> : tab === 'apron' ? <AviaView p={p} go={go} /> : tab === 'inputs' ? <InputsView p={p} go={go} /> : tab === 'site' ? <SiteView p={p} go={go} /> : tab === 'control' ? <ControlView p={p} go={go} /> : tab === 'fire' ? <FireView p={p} go={go} /> : tab === 'areas' ? <HacView p={p} go={go} /> : tab === 'layout' ? <LayoutView p={p} go={go} /> : tab === 'model' ? <Suspense fallback={<p className="empty">Loading the 3D view</p>}><Model3D p={p} sel={sel} onSelect={setSel} go={go} /></Suspense> : tab === 'iso' ? <IsoView p={p} go={go} /> : tab === 'docs' ? <Documents p={p} open={doc} setOpen={setDoc} /> : tab === 'checks' ? <Checks p={p} /> : tab === 'reviews' ? <ReviewsView p={p} go={go} /> : <Register p={p} go={go} />}</Guard></main>
    {pack && <div className="packing" role="status"><b>Building the package</b><span>{pack}</span></div>}
    <div className="toasts" role="status">{toasts.map(t => <p key={t.id} className={t.bad ? 'bad' : ''}>{t.text}</p>)}</div>
  </div>;
}
class Guard extends Component<{ children: ReactNode }, { err: string }> { override state = { err: '' }; static getDerivedStateFromError(e: Error) { return { err: e.message }; } override render() { return this.state.err ? <div className="page"><h1>This view could not be drawn</h1><p>{this.state.err}</p><button className="primary" onClick={() => { undo(); this.setState({ err: '' }); }}>Undo the last change</button></div> : this.props.children; } }
