// miami.js: two kinds of area (see path.js AREAS), usually side by side and built as one place.
// ocean: a beach drive. Pastel deco hotels on the left with condo towers behind; promenade, dunes, sand and sea on the right.
// causeway: a long low bridge over a turquoise bay: islands with villas, a marina, cruise ships at a quay, a glass skyline across the water.
// Everything solid is one merged mesh and one shader per 267 m chunk ('ex' = kind + seed, top, floor height, bay width). On top of that:
// two instanced palm draws (near / far), one sea mesh for the whole stretch, one instanced glow draw (dusk and night only).
import * as THREE from 'three';
import { rng, canvasTex, smooth, lerp } from './util.js';

const ZL = 800, CL = ZL / 3, NC = 5, GL = 64, VMAX = 42000, NP = 110, PNEAR = 30, PFAR = 340, MINE = { ocean: 1, causeway: 2 };
const SOLID = 0, DECO = 1, CONDO = 2, GLASS = 3, PORCH = 4, STRIPE = 5, GROUND = 6, SIGN = 7, SHIP = 8, WAKE = 9, LEAF = 10;
const SAND = 0, PROM = 1, LAWN = 2, WALK = 3;       // GROUND sorts
const HX = -38.5, BAY = -10.2, FAR = 420, WF = -7.5; // hotel fronts; bay level under the deck; where the near sea meets the flat far sea, and its height
const SKN = 128, SKW = 30;                          // skyline slots and metres per slot

/* ================= words: 16 wide cells on top, 16 upright cells below ================= */
const WIDE = ['MARAVEX', 'SOLAZURE', 'FLAMINARA', 'TIDELUXE', 'PALMIRO', 'BELMARQ', 'AZURELO', 'FLAMINGO BEACH', 'SURF SNACKS', 'JUICE BAR', 'OCEAN MILE', 'LUMARIS', 'CABANERO', 'VELAROSA', 'BEACH CLUB', 'SEAGLINT'];
const TALL = ['HOTEL', 'MARAVEX', 'PALMIRO', 'HOTEL', 'VELAROSA', 'BELMARQ', 'LUMARIS', 'CAFE', 'AZURELO', 'HOTEL', 'SEAGLINT', 'BAR', 'SOLARA', 'TIDELUX', 'CORALVA', 'MIRAMQ'];
function wordTex() {
  const F = '"Avenir Next","Futura","Helvetica Neue",Arial,sans-serif';
  return canvasTex(2048, 1024, (g, W, H) => {
    g.fillStyle = '#000'; g.fillRect(0, 0, W, H); g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round'; g.globalCompositeOperation = 'lighter';
    const cell = (x, y, w, h, fn) => { g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip(); g.translate(x + w / 2, y + h / 2); g.filter = 'blur(8px)'; g.fillStyle = g.strokeStyle = '#0f0'; fn(); g.filter = 'none'; g.fillStyle = g.strokeStyle = '#f00'; fn(); g.restore(); };
    WIDE.forEach((t, i) => cell(i % 4 * 512, (i / 4 | 0) * 128, 512, 128, () => { let z = 92; do { g.font = `${i % 3 === 1 ? 'italic 600' : 700} ${z}px ${F}`; z -= 3; } while (g.measureText(t).width > 450); g.fillText(t, 0, 5); }));
    TALL.forEach((t, i) => cell(i * 128, 512, 128, 512, () => { const n = t.length, st = Math.min(90, 460 / n); g.font = `700 ${Math.min(82, st * 1.02)}px ${F}`; [...t].forEach((c, k) => g.fillText(c, 0, (k - (n - 1) / 2) * st + 3)); }));
  }, { srgb: false, aniso: 8 });
}
const wideUV = i => [(i % 4) / 4 + .004, 1 - ((i / 4 | 0) + 1) / 8 + .006, (i % 4 + 1) / 4 - .004, 1 - (i / 4 | 0) / 8 - .006], tallUV = i => [i / 16 + .003, .003, (i + 1) / 16 - .003, .497];

/* ================= the one solid shader ================= */
const NOISE = /* glsl */`float h21(vec2 p){vec3 q=fract(vec3(p.xyx)*.1031);q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}
float vn(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h21(i),h21(i+vec2(1,0)),f.x),mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x),f.y);}
float band(float f,float a,float b,float w){float c=smoothstep(a-w*.5,a+w*.5,f)-smoothstep(b-w*.5,b+w*.5,f);return mix(c,b-a,smoothstep(.45,1.1,w));}
`;
const FRAG = /* glsl */`#include <color_fragment>
{ float st=floor(vEx.x+.001), sd=fract(vEx.x), H=vEx.y; vec3 wall=diffuseColor.rgb, upV=viewMatrix[1].xyz; vec2 pm=max(fwidth(vM),vec2(1e-4)); float px=max(pm.x,pm.y);
 if(st<.5){ float nr=1.-smoothstep(.1,.6,px); diffuseColor.rgb=wall*mix(1.,.86+.26*(vn(vM*.7+sd*9.)*.6+vn(vM*3.1)*.4),nr); fEm=vColor.rgb*(1.-vColor.a)*mix(.5,6.,uDk)+wall*uBounce*.8; fR=H>.5?.35:.78; fGl=H>.5?.4:0.; }
 else if(st<3.5||st>7.5&&st<8.5){
  vec2 cell=vec2(vEx.w,vEx.z), g=vM/cell, id=floor(g), f=fract(g), w=pm/cell; float mw=max(w.x,w.y), far=smoothstep(.35,1.1,mw), det=1.-smoothstep(.07,.28,mw);
  vec3 N=normalize(vNormal), V=normalize(-vViewPosition), Tn=normalize(cross(upV,N)); float cz=max(-dot(V,N),.16); vec2 ray=vec2(dot(V,Tn),dot(V,upV))/cz;
  float r=h21(id+sd*91.7), hs=fract(sd*43.7), hb=fract(sd*17.3), win=0., rev=0., blind=0., litP=.30, pt=H-vM.y; vec3 gl=vec3(.12,.17,.20);
  if(st<1.5){ // deco: ribbon or punched windows with white frames, portholes, speed lines, shade under the ledges
   bool port=hs>.5&&mod(id.x+floor(hb*3.),4.)<.5; float x0=hs<.42?.07:.19, x1=1.-x0; vec2 q=f+ray*.20/cell*det; float open=0.; float up=step(1.15,pt);
   if(port){ float R=.62, aw=max(px,.01); vec2 c=(f-vec2(.5,.52))*cell; float d=length(c); open=smoothstep(R+aw,R-aw,d); win=open*smoothstep(R-.02+aw,R-.02-aw,length(c+ray*.12*det)); wall=mix(wall,vec3(.80,.79,.75),smoothstep(R+.20+aw,R+.20-aw,d)*(1.-open)); }
   else { open=band(f.x,x0,x1,w.x)*band(f.y,.27,.79,w.y); win=open*band(q.x,x0,x1,w.x)*band(q.y,.27,.79,w.y); float n=hs<.42?4.:2., mu=band(fract((q.x-x0)/(x1-x0)*n),.03,.97,w.x*n/(x1-x0))*band(fract((q.y-.27)/.52*(hb>.5?2.:1.)),.03,.97,w.y*3.); float fr=band(f.x,x0-.03,x1+.03,w.x)*band(f.y,.235,.81,w.y); wall=mix(wall,vec3(.78,.77,.73),fr*(1.-open)); win*=mix(1.,.25+.75*mu,det); }
   if(hs<.42||hb>.6){ float l=band(fract((f.y-.36)/.13),.22,.60,w.y/.13)*band(f.y,.36,.75,w.y)*(1.-band(f.x,x0-.05,x1+.05,w.x)); wall=mix(wall,mix(wall*.55,vec3(.80,.78,.73),step(.35,hb)),l*.8*up); }
   open*=up; win*=up; if(pt<1.15&&pt>.12){ float l=band(fract(pt*2.9),.15,.55,pm.y*2.9); wall=mix(wall,hb>.5?vec3(.78,.76,.71):wall*vec3(.55,.52,.56),l*.75); }
   wall*=1.-.42*smoothstep(.46,.83,f.y)*(1.-smoothstep(.835,.86,f.y))*(.35+.65*uDay)*up; wall*=1.-.10*band(f.y,.86,1.,w.y); rev=clamp(open-win,0.,1.); wall*=.90+.18*vn(vM*vec2(.35,.09)+sd*40.); blind=step(.58,r)*step(1.-.7*fract(r*9.3),f.y); gl=mix(vec3(.13,.20,.23),vec3(.20,.27,.29),r); litP=.34;
  } else if(st<2.5){ // condo: white slab edges, glass rails, deep balconies
   float slab=1.-band(f.y,.0,.86,w.y), rail=band(f.y,.0,.30,w.y); vec2 q=f+ray*1.1/cell*det; float party=1.-band(f.x,.035,.965,w.x); float glz=band(f.y,.30,.86,w.y)*(1.-party); win=glz*mix(.8,band(fract(q.x*3.),.05,.95,w.x*3.),det);
   vec3 in2=wall*mix(.40,.72,far); wall=mix(wall,in2,(1.-slab)*(1.-party)); wall=mix(wall,vec3(.36,.48,.49),rail*(1.-party)*.75); fGl=rail*(1.-party)*.45; wall*=1.-.35*smoothstep(.55,.86,f.y)*(1.-slab)*det; gl=vec3(.24,.33,.36); win*=.85; litP=.26; if(pt<1.6){ win=0.; }
  } else if(st<3.5){ // blue glass tower
   float sp=1.-band(f.y,.20,1.,w.y); win=band(f.x,.03,.97,w.x)*mix(1.,.72+.28*band(f.y,.20,.98,w.y),det); wall=vec3(.42,.45,.47); gl=hs<.35?vec3(.20,.36,.44):hs<.65?vec3(.26,.42,.46):hs<.85?vec3(.36,.45,.52):vec3(.42,.46,.45); gl*=mix(1.,.62,sp); gl*=.78+.44*h21(id*1.7+sd*3.); gl*=.80+.45*smoothstep(.3,.75,vn(vM*vec2(.05,.022)+sd*60.)); if(hb>.45) { float bl=1.-band(f.y,.14,1.,w.y); gl=mix(gl,vec3(.72,.73,.72),bl*.85); } litP=.05+.16*hb; if(pt<1.) win=0.;
  } else { // cabins of a cruise ship
   float open=band(f.x,.07,.93,w.x)*band(f.y,.10,.86,w.y); vec2 q=f+ray*.9/cell*det; float in1=open*band(q.y,.10,.86,w.y); win=in1*.62; float rail=open*band(f.y,.10,.42,w.y); wall=mix(wall,vec3(.13,.18,.21),open*.60); wall=mix(wall,vec3(.30,.43,.47),rail*.6); gl=vec3(.10,.15,.18); litP=.42; }
  gl=mix(gl,vec3(.42,.40,.36),blind*.45); fGl=max(fGl,win*.86*(1.-.6*blind)); fR=mix(st<1.5?.72:.55,.07+.06*fract(r*7.),win); wall=mix(wall,wall*.5,rev); wall=mix(wall,gl,win); if(st>2.5&&st<3.5) fJ=(vec2(r,h21(id.yx+sd*3.))-.5)*.035*win*(1.-far);
  float gx=floor(id.x/(st<2.5?1.:2.)), rr=h21(vec2(gx,id.y)+sd*13.), on=step(rr,litP); if(st>7.5) on=.22+.50*on; on=mix(on,litP*.7,far); float cs=h21(vec2(gx,id.y+7.)+sd); if(st>7.5) cs*=.7; vec3 lc=cs<.62?vec3(1.,.64,.33):cs<.86?vec3(1.,.80,.56):cs<.95?vec3(.70,.86,1.):vec3(1.,.42,.55); float cur=mix(1.,.55+.45*smoothstep(.0,.5,abs(f.x-.5)*2.),det);
  fEm+=lc*win*on*cur*(.3+.8*fract(r*31.))*(1.-.4*blind)*uDk*(st<1.5?.95:.70)*(uNight>1.2?(st>7.5?.38:1.):st>7.5?.95:1.45);
  if(st<1.5){ fEm+=wall*(1.-win)*vec3(1.,.72,.50)*uDk*.10*exp(-vM.y*.16); wall*=mix(.80,1.,smoothstep(0.,4.,vM.y)); } // light from the terraces below
  fEm+=wall*(1.-win)*uBounce; if(st>1.5) fEm+=gl*win*uDay*vec3(.30,.40,.50)*(st<3.5&&st>2.5?.55+.65*clamp(vM.y/H,0.,1.):.5); diffuseColor.rgb=wall;
 } else if(st<4.5){ // hotel ground floor: french windows behind the porch
  vec2 cell=vec2(vEx.w,H), f=fract(vM/cell), w=pm/cell, id=floor(vM/cell); float r=h21(id+sd*31.), open=band(f.x,.10,.90,w.x)*band(vM.y,.15,H-.75,pm.y), mu=band(fract((f.x-.1)/.8*3.),.04,.96,w.x*3.75)*band(vM.y,-1.,H-1.45,pm.y)+band(vM.y,H-1.38,H,pm.y); float win=open*mix(.9,clamp(mu,0.,1.),1.-smoothstep(.1,.4,w.x*3.));
  vec3 room=mix(vec3(1.,.62,.30),vec3(1.,.82,.60),r)*(.25+.55*smoothstep(0.,H,vM.y))*(.6+.7*vn(vec2(vM.x*1.7,vM.y*.8)+sd*9.)); wall*=mix(.55,1.,smoothstep(0.,1.6,vM.y))*mix(.62,1.,smoothstep(H,H-1.1,vM.y)); diffuseColor.rgb=mix(wall,vec3(.05,.065,.07),win); fGl=win*.35; fR=mix(.7,.12,win); fEm=room*win*mix(.07,.62,uDk)+wall*(1.-win)*(uBounce+uDk*vec3(1.,.70,.42)*.16);
 } else if(st<5.5){ float s2=band(fract(vM.x/vEx.w*.5),0.,.5,pm.x/vEx.w*.5); diffuseColor.rgb=mix(vec3(.74,.72,.67),wall,s2)*(.92+.16*vn(vM*2.)); fR=.85; float th=abs(dot(normalize(vNormal),upV)); fEm=diffuseColor.rgb*(uBounce*1.4+uDk*vec3(1.,.72,.45)*.10*H); }
 else if(st<6.5){ // ground: sand to dune grass, promenade mosaic, lawn, pavement
  float so=floor(vEx.w+.5), nr=1.-smoothstep(.12,.9,px); vec2 p=vM; vec3 c;
  if(so<.5){ float n=vn(p*.21)*.5+vn(p*.9)*.3+vn(p*3.7)*.2*nr; c=mix(vec3(.50,.43,.32),vec3(.66,.585,.455),n)*wall; vec2 fp=p*2.1; float ft=smoothstep(.62,.80,vn(fp+vn(p)*2.))*nr; c*=1.-.24*ft; float rk=vn(vec2(p.x*.5,p.y*.06)); c*=.92+.14*rk; float wet=1.-smoothstep(2.,9.+4.*vn(vec2(p.y*.06,1.)),vEx.z); c=mix(c,c*vec3(.50,.47,.44),wet); fR=mix(.95,.22,wet*wet); float gr=smoothstep(.35,.62,(1.-vColor.a)*1.15+(vn(p*.55+7.)-.5)*.8); c=mix(c,mix(vec3(.12,.125,.045),vec3(.27,.245,.11),vn(p*vec2(3.,2.)))*(.7+.5*vn(p*8.)),gr); }
  else if(so<1.5){ float wv=p.x+.55*sin(p.y*.9), s2=band(fract(wv*.36),0.,.5,pm.x*.36+pm.y*.3); c=mix(vec3(.42,.27,.21),vec3(.60,.545,.46),s2); vec2 t=fract(p*2.5); c*=mix(1.,.82+.18*band(t.x,.06,.94,pm.x*2.5)*band(t.y,.06,.94,pm.y*2.5),nr); c*=.86+.22*vn(p*.4); fR=.62; }
  else if(so<2.5){ float n=vn(p*.17)*.5+vn(p*1.3)*.5; c=mix(vec3(.060,.105,.030),vec3(.135,.185,.060),n)*(.75+.5*vn(p*6.)*nr+.25*(1.-nr)); fR=.95; }
  else { vec2 t=p/vec2(1.5,1.5); float j=band(fract(t.x),.02,.98,pm.x/1.5)*band(fract(t.y),.02,.98,pm.y/1.5); c=wall*(.82+.24*h21(floor(t))*(1.-smoothstep(.3,1.,px)))*mix(.72,1.,j)*(.85+.25*vn(p*.4)); c*=1.-.45*exp(-max(p.x-(${HX.toFixed(1)}),0.)*.75); fR=.6; fEm=c*uDk*vec3(1.,.70,.44)*.34*exp(-max(p.x-(${HX.toFixed(1)}),0.)*.30)*(.4+vn(vec2(p.y*.16,3.))); }
  diffuseColor.rgb=c;
 } else if(st<7.5){ vec2 t=texture2D(tWord,vM,-.6).rg; vec3 k=vColor.rgb; diffuseColor.rgb=mix(vec3(.05),mix(k,vec3(.7),.4),t.r); if(H<.5&&t.r+t.g*uDk<.10) discard; if(H>.5) diffuseColor.rgb=mix(vec3(.62,.60,.56),k*.45,t.r); fR=.4; fEm=(k*t.g*.30*step(H,.5)+mix(k,vec3(1.),.35)*t.r*(H>.5?.7:1.7))*mix(.10,1.,uDk); }
 else if(st<9.5){ // wake: broken white water that thins out behind the boat
  float n=vn(vM*vec2(1.1,.35))*.6+vn(vM*3.)*.4; if(n<vM.y/H*.85+.24) discard; diffuseColor.rgb=mix(vec3(.46,.56,.57),vec3(.16,.34,.37),vM.y/H); fR=.9; }
 else { float n=vn(vM*2.3+sd*30.)*.55+vn(vM*6.1)*.45; float nr=1.-smoothstep(.05,.5,px); diffuseColor.rgb=wall*mix(1.,.45+1.1*n,nr); fR=.9; fEm=vec3(0.); }
}`;
const NIGHTCAP = 'if(uNight>1.2){ float cm=max(totalEmissiveRadiance.r,max(totalEmissiveRadiance.g,totalEmissiveRadiance.b)); totalEmissiveRadiance*=.42/(1.+cm*1.3); }';
const FADE = `#ifdef FAR_FADE
 { float fd=smoothstep(800.,945.,vViewPosition.z); if(fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))))<fd) discard; }
#endif`;
function solidMat(U, far) {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .8, metalness: 0 }); if (far) m.defines = { ...m.defines, FAR_FADE: 1 }; m.customProgramCacheKey = () => 'miami' + (far ? 1 : 0);
  m.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, U); sh.vertexShader = 'attribute vec4 ex;varying vec4 vEx;varying vec2 vM;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvEx=ex;vM=uv;');
    sh.fragmentShader = 'uniform float uNight,uDk,uT,uDay,uBounce;uniform sampler2D tWord;varying vec4 vEx;varying vec2 vM;float fGl=0.,fR=.8;vec3 fEm=vec3(0.);vec2 fJ=vec2(0.);\n' + NOISE + sh.fragmentShader.replace('#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>\n' + FADE)
      .replace('#include <color_fragment>', FRAG).replace('#include <roughnessmap_fragment>', 'float roughnessFactor=fR;').replace('#include <metalnessmap_fragment>', 'float metalnessFactor=fGl;').replace('#include <normal_fragment_maps>', 'normal=normalize(normal+vec3(fJ,0.));').replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance+=fEm; ' + NIGHTCAP);
  };
  return m;
}

