// skyway.js: two kinds of area (see path.js AREAS).
// downtown: a canyon of towers on podiums close to both sides of the road, LED screens, neon, glass skybridges, trees.
// cable: a cable-stayed bridge with two inverted-Y pylons over a wide river, a lit skyline on the shores, boats.
// Everything solid is one merged mesh and one shader per 160 m chunk ('ex' = kind + seed, top, floor height, bay width);
// on top of that: one instanced glow draw, two instanced tree draws, one ribbon mesh for the stay cables, one water plane.
import * as THREE from 'three';
import { rng, canvasTex } from './util.js';

const CL = 160, NC = 5, GL = 72, VMAX = 40000, KINDS = { downtown: 1, cable: 2 };
const RX = 18.6, LX = -36.8;                 // podium faces, right and left
const CX = -9.35, PYL = [230, 570], ER = 12.35, EL = -31.05; // bridge centre line, pylon stations, cable anchors on the deck edges
const SHORE = 318, SHN = 64, SHW = 27;       // river half width at the skyline, buildings per shore, metres per building
const SLAB = 0, RIB = 1, PUNCH = 2, SHOP = 3, SOLID = 4, LED = 5, NEON = 6, PYLON = 7, PAVE = 8;

/* ================= words: 16 wide cells on top, 16 upright cells below. R = tube / letter, G = halo ================= */
const WIDE = ['ZORVYN', 'KALYRA', 'OMBRIQ', 'TAVVO', 'NEXQUA', 'HALVENNE', 'QUIVO', 'MIRAZI', 'RUVEXA', 'SOLTARIQ', 'VYNDRA', 'PLIMBO', 'OPEN LATE', 'DRAVIK', 'ELUNEQ', 'JORVEXX'];
const TALL = ['HOTEL', 'ZORVYN', 'CINEMA', 'NOODLES', 'KALYRA', 'ARCADE', 'QUIVO', 'BAR', 'TAVVO', 'MIRAZI', 'KARAOKE', '24 H', 'OMBRIQ', 'VYNDRA', 'CAFE', 'PLIMBO'];
function wordTex() {
  const F = '"Avenir Next","Helvetica Neue",Arial,sans-serif';
  return canvasTex(2048, 1024, (g, W, H) => {
    g.fillStyle = '#000'; g.fillRect(0, 0, W, H); g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round'; g.globalCompositeOperation = 'lighter';
    const cell = (x, y, w, h, fn) => { g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip(); g.translate(x + w / 2, y + h / 2); g.filter = 'blur(9px)'; g.fillStyle = g.strokeStyle = '#0f0'; fn(); fn(); g.filter = 'none'; g.fillStyle = g.strokeStyle = '#f00'; fn(); g.restore(); };
    WIDE.forEach((t, i) => cell(i % 4 * 512, (i / 4 | 0) * 128, 512, 128, () => { let z = 92; do { g.font = `${i % 3 === 1 ? 500 : 800} ${z}px ${F}`; z -= 3; } while (g.measureText(t).width > 440); g.fillText(t, 0, 5); }));
    TALL.forEach((t, i) => cell(i * 128, 512, 128, 512, () => { const n = t.length, st = Math.min(92, 440 / n); g.font = `800 ${Math.min(80, st * .98)}px ${F}`; [...t].forEach((c, k) => g.fillText(c, 0, (k - (n - 1) / 2) * st + 3)); g.lineWidth = 4; g.beginPath(); g.roundRect(-52, -244, 104, 488, i % 2 ? 14 : 50); g.stroke(); }));
  }, { srgb: false, aniso: 8 });
}
const wideUV = i => [(i % 4) / 4 + .004, 1 - ((i / 4 | 0) + 1) / 8 + .006, (i % 4 + 1) / 4 - .004, 1 - (i / 4 | 0) / 8 - .006], tallUV = i => [i / 16 + .003, .003, (i + 1) / 16 - .003, .497];

