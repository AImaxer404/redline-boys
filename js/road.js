// road.js: highway surface, lane paint, barriers, guard rails, retaining walls and the terrain apron.
//
// API for scenery.js:   ctx.modules.road.groundY(s, x) -> metres ABOVE THE ROAD SURFACE at s (negative = below).
//   Use directly with the path helpers:  path.place(obj, s, x, road.groundY(s, x))   /  path.pos(s, x, road.groundY(s, x), v)
//   (also exported as a plain function: import { groundY } from './road.js')
//   Inside the road footprint (-30.0 < x < 11.3) it returns 0 (deck level). Terrain is meshed out to x = -430 .. +411.
//   Levels: open ~ -0.5 rolling, industrial -0.8, city -2.5 (road is on a low embankment), bridge -12 (ramps over the
//   first/last 90 m of the zone), trench +6.5 behind the retaining walls (ramps over the first/last 80 m of the zone).
//   (the trench plateau falls back to about +0.6 between 60 and 290 m from the wall: always query groundY, never assume.)
//   Retaining wall faces: x = +11.25 and x = -29.95, top = groundY + 0.45.  Keep props outside x > 12.5 or x < -31.5.
import * as THREE from 'three';
import * as path from './path.js';
import { ROAD, ZONE_LEN, zone } from './path.js';
import { rng, smooth } from './util.js';

export const EDGE_R = ROAD.RIGHT_WALL + .5, EDGE_L = ROAD.OPP_EDGE - .5; // outer edges of the paved deck
const BASE = { open: -.5, industrial: -.8, city: -2.5, bridge: -1.2, trench: -.4 };
const BRIDGE_Y = -12, TRENCH_Y = 6.5;
const zi = i => zone(i * ZONE_LEN + 1);
// 0..1 how far we are "inside" a stretch of one zone kind, ramping at its two ends
export function inside(kind, s, ramp) {
  const i = Math.floor(Math.max(0, s) / ZONE_LEN); if (zi(i) !== kind) return 0;
  const a = s - i * ZONE_LEN; return (i > 0 && zi(i - 1) === kind ? 1 : smooth(0, ramp, a)) * (zi(i + 1) === kind ? 1 : smooth(0, ramp, ZONE_LEN - a)); // long areas run through several zones of a kind
}
// smooth per-zone value, blended over +-40 m around zone boundaries
function blend(tab, s) {
  s = Math.max(0, s); const i = Math.floor(s / ZONE_LEN), a = s - i * ZONE_LEN, v = tab[zi(i)];
  if (a < 40 && i > 0) return tab[zi(i - 1)] + (v - tab[zi(i - 1)]) * (.5 + .5 * smooth(0, 40, a));
  if (a > ZONE_LEN - 40) return v + (tab[zi(i + 1)] - v) * .5 * smooth(ZONE_LEN - 40, ZONE_LEN, a);
  return v;
}
const ROLL = { open: 1, industrial: .15, city: .05, bridge: .6, trench: .3 };
export function trenchTop(s) { return inside('trench', s, 80) * TRENCH_Y; }
export function groundY(s, x) {
  if (x < EDGE_R && x > EDGE_L) return 0;
  const d = x > 0 ? x - EDGE_R : EDGE_L - x;
  const far = smooth(12, 130, d), roll = blend(ROLL, s);
  const n = Math.sin(s * .017 + x * .011) * .55 + Math.sin(s * .031 - x * .023 + 2) * .3 + Math.sin(s * .007 + x * .029 + 5) * .4;
  let y = blend(BASE, s) * (.45 + .55 * smooth(0, 7, d)) + roll * (n * 1.7 * far - .35 * smooth(1, 6, d) * smooth(22, 10, d));
  const b = inside('bridge', s, 90); if (b) y += (BRIDGE_Y + n * 1.2 * far - y) * b;
  const t = inside('trench', s, 80); if (t) y += (TRENCH_Y * (1 - .9 * smooth(50, 280, d)) + n * .5 * far - y) * t;
  return y + (-13 - y) * smooth(250, 400, d); // the apron sinks towards the far-ground disc
}