/* ================= geometry writer (same layout as skyway.js) ================= */
const lin = new THREE.Color(), cc = new Map(), rgb = h => { let c = cc.get(h); if (!c) { lin.set(h); c = [lin.r * 255, lin.g * 255, lin.b * 255]; cc.set(h, c); } return c; };
class Buf {
  constructor(nv) {
    this.max = nv; const g = this.g = new THREE.BufferGeometry(), A = (n, a, k, norm) => { g.setAttribute(n, new THREE.BufferAttribute(a, k, norm)); return a; };
    this.p = A('position', new Float32Array(nv * 3), 3); this.n = A('normal', new Int8Array(nv * 4), 4, true); this.c = A('color', new Uint8Array(nv * 4), 4, true); this.u = A('uv', new Float32Array(nv * 2), 2); this.x = A('ex', new Float32Array(nv * 4), 4);
    this.i = new Uint16Array(nv * 1.7 | 0); g.setIndex(new THREE.BufferAttribute(this.i, 1)); g.boundingSphere = new THREE.Sphere(); this.o = { x: 0, y: 0, z: 0, cs: 1, sn: 0 }; this.clear(); this.col(0xffffff); this.kind(SOLID);
  }
  clear() { this.nv = this.ni = 0; this.full = false; }
  fr(o) { this.o = o; return this; }
  col(h, m = 1, a = 1) { const c = rgb(h); this.R = Math.min(255, c[0] * m); this.G = Math.min(255, c[1] * m); this.B = Math.min(255, c[2] * m); this.A = a * 255; return this; }
  kind(k, seed = .5, H = 0, fh = 0, bw = 0) { this.k0 = k + Math.min(.97, Math.max(.01, seed)); this.k1 = H; this.k2 = fh; this.k3 = bw; return this; }
  room(nv, ni) { if (this.nv + nv > this.max || this.ni + ni > this.i.length) { this.full = true; return false; } return true; }
  v(x, y, z, nx, ny, nz, u, v) {
    const i = this.nv++, a = i * 3, b = i * 4, c = i * 2, o = this.o; this.p[a] = o.x + x * o.cs - z * o.sn; this.p[a + 1] = o.y + y; this.p[a + 2] = o.z + x * o.sn + z * o.cs;
    this.n[b] = (nx * o.cs - nz * o.sn) * 127; this.n[b + 1] = ny * 127; this.n[b + 2] = (nx * o.sn + nz * o.cs) * 127; this.c[b] = this.R; this.c[b + 1] = this.G; this.c[b + 2] = this.B; this.c[b + 3] = this.A;
    this.u[c] = u; this.u[c + 1] = v; this.x[b] = this.k0; this.x[b + 1] = this.k1; this.x[b + 2] = this.k2; this.x[b + 3] = this.k3; return i;
  }
  tri(a, b, c, d) { const I = this.i; I[this.ni++] = a; I[this.ni++] = b; I[this.ni++] = c; if (d !== undefined) { I[this.ni++] = a; I[this.ni++] = c; I[this.ni++] = d; } }
  q(ax, ay, az, bx, by, bz, cx, cy, cz, dx, dy, dz, uv) { // flat quad, anticlockwise; uv in metres by default
    if (!this.room(4, 6)) return; const ex = bx - ax, ey = by - ay, ez = bz - az, fx = dx - ax, fy = dy - ay, fz = dz - az; let nx = ey * fz - ez * fy, ny = ez * fx - ex * fz, nz = ex * fy - ey * fx; const l = 1 / (Math.hypot(nx, ny, nz) || 1); nx *= l; ny *= l; nz *= l;
    const u0 = uv ? uv[0] : 0, v0 = uv ? uv[1] : 0, u1 = uv ? uv[2] : Math.hypot(ex, ey, ez), v1 = uv ? uv[3] : Math.hypot(fx, fy, fz);
    const o = this.v(ax, ay, az, nx, ny, nz, u0, v0); this.v(bx, by, bz, nx, ny, nz, u1, v0); this.v(cx, cy, cz, nx, ny, nz, u1, v1); this.v(dx, dy, dz, nx, ny, nz, u0, v1); this.tri(o, o + 1, o + 2, o + 3);
  }
  box(x, y, z, w, h, d, sides = 3) { // centred in x and z, standing on y; 3 = +z, +x, -x; 4 = and the top; 5 = and the soffit; 6 = and the back
    const a = x - w / 2, b = x + w / 2, c = z - d / 2, e = z + d / 2, t = y + h; this.q(a, y, e, b, y, e, b, t, e, a, t, e); this.q(b, y, e, b, y, c, b, t, c, b, t, e); this.q(a, y, c, a, y, e, a, t, e, a, t, c);
    if (sides > 3) this.q(a, t, e, b, t, e, b, t, c, a, t, c); if (sides > 4) this.q(a, y, c, b, y, c, b, y, e, a, y, e); if (sides > 5) this.q(b, y, c, a, y, c, a, t, c, b, t, c);
  }
  wall(S, y0, y1, keep, ox = 0, oz = 0, k0 = 1, k1 = 1) { // walls round an outline [x,z,nx,nz,u]
    for (let i = 0; i < S.length - 1; i++) { const a = S[i], b = S[i + 1]; if (b[4] - a[4] < .02 || (keep && !keep(a[2] + b[2], a[3] + b[3])) || !this.room(4, 6)) continue;
      const o = this.v(a[0] * k0 + ox, y0, a[1] * k0 + oz, a[2], 0, a[3], a[4], y0); this.v(b[0] * k0 + ox, y0, b[1] * k0 + oz, b[2], 0, b[3], b[4], y0); this.v(b[0] * k1 + ox, y1, b[1] * k1 + oz, b[2], 0, b[3], b[4], y1); this.v(a[0] * k1 + ox, y1, a[1] * k1 + oz, a[2], 0, a[3], a[4], y1); this.tri(o, o + 1, o + 2, o + 3); }
  }
  cap(S, y, ox = 0, oz = 0, k = 1) { const n = S.length - 1; if (!this.room(n + 1, n * 3)) return; const c = this.v(ox, y, oz, 0, 1, 0, 0, 0); for (let i = 0; i < n; i++) this.v(S[i][0] * k + ox, y, S[i][1] * k + oz, 0, 1, 0, S[i][0], S[i][1]); for (let i = 0; i < n; i++) this.tri(c, c + 1 + i, c + 1 + (i + 1) % n); }
  ledge(S, y, h, out, keep, ox = 0, oz = 0, soff = true) { // projecting ledge that follows an outline
    for (let i = 0; i < S.length - 1; i++) { const a = S[i], b = S[i + 1]; if (b[4] - a[4] < .02 || (keep && !keep(a[2] + b[2], a[3] + b[3])) || !this.room(12, 18)) continue;
      const x0 = a[0] + ox, z0 = a[1] + oz, x1 = b[0] + ox, z1 = b[1] + oz, X0 = x0 + a[2] * out, Z0 = z0 + a[3] * out, X1 = x1 + b[2] * out, Z1 = z1 + b[3] * out;
      const o = this.v(X0, y, Z0, a[2], 0, a[3], a[4], 0); this.v(X1, y, Z1, b[2], 0, b[3], b[4], 0); this.v(X1, y + h, Z1, b[2], 0, b[3], b[4], h); this.v(X0, y + h, Z0, a[2], 0, a[3], a[4], h); this.tri(o, o + 1, o + 2, o + 3);
      if (soff) this.q(x0, y, z0, x1, y, z1, X1, y, Z1, X0, y, Z0); else this.q(X0, y + h, Z0, X1, y + h, Z1, x1, y + h, z1, x0, y + h, z0); }
  }
  tube(x, y, z, r0, r1, h, n = 6) { if (!this.room(n * 2 + 2, n * 6)) return; const o = this.nv; for (let i = 0; i <= n; i++) { const a = i / n * 6.2832, c = Math.cos(a), s = -Math.sin(a); this.v(x + c * r0, y, z + s * r0, c, 0, s, i, 0); this.v(x + c * r1, y + h, z + s * r1, c, 0, s, i, h); } for (let i = 0; i < n; i++) { const a = o + i * 2; this.tri(a, a + 2, a + 3, a + 1); } }
  cone(x, y, z, r, h, n = 8) { if (!this.room(n * 3, n * 3)) return; for (let i = 0; i < n; i++) { const a = i / n * 6.2832, e = (i + 1) / n * 6.2832, m = (a + e) / 2, k = 1 / Math.hypot(h, r); const o = this.v(x + Math.cos(a) * r, y, z - Math.sin(a) * r, Math.cos(m) * h * k, r * k, -Math.sin(m) * h * k, i + .02, 0); this.v(x + Math.cos(e) * r, y, z - Math.sin(e) * r, Math.cos(m) * h * k, r * k, -Math.sin(m) * h * k, i + .98, 0); this.v(x, y + h, z, Math.cos(m) * h * k, r * k, -Math.sin(m) * h * k, i + .5, 1); this.tri(o, o + 1, o + 2); } }
  blob(x, y, z, rx, ry, rz, n = 7) { // half dome: bushes and tree masses
    if (!this.room(n * 3 + 4, n * 18)) return; const o = this.nv, L = [[1, 0], [.86, .55], [.46, .92]]; for (const [r, h] of L) for (let i = 0; i <= n; i++) { const a = i / n * 6.2832, w = 1 + .16 * Math.sin(i * 2.4 + x + h * 5), c = Math.cos(a), s = -Math.sin(a); this.v(x + c * r * rx * w, y + h * ry * w, z + s * r * rz * w, c * r, .25 + h, s * r, (a + h) * rx, h * ry * 2); }
    const t = this.v(x, y + ry * 1.05, z, 0, 1, 0, 0, ry * 3), m = n + 1; for (let j = 0; j < 2; j++) for (let i = 0; i < n; i++) { const a = o + j * m + i; this.tri(a, a + 1, a + m + 1, a + m); } for (let i = 0; i < n; i++) this.tri(o + 2 * m + i, o + 2 * m + i + 1, t);
  }
  upload() {
    const g = this.g; for (const k in g.attributes) { const a = g.attributes[k]; a.clearUpdateRanges(); a.addUpdateRange(0, Math.max(1, this.nv) * a.itemSize); a.needsUpdate = true; } g.index.clearUpdateRanges(); g.index.addUpdateRange(0, Math.max(1, this.ni)); g.index.needsUpdate = true; g.setDrawRange(0, this.ni);
    let a = 1e9, b = -1e9, c = 1e9, d = -1e9, e = 1e9, f = -1e9; for (let i = 0; i < this.nv * 3; i += 3) { const x = this.p[i], y = this.p[i + 1], z = this.p[i + 2]; if (x < a) a = x; if (x > b) b = x; if (y < c) c = y; if (y > d) d = y; if (z < e) e = z; if (z > f) f = z; }
    g.boundingSphere.center.set((a + b) / 2, (c + d) / 2, (e + f) / 2); g.boundingSphere.radius = Math.hypot(b - a, d - c, f - e) / 2; if (this.full) console.warn('miami buffer full', this.nv, this.ni);
  }
}
const withU = P => { P.push(P[0].slice()); P[0][4] = 0; for (let i = 1; i < P.length; i++) P[i][4] = P[i - 1][4] + Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]); return P; };
// rounded rectangle, walked so that u runs to the right seen from outside, starting on the side facing +z
function rrect(w, d, r, n = 4) {
  const P = [], C = [[-1, 1, 180], [1, 1, 90], [1, -1, 0], [-1, -1, -90]], m = r > .3 ? n : 1; r = Math.max(r, .001);
  for (const [sx, sz, a0] of C) for (let i = 0; i <= m; i++) { const a = (a0 - 90 * i / m) * Math.PI / 180, c = Math.cos(a), s = Math.sin(a); P.push([sx * (w / 2 - r) + c * r, sz * (d / 2 - r) + s * r, c, s, 0]); } return withU(P);
}
// ship plan: square stern facing +z, bow towards -z
function hullPlan(L, B, fine = .30) {
  const h = L / 2, b = B / 2, X = [[-b, h], [b, h], [b, -h + L * fine], [b * .80, -h + L * fine * .55], [b * .42, -h + L * fine * .2], [0, -h], [-b * .42, -h + L * fine * .2], [-b * .80, -h + L * fine * .55], [-b, -h + L * fine]], P = [];
  X.forEach(([x, z], i) => { const a = X[(i + 8) % 9], c = X[(i + 1) % 9], tx = c[0] - a[0], tz = c[1] - a[1], l = Math.hypot(tx, tz); if (i < 2) { P.push([x, z, i ? 0 : -1, i ? 1 : 0, 0]); P.push([x, z, i ? 1 : 0, i ? 0 : 1, 0]); } else P.push([x, z, -tz / l, tx / l, 0]); }); return withU(P);
}

