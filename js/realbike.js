// Garage bikes with a realistic body: the S1000 RR model by VTX (CC BY-NC-SA 4.0, see models/LICENSE.txt) taken apart into its panels,
// then repainted, re-equipped and reshaped per bike. Geometry is shared by all bikes with the same body; only paint and tints are per bike.
import * as THREE from 'three';
const nap = () => new Promise(r => { const c = new MessageChannel(); c.port1.onmessage = () => r(); c.port2.postMessage(0); });
let PARTS = null;
// every loose piece of the model: { kind, n (triangles), a (bbox min), b (bbox max), pos, nor, col }, corners unshared
export const parts = () => PARTS ||= (async () => {
  const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js');
  const G = await new GLTFLoader().register(p => { p.textureLoader = new THREE.TextureLoader(); return { name: 'img' }; }).loadAsync(new URL('../models/s1000rr.glb', import.meta.url).href), out = [], list = []; G.scene.updateMatrixWorld(true); G.scene.traverse(o => { if (o.isMesh) list.push(o); });
  for (const o of list) { await nap(); const g = o.geometry, kind = o.material.name, P = g.attributes.position, N = g.attributes.normal, C = g.attributes.color, U = g.attributes.uv, I = g.index.array, n = P.count, v = new THREE.Vector3(), pos = new Float32Array(n * 3), par = new Int32Array(n), seen = new Map();
    const find = x => { while (par[x] !== x) x = par[x] = par[par[x]]; return x; };
    for (let i = 0; i < n; i++) { v.fromBufferAttribute(P, i).applyMatrix4(o.matrixWorld).toArray(pos, i * 3); par[i] = i; const k = (Math.round(pos[i * 3] * 2e4) + 4e4) * 1e10 + (Math.round(pos[i * 3 + 1] * 2e4) + 4e4) * 1e5 + Math.round(pos[i * 3 + 2] * 2e4) + 4e4, q = seen.get(k); if (q === undefined) seen.set(k, i); else par[i] = find(q); }
    for (let t = 0; t < I.length; t += 3) { const a = find(I[t]); par[find(I[t + 1])] = a; par[find(I[t + 2])] = a; }
    const by = new Map(); for (let t = 0; t < I.length; t += 3) { const r = find(I[t]); let l = by.get(r); if (!l) by.set(r, l = []); l.push(I[t], I[t + 1], I[t + 2]); }
    for (const l of by.values()) { const m = l.length, q = { kind, bar: /_s$/.test(o.name), mat: o.material, n: m / 3, a: [9, 9, 9], b: [-9, -9, -9], pos: new Float32Array(m * 3), nor: new Float32Array(m * 3), col: new Float32Array(m * 3), uv: U ? new Float32Array(m * 2) : null };
      for (let i = 0; i < m; i++) { const s = l[i]; for (let k = 0; k < 3; k++) { const w = q.pos[i * 3 + k] = pos[s * 3 + k]; if (w < q.a[k]) q.a[k] = w; if (w > q.b[k]) q.b[k] = w; } q.nor[i * 3] = N.getX(s); q.nor[i * 3 + 1] = N.getY(s); q.nor[i * 3 + 2] = N.getZ(s); q.col[i * 3] = C.getX(s); q.col[i * 3 + 1] = C.getY(s); q.col[i * 3 + 2] = C.getZ(s); if (U) { q.uv[i * 2] = U.getX(s); q.uv[i * 2 + 1] = U.getY(s); } }
      out.push(q); } }
  return out;
})().catch(e => { PARTS = null; throw e; });
// glue pieces together; f(p, n) may move a point
export function glue(L, { uv = false, col = true, warp = null } = {}) {
  let n = 0; for (const q of L) n += q.n * 3; const P = new Float32Array(n * 3), N = new Float32Array(n * 3), C = col ? new Float32Array(n * 3) : null, U = uv ? new Float32Array(n * 2) : null; let i = 0;
  for (const q of L) { P.set(q.pos, i * 3); N.set(q.nor, i * 3); if (C) C.set(q.col, i * 3); if (U && q.uv) U.set(q.uv, i * 2); i += q.n * 3; }
  if (warp) { const v = [0, 0, 0]; for (let k = 0; k < n; k++) { v[0] = P[k * 3]; v[1] = P[k * 3 + 1]; v[2] = P[k * 3 + 2]; warp(v); P[k * 3] = v[0]; P[k * 3 + 1] = v[1]; P[k * 3 + 2] = v[2]; } }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.BufferAttribute(N, 3)); if (C) g.setAttribute('color', new THREE.BufferAttribute(C, 3)); if (U) g.setAttribute('uv', new THREE.BufferAttribute(U, 2)); return g;
}