/* ================= procedural tiling textures, baked on the GPU at boot ================= */
const NOISE = /* glsl */`
precision highp float; varying vec2 vUv;
float h1(vec2 p){ vec3 q=fract(vec3(p.xyx)*.1031); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
vec2 h2(vec2 p){ vec3 q=fract(vec3(p.xyx)*vec3(.1031,.1030,.0973)); q+=dot(q,q.yzx+33.33); return fract((q.xx+q.yz)*q.zy); }
float vn(vec2 p,vec2 per,float sd){ vec2 i=floor(p),f=fract(p); f=f*f*f*(f*(f*6.-15.)+10.); vec2 a=mod(i,per)+sd,b=mod(i+1.,per)+sd;
  return mix(mix(h1(a),h1(vec2(b.x,a.y)),f.x),mix(h1(vec2(a.x,b.y)),h1(b),f.x),f.y); }
float fbm(vec2 u,vec2 per,float sd,int o){ float a=.5,s=0.,n=0.; for(int i=0;i<o;i++){ s+=a*vn(u*per,per,sd+float(i)*17.); n+=a; a*=.55; per*=2.; } return s/n; }
vec3 wor(vec2 p,float per,float sd){ vec2 i=floor(p),f=fract(p); float a=9.,b=9.,id=0.; for(int y=-1;y<2;y++)for(int x=-1;x<2;x++){ vec2 g=vec2(x,y),c=mod(i+g,per)+sd,o=g+h2(c)*.86+.07-f; float d=dot(o,o); if(d<a){b=a;a=d;id=h1(c+7.);}else if(d<b)b=d; } return vec3(sqrt(a),sqrt(b),id); }
`;
const GEN = {
  // R,G,A = fbm at three scales, B = sparse blotches
  macro: `void main(){ vec2 u=vUv; float r=fbm(u,vec2(4.),3.,6),g=fbm(u,vec2(9.),41.,5),a=fbm(u,vec2(24.),83.,4);
    float b=smoothstep(.56,.72,fbm(u+.03*(g-.5),vec2(7.),120.,5));
    gl_FragColor=vec4(clamp((vec3(r,g,b)-vec3(.5,.5,0.))*vec3(1.9,1.8,1.)+vec3(.5,.5,0.),0.,1.),clamp((a-.5)*2.+.5,0.,1.)); }`,
  // R tar-snake sealed cracks, G hairline cracks, B oil drips, A stains
  marks: `void main(){ vec2 u=vUv; vec2 w=(vec2(fbm(u,vec2(12.),9.,4),fbm(u,vec2(12.),29.,4))-.5);
    float n=fbm(u+w*.05,vec2(2.,2.),55.,3)-.5, g=length(vec2(dFdx(n),dFdy(n)))*1024.;
    float m=smoothstep(.5,.56,fbm(u,vec2(3.),71.,3)); float th=.0030+.0016*vn(u*60.,vec2(60.),5.);
    float tar=(1.-smoothstep(th*.75,th,abs(n)/max(g,.25)))*m;
    float n2=fbm(u+w*.11,vec2(5.,3.),155.,3)-.5, g2=length(vec2(dFdx(n2),dFdy(n2)))*1024.;
    float hair=(1.-smoothstep(.0006,.0016,abs(n2)/max(g2,.4)))*smoothstep(.45,.6,fbm(u,vec2(6.),171.,3));
    float oil=0.; for(int k=0;k<3;k++){ float pr=17.+float(k)*21.; vec3 c=wor(u*pr,pr,float(k)*31.); float R=.05+.16*c.z*c.z; oil=max(oil,(1.-smoothstep(R*.1,R,c.x+.12*(vn(u*160.,vec2(160.),3.)-.5)))*step(.62,c.z)*(.25+.75*c.z*vn(u*9.,vec2(9.),44.))); }
    float st=smoothstep(.5,.78,fbm(u+w*.12,vec2(5.,4.),201.,5));
    gl_FragColor=vec4(tar,hair,oil,st); }`,
  // detail tiles: R albedo variation, GB normal, A cavity/roughness
  concrete: `float H(vec2 u){ float s=fbm(u,vec2(48.),11.,5)*.8+vn(u*420.,vec2(420.),91.)*.5; vec3 c=wor(u*46.,46.,7.); float pit=(1.-smoothstep(.06,.2,c.x))*step(.62,c.z);
      vec3 c2=wor(u*110.,110.,77.); pit=max(pit,(1.-smoothstep(.1,.25,c2.x))*step(.72,c2.z)*.6); return s-pit*1.0; }
    void main(){ vec2 u=vUv,e=vec2(1./1024.,0.); float h=H(u),x=H(u+e)-H(u-e),y=H(u+e.yx)-H(u-e.yx);
      vec3 c=wor(u*46.,46.,7.); float pit=(1.-smoothstep(.06,.2,c.x))*step(.62,c.z); vec3 s=wor(u*150.,150.,37.);
      float al=.5+(fbm(u,vec2(30.),21.,5)-.5)*.5+(s.z-.5)*.34*(1.-smoothstep(.2,.55,s.x))+(vn(u*500.,vec2(500.),61.)-.5)*.22-pit*.3;
      gl_FragColor=vec4(clamp(al,0.,1.),.5-x*.55,.5-y*.55,clamp(.5+(h-.65)*.6,0.,1.)); }`,
  asphalt: `float H(vec2 u){ vec2 w=vec2(vn(u*90.,vec2(90.),3.),vn(u*90.,vec2(90.),23.))*.006; vec3 a=wor((u+w)*95.,95.,5.),b=wor((u+w)*180.,180.,50.);
      return max((1.-smoothstep(.12,.62,a.x))*(.45+.55*a.z),(1.-smoothstep(.1,.6,b.x))*.5*b.z)+vn(u*460.,vec2(460.),9.)*.16; }
    void main(){ vec2 u=vUv,e=vec2(1./1024.,0.); float h=H(u),x=H(u+e)-H(u-e),y=H(u+e.yx)-H(u-e.yx);
      vec2 w=vec2(vn(u*90.,vec2(90.),3.),vn(u*90.,vec2(90.),23.))*.006; vec3 a=wor((u+w)*95.,95.,5.);
      float al=.34+h*.24+(a.z-.5)*.5*(1.-smoothstep(.3,.6,a.x))+(fbm(u,vec2(20.),21.,4)-.5)*.2+step(.93,a.z)*.25*(1.-smoothstep(.3,.5,a.x));
      gl_FragColor=vec4(clamp(al,0.,1.),.5-x*.42,.5-y*.42,clamp(h,0.,1.)); }`,
};
function bake(renderer) {
  const cam = new THREE.Camera(), sc = new THREE.Scene(), geo = new THREE.BufferGeometry(), out = {}, maxA = renderer.capabilities.getMaxAnisotropy();
  geo.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
  const mesh = new THREE.Mesh(geo); mesh.frustumCulled = false; sc.add(mesh); const prev = renderer.getRenderTarget();
  for (const k in GEN) {
    const sz = k === 'macro' ? 512 : 1024;
    const rt = new THREE.WebGLRenderTarget(sz, sz, { depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, anisotropy: k === 'macro' ? Math.min(4, maxA) : Math.min(12, maxA) });
    mesh.material = new THREE.ShaderMaterial({ vertexShader: 'varying vec2 vUv; void main(){ vUv=position.xy*.5+.5; gl_Position=vec4(position.xy,0.,1.); }', fragmentShader: NOISE + GEN[k], depthTest: false, depthWrite: false, toneMapped: false });
    renderer.setRenderTarget(rt); renderer.render(sc, cam); mesh.material.dispose(); out[k] = rt.texture;
  }
  renderer.setRenderTarget(prev); geo.dispose(); return out;
}

