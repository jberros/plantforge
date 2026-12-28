/** Hazardous zones as see-through bodies */
import * as THREE from 'three';
import type { Project } from '../core/types';
import { hac, type Volume } from '../core/hac';

const COL = [0xb3123b, 0xe08a1e, 0x1a9bb0];
/** Plan shape grown by r, as a rounded rectangle or a circle */
function shape(v: Volume, r: number): THREE.Shape {
  const s = new THREE.Shape(); if ('c' in v.base) { s.absarc(v.base.c[0], v.base.c[1], Math.max(0.05, v.base.R + r), 0, Math.PI * 2, false); return s; }
  const q = v.base.rect; if (r < 0.01) { s.moveTo(q.x0, q.y0); s.lineTo(q.x1, q.y0); s.lineTo(q.x1, q.y1); s.lineTo(q.x0, q.y1); s.closePath(); return s; }
  s.absarc(q.x1, q.y1, r, 0, Math.PI / 2, false); s.absarc(q.x0, q.y1, r, Math.PI / 2, Math.PI, false); s.absarc(q.x0, q.y0, r, Math.PI, Math.PI * 1.5, false); s.absarc(q.x1, q.y0, r, Math.PI * 1.5, Math.PI * 2, false); s.closePath(); return s;
}
export function zoneModel(p: Project): THREE.Group {
  const x = hac(p), g = new THREE.Group(), mats = COL.map((color, i) => new THREE.MeshStandardMaterial({ color, transparent: true, opacity: i === 2 ? 0.16 : 0.32, depthWrite: false, roughness: 1, metalness: 0, side: THREE.DoubleSide }));
  const slab = (parent: THREE.Object3D, s: THREE.Shape, z0: number, z1: number, m: THREE.Material) => { if (z1 - z0 < 0.01) return; const q = new THREE.Mesh(new THREE.ExtrudeGeometry(s, { depth: z1 - z0, bevelEnabled: false, curveSegments: 10 }), m); q.rotation.x = -Math.PI / 2; q.position.y = z0; parent.add(q); };
  for (const v of x.volumes) {
    const m = mats[v.zone], o = new THREE.Group(); o.name = `Zone ${v.zone}, ${x.sources[v.src - 1].tag}`; g.add(o);
    if (!v.r || v.flat) { slab(o, shape(v, v.r), Math.max(0, v.z0), v.z1, m); continue; }
    if ('c' in v.base && !v.base.R) { const q = new THREE.Mesh(new THREE.SphereGeometry(v.r, 16, 10), m); q.position.set(v.base.c[0], v.z0, -v.base.c[1]); o.add(q); continue; }
    const lo = v.down ? 0 : Math.max(0, v.z0 - v.r); slab(o, shape(v, v.r), lo, v.z1, m); const n = 5; for (let i = 0; i < n; i++) { const t = (i + 0.5) / n; slab(o, shape(v, v.r * Math.sqrt(1 - t * t)), v.z1 + v.up * i / n, v.z1 + v.up * (i + 1) / n, m); }
  }
  return g;
}