/* ================= the one solid shader ================= */
const FRAG_DECL = /* glsl */`uniform float uNight,uDk,uT;uniform sampler2D tWord;varying vec4 vEx;varying vec2 vM;float fGl=0.,fR=.8;vec3 fEm=vec3(0.);vec2 fJ=vec2(0.);
float h21(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
float vn(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h21(i),h21(i+vec2(1,0)),f.x),mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x),f.y);}
float band(float f,float a,float b,float w){float c=smoothstep(a-w*.5,a+w*.5,f)-smoothstep(b-w*.5,b+w*.5,f);return mix(c,b-a,smoothstep(.45,1.1,w));}
vec3 hue(float h){return .5+.5*cos(6.2832*(h+vec3(0.,.33,.67)));}
vec2 word(float n,vec2 q){ vec2 q0=q; q=clamp(q,0.,1.); n=floor(mod(n,16.)); vec2 c=vec2(mod(n,4.),floor(n/4.)); return texture2D(tWord,vec2((c.x+.01+q.x*.98)/4.,1.-(c.y+1.-.02-q.y*.96)/8.),-.5).rg*step(abs(q0.x-.5),.5)*step(abs(q0.y-.5),.5); }
// what an LED wall shows: u in 0..1, as = width / height
vec3 screen(vec2 u,float as,float sd,float t){
  float sl=t/7.+sd*13., k=floor(sl), fr=fract(sl), wipe=smoothstep(0.,.09,fr-u.y*.05); if(wipe<.5) k-=1.;
  float r=h21(vec2(k,sd*31.)), hu=sd+.14*(r-.5); vec3 A=hue(hu), B=hue(hu+.17), c; vec2 p=(u-.5)*vec2(as,1.); float m=floor(fract(r*7.7)*5.), n=floor(fract(r*91.)*16.);
  if(m<1.){ float a=sin(p.x*3.+sin(p.y*4.+t*.7)*1.3+t*.5), b=sin(p.y*7.-p.x*2.-t*.9+a*1.6); c=mix(A*.10,B,smoothstep(-.2,1.,b))+A*.6*smoothstep(.75,1.,b); }
  else if(m<2.){ c=mix(A*.03,A*.16,u.y); vec2 q=p-vec2(0.,.10); float R=min(.34,as*.36), d=length(q); float lb=smoothstep(R,R-.02,d); vec3 n3=vec3(q/R,sqrt(max(0.,1.-d*d/R/R))); float li=clamp(dot(n3,normalize(vec3(-.6,.5,.45))),0.,1.); c=mix(c,(B*.8+.25)*li*(.7+.5*sin(n3.y*22.+sin(n3.x*4.+t*.4)*1.5)),lb); vec2 q2=vec2(q.x,q.y*3.6+q.x*.9); float rg=length(q2); c+=(A+.3)*band(rg,R*1.3,R*1.85,.02)*max(1.-lb,step(q.y+q.x*.25,0.))*(.5+.5*sin(rg*90.)); }
  else if(m<3.){ float d=length(p*vec2(1.,1.)), a=atan(p.y,p.x); float s=fract(d*4.-t*.45+a/6.2832*2.); c=mix(A*.05,mix(A,B,s),smoothstep(.55,1.,s))*smoothstep(.0,.25,d); }
  else if(m<4.){ float b=floor(u.x*14.), h=.18+.62*abs(sin(t*2.3+b*1.7)*sin(t*1.1+b*.6)); float on=step(u.y,h)*band(fract(u.x*14.),.12,.88,.05)*band(fract(u.y*26.),.12,.9,.08); c=A*.04+mix(A,B+.2,u.y/h)*on; }
  else { c=mix(B*1.1+.1,A*.12,smoothstep(.1,.95,u.y)); vec2 q=p-vec2(0.,-.02+.02*sin(t*.3)); c=mix(c,vec3(1.,.86,.55)*1.5*step(.12,fract((q.y+t*.03)*16.)+smoothstep(-.02,.1,q.y)),smoothstep(.215,.205,length(q))); float hh=.26+.13*vn(vec2(p.x*3.+4.,k))+.05*vn(vec2(p.x*11.,k)); c=mix(c,A*.05,smoothstep(hh+.006,hh-.006,u.y)); }
  float ww=min(.92,as*.92); vec2 wq=vec2(p.x/ww*as*1./as+.5,(u.y-(m>.5&&m<2.5?.13:m<3.5?.5:.12))/(ww/4.)+.5); wq.x=p.x/ww+.5; vec2 wd=word(n,wq); c=mix(c,vec3(1.35),wd.r*step(.12,fr)); c*=1.-.35*wd.g*(1.-wd.r);
  return c+.9*exp(-abs(fr-u.y*.05-.045)*140.);
}
`;
const FRAG = /* glsl */`#include <color_fragment>
{ float st=floor(vEx.x+.001), sd=fract(vEx.x), H=vEx.y; vec3 wall=diffuseColor.rgb, upV=viewMatrix[1].xyz; vec2 pm=fwidth(vM);
 if(st<3.5){
  vec2 cell=vec2(vEx.w,vEx.z), g=vM/cell, id=floor(g), f=fract(g), w=pm/cell; float mw=max(w.x,w.y), far=smoothstep(.4,1.2,mw), det=1.-smoothstep(.07,.26,mw);
  vec3 N=normalize(vNormal), V=normalize(-vViewPosition), Tn=normalize(cross(upV,N)); float cz=max(-dot(V,N),.14); vec2 ray=vec2(dot(V,Tn),dot(V,upV))/cz;
  float r=h21(id+sd*91.7), rf=h21(vec2(id.y,sd*57.)), hs=fract(sd*43.7);
  if(st>2.5){ // shopfronts: a real little room behind every pane
   vec2 q=vM+ray*.45*det; float bay=floor(vM.x/cell.x), h=h21(vec2(bay,sd*19.)), h2=h21(vec2(bay+3.,sd*7.)); float gy=H-1.5;
   float o=band(f.x,.035,.965,w.x)*band(vM.y,.25,gy,pm.y), in2=band(q.x/cell.x-id.x,.035,.965,w.x)*band(q.y,.25,gy,pm.y), win=o*in2, mu=band(fract(q.x/cell.x*3.),.012,.988,w.x*3.); win*=mix(1.,mu,det);
   vec3 thA=h<.34?vec3(1.,.80,.56):h<.62?vec3(.92,.95,1.):h<.8?vec3(1.,.62,.34):hue(h2)*.7+.3, room=vec3(0.); float shut=step(.86,h2);
   { vec2 p=vec2(f.x*cell.x,vM.y); vec3 d=vec3(ray,1.); float D=6.+4.*h2, tx=((d.x>0.?cell.x:0.)-p.x)/(abs(d.x)<1e-3?1e-3:d.x), ty=((d.y>0.?gy+.2:.12)-p.y)/(abs(d.y)<1e-3?1e-3:d.y), t=min(min(tx,ty),D); vec3 hp=vec3(p+d.xy*t,t);
     if(t==ty){ if(d.y>0.){ float s=band(fract(hp.x*.55),.35,.65,.12)*band(fract(hp.z*.7),.15,.85,.12); room=thA*(.35+2.6*s); } else room=thA*(.20+.16*step(.5,fract(hp.x*.5+floor(hp.z)*.5))); }
     else { float a=t==tx?hp.z:hp.x; float sh=floor(hp.y*1.5), cx=floor(a*2.6+sh*.37), hh=h21(vec2(cx,sh+bay*7.)); vec3 good=mix(vec3(hh,fract(hh*7.3),fract(hh*13.7)),vec3(.55,.50,.44),.74); float ed=band(fract(hp.y*1.5),.08,.95,.05); room=thA*mix(vec3(.55),good*(.35+.9*ed),step(hp.y,3.)*step(.25,h2))*(t==tx?.7:1.)*(.65+.5*hp.y/H); }
     room*=exp(-t*.06);
     vec2 m=p+ray*1.3; float mc=floor(m.x*.62), mh=h21(vec2(mc,bay+sd*3.)), mx=(fract(m.x*.62)-.5)/.62, my=m.y-.5; float body=smoothstep(.02,-.02,abs(mx)-(my<.85?.15:.23-.14*smoothstep(1.2,1.5,my)))*step(0.,my)*step(my,1.42)+smoothstep(.13,.10,length(vec2(mx,my-1.6))); room=mix(room,vec3(.05)+.25*hue(mh)*thA,clamp(body,0.,1.)*step(.5,mh)*det); }
   room=mix(room,thA*.75,far*.8); room=mix(room,vec3(.05)*(1.-.4*band(fract(vM.y*5.),0.,.2,pm.y*5.)),shut);
   vec3 fas=mix(vec3(.05,.05,.06),hue(h)*.25,step(.5,h2)); float fs=band(vM.y,gy+.12,H-.12,pm.y); wall=mix(wall*.7,fas,fs);
   vec2 wq=vec2((f.x-.5)*cell.x/4.2+.5,(vM.y-gy-.2)/1.05); vec2 wd=word(bay*5.+sd*37.,wq); vec3 nc=mix(vec3(1.,.9,.75),hue(h2+.1),step(.45,h)); fEm+=(nc*wd.g*.35+mix(nc,vec3(1.),.55)*wd.r*1.5)*mix(.35,1.,uDk)*(1.-far)*(1.-shut);
   wall*=1.-.5*max(o-win,0.); fGl=win*.30; fR=mix(.6,.06,win); wall=mix(wall,vec3(.13,.155,.17),win); fEm+=room*win*mix(.30,.50,uDk);
  } else { // glass skins
   vec3 gl=hs<.28?vec3(.30,.43,.54):hs<.5?vec3(.27,.43,.44):hs<.66?vec3(.45,.37,.29):hs<.86?vec3(.50,.56,.61):vec3(.15,.18,.215); float win,open,blind; vec2 q; float litP=.04+.17*fract(sd*17.3);
   if(st<.5){ q=f+ray*.12/cell*det; open=band(f.x,.03,.97,w.x)*band(f.y,.035,1.,w.y); float sp=1.-band(f.y,.24,1.,w.y); win=open*band(q.x,.03,.97,w.x); win*=mix(1.,.6+.4*(1.-band(f.y,.23,.25,w.y)),det); gl*=mix(1.,.5,sp); litP*=1.-step(.5,sp); wall=mix(wall,vec3(.30,.32,.34),.4); }
   else if(st<1.5){ q=f+ray*.4/cell*det; open=band(f.y,.30,.93,w.y); win=open*band(q.y,.30,.93,w.y); float mu=band(fract(q.x*2.),.02,.98,w.x*2.); win*=mix(1.,.3+.7*mu,det); wall*=1.-.25*det*band(f.y,.0,.05,w.y); }
   else { q=f+ray*.55/cell*det; open=band(f.x,.13,.87,w.x)*band(f.y,.10,.88,w.y); win=open*band(q.x,.13,.87,w.x)*band(q.y,.10,.88,w.y); float mu=1.-band(abs(q.x-.42),-.1,.014,w.x); win*=mix(1.,.3+.7*mu,det); wall*=1.-.22*det*band(f.y,.94,.985,w.y); litP*=1.35; gl*=.8; }
   float rev=clamp(open-win,0.,1.), pt=H-vM.y; if(pt<1.3){ win=rev=0.; } wall*=.86+.24*vn(vM*vec2(.3,.07)+sd*40.); wall=mix(wall,wall*(.40+.25*smoothstep(-.4,.4,ray.x)),rev);
   vec2 jt=(vec2(r,h21(id.yx+sd*3.))-.5)*.10*(1.-far), hit=vM+(ray+jt)*44.; hit.x+=sd*900.; // the towers across the street, mirrored
   float hb=floor(hit.x/33.), hx=fract(hit.x/33.), bh=26.+88.*h21(vec2(hb,3.7)), aw=.6+44.*mw*2., ins=smoothstep(bh+aw,bh-aw,hit.y)*mix(band(hx,.05,.95,aw/33.),.9,far);
   float lines=.75+.35*step(.35,fract(hit.y/3.8))*(1.-smoothstep(.25,.9,aw/3.8*.5)); vec3 mir=mix(vec3(1.),mix(vec3(.46,.44,.42),vec3(.24,.29,.34),h21(vec2(hb,9.)))*lines,ins); gl*=mir;
   gl*=.84+.30*h21(id*1.7+sd*3.); gl*=.78+.5*smoothstep(.3,.75,vn(vM*vec2(.05,.03)+sd*60.));
   blind=step(.66,r)*smoothstep(-.02,.02,f.y-1.+.6*fract(r*17.3))*(1.-smoothstep(.15,.6,mw)); gl=mix(gl,vec3(.40,.39,.36),blind*.4);
   fGl=win*.88*(1.-.5*blind); fR=mix(.62,.05+.08*fract(r*7.),win); fJ=jt*.5*win; wall=mix(wall,gl,win);
   // who is still at work: single rooms, a few whole floors, most of it dark
   float gx=floor(id.x/2.3+rf*9.), rr=h21(vec2(gx,id.y)+sd*13.), run=step(rf,.07+.05*sd), on=clamp(step(rr,litP)*step(r,.9)+run*step(rr,.88),0.,1.); float av=litP*.55*(.15+1.7*pow(h21(floor(id/vec2(5.,2.))+sd),2.)); on=mix(on,av,far);
   float cs=h21(vec2(gx,id.y+7.)+sd); vec3 lc=cs<.50?vec3(.80,.92,1.):cs<.93?vec3(1.,.66,.36):cs<.965?vec3(.35,.6,1.):vec3(1.,.4,.6); if(run>.5) lc=vec3(.84,.95,1.);
   float room=1.; if(det>.01&&uDk>.01){ vec2 c2=f+ray*3.2/cell; float ce=smoothstep(.93,.97,c2.y), fur=step(c2.y,.16+.42*h21(vec2(floor(c2.x*cell.x*1.1),id.x+id.y*7.))); room=.72-.5*fur*(1.-ce); room=mix(room,.6+2.*step(.55,fract((c2.y-.94)*2.6))*step(.3,fract(c2.x*1.4)),ce); room=mix(1.,room,det)*(1.-.6*blind); }
   fEm+=lc*win*on*room*(.25+.8*fract(r*31.))*uDk*.95;
   // street light, shops and screens caught by the lower floors and mirrored in the panes
   float lo=exp(-max(vM.y-6.,0.)*.085); vec3 sg=mix(vec3(1.,.74,.48),hue(floor(hit.x/19.)*.37+sd),.55); fEm+=uDk*(wall*(1.-win)*vec3(.95,.85,.95)*lo*.09+gl*win*sg*exp(-abs(hit.y-7.)*.22)*(1.-far*.6)*.55);
   if(sd>.55&&pt<9.&&pt>0.) fEm+=uDk*wall*(sd>.75?vec3(.35,.55,1.):sd>.55?vec3(1.,.62,.32):vec3(.8,.85,1.))*exp(-pt*.35)*.55;
   wall*=mix(.66,1.,smoothstep(0.,9.,vM.y));
  } diffuseColor.rgb=wall;
 } else if(st<4.5){ float n=vn(vM*.6+sd*9.)*.6+vn(vM*2.7)*.4, nr=1.-smoothstep(.1,.6,max(pm.x,pm.y)); diffuseColor.rgb=wall*mix(1.,.80+.38*n,nr); fEm=vColor.rgb*(1.-vColor.a)*mix(.6,7.,uDk); fR=H>.5?.35:.8; fGl=H>.5?.55:0.;
 } else if(st<5.5){ vec2 u=vM/vec2(vEx.w,H); float px=max(pm.x,pm.y), as=vEx.w/H; vec3 c;
   if(vEx.z>.5){ float x=(vM.x+uT*(uNight>1.2?1.1:3.2))/(H*4.6), n=floor(x); vec2 wd=word(n*3.+sd*16.,vec2(fract(x)*1.12-.06,(u.y-.5)*1.15+.5)); vec3 k=hue(sd+n*.11); c=k*.05+mix(k,vec3(1.),.35)*wd.r*1.4+k*wd.g*.12; }
   else c=screen(u,as,sd,uNight>1.2?uT*.3:uT);
   vec2 lp=fract(vM/.16)-.5; float grid=mix(smoothstep(.46,.20,length(lp))*1.9,1.,smoothstep(.02,.07,px)); c=c*c*.55+c*.45; float fm=band(u.x,.0+.10/vEx.w,1.-.10/vEx.w,pm.x/vEx.w)*band(u.y,.10/H,1.-.10/H,pm.y/H);
   diffuseColor.rgb=vec3(.012); fR=.35; fEm=c*grid*fm*mix(1.15,.80,uDk);
 } else if(st<6.5){ vec2 t=texture2D(tWord,vM,-.6).rg; float fl=1.; if(sd>.86&&uNight<1.2) fl=.35+.65*step(.12,h21(vec2(floor(uT*11.),sd*77.))); vec3 k=vColor.rgb; diffuseColor.rgb=mix(vec3(.022),k*.75+.1,t.r*.85); fR=.4; fEm=(k*t.g*.55+mix(k,vec3(1.),.45)*t.r*2.3)*fl*mix(.22,1.,uDk);
 } else if(st<7.5){ // pylon: board marks, lift joints, floodlights from the deck
   float n=vn(vM*vec2(.5,.12)+sd*9.)*.6+vn(vM*2.1)*.4, nr=1.-smoothstep(.1,.7,pm.y); wall*=mix(1.,.86+.26*n,nr); wall*=1.-.22*band(fract(vM.y/4.),0.,.02,pm.y/4.); float st2=smoothstep(.55,.95,vn(vec2(vM.x*1.7,vM.y*.05))); wall*=1.-.2*st2*nr; diffuseColor.rgb=wall; fR=.7;
   float y=max(vM.y,0.), up=exp(-abs(y-7.)*.045)*.75+exp(-abs(y-40.)*.05)*.22+.045; up*=.45+.55*clamp(.5+.8*normalize(vNormal).z,0.,1.); vec3 k=mix(vec3(.86,.92,1.),vec3(.42,.36,1.),smoothstep(8.,75.,y)); fEm=wall*k*up*uDk*.36*(vM.y<0.?exp(vM.y*.25):1.);
 } else { // paving: large slabs, darker at the kerb, light from the shops
   vec2 c=vM/vec2(1.2,.6); c.x+=.5*mod(floor(c.y),2.); vec2 w=pm/vec2(1.2,.6); float j=band(fract(c.x),.02,.98,w.x)*band(fract(c.y),.04,.96,w.y); wall*=(.82+.3*h21(floor(c))*(1.-smoothstep(.3,1.,max(w.x,w.y))))*mix(.7,1.,j)*(.8+.35*vn(vM*.5)); diffuseColor.rgb=wall; fR=.55; fEm=wall*uDk*vec3(1.,.78,.54)*.55*exp(-max(vM.x,0.)*.33)*(.5+vn(vec2(vM.y*.13,sd*9.)));
 }
}`;
function solidMat(U, far) {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .8, metalness: 0 }); if (far) m.defines = { ...m.defines, FAR_FADE: 1 }; m.customProgramCacheKey = () => 'skyway' + (far ? 1 : 0);
  m.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, U); sh.vertexShader = 'attribute vec4 ex;varying vec4 vEx;varying vec2 vM;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvEx=ex;vM=uv;');
    sh.fragmentShader = FRAG_DECL + sh.fragmentShader.replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