/* ================= materials ================= */
const COMMON = /* glsl */`
uniform sampler2D tMacro,tMarks,tConc,tAsph; uniform vec3 uTint; uniform float uDusk;
float rh1(vec2 p){ vec3 q=fract(vec3(p.xyx)*.1031); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
vec2 rh2(vec2 p){ vec3 q=fract(vec3(p.xyx)*vec3(.1031,.1030,.0973)); q+=dot(q,q.yzx+33.33); return fract((q.xx+q.yz)*q.zy); }
// box-filtered coverage of [a,b], and of a periodic pulse [0,L) with period p: stay stable at any distance
float cov(float x,float a,float b,float w){ return clamp((x-a)/w+.5,0.,1.)-clamp((x-b)/w+.5,0.,1.); }
float pulse(float t,float p,float L,float w){ w=max(w,1e-4); float a=t-.5*w,b=t+.5*w; return clamp(((floor(b/p)*L+min(mod(b,p),L))-(floor(a/p)*L+min(mod(a,p),L)))/w,0.,1.); }
`;
const ROAD_FRAG = /* glsl */`
float rRough=.85, rMetal=0.; vec2 rN=vec2(0.);
{
  float x=vR.x, s=vR.y, asph=vR.z, brg=vR.w;
  vec2 P=vec2(x,s), dX=dFdx(P), dY=dFdy(P); float fx=max(abs(dX.x)+abs(dY.x),1e-4), fs=max(abs(dX.y)+abs(dY.y),1e-4), fw=max(fx,fs);
  bool ours=x>-10.1; float lx=ours?x+7.4:x+27.55; float li=floor(lx/3.7); bool inLane=lx>0.&&lx<14.8; li=clamp(li,-1.,4.);
  float lc=inLane?lx-li*3.7-1.85:9.; vec2 lid=vec2(li+(ours?20.:0.),0.);
  vec4 m1=texture2D(tMacro,P/vec2(19.,27.)), m2=texture2D(tMacro,vec2(x*.17+s*.021,s*.13-x*.02)), m3=texture2D(tMacro,vec2(x*.55,s*.017)), m4=texture2D(tMacro,vec2(x*.071,s*.0061)+.37);
  float wob=(m2.a-.5);
  /* wheel tracks & oil streak */
  float aw=abs(lc+(m4.g-.5)*.35), track=exp(-pow((aw-.86)/.30,2.))*(.65+.6*m3.r), oilS=exp(-pow(aw/.30,2.))*(.35+.9*m3.g)*(.5+m4.r);
  float shoulder=inLane?0.:1.;
  vec3 col; vec4 det;
  vec2 slab=vec2(floor(s/5.),li+(ours?20.:0.)); float sh=rh1(slab), sh2=rh1(slab+91.);
  if(asph<.5){
    /* ---- tined concrete ---- */
    vec2 o=rh2(slab+3.); vec2 uv=P/1.25+o*7.; det=textureGrad(tConc,uv,dX/1.25,dY/1.25);
    vec3 a=vec3(.282,.264,.240), b=vec3(.234,.220,.201), tan_=vec3(.300,.270,.226);
    col=mix(b,a,clamp(m1.r*.75+m2.g*.35,0.,1.)); col=mix(col,tan_,clamp(m1.g*.7-.1,0.,1.)*.55+shoulder*.35);
    col*=1.+(sh-.5)*.15*(1.-.5*brg); col=mix(col,col*vec3(1.03,1.,.95),sh2);
    col*=.86+.28*m3.g; col*=.90+.20*m2.a;
    col*=1.+(det.r-.5)*.75; rN+=(det.gb-.5)*1.7; rRough=.90-.12*(det.a-.5);
    /* polished, rubber-darkened tracks */
    col*=1.-.17*track; col=mix(col,col*vec3(.62,.60,.58),oilS*.42); rRough-=.13*track+.10*oilS;
    /* longitudinal tining 19 mm */
    float tj=x+(m2.r-.5)*.03; float tk=(.35+.9*m2.g)*(.75+.5*sh2); float tn=pulse(tj+1.,.019,.0045,fx), tf=1.-smoothstep(.006,.02,fx);
    col*=1.-(tn-.23)*.12*tk*tf*(1.-.6*track)*(1.-shoulder*.5); rN.x+=tf*.06*tk*(cos((tj+1.)*330.7)); 
    /* transverse + longitudinal joints, spalled edges */
    float js=mod(s+(sh2-.5)*0.+2.5,5.)-2.5+wob*.018, jw=.006+.006*sh; float j=cov(js,-jw,jw,fs); float spall=cov(js,-.05,.05,fs+.02)*smoothstep(.55,.75,m2.a);
    float jx=(inLane?min(abs(lc+1.85),abs(1.85-lc)):min(abs(lx),abs(lx-14.8)))-.0; float jl=cov(jx-.13,-.006,.006,fx);
    col=mix(col,vec3(.055,.05,.045),clamp(j*.85+jl*.6,0.,1.)); col*=1.-.28*spall-.10*cov(js,-.16,.16,fs+.12);
    /* cracks: only some slabs, each slab shows a different piece of the crack sheet */
    vec2 cu=P/vec2(9.,9.)+o; vec4 mk=textureGrad(tMarks,cu,dX/9.,dY/9.);
    float hs=step(.55,rh1(slab+17.)); col*=1.-.55*mk.g*hs; col=mix(col,vec3(.045,.043,.04),mk.r*step(.80,rh1(slab+31.))*.9);
    col*=1.-.36*mk.b*(.12+.88*exp(-aw*aw*2.5)); col*=1.-.13*mk.a;
    /* repaired slab / patch */
    if(rh1(slab+57.)>.955){ float q=cov(js*sign(js+.0001),0.,1.1+sh,fs+.01)*step(0.,1.7-abs(lc)); col=mix(col,vec3(.40,.375,.34)*(.8+.4*det.r)*(.9+.2*m2.g),q*.75); }
    /* bridge: pour bands + armoured expansion joint every 100 m */
    if(brg>.5){ float bj=abs(mod(s+50.,100.)-50.)+wob*.01; float band=cov(bj,-.5,.62,fs+.01); col=mix(col,vec3(.45,.415,.36)*(.82+.36*det.r)*(.85+.3*m2.g),band*.85);
      float st=cov(bj,-.5,.13,fs); col=mix(col,vec3(.10,.095,.09),st); rMetal=.6*st; rRough=mix(rRough,.5,st); col=mix(col,vec3(.012),cov(bj,-.5,.03+.016*step(.5,fract(x*8.)),fs));
      float bm=abs(mod(s+12.5,25.)-12.5); col*=1.-.32*cov(bm,-.5,.018,fs)-.07*cov(bm,-.5,.35,fs+.1); }
  } else {
    /* ---- asphalt ---- */
    vec2 uv=P/1.0+vec2(m1.r,m1.g)*.02; det=texture2D(tAsph,uv);
    col=mix(vec3(.098,.094,.089),vec3(.158,.150,.138),clamp(m1.r*.7+m2.g*.4-.05,0.,1.)); col*=.80+.4*m3.g; col*=.88+.24*m2.a; col=mix(col,vec3(.17,.155,.13),shoulder*.45);
    float strip=rh1(vec2(floor(s/200.),lid.x)); col*=.90+.2*strip;
    col*=.52+1.05*det.r; rN+=(det.gb-.5)*1.9; rRough=.88-.12*det.a;
    col*=1.-.10*track; rN*=1.-.35*track; rRough-=.16*track+.10*oilS; col=mix(col,col*.66,oilS*.55);
    vec4 mk=texture2D(tMarks,P/13.+vec2(0.,m4.r*.02)); 
    float tar=mk.r; col=mix(col,vec3(.022,.021,.022),tar*.92); rRough=mix(rRough,.42,tar*.8); rN*=1.-.8*tar;
    col*=1.-.4*mk.g; col*=1.-.45*mk.b*(.35+.65*exp(-aw*aw*2.)); col*=1.-.15*mk.a;
    float jx=inLane?min(abs(lc+1.85),abs(1.85-lc)):9.; float seam=cov(jx-.16+wob*.03,-.022,.022,fx); col=mix(col,vec3(.028),seam*.65*step(.35,rh1(vec2(floor(s/40.),lid.x+5.)))); 
    /* saw-cut patches with tar border */
    vec2 pc=vec2(floor(s/40.),lid.x); if(inLane&&rh1(pc+9.)>.70){ float c=(rh1(pc+2.)*.5+.25)*40., hl=1.+3.5*rh1(pc+4.), ds=abs(mod(s,40.)-c)-hl, dx=abs(lc)-1.45; float d=max(ds,dx);
      float q=1.-clamp(d/fw+.5,0.,1.); col=mix(col,vec3(.085,.083,.082)*(.55+1.*det.r)*(.9+.3*m2.g),q*.8); col=mix(col,vec3(.024),cov(d,-.03,.03,fw)*.85); }
  }
  /* skid marks: twin tyre arcs, some lanes, every 50 m cell */
  { vec2 c=vec2(floor(s/50.),lid.x+40.); float h=rh1(c); if(inLane&&h>.62){ float t=mod(s,50.)-4.-12.*rh1(c+3.), L=14.+18.*rh1(c+5.); if(t>0.&&t<L){ float dr=lc-(rh1(c+7.)-.5)*.7-(rh1(c+8.)-.5)*3.*t*t/900.; float e=smoothstep(0.,3.,t)*smoothstep(L,L-5.,t);
      float rb=texture2D(tMacro,vec2(dr*2.6,s*.006+h)).a; e*=smoothstep(.25,.6,m3.a*.6+rb*.55); float k=cov(abs(dr)-.76,-.09,.09,fx+.07)*e*(.4+.6*rh1(c+11.)); if(h>.86) k=cov(dr,-.05,.05,fx+.07)*e*.8; col*=1.-.50*k; rRough-=.12*k; } } }
  /* rumble strips */
  { float r1=cov(x,7.85,8.25,fx)+cov(x,-8.2,-7.8,fx)+cov(x,-28.6,-28.2,fx)+cov(x,-12.2,-11.8,fx); float g=pulse(s,.3,.16,fs); col*=1.-r1*(.08+.24*g); if(r1>.01) rN.y+=r1*sin(mod(s,.3)*20.94)*.35*(1.-smoothstep(.04,.12,fs)); }
  /* gutter grime and drains */
  { float g=smoothstep(9.0,10.7,x)+smoothstep(-8.7,-9.8,x)*step(-10.1,x)+smoothstep(-11.6,-10.4,x)*step(x,-10.1)+smoothstep(-28.4,-29.4,x); col=mix(col,vec3(.115,.095,.07)*(.7+.7*m2.g),clamp(g*(.22+.75*m2.r),0.,.7)); rRough=mix(rRough,.95,g*.6);
    float dv=mod(s,25.)-12.5; float bx=cov(x,10.18,10.72,fx)*cov(dv,-.5,.5,fs); if(bx>0.){ float bars=pulse(dv+1.,.075,.035,fs); col=mix(col,mix(vec3(.085,.08,.075),vec3(.006),bars),bx); rRough=mix(rRough,.6,bx);} col*=1.-.25*cov(x,10.05,10.8,fx+.1)*cov(dv,-.8,.8,fs+.3)*(1.-bx); }
  /* ---- paint ---- */
  { float wx=x+(m2.a-.5)*.010; float wear=smoothstep(.30,.62,m2.g*.45+det.r*.32+m1.a*.35), wearE=mix(1.,wear,.62);
    float yel=cov(wx,-7.49,-7.31,fx)+cov(wx,-12.74,-12.56,fx);
    float edge=cov(wx,7.31,7.49,fx)+cov(wx,-27.74,-27.56,fx);
    float ln=0.; ln+=cov(wx,-3.775,-3.625,fx)+cov(wx,-.075,.075,fx)+cov(wx,3.625,3.775,fx)+cov(wx,-16.525,-16.375,fx)+cov(wx,-20.225,-20.075,fx)+cov(wx,-23.925,-23.775,fx);
    float fuzz=(m2.a-.5)*.05; float da=pulse(s+fuzz,12.,3.05,fs), blk=pulse(s+fuzz-3.05,12.,3.05,fs);
    float dn=ours?blk:pulse(s+fuzz+3.05,12.,3.05,fs);
    if(asph<.5) col=mix(col,vec3(.040,.038,.036)*(.7+.6*det.r),ln*dn*mix(.42,.80,uDusk)*mix(1.,wear,.5));
    float w=clamp((edge+ln*da)*wearE,0.,1.), y=clamp(yel*wearE,0.,1.); float pr=.86+.28*det.r;
    vec3 white=vec3(.66,.655,.63)*pr*(.84+.25*m1.r), yell=vec3(.62,.335,.030)*pr*(.82+.3*m1.r);
    white*=1.-.25*cov(lc,-1.8,1.8,.3)*0.; col=mix(col,white,w); col=mix(col,yell,y); rRough=mix(rRough,.62,max(w,y)*.8); rN*=1.-.45*max(w,y);
  }
  /* loose grit on the shoulders */
  { float g=smoothstep(.60,.80,texture2D(tMacro,P*.9).a)*smoothstep(.45,.75,m2.r)*shoulder*(1.-smoothstep(.02,.08,fw)); col=mix(col,col*mix(.55,1.45,step(.5,rh1(floor(P*60.)))),g*.7); }
  float tnl=0.;
#ifdef TUN_DECL
  if(uTunP.x>.5) tnl=smoothstep(0.,14.,tunIn(tunPos(-vViewPosition)));
#endif
  diffuseColor.rgb=col*mix(uTint,vec3(1.),tnl); rRough=clamp(rRough-uDusk*.13*(1.-tnl)-tnl*(.36-.10*m2.g+.10*m1.r),.25,1.); rN*=1.-.45*tnl;
}
`;
const EDGE_FRAG = /* glsl */`
float rRough=.88, rMetal=0.; vec2 rN=vec2(0.); vec3 rEm=vec3(0.);
{
  float u=vE.x, v=vE.y, kind=floor(vE.z+.5), rnd=vE.w; float fu=max(fwidth(u),1e-4), fv=max(fwidth(v),1e-4); vec3 col;
  if(kind<1.5){
    vec4 a=texture2D(tMacro,vec2(u/11.+rnd,v/7.)), b=texture2D(tMacro,vec2(u*.42,v*.055+rnd)), c=texture2D(tMacro,vec2(u*.045,v*1.7+rnd)), d=texture2D(tConc,vec2(u,v)/1.4);
    float panel=rh1(vec2(floor(u/6.),rnd*37.));
    col=mix(vec3(.335,.292,.232),vec3(.43,.385,.315),clamp(a.r*.8+a.g*.3,0.,1.)); col*=.92+.16*panel; col*=1.+(d.r-.5)*.8; rN=(d.gb-.5)*1.5;
    float bug=smoothstep(.66,.8,a.a); col*=1.-.12*bug;
    if(kind<.5){
      float seam=cov(mod(u+3.,6.)-3.,-.011,.011,fu); col*=1.-.75*seam*step(.02,v); col*=1.-.10*cov(mod(u+3.,6.)-3.,-.12,.12,fu+.1);
      float wet=smoothstep(.50,.80,b.r); col*=1.-.40*wet*smoothstep(.1,.9,v)*(.4+.6*a.g);
      col=mix(col,col*vec3(.40,.37,.34),smoothstep(.42,.0,v)*(.35+.55*b.g)); 
      float sc=smoothstep(.62,.92,c.r)*cov(v,.22,.60,.2)*smoothstep(.45,.75,a.g); col*=1.-.55*sc;
      col=mix(col,vec3(.46,.43,.37),smoothstep(.62,.72,c.g)*cov(v,.45,.85,.1)*.35);
    } else {
      /* form-liner retaining wall: horizontal ribs, 6 x 1.5 m panels, weathering from the coping */
      col=mix(col,vec3(.40,.385,.355),.55); col*=.80+.32*a.r; float rb=pulse(v,.5,.03,fv)*.6, pj=cov(mod(v+.75,1.5)-.75,-.02,.02,fv), off=3.*mod(floor((v+.75)/1.5),2.); float vj=cov(mod(u+off+3.,6.)-3.,-.024,.024,fu); col*=1.-.12*cov(mod(u+off+3.,6.)-3.,-.25,.25,fu+.2);
      col*=1.-.30*rb; col*=1.-.62*max(pj,vj); col*=.90+.2*rh1(vec2(floor((u+off)/6.),floor((v+.75)/1.5)+rnd*9.))*1.2; rN.y+=.3*(pulse(v+.05,.5,.05,fv)-pulse(v-.03,.5,.05,fv));
      float top=rnd>9.?1.:0.; col*=1.-.30*smoothstep(.45,.95,b.r)*(.3+.7*a.r)*smoothstep(1.,5.,v); col=mix(col,col*vec3(.55,.50,.44),smoothstep(2.0,.9,v)*(.3+.5*b.g));
    }
    /* sub-pixel sunlit top edges would crawl: fade them towards the face tone */
    if(dot(normal0(),(viewMatrix*vec4(0.,1.,0.,0.)).xyz)>.9) col*=1.-.65*smoothstep(.03,.14,fv);
    rRough=.90;
  } else if(kind<2.5){ /* galvanised steel */
    vec4 a=texture2D(tMacro,vec2(u*.9,v*2.+rnd)), b=texture2D(tMacro,vec2(u*.05,v*.8)); col=vec3(.50,.51,.52)*(.72+.45*a.a)*(.85+.3*b.r); float rust=smoothstep(.66,.86,b.g*.7+a.r*.4); col=mix(col,vec3(.24,.12,.055),rust*.55); rMetal=.75*(1.-rust); rRough=.50+.2*a.g;
    float lap=cov(mod(u,4.)-2.,-.015,.015,fu); col*=1.-.6*lap; float bolt=1.-smoothstep(.016,.03,length(vec2(mod(u,4.)-2.12,mod(v,.12)-.06))); col*=1.-.4*bolt*(1.-smoothstep(.01,.04,fu));
  } else if(kind<3.5){ /* white painted steel rail */
    vec4 a=texture2D(tMacro,vec2(u*.35,v*1.3+rnd)); col=vec3(.86,.855,.83)*(.86+.2*a.r); float ch=smoothstep(.70,.80,a.a*.6+a.g*.5); col=mix(col,vec3(.24,.15,.10),ch*.55); col*=1.-.55*cov(mod(u,5.)-2.5,-.008,.008,fu); rRough=.42+.3*ch;
  } else if(kind<6.5){ /* 4 white, 5 amber, 6 red retroreflectors: light up from our headlight */
    vec3 c=kind<4.5?vec3(.80,.82,.85):kind<5.5?vec3(.85,.42,.04):vec3(.7,.05,.03); col=c*.8; rRough=.28; float dd=length(vViewPosition); float f=max(0.,dot(normal0(),normalize(vViewPosition+1e-5)));
    float tnl=0.;
#ifdef TUN_DECL
    if(uTunP.x>.5) tnl=step(0.,tunIn(tunPos(-vViewPosition)));
#endif
    rEm=c*(.05+max(uDusk,tnl)*1.9/(1.+dd*dd*.0011))*smoothstep(.0,.35,f);
  } else if(kind<7.5){ col=vec3(.022)*(1.+rnd); rRough=.7; } /* rubber */
  else { col=mix(vec3(.30,.26,.20),vec3(.16,.14,.12),rnd); rRough=.95; } /* stones */
  diffuseColor.rgb=col*uTint; rRough=clamp(rRough-uDusk*.06,.2,1.);
}
`;
const GROUND_FRAG = /* glsl */`
float rRough=.96, rMetal=0.; vec2 rN=vec2(0.);
{
  float x=vG.x, s=vG.y, wild=vG.z, below=vG.w; vec2 P=vec2(x,s); float fw=max(fwidth(x),1e-3)+fwidth(s); float d=x>0.?x-11.3:-30.-x;
  vec4 a=texture2D(tMacro,P/61.), b=texture2D(tMacro,P/17.3+.2), c=texture2D(tMacro,P/3.1), e=texture2D(tMacro,P/311.+.6), f=texture2D(tMacro,P/.83);
  vec3 dry=mix(vec3(.235,.185,.090),vec3(.36,.295,.165),clamp(b.r*.6+c.g*.45,0.,1.)), grn=mix(vec3(.088,.090,.042),vec3(.160,.150,.075),c.g), dirt=mix(vec3(.24,.175,.115),vec3(.33,.265,.19),b.g);
  vec3 g=mix(dry,grn,smoothstep(.44,.72,a.r*.6+e.g*.35+b.a*.15)); g=mix(g,dirt,smoothstep(.60,.78,b.r*.5+a.g*.5)); float tuft=(c.a-.5)*.75+(f.a-.5)*.65*(1.-smoothstep(.05,.4,fw)); g*=1.+tuft; rN=(vec2(c.a,f.a)-.5)*.9; g*=.8+.4*b.a;
  /* urban blocks: 80 m lots divided by streets */
  vec2 q=vec2((d-14.)/66.,s/80.), id=floor(q), t=fract(q)*vec2(66.,80.); float h=rh1(id+(x>0.?3.:71.)), h3=rh1(id+13.); vec2 ed=min(t,vec2(66.,80.)-t); float ee=min(ed.x,ed.y);
  vec3 lot; vec3 asf=vec3(.095,.092,.088)*(.75+.5*b.r)*(.9+.2*c.a); vec3 cnc=vec3(.33,.30,.255)*(.8+.35*b.g)*(.9+.2*c.a);
  if(h<.38){ lot=asf; float bay=cov(mod(t.x,18.),6.5,12.,fwidth(x)+.01)*0.+pulse(t.y,2.8,.11,fwidth(s)+.01)*cov(abs(mod(t.x,18.)-9.),4.,9.,fwidth(x)+.01)*step(8.,t.x)*step(t.x,60.); lot=mix(lot,vec3(.5),bay*.5); lot*=1.-.35*smoothstep(.5,.8,b.a)*b.b; }
  else if(h<.60) lot=cnc*(1.-.4*max(pulse(t.x,6.,.05,fwidth(x)+.01),pulse(t.y,6.,.05,fwidth(s)+.01))); else if(h<.8) lot=dirt*(.8+.4*c.g); else lot=mix(g,dirt,.25);
  float st=1.-smoothstep(4.4,4.6+fw,ee), walk=(1.-smoothstep(6.3,6.5+fw,ee)); lot=mix(lot,cnc*1.05,walk); lot=mix(lot,asf*.95,st); if(st>.5) lot=mix(lot,vec3(.45,.33,.08),(1.-smoothstep(.12,.14+fw,ee))*min(1.,.25/fw)*.7);
  vec3 verge=mix(g,dirt,.35); lot=mix(verge,lot,smoothstep(11.,14.,d));
  vec3 col=mix(lot,g,smoothstep(.35,.65,wild+(b.r-.5)*.3)); col=mix(col,dirt*.8,smoothstep(1.6,.1,d+(c.g-.5)*1.2)*.75);
  diffuseColor.rgb=col*mix(vec3(1.),uTint,.8);
}
`;
function extend(mat, U, attr, frag, key = '') {
  mat.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, U); const v = attr === 'aR' ? 'vR' : attr === 'aE' ? 'vE' : 'vG';
    sh.vertexShader = sh.vertexShader.replace('#include <common>', `#include <common>\nattribute vec4 ${attr}; varying vec4 ${v}; attribute vec3 aT; varying vec3 vT;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n ${v}=${attr}; vT=normalize(normalMatrix*aT);`);
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec4 ${v}; varying vec3 vT;\n${COMMON}`)
      .replace('void main() {', 'vec3 normal0(){ return normalize(vNormal); }\nvoid main() {')
      .replace('#include <map_fragment>', frag)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor=rRough;')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor=rMetal;')
      // aT = across/along direction of the first uv axis; the second axis is completed from the normal
      .replace('#include <normal_fragment_maps>', `{ vec3 T=vT-normal*dot(vT,normal); float tl=dot(T,T); if(tl>1e-4){ T*=inversesqrt(tl); vec3 B=cross(normal,T); normal=normalize(normal+T*rN.x+B*rN.y); } }`)
      .replace('#include <emissivemap_fragment>', attr === 'aE' ? 'totalEmissiveRadiance+=rEm;' : '');
    if (attr === 'aR') sh.fragmentShader = sh.fragmentShader.replace('#include <dithering_fragment>', '#include <dithering_fragment>\n gl_FragColor.a=.97;'); // tells post.js "this is the road deck": it gets screen-space reflections
  };
  mat.customProgramCacheKey = () => 'road-' + attr + key; return mat;
}

/* ================= chunk geometry ================= */
const LEN = 100, SEG = 50, STEP = 2, SLOTS = 12, BACK = 60, MOD = 2400;
class Buf { // fixed-size pooled geometry: rebuilt in place, never reallocated
  constructor(nv, ni, attr, mat) {
    this.nv = nv; const g = this.g = new THREE.BufferGeometry();
    this.p = new Float32Array(nv * 3); this.n = new Float32Array(nv * 3); this.a = new Float32Array(nv * 4); this.t = new Float32Array(nv * 3); this.i = new Uint16Array(ni);
    g.setAttribute('position', new THREE.BufferAttribute(this.p, 3)); g.setAttribute('normal', new THREE.BufferAttribute(this.n, 3)); g.setAttribute(attr, new THREE.BufferAttribute(this.a, 4)); g.setAttribute('aT', new THREE.BufferAttribute(this.t, 3)); g.setIndex(new THREE.BufferAttribute(this.i, 1));
    g.boundingSphere = new THREE.Sphere(); this.mesh = new THREE.Mesh(g, mat); this.mesh.receiveShadow = true; this.mesh.matrixAutoUpdate = false; this.begin();
  }
  begin() { this.v = 0; this.c = 0; }
  tri(a, b, c) { this.i[this.c++] = a; this.i[this.c++] = b; this.i[this.c++] = c; }
  end(origin, radius) {
    const g = this.g; for (const k in g.attributes) g.attributes[k].needsUpdate = true; g.index.needsUpdate = true; g.setDrawRange(0, this.c);
    g.boundingSphere.center.set(0, 0, 0); g.boundingSphere.radius = radius; this.mesh.position.copy(origin); this.mesh.updateMatrix(); this.mesh.updateMatrixWorld(true); this.mesh.visible = true;
  }
}
const F = { x: new Float64Array(SEG + 1), y: new Float64Array(SEG + 1), z: new Float64Array(SEG + 1), c: new Float64Array(SEG + 1), s: new Float64Array(SEG + 1), g: new Float64Array(SEG + 1) };
const org = new THREE.Vector3(), tmp = new THREE.Vector3();
let S0 = 0, SM = 0;
function frames(i) {
  S0 = i * LEN; SM = ((S0 % MOD) + MOD) % MOD; path.pos(S0 + LEN / 2, 0, 0, org);
  for (let k = 0; k <= SEG; k++) { const s = S0 + k * STEP; path.pos(s, 0, 0, tmp); const h = path.heading(s); F.x[k] = tmp.x - org.x; F.y[k] = tmp.y - org.y; F.z[k] = tmp.z - org.z; F.c[k] = Math.cos(h); F.s[k] = Math.sin(h); F.g[k] = s > 0 ? path.grade(s) : 0; }
}
// vertex at local station t (0..100 m), lateral x, height y; normal in road axes (right, up, forward); tangent = forward or right
function vert(b, t, x, y, nx, ny, nf, a0, a1, a2, a3, alongT) {
  const f = Math.min(SEG - 1e-6, Math.max(0, t / STEP)), k = f | 0, w = f - k, w1 = 1 - w, c = F.c[k] * w1 + F.c[k + 1] * w, s = F.s[k] * w1 + F.s[k + 1] * w, g = F.g[k] * w1 + F.g[k + 1] * w, v = b.v++, j = v * 3, q = v * 4;
  const over = t - f * STEP; // stations slightly outside the chunk (end blocks)
  b.p[j] = F.x[k] * w1 + F.x[k + 1] * w + c * x + s * over; b.p[j + 1] = F.y[k] * w1 + F.y[k + 1] * w + y + g * over; b.p[j + 2] = F.z[k] * w1 + F.z[k + 1] * w + s * x - c * over;
  const nfy = nf - ny * g, l = 1 / Math.hypot(nx, ny + nf * g, nfy); b.n[j] = (c * nx + s * nfy) * l; b.n[j + 1] = (ny + nf * g) * l; b.n[j + 2] = (s * nx - c * nfy) * l;
  if (alongT) { b.t[j] = s; b.t[j + 1] = g; b.t[j + 2] = -c; } else { b.t[j] = c; b.t[j + 1] = 0; b.t[j + 2] = s; }
  b.a[q] = a0; b.a[q + 1] = a1; b.a[q + 2] = a2; b.a[q + 3] = a3; return v;
}
const Yat = (y, k) => (typeof y === 'number' ? y : y[k]);
// extrude an open profile [[d outward, y], ...] along the chunk. o = lateral origin, sg = outward direction
function sweep(b, o, sg, pts, kind, rnd, k0 = 0, k1 = SEG) {
  for (let j = 0; j < pts.length - 1; j++) {
    const [d0, y0] = pts[j], [d1, y1] = pts[j + 1]; let base = b.v;
    for (let k = k0; k <= k1; k++) {
      const ya = Yat(y0, k), yb = Yat(y1, k), dd = d1 - d0, dy = yb - ya, l = Math.hypot(dd, dy) || 1, nx = -dy / l * sg, ny = dd / l, u = SM + k * STEP;
      vert(b, k * STEP, o + sg * d0, ya, nx, ny, 0, u, Math.abs(dy) < .02 ? ya + d0 : ya, kind, rnd, true); vert(b, k * STEP, o + sg * d1, yb, nx, ny, 0, u, Math.abs(dy) < .02 ? ya + d1 : yb, kind, rnd, true);
    }
    for (let k = 0; k < k1 - k0; k++) { const a = base + k * 2, B = a + 1, c = a + 2, d = a + 3; if (sg > 0) { b.tri(a, B, c); b.tri(B, d, c); } else { b.tri(a, c, B); b.tri(B, c, d); } }
  }
}
const N7 = 7;
function tube(b, x, y, r, kind, rnd) {
  const base = b.v; for (let k = 0; k <= SEG; k++) for (let i = 0; i < N7; i++) { const a = i / N7 * Math.PI * 2, c = Math.cos(a), s = Math.sin(a); vert(b, k * STEP, x + c * r, y + s * r, c, s, 0, SM + k * STEP, i / N7, kind, rnd, true); }
  for (let k = 0; k < SEG; k++) for (let i = 0; i < N7; i++) { const i1 = (i + 1) % N7, a = base + k * N7 + i, B = base + k * N7 + i1, c = a + N7, d = B + N7; b.tri(a, B, c); b.tri(B, d, c); }
}
// box (no bottom): centre station t, lateral x, base y; ts/xs shrink the top (tapered)
function box(b, t, x, y, lt, lx, h, kind, rnd, taper = 1, yaw = 0) {
  const cy = Math.cos(yaw), sy = Math.sin(yaw), ht = lt / 2, hx = lx / 2;
  const P = (dt, dx, up, nx, ny, nf, u) => { const q = up ? taper : 1, X = dx * hx * q, T = dt * ht * q; vert(b, t + T * cy - X * sy, x + X * cy + T * sy, y + (up ? h : 0), nx * cy + nf * sy, ny, nf * cy - nx * sy, SM + t + dt * ht + u, y + (up ? h : 0), kind, rnd, !nf); };
  const f = () => { const v = b.v - 4; b.tri(v, v + 1, v + 2); b.tri(v, v + 2, v + 3); };
  const sl = (1 - taper) * hx / h, sf = (1 - taper) * ht / h;
  P(-1, -1, 0, 0, sf, -1, -hx); P(-1, 1, 0, 0, sf, -1, hx); P(-1, 1, 1, 0, sf, -1, hx); P(-1, -1, 1, 0, sf, -1, -hx); f(); // facing the rider
  P(1, 1, 0, 0, sf, 1, hx); P(1, -1, 0, 0, sf, 1, -hx); P(1, -1, 1, 0, sf, 1, -hx); P(1, 1, 1, 0, sf, 1, hx); f();
  P(1, -1, 0, -1, sl, 0, 0); P(-1, -1, 0, -1, sl, 0, 0); P(-1, -1, 1, -1, sl, 0, 0); P(1, -1, 1, -1, sl, 0, 0); f();
  P(-1, 1, 0, 1, sl, 0, 0); P(1, 1, 0, 1, sl, 0, 0); P(1, 1, 1, 1, sl, 0, 0); P(-1, 1, 1, 1, sl, 0, 0); f();
  P(-1, -1, 1, 0, 1, 0, 0); P(-1, 1, 1, 0, 1, 0, 0); P(1, 1, 1, 0, 1, 0, 0); P(1, -1, 1, 0, 1, 0, 0); f();
}
const MEDIAN = [[0, 0], [0, .08], [.15, .34], [.21, .95], [.39, .95], [.45, .34], [.6, .08], [.6, 0]];
const roadX = [EDGE_L, -20, -10.1, -10.1, 0, EDGE_R];
function buildRoad(b, i) {
  b.begin(); const zn = zone(S0 + 50), asph = zn === 'trench' || zn === 'industrial' ? 1 : 0, br = zn === 'bridge' ? 1 : 0, n = roadX.length;
  for (let k = 0; k <= SEG; k++) for (const x of roadX) vert(b, k * STEP, x, 0, 0, 1, 0, x, SM + k * STEP, asph, br, false);
  for (let k = 0; k < SEG; k++) for (let j = 0; j < n - 1; j++) { if (j === 2) continue; const a = k * n + j, c = a + n; b.tri(a, a + 1, c); b.tri(a + 1, c + 1, c); }
  b.end(org, 62);
}
const fas = [new Float32Array(SEG + 1), new Float32Array(SEG + 1)], top1 = new Float32Array(SEG + 1), top2 = new Float32Array(SEG + 1);
function buildEdges(b, i) {
  b.begin(); const zn = zone(S0 + 50), ar = path.area(S0 + 50), water = ar === 'coast' || ar === 'causeway', r = rng(i * 7 + 101), last = zone(S0 + LEN + 1) !== zn, first = S0 >= LEN && zone(S0 - 1) !== zn;
  const tn = path.tunnels(Math.max(0, S0), S0 + LEN)[0], tk0 = tn ? Math.max(0, Math.round((tn.a - 2 - S0) / STEP)) : 0, tk1 = tn ? Math.min(SEG, Math.round((tn.b + 2 - S0) / STEP)) : 0;
  sweep(b, ROAD.LEFT_WALL, -1, MEDIAN, 0, .13);
  for (const sg of [1, -1]) {
    const o = sg > 0 ? ROAD.RIGHT_WALL : ROAD.OPP_EDGE, fy = fas[sg > 0 ? 0 : 1], sd = sg > 0 ? .4 : .7, X = d => o + sg * d;
    for (let k = 0; k <= SEG; k++) { const s = S0 + k * STEP; fy[k] = zn === 'trench' ? Math.min(-.3, groundY(s, X(.52)) - .6) : Math.max(-2.2, groundY(s, X(.52)) - .6); }
    const sea = water || (ar === 'ocean' && sg > 0);
    if (sea) { // roads above the water: a low kerb and slim cable rails, so the view stays open
      sweep(b, o, sg, [[0, 0], [.02, .15], [.05, .19], [.40, .19], [.43, .15], [.5, 0], [.5, fy]], 0, sd);
      for (const y of [.40, .58, .76]) tube(b, X(.22), y, .014, 3, .5); tube(b, X(.22), .95, .034, 3, .7);
      for (let t = 2; t < LEN; t += 4) box(b, t, X(.24), .19, .05, .07, .77, 3, .3, .85);
    } else if (zn === 'bridge') {
      sweep(b, o, sg, [[0, 0], [.02, .52], [.05, .56], [.36, .56], [.39, .52], [.5, 0], [.5, fy]], 0, sd);
      tube(b, X(.13), .80, .055, 3, .2); tube(b, X(.13), 1.12, .062, 3, .6);
      for (let t = 1.25; t < LEN; t += 2.5) { box(b, t, X(.24), .56, .07, .11, .62, 3, .3, .85); }
    } else if (zn === 'city') sweep(b, o, sg, [[0, 0], [0, .08], [.13, .33], [.18, .98], [.14, 1.0], [.14, 1.14], [.48, 1.14], [.5, 0], [.5, fy]], 0, sd);
    else if (zn === 'industrial') sweep(b, o, sg, [[0, 0], [0, .08], [.15, .33], [.21, .88], [.39, .88], [.5, .1], [.5, fy]], 0, sd);
    else if (zn === 'trench') {
      for (let k = 0; k <= SEG; k++) { const h = trenchTop(S0 + k * STEP); top1[k] = Math.max(.92, h + .08); top2[k] = Math.max(.98, h + .5); }
      const open = (k0, k1) => {
        if (k1 <= k0) return; sweep(b, o, sg, [[0, 0], [0, .08], [.15, .33], [.21, .90], [.45, .90]], 0, sd, k0, k1); sweep(b, o, sg, [[.45, .9], [.45, top1]], 1, sd, k0, k1);
        sweep(b, o, sg, [[.45, top1], [.36, top1], [.36, top2], [.85, top2], [.85, top1]], 0, sd + .1, k0, k1);
      };
      if (!tn || (tn.kind === 'deck' && sg < 0)) open(0, SEG); else if (tn.kind === 'deck') { open(0, tk0); open(tk1, SEG); sweep(b, o, sg, [[0, 0], [0, .08], [.15, .33], [.21, .90], [.47, .90]], 0, sd, tk0, tk1); // under a highway deck: a plain barrier, tunnel.js builds the block wall above it
      } else { // inside a tunnel: a low walkway kerb, tunnel.js lines the walls above it
        open(0, tk0); open(tk1, SEG); sweep(b, o, sg, [[0, 0], [0, .20], [.03, .26], [.09, .28], [.47, .28], [.47, .1]], 0, sd, tk0, tk1);
        if (tk0 > 0) box(b, tk0 * STEP - .6, X(.25), -.1, 1.6, .5, 1.12, 0, sd, .97); if (tk1 < SEG) box(b, tk1 * STEP + .6, X(.25), -.1, 1.6, .5, 1.12, 0, sd, .97);
      }
    } else { // W-beam guard rail on steel posts
      sweep(b, o, sg, [[.10, .50], [.10, .53], [.02, .575], [.02, .62], [.09, .655], [.09, .685], [.02, .72], [.02, .765], [.10, .81], [.12, .81], [.12, .50]], 2, sd);
      for (let t = 2; t < LEN; t += 4) box(b, t, X(.27), -.3, .10, .15, 1.09, 2, .4), box(b, t, X(.16), .52, .12, .10, .26, 2, .9);
      sweep(b, o, sg, [[.5, 0], [.5, fy]], 0, sd);
    }
    // solid concrete end blocks bridge the change of barrier type at zone boundaries
    if (last) box(b, LEN - .75, X(.27), -.3, 1.5, .62, 1.55, 0, sd, .94); if (first) box(b, .75, X(.27), -.3, 1.5, .62, 1.55, 0, sd, .94);
    // delineators
    for (let t = 12.5; t < LEN; t += 25) {
      if (zn === 'open') { box(b, t, X(.62), -.3, .02, .10, 1.45, 3, .5); box(b, t - .015, X(.62), .98, .01, .08, .13, 4, 0); }
      else { const y = sea ? .19 : zn === 'bridge' ? .56 : zn === 'city' ? 1.14 : tn && tn.kind !== 'deck' && t > tk0 * STEP && t < tk1 * STEP ? .28 : .89; box(b, t, X(zn === 'bridge' ? .06 : .3), y, .05, .10, .11, 4, 0); }
    }
  }
  for (let t = 6.25; t < LEN; t += 12.5) box(b, t, ROAD.LEFT_WALL - .3, .95, .05, .10, .11, 5, 0);
  // raised reflective markers: in the middle of each lane-line gap, amber along the yellow line
  for (let s = Math.ceil((SM - 7.5) / 12) * 12 + 7.5; s < SM + LEN; s += 12) for (const x of [-3.7, 0, 3.7]) box(b, s - SM, x, 0, .10, .10, .017, 4, 0, .62);
  for (let s = Math.ceil((SM - 7.5) / 24) * 24 + 7.5; s < SM + LEN; s += 24) { box(b, s - SM, -7.22, 0, .10, .10, .017, 5, 0, .62); box(b, s - SM, 7.62, 0, .10, .10, .017, 4, 0, .62); }
  // debris on the shoulders: stones, tyre-tread scraps
  for (let n = 0; n < 34; n++) { const rt = r() < .5, x = rt ? 10.65 - r() * r() * 2.2 : -9.7 + r() * r() * 1.5, z = .015 + r() * r() * .05, tr = r() < .16; tr ? box(b, 1 + r() * 98, x, 0, .10 + r() * .35, .05 + r() * .07, .018, 7, r(), .8, r() * 6) : box(b, 1 + r() * 98, x, 0, z, z * (.6 + r()), z * .7, 8, r(), .55, r() * 6); }
  b.end(org, 64);
}
const GX = [0, 1.2, 3, 6, 10, 16, 26, 42, 66, 100, 150, 220, 300, 400], GN = GX.length, GS = 10;
const WILD = { open: 1, bridge: .8, trench: .55, industrial: 0, city: 0 };
function buildGround(b, i) {
  b.begin(); const zn = zone(S0 + 50);
  for (const sg of [1, -1]) {
    const base = b.v, o = sg > 0 ? EDGE_R : EDGE_L;
    for (let k = 0; k <= LEN / GS; k++) { const s = S0 + k * GS, w = blend(WILD, s); for (const d of GX) { const x = o + sg * d + sg * 1e-3, y = groundY(s, x); const e = 1.5, sx = (groundY(s, x + sg * e) - y) / e * sg, sf = (groundY(s + e, x) - groundY(Math.max(0, s - e), x)) / (2 * e); vert(b, k * GS, x, y, -sx, 1, -sf, x, SM + k * GS, w, 0, false); } }
    for (let k = 0; k < LEN / GS; k++) for (let j = 0; j < GN - 1; j++) { const a = base + k * GN + j, c = a + GN; if (sg > 0) { b.tri(a, a + 1, c); b.tri(a + 1, c + 1, c); } else { b.tri(a, c, a + 1); b.tri(a + 1, c, c + 1); } }
  }
  if (zn === 'bridge' || zn === 'trench') { // valley floor continues under the deck (visible past the abutments on curves)
    const base = b.v; for (let k = 0; k <= LEN / GS; k++) { const s = S0 + k * GS, w = blend(WILD, s); for (const x of [EDGE_L - .01, EDGE_R + .01]) vert(b, k * GS, x, Math.min(-.8, groundY(s, x)), 0, 1, 0, x > 0 ? 14 : -33, SM + k * GS, w, 0, false); }
    for (let k = 0; k < LEN / GS; k++) { const a = base + k * 2; b.tri(a, a + 1, a + 2); b.tri(a + 1, a + 3, a + 2); }
  }
  b.end(org, 440);
}

// geometry + material kit shared with tunnel.js (same chunk frames, same (u, v, kind, rnd) attribute layout)
export const KIT = { LEN, SEG, STEP, MOD, Buf, frames, vert, sweep, box, extend, org, get SM() { return SM; } };

/* ================= module ================= */
export async function create(ctx) {
  const { scene, renderer, state } = ctx, T = bake(renderer);
  const U = { tMacro: { value: T.macro }, tMarks: { value: T.marks }, tConc: { value: T.concrete }, tAsph: { value: T.asphalt }, uTint: { value: new THREE.Color(1, 1, 1) }, uDusk: { value: 0 } };
  const std = () => new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: .9, metalness: 0 });
  const mRoad = extend(std(), U, 'aR', ROAD_FRAG), mEdge = extend(std(), U, 'aE', EDGE_FRAG), mGround = extend(std(), U, 'aG', GROUND_FRAG);
  const root = new THREE.Group(); root.name = 'road'; scene.add(root);
  const slots = [];
  for (let k = 0; k < SLOTS; k++) {
    const road = new Buf((SEG + 1) * roadX.length, SEG * 5 * 6, 'aR', mRoad), edge = new Buf(9000, 24000, 'aE', mEdge), ground = new Buf(2 * (GN + 1) * (LEN / GS + 1), (2 * GN - 1) * LEN / GS * 6, 'aG', mGround);
    edge.mesh.castShadow = true; for (const q of [road, edge, ground]) { q.mesh.visible = false; root.add(q.mesh); }
    slots.push({ i: null, road, edge, ground });
  }
  // far ground disc so no void shows beyond the apron
  const disc = new THREE.Mesh(new THREE.CircleGeometry(3800, 40).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x8d7f60, roughness: 1 })); disc.name = 'farGround'; root.add(disc);
  const build = i => { const q = slots[((i % SLOTS) + SLOTS) % SLOTS]; frames(i); buildRoad(q.road, i); buildEdges(q.edge, i); buildGround(q.ground, i); q.i = i; };
  function stream(s, max) {
    const i0 = Math.floor((s - BACK) / LEN); let n = 0;
    for (let i = i0; i < i0 + SLOTS; i++) if (slots[((i % SLOTS) + SLOTS) % SLOTS].i !== i) { build(i); if (++n >= max) return; }
  }
  let hid = 0; stream(state.s, SLOTS);
  return {
    groundY, trenchTop, root, slots, uniforms: U,
    update(dt, st) {
      const i = Math.floor((st.s - BACK) / LEN), ok = slots[((i % SLOTS) + SLOTS) % SLOTS].i; stream(st.s, ok === null || Math.abs(ok - i) > SLOTS + 1 ? SLOTS : 1);
      // inside a tunnel the terrain above and beside it cannot be seen: skip those chunks
      const it = path.inTunnel(st.s); if (it || hid) { let tn = it ? path.tunnels(st.s, st.s + 1)[0] : null; if (tn && tn.kind === 'deck') tn = null; for (const q of slots) if (q.i !== null) q.ground.mesh.visible = !(tn && q.i * LEN >= tn.a - 100 && (q.i + 1) * LEN <= tn.b); hid = it; }
      disc.position.set(ctx.camera.position.x, path.elev(Math.max(0, st.s)) - 24, ctx.camera.position.z);
    },
    reset(st) { stream(st.s, SLOTS); },
    setTheme(t) { const d = t !== 'day', n = t === 'night'; U.uDusk.value = n ? .35 : d ? 1 : 0; n ? U.uTint.value.setRGB(.88, .835, .955) : d ? U.uTint.value.setRGB(1.0, .94, .85) : U.uTint.value.setRGB(1, 1, 1); },
  };
}