/* ================= palms ================= */
// aK = kind (0 trunk, 1 frond, 2 crownshaft and nuts), shade, seed; uv = across the frond -1..1, along it 0..1
function palmGeo(near) {
  const P = [], N = [], UV = [], K = [], I = [], r = rng(near ? 51 : 52), v = (p, n, u, w, k, s, d) => { P.push(...p); const l = Math.hypot(...n) || 1; N.push(n[0] / l, n[1] / l, n[2] / l); UV.push(u, w); K.push(k, s, d); return P.length / 3 - 1; };
  const TH = 10, cx = t => 1.5 * t * t * (1.25 - .25 * t), ns = near ? 9 : 4, nr = near ? 7 : 4;
  for (let j = 0; j <= ns; j++) { const t = j / ns, R = .15 + .17 * Math.exp(-t * 9) + .05 * (1 - t); for (let i = 0; i <= nr; i++) { const a = i / nr * 6.2832, c = Math.cos(a), s = Math.sin(a); v([cx(t) + c * R, t * TH, s * R], [c, .05, s], i / nr, t * TH, 0, t > .93 ? .5 : 1, 0); } }
  for (let j = 0; j < ns; j++) for (let i = 0; i < nr; i++) { const a = j * (nr + 1) + i, b = a + nr + 1; I.push(a, b, a + 1, a + 1, b, b + 1); }
  const X = cx(1), nf = near ? 24 : 15, seg = near ? 7 : 4;
  for (let i = 0; i < nf; i++) {
    const q = (i + .5) / nf, az = i * 2.39996 + r() * .35, el0 = 1.35 - q * 1.75 + (r() - .5) * .25, L = (3.5 + 1.0 * Math.sin(q * 2.6) + r() * .5), drop = 1.05 + .55 * q + r() * .35, ca = Math.cos(az), sa = Math.sin(az), seed = r();
    let x = .10, y = 0; const base = P.length / 3;
    for (let j = 0; j <= seg; j++) {
      const t = j / seg, el = el0 - drop * Math.pow(t, 1.25), w = (near ? .72 : .62) * Math.pow(Math.sin(Math.PI * Math.min(1, .06 + .94 * Math.pow(t, .62))), .75) + .03, sag = .34 + .45 * q, dx = Math.cos(el), dy = Math.sin(el);
      const c = [X + ca * x, TH + .15 + y, sa * x], up = [-dy * ca, dx, -dy * sa], sh = .42 + .58 * Math.min(1, t * 1.25) * (1 - .22 * q);
      const nn = s => [up[0] * .8 - sa * s * .45 + ca * .25, up[1] * .8 + .25, up[2] * .8 + ca * s * .45 + sa * .25], edge = s => [c[0] - sa * s * w - up[0] * w * sag, c[1] - Math.abs(up[1]) * w * sag, c[2] + ca * s * w - up[2] * w * sag];
      v(edge(-1), nn(-1), -1, t, 1, sh, seed * .9 + (q > .86 ? 1 : 0)); if (near) v(c, up, 0, t, 1, sh, seed * .9 + (q > .86 ? 1 : 0)); v(edge(1), nn(1), 1, t, 1, sh, seed * .9 + (q > .86 ? 1 : 0));
      x += dx * L / seg; y += dy * L / seg;
    }
    const m = near ? 3 : 2; for (let j = 0; j < seg; j++) for (let k = 0; k < m - 1; k++) { const a = base + j * m + k; I.push(a, a + 1, a + m + 1, a, a + m + 1, a + m); }
  }
  if (near) for (let i = 0; i < 6; i++) { const a = i * 1.05, o = P.length / 3, c = [X + Math.cos(a) * .26, TH - .18, Math.sin(a) * .26], R = .15; for (const d of [[1, 0, 0], [0, 0, 1], [-1, 0, 0], [0, 0, -1], [0, 1, 0], [0, -1, 0]]) v([c[0] + d[0] * R, c[1] + d[1] * R, c[2] + d[2] * R], d, 0, 0, 2, .6, 0); for (let k = 0; k < 4; k++) I.push(o + 4, o + (k + 1) % 4, o + k, o + 5, o + k, o + (k + 1) % 4); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(UV, 2)); g.setAttribute('aK', new THREE.Float32BufferAttribute(K, 3)); g.setIndex(I); return g;
}
function palmMat(E) {
  const m = new THREE.MeshStandardMaterial({ roughness: .7, metalness: 0, side: THREE.DoubleSide }); m.customProgramCacheKey = () => 'miamipalm';
  m.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, E); sh.vertexShader = 'attribute vec3 aK;varying vec3 vK;varying vec2 vU;varying float vY;uniform float uT;\n' + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
 vK=aK;vU=uv;vY=position.y; { float ph=instanceMatrix[3].x*.31+instanceMatrix[3].z*.17, k=aK.x>.5&&aK.x<1.5?uv.y*uv.y:0.; transformed.x+=.05*sin(uT*.9+ph)*position.y*.12; transformed.y+=k*.13*sin(uT*1.7+ph+aK.z*20.); transformed.xz+=k*.10*vec2(sin(uT*1.3+aK.z*30.),cos(uT*1.1+aK.z*17.)); }`);
    sh.fragmentShader = 'uniform vec3 uSun,uSunC;uniform float uDk,uNight;varying vec3 vK;varying vec2 vU;varying float vY;float gT=0.;\n' + NOISE + sh.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
{ vec3 c; if(vK.x<.5){ float px=fwidth(vY), rg=band(fract(vY*4.2+.12*sin(vU.x*6.28)),0.,.22,px*4.2); c=mix(vec3(.23,.185,.135),vec3(.34,.295,.23),vn(vec2(vU.x*6.,vY*1.3)))*(1.-.38*rg); c=mix(c,vec3(.13,.16,.06),smoothstep(9.0,9.6,vY)); c*=vK.y*mix(.55,1.,smoothstep(0.,.8,vY)); }
 else if(vK.x<1.5){ float ac=abs(vU.x), p=vU.y*30.+ac*2.6*sign(1.), fw=fwidth(p), vis=1.-smoothstep(.35,.9,fw), s=abs(fract(p)-.5)*2.; if(ac>mix(.60,1.,vis)) discard; if(vis>.02&&s>mix(1.,mix(1.05,.34,ac*ac),vis)) discard;
   float old=step(1.,vK.z), sd=fract(vK.z); c=mix(vec3(.040,.082,.018),vec3(.105,.155,.034),clamp(ac*.6+sd*.55,0.,1.)); c=mix(c,vec3(.20,.17,.065),old*.75); c=mix(c,vec3(.24,.24,.10),(1.-smoothstep(.02,.07,ac))*vis*.7); c*=vK.y*(.85+.3*vn(vec2(p*.5,sd*9.))); gT=.9; }
 else c=vec3(.14,.12,.035)*.8; diffuseColor.rgb*=c; }`).replace('#include <emissivemap_fragment>', `{ vec3 L=(viewMatrix*vec4(uSun,0.)).xyz; float bk=max(dot(normalize(vViewPosition),-L),0.); totalEmissiveRadiance+=diffuseColor.rgb*uSunC*gT*(.055+.20*bk*bk);
 float up=gT>.5?.030:.36*exp(-vY*.30)+.035; totalEmissiveRadiance+=diffuseColor.rgb*vec3(1.,.72,.45)*uDk*up*(uNight>1.2?1.:1.4); }`);
  };
  return m;
}

/* ================= glow and sea ================= */
const glowMat = U => new THREE.ShaderMaterial({
  uniforms: U, transparent: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
  vertexShader: `attribute vec4 iA,iB;uniform float uDk;varying vec2 vU;varying vec3 vC;varying float vT; // iB.w: 0 halo, 1 pool on the ground, 2 streak on the water
  void main(){ vU=position.xy; vT=iB.w; vC=iB.rgb*uDk*(uDk>.9?.42:.9); if(iA.w<=0.||uDk<.01){ gl_Position=vec4(2.,2.,2.,1.); return; }
   if(vT<.5){ vec4 mv=viewMatrix*vec4(iA.xyz,1.); float d=-mv.z; mv.xyz*=1.-min(.6/max(d,1.),.2); mv.xy+=position.xy*(iA.w+d*.0040); vC*=mix(.2,1.,smoothstep(6.,40.,d))*exp(-d*.0014); gl_Position=projectionMatrix*mv; }
   else { vec2 to=cameraPosition.xz-iA.xz; float D=length(to); to/=max(D,.1); vec2 p; if(vT<1.5) p=position.xy*iA.w; else { float L=min(D*.42,iA.w*42.); p=to*(position.y*.5+.5)*L+vec2(-to.y,to.x)*position.x*(iA.w*.5+D*.0022); }
     vC*=exp(-D*.0022); gl_Position=projectionMatrix*viewMatrix*vec4(iA.x+p.x,iA.y,iA.z+p.y,1.); gl_Position.z-=.0006*gl_Position.w; } }`,
  fragmentShader: `uniform float uT;varying vec2 vU;varying vec3 vC;varying float vT; void main(){ float d=dot(vU,vU);
   if(vT>1.5){ float y=vU.y*.5+.5, k=exp(-vU.x*vU.x*5.)*smoothstep(0.,.06,y)*pow(1.-y,1.6); k*=.45+.55*smoothstep(-.2,.7,sin(y*90./(1.+y*2.)+uT*2.+vU.x*2.5)+.5*sin(y*37.-uT*1.4)); gl_FragColor=vec4(vC*k,0.); return; }
   if(d>1.) discard; if(vT>.5){ gl_FragColor=vec4(vC*pow(1.-d,2.2),0.); return; } gl_FragColor=vec4((vC*exp(-d*110.)*4.+vC*(exp(-d*8.)*.20+exp(-d*28.)*.34))*(1.-d),0.); }` });