#ifdef FAR_FADE
 { float fd=smoothstep(800.,945.,vViewPosition.z); if(fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))))<fd) discard; }
#endif`).replace('#include <color_fragment>', FRAG).replace('#include <roughnessmap_fragment>', 'float roughnessFactor=fR;').replace('#include <metalnessmap_fragment>', 'float metalnessFactor=fGl;')
      .replace('#include <normal_fragment_maps>', 'normal=normalize(normal+vec3(fJ,0.));').replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance+=fEm; if(uNight>1.2){ float cm=max(totalEmissiveRadiance.r,max(totalEmissiveRadiance.g,totalEmissiveRadiance.b)); totalEmissiveRadiance*=.45/(1.+cm*1.3); }');
  };
  return m;
}

/* ================= geometry writer ================= */
const lin = new THREE.Color(), cc = new Map(), rgb = h => { let c = cc.get(h); if (!c) { lin.set(h); c = [lin.r * 255, lin.g * 255, lin.b * 255]; cc.set(h, c); } return c; };
class Buf {
  constructor(nv) {
    this.max = nv; const g = this.g = new THREE.BufferGeometry(), A = (n, a, k, norm) => { g.setAttribute(n, new THREE.BufferAttribute(a, k, norm)); return a; };
    this.p = A('position', new Float32Array(nv * 3), 3); this.n = A('normal', new Int8Array(nv * 4), 4, true); this.c = A('color', new Uint8Array(nv * 4), 4, true); this.u = A('uv', new Float32Array(nv * 2), 2); this.x = A('ex', new Float32Array(nv * 4), 4);
    this.i = new Uint16Array(nv * 1.6 | 0); g.setIndex(new THREE.BufferAttribute(this.i, 1)); g.boundingSphere = new THREE.Sphere(); this.o = { x: 0, y: 0, z: 0, cs: 1, sn: 0 }; this.clear(); this.col(0xffffff); this.kind(SOLID);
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
  // flat quad, anticlockwise; uv = [u0,v0,u1,v1], metres by default
  q(ax, ay, az, bx, by, bz, cx, cy, cz, dx, dy, dz, uv) {
    if (!this.room(4, 6)) return; const ex = bx - ax, ey = by - ay, ez = bz - az, fx = dx - ax, fy = dy - ay, fz = dz - az; let nx = ey * fz - ez * fy, ny = ez * fx - ex * fz, nz = ex * fy - ey * fx; const l = 1 / (Math.hypot(nx, ny, nz) || 1); nx *= l; ny *= l; nz *= l;
    const u0 = uv ? uv[0] : 0, v0 = uv ? uv[1] : 0, u1 = uv ? uv[2] : Math.hypot(ex, ey, ez), v1 = uv ? uv[3] : Math.hypot(fx, fy, fz);
    const o = this.v(ax, ay, az, nx, ny, nz, u0, v0); this.v(bx, by, bz, nx, ny, nz, u1, v0); this.v(cx, cy, cz, nx, ny, nz, u1, v1); this.v(dx, dy, dz, nx, ny, nz, u0, v1); this.tri(o, o + 1, o + 2, o + 3);
  }
  box(x, y, z, w, h, d, sides = 6) { // centred in x and z, standing on y
    const a = x - w / 2, b = x + w / 2, c = z - d / 2, e = z + d / 2, t = y + h; this.q(a, y, e, b, y, e, b, t, e, a, t, e); this.q(b, y, e, b, y, c, b, t, c, b, t, e); this.q(a, y, c, a, y, e, a, t, e, a, t, c);
    if (sides > 3) this.q(a, t, e, b, t, e, b, t, c, a, t, c); if (sides > 4) this.q(a, y, c, b, y, c, b, y, e, a, y, e); if (sides > 5) this.q(b, y, c, a, y, c, a, t, c, b, t, c);
  }
  // walls round an outline [x,z,nx,nz,u]; keep(nx,nz) drops faces nobody can see
  wall(S, y0, y1, keep, ox = 0, oz = 0, k0 = 1, k1 = 1) {
    for (let i = 0; i < S.length - 1; i++) { const a = S[i], b = S[i + 1]; if (b[4] - a[4] < .02 || (keep && !keep(a[2] + b[2], a[3] + b[3])) || !this.room(4, 6)) continue;
      const o = this.v(a[0] * k0 + ox, y0, a[1] * k0 + oz, a[2], 0, a[3], a[4], y0); this.v(b[0] * k0 + ox, y0, b[1] * k0 + oz, b[2], 0, b[3], b[4], y0); this.v(b[0] * k1 + ox, y1, b[1] * k1 + oz, b[2], 0, b[3], b[4], y1); this.v(a[0] * k1 + ox, y1, a[1] * k1 + oz, a[2], 0, a[3], a[4], y1); this.tri(o, o + 1, o + 2, o + 3); }
  }
  cap(S, y, ox = 0, oz = 0, k = 1, down) { const n = S.length - 1; if (!this.room(n + 1, n * 3)) return; const c = this.v(ox, y, oz, 0, down ? -1 : 1, 0, 0, 0); for (let i = 0; i < n; i++) this.v(S[i][0] * k + ox, y, S[i][1] * k + oz, 0, down ? -1 : 1, 0, S[i][0], S[i][1]); for (let i = 0; i < n; i++) { const a = c + 1 + i, b = c + 1 + (i + 1) % n; down ? this.tri(c, b, a) : this.tri(c, a, b); } }
  // projecting ledge that follows an outline
  ledge(S, y, h, out, keep, ox = 0, oz = 0, k = 1, soff = true) {
    for (let i = 0; i < S.length - 1; i++) { const a = S[i], b = S[i + 1]; if (b[4] - a[4] < .02 || (keep && !keep(a[2] + b[2], a[3] + b[3])) || !this.room(12, 18)) continue;
      const x0 = a[0] * k + ox, z0 = a[1] * k + oz, x1 = b[0] * k + ox, z1 = b[1] * k + oz, X0 = x0 + a[2] * out, Z0 = z0 + a[3] * out, X1 = x1 + b[2] * out, Z1 = z1 + b[3] * out;
      const o = this.v(X0, y, Z0, a[2], 0, a[3], a[4], 0); this.v(X1, y, Z1, b[2], 0, b[3], b[4], 0); this.v(X1, y + h, Z1, b[2], 0, b[3], b[4], h); this.v(X0, y + h, Z0, a[2], 0, a[3], a[4], h); this.tri(o, o + 1, o + 2, o + 3);
      if (soff) this.q(x0, y, z0, x1, y, z1, X1, y, Z1, X0, y, Z0); else this.q(X0, y + h, Z0, X1, y + h, Z1, x1, y + h, z1, x0, y + h, z0); }
  }
  upload() {
    const g = this.g; for (const k in g.attributes) { const a = g.attributes[k]; a.clearUpdateRanges(); a.addUpdateRange(0, Math.max(1, this.nv) * a.itemSize); a.needsUpdate = true; } g.index.clearUpdateRanges(); g.index.addUpdateRange(0, Math.max(1, this.ni)); g.index.needsUpdate = true; g.setDrawRange(0, this.ni);
    let a = 1e9, b = -1e9, c = 1e9, d = -1e9, e = 1e9, f = -1e9; for (let i = 0; i < this.nv * 3; i += 3) { const x = this.p[i], y = this.p[i + 1], z = this.p[i + 2]; if (x < a) a = x; if (x > b) b = x; if (y < c) c = y; if (y > d) d = y; if (z < e) e = z; if (z > f) f = z; }
    g.boundingSphere.center.set((a + b) / 2, (c + d) / 2, (e + f) / 2); g.boundingSphere.radius = Math.hypot(b - a, d - c, f - e) / 2; if (this.full) console.warn('skyway buffer full', this.nv, this.ni);
  }
}
// rounded rectangle, walked so that u runs to the right seen from outside, starting on the side facing +z
function rrect(w, d, r, n = 4) {
  const P = [], C = [[-1, 1, 180], [1, 1, 90], [1, -1, 0], [-1, -1, -90]], m = r > .3 ? n : 1; r = Math.max(r, .001);
  for (const [sx, sz, a0] of C) for (let i = 0; i <= m; i++) { const a = (a0 - 90 * i / m) * Math.PI / 180, c = Math.cos(a), s = Math.sin(a); P.push([sx * (w / 2 - r) + c * r, sz * (d / 2 - r) + s * r, c, s, 0]); }
  P.push(P[0].slice()); for (let i = 1; i < P.length; i++) P[i][4] = P[i - 1][4] + Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]); return P;
}

/* ================= shared fog / glow / cable / water materials ================= */
const hueC = h => [0, .33, .67].map(k => .5 + .5 * Math.cos(6.2832 * (h + k)));
const glowMat = U => new THREE.ShaderMaterial({
  uniforms: U, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
  // iB.w: 0 halo, 1 pool on the ground, 2 streak on the water; + 4 = blinking red beacon
  vertexShader: `attribute vec4 iA,iB;uniform float uDk,uT;varying vec2 vU;varying vec3 vC;varying float vT;
  void main(){ vU=position.xy; vT=mod(iB.w,4.); vC=iB.rgb*uDk*(uDk>.9?.5:1.); if(iB.w>3.5) vC*=.12+smoothstep(.55,.9,sin(uT*2.6+iA.x*.02)); if(iA.w<=0.||uDk<.01){ gl_Position=vec4(2.,2.,2.,1.); return; }
   if(vT<.5){ vec4 mv=viewMatrix*vec4(iA.xyz,1.); float d=-mv.z; mv.xyz*=1.-min(.6/max(d,1.),.2); mv.xy+=position.xy*(iA.w+d*.0045); vC*=mix(.2,1.,smoothstep(6.,40.,d))*exp(-d*.0014); gl_Position=projectionMatrix*mv; }
   else { vec2 to=cameraPosition.xz-iA.xz; float D=length(to); to/=max(D,.1); vec2 p; if(vT<1.5) p=position.xy*iA.w; else { float L=min(D*.42,iA.w*42.); p=to*(position.y*.5+.5)*L+vec2(-to.y,to.x)*position.x*(iA.w*.5+D*.0022); }
     vC*=exp(-D*.0022); gl_Position=projectionMatrix*viewMatrix*vec4(iA.x+p.x,iA.y,iA.z+p.y,1.); gl_Position.z-=.0006*gl_Position.w; } }`,
  fragmentShader: `uniform float uT;varying vec2 vU;varying vec3 vC;varying float vT; void main(){ float d=dot(vU,vU);
   if(vT>1.5){ float y=vU.y*.5+.5, k=exp(-vU.x*vU.x*5.)*smoothstep(0.,.06,y)*pow(1.-y,1.6); k*=.45+.55*smoothstep(-.2,.7,sin(y*90./(1.+y*2.)+uT*3.+vU.x*2.5)+.5*sin(y*37.-uT*2.)); gl_FragColor=vec4(vC*k,0.); return; }
   if(d>1.) discard; if(vT>.5){ gl_FragColor=vec4(vC*pow(1.-d,2.2),0.); return; } gl_FragColor=vec4((vC*exp(-d*110.)*4.+vC*(exp(-d*8.)*.20+exp(-d*28.)*.34))*(1.-d),0.); }` });
