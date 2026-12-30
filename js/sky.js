// Sky dome, sun + fill lights (world and cockpit), shadows, fog, reflections. The only source of light in the game.
import * as THREE from 'three';
import { rng, lerp, smooth, damp } from './util.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z), C = (r, g, b) => new THREE.Color(r, g, b);
const THEMES = {
  day: {
    sunDir: V(-.80, .60, .30).normalize(), keyDir: V(-.80, .60, .30).normalize(), sun: C(1, .90, .74), sunI: 4.6, shadow: 1,
    zenith: C(.018, .085, .36), mid: C(.075, .27, .82), horizon: C(.66, .84, 1.06), glow: C(1, .82, .58), cloud: C(1.05, 1.1, 1.18), ground: C(.30, .275, .235),
    fog: C(.50, .64, .82), fogD: .00095, hemiSky: C(.80, .86, 1), hemiGnd: C(.56, .48, .38), hemiI: .50, env: .46, bikeEnv: .85, bikeHemi: .45,
  },
  dusk: {
    sunDir: V(-.42, .035, -.90).normalize(), keyDir: V(-.38, .70, -.60).normalize(), sun: C(1, .87, .78), sunI: .8, shadow: .55,
    zenith: C(.10, .15, .25), mid: C(.21, .29, .44), horizon: C(.42, .31, .30), glow: C(2.1, .62, .18), cloud: C(.13, .165, .245), ground: C(.075, .075, .08),
    fog: C(.21, .20, .235), fogD: .00105, hemiSky: C(.62, .74, 1), hemiGnd: C(.36, .31, .28), hemiI: .55, env: .95, bikeEnv: 1.5, bikeHemi: .5,
  },
  night: { // sunDir = the moon as seen; keyDir = where its light comes from
    sunDir: V(.40, .205, -.90).normalize(), keyDir: V(.36, .74, -.57).normalize(), sun: C(.62, .66, 1), sunI: .10, shadow: .8,
    zenith: C(.0016, .0011, .0062), mid: C(.0036, .0027, .0120), horizon: C(.010, .0075, .017), glow: C(.040, .022, .030), cloud: C(.0060, .0050, .0135), ground: C(.012, .010, .014),
    fog: C(.0075, .0060, .0135), fogD: .0012, hemiSky: C(.66, .62, 1), hemiGnd: C(.70, .58, .60), hemiI: .09, env: .55, bikeEnv: .80, bikeHemi: .06, head: 7.6, lamp: 7.8, open: .6,
  },
};
const clamp01 = v => Math.min(1, Math.max(0, v));
const LAMP = { S0: 27, GAP: 160 / 3, X: -7.0, H: 12.8 }; // the median street lamps scenery.js plants, as light sources