// aS = metres from the road, station, metres offshore, 1 on the bay
const seaMat = E => new THREE.ShaderMaterial({ uniforms: E, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -6, // one pixel in front of the plain ground that lies just below it
  vertexShader: `attribute vec4 aS;varying vec3 vW;varying vec4 vS; void main(){ vS=aS; vec4 w=modelMatrix*vec4(position,1.); vW=w.xyz; gl_Position=projectionMatrix*viewMatrix*w; }`,
  fragmentShader: NOISE + `uniform vec3 uSun,uSunC,uHor,uMid,uFogC,uLit;uniform vec4 uFr,uIs[8];uniform vec3 uSk;uniform float uFogD,uDk,uT,uDay;uniform sampler2D tNrm,tShore;varying vec3 vW;varying vec4 vS;
  void main(){ vec3 V=vW-cameraPosition; float D=length(V); V/=D; vec2 a=texture2D(tNrm,vW.xz*.041+vec2(uT*.018,uT*.011)).rg-.5, b=texture2D(tNrm,vW.zx*.0103+vec2(-uT*.006,uT*.008)).rg-.5, e=texture2D(tNrm,vW.xz*.17+vec2(-uT*.05,uT*.03)).rg-.5;
   float calm=vS.w>.5?.62:.95; vec2 s=(a*.34+b*.26+e*.24*exp(-D*.010))*calm; s*=mix(1.,.42,smoothstep(100.,900.,D)); vec3 n=normalize(vec3(s.x,1.,s.y)), R=reflect(V,n); R.y=abs(R.y)+.004; float F=.022+.978*pow(1.-clamp(dot(-V,n),0.,1.),5.); { float cap=mix(mix(.80,.46,uDay),mix(.62,.27,uDay),smoothstep(30.,420.,D)); F=cap*(1.-exp(-F/cap)); } // chop never turns into a mirror: the colour of the water stays
   vec3 sky=mix(uHor,uMid,smoothstep(.0,.42,R.y+.17*smoothstep(20.,260.,D)*mix(.35,1.,uDay)));
   float d=vS.z, n1=vn(vW.xz*.011), n2=vn(vW.xz*.034+7.), foam=0.; vec3 c;
   vec3 SHAL=vec3(.215,.360,.300), TURQ=vec3(.040,.222,.232), BLUE=vec3(.012,.118,.200), DEEP=vec3(.006,.062,.140);
   if(vS.w<.5){ float t=d+(n1-.5)*22.; c=mix(vec3(.38,.37,.27),SHAL,smoothstep(0.,14.,t)); c=mix(c,TURQ,smoothstep(12.,60.,t)); c=mix(c,mix(TURQ,SHAL,.45),exp(-pow((t-84.-n2*20.)/15.,2.))*.8); c=mix(c,BLUE,smoothstep(80.,230.,t+n2*30.)); c=mix(c,DEEP,smoothstep(240.,700.,t));
     if(d<60.){ float j=vn(vec2(vS.y*.045,uT*.05)), j2=vn(vec2(vS.y*.45,uT*.22+3.)), fz=1.-smoothstep(150.,600.,D)*.4; float ed=2.4+2.6*sin(uT*.55+j*7.)+j2*1.6; foam=smoothstep(ed+1.9,ed,d)*smoothstep(ed-5.5,ed-1.,d)*(.45+.75*j2);
       for(int i=0;i<3;i++){ float q=fract(uT*.045+float(i)/3.+j*.45), x=mix(46.,5.,q), w=mix(.7,2.3,q); float k=exp(-pow((d-x-(j2-.5)*2.2)/w,2.)); float tr=smoothstep(x+9.*q+.1,x,d)*step(d,x+9.*q)*0.+smoothstep(x-.1,x+.4,d)*smoothstep(x+10.*q+1.,x,d)*.5*vn(vW.xz*.9); foam=max(foam,(k+tr)*smoothstep(.0,.3,q)*smoothstep(.22,.55,vn(vec2(vS.y*.021+float(i)*5.,uT*.02+float(i)))+.25*q)); } foam*=fz; } }
   else { c=mix(TURQ,mix(TURQ,BLUE,.75),smoothstep(.30,.72,n1*.65+n2*.35)); c=mix(c,mix(TURQ,SHAL,.42),smoothstep(.62,.82,vn(vW.xz*.0075+31.)*.75+n2*.25)); c=mix(c,vec3(.018,.085,.075),smoothstep(.60,.74,vn(vW.xz*.021+90.)*.7+vn(vW.xz*.09)*.3)*.55); c=mix(c,mix(BLUE,DEEP,.35),smoothstep(230.,900.,abs(vS.x)));
     for(int i=0;i<8;i++){ vec2 q=(vW.xz-uIs[i].xy); if(uIs[i].z<1.) continue; float r=length(q)/uIs[i].z*(1.+.10*sin(atan(q.y,q.x)*3.+float(i))), k=(r-1.)*uIs[i].z; c=mix(c,mix(SHAL,TURQ,smoothstep(0.,26.,k+n2*8.)),smoothstep(38.,4.,k)*step(-20.,k)); } }
   c=c*uLit*(.82+.36*(a.x+b.x+.5)); c=mix(c,vec3(.80,.84,.83)*uLit*.92,clamp(foam,0.,1.)*.9);
   if(vS.w>.5&&vS.x<0.){ // the skyline across the bay, mirrored: heights and lights come from the table that built it
     vec2 q=vW.xz-uFr.xy, p=vec2(q.x*uFr.z+q.y*uFr.w,-q.x*uFr.w+q.y*uFr.z), r=vec2(R.x*uFr.z+R.z*uFr.w,-R.x*uFr.w+R.z*uFr.z); if(r.x<-.05){ float t=(uSk.x-p.x)/r.x, hz=p.y+r.y*t, hy=R.y*t, tu=(uSk.y-hz)/${(SKN * SKW).toFixed(1)}; if(t>0.&&tu>0.&&tu<1.){ vec4 B=texture2D(tShore,vec2(tu,.5)); float H=B.r*255., sp=4.+t*.03, k=smoothstep(H+sp,H-sp,hy)*step(1.,H); sky=mix(sky,mix(uMid*.45+uHor*.10,uFogC,1.-exp(-t*t*uFogD*uFogD*1.4)),k*.62*(1.-uDk*.35)); float cx=fract(tu*${SKN.toFixed(1)})-.5+s.x*.9; k*=exp(-cx*cx*14.); sky+=uDk*mix(vec3(1.,.70,.42),vec3(.66,.84,1.),B.b)*k*B.g*.42*exp(-hy*.018)*exp(-t*.0012); } } }
   vec3 o=mix(c,sky,F*(1.-foam*.8)); float sp=max(dot(R,uSun),0.); o+=uSunC*(pow(sp,260.)*2.6+pow(sp,30.)*.045)*max(F,.05)*1.5; { vec3 n3=normalize(vec3(s.x*1.9+e.x*.9,1.,s.y*1.9+e.y*.9)); o+=uSunC*pow(max(dot(reflect(V,n3),uSun),0.),500.)*.55*exp(-D*.004); }
   float f=1.-exp(-uFogD*uFogD*D*D); gl_FragColor=vec4(mix(o,uFogC,f),1.); }` });
function waveTex() { // slopes of tileable ripples
  const N = 128, h = new Float32Array(N * N), d = new Uint8Array(N * N * 4), r = rng(177), W = []; for (let i = 0; i < 26; i++) { const k = 2 + i * .55, a = r() * 6.283; W.push([Math.round(Math.cos(a) * k), Math.round(Math.sin(a) * k), r() * 6.283, 1 / Math.pow(k, .9)]); }
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { let s = 0; for (const [u, v, p, a] of W) s += (1 - Math.abs(Math.sin((u * x + v * y) / N * Math.PI + p / 2))) * a; h[y * N + x] = s; }
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { const i = y * N + x, gx = h[y * N + (x + 1) % N] - h[y * N + (x + N - 1) % N], gy = h[(y + 1) % N * N + x] - h[(y + N - 1) % N * N + x]; d[i * 4] = Math.max(0, Math.min(255, 128 + gx * 230)); d[i * 4 + 1] = Math.max(0, Math.min(255, 128 + gy * 230)); d[i * 4 + 3] = 255; }
  const t = new THREE.DataTexture(d, N, N); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = true; t.anisotropy = 8; t.needsUpdate = true; return t;
}