const cableMat = U => new THREE.ShaderMaterial({ uniforms: U, transparent: true, depthWrite: false, side: THREE.DoubleSide,
  // ribbons that face the camera; never thinner than a pixel, the rest of the thinness goes into alpha
  vertexShader: `attribute vec4 aDir;uniform float uPix;varying float vS,vA,vD,vH;varying vec3 vN,vR; void main(){ vec4 mv=viewMatrix*vec4(position,1.); vec3 T=normalize(mat3(viewMatrix)*aDir.xyz), sd=normalize(cross(T,mv.xyz)); float D=length(mv.xyz), r=.125, m=uPix*D*.75, R=max(r,m); vS=sign(aDir.w); vH=abs(aDir.w)-1.; vA=clamp(r/m,0.,1.)*(1.-smoothstep(800.,945.,-mv.z)); vD=D; mv.xyz+=sd*vS*R;
   vR=(vec4(sd,0.)*viewMatrix).xyz; vN=(vec4(normalize(-mv.xyz-T*dot(-mv.xyz,T)),0.)*viewMatrix).xyz; gl_Position=projectionMatrix*mv; }`,
  fragmentShader: `uniform vec3 uSun,uSunC,uAmb,uFogC;uniform float uFogD,uDk,uNight;varying float vS,vA,vD,vH;varying vec3 vN,vR; void main(){ vec3 n=normalize(vN*sqrt(max(0.,1.-vS*vS))+vR*vS); vec3 c=vec3(.72,.73,.75)*(uSunC*max(dot(n,uSun),0.)*.32+uAmb*(.6+.4*n.y)); c+=uDk*mix(vec3(.80,.86,1.),vec3(.36,.30,1.),smoothstep(.0,.75,vH))*(.11*exp(-vH*2.2)+.018)*(1.25-vS*vS*.6);
   float f=1.-exp(-uFogD*uFogD*vD*vD); gl_FragColor=vec4(mix(c,uFogC,f),vA); }` });
const waterMat = U => new THREE.ShaderMaterial({ uniforms: U,
  vertexShader: `varying vec3 vW;varying vec2 vL; void main(){ vL=position.xz; vec4 w=modelMatrix*vec4(position,1.); vW=w.xyz; gl_Position=projectionMatrix*viewMatrix*w; }`,
  fragmentShader: `uniform vec3 uSun,uSunC,uHor,uMid,uFogC,uDeep;uniform vec2 uCS;uniform float uFogD,uDk,uT,uNight;uniform sampler2D tNrm,tShore;varying vec3 vW;varying vec2 vL;
  void main(){ vec3 V=vW-cameraPosition; float D=length(V); V/=D; vec2 a=texture2D(tNrm,vW.xz*.035+vec2(uT*.018,uT*.011)).rg-.5, b=texture2D(tNrm,vW.zx*.0093+vec2(-uT*.006,uT*.008)).rg-.5, e=texture2D(tNrm,vW.xz*.13+vec2(-uT*.05,uT*.03)).rg-.5;
   vec2 s=a*.34+b*.26+e*.20*exp(-D*.012); s*=mix(1.,.45,smoothstep(100.,900.,D)); vec3 n=normalize(vec3(s.x,1.,s.y)), R=reflect(V,n); R.y=abs(R.y)+.004; float F=.025+.975*pow(1.-clamp(dot(-V,n),0.,1.),5.);
   vec3 sky=mix(uHor,uMid,smoothstep(.0,.45,R.y)); 
   // the shore opposite, mirrored: height, light and hue of every building come from the same table that built it
   vec2 r=vec2(R.x*uCS.x+R.z*uCS.y,-R.x*uCS.y+R.z*uCS.x); float sg=r.y<0.?-1.:1., t=(sg*${SHORE.toFixed(1)}-vL.y)/(abs(r.y)<.02?sg*.02:r.y), hx=vL.x+r.x*t, hy=R.y*t, sp=2.+t*.02; vec2 tu=vec2(hx/${(SHN * SHW).toFixed(1)}+.5,sg<0.?.25:.75); vec4 B=texture2D(tShore,tu); float H=B.r*130.*step(abs(hx),${(SHN * SHW / 2).toFixed(1)}), k=smoothstep(H+sp+4.,H-sp,hy)*step(1.,H);
   sky=mix(sky,mix(vec3(.10,.12,.14)*uHor*2.,uFogC,1.-exp(-t*t*uFogD*uFogD*1.4)),k*.8*(1.-uDk*.6)); vec3 hc=B.b<.36?vec3(1.,.70,.42):B.b<.80?vec3(.72,.84,1.):mix(vec3(.6),.5+.5*cos(6.2832*(B.b*9.+vec3(0.,.33,.67))),.7); { float cx=fract(tu.x*64.)-.5+s.x*.9; k*=exp(-cx*cx*(9.+30.*fract(B.b*7.)))*(.35+.65*fract(B.b*23.)); } sky+=uDk*hc*k*(B.g*.55*exp(-hy*.02)+.9*exp(-hy*.35)*step(.35,B.g))*exp(-t*.0012);
   // the lit edge of the deck above
   float xe=vL.x>${CX.toFixed(2)}?${ER.toFixed(2)}:${EL.toFixed(2)}, td=(xe-vL.x)/r.x; if(td>0.){ float y=R.y*td; sky+=uDk*vec3(.62,.62,1.)*.9*exp(-abs(y-8.5)*.9)*exp(-td*.02); }
   vec3 c=uDeep*(.7+.6*b.x+.3)+0.; c=mix(c,sky,F); c+=uSunC*(pow(max(dot(R,uSun),0.),220.)*3.+pow(max(dot(R,uSun),0.),24.)*.05)*F*1.6; float f=1.-exp(-uFogD*uFogD*D*D); gl_FragColor=vec4(mix(c,uFogC,f),1.); }` });
function waveTex() { // slopes of tileable ripples
  const N = 128, h = new Float32Array(N * N), d = new Uint8Array(N * N * 4), r = rng(77), W = []; for (let i = 0; i < 26; i++) { const k = 2 + i * .55, a = r() * 6.283; W.push([Math.round(Math.cos(a) * k), Math.round(Math.sin(a) * k), r() * 6.283, 1 / Math.pow(k, .9)]); }
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { let s = 0; for (const [u, v, p, a] of W) s += (1 - Math.abs(Math.sin((u * x + v * y) / N * Math.PI + p / 2))) * a; h[y * N + x] = s; }
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { const i = y * N + x, gx = h[y * N + (x + 1) % N] - h[y * N + (x + N - 1) % N], gy = h[(y + 1) % N * N + x] - h[(y + N - 1) % N * N + x]; d[i * 4] = Math.max(0, Math.min(255, 128 + gx * 230)); d[i * 4 + 1] = Math.max(0, Math.min(255, 128 + gy * 230)); d[i * 4 + 3] = 255; }
  const t = new THREE.DataTexture(d, N, N); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = true; t.anisotropy = 8; t.needsUpdate = true; return t;
}

