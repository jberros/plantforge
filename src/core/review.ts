/** Design phases, review meetings, comments and approvals. */
import type { CommentStatus, Decision, DocStatus, Project, ProjectPhase, Review, ReviewComment, Snapshot } from './types';
import { isNode } from './types';
import { patchProject } from './edit';
import { resolve } from './resolve';
import { mto, legs, piping } from './piping';
import { checks } from './checks';
import { inPhase, register } from '../docs/register';

export const PHASES: { id: ProjectPhase; name: string; next?: ProjectPhase }[] = [
  { id: 'Concept', name: 'Concept study', next: 'Preliminary Design' }, { id: 'Preliminary Design', name: 'Main choices, sizes and layout', next: 'Detailed Preliminary Design' }, { id: 'Detailed Preliminary Design', name: 'P&IDs, datasheets and isometrics worked out', next: 'FEED' }, { id: 'FEED', name: 'Front-end engineering design', next: 'EPC' },
  { id: 'EPC', name: 'Engineering, procurement and construction' }, { id: 'EPCm', name: 'Engineering, procurement and construction management' },
];
/** Names used up to version 0.5 */
const OLD: Record<string, ProjectPhase> = { APS: 'Preliminary Design', APD: 'Detailed Preliminary Design' };
export const readPhase = (x: unknown): ProjectPhase | undefined => PHASES.find(q => q.id === (OLD[x as string] ?? x))?.id;
/** Phase in a file name */
export const phaseSlug = (p: ProjectPhase) => p.replace(/ /g, '-');
/** Phase written in full */
export const phaseLabel = (p: ProjectPhase) => p.includes('Design') ? p : p === 'Concept' ? 'Concept study' : `${p}, ${PHASES.find(q => q.id === p)!.name.toLowerCase()}`;
export const nextPhase = (p: ProjectPhase) => PHASES.find(q => q.id === p)!.next;
export const today = () => new Date().toLocaleDateString('sv-SE');
export const reviewsIn = (p: Project, ph: ProjectPhase = p.phase) => (p.reviews ?? []).filter(r => r.phase === ph).sort((a, b) => a.date.localeCompare(b.date));
export const approvalOf = (p: Project, ph: ProjectPhase) => reviewsIn(p, ph).findLast(r => r.kind === 'final' && (r.decision === 'Approved' || r.decision === 'Approved with comments'));
export const openComments = (p: Project, ph?: ProjectPhase) => (p.reviews ?? []).filter(r => !ph || r.phase === ph).flatMap(r => r.comments.filter(c => c.status !== 'Closed').map(c => ({ r, c })));

const set = (p: Project, reviews: Review[]) => patchProject(p, { reviews: reviews.length ? reviews : undefined });
export function addReview(p: Project, kind: Review['kind']): { project: Project; id: string } {
  const all = p.reviews ?? []; let k = all.length + 1; while (all.some(r => r.id === `R${k}`)) k++; const n = reviewsIn(p).filter(r => r.kind === 'progress').length + 1;
  return { id: `R${k}`, project: set(p, [...all, { id: `R${k}`, phase: p.phase, kind, date: today(), title: kind === 'final' ? `${p.phase} final review` : `${p.phase} review ${n}`, people: '', comments: [] }]) };
}
export const patchReview = (p: Project, id: string, o: Partial<Review>) => set(p, (p.reviews ?? []).map(r => r.id === id ? { ...r, ...o } : r));
export const removeReview = (p: Project, id: string) => set(p, (p.reviews ?? []).filter(r => r.id !== id));
export function addComment(p: Project, id: string, c: Pick<ReviewComment, 'doc' | 'text' | 'by'>): Project { const no = Math.max(0, ...(p.reviews ?? []).flatMap(r => r.comments.map(q => q.no))) + 1, r = p.reviews!.find(q => q.id === id)!; return patchReview(p, id, { comments: [...r.comments, { id: `C${no}`, no, status: 'Open', ...c }] }); }
export const patchComment = (p: Project, id: string, cid: string, o: Partial<ReviewComment>) => { const r = p.reviews!.find(q => q.id === id)!; return patchReview(p, id, { comments: r.comments.map(c => c.id === cid ? { ...c, ...o } : c) }); };
export const removeComment = (p: Project, id: string, cid: string) => patchReview(p, id, { comments: p.reviews!.find(q => q.id === id)!.comments.filter(c => c.id !== cid) });