/* Two analytic lights that ride in SpotLight slots of the world scene, flagged by a negative distance:
   -1 = our headlight (low beam with hot spot, spill and a cut-off that rolls with the bike; decay carries the lean angle)
   -2 = the endless row of street lamps (decay carries the road's curvature, the cone cosines a dark interval for tunnels)
   They light everything that uses a standard material, cost nothing extra per lamp and are skipped when their intensity is 0. */
{
  const SC = THREE.ShaderChunk, a = 'vec3 lVector = spotLight.position - geometryPosition;';
  if (!SC.lights_pars_begin.includes('ROWGAP')) {
    SC.lights_pars_begin = 'vec4 ROWLAMP( float i ) { float k = mod( i + 24., 12. ); return k > 6.5 && k < 8.5 ? vec4( 1.15, .62, .20, 1. ) : vec4( 1., 1., 1., k > 2.5 && k < 3.5 ? .35 : 1. ); }\n' + SC.lights_pars_begin;
    SC.lights_pars_begin = SC.lights_pars_begin.replace(a, a + /* glsl */`
      if ( spotLight.distance < 0. ) { // ROWGAP
        light.color = vec3( 0. ); light.visible = false; light.direction = vec3( 0., 0., 1. ); if ( spotLight.color == vec3( 0. ) ) return;
        vec3 q = - lVector, F = - spotLight.direction, U0 = viewMatrix[ 1 ].xyz, R = normalize( cross( F, U0 ) ), U = cross( R, F );
        float z = dot( q, F ), I; vec3 lampC = vec3( 1. );
        if ( spotLight.distance > -1.5 ) {
          if ( z < .3 ) return; float d = length( q ), cs = cos( spotLight.decay ), sn = sin( spotLight.decay );
          float x0 = dot( q, R ), y0 = dot( q, U ), ha = ( x0 * cs - y0 * sn ) / z, hb = ( y0 * cs + x0 * sn ) / z;
          float cut = - .004 + clamp( ha, 0., .2 ) * .16, below = smoothstep( cut + .010, cut - .014, hb );
          float hot = exp( - ha * ha * 22. - ( hb + .035 ) * ( hb + .035 ) * 420. ), spill = exp( - ha * ha * 1.6 + min( hb, 0. ) * 2.6 );
          I = below * ( spotLight.distance < -1.1 ? hot * .24 + spill * .44 : hot * 1.25 + spill * .30 ) + .030 * exp( - ha * ha * 3. - hb * hb * 9. );
          I *= smoothstep( 115., 40., d ) / ( 1. + d * d * ( spotLight.distance < -1.1 ? .0050 : .0016 ) ) * smoothstep( .6, 4.5, z );
          light.direction = normalize( lVector + U0 * d * .20 ); // lifted: keeps the grazing road readable
        } else {
          float n = floor( z / ${LAMP.GAP.toFixed(4)} + .5 ), al = z - n * ${LAMP.GAP.toFixed(4)}, la = dot( q, R ) - .5 * spotLight.decay * z * z, v = dot( q, U );
          if ( v > 0. || z < -90. || z > 420. || ( z > spotLight.coneCos * 1000. - 300. && z < spotLight.penumbraCos * 1000. - 300. ) ) return;
          float b = ${LAMP.GAP.toFixed(4)} - abs( al ), k = la * la + v * v, d2 = al * al + k, e2 = b * b + k, h2 = v * v;
          // colour runs with the lamp's own number (distance = -2 - number mod 12): two of twelve are old sodium lamps, one is weak
          float i0 = n - spotLight.distance - 2., i1 = i0 + ( al > 0. ? 1. : -1. );
          vec4 L0 = ROWLAMP( i0 ), L1 = ROWLAMP( i1 ); float w0 = pow( h2 / d2, 1.25 ) * L0.w, w1 = pow( h2 / e2, 1.25 ) * L1.w; // soft pools: LED lenses spread the light along the road
          I = smoothstep( 0., -2.5, v ) * smoothstep( 420., 300., z ) * smoothstep( -90., -60., z ) * ( 1. - .45 * smoothstep( 15., 140., z ) ); lampC = L0.rgb * w0 + L1.rgb * w1; I *= w0 + w1; lampC /= max( w0 + w1, 1e-6 );
          light.direction = normalize( - F * al - R * la - U * v );
        }
        light.color = spotLight.color * lampC * I; light.visible = I > .0004; return;
      }`);
    const re = 'RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );';
    let n = 0; SC.lights_fragment_begin = SC.lights_fragment_begin.replaceAll(re, m => ++n === 1 ? `if ( directLight.visible ) { ${m} }` : n === 2 ? `if ( directLight.visible ) { vec3 beam = directLight.color;
          if ( spotLight.distance < 0. && spotLight.distance > -1.5 ) directLight.color *= 1. - .72 * smoothstep( .25, .75, dot( geometryNormal, geometryViewDir ) ); // the road needs the beam, the backs of cars and riders must not burn out
          ${m}
          #if !defined( USE_CLEARCOAT ) && defined( STANDARD )
          // bright paint and sign faces are retroreflective: they flare back at the rider whatever the angle
          if ( spotLight.distance < 0. && spotLight.distance > -1.5 ) reflectedLight.directDiffuse += material.diffuseColor * beam * .30 * smoothstep( .36, .56, max( material.diffuseColor.r, material.diffuseColor.g ) );
          #endif
        }` : m);
  }
}