/* ================= module ================= */
export async function create(ctx) {
  const { scene, path, renderer } = ctx, root = new THREE.Group(); root.name = 'skyway'; scene.add(root);
  const C3 = () => new THREE.Color(), shore = new Uint8Array(SHN * 2 * 4), tShore = new THREE.DataTexture(shore, SHN, 2); tShore.minFilter = tShore.magFilter = THREE.NearestFilter; tShore.needsUpdate = true;
  { const r = rng(4242); for (let j = 0; j < 2; j++) for (let i = 0; i < SHN; i++) { const x = (i + .5 - SHN / 2) / SHN * 2, pk = Math.exp(-(((x - (j ? .34 : -.30)) / .16) ** 2)) + .8 * Math.exp(-(((x + (j ? .42 : -.38)) / .13) ** 2)), k = (j * SHN + i) * 4; const h = r() < .06 ? 0 : 14 + r() * 22 + pk * (30 + r() * 62); shore[k] = Math.min(255, h / 130 * 255); shore[k + 1] = (r() < .4 ? .25 : .4 + r() * .6) * 255; shore[k + 2] = r() * 255; shore[k + 3] = 255; } }
  const U = { uNight: { value: 0 }, uDk: { value: 0 }, uT: { value: 0 }, tWord: { value: wordTex() } };
  const E = { ...U, uSun: { value: new THREE.Vector3(0, 1, 0) }, uSunC: { value: C3() }, uAmb: { value: C3() }, uHor: { value: C3() }, uMid: { value: C3() }, uFogC: { value: C3() }, uDeep: { value: C3() }, uFogD: { value: .001 }, uCS: { value: new THREE.Vector2(1, 0) }, uPix: { value: .001 }, tNrm: { value: waveTex() }, tShore: { value: tShore } };
  const mat = solidMat(U, false), matF = solidMat(U, true);
  const gnd = (s, x) => { const f = ctx.modules.road?.groundY, y = f ? f(s, x) : 0; return Number.isFinite(y) ? y : 0; };

  /* pools */
  const slots = []; for (let k = 0; k < NC; k++) { const b = new Buf(VMAX), m = new THREE.Mesh(b.g, k ? mat : matF); b.g.setDrawRange(0, 0); m.receiveShadow = true; m.frustumCulled = false; root.add(m); slots.push({ k, c: -1, b, m, job: null, ready: false, trees: new Float32Array(48 * 6), nt: 0, gn: 0, org: new THREE.Vector3() }); }
  const gA = new THREE.InstancedBufferAttribute(new Float32Array(GL * NC * 4), 4), gB = new THREE.InstancedBufferAttribute(new Float32Array(GL * NC * 4), 4), gG = new THREE.InstancedBufferGeometry(); gG.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3)); gG.setIndex([0, 1, 2, 0, 2, 3]); gG.setAttribute('iA', gA); gG.setAttribute('iB', gB); gG.instanceCount = GL * NC;
  const gM = glowMat(U); gM.side = THREE.DoubleSide; const glow = new THREE.Mesh(gG, gM); glow.frustumCulled = false; glow.renderOrder = 5; root.add(glow);
  const NCAB = 96, CSEG = 5, cP = new Float32Array(NCAB * (CSEG + 1) * 2 * 3), cD = new Float32Array(NCAB * (CSEG + 1) * 2 * 4), cG = new THREE.BufferGeometry(); cG.setAttribute('position', new THREE.BufferAttribute(cP, 3)); cG.setAttribute('aDir', new THREE.BufferAttribute(cD, 4)); { const I = []; for (let c = 0; c < NCAB; c++) for (let j = 0; j < CSEG; j++) { const a = (c * (CSEG + 1) + j) * 2; I.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); } cG.setIndex(I); }
  const cables = new THREE.Mesh(cG, cableMat(E)); cables.frustumCulled = false; cables.renderOrder = 4; root.add(cables);
  const water = new THREE.Mesh(new THREE.PlaneGeometry(2600, 660).rotateX(-Math.PI / 2), waterMat(E)); water.frustumCulled = false; root.add(water);
  // trees share the geometry and material of scenery.js (picked up once it has some)
  const TN = 110, dum = new THREE.BufferGeometry(); dum.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(9), 3)); const trees = [0, 1].map(i => { const t = new THREE.InstancedMesh(dum, mat, TN); t.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(TN * 3), 3); t.frustumCulled = false; t.count = 0; t.visible = false; t.castShadow = !i; return t; }); let haveTrees = false;
  function findTrees() { const L = []; ctx.modules.scenery?.group?.traverse(o => { if (o.isInstancedMesh && o.material.map && !o.material.defines?.FAR_FADE) L.push(o); }); if (!L.length) return; L.sort((a, b) => b.geometry.index.count - a.geometry.index.count); trees[0].geometry = L[0].geometry; trees[1].geometry = L[L.length - 1].geometry; trees[0].material = trees[1].material = L[0].material; haveTrees = L[0].geometry !== L[L.length - 1].geometry; treeCell = NaN; root.add(trees[0], trees[1]); }

  /* ================= building ================= */
  const org = new THREE.Vector3(), P = new THREE.Vector3(), Q = new THREE.Vector3(); let sl, b, R;
  const rnd = (a, z) => a + R() * (z - a), pick = a => a[R() * a.length | 0];
  const at = (s, x, y = 0) => { path.pos(s, x, y, P).sub(org); const h = path.heading(s); return { x: P.x, y: P.y, z: P.z, cs: Math.cos(h), sn: Math.sin(h) }; };
  function glowAt(o, x, y, z, size, c, k = 1, type = 0) { if (sl.gn >= GL) return; const i = sl.k * GL + sl.gn++; gA.setXYZW(i, org.x + o.x + x * o.cs - z * o.sn, org.y + o.y + y, org.z + o.z + x * o.sn + z * o.cs, size); gB.setXYZW(i, c[0] * k, c[1] * k, c[2] * k, type); }
  const pt = (s, x, y) => { path.pos(s, x, y, P).sub(org); return [P.x, P.y, P.z]; }, ID = { x: 0, y: 0, z: 0, cs: 1, sn: 0 };
  const quad = (a, c, d, e, uv) => b.q(...a, ...c, ...d, ...e, uv);
  const COOL = [.72, .80, 1.15], WARM = [1.2, .74, .36], RED = [1.5, .10, .05];

  const GLASSW = [0x8b9094, 0x6f7478, 0xa7a9a6, 0x55595d], STONE = [0xc9bda8, 0xb5a68f, 0xd6d0c4, 0x9a8f80, 0xa87f63, 0x8d9298];
  function roofBits(S, y, seed, k, ox, oz, h) {
    b.kind(SOLID, seed).col(0x6d6c69, .7); b.cap(S, y, ox, oz, k); b.col(0x8c8f90, .8); const w = Math.abs(S[1][0]) * k; b.box(ox, y, oz, w * .9, 4.2, w * .8, 4);
    if (h > 80) { b.kind(SOLID, seed, 1).col(0xc7cacc); b.box(ox + w * .2, y + 4.2, oz, .35, h * .16, .35, 3); glowAt(b.o, ox + w * .2, y + 4.4 + h * .16, oz, 1.7, RED, 1, 4); }
  }
  function crownLight(S, y, seed, k, ox, oz, keep) { b.kind(SOLID, seed).col(seed > .82 ? 0x4d7dff : seed > .64 ? 0xffb070 : 0xe8efff, 1, seed > .55 ? .80 : .97); b.ledge(S, y, .35, .3, keep, ox, oz, k); }
  function fins(S, y0, y1, step, d, keep, ox = 0, oz = 0) { // upright blades, proud of the glass
    const L = S[S.length - 1][4], n = Math.floor(L / step); let i = 0;
    for (let j = 0; j < n; j++) { const u = (j + .5) * L / n; while (S[i + 1][4] < u) i++; const a = S[i], c = S[i + 1], t = (u - a[4]) / Math.max(.01, c[4] - a[4]), nx = a[2] + (c[2] - a[2]) * t, nz = a[3] + (c[3] - a[3]) * t; if (!keep(nx * 2, nz * 2)) continue;
      const x = a[0] + (c[0] - a[0]) * t + ox, z = a[1] + (c[1] - a[1]) * t + oz, tx = nz * .09, tz = -nx * .09, X = x + nx * d, Z = z + nz * d;
      b.q(X - tx, y0, Z - tz, X + tx, y0, Z + tz, X + tx, y1, Z + tz, X - tx, y1, Z - tz); b.q(x - tx, y0, z - tz, X - tx, y0, Z - tz, X - tx, y1, Z - tz, x - tx, y1, z - tz); b.q(X + tx, y0, Z + tz, x + tx, y0, z + tz, x + tx, y1, z + tz, X + tx, y1, Z + tz); }
  }
  // upright LED or neon panel standing out over the pavement, seen head-on by the rider; both faces
  function blade(o, x, y, z, w, h, neon, seed) {
    b.fr(o).kind(SOLID, .5, 1).col(0x24262a); b.box(x, y - .15, z - .2, w + .3, h + .3, .36); b.box(x, y + h * .2, z - .2, w + 3, .16, .16, 5); b.box(x, y + h * .8, z - .2, w + 3, .16, .16, 5);
    const c = hueC(seed); if (neon === undefined) { b.kind(LED, seed, h, 0, w); b.q(x - w / 2, y, z, x + w / 2, y, z, x + w / 2, y + h, z, x - w / 2, y + h, z, [0, 0, w, h]); }
    else { const u = tallUV(neon); b.kind(NEON, R()); b.R = Math.max(20, c[0] * 255); b.G = Math.max(14, c[1] * 210); b.B = c[2] * 255; b.A = 255; b.q(x - w / 2, y, z, x + w / 2, y, z, x + w / 2, y + h, z, x - w / 2, y + h, z, u); }
    glowAt(o, x, .3, z + 2, neon === undefined ? 11 : 6, c, neon === undefined ? .16 : .10, 1);
  }
  function roofName(o, x, y, z, w, i, seed) { const u = wideUV(i), c = hueC(seed), h = w / 4; b.kind(NEON, .3); b.R = 90 + c[0] * 165; b.G = 90 + c[1] * 165; b.B = 90 + c[2] * 165; b.A = 255; b.q(x - w / 2, y, z, x + w / 2, y, z, x + w / 2, y + h, z, x - w / 2, y + h, z, u); }
  let resi = 0;
  function* lot(s, sd, len, n) {
    const D = 30, o = at(s, (sd > 0 ? RX : LX) + sd * D / 2, 0), f = -sd * D / 2, seed = R(), keep = (nx, nz) => nx * sd < .9 && nz > -1.2; b.fr(o); // f = local x of the face on the road
    /* podium */
    const np = 1 + (R() * 3 | 0), ph = 6 + np * 4.3, rc = R() < .45 ? 5 : .1, S = rrect(D, len, rc, 5), base = gnd(s, (sd > 0 ? RX : LX)) - 3;
    b.kind(SHOP, seed, 6, 6, 5.8).col(0x5c5e60); b.wall(S, base, 0, keep); b.wall(S, 0, 6, keep); const led = R() < .5 && len > 32;
    b.kind(pick([SLAB, RIB, PUNCH]), R(), ph, 4.3, 3).col(pick(GLASSW)); b.wall(S, 6, ph, keep); b.kind(SOLID, .5, 1).col(0x3a3d40); b.ledge(S, 5.7, .42, .5, keep); b.kind(SOLID, .5).col(0xffd7a6, 1, .6); b.ledge(S, 5.62, .08, .42, keep);
    b.kind(SOLID, .4).col(0x8f9295); b.ledge(S, ph - .1, .9, .25, keep); b.col(0x5f615f, .8); b.cap(S, ph + .55); // roof garden
    for (let i = 0; i < 3; i++) tree(s + rnd(-len / 2 + 4, len / 2 - 4), (sd > 0 ? RX : LX) + sd * rnd(2, 4), ph + .5, rnd(3, 4.6));
    yield;
    /* glass canopy over the doors */
    { const z = rnd(-len / 4, len / 4), x = f - sd * 1.6; b.kind(SOLID, .5, 1).col(0x2b2e31); b.box(x, 4.3, z, 3.2, .22, 9, 5); b.kind(SOLID, .5).col(0xffe6c4, 1, .82); b.q(x - 1.4, 4.28, z - 4.2, x + 1.4, 4.28, z - 4.2, x + 1.4, 4.28, z + 4.2, x - 1.4, 4.28, z + 4.2); glowAt(o, x - sd * 1, .3, z, 8, WARM, .10, 1); }
    /* tower */
    const h0 = ph + .5, type = resi > 1 && n === 4 ? 0 : n, fh = 3.8, w = rnd(21, 25), d = Math.min(len - 5, rnd(24, 36)), ox = sd * rnd(.5, 2.4), ts = R(); let H = (15 + R() * R() * 31 | 0) * fh + h0, top = H, S1;
    const glassK = () => b.kind(pick([SLAB, SLAB, RIB]), ts, H, fh, pick([1.5, 1.8, 3])).col(pick(GLASSW));
    if (type === 0) { // smooth curved glass with sun-shading ledges
      S1 = rrect(w, d, rnd(6, 10), 7); glassK(); b.wall(S1, h0, H, keep, ox); b.kind(SOLID, .5, 1).col(0xb9bec2); for (let y = h0 + fh * 4; y < H - 4; y += fh * 4) b.ledge(S1, y - .18, .36, .75, keep, ox); crownLight(S1, H - .4, ts, 1, ox, 0, keep); roofBits(S1, H, ts, 1, ox, 0, H);
    } else if (type === 1) { // three setbacks
      let k = 1, y = h0, HH = H; for (const e of [.45, .76, 1]) { const y1 = h0 + (HH - h0) * e; S1 = rrect(w * k, d * k, .1); H = y1; glassK(); b.wall(S1, y, y1, keep, ox); b.kind(SOLID, .5, 1).col(0x9aa0a4); fins(S1, y, y1 + 1.6, 3, .45, keep, ox); crownLight(S1, y1 - .2, ts, 1, ox, 0, keep); b.kind(SOLID, .5).col(0x6d6c69, .7); b.cap(S1, y1, ox); y = y1; k *= .8; yield; } H = HH; roofBits(S1, H, ts, 1, ox, 0, H);
    } else if (type === 2) { // twisting
      S1 = rrect(w * .98, Math.min(d, 27), 3, 3); glassK(); const K = 13, tw = (R() < .5 ? 1 : -1) * rnd(.3, .6), m = S1.length, y = i => h0 + (H - h0) * i / K; if (b.room(m * (K + 1), m * K * 6)) { const o0 = b.nv; for (let i = 0; i <= K; i++) { const a = tw * i / K, c = Math.cos(a), q = Math.sin(a), g = 1 - .12 * i / K; for (const p of S1) b.v((p[0] * c - p[1] * q) * g + ox, y(i), (p[0] * q + p[1] * c) * g, p[2] * c - p[3] * q, 0, p[2] * q + p[3] * c, p[4], y(i)); } for (let i = 0; i < K; i++) for (let j = 0; j < m - 1; j++) { const a = o0 + i * m + j; b.tri(a, a + 1, a + m + 1, a + m); } }
      const c = Math.cos(tw), q = Math.sin(tw), T = S1.map(p => [(p[0] * c - p[1] * q) * .88, (p[0] * q + p[1] * c) * .88, p[2] * c - p[3] * q, p[2] * q + p[3] * c, p[4]]); crownLight(T, H - .4, ts, 1, ox, 0); roofBits(T, H, ts, 1, ox, 0, H);
    } else if (type === 3) { // stone grid with a lantern of fins on top
      S1 = rrect(w, d, .1); b.kind(PUNCH, ts, H, fh, pick([2.6, 3.4])).col(pick(STONE)); b.wall(S1, h0, H, keep, ox); b.kind(SOLID, .5).col(pick(STONE), .95); fins(S1, h0, H + 1, 6.8, .7, keep, ox); const S2 = rrect(w - 5, d - 5, .1); b.kind(SOLID, ts).col(ts > .5 ? 0xffb878 : 0xbfd4ff, 1, .80); b.wall(S2, H, H + 8, keep, ox); b.kind(SOLID, .5, 1).col(0x3c3f43); fins(S2, H, H + 9, 1.6, .8, keep, ox); top = H + 8; b.ledge(S1, H - .2, 1.2, .4, keep, ox); roofBits(S2, top, ts, 1, ox, 0, H);
    } else if (type === 4) { // flats: a balcony round every floor
      resi++; S1 = rrect(w, d, 4.5, 4); H = Math.min(H, h0 + 34 * fh); top = H; b.kind(PUNCH, ts, H, fh, 4.2).col(pick([0xdedbd4, 0xcfc8bc, 0xb9b4ac])); b.wall(S1, h0, H, keep, ox); let i = 0; const hide = nx => nx * sd < .3; for (let y = h0 + fh; y < H - 1; y += fh) { b.kind(SOLID, .5).col(0xe4e2dc, .95); b.ledge(S1, y - .24, .26, 1.5, hide, ox); if (y < 60) { b.kind(SOLID, .5, 1).col(0x8fa3ab, .8); b.ledge(S1, y + .02, 1.0, 1.42, hide, ox, 0, 1, false); } if (++i % 9 === 0) yield; } crownLight(S1, H - .3, ts, 1, ox, 0, keep); roofBits(S1, H, ts, 1, ox, 0, H);
    } else { // two interlocked blades, one glass, one dark, a lit slot between
      const w2 = w * .56, g = d / 2 - 1; S1 = rrect(w, g, .1); glassK(); b.wall(S1, h0, H, keep, ox, d / 4 + .5); crownLight(S1, H - .4, ts, 1, ox, d / 4 + .5, keep); roofBits(S1, H, ts, 1, ox, d / 4 + .5, H);
      const H2 = H * .8, S2 = rrect(w + 3, g, .1); H = H2; b.kind(RIB, R(), H2, fh, 3).col(pick(STONE), .8); b.wall(S2, h0, H2, keep, ox, -d / 4 - .5); b.kind(SOLID, .5).col(0xc8dcff, 1, .82); b.wall(rrect(w2, 3, .1), h0, H2, keep, ox); b.kind(SOLID, .5).col(0x6d6c69, .7); b.cap(S2, H2, ox, -d / 4 - .5); b.kind(SOLID, .5, 1).col(0x474b50); fins(S2, h0, H2 + 1.5, 3.4, .5, keep, ox, -d / 4 - .5);
    }
    yield;
    /* screens and signs */
    b.fr(o); if (led) { // LED wall round the podium corner nearest to the rider, over the shops
      const W = Math.min(26, len - 6), hh = ph + 7 - 6.6, q = R(), x = f - sd * .7, z1 = len / 2 - 2, z0 = z1 - W; b.kind(SOLID, .5, 1).col(0x1b1d20); b.box(f - sd * .25, 6.4, (z0 + z1) / 2, .8, hh + .4, W + .4); b.kind(LED, q, hh, 0, W); sd > 0 ? b.q(x, 6.6, z0, x, 6.6, z1, x, 6.6 + hh, z1, x, 6.6 + hh, z0, [0, 0, W, hh]) : b.q(x, 6.6, z1, x, 6.6, z0, x, 6.6 + hh, z0, x, 6.6 + hh, z1, [0, 0, W, hh]);
      const c = hueC(q); glowAt(o, f - sd * 5, .32, (z0 + z1) / 2, 15, c, .15, 1); if (sd > 0) glowAt(o, f - sd * 13, .06, (z0 + z1) / 2, 12, c, .045, 1); }
    { const z = len / 2 - 3.5, big = !led && R() < .55; if (big) blade(o, f - sd * 3.4, 8.2, z, 4.4, rnd(11, 16), undefined, R()); else blade(o, f - sd * 2.6, 7.4, z, 2.4, 9.6, R() * 16 | 0, R()); if (R() < .6) blade(o, f - sd * 2.3, 7, -len / 6, 1.9, 7.6, R() * 16 | 0, R()); }
    if (H > 60 && R() < .7 && type !== 2) roofName(o, ox, H - 7, (type === 5 ? d / 2 - .2 : d / 2) + .9, Math.min(w - 4, 17), R() * 16 | 0, R());
    if (R() < .5 && type !== 2 && type !== 4) { const q = R(), W = w * .62, hh = rnd(16, 26), z = d / 2 + (type === 5 ? .1 : .8); b.kind(SOLID, .5, 1).col(0x1b1d20); b.box(ox, h0 + 5, z - .35, W + .5, hh + .5, .7); b.kind(LED, q, hh, 0, W); b.q(ox - W / 2, h0 + 5.2, z + .05, ox + W / 2, h0 + 5.2, z + .05, ox + W / 2, h0 + 5.2 + hh, z + .05, ox - W / 2, h0 + 5.2 + hh, z + .05, [0, 0, W, hh]); }
    yield;
  }
  function tree(s, x, y, h) { if (sl.nt >= 48) return; const T = sl.trees, i = sl.nt++ * 6; path.pos(s, x, y, P); T[i] = P.x; T[i + 1] = P.y; T[i + 2] = P.z; T[i + 3] = h; T[i + 4] = R() * 6.28; T[i + 5] = s; }
  function skybridge(s) {
    const o = at(s, 0), y = 14.6, x0 = LX - 3, x1 = RX + 3, L = x1 - x0, cx = (x0 + x1) / 2; b.fr(o); const g = (z, dir) => { b.kind(SLAB, .47, 99, 4.6, 2.4).col(0xa9afb3); dir > 0 ? b.q(x0, y + .7, z, x1, y + .7, z, x1, y + 5.3, z, x0, y + 5.3, z, [0, 0, L, 4.6]) : b.q(x1, y + .7, z, x0, y + .7, z, x0, y + 5.3, z, x1, y + 5.3, z, [0, 0, L, 4.6]); };
    g(2.9, 1); g(-2.9, -1); b.kind(SOLID, .5, 1).col(0xd4d8da); b.box(cx, y, 0, L, .7, 6.4); b.box(cx, y + 5.3, 0, L, .5, 6.6); for (let i = 0; i < 9; i++) { const a = x0 + i * L / 9, c = a + L / 9, z = 3.15, t = i & 1; b.q(a, y + (t ? 5.2 : .5), z, a + .4, y + (t ? 5.2 : .5), z, c + .4, y + (t ? .5 : 5.2), z, c, y + (t ? .5 : 5.2), z); if (t) { b.q(c, y + .5, z, c + .4, y + .5, z, a + .4, y + 5.2, z, a, y + 5.2, z); } }
    b.kind(SOLID, .5).col(0xdfe9ff, 1, .45); for (const z of [-2.4, 2.4]) b.q(x0, y - .02, z - .1, x1, y - .02, z - .1, x1, y - .02, z + .1, x0, y - .02, z + .1);
    // ticker on the edge the rider sees
    b.kind(SOLID, .5, 1).col(0x17191c); b.box(cx, y - 1.7, 3.35, 40, 1.9, .3); b.kind(LED, R(), 1.6, 1, 39.4); b.q(cx - 19.7, y - 1.55, 3.55, cx + 19.7, y - 1.55, 3.55, cx + 19.7, y + .05, 3.55, cx - 19.7, y + .05, 3.55, [0, 0, 39.4, 1.6]);
  }
  function* downtown(S0, a) {
    const bridges = [286, 606].map(v => a.a + v), LOT = [[52, 48, 50], [44, 38, 40, 28], [50, 52, 48], [36, 46, 34, 34]]; resi = 0; let k = Math.round(S0 / CL);
    /* pavements: from the wall to the shops, ramped down to the plain ground at the ends of the area */
    b.fr(ID); const lift = s => Math.min(1, Math.min(s - a.a, a.b - s) / 14), Y = (s, x) => { const t = Math.max(0, lift(s)), g = gnd(s, x) - .05; return g + (.18 - g) * t; };
    for (const [x0, x1, sd] of [[11.32, RX + 2, 1], [-30.02, LX - 2, -1]]) { b.kind(PAVE, .5).col(0x77756f); for (let s = S0; s < S0 + CL; s += 8) { const A = pt(s, x0, Y(s, x0)), B = pt(s, x1, Y(s, x1)), C = pt(s + 8, x1, Y(s + 8, x1)), Dd = pt(s + 8, x0, Y(s + 8, x0)), w = Math.abs(x1 - x0) - 2; sd > 0 ? quad(B, C, Dd, A, [w * 0 - 2, s - S0, -2, s - S0]) : quad(A, Dd, C, B, [w, s - S0, w, s - S0]);
        const n = b.nv - 4, U2 = b.u, u = sd > 0 ? [-2, -2, w, w] : [w, w, -2, -2], v = [s, s + 8, s + 8, s]; for (let j = 0; j < 4; j++) { U2[(n + j) * 2] = u[j]; U2[(n + j) * 2 + 1] = v[j] - S0; } } } yield;
    for (const sd of [1, -1]) {
      let s = S0 + 1; const L = LOT[(k * 2 + (sd > 0 ? 0 : 1)) % 4]; let last = -1; for (let i = 0; i < L.length; i++) { const len = L[i] - 4; let n; do n = R() * 6 | 0; while (n === last); last = n; yield* lot(s + len / 2 + 1, sd, len, n); s += L[i] + (CL - 2 - L.reduce((x, y) => x + y)) / L.length; }
      /* second row: plain tall towers closing the gaps */
      for (let i = 0; i < 4; i++) { const m = S0 + 20 + i * 40 + rnd(-7, 7), x = (sd > 0 ? 76 : -95) + sd * rnd(0, 26), o = at(m, x, gnd(m, x) - 3), H = rnd(70, 178), S = rrect(rnd(22, 30), rnd(22, 32), R() < .4 ? 6 : .1, 4), ts = R(); b.fr(o).kind(pick([SLAB, RIB, PUNCH]), ts, H, 3.8, 3).col(pick([...GLASSW, ...STONE])); b.wall(S, 0, H, (nx, nz) => nx * sd < .9 && nz > -1.2); if (R() < .5) { const S2 = rrect(16, 16, .1); b.kind(SLAB, ts, H + 16, 3.8, 3); b.wall(S2, H, H + 16); roofBits(S2, H + 16, ts, 1, 0, 0, H); } crownLight(S, H - .5, ts, 1, 0, 0); roofBits(S, H, ts, 1, 0, 0, H); } yield;
      /* kerb: trees in planters, lamps, shelters with a lit poster */
      const xk = sd > 0 ? 13.4 : -32.1; for (let i = 0; i < 13; i++) { const q = S0 + 6 + i * 12.3; if (lift(q) < .9 || bridges.some(v => Math.abs(v - q) < 6)) continue;
        if (i % 4 === 2) { const o = at(q, xk); b.fr(o).kind(SOLID, .5, 1).col(0x2e3134); b.box(0, 0, 0, .2, 7.2, .2, 3); b.box(sd * .9, 7.2, 0, 2.6, .12, .24, 5); b.kind(SOLID, .5).col(0xf2f4ff, 1, .1); b.box(sd * 1.7, 7.12, 0, .8, .08, .2, 5); glowAt(o, sd * 1.7, 7.05, 0, 1.0, COOL, .75); glowAt(o, sd * 1.4, .3, 0, 7, COOL, .11, 1); }
        else { const o = at(q, xk); b.fr(o).kind(SOLID, .5).col(0x5e605e); b.box(0, 0, 0, 1.7, .75, 1.7, 4); tree(q, xk, .6, rnd(5, 7.2)); } }
      if (k % 2 === (sd > 0 ? 0 : 1)) { const q = S0 + 96, o = at(q, sd > 0 ? 14.9 : -33.4); if (lift(q) > .9) { b.fr(o).kind(SOLID, .5, 1).col(0x33373b); b.box(0, 2.7, 0, 2, .16, 6.5, 5); for (const z of [-3, 3]) b.box(sd * .8, 0, z, .12, 2.7, .12, 3); b.box(0, .2, 3.3, 1.5, 2.5, .2); const e = R(); b.kind(LED, e, 2.1, 0, 1.3); b.q(-.65, .4, 3.42, .65, .4, 3.42, .65, 2.5, 3.42, -.65, 2.5, 3.42, [0, 0, 1.3, 2.1]); b.kind(SOLID, .5).col(0xfff0da, 1, .84); b.q(-.9, 2.68, -3, .9, 2.68, -3, .9, 2.68, 3, -.9, 2.68, 3); } } yield;
    }
    for (const v of bridges) if (v >= S0 && v < S0 + CL) skybridge(v);
  }

  /* ---- the bridge ---- */
  const AF = { a: -1, W: 0, o: new THREE.Vector3(), h: 0, cs: 1, sn: 0 }; // frame of the river: origin at mid bridge on the water, x across, z back
  function river(a) {
    if (AF.a === a.a) return; AF.a = a.a; let hi = -1e9, lo = 1e9; for (let s = a.a + 110; s <= a.b - 110; s += 10) { const e = path.elev(s); hi = Math.max(hi, e); lo = Math.min(lo, e); } AF.W = Math.min(hi - 10.25, lo - 5);
    path.pos(a.a + 400, 0, 0, AF.o); AF.o.y = AF.W; path.pos(a.a + 130, 0, 0, P); path.pos(a.a + 670, 0, 0, Q); AF.h = Math.atan2(Q.x - P.x, -(Q.z - P.z)); AF.cs = Math.cos(AF.h); AF.sn = Math.sin(AF.h);
    water.position.copy(AF.o); water.rotation.y = -AF.h; water.updateMatrixWorld(); E.uCS.value.set(AF.cs, AF.sn);
    let n = 0; const T = new THREE.Vector3(), add = (A, B, i) => { T.copy(B).sub(A).normalize(); for (let j = 0; j <= CSEG; j++) for (const sg of [-1, 1]) { const k = n++, t = j / CSEG; cP[k * 3] = A.x + (B.x - A.x) * t; cP[k * 3 + 1] = A.y + (B.y - A.y) * t; cP[k * 3 + 2] = A.z + (B.z - A.z) * t; cD[k * 4] = T.x; cD[k * 4 + 1] = T.y; cD[k * 4 + 2] = T.z; cD[k * 4 + 3] = sg * (1 + t); } };
    for (const p of PYL) { const s = a.a + p, h = path.heading(s); for (const sd of [1, -1]) for (const dir of [1, -1]) for (let i = 0; i < 12; i++) { path.pos(s + dir * (22 + i * 11.5), sd > 0 ? ER : EL, .5, P); path.pos(s, CX + sd * 1.5, 83 + i * 3.1, Q); Q.x += Math.sin(h) * dir * 1.6; Q.z -= Math.cos(h) * dir * 1.6; add(P, Q, i); } }
    cG.attributes.position.needsUpdate = cG.attributes.aDir.needsUpdate = true;
  }
  // tapered shaft through sections [y, x centre, width, depth] with chamfered corners
  function shaft(L, skip) {
    for (let j = 0; j < L.length - 1; j++) { const [y0, c0, w0, d0] = L[j], [y1, c1, w1, d1] = L[j + 1], sec = (c, w, d) => { const x = w / 2, z = d / 2, q = Math.min(w, d) * .2; return [[-x + q, z], [x - q, z], [x, z - q], [x, -z + q], [x - q, -z], [-x + q, -z], [-x, -z + q], [-x, z - q]].map(e => [c + e[0], e[1]]); }, A = sec(c0, w0, d0), B = sec(c1, w1, d1); let u = 0;
      for (let i = 0; i < 8; i++) { const e = (i + 1) % 8, l = Math.hypot(A[e][0] - A[i][0], A[e][1] - A[i][1]); b.q(A[i][0], y0, A[i][1], A[e][0], y0, A[e][1], B[e][0], y1, B[e][1], B[i][0], y1, B[i][1], [u, y0, u + l, y1]); u += l; } }
  }
  const LEG = [[0, 24.7, 4.2, 6.6], [16, 24.7, 3.9, 6.2], [22, 24.2, 3.8, 6.1], [34, 20.4, 3.6, 5.8], [50, 13.6, 3.4, 5.4], [66, 6.6, 3.3, 5.2], [79, 1.7, 3.4, 5.2]];
  function* pylon(s) {
    const o = at(s, CX), dn = AF.W - path.elev(s) - 3; b.fr(o).kind(PYLON, .4).col(0xd9d7d0);
    for (const sd of [1, -1]) { b.kind(PYLON, .4).col(0xd9d7d0); shaft([[dn, sd * 24, 5.4, 8.4], ...LEG.map(e => [e[0], sd * e[1], e[2], e[3]])]); b.col(0xa9a69e); shaft([[dn - 2, sd * 24, 13, 17], [dn + 5, sd * 24, 12, 16]]); b.cap(rrect(9.6, 13, .1), dn + 5, sd * 24, 0); // legs and pile caps
      // line of light up both faces of each leg
      b.kind(SOLID, .5).col(0x9aa4ff, 1, .55); for (const z of [1, -1]) for (let j = 0; j < LEG.length - 1; j++) { const [y0, x0, , d0] = LEG[j], [y1, x1, , d1] = LEG[j + 1], e = .11; if (z > 0) b.q(sd * x0 - e, y0, d0 / 2 + .06, sd * x0 + e, y0, d0 / 2 + .06, sd * x1 + e, y1, d1 / 2 + .06, sd * x1 - e, y1, d1 / 2 + .06); }
      for (const z of [1, -1]) { glowAt(o, sd * 22, 1.2, z * 5, 1.6, COOL, .8); glowAt(o, sd * 24, dn + 3.2, z * 9, 2, COOL, .7, 2); } yield; }
    b.kind(PYLON, .6).col(0xd9d7d0); shaft([[76, 0, 6.2, 5.4], [84, 0, 5, 5], [120, 0, 3.6, 4], [124, 0, 1.6, 2]]); b.kind(SOLID, .5, 1).col(0xc7cacc); b.box(0, 124, 0, .3, 7, .3, 3); glowAt(o, 0, 131, 0, 2.6, RED, 1.2, 4); glowAt(o, 0, 80, 3, 2, RED, .8, 4);
    // portal beam over the road: haunched, lit from inside its soffit; and the beam that carries the deck
    b.kind(PYLON, .3).col(0xd2d0c8); const X = 23.4; for (const z of [1, -1]) { const N = 10; for (let i = 0; i < N; i++) { const f = t => 19.2 - 3.2 * Math.pow(Math.abs(t * 2 - 1), 3), t0 = i / N, t1 = (i + 1) / N, a = -X + t0 * 2 * X, c = -X + t1 * 2 * X; if (z > 0) { b.q(a, f(t0), 2.2, c, f(t1), 2.2, c, 22, 2.2, a, 22, 2.2, [a, 5, c, 9]); b.q(a, f(t0), -2.2, c, f(t1), -2.2, c, f(t1), 2.2, a, f(t0), 2.2, [a, 2, c, 6]); } else b.q(c, f(t1), -2.2, a, f(t0), -2.2, a, 22, -2.2, c, 22, -2.2, [a, 5, c, 9]); } }
    b.q(-X, 22, 2.2, X, 22, 2.2, X, 22, -2.2, -X, 22, -2.2); b.kind(SOLID, .5).col(0x9aa4ff, 1, .35); b.box(0, 21.7, 2.25, 2 * X, .16, .1, 5); b.kind(PYLON, .3).col(0xb9b6ae); b.box(0, -5.6, 0, 48, 2.6, 4.5);
    for (const x of [-15, -5, 5, 15]) glowAt(o, x, 17.6, 0, .8, COOL, .35); yield;
    roofName(o, 0, 19.6, 2.32, 8.4, 4, .62); yield;
  }
  function* cable(S0, a) {
    river(a); const k = Math.round((S0 - a.a) / CL); b.fr(ID);
    /* edge girders with a line of light, cable anchors, small lamps */
    for (const [xi, xo, sd] of [[11.31, 13.1, 1], [-30.01, -31.8, -1]]) for (let s = S0; s < S0 + CL; s += 10) {
      const q = (x0, y0, x1, y1, z) => { const A = pt(s, x0, y0), B = pt(s + 10, x0, y0), C = pt(s + 10, x1, y1), Dd = pt(s, x1, y1); sd > 0 ? quad(B, A, Dd, C) : quad(A, B, C, Dd); }, f = Math.min(1, Math.min(s - a.a, a.b - s - 10) / 60), w = f < 0 ? 0 : 1; if (!w) continue; b.kind(SOLID, .5, 1).col(0xc3c7ca, .9); q(xo, -1.0, xo, -.15); q(xo - sd * .02, -.15, xi, -.12); b.col(0x8b8f92, .7); q(xi, -2.5, xo, -1.0); b.kind(SOLID, .5).col(0x8f98ff, 1, .45); q(xo + sd * .02, -.55, xo + sd * .02, -.42); b.col(0x8d95ff, 1, .82); q(sd > 0 ? 11.17 : -29.87, .62, sd > 0 ? 11.19 : -29.89, .565); q(sd > 0 ? 11.10 : -29.80, .565, sd > 0 ? 11.17 : -29.87, .62); 
      { const A = pt(s, sd > 0 ? 11.06 : -29.76, .57), B = pt(s + 10, sd > 0 ? 11.06 : -29.76, .57), C = pt(s + 10, sd > 0 ? 11.06 : -29.76, .625), Dd = pt(s, sd > 0 ? 11.06 : -29.76, .625); sd > 0 ? quad(A, B, C, Dd) : quad(B, A, Dd, C); } if ((s / 10 | 0) % 4 === 0) yield; }
    for (const p of PYL) for (const sd of [1, -1]) for (const dir of [1, -1]) for (let i = 0; i < 12; i++) { const s = a.a + p + dir * (22 + i * 11.5); if (s < S0 || s >= S0 + CL) continue; const o = at(s, sd > 0 ? ER : EL); b.fr(o).kind(SOLID, .5, 1).col(0xbfc3c6); b.box(0, -.5, 0, .5, 1.1, 1.3, 5); b.kind(SOLID, .5).col(0xdfe4ff, 1, .3); b.box(-sd * .45, .15, 0, .14, .55, .14, 4); if (sd > 0 || i % 2) glowAt(o, -sd * .45, .75, 0, .5, COOL, .55); if (i % 3 === 0 && sd > 0) glowAt(o, 3, AF.W - path.elev(s) + .1, 0, 1.2, COOL, .4, 2); } yield;
    for (const p of PYL) { const s = a.a + p; if (s >= S0 && s < S0 + CL) yield* pylon(s); }
    /* piers in the side spans */
    for (const v of [110, 170, 630, 690]) { const s = a.a + v; if (s < S0 || s >= S0 + CL) continue; const o = at(s, 0), g = Math.min(gnd(s, 20), AF.W - path.elev(s)) - 3; b.fr(o).kind(SOLID, .5).col(0xb9b6ad); for (const x of [2, -20]) b.box(x, g, 0, 3, -2.2 - g, 2, 5); b.box(CX, -4, 0, 40, 1.8, 2.4); }
    yield;
    /* the shore with its skyline: near end in the first chunk, far end in the last */
    if (k === 0 || k === 4) {
      const j = k ? 0 : 1, sg = k ? -1 : 1, rel = (x, z, y = 0) => ({ x: AF.o.x + x * AF.cs - z * AF.sn - org.x, y: AF.o.y + y - org.y, z: AF.o.z + x * AF.sn + z * AF.cs - org.z, cs: AF.cs, sn: AF.sn }), road = x => { let m = 1e9; const w = rel(x, sg * (SHORE + 20)); for (let s = a.a - 40; s <= a.b + 40; s += 20) { path.pos(s, -9, 0, P).sub(org); m = Math.min(m, Math.hypot(P.x - w.x, P.z - w.z)); } return m; };
      for (let i = 0; i < SHN; i++) { const t = (j * SHN + i) * 4, H = shore[t] / 255 * 130, x = (i + .5 - SHN / 2) * SHW, rd = road(x); if (rd < 40) continue; const o = rel(x, sg * (SHORE + 16), -2); b.fr(o);
        b.kind(SOLID, .5).col(0x8a867d); b.box(0, -8, -sg * 13, SHW + .1, 12.5, 3, 5); if (i % 2 === 0) { glowAt(o, 0, 8.6, -sg * 13, 1.4, i % 6 ? COOL : WARM, .8); glowAt(o, 0, 2.1, -sg * 16, 1.6, i % 6 ? COOL : WARM, .5, 2); b.kind(SOLID, .5, 1).col(0x6d7173); b.box(0, 4, -sg * 13, .2, 4.6, .2, 3); }
        if (H > 4) { const ts = R(), w = rnd(17, 24), S = rrect(w, rnd(18, 24), R() < .3 ? 5 : .1, 3), zz = sg * rnd(0, 10); b.kind(pick([SLAB, RIB, PUNCH]), ts, H, 3.8, 3.2).col(pick([...GLASSW, ...STONE])); b.wall(S, -6, H, null, 0, zz); crownLight(S, H - .4, ts, 1, 0, zz); b.kind(SOLID, .5).col(0x6d6c69, .7); b.cap(S, H, 0, zz); if (H > 88) glowAt(o, 0, H + 3, zz, 2, RED, 1, 4); if (sg < 0 && H > 45 && R() < .4) roofName(o, 0, H - 6, zz + 12.6, 15, R() * 16 | 0, R()); }
        if (i % 6 === 5) yield; }
    }
    /* boats */
    if (k === 1 || k === 2 || k === 3) for (let i = 0; i < 3; i++) { const side = R() < .5 ? 1 : -1, x = CX + side * rnd(60, 330), z = 400 - (S0 - a.a + rnd(10, 150)), o = { x: AF.o.x + x * AF.cs - z * AF.sn - org.x, y: AF.o.y - org.y, z: AF.o.z + x * AF.sn + z * AF.cs - org.z, cs: Math.cos(AF.h + 1.2 * R()), sn: 0 }; o.sn = Math.sqrt(1 - o.cs * o.cs); b.fr(o); const L = rnd(16, 30);
      b.kind(SOLID, .5).col(pick([0xe9ebec, 0x27384d, 0x7d2620])); shaft([[-.6, 0, L * .82, 3.6], [1.8, 0, L, 5.4]]); b.col(0x8a6f52); b.box(0, 1.7, 0, L * .8, .15, 4, 4); b.kind(RIB, R(), 9, 2.6, 2).col(0xf0f1f0); b.box(-L * .06, 1.8, 0, L * .55, 2.7, 3.6); b.kind(SOLID, .5).col(0xf0f1f0); b.box(-L * .1, 4.5, 0, L * .3, 2, 2.8); b.col(0xffdca8, 1, .5); b.box(-L * .06, 4.35, 0, L * .56, .1, 3.7, 5);
      glowAt(o, 0, 7.4, 0, 1.4, WARM, .9); glowAt(o, L * .45, 2.6, 0, .8, i & 1 ? [.1, 1.2, .5] : RED, .7); glowAt(o, 0, .1, 0, 2.2, WARM, .65, 2); glowAt(o, L * .35, .1, 0, 1.4, WARM, .4, 2); yield; }
  }

  /* ================= streaming ================= */
  function* build(q) {
    const S0 = q.c * CL, a = path.areas(path.area(S0 + 1), S0 + 1, S0 + 2)[0]; path.pos(S0, 0, 0, q.org); q.b.clear(); q.gn = q.nt = 0;
    const g = path.area(S0 + 1) === 'cable' ? cable(S0, a) : downtown(S0, a); sl = q; b = q.b; org.copy(q.org); q.R = R = rng(q.c * 6151 + 17);
    while (true) { sl = q; b = q.b; org.copy(q.org); R = q.R; if (g.next().done) break; yield; } // several chunks may be under way: restore the context every slice
    yield; q.b.upload(); for (let i = q.gn; i < GL; i++) gA.setW(q.k * GL + i, 0); q.m.position.copy(q.org); q.m.updateMatrixWorld();
  }
  let cell = NaN, treeCell = NaN, warm = 8, cabA = null;
  const up = q => { gA.addUpdateRange(q.k * GL * 4, GL * 4); gB.addUpdateRange(q.k * GL * 4, GL * 4); gA.needsUpdate = gB.needsUpdate = true; };
  const want = []; gA.onUploadCallback = () => gA.clearUpdateRanges(); gB.onUploadCallback = () => gB.clearUpdateRanges();
  function stream(s, all) {
    const c = Math.floor(s / 10);
    if (c !== cell || all) {
      cell = c; want.length = 0; for (let k = Math.max(0, Math.floor((s - 12) / CL)); k * CL < s + 1500 && want.length < NC; k++) if (KINDS[path.area(k * CL + 1)]) want.push(k);
      for (const q of slots) if (q.c >= 0 && !want.includes(q.c)) { q.c = -1; q.job = null; q.ready = false; q.m.visible = false; if (q.gn) { for (let i = 0; i < GL; i++) gA.setW(q.k * GL + i, 0); up(q); } q.gn = 0; treeCell = NaN; }
      for (const k of want) if (!slots.some(q => q.c === k)) { const q = slots.find(q => q.c < 0); if (q) { q.c = k; q.ready = false; q.m.visible = false; q.job = build(q); } }
      cabA = path.areas('cable', Math.max(0, s - 1), s + 950)[0] || null;
    }
    if (slots.some(q => q.job)) { const t0 = performance.now(); for (const k of want) { const q = slots.find(q => q.c === k); while (q?.job) { if (q.job.next().done) { q.job = null; q.ready = true; up(q); treeCell = NaN; if (!all) return show(s); } if (!all && performance.now() - t0 > 1.0) return show(s); } } }
    show(s);
  }
  function show(s) {
    if (warm > 0) return; for (const q of slots) { const a = q.c * CL - s, z = a + CL; q.m.visible = q.ready && a < 950 && z > -12; if (q.ready) q.m.material = z > 780 ? matF : mat; }
    cables.visible = !!cabA && AF.a === cabA.a && cabA.a + 60 - s < 945 && cabA.b - 60 > s; water.visible = !!cabA && AF.a === cabA.a && cabA.a - s < 900; glow.visible = U.uDk.value > 0 && want.length > 0 && want[0] * CL - s < 1000;
    if (haveTrees && Math.floor(s / 12) !== treeCell) { treeCell = Math.floor(s / 12); let n0 = 0, n1 = 0; for (const q of slots) if (q.ready && q.nt && q.c * CL - s < 780) for (let i = 0; i < q.nt; i++) { const T = q.trees, k = i * 6, d = T[k + 5] - s; if (d < -10 || d > 640) continue; const near = d < 85, t = trees[near ? 0 : 1], n = near ? n0++ : n1++; if (n >= TN) continue; const h = T[k + 3], w = h * .95, c = Math.cos(T[k + 4]) * w, e = Math.sin(T[k + 4]) * w, m = t.instanceMatrix.array, j = n * 16; m[j] = c; m[j + 1] = 0; m[j + 2] = -e; m[j + 3] = 0; m[j + 4] = 0; m[j + 5] = h; m[j + 6] = 0; m[j + 7] = 0; m[j + 8] = e; m[j + 9] = 0; m[j + 10] = c; m[j + 11] = 0; m[j + 12] = T[k]; m[j + 13] = T[k + 1]; m[j + 14] = T[k + 2]; m[j + 15] = 1; const v = .7 + .3 * Math.sin(T[k + 4] * 5); t.instanceColor.setXYZ(n, .23 * v, .29 * v, 1.2 * v); }
      trees.forEach((t, i) => { t.count = Math.min(TN, i ? n1 : n0); t.visible = t.count > 0; t.instanceMatrix.needsUpdate = t.instanceColor.needsUpdate = true; }); }
  }
  const sz = new THREE.Vector2();
  return {
    root, slots,
    update(dt, st) {
      U.uT.value = st.t % 3600; renderer.getDrawingBufferSize(sz); E.uPix.value = 2 * Math.tan(ctx.camera.fov * Math.PI / 360) / Math.max(1, sz.y);
      if (!haveTrees && (st.t * 60 | 0) % 20 === 0) findTrees(); if (warm > 0 && !--warm) for (const q of slots) q.m.frustumCulled = true; stream(st.s, false);
    },
    reset(st) { stream(st.s, true); },
    setTheme(t) {
      U.uNight.value = t === 'night' ? 1.45 : t === 'day' ? 0 : 1; U.uDk.value = t === 'night' ? 1 : t === 'day' ? 0 : .6; const T = ctx.modules.sky?.theme; if (!T) return;
      E.uSun.value.copy(T.sunDir); E.uSunC.value.copy(T.sun).multiplyScalar(T.sunI); E.uAmb.value.copy(T.mid).lerp(T.horizon, .5).multiplyScalar(t === 'day' ? 1.1 : .9); E.uHor.value.copy(T.horizon); E.uMid.value.copy(T.mid); E.uFogC.value.copy(T.fog); E.uFogD.value = T.fogD; E.uDeep.value.setRGB(...(t === 'day' ? [.018, .060, .066] : t === 'dusk' ? [.016, .022, .030] : [.0015, .002, .004]));
    },
  };
}