// ---------------------------------------------------------------- What changed
export function snapshot(p: Project): Snapshot {
  const r = resolve(p), pp = piping(p), r1 = (x: number) => Math.round(x * 10) / 10;
  return { on: today(), equipment: Object.fromEntries(r.equipment.filter(e => !isNode(e.type)).map(e => [e.tag, `${e.summary.map(s => s[1]).join(', ')}${e.spared ? ', A/B' : ''}; E ${r1(e.e)}, N ${r1(e.n)}`])), lines: Object.fromEntries(r.lines.map(l => [`Line ${l.no}`, `${l.tag}, ${r1(legs(pp.runs.get(l.id)!).reduce((s, g) => s + g.length, 0))} m`])), material: Object.fromEntries(mto(p).map(m => [`${m.item}, ${m.size}, ${m.cls}`, m.qty]).reduce((a, [k, q]) => a.set(k as string, (a.get(k as string) ?? 0) + (q as number)), new Map<string, number>())), docs: Object.fromEntries(inPhase(p).map(i => [i.key, i.control.rev])) };
}
export interface Change { group: 'Equipment' | 'Lines' | 'Material'; what: string; was: string; now: string }
export function changes(p: Project, a: Snapshot): Change[] {
  const b = snapshot(p), o: Change[] = [], cmp = (group: Change['group'], x: Record<string, string | number>, y: Record<string, string | number>) => { for (const k of new Set([...Object.keys(x), ...Object.keys(y)])) { const u = x[k], v = y[k]; if (u === undefined || v === undefined || (typeof u === 'number' ? Math.abs(u - (v as number)) > 0.051 : u !== v)) o.push({ group, what: k, was: u === undefined ? 'Not there' : String(u), now: v === undefined ? 'Removed' : typeof v === 'number' ? String(Math.round(v * 10) / 10) : v }); } };
  cmp('Equipment', a.equipment, b.equipment); cmp('Lines', a.lines, b.lines); cmp('Material', a.material, b.material); return o;
}
/** The last design issued for a review, before the given one */
export const lastIssue = (p: Project, before?: string) => { const l = [...(p.reviews ?? [])], i = before ? l.findIndex(r => r.id === before) : l.length; return l.slice(0, i < 0 ? l.length : i).findLast(r => r.snap); };