/* ================= module ================= */
export async function create(ctx) {
  const { scene, path } = ctx, root = new THREE.Group(); root.name = 'miami'; scene.add(root);
  const C3 = () => new THREE.Color(), V4 = () => new THREE.Vector4(), shore = new Uint8Array(SKN * 4), tShore = new THREE.DataTexture(shore, SKN, 1); tShore.minFilter = tShore.magFilter = THREE.NearestFilter; tShore.needsUpdate = true;
  const U = { uNight: { value: 0 }, uDk: { value: 0 }, uT: { value: 0 }, uDay: { value: 1 }, uBounce: { value: .1 }, tWord: { value: wordTex() } };
  const E = { ...U, uSun: { value: new THREE.Vector3(0, 1, 0) }, uSunC: { value: C3() }, uHor: { value: C3() }, uMid: { value: C3() }, uFogC: { value: C3() }, uLit: { value: C3() }, uFogD: { value: .001 }, uFr: { value: V4() }, uSk: { value: new THREE.Vector3() }, uIs: { value: Array.from({ length: 8 }, V4) }, tNrm: { value: waveTex() }, tShore: { value: tShore } };
  const mat = solidMat(U, false), matF = solidMat(U, true);
  const gnd = (s, x) => { const f = ctx.modules.road?.groundY, y = f ? f(s, x) : -2.5; return Number.isFinite(y) ? y : 0; };

  /* pools */
  const slots = []; for (let k = 0; k < NC; k++) { const b = new Buf(VMAX), m = new THREE.Mesh(b.g, k ? mat : matF); b.g.setDrawRange(0, 0); m.receiveShadow = true; m.frustumCulled = false; root.add(m); slots.push({ k, c: -1, b, m, job: null, ready: false, palms: new Float32Array(NP * 8), np: 0, gn: 0, org: new THREE.Vector3() }); }
  const gA = new THREE.InstancedBufferAttribute(new Float32Array(GL * NC * 4), 4), gB = new THREE.InstancedBufferAttribute(new Float32Array(GL * NC * 4), 4), gG = new THREE.InstancedBufferGeometry(); gG.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3)); gG.setIndex([0, 1, 2, 0, 2, 3]); gG.setAttribute('iA', gA); gG.setAttribute('iB', gB); gG.instanceCount = GL * NC;
  const glow = new THREE.Mesh(gG, glowMat(U)); glow.frustumCulled = false; glow.renderOrder = 5; root.add(glow);
  const pMat = palmMat(E), palms = [PNEAR, PFAR].map((n, i) => { const m = new THREE.InstancedMesh(palmGeo(!i), pMat, n); m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(n * 3).fill(1), 3); m.frustumCulled = false; m.count = 1; m.castShadow = !i; m.receiveShadow = false; m.setMatrixAt(0, new THREE.Matrix4().makeTranslation(0, -500, 0)); root.add(m); return m; });
  // the sea: strips of [stations][COLS] for each stretch and side of one region
  const T = [-1, 0, .025, .06, .12, .22, .42, .7, 1, 2, 3], NCOL = T.length, STEP = 20, SVM = (4000 / STEP + 6) * NCOL * 2, sP = new Float32Array(SVM * 3), sS = new Float32Array(SVM * 4), sI = new Uint16Array((4000 / STEP + 4) * (NCOL - 1) * 12), sG = new THREE.BufferGeometry(); sG.setAttribute('position', new THREE.BufferAttribute(sP, 3)); sG.setAttribute('aS', new THREE.BufferAttribute(sS, 4)); sG.setIndex(new THREE.BufferAttribute(sI, 1)); sG.setDrawRange(0, 3);
  const sea = new THREE.Mesh(sG, seaMat(E)); sea.frustumCulled = false; sea.renderOrder = 3; root.add(sea);

  /* ================= the lie of the land ================= */
  const P = new THREE.Vector3(), Q = new THREE.Vector3(), org = new THREE.Vector3();
  const runOf = (s, any) => { const z = path.area(s), ok = q => q >= 0 && (any ? MINE[path.area(q)] : path.area(q) === z); let a = Math.floor(s / ZL) * ZL, b = a + ZL; while (ok(a - 1)) a -= ZL; while (ok(b + 1)) b += ZL; return { a, b, kind: z }; };
  const endD = (r, s) => Math.min(s - r.a, r.b - s);
  const shoreX = (r, s) => 72 + 7 * Math.sin(s / 170) + 4 * Math.sin(s / 61 + 1) + 235 * Math.pow(1 - smooth(0, 125, endD(r, s)), 1.6);
  const seaRel = (r, s) => { if (r.kind === 'causeway') return BAY; let m = -99; for (const x of [70, 110, 170, 230]) m = Math.max(m, gnd(s, x)); return lerp(BAY, Math.max(-1.8, m + .55), smooth(0, 26, endD(r, s))); };
  const seaY = (r, s, x) => { const y = path.elev(s) + seaRel(r, s); return y + (WF - y) * smooth(250, FAR, Math.abs(x)); }; // world height
  const reg = { a: -1, b: 0, nx: 1, nz: 0, runs: [], isl: [], cs: 1, sn: 0, ready: false };
  function plan(R0) { // everything a region needs to know before its chunks and its sea are built
    reg.a = R0.a; reg.b = R0.b; reg.ready = false; path.pos(R0.a, 0, 0, P); path.pos(R0.b, 0, 0, Q); const l = Math.hypot(Q.x - P.x, Q.z - P.z); reg.nx = -(Q.z - P.z) / l; reg.nz = (Q.x - P.x) / l; reg.runs = []; for (let s = R0.a + 1; s < R0.b;) { const r = runOf(s); reg.runs.push(r); s = r.b + 1; }
    const cw = reg.runs.find(r => r.kind === 'causeway'); reg.isl = []; for (let i = 0; i < 8; i++) E.uIs.value[i].set(0, 0, 0, 0); shore.fill(0); reg.sky = [];
    if (cw) {
      const r = rng(cw.a + 5), L = cw.b - cw.a, n = Math.min(8, Math.round(L / 215)); path.pos(cw.a, 0, 0, P); path.pos(cw.b, 0, 0, Q); const h = Math.atan2(Q.x - P.x, -(Q.z - P.z)); reg.cs = Math.cos(h); reg.sn = Math.sin(h); reg.ox = P.x; reg.oz = P.z; reg.len = Math.hypot(Q.x - P.x, Q.z - P.z);
      // islands alternate from side to side; the quay on the right and the marina on the left keep their water clear
      for (let i = 0; i < n; i++) { const sd = i % 2 ? -1 : 1, s = cw.a + (i + .72) * L / (n + .35), rad = 30 + r() * 20, x = sd > 0 ? 62 + rad + r() * 45 : -(92 + rad + r() * 60); if (endD(cw, s) < 130 || (sd > 0 && Math.abs(s - quay(cw)) < 210) || (sd < 0 && Math.abs(s - marina(cw)) < 130)) continue; path.pos(s, x, 0, P); reg.isl.push({ s, x, rad, seed: r(), k: reg.isl.length }); E.uIs.value[reg.isl.length - 1].set(P.x, P.z, rad + 2, 0); }
      let lo = 0; for (let s = cw.a; s <= cw.b; s += 40) { path.pos(s, 0, 0, P); lo = Math.min(lo, (P.x - reg.ox) * reg.cs + (P.z - reg.oz) * reg.sn); }
      reg.skx = lo - 455; const u0 = reg.len + 420; E.uFr.value.set(reg.ox, reg.oz, reg.cs, reg.sn); E.uSk.value.set(reg.skx, -(reg.len / 2) + SKN * SKW / 2, 0); // slot i sits at u = i * SKW - offset along the chord
      for (let i = 0; i < SKN; i++) { const u = reg.len / 2 - SKN * SKW / 2 + (i + .5) * SKW, q = u / reg.len, pk = Math.exp(-(((q - .30) / .13) ** 2)) + .85 * Math.exp(-(((q - .78) / .11) ** 2)) + .35 * Math.exp(-(((q - .53) / .06) ** 2)); if (u < -620 || u > u0 + 200) continue; const gap = r() < .10, H = gap ? 0 : 26 + r() * 30 + pk * (50 + r() * 95); reg.sky.push({ u, H, seed: r(), w: 17 + r() * 9, dx: r() * 40 }); const k = i * 4; shore[k] = Math.min(255, H); shore[k + 1] = (.3 + r() * .7) * 255; shore[k + 2] = r() * 255; shore[k + 3] = 255; }
    }
    tShore.needsUpdate = true; seaJob = seaBuild();
  }
  const quay = r => r.a + (r.b - r.a) * (r.b - r.a > 1000 ? .60 : .52), marina = r => r.a + (r.b - r.a) * (r.b - r.a > 1000 ? .30 : .62);
  let seaJob = null;
  function* seaBuild() {
    let n = 0, ni = 0; const O = reg.org = path.pos(reg.a, 0, 0, new THREE.Vector3()).setY(0);
    for (const r of reg.runs) for (const sd of r.kind === 'ocean' ? [1] : [1, -1]) {
      const m = Math.round((r.b - r.a) / STEP), base = n, bay = r.kind === 'causeway' ? 1 : 0;
      for (let i = 0; i <= m; i++) {
        const s = r.a + i * STEP, x0 = bay ? (sd > 0 ? 9 : 27) : shoreX(r, s), sp = (i === 0 && (r.a === reg.a || sd < 0)) ? 1 : (i === m && (r.b === reg.b || sd < 0)) ? -1 : 0, c = Math.cos(.62 * sp * sd), t = Math.sin(.62 * sp * sd), dx = (reg.nx * c + reg.nz * t) * sd, dz = (reg.nz * c - reg.nx * t) * sd;
        for (let j = 0; j < NCOL; j++, n++) {
          const tj = T[j], x = tj < 0 ? x0 - 15 : tj <= 1 ? lerp(x0, FAR, tj) : FAR; path.pos(s, x * sd, 0, P); let y = tj > 1 ? WF : seaY(r, s, x); if (tj > 1) { const e = tj < 2.5 ? 700 : 2700; P.x += dx * e; P.z += dz * e; }
          sP[n * 3] = P.x - O.x; sP[n * 3 + 1] = y; sP[n * 3 + 2] = P.z - O.z; sS[n * 4] = (tj > 1 ? FAR + 900 : x) * sd; sS[n * 4 + 1] = s - reg.a; sS[n * 4 + 2] = tj > 1 ? 900 : x - x0; sS[n * 4 + 3] = bay;
        }
        if (i < m) for (let j = 0; j < NCOL - 1; j++) { const a = base + i * NCOL + j, b = a + NCOL; sI[ni++] = a; sI[ni++] = a + 1; sI[ni++] = b + 1; sI[ni++] = a; sI[ni++] = b + 1; sI[ni++] = b; }
        if (i % 6 === 5) yield;
      }
    }
    sG.attributes.position.needsUpdate = sG.attributes.aS.needsUpdate = sG.index.needsUpdate = true; sG.setDrawRange(0, ni); sea.position.copy(O); sea.updateMatrixWorld(); reg.ready = true;
  }

  /* ================= building ================= */
  let sl, b, R;
  const rnd = (a, z) => a + R() * (z - a), pick = a => a[R() * a.length | 0];
  const at = (s, x, y = 0, turn = 0) => { path.pos(s, x, y, P).sub(org); const h = path.heading(s) + turn; return { x: P.x, y: P.y, z: P.z, cs: Math.cos(h), sn: Math.sin(h) }; };
  const atW = (s, x, wy, turn = 0) => { const o = at(s, x, 0, turn); o.y = wy - org.y; return o; }; // y given in world metres
  function glowAt(o, x, y, z, size, c, k = 1, type = 0) { if (sl.gn >= GL) return; const i = sl.k * GL + sl.gn++; gA.setXYZW(i, org.x + o.x + x * o.cs - z * o.sn, org.y + o.y + y, org.z + o.z + x * o.sn + z * o.cs, size); gB.setXYZW(i, c[0] * k, c[1] * k, c[2] * k, type); }
  const ID = { x: 0, y: 0, z: 0, cs: 1, sn: 0 }, WARM = [1.2, .74, .36], COOL = [.70, .85, 1.1], RED = [1.4, .12, .06];
  function palm(s, x, y, h, t = 1, w = 1) { if (sl.np >= NP) return; const i = sl.np++ * 8, A = sl.palms; path.pos(s, x, y, P); A[i] = P.x; A[i + 1] = P.y; A[i + 2] = P.z; A[i + 3] = h / 10; A[i + 4] = (.88 + R() * .3) * w; A[i + 5] = R() * 6.28; A[i + 6] = s; A[i + 7] = t * (.82 + R() * .36); }
  // ground grid along the road: cols(s) -> [[x, y, shade alpha, k2], ...] left to right
  function ground(s0, s1, n, cols, sort, hex = 0xffffff) {
    b.fr(ID).kind(GROUND, .5, 0, 99, sort).col(hex); let base = b.nv, m = 0; for (let i = 0; i <= n; i++) { const s = s0 + (s1 - s0) * i / n, L = cols(s), h = path.heading(s), c = Math.cos(h), q = Math.sin(h); m = L.length; if (!b.room(m, m * 6)) return;
      for (let j = 0; j < m; j++) { const e = L[j], u = L[Math.max(0, j - 1)], w = L[Math.min(m - 1, j + 1)], g = (w[1] - u[1]) / Math.max(.1, w[0] - u[0]), l = 1 / Math.hypot(g, 1); b.A = (e[2] ?? 1) * 255; b.k2 = e[3] ?? 99; path.pos(s, e[0], e[1], P).sub(org); b.v(P.x, P.y, P.z, -g * l * c, l, -g * l * q, e[0], s); } }
    for (let i = 0; i < n; i++) for (let j = 0; j < m - 1; j++) { const a = base + i * m + j; b.tri(a, a + 1, a + m + 1, a + m); }
  }
  const ribbon = (s0, s1, n, x0, y0, x1, y1) => { b.fr(ID); for (let i = 0; i < n; i++) { const a = s0 + (s1 - s0) * i / n, c = s0 + (s1 - s0) * (i + 1) / n; path.pos(a, x0, y0, P).sub(org); const ax = P.x, ay = P.y, az = P.z; path.pos(c, x0, y0, P).sub(org); const bx = P.x, by = P.y, bz = P.z; path.pos(c, x1, y1, P).sub(org); const cx = P.x, cy = P.y, cz = P.z; path.pos(a, x1, y1, P).sub(org); b.q(ax, ay, az, bx, by, bz, cx, cy, cz, P.x, P.y, P.z, [a, y0, c, y1]); } };
  function umbrella(x, y, z, r, c, h = 2.1) { b.kind(SOLID, .5).col(0xe8e6e0); b.box(x, y, z, .06, h, .06, 3); b.kind(STRIPE, .5, 0, 0, 1).col(c); b.cone(x, y + h - .1, z, r, .5, 8); }
  const HUES = [0xff6f61, 0x1fa6a0, 0xffc845, 0xf25f8c, 0x2f7fc1, 0xff8f3f, 0x58b368];

  /* ---- hotels ---- */
  const PASTEL = [[0xa9dcc3, 0xf4f1e8], [0xf2a08c, 0xfff3e2], [0xf6dc93, 0xf7f3ea], [0xa7cbe4, 0xf6f4ef], [0xf0a9b6, 0xfbf5ee], [0xefece3, 0x7fc7bd], [0xf3c3a2, 0x6fb3b0], [0xc9b8e0, 0xf5f0f2], [0xf1ede4, 0xf08a7a]], NEONS = [0xff4f9a, 0x35e0d0, 0xffa24a, 0x6f8dff, 0xff6a5a, 0xc070ff];
  let lastP = -1;
  function* hotel(s, len) {
    let pi; do pi = R() * PASTEL.length | 0; while (pi === lastP); lastP = pi; const [base, trim] = PASTEL[pi], D = rnd(15, 19), fh = 3.3, nf = 2 + (R() * 4 | 0), h0 = 4.4, H = nf * fh + 1.2, seed = R(), rc = rnd(2.2, 4.2), S = rrect(D, len, rc, 4), keep = (nx, nz) => nx > -.9 && nz > -1.2, o = at(s, HX - D / 2, .14), f = D / 2, neon = pick(NEONS), up = { ...o, y: o.y + h0 };
    b.fr(o).kind(PORCH, seed, h0, 0, 3.1).col(base, .92); b.wall(S, 0, h0, keep); b.kind(SOLID, .5).col(0x8b857b, .7); b.wall(S, -3, 0, keep);
    b.fr(up).kind(DECO, seed, H, fh, pick([3.2, 3.8, 4.4])).col(base); b.wall(S, 0, H, keep); b.kind(SOLID, .4).col(trim, .95); for (let i = 0; i < nf; i++) b.ledge(S, i * fh + fh * .84, .16, i === nf - 1 ? .95 : .72, keep); b.ledge(S, H - .12, .22, .24, keep, 0, 0, false); b.col(0x9c968a, .8); b.cap(S, H - .5);
    b.kind(SOLID, .5).col(trim, .92); b.ledge(S, -.42, .42, 1.5, keep); b.kind(SOLID, .5).col(neon, 1, .80); b.ledge(S, -.32, .09, 1.53, keep, 0, 0, false); if (R() < .6) b.ledge(S, H + .08, .09, .28, keep, 0, 0, false); yield;
    /* the central pylon: three fins, stepped shoulders, the name running down it */
    const pw = rnd(2.8, 4), ph = H + rnd(3.2, 6.5), z = R() < .55 ? 0 : (len / 2 - rc - pw) * (R() < .5 ? .75 : -.6), x = f - 1.2; b.kind(SOLID, .45).col(trim); b.box(x, 0, z, 3.4, ph, pw, 4); b.col(base, .96); b.box(x - .2, 0, z, 3, ph - 1.4, pw + 2.6, 4); b.box(x - .4, 0, z, 2.6, ph - 2.8, pw + 5, 4); b.col(trim); for (const k of [-1, 0, 1]) b.box(x + 1.75, .4, z + k * pw * .33, .7, ph + .9 - Math.abs(k) * .7, .2, 4);
    b.kind(SOLID, .5).col(neon, 1, .84); for (const k of [-1, 1]) b.box(x + 1.72, .6, z + k * (pw / 2 - .06), .1, ph - .8, .1, 3);
    { const t = R() * 16 | 0, sw = 1.9, sh = Math.min(7.6, ph - 1.2), u = tallUV(t), y = ph - sh - .5, X = x + 2.9; b.kind(SOLID, .5).col(0xf2efe6); b.box(X, y - .2, z, sw + .3, sh + .4, .34, 4); b.box(X - 1.3, y + sh * .25, z, 1.2, .14, .14, 5); b.box(X - 1.3, y + sh * .8, z, 1.2, .14, .14, 5); b.kind(SIGN, .5, 1).col(neon); b.q(X - sw / 2, y, z + .19, X + sw / 2, y, z + .19, X + sw / 2, y + sh, z + .19, X - sw / 2, y + sh, z + .19, u); }
    if (R() < .55) { const i = pick([0, 1, 2, 3, 4, 5, 6, 11, 12, 13, 15]), w = Math.min(D - 3, 11), u = wideUV(i), y = H + .5; b.kind(SIGN, .5, 0).col(neon); b.q(-w / 2 - .5, y, len / 2 - 1.4, w / 2 - .5, y, len / 2 - 1.4, w / 2 - .5, y + w / 4, len / 2 - 1.4, -w / 2 - .5, y + w / 4, len / 2 - 1.4, u); b.kind(SOLID, .5).col(0x77756f); b.box(-.5, y - .1, len / 2 - 1.6, w, .1, .1, 3); }
    yield;
    /* porch: columns, terrace, awnings, umbrellas */
    b.fr(o).kind(SOLID, .5).col(trim, .97); for (let i = 0, n = Math.max(3, Math.round(len / 5)); i < n; i++) b.box(f + 1.35, 0, (i / (n - 1) - .5) * (len - 2 * rc), .34, h0 - .4, .34, 3);
    b.col(0xb9ab96); b.box(f + 1.5, -.2, 0, 3, .45, len - 2, 4); const aw = pick(HUES); if (R() < .7) for (let i = 0, n = Math.max(1, Math.round(len / 9)); i < n; i++) { const w = len / n * .62, c = ((i + .5) / n - .5) * len, x0 = f + 1.5, x1 = f + 3.7; b.kind(STRIPE, .5, 1, 0, .55).col(aw); b.q(x1, 2.75, c + w / 2, x1, 2.75, c - w / 2, x0, 3.65, c - w / 2, x0, 3.65, c + w / 2); b.q(x1, 2.4, c + w / 2, x1, 2.4, c - w / 2, x1, 2.75, c - w / 2, x1, 2.75, c + w / 2); b.q(x0, 2.75, c + w / 2, x1, 2.75, c + w / 2, x0 + .01, 3.65, c + w / 2, x0, 3.65, c + w / 2, [0, 0, 2.2, .9]); }
    const uc = pick(HUES); for (let i = 0, n = Math.round(len / 5.5); i < n; i++) umbrella(f + rnd(3.9, 4.5), 0, ((i + .5) / n - .5) * (len - 3) + rnd(-.5, .5), 1.5, uc, 2.5);
    glowAt(o, f + 2, .16, 0, 11, WARM, .11, 1); if (R() < .4) { b.kind(SOLID, .5).col(0xb7b1a4); b.box(-f * .3, h0 + H - .5, -len * .2, 5, 3.4, 6, 4); }
    yield;
  }
  function* condo(s, x, H, w, d, right) { // white tower, a curved balcony round every floor
    const fh = 3.6, S = rrect(w, d, Math.min(w, d) * rnd(.28, .46), 6), sd = right ? -1 : 1, keep = (nx, nz) => nx * sd > -.9 && nz > -1.2, near = (nx, nz) => keep(nx, nz) && nx * sd + nz > -.2, o = at(s, x, gnd(s, x) - 1), ts = R(), tint = pick([0xefeeea, 0xf4f1ea, 0xe3e9ea, 0xf3e6da]); H = Math.round(H / fh) * fh; b.fr(o).kind(CONDO, ts, H, fh, 5).col(tint); b.wall(S, 0, H, keep);
    b.kind(SOLID, .5).col(tint, .98); let i = 0; for (let y = fh * 3; y < H - 1; y += fh) { b.ledge(S, y - .20, .28, 1.35, near); if (++i % 10 === 0) yield; }
    b.kind(SOLID, .5).col(0x9d9a93, .8); b.cap(S, H); const S2 = rrect(w * .55, d * .5, 3, 4); b.kind(CONDO, ts, H + 7.2, fh, 5).col(tint); b.wall(S2, H, H + 7.2, keep); b.kind(SOLID, .5).col(tint); b.ledge(S2, H + 7, .4, 1.6, keep); b.cap(S2, H + 7.4, 0, 0, 1.2); b.kind(SOLID, .5).col(pick([0xffe2c0, 0x8fd8ff, 0xffb0d0]), 1, .90); b.ledge(S, H - .3, .12, .22, keep, 0, 0, false); if (H > 70) glowAt(o, 0, H + 9, 0, 1.6, RED, .7); yield;
  }

  /* ---- the beach ---- */
  function lifeguard(s, x, y, c1, c2) {
    const o = at(s, x, y, rnd(-.25, .25)); b.fr(o).kind(SOLID, .5).col(0xd9cdb6); for (const [i, j] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) b.box(i * 1.5, -.4, j * 1.5, .16, 2, .16, 3); b.col(c2); b.box(0, 1.55, 0, 4.2, .2, 4.2, 5); b.col(c1); b.box(.2, 1.75, -.2, 2.9, 2.3, 2.9, 3); b.kind(STRIPE, .5, 0, 0, .35).col(c2); b.box(.2, 2.1, -.18, 2.96, .55, 2.96, 3);
    b.kind(SOLID, .5).col(0x22303a, .8); b.box(.2, 2.85, -.16, 2.0, .75, 2.94, 3); b.box(.2, 2.85, -.2, 2.98, .75, 1.8, 3); b.col(c2); b.q(-2.2, 4.2, 2.1, 2.5, 4.7, 2.1, 2.5, 4.7, -2.3, -2.2, 4.2, -2.3); b.q(-2.2, 4.0, 2.1, 2.5, 4.5, 2.1, 2.5, 4.7, 2.1, -2.2, 4.2, 2.1); b.q(-2.2, 4.0, -2.3, -2.2, 4.0, 2.1, -2.2, 4.2, 2.1, -2.2, 4.2, -2.3); b.col(c1); b.q(-2.2, 4.0, -2.3, 2.5, 4.5, -2.3, 2.5, 4.5, 2.1, -2.2, 4.0, 2.1);
    b.col(0xf3efe4); for (const z of [-2, 2]) { b.box(0, 2.45, z, 4.2, .08, .08, 4); for (const q of [-2, -.7, .7, 2]) b.box(q, 1.75, z, .08, .75, .08, 3); } b.col(c2); b.q(-2.1, 1.7, 1, -5.4, -.1, 1, -5.4, -.1, -.4, -2.1, 1.7, -.4); b.q(-5.4, -.1, 1, -2.1, 1.7, 1, -2.1, 1.7, -.4, -5.4, -.1, -.4); // ramp down towards the promenade
    b.col(0xefece4); b.box(1.6, 4.4, -1.6, .12, 2.3, .12, 3); b.col(pick([0xffc845, 0xd8322e, 0x3aa655])); b.q(1.6, 5.9, -1.6, 2.7, 5.8, -1.3, 2.7, 6.5, -1.3, 1.6, 6.65, -1.6); b.q(2.7, 5.8, -1.3, 1.6, 5.9, -1.6, 1.6, 6.65, -1.6, 2.7, 6.5, -1.3); shade(0, 0, 3.4, 2.6);
  }
  function shade(x, z, rx, rz) { b.kind(GROUND, .5, 0, 99, SAND).col(0xffffff, .42); b.q(x + 1.2 - rx, .05, z + rz, x + 1.2 + rx, .05, z + rz, x + 1.2 + rx, .05, z - rz, x + 1.2 - rx, .05, z - rz); }
  function boat(o, L, kind, hull = 0xf3f2ee, wake = 0) { // kind 0 motor yacht, 1 sailing boat, 2 speedboat
    b.fr(o); const B = L * (kind & 1 ? .22 : .26), h = L * (kind === 2 ? .09 : .115), S = hullPlan(L, B, .48); b.kind(SOLID, .5, 1).col(hull); b.wall(S, -.4, h, null, 0, 0, .82, 1); b.kind(SOLID, .5).col(0xb48c62); b.cap(S, h * .97, 0, 0, .98);
    if (kind === 0) { const W = B * .74; b.kind(SOLID, .5).col(0xf6f5f1); b.box(0, h, L * .10, W, L * .075, L * .50, 4); b.kind(SOLID, .5, 1).col(0x16222b); b.box(0, h + L * .022, L * .10, W + .05, L * .034, L * .505, 3); b.kind(SOLID, .5).col(0xf6f5f1); b.box(0, h + L * .075, L * .13, W * .85, L * .06, L * .32, 4); b.kind(SOLID, .5, 1).col(0x16222b); b.box(0, h + L * .09, L * .13, W * .86, L * .028, L * .325, 3); b.kind(SOLID, .5).col(0xf6f5f1); b.box(0, h + L * .150, L * .15, W * .9, L * .012, L * .26, 5); b.box(0, h + L * .16, L * .17, .25, L * .07, .25, 3); }
    else if (kind === 3) { b.kind(SOLID, .5).col(0xe4e5e4); b.box(0, h, -L * .06, .15, L * 1.2, .15, 3); b.box(0, h + L * .11, L * .14, .3, .32, L * .4, 5); b.col(0x2f5f8c); b.box(0, h + L * .12, L * .14, .36, .3, L * .36, 4); b.col(0xf3efe6); b.box(0, h, L * .06, B * .5, L * .05, L * .34, 4); }
    else if (kind === 1) { const m = L * 1.25, w = L * .42; b.kind(SOLID, .5).col(0xd9dadb); b.box(0, h, -L * .06, .14, m, .14, 3); b.col(0xfffdf6); const q = (x0, y0, z0, x1, y1, z1, x2, y2, z2) => { b.q(x0, y0, z0, x1, y1, z1, x2, y2, z2, x2, y2 - .1, z2); b.q(x1, y1, z1, x0, y0, z0, x2, y2 - .1, z2, x2, y2, z2); }; q(.05, h + L * .1, -L * .04, .6, h + L * .1, w, .05, h + m * .98, -L * .04); q(.4, h + L * .08, -L * .10, .0, h + L * .05, -L * .47, .05, h + m * .86, -L * .08); b.col(0xf3efe6); b.box(0, h, L * .08, B * .5, L * .05, L * .3, 4); }
    else { b.kind(SOLID, .5, 1).col(0x1c2830); b.box(0, h, -L * .02, B * .62, L * .07, .3, 4); b.kind(SOLID, .5).col(0xf2ede2); b.box(0, h * .9, L * .2, B * .6, L * .05, L * .2, 4); }
    if (wake) { b.kind(WAKE, .5, 1).col(0xffffff); const l = L * wake, w = L * .75; for (const k of [-1, 1]) { const x0 = k * B * .3, x1 = k * w, y = .12; k > 0 ? b.q(x0, y, L * .3, x1 * .9, y, L * .5 + l, x1 * 1.35, y, L * .5 + l, B * .62, y, L * .2, [0, .15, 3, 1]) : b.q(-B * .62, y, L * .2, x1 * 1.35, y, L * .5 + l, x1 * .9, y, L * .5 + l, x0, y, L * .3, [0, .15, 3, 1]); } b.q(-B * .4, .14, L * .45 + l * .8, B * .4, .14, L * .45 + l * .8, B * .4, .14, L * .45, -B * .4, .14, L * .45, [0, 1, B, .05]); }
  }
  function* liner(o, L, hullC, funnelC) { // cruise ship: stern towards the rider
    const B = L * .135, S = hullPlan(L, B, .24), y1 = L * .050, dk = 3.05, n = 8, u0 = L * .43; b.fr(o); b.kind(SOLID, .5).col(hullC); b.wall(S, -1, y1, null, 0, 0, .95, 1); b.col(0xe8e6e0); b.wall(S, y1, y1 + 1.1, null, 0, 0, 1, 1.004); b.col(0xc96b4a); b.wall(S, -.9, .5, null, 0, 0, .958, .962); b.kind(SOLID, .5).col(0xb9b3a6); b.cap(S, y1 + .2); yield;
    let y = y1; const deck = (len, w, z, k, r) => { const Q2 = rrect(w, len, r, 4), h = k * dk; b.kind(SHIP, R(), 999, dk, 3.4).col(0xf4f3ef); b.wall(Q2, 0, 0); { const o2 = { ...o, y: o.y + y }; b.fr(o2); b.wall(Q2, 0, h, null, 0, z); b.kind(SOLID, .5).col(0xffffff); b.ledge(Q2, h - .1, .35, .5, null, 0, z); b.col(0xa9b7bb, .9); b.cap(Q2, h + .25, 0, z); b.fr(o); } y += h; };
    deck(L * .80, B * .94, L * .075, 2, 4); b.kind(SOLID, .5).col(0xe87a2c); for (const sd of [-1, 1]) for (let i = 0; i < 9; i++) b.box(sd * B * .5, y - 2.4, L * .075 + (i / 8 - .5) * L * .58, 2.2, 2, 8, 5); yield; deck(L * .76, B * .98, L * .070, 5, 5); yield; deck(L * .60, B * .86, L * .055, 1, 5); deck(L * .16, B * .92, -L * .21, 1, 4);
    b.kind(SOLID, .5).col(0x5fb6c4); b.q(-B * .2, y - 2.6, L * .1, B * .2, y - 2.6, L * .1, B * .2, y - 2.6, -L * .02, -B * .2, y - 2.6, -L * .02); b.kind(SOLID, .5).col(funnelC); const F = rrect(B * .34, L * .055, 2, 3); b.wall(F, y - 3, y + 9, null, 0, L * .27, 1, .82); b.col(0x23272b); b.wall(F, y + 9, y + 10.4, null, 0, L * .27, .84, .80); b.cap(F, y + 10.2, 0, L * .27, .8); b.col(0xf4f3ef); b.box(0, y, -L * .16, .7, 9, .7, 3); b.box(0, y + 5, -L * .16, 7, .5, .5, 5);
    for (let i = 0; i < 5; i++) glowAt(o, B * .5 * (o.x > 0 ? -1 : 1), y1 + 4, (i / 4 - .5) * L * .7, 2.2, WARM, .20, 0); glowAt(o, 0, .3, L * .2, 4, WARM, .35, 2); glowAt(o, 0, y + 10, -L * .16, 1.6, RED, .7); yield;
  }

  function* ocean(S0, r) {
    const S1 = S0 + CL, k = Math.round(S0 / CL), end = s => endD(r, s), lift = s => smooth(0, 26, end(s)), drop = (s, x, y) => lerp(gnd(s, x) + .2, y, lift(s));
    /* right: promenade, dunes, sand down to the water; at both ends the land swells into a green headland */
    const dune = (s, x) => .22 + .26 * Math.sin(s * .11 + 1) * Math.sin(s * .037 + x * .2) + .12 * Math.sin(s * .43 + x);
    ground(S0, S1, 26, s => [[11.32, drop(s, 12, .06)], [19.4, drop(s, 19, .10)]], PROM);
    ground(S0, S1, 40, s => { const xs = shoreX(r, s), W = seaRel(r, s), g = 1 - smooth(10, 130, end(s)), Y = (x, y) => drop(s, x, y), f = t => lerp(33, xs, t); return [[19.4, Y(19.4, .02), .25], [23, Y(23, dune(s, 23)), .30], [27.5, Y(27.5, dune(s, 27)), .45], [33, Y(33, .02), lerp(1, .1, g)], [f(.35), lerp(Y(33, -.25), W, .16), lerp(1, 0, g), 60], [f(.7), lerp(Y(33, -.55), W, .42), lerp(1, .1, g), (xs - f(.7))], [xs - 7, W + .55, lerp(1, .5, g), 7], [xs, W + .02, 1, 0], [xs + 16, W - 1.6, 1, 0]]; }, SAND); yield;
    for (let s = S0 + rnd(3, 9); s < S1; s += rnd(13, 17)) if (end(s) > 12) { palm(s, 13.6 + rnd(-.3, .3), .05, rnd(8.6, 12.5)); if (R() < .85) palm(s + rnd(5, 9), 20.6 + rnd(-.5, 1.6), .1, rnd(8, 13)); }
    for (let i = 0; i < 7; i++) { const s = rnd(S0, S1), x = rnd(24, 44); if (end(s) > 30) palm(s, x, -.1, rnd(7, 11)); } yield;
    for (let s = S0 + 8; s < S1; s += 24) if (end(s) > 25) { const o = at(s, 19.0, .1); b.fr(o).kind(SOLID, .5).col(0xe9e6de); b.box(0, 0, 0, .13, 3.7, .13, 3); b.box(0, 3.7, 0, .34, .1, .34, 5); b.col(0xffe9c8, 1, .72); b.tube(0, 3.8, 0, .16, .26, .3, 6); b.cone(0, 4.1, 0, .26, .16, 6); glowAt(o, 0, 4, 0, .8, WARM, .42); glowAt(o, -2, .12, 0, 7, WARM, .075, 1); }
    { b.kind(SOLID, .5).col(0xe9dfcc); b.fr(ID); const a = Math.max(S0, r.a + 30), c = Math.min(S1, r.b - 30); if (c > a + 5) { const n = Math.ceil((c - a) / 12); ribbon(c, a, n, 19.4, 0, 19.4, .52); ribbon(a, c, n, 19.75, 0, 19.75, .52); ribbon(c, a, n, 19.4, .52, 19.75, .52); } } yield;
    b.kind(LEAF, R()).col(0x7d8245); for (let i = 0; i < 110; i++) { const s = rnd(S0, S1), x = rnd(21.5, 31); if (end(s) < 20) continue; const o = at(s, x, dune(s, x) - .1, rnd(0, 6)); b.fr(o); const h = rnd(.6, 1.15); for (let j = 0; j < 4; j++) { const a = j * 1.6, c = Math.cos(a) * .45, q = Math.sin(a) * .45; b.q(-.07 * q, 0, .07 * c, .07 * q, 0, -.07 * c, c + .02, h * rnd(.8, 1.1), q, c, h, q); b.q(.07 * q, 0, -.07 * c, -.07 * q, 0, .07 * c, c, h, q, c + .02, h, q); } if (i % 30 === 29) yield; }
    const Ysand = (s, x) => { const xs = shoreX(r, s), W = seaRel(r, s), t = (x - 33) / (xs - 33); return t < .35 ? lerp(-.0, lerp(-.25, W, .16), t / .35) : t < .7 ? lerp(lerp(-.25, W, .16), lerp(-.55, W, .42), (t - .35) / .35) : lerp(lerp(-.55, W, .42), W + .5, (t - .7) / .3); };
    for (let c = 0; c < 7; c++) { const s0 = S0 + (c + rnd(.1, .8)) * CL / 7, x0 = rnd(36, 52), col = pick(HUES); for (let i = 0; i < 7; i++) { const s = s0 + rnd(-13, 13), x = x0 + rnd(-6, 8); if (end(s) < 95 || s < S0 || s > S1) continue; b.fr(at(s, x, Ysand(s, x), rnd(0, 6))); shade(0, 0, 1.4, 1.4); umbrella(0, 0, 0, 1.45, R() < .7 ? col : pick(HUES), 2.15); b.kind(SOLID, .5).col(0xf1eee6); b.box(1.3, .12, .3, .65, .16, 1.9, 4); b.q(.98, .28, 1.25, 1.62, .28, 1.25, 1.62, .75, 1.75, .98, .75, 1.75); if (R() < .6) { b.box(-1.2, .12, .2, .65, .16, 1.9, 4); b.col(col); b.q(-1.5, .29, 1.1, -.9, .29, 1.1, -.9, .29, -.6, -1.5, .29, -.6); } } yield; }
    for (let i = 0; i < 3; i++) { const s = S0 + (i + .5) * CL / 3 + rnd(-10, 10); if (end(s) > 100) { const x = rnd(43, 52), c = [[0xff7aa8, 0xffd24d], [0x2bb5ae, 0xff8a4c], [0xffd24d, 0x2f7fc1], [0xf46a5a, 0x7fd6cf], [0x9b7be0, 0xffc845]][(k * 3 + i) % 5]; lifeguard(s, x, Ysand(s, x) + .3, ...c); } } yield;
    { const s = S0 + rnd(50, 200), x = 39; if (end(s) > 110) { const y = Ysand(s, x), o = at(s, x, y); b.fr(o); for (const c of [0, 1]) { const z = c * 12; b.kind(SOLID, .5).col(0x3d6fa8); for (const q of [-4.6, 4.6]) b.box(q, 0, z, .12, 2.6, .12, 3); b.kind(STRIPE, .5, 0, 0, .12).col(0x8a8578); b.q(-4.6, 1.5, z, 4.6, 1.5, z, 4.6, 1.58, z, -4.6, 1.58, z); b.kind(SOLID, .5).col(0xf4f0e6); b.q(-4.6, 2.42, z, 4.6, 2.42, z, 4.6, 2.5, z, -4.6, 2.5, z); b.q(-4.6, 1.46, z, 4.6, 1.46, z, 4.6, 1.52, z, -4.6, 1.52, z); for (let i = 0; i < 9; i++) b.q(-4.5 + i, 1.5, z, -4.47 + i, 1.5, z, -4.47 + i, 2.45, z, -4.5 + i, 2.45, z); } } }
    { const s = S0 + rnd(30, 230), o = at(s, 23.6, .1); if (end(s) > 60) { const c = pick(HUES), u = wideUV(pick([8, 9, 14])); b.fr(o).kind(SOLID, .5).col(0xf4efe4); b.box(0, 0, 0, 3.4, 1.1, 5.4, 3); b.box(1.5, 0, 0, .3, 3, 5.2, 3); b.col(0x7a5a40); b.box(.4, 1.1, 0, 2.4, 1.6, 5, 3); b.kind(STRIPE, .5, 1, 0, .45).col(c); b.q(-3, 2.5, 3, -3, 2.5, -3, 0, 3.6, -3, 0, 3.6, 3); b.q(0, 3.6, 3, 0, 3.6, -3, 2, 3, -3, 2, 3, 3); b.q(-3, 2.5, 3, 2, 2.5, 3, 2, 3, 3, 0, 3.6, 3); b.kind(SIGN, .5, 1).col(c); b.q(-2, 3.9, 0, 2, 3.9, 0, 2, 4.9, 0, -2, 4.9, 0, u); glowAt(o, -2, 2, 0, 5, WARM, .10); } } yield;
    /* the sea: sails, yachts, a liner on the horizon */
    for (let i = 0; i < 5; i++) { const s = rnd(S0, S1), x = pick([rnd(130, 230), rnd(230, 420), rnd(300, 420)]); if (end(s) < 150) continue; const kd = pick([1, 1, 1, 0, 2]), turn = rnd(-.6, .6) + (R() < .5 ? 0 : 3.14); boat(atW(s, x, seaY(r, s, x), turn), kd === 1 ? rnd(11, 17) : kd ? rnd(8, 11) : rnd(20, 38), kd, pick([0xf5f4ef, 0xf5f4ef, 0x23415e, 0xf0a090]), kd === 1 ? 1 : 3); }
    if (Math.floor((r.a + r.b) / 2 / CL) === k) { const s = S0 + CL * .5, o = atW(s, FAR, WF, .35); o.x += reg.nx * 230; o.z += reg.nz * 230; yield* liner(o, 250, 0xf1f0ec, 0xd8433a); }
    /* left: pavement, a tight row of hotels, a side street now and then, condo towers behind */
    ground(S0, S1, 26, s => [[-56, drop(s, -56, .05)], [HX - .2, drop(s, HX, .14)], [-30.02, drop(s, -31, .10)]], WALK, 0xc9bfae); yield;
    let s = Math.max(S0 + 1, r.a + 34); const stop = Math.min(S1 - 1, r.b - 34); let n = 0; while (stop - s > 15) { let len = Math.min(rnd(19, 33), stop - s); if (stop - s - len < 16) len = stop - s; if (len > 38) len = (stop - s) / 2 - 1; yield* hotel(s + len / 2, len - 1.4); s += len; if (++n % 4 === 2 && stop - s > 40) { palm(s + 3, -41, .1, rnd(9, 12)); palm(s + 7, -46, .1, rnd(9, 12)); s += 10; } }
    for (let q = S0 + rnd(2, 8); q < S1; q += rnd(12, 17)) if (end(q) > 8) palm(q, -31.9 + rnd(-.25, .25), .1, rnd(8.6, 12.6));
    for (let i = 0; i < 3; i++) { const q = S0 + (i + .5) * CL / 3 + rnd(-18, 18); if (end(q) > 50) yield* condo(q, rnd(-122, -84), rnd(38, 92), rnd(20, 26), rnd(26, 40)); }
    for (let i = 0; i < 6; i++) { const q = rnd(S0, S1); palm(q, rnd(-64, -74), gnd(q, -66), rnd(11, 15)); } yield;
    /* the two ends: lawn, palms, a lighthouse on the point, the name of the place */
    for (const [e, dir] of [[r.a, 1], [r.b, -1]]) if (e >= S0 - 1 && e <= S1 + 1) {
      for (let i = 0; i < 26; i++) { const q = e + dir * rnd(4, 95), x = i % 3 ? rnd(26, 200) : rnd(-33, -70); if (x < 0 && end(q) > 34 || x > shoreX(r, q) - 14) continue; palm(q, x, x > 0 ? lerp(gnd(q, x), -.2, lift(q)) : gnd(q, x), rnd(7.5, 13)); } b.kind(LEAF, R()).col(0x4f6b2a); for (let i = 0; i < 22; i++) { const q = e + dir * rnd(2, 32), x = i & 1 ? rnd(15, 90) : rnd(-33, -60); b.fr(at(q, x, lerp(gnd(q, x), 0, lift(q)) - .2)); b.blob(0, 0, 0, rnd(1.4, 3), rnd(1, 2), rnd(1.4, 3)); } yield;
      const q = e + dir * 44, x = 176, o = at(q, x, lerp(-.25, seaRel(r, q), .3)); b.fr(o); b.kind(SOLID, .5).col(0xf3f0e8); const LH = 25; for (let i = 0; i < 6; i++) { b.col(i % 2 ? 0xd9544a : 0xf3f0e8); b.tube(0, i * LH / 6 - 1, 0, 3.1 - i * .27, 3.1 - (i + 1) * .27, LH / 6, 10); } b.col(0x33383c); b.tube(0, LH - 1, 0, 2.1, 2.1, .4, 10); b.col(0xffe6b8, 1, .7); b.tube(0, LH - .6, 0, 1.1, 1.1, 2.2, 8); b.col(0xd9544a); b.cone(0, LH + 1.6, 0, 1.7, 1.5, 10); glowAt(o, 0, LH + .5, 0, 4, WARM, .8); b.col(0xf3f0e8); b.box(-6, -1, 3, 7, 4, 6, 3); b.col(0xc9604a); b.q(-9.7, 3, 6.2, -2.3, 3, 6.2, -2.3, 5, 3, -9.7, 5, 3);
      for (let i = 0; i < 34; i++) { const t = i / 33, q2 = e + dir * lerp(2, 118, t), xx = shoreX(r, q2) + rnd(-3, 3); const o2 = at(q2, xx, seaRel(r, q2) + rnd(-.4, .1), rnd(0, 3)); b.fr(o2).kind(SOLID, R()).col(pick([0x8d8475, 0x9d9484, 0x7b7469])); const w = rnd(2, 4.4); b.box(0, -.6, 0, w, rnd(1.2, 2.3), rnd(2, 4), 4); }
      if (dir > 0) { const o3 = at(e + 40, 24.5, .1); b.fr(o3).kind(SOLID, .5).col(0xf4efe4); b.box(0, 0, -.2, 11, 3.9, .5, 4); b.col(0x35b5ae); b.box(0, 3.9, -.2, 11.4, .3, .8, 5); b.col(0xf2866f); b.box(-5.9, 0, -.2, 1.1, 6.2, 1.1, 4); b.box(6.2, 0, -.2, .5, 4.8, 1, 4); b.kind(SIGN, .5, 1).col(0xf0506e); b.q(-5, .9, .08, 5, .9, .08, 5, 3.4, .08, -5, 3.4, .08, wideUV(7)); glowAt(o3, 0, 1, 3, 7, WARM, .12, 0); } yield;
    }
  }

  /* ---- the bay ---- */
  function* island(I) {
    const o = at(I.s, I.x, BAY), r2 = rng(I.seed * 9999 | 0), rad = I.rad, n = 18, RR = i => 1 + .10 * Math.sin(i / n * 6.2832 * 3 + I.k) ; b.fr(o); const L = [[1.10, -1.5, SAND], [1.0, .05, SAND], [.90, .8, SAND], [.84, 1.15, LAWN], [.5, 1.9, LAWN], [0, 2.1, LAWN]];
    for (let j = 0; j < L.length - 1; j++) { const [a, ya] = L[j], [c, yc, so] = L[j + 1]; b.kind(GROUND, .5, 0, j < 1 ? 1 : 20, so).col(0xffffff); if (!b.room((n + 1) * 2, n * 6)) return; const bs = b.nv; for (let i = 0; i <= n; i++) { const t = i / n * 6.2832, k = RR(i), x = Math.cos(t), z = -Math.sin(t); b.v(x * rad * a * k, ya, z * rad * a * k, x * .25, 1, z * .25, x * rad * a, z * rad * a); b.v(x * rad * c * k, yc, z * rad * c * k, x * .2, 1, z * .2, x * rad * c, z * rad * c); } for (let i = 0; i < n; i++) { const e = bs + i * 2; b.tri(e, e + 2, e + 3, e + 1); } } yield;
    const sd = I.x > 0 ? -1 : 1; for (let i = 0; i < 13; i++) { const t = r2() * 6.28, d = rad * (.35 + .48 * Math.sqrt(r2())); palm(I.s + Math.sin(t) * d, I.x + Math.cos(t) * d, BAY + 1.2, 7 + r2() * 6); } b.kind(LEAF, r2()).col(0x4a5f2c); for (let i = 0; i < 16; i++) { const t = r2() * 6.28, d = rad * (.45 + .36 * r2()); b.blob(Math.cos(t) * d, 1, Math.sin(t) * d, 2 + r2() * 3, 1.5 + r2() * 2, 2 + r2() * 3); } yield;
    /* villa: white slabs and glass, a pool in front, a jetty with a boat */
    b.fr({ ...o, y: o.y + 1.9 }); const vz = rad * .05, W = 11, D = 20, g = (x, y, z, w, h, d) => { b.kind(GLASS, .30, 999, h, 2.6).col(0xffffff); b.box(x, y, z, w, h, d, 3); }, slab = (x, y, z, w, h, d) => { b.kind(SOLID, .5).col(0xf5f3ee); b.box(x, y, z, w, h, d, 5); }; slab(0, -.6, vz, W + 5, .8, D + 5); g(0, .2, vz, W, 3.2, D); slab(sd * 1, 3.4, vz, W + 4, .5, D + 3); slab(-sd * 5, .2, vz - 5, 2.4, 3.2, 7); g(-sd * 1.5, 3.9, vz - 3, W - 3, 3, D - 8); slab(-sd * .8, 6.9, vz - 3, W - .5, .45, D - 5); slab(-sd * 1.5, 3.9, vz + D / 2 - 7, W - 3, 1, .25); b.kind(SOLID, .5, 1).col(0x3fb2bd, 1, .97); b.box(sd * (W / 2 + 5.5), .0, vz, 4.5, .28, 12, 4); umbrella(sd * (W / 2 + 9), 0, vz + 4, 1.6, 0xf5f3ee, 2.4); umbrella(sd * (W / 2 + 9), 0, vz - 3, 1.6, 0xf5f3ee, 2.4); glowAt(b.o, sd * W * .5, 2.4, vz, 5, WARM, .16);
    b.fr(o).kind(SOLID, .5).col(0xb79d78); const jx = sd * rad * .95, jl = 20; b.box(jx + sd * jl / 2, .9, 4, jl, .22, 2, 5); for (let i = 0; i < 4; i++) for (const z of [3.1, 4.9]) b.box(jx + sd * (3 + i * 5.2), -1, z, .26, 2.7, .26, 3); const bo = at(I.s + 1 - 5, I.x + sd * (rad * .95 + 13), BAY, .05); boat(bo, 15 + r2() * 8, r2() < .35 ? 1 : 0, r2() < .3 ? 0x1f3a56 : 0xf5f4ef); glowAt(o, jx + sd * jl, 1.6, 4, .9, WARM, .6); glowAt(o, jx + sd * jl, .1, 5, 1.6, WARM, .45, 2); yield;
  }
  function* causeway(S0, r) {
    const S1 = S0 + CL, k = Math.round((S0 - r.a) / CL), end = s => endD(r, s), a = Math.max(S0, r.a + 34), c = Math.min(S1, r.b - 34), n = Math.ceil((c - a) / 11);
    /* deck edge: a cornice, a thin line of light, haunched fascia, slim piers */
    for (const [xi, xo, sd] of [[11.31, 12.9, 1], [-30.01, -31.6, -1]]) { const rb = (x0, y0, x1, y1) => sd > 0 ? ribbon(c, a, n, x0, y0, x1, y1) : ribbon(a, c, n, x0, y0, x1, y1); b.kind(SOLID, .5).col(0xe4e0d6); rb(xo, -.95, xo, -.10); sd > 0 ? ribbon(c, a, n, xo, -.10, xi, -.06) : ribbon(a, c, n, xo, -.10, xi, -.06); b.col(0xa7a298, .8); rb(xi, -2.3, xo, -.95); b.kind(SOLID, .5).col(0x49b8e8, 1, .90); rb(xo + sd * .02, -.58, xo + sd * .02, -.48); yield; }
    for (let s = Math.ceil(S0 / 40) * 40; s < S1; s += 40) if (end(s) > 40) { const o = at(s, 0), g = BAY - 2; b.fr(o).kind(SOLID, .5).col(0xcfcabd); for (const x of [6, -4, -15, -25]) b.box(x, g, 0, 1.7, -2.2 - g, 1.7, 3); b.box(-9.35, -3.3, 0, 45, 1.3, 2.3, 5); b.col(0xa9a498, .9); b.box(9.5, BAY - 1, 0, 3.4, 1.9, 4, 4); b.box(-28, BAY - 1, 0, 3.4, 1.9, 4, 4); if (s % 80 === 0) glowAt(o, 13.4, BAY + .1, 0, 1.0, COOL, .30, 2); } yield;
    for (const I of reg.isl) if (I.s >= S0 && I.s < S1) yield* island(I);
    /* quay with two liners */
    const qs = quay(r); if (qs >= S0 && qs < S1) {
      const o = at(qs, 214, BAY), L = r.b - r.a > 1000 ? 330 : 250; b.fr(o); b.kind(SOLID, .5).col(0xb7b0a2); b.box(0, -3, 0, 26, 4.6, L, 4); { b.fr({ ...o, y: o.y + 1.6 }).kind(PORCH, .22, 9, 0, 6).col(0xf4f2ec); b.box(0, 0, -L * .10, 17, 9, L * .5, 3); b.fr(o); } b.kind(SOLID, .5).col(0xf4f2ec); b.box(0, 10.6, -L * .10, 21, .7, L * .52, 5); for (let i = 0; i < 7; i++) { const z = -L * .10 + (i / 6 - .5) * L * .46; b.q(-10, 11, z + 9, 0, 14.5, z + 9, 0, 14.5, z - 9, -10, 11, z - 9); b.q(0, 14.5, z + 9, 10, 11, z + 9, 10, 11, z - 9, 0, 14.5, z - 9); b.q(-10, 11, z + 9, 10, 11, z + 9, .1, 14.5, z + 9, 0, 14.5, z + 9); } for (let i = 0; i < 8; i++) { glowAt(o, -12, 5, (i / 7 - .5) * L * .9, 1.2, WARM, .45); glowAt(o, -13.5, .2, (i / 7 - .5) * L * .9, 1.8, WARM, .32, 2); palm(qs + (i / 7 - .5) * L * .9, 203, BAY + 1.6, rnd(8, 11)); } yield;
      yield* liner(at(qs + 28, 182, BAY), 235, 0xf2f1ed, pick([0x1f7fa8, 0xf0a030, 0x2f8f88])); yield* liner(at(qs - 40, 250, BAY), 270, pick([0x1e3550, 0xf2f1ed, 0x7a2630]), pick([0xe0563f, 0xf4f3ef, 0x2a5f9a]));
    }
    /* marina: three floating piers full of boats, a white boathouse */
    const ms = marina(r); if (ms >= S0 && ms < S1) { const mo = at(ms, -66, BAY); b.fr(mo).kind(SOLID, .5).col(0xbfae90); b.box(0, .2, 0, 3, .5, 104, 4); for (const z of [-40, 0, 40]) b.box(-26, .2, z, 50, .5, 2.2, 4); b.kind(SOLID, .5).col(0xf4f2ec); b.box(-62, -2, 0, 14, 3.4, 96, 4); b.kind(PORCH, .3, 4.4, 0, 3.4).col(0xf4f2ec); { const u = at(ms, -128, BAY + 1.4); b.fr(u); b.box(0, 0, 0, 10, 4.4, 40, 3); b.kind(SOLID, .5).col(0x2f8f98); b.box(0, 4.4, 0, 13, .5, 43, 5); }
      for (const z of [-40, 0, 40]) for (let i = 0; i < 6; i++) for (const q of [-1, 1]) { if (R() < .15) continue; const L = rnd(8, 14), kd = R() < .45 ? 1 : R() < .6 ? 0 : 2; boat(at(ms - z - q * (2 + L / 2), -74 - i * 7.4, BAY, q > 0 ? 0 : 3.1416), L, kd === 1 ? 3 : kd, pick([0xf5f4ef, 0xf5f4ef, 0x23415e, 0x8c2f2a])); if (i === 5) yield; } for (const z of [-40, 0, 40]) { glowAt(mo, -50, 1.6, z, 1, WARM, .5); glowAt(mo, -50, .1, z, 1.7, WARM, .4, 2); glowAt(mo, -20, 1.6, z, 1, WARM, .4); } yield; }
    /* boats under way */
    for (let i = 0; i < 6; i++) { const s = rnd(S0, S1), sd = i & 1 ? 1 : -1, x = sd * rnd(48, 330), kd = pick([0, 1, 2, 2]); if (end(s) < 100 || reg.isl.some(I => Math.hypot(I.s - s, I.x - x) < I.rad + 32) || (sd > 0 && Math.abs(s - qs) < 215 && x > 120) || (sd < 0 && Math.abs(s - ms) < 90 && x > -160)) continue; boat(atW(s, x, seaY(r, s, x), rnd(-.5, .5) + (R() < .5 ? 0 : 3.14)), kd === 1 ? rnd(11, 16) : kd ? rnd(7, 11) : rnd(18, 34), kd, pick([0xf5f4ef, 0xf5f4ef, 0x23415e]), kd === 1 ? 1 : 4); } yield;
    if (r.b - r.a > 1000 && k === 1) { const s = S0 + 150, x = 92, o = at(s, x, BAY + .9, .5); b.fr(o).kind(SOLID, .5).col(0xf6f3ea); b.wall(hullPlan(9, 1.5, .4), 0, 1.5, null, 0, 0, .7, 1); b.cap(hullPlan(9, 1.5, .4), 1.5); b.box(0, 2.2, -1, 13, .2, 1.7, 5); b.box(0, 1.4, 4, 4, .12, 1, 5); b.col(0xe8743b); b.box(0, 1.4, 4.1, .16, 1.9, 1.2, 4); for (const q of [-1.7, 1.7]) { b.box(q, -.9, -.6, .6, .6, 6, 5); b.box(q, -.4, -.8, .1, 2.6, .1, 3); } }
    /* the towers across the bay */
    const N = reg.sky.length, nk = Math.round((r.b - r.a) / CL); for (let i = Math.floor(k * N / nk); i < Math.floor((k + 1) * N / nk); i++) { const T0 = reg.sky[i]; if (T0.H < 5) continue; const lx = reg.skx - 14 - T0.dx, o = { x: reg.ox + lx * reg.cs + T0.u * reg.sn - org.x, y: WF - org.y, z: reg.oz + lx * reg.sn - T0.u * reg.cs - org.z, cs: reg.cs, sn: reg.sn }, H = T0.H, S = rrect(T0.w, T0.w * (.8 + .5 * T0.seed), T0.seed > .45 ? 6 : .5, 3), white = T0.seed * 7 % 1 < .5, kd = white ? CONDO : GLASS, keep = (nx, nz) => nx > -.9; b.fr(o).kind(SOLID, .5).col(0xcfc9ba); b.box(-2, -3, 0, 44, 6, SKW + .4, 4);
      b.kind(kd, T0.seed, H, 3.7, white ? 5 : 3).col(0xf0efeb); b.wall(S, 2, H, keep); b.kind(SOLID, .5).col(0x9aa1a4, .9); b.cap(S, H); if (T0.seed > .35) { const S2 = rrect(T0.w * .6, T0.w * .55, 3, 3), h2 = H + 5 + T0.seed * 9; b.kind(kd, T0.seed, h2, 3.7, 3).col(0xf0efeb); b.wall(S2, H, h2, keep); b.kind(SOLID, .5).col(0x9aa1a4, .9); b.cap(S2, h2); } if (T0.seed < .35 && H > 45) { const w = T0.w * .46, t = 9 + H * .07; b.kind(SOLID, .5).col(white ? 0xe9e8e3 : 0x7f97a1); b.q(w, H, w, w, H, -w, -w, H + t, -w, -w, H + t, w, [0, H, w * 2, H + w * 2]); b.q(-w, H, w, w, H, w, w, H + .1, w, -w, H + t, w, [0, H, w * 2, H + t]); } if (H > 110) { b.kind(SOLID, .5).col(0xe4e6e6); b.box(0, H, 0, .8, 26, .8, 3); glowAt(o, 0, H + 26, 0, 2.2, RED, .6); }
      b.kind(SOLID, .5).col(pick([0xffd9b0, 0x8fdcff, 0xff9ecb, 0xd8ecff]), 1, .86); b.ledge(S, H - .8, .5, .3, keep, 0, 0, false); if (i % 3 === 0) { glowAt(o, 22, 4.5, 0, 2, WARM, .5); glowAt(o, 24, 1, 0, 3, WARM, .4, 2); } b.kind(LEAF, T0.seed).col(0x43602a); for (const z of [-9, 0, 9]) b.blob(18, 2.6, z, 4.5, 4, 5, 5); if (i % 5 === 0) yield; }
    /* where the bridge comes ashore: palms and shrubs on the bank */
    for (const [e, dir] of [[r.a, 1], [r.b, -1]]) if (e >= S0 - 1 && e <= S1 + 1) {
      for (const sd of [1, -1]) { const X = sd > 0 ? [11.4, 16, 28, 50, 85, 130, 180, 235, 300] : [-300, -235, -180, -130, -95, -65, -45, -36, -30.1], u = Math.max(S0, Math.min(e, e + dir * 72)), w = Math.min(S1, Math.max(e, e + dir * 72)); ground(u, w, 9, q => X.map(x => { const y = gnd(q, x) + .22; return [x, y, smooth(BAY + 5.5, BAY + 2.2, y), 1 + Math.max(0, y - BAY) * 4]; }), SAND); } yield;
      for (let i = 0; i < 30; i++) { const q = e + dir * rnd(3, 62), x = (i & 1 ? 1 : -1) * rnd(16, 130) - (i & 1 ? 0 : 18), y = gnd(q, x); if (y < BAY + 1) continue; if (i % 3 === 0) { b.kind(LEAF, R()).col(0x4b6529); b.fr(at(q, x, y - .3)); b.blob(0, 0, 0, rnd(2, 4), rnd(1.2, 2.4), rnd(2, 4)); } else palm(q, x, y - .1, rnd(8, 13)); } yield; }
  }

  /* ================= streaming ================= */
  function* build(q) {
    const S0 = q.c * CL, r = runOf(S0 + 1); path.pos(S0 + CL / 2, 0, 0, q.org); q.b.clear(); q.gn = q.np = 0; sl = q; b = q.b; org.copy(q.org); q.R = R = rng(q.c * 6151 + 29); const g = r.kind === 'ocean' ? ocean(S0, r) : causeway(S0, r);
    while (true) { sl = q; b = q.b; org.copy(q.org); R = q.R; if (g.next().done) break; yield; }
    yield; q.b.upload(); for (let i = q.gn; i < GL; i++) gA.setW(q.k * GL + i, 0); q.m.position.copy(q.org); q.m.updateMatrixWorld();
  }
  let cell = NaN, pCell = NaN, warm = 8, any = false; const want = [];
  const up = q => { gA.addUpdateRange(q.k * GL * 4, GL * 4); gB.addUpdateRange(q.k * GL * 4, GL * 4); gA.needsUpdate = gB.needsUpdate = true; }; gA.onUploadCallback = () => gA.clearUpdateRanges(); gB.onUploadCallback = () => gB.clearUpdateRanges();
  const slotOf = c => { for (let i = 0; i < NC; i++) if (slots[i].c === c) return slots[i]; return null; };
  function stream(s, all) {
    const c = Math.floor(s / 10);
    if (c !== cell || all) {
      cell = c; want.length = 0; for (let k = Math.max(0, Math.floor((s - 12) / CL)); k * CL < s + 1450 && want.length < NC; k++) if (MINE[path.area(k * CL + 1)]) want.push(k);
      for (const q of slots) if (q.c >= 0 && !want.includes(q.c)) { q.c = -1; q.job = null; q.ready = false; q.m.visible = false; if (q.gn) { for (let i = 0; i < GL; i++) gA.setW(q.k * GL + i, 0); up(q); } q.gn = 0; pCell = NaN; }
      if (want.length) { const s1 = want[0] * CL + 1; if (!(reg.a <= s1 && reg.b > s1)) plan(runOf(s1, true)); }
      for (const k of want) if (!slotOf(k)) { const q = slotOf(-1); if (q) { q.c = k; q.ready = false; q.m.visible = false; q.job = build(q); } }
      any = want.length > 0;
    }
    if (any) work(all); show(s);
  }
  function work(all) { // at most a millisecond a frame
    const t0 = performance.now(); while (seaJob) { if (seaJob.next().done) seaJob = null; if (!all && performance.now() - t0 > 1) return; }
    for (let i = 0; i < want.length; i++) { const q = slotOf(want[i]); while (q && q.job) { if (q.job.next().done) { q.job = null; q.ready = true; up(q); pCell = NaN; if (!all) return; } if (!all && performance.now() - t0 > 1) return; } }
  }
  function show(s) {
    if (warm > 0) return; let vis = false; for (let i = 0; i < NC; i++) { const q = slots[i], a = q.c * CL - s, z = a + CL; q.m.visible = q.ready && a < 950 && z > -12; if (q.m.visible) vis = true; if (q.ready) q.m.material = z > 780 ? matF : mat; }
    sea.visible = any && reg.ready && reg.a - s < 950 && reg.b > s - 12; glow.visible = U.uDk.value > 0 && vis;
    const c = Math.floor(s / 10); if (c === pCell) return; pCell = c; let n0 = 0, n1 = 0;
    for (let i = 0; i < NC; i++) { const q = slots[i]; if (!q.ready || q.c * CL - s > 880) continue; const T = q.palms; for (let j = 0; j < q.np; j++) { const k = j * 8, d = T[k + 6] - s; if (d < -8 || d > 880) continue; const m0 = d < 105 && n0 < PNEAR ? 0 : 1, m = palms[m0]; if (m0 && n1 >= PFAR) continue; const n = m0 ? n1++ : n0++, M = m.instanceMatrix.array, e = n * 16, w = T[k + 4], c = Math.cos(T[k + 5]) * w, z = Math.sin(T[k + 5]) * w, t = T[k + 7];
      M[e] = c; M[e + 1] = 0; M[e + 2] = -z; M[e + 3] = 0; M[e + 4] = 0; M[e + 5] = T[k + 3]; M[e + 6] = 0; M[e + 7] = 0; M[e + 8] = z; M[e + 9] = 0; M[e + 10] = c; M[e + 11] = 0; M[e + 12] = T[k]; M[e + 13] = T[k + 1]; M[e + 14] = T[k + 2]; M[e + 15] = 1; const C = m.instanceColor.array; C[n * 3] = t * (1.02 + .10 * Math.sin(k)); C[n * 3 + 1] = t; C[n * 3 + 2] = t * .95; } }
    palms[0].count = n0; palms[1].count = n1; palms[0].visible = n0 > 0; palms[1].visible = n1 > 0; for (let i = 0; i < 2; i++) { palms[i].instanceMatrix.needsUpdate = palms[i].instanceColor.needsUpdate = true; }
  }
  return {
    root, slots,
    update(dt, st) { U.uT.value = st.t % 3600; if (warm > 0 && !--warm) for (const q of slots) q.m.frustumCulled = true; stream(st.s, false); },
    reset(st) { stream(st.s, true); },
    setTheme(t) {
      U.uNight.value = t === 'night' ? 1.45 : t === 'day' ? 0 : 1; U.uDk.value = t === 'night' ? 1 : t === 'day' ? 0 : .6; U.uDay.value = t === 'day' ? 1 : 0; U.uBounce.value = t === 'day' ? .16 : t === 'dusk' ? .05 : .002; const T = ctx.modules.sky?.theme; if (!T) return;
      E.uSun.value.copy(T.sunDir); E.uSunC.value.copy(T.sun).multiplyScalar(T.sunI); E.uHor.value.copy(T.horizon); E.uMid.value.copy(T.mid); E.uFogC.value.copy(T.fog); E.uFogD.value = T.fogD; E.uLit.value.setRGB(...(t === 'day' ? [1.05, 1.05, 1.02] : t === 'dusk' ? [.26, .24, .27] : [.010, .010, .016]));
    },
    stats: () => { let d = 0, t = 0; for (const o of root.children) if (o.visible) { d++; t += o.isInstancedMesh ? o.count * o.geometry.index.count / 3 : o === glow ? GL * NC * 2 : o.geometry.drawRange.count / 3; } return [d, t / 1000 | 0, slots.map(q => q.c < 0 ? 0 : [q.b.nv, q.np, q.gn].join('/')).join(' ')]; },
  };
}
