// Bikes that come from a model file (a spec in bikes.js with `ride`): hides the built-in cockpit and shows the imported one.
// It wears bike.js's own materials (same reflections, same shader programs), our live dash sits in its screen, and the rider's hands fit its grips.
import * as THREE from 'three';

const px = (r, g, b, srgb) => { const t = new THREE.DataTexture(new Uint8Array([r, g, b, 255]), 1, 1); if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.needsUpdate = true; return t; };

export async function create(ctx) { // runs right after bike.js: everything hanging on the bike now is the built-in one
  const { bikeRoot, steerRoot } = ctx, bars = ctx.barsRoot || steerRoot, own = ctx.modules.bike; if (!own?.materials) return {};
  const wrap = root => { const g = new THREE.Group(), kids = root.children.filter(c => c !== steerRoot && c !== bars); root.add(g); for (const k of kids) g.add(k); return g; };
  const home = [wrap(bikeRoot), wrap(bars)], M = own.materials, cache = new Map(); let shown = null, dashHome = null;
  let glassM = null; home[0].traverse(o => { if (o.isMesh && o.renderOrder === 5) glassM = o.material; });
  const twin = (m, set) => { const c = m.clone(); c.onBeforeCompile = m.onBeforeCompile; c.customProgramCacheKey = m.customProgramCacheKey; return Object.assign(c, set); };

  function dress(root, spec) {
    const orm = px(255, 78, 20), W = { metal: M.metal, plastic: M.parts, rubber: M.rubber, carbon: M.carbon, glass: glassM, paint: twin(M.paint, { map: px(255, 255, 255, true), metalnessMap: orm, roughnessMap: orm, clearcoatMap: orm }) };
    if (W.paint.emissiveMap) W.paint.emissiveMap = px(0, 0, 0, true);
    const fixed = new THREE.Group(), turn = new THREE.Group(), list = []; root.updateMatrixWorld(true); root.traverse(o => { if (o.isMesh) list.push(o); });
    for (const o of list) {
      const kind = o.material.name; let g = o.geometry; if (kind === 'glow') continue;
      for (const n of ['position', 'normal']) { const s = g.attributes[n], f = new Float32Array(s.count * 3); for (let i = 0; i < s.count; i++) { f[i * 3] = s.getX(i); f[i * 3 + 1] = s.getY(i); f[i * 3 + 2] = s.getZ(i); } g.setAttribute(n, new THREE.BufferAttribute(f, 3)); } // the file stores small integers: unpack before scaling
      g.applyMatrix4(o.matrixWorld);
      let m = W[kind]; if (kind === 'tex') { const t = o.material.map; t.anisotropy = 8; m = W.tex ||= twin(M.plastic, { map: t, color: new THREE.Color(0xffffff) }); }
      if (kind === 'carbon') { // weave at its real size: project each face along its main direction (needs unshared corners)
        g = g.toNonIndexed(); const p = g.attributes.position, u = new Float32Array(p.count * 2), a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
        for (let i = 0; i < p.count; i += 3) { a.fromBufferAttribute(p, i); b.fromBufferAttribute(p, i + 1).sub(a); c.fromBufferAttribute(p, i + 2).sub(a); b.cross(c); const x = Math.abs(b.x), y = Math.abs(b.y), z = Math.abs(b.z), k = y >= x && y >= z ? [0, 2] : x >= z ? [2, 1] : [0, 1]; for (let j = i; j < i + 3; j++) { a.fromBufferAttribute(p, j); u[j * 2] = a.getComponent(k[0]) * 14; u[j * 2 + 1] = a.getComponent(k[1]) * 14; } }
        g.setAttribute('uv', new THREE.BufferAttribute(u, 2));
      }
      const p = g.attributes.position, n = p.count, c = new Float32Array(n * 3).fill(1), src = g.attributes.color;
      if (kind === 'paint' || kind === 'metal' || kind === 'plastic') for (let i = 0; i < n; i++) { c[i * 3] = src.getX(i); c[i * 3 + 1] = src.getY(i); c[i * 3 + 2] = src.getZ(i); }
      if (kind === 'glass') for (let i = 0; i < n; i++) { c[i * 3] = .95; c[i * 3 + 1] = 0; }
      g.setAttribute('color', new THREE.BufferAttribute(c, 3));
      if (kind !== 'tex' && kind !== 'carbon') { const u = new Float32Array(n * 2); for (let i = 0; i < n; i++) { const x = p.getX(i), y = p.getY(i), z = p.getZ(i); if (kind === 'glass') { u[i * 2] = .5 + x / .62; u[i * 2 + 1] = (y - .92) / .30; } else { u[i * 2] = (x + y * .4) * 2.5; u[i * 2 + 1] = (z + y * .5) * 2.5; } } g.setAttribute('uv', new THREE.BufferAttribute(u, 2)); }
      const q = new THREE.Mesh(g, m); q.castShadow = q.receiveShadow = kind !== 'glass'; q.frustumCulled = false; if (kind === 'glass') q.renderOrder = 5; (/_s$/.test(o.name) ? turn : fixed).add(q);
    }
    return { fixed, turn, spec };
  }
  async function load(spec) {
    if (!cache.has(spec.id)) cache.set(spec.id, (async () => { const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js'); const g = await new GLTFLoader().register(p => { p.textureLoader = new THREE.TextureLoader(); return { name: 'img' }; }).loadAsync(new URL('../' + spec.ride, import.meta.url).href); const k = dress(g.scene, spec); k.fixed.visible = k.turn.visible = false; bikeRoot.add(k.fixed); bars.add(k.turn); return k; })().catch(e => { cache.delete(spec.id); throw e; }));
    return cache.get(spec.id);
  }
  function show(k) {
    if (shown) shown.fixed.visible = shown.turn.visible = false; shown = k; for (const h of home) h.visible = !k; if (k) k.fixed.visible = k.turn.visible = true;
    const d = ctx.modules.dash?.screen?.parent; if (!d) return; dashHome ||= { p: d.position.clone(), r: d.rotation.x, s: d.scale.x };
    const s = k?.spec.screenAt; if (s) { d.position.set(s[0], s[1], s[2]); d.rotation.x = s[3]; d.scale.setScalar(s[4]); } else { d.position.copy(dashHome.p); d.rotation.x = dashHome.r; d.scale.setScalar(dashHome.s); }
  }
  let want = null;
  async function setBike(spec) {
    want = spec; if (!spec.ride) return show(null);
    try { const k = await load(spec); if (want === spec) show(k); } catch (e) { console.warn('bike model did not load, keeping the built-in one', e); if (want === spec) show(null); }
  }
  if (ctx.state.bike?.ride) await load(ctx.state.bike).catch(() => {}); // saved choice: ready before the first frame
  return { setBike, get shown() { return shown; } };
}
