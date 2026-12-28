/** Basic solids shared by the 3D builders */
import * as THREE from 'three';
export function box(g: THREE.Object3D, w: number, h: number, d: number, x: number, y: number, z: number, m: THREE.Material) { const q = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); q.position.set(x, y, z); g.add(q); return q; }
export function cyl(g: THREE.Object3D, r: number, h: number, x: number, y: number, z: number, m: THREE.Material, axis: 'x' | 'y' | 'z' = 'y', r2 = r, seg = 32) { const q = new THREE.Mesh(new THREE.CylinderGeometry(r2, r, h, seg), m); if (axis === 'x') q.rotation.z = Math.PI / 2; if (axis === 'z') q.rotation.x = Math.PI / 2; q.position.set(x, y, z); g.add(q); return q; }