// ---------------------------------------------------------------- Issue, approve, move on
/** Set the status of every document made here and record the design as it stands */
export function issue(p: Project, id: string): Project {
  const r = p.reviews!.find(q => q.id === id)!, st: DocStatus = r.kind === 'final' ? 'IFA' : 'IFR', date = today(), docs = { ...p.docs }; for (const i of inPhase(p)) if (i.type.source !== 'external') docs[i.key] = { ...i.control, status: st, date };
  const q = patchProject(p, { docs }); return patchReview(q, id, { snap: snapshot(q) });
}
export interface Gate { ok: boolean; label: string; note: string }
/** What should be in order before the phase is approved */
export function gate(p: Project, id: string): Gate[] {
  const r = p.reviews!.find(q => q.id === id)!, open = openComments(p, r.phase).filter(q => q.c.status === 'Open').length, errs = checks(p).filter(c => c.level === 'error').length, warn = checks(p).filter(c => c.level === 'warning').length, ext = inPhase(p).filter(i => i.type.source === 'external' && i.control.status === 'Not started').length, n = r.snap ? changes(p, r.snap).length : 0;
  return [{ ok: !!r.snap && !n, label: 'Documents issued for approval', note: !r.snap ? 'Not issued yet' : n ? `${n} changes since ${r.snap.on}; issue them again` : `Issued on ${r.snap.on}` }, { ok: !open, label: 'Comments answered', note: open ? `${open} still open` : 'None open' }, { ok: !errs, label: 'Design checks', note: errs ? `${errs} errors` : warn ? `No errors, ${warn} warnings` : 'All pass' }, { ok: !ext, label: 'Documents prepared elsewhere', note: ext ? `${ext} not started` : 'All started' }];
}
export function decide(p: Project, id: string, decision: Decision | undefined, by: string): Project {
  const q = patchReview(p, id, decision ? { decision, decidedBy: by, decidedOn: today() } : { decision: undefined, decidedBy: undefined, decidedOn: undefined }); return q;
}
const up = (rev: string) => { const m = /^([A-Y])$/i.exec(rev); if (m) return String.fromCharCode(rev.charCodeAt(0) + 1); const n = Number(rev); return Number.isInteger(n) ? String(n + 1) : `${rev}1`; };
/** Move to another phase. Documents that carry over go to the next revision and back to work in progress. */
export function startPhase(p: Project, ph: ProjectPhase): Project {
  const docs = { ...p.docs }, q = { ...p, phase: ph }, there = new Set(inPhase(q).map(i => i.key)); for (const i of register(p)) { const c = p.docs[i.key]; if (c && there.has(i.key) && ['IFR', 'IFA', 'IFD', 'IFC'].includes(c.status)) docs[i.key] = { ...c, rev: up(c.rev), status: 'In progress', date: today() }; }
  return patchProject(p, { phase: ph, docs });
}
/** Add a document type to a phase, or leave it out */
export function setInPhase(p: Project, type: string, on: boolean, normal: boolean): Project { const s = p.scope?.[p.phase] ?? { add: [], drop: [] }, add = s.add.filter(k => k !== type), drop = s.drop.filter(k => k !== type); if (on !== normal) (on ? add : drop).push(type); const scope = { ...p.scope, [p.phase]: { add, drop } }; if (!add.length && !drop.length) delete scope[p.phase]; return patchProject(p, { scope: Object.keys(scope).length ? scope : undefined }); }

const ST: CommentStatus[] = ['Open', 'Answered', 'Closed'], DEC: Decision[] = ['Approved', 'Approved with comments', 'Not approved'];
export function cleanReviews(x: unknown): Project['reviews'] {
  if (!Array.isArray(x)) return undefined; const s = (v: unknown) => typeof v === 'string' ? v : '', rec = (v: unknown) => v && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, never> : {};
  const o = (x as Review[]).filter(r => r && typeof r.id === 'string' && readPhase(r.phase)).map((r): Review => ({ id: r.id, phase: readPhase(r.phase)!, kind: r.kind === 'final' ? 'final' : 'progress', date: s(r.date), title: s(r.title).replace(/^(APS|APD) /, m => `${OLD[m.trim()]} `), people: s(r.people), comments: (Array.isArray(r.comments) ? r.comments : []).filter(c => c && typeof c.id === 'string').map((c, i) => ({ id: c.id, no: Number.isFinite(c.no) ? c.no : i + 1, doc: s(c.doc), text: s(c.text), by: s(c.by), ...(c.owner && { owner: s(c.owner) }), ...(c.due && { due: s(c.due) }), ...(c.reply && { reply: s(c.reply) }), status: ST.includes(c.status) ? c.status : 'Open' })), ...(r.snap && { snap: { on: s(r.snap.on), equipment: rec(r.snap.equipment), lines: rec(r.snap.lines), material: rec(r.snap.material), docs: rec(r.snap.docs) } }), ...(r.decision && DEC.includes(r.decision) && { decision: r.decision, decidedBy: s(r.decidedBy), decidedOn: s(r.decidedOn) }) }));
  return o.length ? o : undefined;
}