// tileable multi-octave noise, two decorrelated channels (+ two finer ones)
function noiseTex() {
  const N = 256, d = new Uint16Array(N * N * 4), H = THREE.DataUtils.toHalfFloat, ch = [[6, 5, 11], [6, 5, 23], [24, 3, 31], [3, 5, 47]];
  ch.forEach(([base, oct, seed], c) => {
    const out = new Float32Array(N * N); let amp = 1, tot = 0;
    for (let o = 0, p = base; o < oct; o++, p *= 2, amp *= .52) {
      const r = rng(seed + o * 7), g = new Float32Array(p * p).map(() => r()); tot += amp;
      for (let y = 0; y < N; y++) {
        const fy = y / N * p, y0 = fy | 0, ty = fy - y0, sy = ty * ty * (3 - 2 * ty), a = (y0 % p) * p, b = ((y0 + 1) % p) * p;
        for (let x = 0; x < N; x++) {
          const fx = x / N * p, x0 = fx | 0, tx = fx - x0, sx = tx * tx * (3 - 2 * tx), x1 = (x0 + 1) % p;
          out[y * N + x] += amp * lerp(lerp(g[a + x0], g[a + x1], sx), lerp(g[b + x0], g[b + x1], sx), sy);
        }
      }
    }
    for (let i = 0; i < N * N; i++) d[i * 4 + c] = H(out[i] / tot);
  });
  const t = new THREE.DataTexture(d, N, N, THREE.RGBAFormat, THREE.HalfFloatType);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = true; t.anisotropy = 4; t.needsUpdate = true; return t;
}

const SKY_FS = /* glsl */`
precision highp float; varying vec3 vDir;
uniform sampler2D tN; uniform vec3 uSun, uZen, uMid, uHor, uGlow, uCloud, uGround; uniform float uT, uDusk, uEnv, uRider;
float n1(vec2 p){ return texture2D(tN,p).r; }
vec3 day(vec3 d){
  float y=max(d.y,0.), mu=max(dot(d,uSun),0.);
  vec3 c=mix(uMid,uZen,smoothstep(.10,.75,y)); c=mix(c,uHor,exp(-y*11.)); c=mix(c,uHor*vec3(1.08,1.02,.95),.6*exp(-y*38.));
  // cirrus: wind-combed streaks on a high plane, warped so they feather
  vec2 p=d.xz/(y+.10); p=mat2(.82,-.57,.57,.82)*p;
  vec2 w=texture2D(tN,p*.021+uT*.0004).rg-.5;
  vec2 q=p*vec2(.030,.105)+w*vec2(.16,.24)+vec2(uT*.0006,0.);
  float a=texture2D(tN,q).r, b=texture2D(tN,q*vec2(2.3,3.7)+w*.18).g, f=texture2D(tN,q*vec2(3.,9.)+.37).b;
  float cover=texture2D(tN,p*.012+.31).a;
  float ci=smoothstep(.44,.80,a*.62+b*.26+f*.16+(cover-.5)*.62); ci*=.35+.65*b;
  ci*=smoothstep(.015,.11,y); c=mix(c,uCloud,clamp(ci*1.05,0.,.85));
  c+=uGlow*(.30*pow(mu,6.)+.55*pow(mu,48.)+2.2*pow(mu,700.));
  if(uEnv<.5) c+=vec3(1.,.9,.72)*22.*smoothstep(.99962,.99985,mu);
  return c;
}
vec3 dusk(vec3 d){
  float y=max(d.y,0.); vec2 az=normalize(d.xz+1e-5); float s=dot(az,normalize(uSun.xz))*.5+.5; float s2=s*s*s;
  vec3 c=mix(uMid,uZen,smoothstep(.05,.8,y));
  vec3 pink=mix(vec3(.34,.33,.42),vec3(.78,.42,.38),s2), org=mix(vec3(.50,.36,.33),uGlow*1.25,s2);
  c=mix(c,pink,exp(-pow(y/.062,1.6))*.85); c=mix(c,org,exp(-pow(y/.022,1.4)));
  // stratus deck in long horizontal rolls; undersides catch the last light
  vec2 p=d.xz/(y+.085); vec2 w=texture2D(tN,p*.017+uT*.0005).rg-.5;
  vec2 q=vec2(p.x*.030,p.y*.062)+w*.16+vec2(uT*.0008,0.);
  float a=texture2D(tN,q).r, b=texture2D(tN,q*vec2(2.6,3.4)+.2).g, f=texture2D(tN,q*vec2(4.,7.)).b;
  float m=a*.66+b*.27+f*.10; float cl=smoothstep(.34,.56,m), thick=smoothstep(.46,.68,m);
  vec3 lit=mix(vec3(.30,.36,.49),vec3(.95,.48,.36),s2*exp(-y*22.)), cc=mix(lit,uCloud,thick);
  float bands=smoothstep(.40,.62,texture2D(tN,vec2(atan(d.x,-d.z)*.35,y*2.6)+w*.05).r); // thin bars crossing the glow
  c=mix(c,cc,cl*smoothstep(.022,.085,y)*.95);
  c=mix(c,mix(vec3(.17,.19,.27),vec3(.42,.22,.22),s2),bands*.6*smoothstep(.008,.022,y)*(1.-smoothstep(.05,.12,y)));
  c+=uGlow*s2*s2*(.35*exp(-y*y*2500.)+.08*exp(-y*14.));
  return c;
}
float h2(vec2 p){ vec3 q=fract(vec3(p.xyx)*.1031); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
vec3 night(vec3 d){
  float y=max(d.y,0.), mu=max(dot(d,uSun),0.), az=atan(d.x,-d.z);
  vec3 c=mix(uMid,uZen,smoothstep(.0,.55,y));
  // city glow: sodium over downtown, teal LEDs elsewhere, uneven along the horizon
  float blot=texture2D(tN,vec2(az*.16+.1,.63)).g, dt=exp(-pow((az-.27)/.55,2.)), v=.35+1.5*smoothstep(.3,.7,blot);
  c+=uGlow*(v*.42+dt*.75)*(exp(-y*13.)*.36+exp(-y*36.)*.7);
  c+=vec3(.003,.003,.011)*(1.25-dt)*(1.4-v*.55)*(exp(-y*9.)*.5+exp(-y*28.)*.5);
  // stars, only where the glow lets them through
  vec2 su=vec2(az*62.,asin(clamp(d.y,-1.,1.))*62.), ci=floor(su); float hs=h2(ci); vec2 o=vec2(h2(ci+7.1),h2(ci+3.7))*.7+.15; float sr=length(su-ci-o);
  vec3 st=mix(vec3(1.,.86,.7),vec3(.75,.86,1.),h2(ci+1.9))*step(.80,hs)*smoothstep(.085,.02,sr)*(.03+.40*pow(h2(ci+5.3),5.))*smoothstep(.06,.28,y);
  // thin cloud: silver near the moon, brown from below near the city
  vec2 p=d.xz/(y+.09); vec2 w=texture2D(tN,p*.017+uT*.0005).rg-.5; vec2 q=vec2(p.x*.030,p.y*.055)+w*.17+vec2(uT*.0009,.4);
  float m=texture2D(tN,q).r*.66+texture2D(tN,q*vec2(2.6,3.4)+.2).g*.27+texture2D(tN,q*vec2(4.,7.)).b*.10, cl=smoothstep(.40,.68,m)*smoothstep(.02,.12,y);
  vec3 cc=uCloud*(.30+1.0*pow(mu,30.)+3.*pow(mu,400.))+uGlow*exp(-y*7.)*(.16+.35*dt);
  c=mix(c+st,cc,cl*.72);
  float disc=smoothstep(.99984,.99988,mu), mr=texture2D(tN,(d.xy-uSun.xy)*7.+.3).r;
  c+=vec3(.80,.86,1.)*(disc*(.13+.22*smoothstep(.35,.62,mr))*(1.-cl*.45)*(1.-uEnv)+.0016*pow(mu,120.)+.012*pow(mu,2200.));
  return c;
}
void main(){
  vec3 d=normalize(vDir); vec3 c=uDusk>1.5?night(d):uDusk>.5?dusk(d):day(d);
  if(uEnv>.5){ // reflection probe: ground, skyline, and the rider's dark mass behind the cockpit
    float az=atan(d.x,-d.z), h=texture2D(tN,vec2(az*1.7+.13,.4)).b; h=.03+.20*smoothstep(.45,.75,h);
    vec3 bld=mix(uGround*.55,uMid*.35,.35); c=mix(c,bld,smoothstep(h+.04,h-.04,d.y)*.85);
    if(uDusk>1.5){ // lit windows, strings of street lamps and the wash of light under them
      vec2 wg=vec2(az*46.,d.y*70.), wi=floor(wg); float on=step(.60,h2(wi))*step(d.y,h)*smoothstep(.0,.015,d.y);
      c+=mix(vec3(1.,.62,.28),vec3(.55,.85,1.),step(.72,h2(wi+3.)))*on*(.25+1.3*h2(wi+9.))*.9;
      float ax=abs(d.x)/max(abs(d.z),.05); c+=vec3(.84,.88,1.15)*(4.5*exp(-pow((d.y-.10-.34*exp(-ax*1.2))/.035,2.))*step(.55,fract(az*5.1)))*exp(-ax*.7)*step(.02,d.y);
    }
    float g=smoothstep(.01,-.02,d.y); vec3 gr=uGround*(.8+.4*texture2D(tN,d.xz/(abs(d.y)+.12)*.05).r); c=mix(c,gr,g);
    if(uRider>.5){ float r=dot(d,normalize(vec3(0.,.42,.9))); c*=mix(1.,.10,smoothstep(.60,.80,r)); }
  } else c=mix(c,uDusk>1.5?uHor*.7:uDusk>.5?mix(uHor,c,.5)*.6:uHor*.92,smoothstep(.0,-.02,d.y));
  gl_FragColor=vec4(c,uEnv>.5?1.:.55);
}`;

export async function create(ctx) {
  const { renderer, scene, bikeScene, bikeRoot, camera, path } = ctx;
  const u = { tN: { value: noiseTex() }, uSun: { value: V(0, 1, 0) }, uZen: { value: C() }, uMid: { value: C() }, uHor: { value: C() }, uGlow: { value: C() }, uCloud: { value: C() }, uGround: { value: C() }, uT: { value: 0 }, uDusk: { value: 0 } };
  const VS = far => `varying vec3 vDir; void main(){ vDir=position; vec4 p=projectionMatrix*vec4(mat3(viewMatrix)*position,1.); gl_Position=${far ? 'p.xyww' : 'p'}; }`;
  const skyMat = (env, rider) => new THREE.ShaderMaterial({ uniforms: { ...u, uEnv: { value: env }, uRider: { value: rider } }, vertexShader: VS(!env), fragmentShader: SKY_FS, side: THREE.BackSide, depthWrite: false, fog: false, toneMapped: false });
  const geo = new THREE.SphereGeometry(10, 32, 16);
  const dome = new THREE.Mesh(geo, skyMat(0, 0)); dome.frustumCulled = false; dome.renderOrder = 1e4; dome.name = 'sky'; scene.add(dome); // last of the opaques: only fills visible sky

  /* lights */
  const sun = new THREE.DirectionalLight(0xffffff, 1), hemi = new THREE.HemisphereLight(0xffffff, 0xffffff, 1);
  sun.castShadow = true; scene.add(sun, sun.target, hemi);
  const SH = { w: 38, len: 52, ahead: 38, size: ctx.mobile ? 1536 : 2048, dist: 130 }; // half extents in light space
  const sc = sun.shadow.camera; sun.shadow.mapSize.set(SH.size, SH.size); sun.shadow.bias = -.0005; sun.shadow.normalBias = .05; sun.shadow.radius = 1.6;
  sc.left = -SH.w; sc.right = SH.w; sc.top = SH.len; sc.bottom = -SH.len; sc.near = 1; sc.far = 270; sc.up.set(0, 0, -1); sc.updateProjectionMatrix();
  const bSun = new THREE.DirectionalLight(0xffffff, 1), bHemi = new THREE.HemisphereLight(0xffffff, 0xffffff, 1);
  bSun.castShadow = true; bikeScene.add(bSun, bSun.target, bHemi);
  const bc = bSun.shadow.camera; bSun.shadow.mapSize.set(1024, 1024); bSun.shadow.bias = -.0006; bSun.shadow.normalBias = .004; bSun.shadow.radius = 1.8;
  bc.left = bc.bottom = -.68; bc.right = bc.top = .68; bc.near = .1; bc.far = 6; bc.updateProjectionMatrix();
  scene.fog = new THREE.FogExp2(0xffffff, .001);
  // night only (intensity 0 otherwise, so switching themes never recompiles a shader)
  const head = new THREE.SpotLight(0xf3f6ff, 0, -1, .5), row = new THREE.SpotLight(0xeae6ff, 0, -2, .5), pass = new THREE.PointLight(0xd8dcff, 0, 70, 2);
  scene.add(head, head.target, row, row.target); bikeScene.add(pass); const hf = V(), hq = new THREE.Vector3(); let lastN = -1, d0 = 0, d1 = 0, side = 0;

  /* reflections: one probe per theme and scene, built once */
  const pm = new THREE.PMREMGenerator(renderer), probes = {}, envScene = new THREE.Scene(), envMats = [skyMat(1, 0), skyMat(1, 1)], envDome = new THREE.Mesh(geo, envMats[0]); envScene.add(envDome);
  const probe = t => probes[t] ||= envMats.map(m => { envDome.material = m; return pm.fromScene(envScene, 0, .1, 100).texture; });

  let T = THEMES.day, cur = '';
  const sunDir = V(0, 1, 0), key = V(0, 1, 0), ax = V(), ay = V(), c = V(), g = V(), hemiW = C();
  function setTheme(t) {
    if (t === cur) return; cur = t; T = THEMES[t] || THEMES.day;
    sunDir.copy(T.sunDir); key.copy(T.keyDir); u.uSun.value.copy(sunDir); u.uZen.value.copy(T.zenith); u.uMid.value.copy(T.mid); u.uHor.value.copy(T.horizon); u.uGlow.value.copy(T.glow); u.uCloud.value.copy(T.cloud); u.uGround.value.copy(T.ground); u.uDusk.value = t === 'night' ? 2 : t === 'dusk' ? 1 : 0;
    for (const l of [sun, bSun]) { l.color.copy(T.sun); l.intensity = T.sunI; l.shadow.intensity = T.shadow; }
    for (const h of [hemi, bHemi]) { h.color.copy(T.hemiSky); h.groundColor.copy(T.hemiGnd); }
    hemi.intensity = T.hemiI; scene.fog.color.copy(T.fog); scene.fog.density = T.fogD;
    const p = probe(t in THEMES ? t : 'day'); scene.environment = p[0]; bikeScene.environment = p[1]; scene.environmentIntensity = T.env;
    // light-space axes, used to snap the shadow box to whole texels
    ax.set(0, 0, -1).cross(key).normalize(); ay.copy(key).cross(ax).normalize();
  }
  function snap(l, dist, tx, ty) {
    const a = c.dot(ax), b = c.dot(ay); c.addScaledVector(ax, Math.round(a / tx) * tx - a).addScaledVector(ay, Math.round(b / ty) * ty - b);
    l.target.position.copy(c); l.position.copy(c).addScaledVector(key, dist); l.updateMatrixWorld(); l.target.updateMatrixWorld();
  }
  let tick = 0, deep = false, deck = 0;
  function update(dt, state) {
    // deep in a tunnel no sunlight reaches anything within the range of the shadow map: skip drawing it
    if (++tick % 8 === 1) { const t = state.inTunnel > .99 && path.tunnels ? path.tunnels(state.s - 1, state.s + 1)[0] : null; deep = !!t && t.kind !== 'deck' && state.s - t.a > 25 && t.b - state.s > 135; deck = path.tunnels?.(Math.max(0, state.s - 60), state.s + 60)[0]?.kind === 'deck' ? 1 : 0; }
    sun.shadow.autoUpdate = !deep;
    u.uT.value = state.t;
    path.pos(state.s + SH.ahead, state.x * .5, 0, c); snap(sun, SH.dist, SH.w * 2 / SH.size, SH.len * 2 / SH.size);
    c.set(0, .95, -.22).applyMatrix4(bikeRoot.matrixWorld);
    bSun.target.position.copy(c); bSun.position.copy(c).addScaledVector(key, 3); bSun.updateMatrixWorld(); bSun.target.updateMatrixWorld();
    const k = deck ? 0 : smooth(0, 1, state.tunnel) * (1 - (T.open || 0)); // at night there is little sky light left to lose under a roof
    bSun.intensity = T.sunI * (1 - .97 * k); bikeScene.environmentIntensity = T.bikeEnv * (1 - .62 * k); bHemi.intensity = T.bikeHemi * (1 - .4 * k);
    scene.environmentIntensity = T.env * (1 - .3 * k);
    const beam = T.head || 9 * (state.dark || 0); head.intensity = beam; head.distance = T.head ? -1.2 : -1; /* night: a soft low beam, the lamps do the rest */ if (!beam) { row.intensity = pass.intensity = 0; return; } // under a deck tunnel.js does the shading per pixel, and by day the headlight only shows in its dark stretches
    /* headlight: fixed to the fairing. Half of the pitch is taken out so squat and dive do not black out the road */
    head.position.set(0, .93, -.80).applyMatrix4(bikeRoot.matrixWorld); hf.set(0, 0, -1).transformDirection(bikeRoot.matrixWorld); hf.y -= Math.sin(state.wheelie * .55) + .004;
    head.target.position.copy(head.position).addScaledVector(hf, 10); head.decay = state.lean; head.updateMatrixWorld(); head.target.updateMatrixWorld();
    if (!T.head) { row.intensity = pass.intensity = 0; return; }
    /* street lamps: anchor on the lamp nearest to the rider, look along the road from there */
    const n = Math.max(0, Math.round((state.s - LAMP.S0) / LAMP.GAP)), ls = LAMP.S0 + n * LAMP.GAP, h = path.heading(ls), off = (state.s - ls) / LAMP.GAP;
    side = damp(side, path.area?.(state.s + 40) === 'metro' ? 1 : 0, 1.6, dt); const lx = lerp(LAMP.X, 8.9, side), lh = lerp(LAMP.H, 10.7, side); // on the avenue under the metro the lamps stand on the right kerb
    path.pos(ls, lx, lh, row.position); path.pos(ls + 1, lx, lh, row.target.position); row.decay = path.heading(ls + 60) / 60 - h / 60;
    if (n !== lastN) { lastN = n; row.distance = -2 - n % 12; pass.color.set(n % 12 === 7 || n % 12 === 8 ? 0xff9a48 : 0xd8dcff); d0 = d1 = 690; const tn = path.tunnels ? path.tunnels(Math.max(0, ls - 120), ls + 450) : null; if (tn && tn.length) { d0 = tn[0].a - ls - 8; d1 = tn[0].b - ls + 8; } }
    const e0 = clamp01((d0 + 300) / 1000), e1 = clamp01((d1 + 300) / 1000); row.angle = Math.acos(e0); row.penumbra = 1 - Math.acos(e1) / Math.max(row.angle, 1e-3);
    row.intensity = T.lamp * .1; row.updateMatrixWorld(); row.target.updateMatrixWorld();
    /* the same lamp sweeping over the tank and gloves; gone inside tunnels, faded half way to the next lamp */
    pass.position.copy(row.position); pass.intensity = T.lamp * 13 * (1 - smooth(.30, .5, Math.abs(off))) * (1 - (state.inTunnel || 0)) * (1 - .9 * k);
  }
  setTheme(ctx.state.theme);
  if (location.search.includes('auto')) document.getElementById('boot')?.style.setProperty('transition', 'none'); // headless screenshots: no half-faded overlay
  function setShadow(n) { if (n === SH.size) return; SH.size = n; sun.shadow.mapSize.set(n, n); sun.shadow.map?.dispose(); sun.shadow.map = null; sun.shadow.needsUpdate = true; }
  return { sunDir, update, setTheme, setShadow, get theme() { return T; } };
}
