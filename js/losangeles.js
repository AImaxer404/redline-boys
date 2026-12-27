// losangeles.js: two kinds of area (see path.js AREAS); a run of consecutive zones is one continuous place.
// palms: a sun-bleached boulevard. Tall fan palms, low stucco and googie buildings, painted signs and murals, dry hills with REDLINE on them.
// coast: a cliff highway. Sandstone bluffs with glass houses on the left, a beach, surf and wide ocean on the right, a pier, a lighthouse.
// Everything solid in a 267 m chunk is one merged mesh with one shader ('ex' = kind + seed and three numbers). On top of that per run:
// one hills mesh, one water mesh, one glow draw, and by day a shadow-only draw of the palms beside the rider.
import * as THREE from 'three';
import { rng, canvasTex, smooth, lerp, clamp } from './util.js';

const CL = 800 / 3, NC = 5, GL = 80, VMAX = 60000, HMAX = 42000, KINDS = { palms: 1, coast: 2 };
const WALL = 0, SHOP = 1, GLASS = 2, SOLID = 3, SIGN = 4, TERR = 5, FROND = 6, TILE = 7, LEAF = 8;
const FR = 19, FL = -37.4; // building fronts, right and left
const PI = Math.PI;

/* ================= painted signs, murals and billboards, all in one atlas ================= */
const AW = 2048, AH = 1856, cellUV = (x, y, w, h) => [(x + 2) / AW, 1 - (y + h - 2) / AH, (x + w - 2) / AW, 1 - (y + 2) / AH];
const wideUV = i => cellUV(i % 4 * 512, (i / 4 | 0) * 192, 512, 192), boardUV = i => cellUV(i % 4 * 512, 384, 512, 256), muralUV = i => cellUV(i % 4 * 512, 640, 512, 512), bladeUV = i => cellUV(i % 16 * 128, 1152, 128, 512), miscUV = i => cellUV(i % 4 * 512, 1664, 512, 192);
const W_ = { DINER: 0, MOTEL: 1, RECORDS: 2, WASH: 3, SURF: 4, DONUT: 5, TACOS: 6, THEATRE: 7 };
function signTex() {
  const F = '"Futura","Avenir Next","Trebuchet MS",sans-serif', S = '"Snell Roundhand","Brush Script MT",cursive', B = '"Rockwell","Georgia",serif', K = '"Impact","Avenir Next Condensed","Arial Narrow",sans-serif';
  return canvasTex(AW, AH, g => {
    g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round';
    const cell = (x, y, w, h, bg, fn) => { g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip(); g.translate(x, y); g.fillStyle = bg; g.fillRect(0, 0, w, h); fn(w, h); g.restore(); };
    const T = (t, x, y, z, font, col, max, wt = 700) => { g.fillStyle = col; do { g.font = `${wt} ${z}px ${font}`; z -= 3; } while (max && g.measureText(t).width > max); g.fillText(t, x, y); };
    const star = (x, y, r, n, k, col) => { g.fillStyle = col; g.beginPath(); for (let i = 0; i < n * 2; i++) { const a = i * PI / n - PI / 2, q = i & 1 ? r * k : r; g.lineTo(x + Math.cos(a) * q, y + Math.sin(a) * q); } g.fill(); };
    const wear = (w, h, n = 260) => { const r = rng(w + n); g.globalAlpha = .10; for (let i = 0; i < n; i++) { g.fillStyle = r() < .5 ? '#fff' : '#2a1c12'; g.fillRect(r() * w, r() * h, 1 + r() * 3, 4 + r() * 38); } g.globalAlpha = 1; };
    const edge = (w, h, c, l = 8) => { g.strokeStyle = c; g.lineWidth = l; g.strokeRect(l, l, w - 2 * l, h - 2 * l); };
    [ // wide shop signs
      ['#11646b', (w, h) => { star(74, 84, 62, 8, .28, '#ffd27a'); T('Pink Comet', 300, 78, 100, S, '#ffe9cf', 380); T('D I N E R', 300, 150, 40, F, '#ff9a86', 380); }],
      ['#a03a2a', (w, h) => { T('GOLDEN HOUR', w / 2, 66, 76, F, '#ffe3b0', 460); T('MOTEL  ·  POOL', w / 2, 140, 48, F, '#ffc46a', 440); edge(w, h, '#ffd9a0', 6); }],
      ['#1d1a24', (w, h) => { T('WAX MOON', w / 2, 70, 92, K, '#f3c14e', 460); T('RECORDS & TAPES', w / 2, 144, 44, F, '#f08a6c', 450); }],
      ['#d8d2c2', (w, h) => { g.fillStyle = '#2f7fa0'; g.fillRect(0, 128, w, 64); T('BUBBLE ROCKET', w / 2, 68, 78, K, '#c2432c', 470); T('CAR WASH', w / 2, 161, 48, F, '#f4ecd8', 440); }],
      ['#e4d6b8', (w, h) => { T('Salt & Resin', w / 2, 72, 100, S, '#1e5f78', 470); T('SURF CO.', w / 2, 150, 46, F, '#d0583a', 440); }],
      ['#c8567a', (w, h) => { T('ORBIT DONUTS', w / 2, 80, 84, F, '#fff0da', 470); T('OPEN EARLY', w / 2, 152, 36, F, '#ffd27a', 440); }],
      ['#d9952f', (w, h) => { T('Casa Lumbre', w / 2, 74, 98, S, '#5a1d14', 460); T('TACOS Y MARISCOS', w / 2, 150, 40, B, '#f9edd2', 450); }],
      ['#3a1622', (w, h) => { T('PALMERA', w / 2, 84, 120, B, '#ffd98e', 440); edge(w, h, '#d9635a', 7); T('EST. 1931', w / 2, 158, 26, F, '#e9a77e', 300); }],
    ].forEach(([bg, fn], i) => cell(i % 4 * 512, (i / 4 | 0) * 192, 512, 192, bg, (w, h) => { fn(w, h); wear(w, h, 120); }));
    [ // billboards
      ['#ef8a5a', (w, h) => { const q = g.createLinearGradient(0, 0, 0, h); q.addColorStop(0, '#3a2a5c'); q.addColorStop(.5, '#d9587a'); q.addColorStop(1, '#f7b267'); g.fillStyle = q; g.fillRect(0, 0, w, h); g.fillStyle = '#ffe1a4'; g.beginPath(); g.arc(370, 170, 74, 0, 7); g.fill(); g.fillStyle = '#26142c'; g.fillRect(0, 214, w, 42); T('NEVER', 150, 74, 82, K, '#fff3df', 250); T('GO HOME', 150, 150, 74, K, '#fff3df', 260); T('the motion picture', 150, 196, 28, S, '#ffe1a4', 250); }],
      ['#1a1c20', (w, h) => { g.fillStyle = '#c4261d'; g.beginPath(); g.moveTo(0, 256); g.lineTo(190, 0); g.lineTo(300, 0); g.lineTo(110, 256); g.fill(); T('VANTA RR', 356, 104, 84, K, '#f2efe8', 290); T('built for the last lap', 360, 172, 30, F, '#e4b34c', 270, 500); }],
      ['#6fb7bd', (w, h) => { g.fillStyle = '#e9dcc0'; g.fillRect(0, 196, w, 60); g.fillStyle = '#d2452f'; g.beginPath(); g.roundRect(56, 40, 76, 190, 24); g.fill(); g.fillStyle = '#f4ecd8'; g.fillRect(56, 104, 76, 56); T('miraj', 94, 132, 34, S, '#d2452f', 70); T('Miraj Cola', 330, 96, 88, S, '#7c1d18', 340); T('COLD AS THE PACIFIC', 330, 166, 32, F, '#15424a', 320); }],
      ['#e9dfca', (w, h) => { T('KRLN 98.6', w / 2, 92, 108, K, '#c23f2b', 470); T('west coast after dark', w / 2, 180, 52, S, '#2b3b52', 440); edge(w, h, '#2b3b52', 6); }],
    ].forEach(([bg, fn], i) => cell(i * 512, 384, 512, 256, bg, (w, h) => { fn(w, h); wear(w, h, 160); }));
    [ // murals
      (w, h) => { ['#23315e', '#5a3a78', '#b8456f', '#e8744f', '#f3a65a', '#f7cf86'].forEach((c, i) => { g.fillStyle = c; g.fillRect(0, i * 62, w, 64); }); g.fillStyle = '#fff0c4'; g.beginPath(); g.arc(256, 330, 104, PI, 0); g.fill(); g.fillStyle = '#1d3a55'; g.fillRect(0, 330, w, 182); g.fillStyle = '#f0a05c'; for (let i = 0; i < 9; i++) g.fillRect(256 - 104 + i * 9, 344 + i * 18, 208 - i * 18, 6);
        for (const [x, H, l] of [[70, 330, 20], [150, 250, -12], [420, 360, -26], [474, 270, 14]]) { g.strokeStyle = '#140f1e'; g.lineWidth = 9; g.beginPath(); g.moveTo(x, 512); g.quadraticCurveTo(x, 512 - H / 2, x + l, 512 - H); g.stroke(); g.fillStyle = '#140f1e'; for (let k = 0; k < 13; k++) { const a = k / 13 * 6.283; g.beginPath(); g.moveTo(x + l, 512 - H); g.quadraticCurveTo(x + l + Math.cos(a) * 40, 512 - H + Math.sin(a) * 34 - 16, x + l + Math.cos(a + .12) * 60, 512 - H + Math.sin(a + .12) * 50 + 8); g.quadraticCurveTo(x + l + Math.cos(a + .3) * 34, 512 - H + Math.sin(a + .3) * 28, x + l, 512 - H); g.fill(); } } },
      (w, h) => { g.fillStyle = '#e8d9b6'; g.fillRect(0, 0, w, h); g.fillStyle = '#d5533b'; g.beginPath(); g.arc(370, 130, 78, 0, 7); g.fill(); const C = ['#123c58', '#1f6a84', '#4fa3a8', '#f2ead4']; for (let i = 0; i < 9; i++) { g.fillStyle = C[i % 4]; g.beginPath(); g.moveTo(0, 190 + i * 38); for (let x = 0; x <= w; x += 8) g.lineTo(x, 200 + i * 38 + Math.sin(x * .014 + i * .8) * 46 - 70 * Math.exp(-(((x - 150 - i * 22) / 70) ** 2))); g.lineTo(w, h); g.lineTo(0, h); g.fill(); } },
      (w, h) => { g.fillStyle = '#2b5d5a'; g.fillRect(0, 0, w, h); const r = rng(9); for (let i = 0; i < 26; i++) { const x = r() * w, y = 60 + r() * 420, q = 26 + r() * 46; g.strokeStyle = '#173a34'; g.lineWidth = 6; g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x + 14, y + 90, x - 8, h); g.stroke(); for (let k = 0; k < 5; k++) { g.fillStyle = ['#e8702e', '#f19a3a', '#d8482a'][k % 3]; g.beginPath(); g.ellipse(x + Math.cos(k * 1.257) * q * .5, y + Math.sin(k * 1.257) * q * .42, q * .55, q * .42, k * 1.257, 0, 7); g.fill(); } g.fillStyle = '#3a1a12'; g.beginPath(); g.arc(x, y, q * .18, 0, 7); g.fill(); } },
      (w, h) => { g.fillStyle = '#e0a13c'; g.fillRect(0, 0, w, h); for (let i = 0; i < 24; i++) { g.fillStyle = i & 1 ? '#e0a13c' : '#d9793a'; g.beginPath(); g.moveTo(256, 250); g.arc(256, 250, 520, i * PI / 12, (i + 1) * PI / 12); g.fill(); } g.fillStyle = '#5b2436'; g.beginPath(); g.ellipse(256, 240, 176, 190, 0, 0, 7); g.fill(); g.fillStyle = '#c98058'; g.beginPath(); g.ellipse(256, 290, 116, 156, 0, 0, 7); g.fill(); g.fillStyle = '#16181f'; for (const x of [196, 316]) { g.beginPath(); g.ellipse(x, 262, 58, 46, 0, 0, 7); g.fill(); } g.fillRect(196, 240, 120, 14); g.fillStyle = '#e46a7c'; for (const x of [180, 300]) { g.beginPath(); g.ellipse(x, 250, 30, 12, -.5, 0, 7); g.fill(); } g.fillStyle = '#a3262c'; g.beginPath(); g.ellipse(256, 372, 40, 15, 0, 0, 7); g.fill(); g.fillStyle = '#5b2436'; g.fillRect(140, 100, 232, 70); T('DRIVE SLOW', 256, 474, 62, K, '#2a1420', 420); },
    ].forEach((fn, i) => cell(i * 512, 640, 512, 512, '#888', (w, h) => { fn(w, h); wear(w, h, 520); }));
    [['MOTEL', '#8c2f22', '#ffe2ae'], ['DONUTS', '#b8476a', '#fff0da'], ['RECORDS', '#1d1a24', '#f3c14e'], ['TACOS', '#c07a1e', '#5a1d14'], ['BOWL', '#17505a', '#ffd9a0'], ['SURF', '#d9ccae', '#1e5f78'], ['PALMERA', '#3a1622', '#ffd98e'], ['LOANS', '#26432f', '#f0d58a'], ['COFFEE', '#5a3220', '#f6e2c0'], ['PIZZA', '#a02c22', '#f9edd2'], ['TIRES', '#d4a02a', '#1d1a18'], ['CAFE', '#2d5b6a', '#ffe9cf'], ['HOTEL', '#202a44', '#f4b6a0'], ['TIKI', '#3b2a1a', '#f0a23c'], ['PHOTO', '#dcd2bc', '#b23a2c'], ['BAR', '#2a1430', '#ff9a86']]
      .forEach(([t, bg, c], i) => cell(i * 128, 1152, 128, 512, bg, (w, h) => { const n = t.length, st = Math.min(92, 440 / n); [...t].forEach((k, j) => T(k, w / 2, h / 2 + (j - (n - 1) / 2) * st + 3, Math.min(84, st * 1.02), i % 3 === 1 ? K : F, c, 96)); g.strokeStyle = c; g.lineWidth = 5; g.beginPath(); g.roundRect(9, 9, w - 18, h - 18, 18); g.stroke(); wear(w, h, 70); }));
    [ // cinema marquee, two faces; city sign; pier arch
      ['#efe6d0', (w, h) => { edge(w, h, '#c23f2b', 12); T('TONIGHT', w / 2, 46, 36, F, '#c23f2b', 400); T('REDLINE BOYS', w / 2, 102, 74, K, '#1b1a1c', 440); T('LAST SHOW 11 45', w / 2, 156, 34, K, '#1b1a1c', 420); }],
      ['#efe6d0', (w, h) => { edge(w, h, '#c23f2b', 12); T('NEVER GO HOME', w / 2, 74, 72, K, '#1b1a1c', 440); T('MIDNIGHT SATURDAY', w / 2, 142, 40, K, '#a3262c', 420); }],
      ['#e8dcc2', (w, h) => { T('Las Palmeras', w / 2, 86, 112, S, '#1f5a52', 470); T('CITY LIMIT', w / 2, 158, 32, F, '#b5502f', 400); }],
      ['#20405a', (w, h) => { T('MAR ROJO PIER', w / 2, 82, 80, F, '#ffe3b0', 470); T('RIDES  ·  BAIT  ·  LEMONADE', w / 2, 150, 30, F, '#f3a07c', 450); }],
    ].forEach(([bg, fn], i) => cell(i * 512, 1664, 512, 192, bg, (w, h) => { fn(w, h); wear(w, h, 90); }));
  }, { aniso: 8 });
}

/* ================= the one solid shader ================= */
const FRAG_DECL = /* glsl */`uniform float uNight,uDk,uT,uIn;uniform vec2 uFade;uniform sampler2D tSign;varying vec4 vEx;varying vec2 vM;float fGl=0.,fR=.85,fH=0.,fUp=0.;vec3 fEm=vec3(0.);
float h21(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
float vn(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h21(i),h21(i+vec2(1,0)),f.x),mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x),f.y);}
float band(float f,float a,float b,float w){float c=smoothstep(a-w*.5,a+w*.5,f)-smoothstep(b-w*.5,b+w*.5,f);return mix(c,b-a,smoothstep(.45,1.1,w));}
`;
const FRAG = /* glsl */`#include <color_fragment>
{ float st=floor(vEx.x+.001), sd=fract(vEx.x), H=vEx.y; vec3 c=diffuseColor.rgb; vec2 pm=fwidth(vM)+1e-5; float px=max(pm.x,pm.y);
 if(st<2.5){ // stucco with windows, shop fronts, glass houses
  vec2 cell=vec2(vEx.w,vEx.z), g=vM/cell, id=floor(g), f=fract(g), w=pm/cell; float mw=max(w.x,w.y), det=1.-smoothstep(.06,.24,mw), far=smoothstep(.4,1.2,mw);
  vec3 N=normalize(vNormal), V=normalize(vViewPosition), upV=viewMatrix[1].xyz; if(dot(N,V)<0.) N=-N; vec3 Tn=normalize(cross(upV,N)); float cz=max(dot(V,N),.16); vec2 ray=-vec2(dot(V,Tn),dot(V,upV))/cz; if(dot(dFdx(vM.x)*dFdx(-vViewPosition)+dFdy(vM.x)*dFdy(-vViewPosition),Tn)<0.) ray.x=-ray.x;
  float r=h21(id+sd*91.7), y=vM.y;
  if(st<.5){ float k=fract(sd*7.31), o,q2; vec4 B=k<.34?vec4(.15,.85,.30,.76):k<.56?vec4(.30,.70,.20,.80):k<.78?vec4(.02,.98,.36,.78):vec4(.24,.76,.18,.80);
   vec2 q=f+ray*.20/cell*det; o=band(f.x,B.x,B.y,w.x)*band(f.y,B.z,B.w,w.y); if(k>.78) o*=mix(1.,smoothstep(.03,-.03,length(vec2((f.x-.5)*cell.x,max(0.,f.y-.58)*cell.y*1.15))-.26*cell.x),det);
   float win=o*mix(1.,band(q.x,B.x,B.y,w.x)*band(q.y,B.z,B.w,w.y),det); float mu=1.-.75*band(abs(q.x-.5),-.1,.02,w.x)*step(k,.56)-.75*band(abs(fract(q.x*2.)-.5),-.1,.035,w.x*2.)*step(.56,k)*step(k,.78); win*=mix(1.,clamp(mu,0.,1.),det);
   float top=step(H-y,.7); win*=1.-top; o*=1.-top; float tr=band(f.x,B.x-.05,B.y+.05,w.x)*band(f.y,B.z-.05,B.w+.03,w.y)*(1.-o)*(1.-top)*det;
   c*=.78+.21*vn(vM*.35+sd*40.)+.05*(vn(vM*3.1)-.5)*det; c*=1.-.20*det*smoothstep(.55,.95,vn(vec2(vM.x*1.9,sd*31.)))*smoothstep(B.z,0.,f.y); // rain streaks under the sills
   c=mix(c,c*1.16+.02,tr*.7); c=mix(c,c*.34,clamp(o-win,0.,1.)); c*=1.-.35*det*band(f.y,B.w+.0,B.w+.10,w.y)*band(f.x,B.x,B.y,w.x)*0.;
   float bl=step(.45,r)*smoothstep(-.02,.02,f.y-B.w+.42*fract(r*17.3)); vec3 gl=mix(vec3(.17,.21,.25)*(.7+.6*fract(r*9.)),vec3(.42,.38,.31),bl*.55*(1.-far)); c=mix(c,gl,win); fGl=win*(.72-.5*bl); fR=mix(.88,.10+.1*fract(r*5.),win);
   float lp=.10+.24*fract(sd*17.3), on=mix(step(r,lp),lp,far); fEm+=mix(vec3(1.,.64,.32),vec3(.78,.88,1.),step(.86,fract(r*41.)))*win*on*(.35+.65*fract(r*31.))*uDk*.75;
   c*=mix(.62,1.,smoothstep(-.1,1.7,y))*mix(.66,1.,smoothstep(0.,.55,H-y)); fEm+=uDk*c*(1.-win)*vec3(1.,.72,.46)*.085*exp(-y*.16)+c*(1.-win)*vec3(1.,.90,.76)*.10*step(uDk,.01);
  } else if(st<1.5){ // a shop: base, panes with a lit room behind, dark transom
   float gy=min(H-.35,3.0), bay=id.x, h=h21(vec2(bay,sd*19.)), h2=h21(vec2(bay+3.,sd*7.)); vec2 q=vM+ray*.22*det; float o=band(f.x,.04,.96,w.x)*band(y,.42,gy,pm.y), win=o*band(q.x/cell.x-id.x,.04,.96,w.x)*band(q.y,.42,gy,pm.y); win*=mix(1.,band(fract(q.x/cell.x*2.),.015,.985,w.x*2.)*(1.-.8*band(q.y,2.28,2.36,pm.y)),det);
   vec3 th=h<.5?vec3(1.,.78,.52):h<.75?vec3(.95,.93,.86):vec3(1.,.62,.40); vec2 b2=vM+ray*3.2; float sh=floor(b2.y*1.8), hh=h21(vec2(floor(b2.x*1.7+sh*.4),sh+sd*9.)); vec3 room=th*(.20+.30*hh*step(.25,fract(b2.y*1.8))); room+=th*1.3*band(fract((vM.x+ray.x*2.)*.4),.4,.6,.12)*smoothstep(gy-.7,gy-.25,vM.y+ray.y*2.); room=mix(room,th*.34,far); 
   c*=.86+.2*vn(vM*.4+sd*20.); c*=1.-.6*clamp(o-win,0.,1.); c*=mix(.6,1.,smoothstep(-.1,.9,y)); c=mix(c,vec3(.10,.125,.14),win); fGl=win*.45; fR=mix(.7,.08,win); fEm+=room*win*mix(.12,.42,uDk)*step(h2,.9);
  } else { // frameless glass between white slabs
   vec2 q=vM+ray*.1*det; float fr=band(fract(q.x/cell.x),.018,.982,w.x)*band(f.y,.02,.98,w.y); vec2 b2=vM+ray*3.6; float cur=smoothstep(.62,.68,h21(vec2(id.x,sd*5.)))*(.75+.25*sin(vM.x*22.)*det); vec3 gl=mix(vec3(.26,.33,.37),vec3(.55,.53,.48),cur*.6); gl*=.8+.35*r; c=mix(c*.35,gl,fr); fGl=fr*(.82-.5*cur); fR=mix(.5,.05,fr);
   float lamp=.45+.55*smoothstep(.3,.9,fract(b2.y/cell.y))+.5*step(.72,vn(b2*.8+sd*30.)); fEm+=vec3(1.,.68,.38)*fr*lamp*uDk*.30*step(.30,h21(vec2(floor(id.x*.5),id.y+sd*77.)))*(.6+.4*cur);
  }
 } else if(st<3.5){ // plain painted things; alpha below 1 = lit; ex.z = height of the contact shadow
  float n=vn(vM*.6+sd*9.)*.6+vn(vM*2.7)*.4; c*=mix(1.,.82+.34*n,1.-smoothstep(.1,.6,px)); if(vEx.z>.01) c*=mix(.48,1.,smoothstep(0.,vEx.z,vM.y)); fEm=vColor.rgb*(1.-vColor.a)*mix(.5,5.,uDk)+vColor.rgb*vEx.w*step(uDk,.7)*(uDk>.01?.12:.62); fR=H>.5?.32:.85; fGl=H>.5?.5:0.;
 } else if(st<4.5){ vec3 t=texture2D(tSign,vM,-.7).rgb; c=t*.80; fR=.6; float l=dot(t,vec3(.4,.5,.1)); fEm=t*(l*.9+.12)*H*uDk;
 } else if(st<5.5){ // land. ex.y = bare rock, ex.z = sand, ex.w = height; vM = metres along and across
  float cl=clamp(vEx.y,0.,1.), sa=clamp(vEx.z,0.,1.), y=vEx.w; float a=vn(vM*.021+3.), b=vn(vM*.075), d=vn(vM*.31), e=vn(vM*1.3), nr=1.-smoothstep(.15,.9,px), nr2=1.-smoothstep(.5,3.,px);
  vec3 grass=mix(vec3(.375,.285,.145),vec3(.285,.235,.110),smoothstep(.3,.7,a+.3*(b-.5))); grass*=.80+.42*mix(.5,d,nr2); 
  float sc=smoothstep(.53,.64,mix(.5,d,nr2*.9)*.42+b*.42+a*.22+.02); vec3 bush=mix(vec3(.092,.094,.042),vec3(.150,.142,.066),e*nr+.5*(1.-nr)); vec3 hill=mix(grass,bush,sc*.88); 
  float tr=abs(vn(vec2(vM.x*.011,vM.y*.017)+7.)-.5); hill=mix(hill,vec3(.36,.27,.165),smoothstep(.012,.004,tr)*.6*nr2);
  float wy=y+2.2*(vn(vec2(vM.x*.045,y*.10))-.5)+vM.x*.035; float s1=vn(vec2(vM.x*.02,wy*.85)), s2=vn(vec2(vM.x*.16,wy*1.7)), er=vn(vec2(vM.x*.30+.4*s1,wy*.13)), fi=vn(vec2(vM.x*1.5,wy*1.1));
  vec3 rock=mix(vec3(.300,.205,.125),vec3(.440,.345,.230),smoothstep(.25,.75,s1)); rock=mix(rock,vec3(.245,.150,.092),smoothstep(.62,.80,s1)*.65); rock*=.70+.22*mix(.5,s2,nr2)+.44*er+.22*(fi-.5)*nr; rock*=1.-.50*smoothstep(.38,.20,er)*nr2; rock=mix(rock,bush*1.2,smoothstep(.66,.76,b*.6+d*.4)*.75);
  vec3 sand=mix(vec3(.44,.345,.225),vec3(.50,.405,.275),b)*(.90+.18*mix(.5,d,nr2)); 
  float cw=smoothstep(.30,.62,cl+.35*(d-.5)); fH=nr2*cw*(.75*s1+.16*s2+.95*er+.10*fi)+(1.-cw)*(1.-sa)*nr2*sc*.6*d;
  c*=mix(mix(hill,rock,cw),sand,smoothstep(.35,.65,sa+.2*(d-.5))); fEm=c*uDk*vec3(1.,.74,.5)*.05*exp(-abs(y)*.10)*(1.-smoothstep(60.,130.,abs(vM.y))); fEm+=c*cw*vec3(1.,.88,.72)*mix(.36,.10,step(.01,uDk))*mix(.45,1.,smoothstep(-.5,6.,y))*step(uNight,1.2); fR=.95; fUp=1.;
 } else if(st<6.5){ // palm leaf: ribs, light through the blade
  float rb=.78+.34*band(fract(vM.x*9.),.2,.8,pm.x*9.); c*=rb*mix(.45,1.1,smoothstep(.0,.75,vM.y)); fR=.62; fUp=1.;
 } else if(st<7.5){ float rl=band(fract(vM.x*3.4),.18,.86,pm.x*3.4), rw=band(fract(vM.y*2.6),.06,.95,pm.y*2.6); c*=(.62+.42*rl)*(.8+.22*rw)*(.80+.40*vn(vM*.9+sd*50.)); fR=.8; fH=.05*rl*(1.-smoothstep(.1,.4,px));
 } else { float n=vn(vM*1.9+sd*70.), n2=vn(vM*5.3), nr=1.-smoothstep(.15,.8,px); c*=mix(.95,.42+.75*n+.45*(n2-.3),nr)*mix(.55,1.1,smoothstep(0.,1.,H)); fH=nr*(n*.25+n2*.1); fR=.9; fUp=1.; }
 diffuseColor.rgb=c;
}`;
function solidMat(U, far, own) {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .8, metalness: 0, side: THREE.DoubleSide }); if (far) m.defines = { ...m.defines, FAR_FADE: 1 }; m.customProgramCacheKey = () => 'losangeles' + (far ? 1 : 0);
  m.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, U, own); sh.vertexShader = 'attribute vec4 ex;uniform float uT;varying vec4 vEx;varying vec2 vM;\n' + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
vEx=ex;vM=uv;if(ex.x>5.99&&ex.x<7.){ float a=uv.y*uv.y*ex.y; transformed.x+=a*sin(uT*1.5+position.z*.35+position.x*.2); transformed.y+=a*.7*sin(uT*2.3+position.x*1.7+position.z); }`);
    sh.fragmentShader = FRAG_DECL + sh.fragmentShader.replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
#ifdef FAR_FADE
 { float fd=max(smoothstep(uFade.x,uFade.y,vViewPosition.z),1.-uIn); if(fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))))<fd) discard; }
#endif`).replace('#include <color_fragment>', FRAG).replace('#include <roughnessmap_fragment>', 'float roughnessFactor=fR;').replace('#include <metalnessmap_fragment>', 'float metalnessFactor=fGl;')
      .replace('#include <normal_fragment_maps>', `normal=normalize(vNormal); if(fUp<.5&&dot(normal,vViewPosition)<0.) normal=-normal; if(fH!=0.){ vec2 dh=vec2(dFdx(fH),dFdy(fH)); vec3 dx=dFdx(-vViewPosition), dy=dFdy(-vViewPosition), r1=cross(dy,normal), r2=cross(normal,dx); float dt=dot(dx,r1); normal=normalize(abs(dt)*normal-sign(dt)*(dh.x*r1+dh.y*r2)+normal*1e-7); }`)
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance+=fEm; if(uNight>1.2){ float cm=max(totalEmissiveRadiance.r,max(totalEmissiveRadiance.g,totalEmissiveRadiance.b)); totalEmissiveRadiance*=.45/(1.+cm*1.3); }');
  };
  return m;
}

/* ================= geometry writer (as in skyway.js, faces are two-sided so winding does not matter) ================= */
const lin = new THREE.Color(), cc = new Map(), rgb = h => { let c = cc.get(h); if (!c) { lin.set(h); c = [lin.r * 255, lin.g * 255, lin.b * 255]; cc.set(h, c); } return c; };
class Buf {
  constructor(nv, ir = 1.7) {
    this.max = nv; const g = this.g = new THREE.BufferGeometry(), A = (n, a, k, norm) => { g.setAttribute(n, new THREE.BufferAttribute(a, k, norm)); return a; };
    this.p = A('position', new Float32Array(nv * 3), 3); this.n = A('normal', new Int8Array(nv * 4), 4, true); this.c = A('color', new Uint8Array(nv * 4), 4, true); this.u = A('uv', new Float32Array(nv * 2), 2); this.x = A('ex', new Float32Array(nv * 4), 4);
    this.i = new Uint16Array(nv * ir | 0); g.setIndex(new THREE.BufferAttribute(this.i, 1)); g.boundingSphere = new THREE.Sphere(); this.o = { x: 0, y: 0, z: 0, cs: 1, sn: 0 }; this.clear(); this.col(0xffffff); this.kind(SOLID);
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
  q(ax, ay, az, bx, by, bz, cx, cy, cz, dx, dy, dz, uv) {
    if (!this.room(4, 6)) return; const ex = bx - ax, ey = by - ay, ez = bz - az, fx = dx - ax, fy = dy - ay, fz = dz - az; let nx = ey * fz - ez * fy, ny = ez * fx - ex * fz, nz = ex * fy - ey * fx; const l = 1 / (Math.hypot(nx, ny, nz) || 1); nx *= l; ny *= l; nz *= l;
    const u0 = uv ? uv[0] : 0, v0 = uv ? uv[1] : 0, u1 = uv ? uv[2] : Math.hypot(ex, ey, ez), v1 = uv ? uv[3] : Math.hypot(fx, fy, fz);
    const o = this.v(ax, ay, az, nx, ny, nz, u0, v0); this.v(bx, by, bz, nx, ny, nz, u1, v0); this.v(cx, cy, cz, nx, ny, nz, u1, v1); this.v(dx, dy, dz, nx, ny, nz, u0, v1); this.tri(o, o + 1, o + 2, o + 3);
  }
  box(x, y, z, w, h, d, sides = 6) {
    const a = x - w / 2, b = x + w / 2, c = z - d / 2, e = z + d / 2, t = y + h; this.q(a, y, e, b, y, e, b, t, e, a, t, e); this.q(b, y, e, b, y, c, b, t, c, b, t, e); this.q(a, y, c, a, y, e, a, t, e, a, t, c);
    if (sides > 3) this.q(a, t, e, b, t, e, b, t, c, a, t, c); if (sides > 4) this.q(a, y, c, b, y, c, b, y, e, a, y, e); if (sides > 5) this.q(b, y, c, a, y, c, a, t, c, b, t, c);
  }
  // a volume whose faces carry whole numbers of window bays
  vol(k, seed, x0, x1, y0, y1, z0, z1, fh, bw, back) {
    const H = y1 - y0, w = x1 - x0, d = z1 - z0, B = l => l / Math.max(1, Math.round(l / bw)), n = H / Math.max(1, Math.round(H / fh)); this.kind(k, seed, H, n, B(w)); this.q(x0, y0, z1, x1, y0, z1, x1, y1, z1, x0, y1, z1); this.kind(k, seed, H, n, B(d)); this.q(x1, y0, z1, x1, y0, z0, x1, y1, z0, x1, y1, z1); this.q(x0, y0, z0, x0, y0, z1, x0, y1, z1, x0, y1, z0);
    if (back) { this.kind(k, seed, H, n, B(w)); this.q(x1, y0, z0, x0, y0, z0, x0, y1, z0, x1, y1, z0); }
  }
  // round or tapered solid through rings [y, radius, dx, dz]
  lathe(x, z, L, n, ky = 1, jit = 0, r = null) {
    const m = n + 1; if (!this.room(m * L.length, n * 6 * (L.length - 1))) return; const o = this.nv, J = []; if (jit) for (let i = 0; i < n; i++) J.push(1 + (r() - .5) * jit);
    for (let j = 0; j < L.length; j++) { const [y, R, dx = 0, dz = 0] = L[j], A = L[Math.max(0, j - 1)], B = L[Math.min(L.length - 1, j + 1)], dy = B[0] - A[0], dr = B[1] - A[1], q = 1 / (Math.hypot(dy, dr) || 1), ny = -dr * q * Math.sign(dy || 1), nr = Math.abs(dy) * q; for (let i = 0; i < m; i++) { const a = i / n * PI * 2, c = Math.cos(a), s = Math.sin(a), rr = R * (jit ? J[i % n] : 1); this.v(x + dx + c * rr, y, z + dz + s * rr, c * nr, ny, s * nr, i / n * 6.283 * Math.max(.3, L[1][1]), y * ky); } }
    for (let j = 0; j < L.length - 1; j++) for (let i = 0; i < n; i++) { const a = o + j * m + i; this.tri(a, a + 1, a + m + 1, a + m); }
  }
  bar(x0, y0, z0, x1, y1, z1, w) { // thin strut, two crossed blades
    const l = Math.hypot(x1 - x0, y1 - y0, z1 - z0) || 1, hx = (x1 - x0) / l, hz = (z1 - z0) / l, h = Math.hypot(hx, hz), k = w / 2, sx = h > .05 ? -hz / h * k : k, sz = h > .05 ? hx / h * k : 0; this.q(x0 - sx, y0, z0 - sz, x0 + sx, y0, z0 + sz, x1 + sx, y1, z1 + sz, x1 - sx, y1, z1 - sz);
    if (h > .3) this.q(x0, y0 - k, z0, x0, y0 + k, z0, x1, y1 + k, z1, x1, y1 - k, z1); else this.q(x0, y0, z0 - k, x0, y0, z0 + k, x1, y1, z1 + k, x1, y1, z1 - k);
  }
  poly(P, z, d) { // flat outline [x,y] facing +z with a rim of depth d; must be star-shaped round its centre
    const n = P.length; let cx = 0, cy = 0; for (const p of P) { cx += p[0] / n; cy += p[1] / n; } if (!this.room(n + 1, n * 3)) return; const c = this.v(cx, cy, z, 0, 0, 1, cx, cy); for (const p of P) this.v(p[0], p[1], z, 0, 0, 1, p[0], p[1]); for (let i = 0; i < n; i++) this.tri(c, c + 1 + i, c + 1 + (i + 1) % n); if (d) for (let i = 0; i < n; i++) { const a = P[i], e = P[(i + 1) % n]; this.q(a[0], a[1], z, e[0], e[1], z, e[0], e[1], z - d, a[0], a[1], z - d); }
  }
  upload(name) {
    const g = this.g; for (const k in g.attributes) { const a = g.attributes[k]; a.clearUpdateRanges(); a.addUpdateRange(0, Math.max(1, this.nv) * a.itemSize); a.needsUpdate = true; } g.index.clearUpdateRanges(); g.index.addUpdateRange(0, Math.max(1, this.ni)); g.index.needsUpdate = true; g.setDrawRange(0, this.ni);
    let a = 1e9, b = -1e9, c = 1e9, d = -1e9, e = 1e9, f = -1e9; for (let i = 0; i < this.nv * 3; i += 3) { const x = this.p[i], y = this.p[i + 1], z = this.p[i + 2]; if (x < a) a = x; if (x > b) b = x; if (y < c) c = y; if (y > d) d = y; if (z < e) e = z; if (z > f) f = z; }
    g.boundingSphere.center.set((a + b) / 2, (c + d) / 2, (e + f) / 2); g.boundingSphere.radius = Math.hypot(b - a, d - c, f - e) / 2; if (this.full) console.warn('losangeles buffer full', name, this.nv, this.ni);
  }
}

/* ================= glow points (the same program as skyway.js) and the ocean ================= */
const glowMat = U => new THREE.ShaderMaterial({
  uniforms: U, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor, side: THREE.DoubleSide,
  vertexShader: `attribute vec4 iA,iB;uniform float uDk;varying vec2 vU;varying vec3 vC;varying float vT;
  void main(){ vU=position.xy; vT=iB.w; vC=iB.rgb*uDk*(uDk>.9?.42:1.); if(iA.w<=0.||uDk<.01){ gl_Position=vec4(2.,2.,2.,1.); return; }
   if(vT<.5){ vec4 mv=viewMatrix*vec4(iA.xyz,1.); float d=-mv.z; mv.xyz*=1.-min(.6/max(d,1.),.2); mv.xy+=position.xy*(iA.w+d*.0042); vC*=mix(.2,1.,smoothstep(6.,40.,d))*exp(-d*.0014); gl_Position=projectionMatrix*mv; }
   else { float D=length(cameraPosition.xz-iA.xz); vC*=exp(-D*.0022); gl_Position=projectionMatrix*viewMatrix*vec4(iA.x+position.x*iA.w,iA.y,iA.z+position.y*iA.w,1.); gl_Position.z-=.0006*gl_Position.w; } }`,
  fragmentShader: `varying vec2 vU;varying vec3 vC;varying float vT; void main(){ float d=dot(vU,vU); if(d>1.) discard; if(vT>.5){ gl_FragColor=vec4(vC*pow(1.-d,2.2),0.); return; } gl_FragColor=vec4((vC*exp(-d*110.)*4.+vC*(exp(-d*8.)*.20+exp(-d*28.)*.34))*(1.-d),0.); }` });
const waterMat = U => new THREE.ShaderMaterial({ uniforms: U, side: THREE.DoubleSide,
  // aD = metres offshore and metres along the road
  vertexShader: `attribute vec2 aD;varying vec3 vW;varying vec2 vD; void main(){ vD=aD; vec4 w=modelMatrix*vec4(position,1.); vW=w.xyz; gl_Position=projectionMatrix*viewMatrix*w; }`,
  fragmentShader: `uniform vec3 uSun,uSunC,uHor,uMid,uFogC,uDeep,uShal,uAmb;uniform float uFogD,uDk,uT,uNight;uniform sampler2D tNrm;varying vec3 vW;varying vec2 vD;
  float h21(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);} float vn(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h21(i),h21(i+vec2(1,0)),f.x),mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x),f.y);}
  void main(){ vec3 V=vW-cameraPosition; float D=length(V); V/=D; float d=vD.x; vec2 a=texture2D(tNrm,vW.xz*.026+vec2(uT*.014,uT*.009)).rg-.5, b=texture2D(tNrm,vW.zx*.0071+vec2(-uT*.004,uT*.006)).rg-.5, e=texture2D(tNrm,vW.xz*.11+vec2(-uT*.04,uT*.026)).rg-.5, g=texture2D(tNrm,vW.zx*.0017+vec2(uT*.0012,0.)).rg-.5;
   vec2 s=a*.36+b*.34+e*.20*exp(-D*.010); s*=mix(1.,.34,smoothstep(80.,900.,D));
   // surf: lines that run in, stand up and break
   float near=smoothstep(105.,34.,d), n1=vn(vec2(vD.y*.011,3.)), ph=d/27.+uT*.13+n1*2.4+.35*vn(vec2(vD.y*.05,uT*.05)), k=floor(ph), f=fract(ph), on=smoothstep(.30,.62,vn(vec2(vD.y*.018+k*7.3,k*3.1+uT*.03))+.30*smoothstep(70.,20.,d)); float lace=texture2D(tNrm,vW.xz*.055+k*.3).r*.6+texture2D(tNrm,vW.zx*.17).g*.4;
   float crest=smoothstep(0.,.05,f)*smoothstep(.62,.05,f)*near, foam=on*crest*smoothstep(.40,.60,lace+.34*smoothstep(.40,.04,f)); 
   float run=5.+4.*sin(uT*.42+vD.y*.021+n1*5.)+3.*vn(vec2(vD.y*.07,2.)); foam=max(foam,smoothstep(run+7.,run,d)*smoothstep(.36,.58,lace+.25*smoothstep(run+1.,run-2.,d)+.1)*smoothstep(-14.,-2.,d)); foam=max(foam,.55*smoothstep(.70,.80,vn(vW.xz*.045+uT*.02)*.55+lace*.55)*step(d,400.)*smoothstep(260.,60.,d));
   float face=on*near*smoothstep(-.02,.0,f-.93)*1.; s.x+=face*.25;
   vec3 n=normalize(vec3(s.x,1.,s.y)), R=reflect(V,n); R.y=abs(R.y)+.004; float F=.022+.978*pow(1.-clamp(dot(-V,n),0.,1.),5.); F=min(F,.62);
   vec3 sky=mix(uHor,uMid,smoothstep(.0,.42,R.y)); float sh=exp(-max(d,0.)*.022); vec3 body=mix(uDeep*(.82+1.1*(g.x+b.x*.5)+.0),uShal,sh*(.55+.45*lace)); body=mix(body,uShal*1.5,face*.8); sky*=mix(vec3(.74,.76,.78),vec3(1.),step(.01,uDk)); vec3 c=mix(body,sky,F);
   float sp=max(dot(R,uSun),0.); c+=uSunC*(pow(sp,260.)*2.4+pow(sp,30.)*.06)*F*(uNight>1.2?4.5:1.5); float tw=smoothstep(.80,.96,texture2D(tNrm,vW.xz*.061+vec2(uT*.05,-uT*.03)).r*.5+texture2D(tNrm,vW.zx*.083-uT*.04).g*.5+.17); c+=uSunC*tw*.05*exp(-D*.0022)*step(uDk,.5);
   vec3 fc=vec3(.60,.62,.62)*(uSunC*.21+uAmb*.75); c=mix(c,fc*(.75+.35*lace),clamp(foam,0.,1.)*.92);
   float fg=(1.-exp(-uFogD*uFogD*D*D))*mix(.50,.72,step(.01,uDk)); gl_FragColor=vec4(mix(c,uFogC,fg),1.); }` });
function waveTex() {
  const N = 128, h = new Float32Array(N * N), d = new Uint8Array(N * N * 4), r = rng(177), W = []; for (let i = 0; i < 26; i++) { const k = 2 + i * .55, a = r() * 6.283; W.push([Math.round(Math.cos(a) * k), Math.round(Math.sin(a) * k), r() * 6.283, 1 / Math.pow(k, .9)]); }
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { let s = 0; for (const [u, v, p, a] of W) s += (1 - Math.abs(Math.sin((u * x + v * y) / N * PI + p / 2))) * a; h[y * N + x] = s; }
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { const i = y * N + x, gx = h[y * N + (x + 1) % N] - h[y * N + (x + N - 1) % N], gy = h[(y + 1) % N * N + x] - h[(y + N - 1) % N * N + x]; d[i * 4] = clamp(128 + gx * 230, 0, 255); d[i * 4 + 1] = clamp(128 + gy * 230, 0, 255); d[i * 4 + 3] = 255; }
  const t = new THREE.DataTexture(d, N, N); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = true; t.anisotropy = 8; t.needsUpdate = true; return t;
}

/* smooth noise for shapes */
const hsh = (x, y) => { let a = Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263); a = Math.imul(a ^ (a >>> 13), 1274126177); return ((a ^ (a >>> 16)) >>> 0) / 4294967296; };
const vno = (x, y) => { const i = Math.floor(x), j = Math.floor(y); let f = x - i, g = y - j; f = f * f * (3 - 2 * f); g = g * g * (3 - 2 * g); return lerp(lerp(hsh(i, j), hsh(i + 1, j), f), lerp(hsh(i, j + 1), hsh(i + 1, j + 1), f), g); };
const ridge = (x, y) => 1 - Math.abs(vno(x, y) * 2 - 1);

/* ================= module ================= */
export async function create(ctx) {
  const { scene, path, renderer } = ctx, root = new THREE.Group(); root.name = 'losangeles'; scene.add(root);
  const C3 = () => new THREE.Color();
  const U = { uNight: { value: 0 }, uDk: { value: 0 }, uT: { value: 0 }, tSign: { value: signTex() } };
  const E = { ...U, uSun: { value: new THREE.Vector3(0, 1, 0) }, uSunC: { value: C3() }, uAmb: { value: C3() }, uHor: { value: C3() }, uMid: { value: C3() }, uFogC: { value: C3() }, uDeep: { value: C3() }, uShal: { value: C3() }, uFogD: { value: .001 }, tNrm: { value: waveTex() } };
  const uIn = { value: 1 }, mat = solidMat(U, false, { uFade: { value: new THREE.Vector2(800, 945) }, uIn: { value: 1 } }), matF = solidMat(U, true, { uFade: { value: new THREE.Vector2(800, 945) }, uIn: { value: 1 } }), matH = solidMat(U, true, { uFade: { value: new THREE.Vector2(1500, 1800) }, uIn });
  const gnd = (s, x) => { const f = ctx.modules.road?.groundY, y = f ? f(s, x) : 0; return Number.isFinite(y) ? y : 0; };

  /* a run = consecutive zones of the same kind */
  const runs = new Map();
  function run(s) {
    const k = path.area(s), Z = path.ZONE_LEN; let i = path.zoneIndex(s), j = i; while (i > 0 && path.area((i - 1) * Z + 1) === k) i--; while (path.area((j + 1) * Z + 1) === k) j++; let q = runs.get(i); if (q) return q;
    q = { id: i, kind: k, a: i * Z, b: (j + 1) * Z, sd: i * 13.7, W: 0 }; let lo = 1e9; for (let t = q.a; t <= q.b; t += 10) lo = Math.min(lo, path.elev(t)); q.W = lo - 6.4; runs.set(i, q); return q;
  }

  /* pools */
  const slots = [], shadowM = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false });
  for (let k = 0; k < NC; k++) {
    const b = new Buf(VMAX), m = new THREE.Mesh(b.g, k ? mat : matF); b.g.setDrawRange(0, 3); m.receiveShadow = true; m.frustumCulled = false; root.add(m);
    const g2 = new THREE.BufferGeometry(); g2.setAttribute('position', b.g.attributes.position); g2.setIndex(b.g.index); g2.boundingSphere = b.g.boundingSphere; g2.setDrawRange(0, 3); const sh = new THREE.Mesh(g2, shadowM); sh.castShadow = true; sh.frustumCulled = false; sh.onBeforeShadow = () => { const q = slots[k]; g2.setDrawRange(q.p0, warm > 0 ? 3 : q.p1 - q.p0); }; sh.onBeforeRender = () => g2.setDrawRange(0, 0); /* drawn into the shadow map only */ root.add(sh);
    slots.push({ k, c: -1, b, m, sh, job: null, ready: false, gn: 0, p0: 0, p1: 0, org: new THREE.Vector3() });
  }
  const hb = new Buf(HMAX, 2.8), hills = new THREE.Mesh(hb.g, matH); hb.g.setDrawRange(0, 3); hills.receiveShadow = true; hills.frustumCulled = false; root.add(hills); const H = { r: null, job: null, ready: false, org: new THREE.Vector3() };
  const gA = new THREE.InstancedBufferAttribute(new Float32Array(GL * NC * 4), 4), gB = new THREE.InstancedBufferAttribute(new Float32Array(GL * NC * 4), 4), gG = new THREE.InstancedBufferGeometry(); gG.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3)); gG.setIndex([0, 1, 2, 0, 2, 3]); gG.setAttribute('iA', gA); gG.setAttribute('iB', gB); gG.instanceCount = GL * NC;
  const glow = new THREE.Mesh(gG, glowMat(U)); glow.frustumCulled = false; glow.renderOrder = 5; root.add(glow);
  // ocean: a strip that follows the shore (rows along the road, columns by distance offshore) and one big sheet a little lower
  const WD = [-26, -8, 0, 12, 30, 55, 90, 140, 200], WR = 132, WN = WR * WD.length + 4, wP = new Float32Array(WN * 3), wD = new Float32Array(WN * 2), wG = new THREE.BufferGeometry(); wG.setAttribute('position', new THREE.BufferAttribute(wP, 3)); wG.setAttribute('aD', new THREE.BufferAttribute(wD, 2)); { const I = [], n = WD.length; for (let j = 0; j < WR - 1; j++) for (let i = 0; i < n - 1; i++) { const a = j * n + i; I.push(a, a + 1, a + n + 1, a, a + n + 1, a + n); } const q = WR * n; I.push(q, q + 1, q + 2, q, q + 2, q + 3); wG.setIndex(I); }
  const water = new THREE.Mesh(wG, waterMat(E)); water.frustumCulled = false; root.add(water); let waterR = null;

  /* ================= building ================= */
  const org = new THREE.Vector3(), P = new THREE.Vector3(), Q = new THREE.Vector3(), ID = { x: 0, y: 0, z: 0, cs: 1, sn: 0 }; let sl, b, R, r0, bb = 0;
  const rnd = (a, z) => a + R() * (z - a), pick = a => a[R() * a.length | 0];
  const at = (s, x, y = 0, rot = 0) => { path.pos(s, x, y, P).sub(org); const h = path.heading(s) + rot; return { x: P.x, y: P.y, z: P.z, cs: Math.cos(h), sn: Math.sin(h) }; }; // +z faces the rider
  const front = (s, x, sd, y = 0) => at(s, x, y, sd > 0 ? PI / 2 : -PI / 2);  // +z faces the road, the rider comes from x = sd * infinity
  function glowAt(o, x, y, z, size, c, k = 1, type = 0) { if (!sl || sl.gn >= GL) return; const i = sl.k * GL + sl.gn++; gA.setXYZW(i, org.x + o.x + x * o.cs - z * o.sn, org.y + o.y + y, org.z + o.z + x * o.sn + z * o.cs, size); gB.setXYZW(i, c[0] * k, c[1] * k, c[2] * k, type); }
  const WARM = [1.2, .74, .36], PINK = [1.1, .34, .42], TEAL = [.30, .95, .95], CREAM = [1, .86, .62];
  const STUC = [0xcfc3a8, 0xc9b48f, 0xb9755a, 0xc98f6c, 0x9caa8c, 0xd2cec2, 0xc7a27c, 0xa9b8b0, 0xcdb9a6, 0xb8937a];
  const solid = (c, m = 1, gloss = 0, ao = 0) => b.kind(SOLID, .5, gloss, ao).col(c, m), lit = (c, a = .6) => b.kind(SOLID, .5).col(c, 1, a);
  const signQ = (ax, ay, az, bx, by, bz, h, uv, gain = 1.1) => { b.kind(SIGN, .5, gain).col(0xffffff); b.q(ax, ay, az, bx, by, bz, bx, by + h, bz, ax, ay + h, az, uv); };

  /* ---- plants ---- */
  function palm(s, x, y, HH, q = 2) { // Washingtonia: a thin leaning trunk, a skirt of dead leaves, a small round crown
    path.pos(s, x, y, P).sub(org); const X = P.x, Y = P.y, Z = P.z, n = q > 1 ? 6 : 4, m = q > 1 ? 5 : 3, a = R() * 6.283, ln = HH * rnd(.015, .085), lx = Math.cos(a) * ln, lz = Math.sin(a) * ln, r1 = .10 + HH * .0052, L = []; b.fr(ID);
    b.kind(SOLID, R(), 0, 1.2).col(0x857666, rnd(.75, 1)); for (let j = 0; j <= m; j++) { const t = j / m, e = t * t; L.push([Y + HH * t, r1 * (j ? 1.25 - .55 * t : 1.9), lx * e, lz * e]); } b.lathe(X, Z, L, n);
    const cx = X + lx, cy = Y + HH, cz = Z + lz, sc = rnd(1.18, 1.42) * Math.min(1.1, .72 + HH * .018), sk = (R() < .6 ? rnd(1.0, 1.6) : rnd(1.8, 3.2)) * sc;
    b.kind(FROND, R(), 0).col(0x7a6446, rnd(.55, .8)); b.lathe(cx - lx * .06, cz - lz * .06, [[cy - sk, .26 * sc], [cy - sk * .8, .50 * sc], [cy - .55 * sc, .60 * sc], [cy + .1, .28 * sc]], n, 0, .35, R); { const o = b.nv - (n + 1) * 4; for (let i = o; i < b.nv; i++) b.u[i * 2 + 1] = .62 - .1 * (i - o < (n + 1) * 2 ? 1 : 0); }
    const N = q > 1 ? 44 : 18, tone = rnd(.82, 1.1); if (!b.room(N * 6, N * 12)) return;
    for (let i = 0; i < N; i++) {
      const t = (i + .5) / N, el = 1.38 - 2.25 * Math.pow(t, .82), az = i * 2.39996 + rnd(-.2, .2), ce = Math.cos(el), dx = ce * Math.cos(az), dy = Math.sin(el), dz = ce * Math.sin(az), len = rnd(1.65, 2.05) * sc * (q > 1 ? 1 : 1.08), wx = -Math.sin(az), wz = Math.cos(az), dr = .30 * len * ce, wd = q > 1 ? .33 : .50;
      b.kind(FROND, .5, .10).col(t < .70 ? 0x65733c : t < .88 ? 0x74763f : 0x85724a, tone * rnd(.78, 1.12)); let nx = dx * .75, ny = dy * .6 + .62, nz = dz * .75; const l = 1 / Math.hypot(nx, ny, nz); nx *= l; ny *= l; nz *= l;
      const V = (r, w, k, v) => b.v(cx + dx * r * len + wx * w * len, cy + dy * r * len - dr * k, cz + dz * r * len + wz * w * len, nx, ny, nz, w * 1.4 + .5, v), o = V(.12, 0, 0, .1); V(.80, wd, .8, .9); V(.78, wd * .42, .42, .75); V(1.08, 0, .75, 1); V(.78, -wd * .42, .42, .75); V(.80, -wd, .8, .9);
      b.tri(o, o + 1, o + 2); b.tri(o, o + 2, o + 3); b.tri(o, o + 3, o + 4); b.tri(o, o + 4, o + 5);
    }
  }
  function blob(x, y, z, r, h, c, k = 1, n = 7) { const o = b.nv; b.kind(LEAF, R(), 0).col(c, k); b.lathe(x, z, [[y - h * .06, r * .62], [y + h * .22, r], [y + h * .60, r * .86], [y + h * .88, r * .48], [y + h, .04]], n, 1, .42, R); for (let j = 0; j < 5; j++) for (let i = 0; i <= n; i++) b.x[(o + j * (n + 1) + i) * 4 + 1] = j / 3; }
  function bush(s, x, y, r, c = pick([0x59633a, 0x6b6c40, 0x4c5a36, 0x7a7048])) { path.pos(s, x, y, P).sub(org); b.fr(ID); blob(P.x, P.y, P.z, r, r * rnd(.8, 1.2), c, rnd(.7, 1.05), 6); }
  function tree(s, x, y, h, c) { path.pos(s, x, y, P).sub(org); const X = P.x, Y = P.y, Z = P.z; b.fr(ID).kind(SOLID, .5, 0, .8).col(0x6b5746); b.lathe(X, Z, [[Y, h * .03], [Y + h * .5, h * .02]], 4); for (let i = 0; i < 3; i++) { const a = i * 2.1 + R(), d = i ? h * .20 : 0; blob(X + Math.cos(a) * d, Y + h * (.34 + .12 * i * R()), Z + Math.sin(a) * d, h * rnd(.24, .34), h * rnd(.42, .58), c, rnd(.8, 1.1)); } }
  function cypress(x, y, z, h) { const o = b.nv; b.kind(LEAF, R(), 0).col(0x3f4c2c, rnd(.8, 1.05)); b.lathe(x, z, [[y - .3, h * .07], [y + h * .25, h * .105], [y + h * .65, h * .075], [y + h, .03]], 6, 1, .2, R); for (let i = o; i < b.nv; i++) b.x[i * 4 + 1] = .25 + .9 * Math.floor((i - o) / 7) / 3; }
  function agave(s, x, y, r, stalk) { path.pos(s, x, y, P).sub(org); b.fr(ID).kind(SOLID, R()).col(0x6f8478, rnd(.7, 1)); const X = P.x, Y = P.y, Z = P.z; for (let i = 0; i < 11; i++) { const a = i * 2.4, e = .35 + .95 * (i / 11), c = Math.cos(a) * Math.cos(e), s2 = Math.sin(a) * Math.cos(e), w = r * .13; b.q(X - Math.sin(a) * w, Y, Z + Math.cos(a) * w, X + Math.sin(a) * w, Y, Z - Math.cos(a) * w, X + c * r, Y + Math.sin(e) * r, Z + s2 * r, X + c * r * .98, Y + Math.sin(e) * r, Z + s2 * r); } if (stalk) { b.col(0x8d8455, .9); b.bar(X, Y, Z, X + .2, Y + r * 2.8, Z, .10); for (let i = 0; i < 3; i++) blob(X + .16 + (i & 1 ? .2 : -.14), Y + r * (2.1 + i * .3), Z, .17, .22, 0x9a8a4c, .8, 4); } }

  /* ---- roofs and small parts in a building frame ---- */
  function hip(x0, x1, z0, z1, y, h, ov = .8, c = 0xa8583a) { x0 -= ov; x1 += ov; z0 -= ov; z1 += ov; const w = x1 - x0, d = z1 - z0, i = Math.min(w, d) / 2, a = [x0 + i, x1 - i], zc = (z0 + z1) / 2, W2 = w >= d; const A = W2 ? [x0 + i, zc] : [(x0 + x1) / 2, z0 + i], B = W2 ? [x1 - i, zc] : [(x0 + x1) / 2, z1 - i]; b.kind(TILE, R()).col(c); const y0 = y - .15, t = y + h;
    if (W2) { b.q(x0, y0, z1, x1, y0, z1, B[0], t, B[1], A[0], t, A[1]); b.q(x1, y0, z0, x0, y0, z0, A[0], t, A[1], B[0], t, B[1]); b.q(x1, y0, z1, x1, y0, z0, B[0], t, B[1], B[0], t, B[1]); b.q(x0, y0, z0, x0, y0, z1, A[0], t, A[1], A[0], t, A[1]); }
    else { b.q(x1, y0, z1, x1, y0, z0, A[0], t, A[1], B[0], t, B[1]); b.q(x0, y0, z0, x0, y0, z1, B[0], t, B[1], A[0], t, A[1]); b.q(x0, y0, z1, x1, y0, z1, B[0], t, B[1], B[0], t, B[1]); b.q(x1, y0, z0, x0, y0, z0, A[0], t, A[1], A[0], t, A[1]); } solid(0x4b3a2c, .6); b.q(x0, y0 - .02, z0, x1, y0 - .02, z0, x1, y0 - .02, z1, x0, y0 - .02, z1); }
  function flat(x0, x1, z0, z1, y, c, ov = .15, t = .4) { solid(c); b.box((x0 + x1) / 2, y - .08, (z0 + z1) / 2, x1 - x0 + ov * 2, t, z1 - z0 + ov * 2, 5); solid(0x77736a, .8); b.box(lerp(x0, x1, .3), y + t - .1, lerp(z0, z1, .4), 2, 1.3, 1.6, 4); if (R() < .6) b.box(lerp(x0, x1, .72), y + t - .1, lerp(z0, z1, .6), 1.3, .9, 1.3, 4); }
  function awning(x0, x1, y, z, c1, c2, d = 1.7) { const n = Math.max(3, Math.round((x1 - x0) / 1.1)); for (let i = 0; i < n; i++) { const a = lerp(x0, x1, i / n), e = lerp(x0, x1, (i + 1) / n); solid(i & 1 ? c1 : c2, .9); b.q(a, y - .9, z + d, e, y - .9, z + d, e, y, z, a, y, z); b.q(a, y - 1.25, z + d, e, y - 1.25, z + d, e, y - .9, z + d, a, y - .9, z + d); } }
  // sign standing out from the front, read by the rider coming from the +sd side
  function blade(sd, x, y, z, w, h, i, neon = 0xffb27a) { const uv = bladeUV(i), X = x + sd * .14; solid(0x3a3631, .8, 1); b.box(x, y - .12, z, .24, h + .24, w + .24); b.box(x, y + h * .25, z - w / 2 - .5, .1, .1, 1.2, 4); b.box(x, y + h * .75, z - w / 2 - .5, .1, .1, 1.2, 4); sd > 0 ? signQ(X, y, z + w / 2, X, y, z - w / 2, h, uv, .9) : signQ(X, y, z - w / 2, X, y, z + w / 2, h, uv, .9); if (neon) { lit(neon, .72); b.box(X, y - .1, z + w / 2 + .1, .07, h + .2, .07, 4); } }
  // sign on posts or on a roof, turned a little towards the road; o from at(..., sd * .3)
  function board(o, y, w, h, uv, gain, legs = 0) { b.fr(o); solid(0x4c4842, .8, 1); b.box(0, y - .15, -.22, w + .3, h + .3, .36); signQ(-w / 2, y, 0, w / 2, y, 0, h, uv, gain); if (legs) for (const x of [-w * .32, w * .32]) b.box(x, y - legs, -.25, .22, legs, .22, 3); }
  function billboard(s, x, sd, i, y = 8.5) { const o = at(s, x, 0, sd * .28); b.fr(o); solid(0x5a564f, .75, 1); b.lathe(0, -.6, [[-1, .42], [y, .36]], 8); b.box(0, y - .7, -.5, 12.6, .5, .5, 5); board(o, y, 13.2, 6.0, boardUV(i), .42); solid(0x6a665e, .7, 1); b.box(0, y - 1.1, .55, 13.2, .08, .9, 5); lit(0xffe2b4, .80); for (const k of [-4, 0, 4]) b.box(k, y - .75, 1.0, .5, .12, .2, 5); glowAt(o, 0, y + .4, .6, 4.5, CREAM, .09); }
  const starP = (cx, cy, r, n, k, rot = 0) => Array.from({ length: n * 2 }, (_, i) => { const a = i * PI / n + PI / 2 + rot, q = i & 1 ? r * k : r; return [cx + Math.cos(a) * q, cy + Math.sin(a) * q]; });
  const mural = (sd, x, y, z0, z1, h, i) => { const X = x + sd * .07; sd > 0 ? signQ(X, y, z1, X, y, z0, h, muralUV(i), .10) : signQ(X, y, z0, X, y, z1, h, muralUV(i), .10); };

  /* ---- the lots. Frame: x along the road, z = 0 at the front, the building goes back to -z. L = length ---- */
  const LOTS = {
    diner(o, sd, L, s) { // googie: a wing of a roof, glass all round, a tall pylon with a starburst
      const w = Math.min(L - 5, 19), x0 = -w / 2, x1 = w / 2, c = pick([0x1f6f73, 0xb84c35, 0xc98a2c]); b.col(0xd8d2c4); b.vol(SHOP, R(), x0, x1, -.3, 3.7, -10, -1.4, 4, 2.5); b.vol(WALL, .2, x0 + 3, x1 - 3, -.3, 4.2, -15, -9, 4, 4);
      const n = 6; for (let i = 0; i < n; i++) { const a = lerp(x0 - 1.6, x1 + 1.6, i / n), e = lerp(x0 - 1.6, x1 + 1.6, (i + 1) / n), z = i & 1, ya = z ? 7.6 : 5.9, ye = z ? 5.9 : 7.6; solid(0xddd6c6); b.q(a, ya, 3.6, e, ye, 3.6, e, 3.9, -11, a, 3.9, -11); solid(0x9a9488, .7); b.q(a, ya - .34, 3.55, e, ye - .34, 3.55, e, 3.6, -11, a, 3.6, -11); solid(c); b.q(a, ya - .4, 3.7, e, ye - .4, 3.7, e, ye + .12, 3.7, a, ya + .12, 3.7); lit(0xffab7c, .78); b.q(a, ya - .5, 3.74, e, ye - .5, 3.74, e, ye - .42, 3.74, a, ya - .42, 3.74); }
      solid(0xb0a896); for (const x of [x0 + .5, x1 - .5]) b.bar(x, -.3, 2.6, x * .98, 6, 3, .22);
      const px = sd * (w / 2 - 1), pz = 3.8; solid(c, .95); b.q(px - .2, -.3, pz - 1.1, px - .2, -.3, pz + .5, px - .2, 11.5, pz + 1.6, px - .2, 11.5, pz + .3); b.q(px + .2, -.3, pz - 1.1, px + .2, -.3, pz + .5, px + .2, 11.5, pz + 1.6, px + .2, 11.5, pz + .3); solid(0xe2dac6); b.box(px, 3, pz + .6, .3, 8.6, .25);
      const q = at(s - w / 2 + 1.0, (sd > 0 ? FR - 1.5 : FL + 1.5), 0, sd * .22); board(q, 7.6, 7.2, 2.7, wideUV(W_.DINER), .95); b.fr(q); for (const [k, r, a] of [[0, 1.7, 0], [.03, 1.25, .2]]) { solid(k ? 0xc7543c : 0xe2b04a); b.poly(starP(-1.6, 12, r, 8, .22, a), k - .1, 0); } lit(0xffc27a, .6); b.poly(starP(-1.6, 12, .5, 8, .3), .0, 0); b.fr(q); glowAt(q, -1.6, 12, .2, 1.6, WARM, .3); glowAt(o, 0, .1, 3, 8, WARM, .12, 1);
    },
    motel(o, sd, L, s) { // two storeys round a court, walkway with rails, the big sign
      const w = L - 5, x0 = -w / 2, x1 = w / 2, c = pick([0xc9b48f, 0xc98f6c, 0xb8c0b0]), sx = sd * (w / 2 - 3.2); b.col(c); b.vol(WALL, .30, x0, x1, -.3, 6.4, -17, -9, 3.2, 3.6); b.col(c, .96); b.vol(WALL, .33, sd > 0 ? x0 : x1 - 7, sd > 0 ? x0 + 7 : x1, -.3, 6.4, -9, -.8, 3.2, 3.5);
      flat(x0, x1, -17, -7.4, 6.4, 0xe0d8c6, .5, .3); flat(sd > 0 ? x0 : x1 - 7, sd > 0 ? x0 + 7 : x1, -9, -.8, 6.4, 0xe0d8c6, .6, .3); solid(0xd8cfba); b.box(0, 3.0, -8.2, w, .2, 1.7, 5); solid(0x2f6f72, .9, 1); b.box(0, 3.95, -7.4, w, .07, .07, 5); b.box(0, 3.55, -7.4, w, .05, .05, 5); for (let x = x0 + .4; x < x1; x += 3.4) b.box(x, -.3, -7.4, .12, 6.7, .12, 3);
      const q = at(s - w / 2 + 2.6, sd > 0 ? FR - 2.2 : FL + 2.2, 0, sd * .25); b.fr(q); solid(0x8c2f22, .95, 0, 1.5); b.box(-2.2, -.3, -.3, .5, 12.2, .5, 4); b.box(2.2, -.3, -.3, .4, 7.5, .4, 4); board(q, 4.9, 7.4, 2.8, wideUV(W_.MOTEL), .95); b.fr(q); solid(0xe0a93c); b.poly([[-3.4, 8.3], [2.9, 8.3], [4.6, 9.6], [2.9, 10.9], [-3.4, 10.9]], -.05, .3); signQ(-3, 8.6, 0, 2.6, 8.6, 0, 2.0, miscUV(2), .6); lit(0xff8a66, .72); b.poly(starP(-2.2, 12.6, 1.5, 5, .42), -.1, .2); glowAt(q, -2.2, 12.6, .3, 1.6, PINK, .25);
    },
    records(o, sd, L, s) { shop(o, sd, L, s, W_.RECORDS, 2, [0x3d3a45, 0x55404a], [0x33303a, 0xc98a2c]); // a guitar on the roof
      const q = at(s, sd > 0 ? FR + 1.5 : FL - 1.5, 5.4, sd * .5); b.fr(q); b.o.y += .6; const G = (r, cx, cy, sq) => Array.from({ length: 14 }, (_, i) => { const a = i / 14 * 6.283; return [cx + Math.cos(a) * r * sq, cy + Math.sin(a) * r]; }); solid(0xb23a22, 1, 1); b.poly(G(1.55, 0, 1.6, 1.08), 0, .3); b.poly(G(1.15, .15, 3.4, 1.05), .02, .3); solid(0x2a1c14); b.poly(G(.5, .1, 2.6, 1), .06, 0); solid(0x6a3d22); b.q(-.02, 3, .1, .4, 3, .1, .78, 8.4, .1, .42, 8.4, .1); solid(0x2a1c14); b.q(.3, 8.3, .1, .92, 8.3, .1, 1.1, 9.6, .1, .35, 9.6, .1); lit(0xffc27a, .75); for (let i = 0; i < 14; i++) { const a = i / 14 * 6.283, e = (i + 1) / 14 * 6.283; b.bar(Math.cos(a) * 1.76, 1.6 + Math.sin(a) * 1.64, .05, Math.cos(e) * 1.76, 1.6 + Math.sin(e) * 1.64, .05, .07); } solid(0x4c4842, .8, 1); b.bar(-1, -.6, -1.4, 0, 2.4, -.3, .14); b.bar(1.2, -.6, -1.4, .3, 4, -.3, .14); },
    surf(o, sd, L, s) { shop(o, sd, L, s, W_.SURF, 5, [0xb7c4bd, 0xd2cec2], [0x2f7f8c, 0xe4dcc8]); b.fr(o); const C = [0xd9593c, 0xe8c15a, 0x2f7f8c, 0xe9e2d0, 0x7fae9a, 0xd98a9a]; for (let i = 0; i < 7; i++) { const x = -5 + i * 1.5; solid(C[i % 6], .95, 1); b.poly([[x - .06, .2], [x + .06, .2], [x + .34, 1.2], [x + .3, 2.4], [x, 3.1], [x - .3, 2.4], [x - .34, 1.2]], 1.1 + (i & 1) * .15, .08); } },
    tacos(o, sd, L, s) { shop(o, sd, L, s, W_.TACOS, 3, [0xc98f5a, 0xb9755a], [0x9c3322, 0xe8d9b4]); b.fr(o); lit(0xffd08a, .74); for (let i = 0; i < 12; i++) b.box(-6 + i * 1.1, 3.6 - .5 * Math.sin((i % 4) / 4 * PI), 3.6, .14, .18, .14); glowAt(o, 0, .1, 3.5, 7, WARM, .14, 1); },
    donut(o, sd, L, s) { const w = 11, c = 0xd8c9b2; b.col(c); b.vol(SHOP, R(), -w / 2, w / 2, -.3, 3.6, -8, 0, 4, 2.7); flat(-w / 2, w / 2, -8, 0, 3.6, 0xb8476a, .9, .6); signQ(-4.2, 4.3, .95, 4.2, 4.3, .95, 1.5, wideUV(W_.DONUT), 1);
      const q = at(s, sd > 0 ? FR + 3.5 : FL - 3.5, 0, sd * .55), Rr = 2.9, r = 1.15, n = 16, m = 7; b.fr(q); const ring = (col, r2, a0, a1, off) => { solid(col, 1, off ? 0 : 0); if (!b.room((n + 1) * (m + 1), n * m * 6)) return; const o0 = b.nv; for (let i = 0; i <= n; i++) for (let j = 0; j <= m; j++) { const a = i / n * 6.283, e = lerp(a0, a1, j / m), wob = off ? 1 + .05 * Math.sin(a * 7) : 1, rr = Rr + Math.cos(e) * r2 * wob; b.v(Math.cos(a) * rr, 7.6 + Math.sin(a) * rr, Math.sin(e) * r2, Math.cos(a) * Math.cos(e), Math.sin(a) * Math.cos(e), Math.sin(e), a * 3, e); } for (let i = 0; i < n; i++) for (let j = 0; j < m; j++) { const a = o0 + i * (m + 1) + j; b.tri(a, a + 1, a + m + 2, a + m + 1); } };
      ring(0xb87d42, r, 0, 6.283, 0); ring(0xc8567a, r * 1.07, .25, 2.9, 1); solid(0x4c4842, .8, 1); b.bar(-1.6, 3.8, -.8, -1.4, 5.6, 0, .2); b.bar(1.6, 3.8, -.8, 1.4, 5.6, 0, .2); const K = [0xf4ecd8, 0x2f7f8c, 0xe8c15a]; for (let i = 0; i < 22; i++) { const a = R() * 6.283, d = Rr + rnd(-.6, .6); solid(K[i % 3]); const x = Math.cos(a) * d, y = 7.6 + Math.sin(a) * d, t = R() * 3; b.bar(x, y, 1.2, x + Math.cos(t) * .4, y + Math.sin(t) * .4, 1.2, .11); } blade(sd, 0, 0, 0, .01, .01, 1, 0); },
    wash(o, sd, L, s) { const w = L - 6, x0 = -w / 2, n = Math.max(4, Math.round(w / 5)); b.col(0xc8d0cc); b.vol(WALL, .7, x0, -x0, -.3, 4.4, -13, -8, 4.4, 4); for (let i = 0; i <= n; i++) { const x = x0 + i * w / n; solid(0xd2452f, .95); b.q(x, -.3, 1.6, x, -.3, .9, x, 7.4, -.4, x, 7.6, .4); solid(0xe0d8c6); b.bar(x, 7.2, .2, x, 5, -9, .28); } solid(0x2f7fa0, .95); b.q(x0 - .5, 5.6, .7, -x0 + .5, 5.6, .7, -x0 + .5, 4.7, -9, x0 - .5, 4.7, -9); solid(0xe4dcc8); b.box(0, 5.4, .7, w + 1.2, .75, .2); lit(0x7fe0e8, .78); b.box(0, 5.32, .82, w + 1.2, .08, .06, 5); board(at(s - w / 4, sd > 0 ? FR - .5 : FL + .5, 0, sd * .4), 7.2, 8, 3, wideUV(W_.WASH), .8, 1.4); glowAt(o, 0, .1, -2, 9, TEAL, .10, 1); },
    cinema(o, sd, L, s) { // a grand picture house: stepped tower, fin, marquee
      const w = L - 4, x0 = -w / 2, x1 = w / 2, c = 0xc9a27c; b.col(c); b.vol(WALL, .81, x0, x1, 4.6, 12.5, -26, 0, 8, 5); b.kind(SHOP, .3, 4.9, 5, 3).col(0x8a4a38); b.vol(SHOP, .3, x0, x1, -.3, 4.6, -25, 0, 5, 3); flat(x0, x1, -26, 0, 12.5, 0xdcc9a6, .4, .7);
      for (const [q, y0, y1, k] of [[4.6, 12, 16.5, 1], [3.4, 16.5, 19.5, 1.05], [2.1, 19.5, 22, 1.1]]) { b.col(0xd6bc94, k); b.kind(SOLID, .5); b.box(0, y0, -q + 1.0, q * 2, y1 - y0, q * 2, 4); solid(0x8a3a2c); b.box(0, y1 - .3, -q + 1.0, q * 2 + .3, .3, q * 2 + .3, 5); } for (let i = -3; i <= 3; i++) { solid(0xdcc9a6, 1); b.box(i * 1.25, 4.8, .3, .32, 11.6 - Math.abs(i) * 1.1, .6, 4); }
      solid(0x3a1622, 1, 1); b.box(0, 7.4, 1.9, .5, 13.2, 2.9); { const uv = bladeUV(6), X = sd * .27; sd > 0 ? signQ(X, 7.7, 3.2, X, 7.7, .6, 12.6, uv, 1.1) : signQ(X, 7.7, .6, X, 7.7, 3.2, 12.6, uv, 1.1); lit(0xff9a72, .70); b.box(X, 7.3, 3.42, .09, 13.4, .09, 4); }
      const e = Math.min(8, w / 2 - 1); solid(0xb23a2c); b.box(0, 6.5, 2.2, e * 2 + .3, .3, 4.6); b.box(0, 4.2, 2.2, e * 2 + .3, .3, 4.6); solid(0x6a2a22); b.box(0, 4.4, 2.2, e * 2, 2.1, 4.3); const X = sd * (e + .06); sd > 0 ? signQ(X, 4.5, 4.35, X, 4.5, .05, 1.95, miscUV(1), .8) : signQ(X, 4.5, .05, X, 4.5, 4.35, 1.95, miscUV(1), .8); signQ(-e, 4.5, 4.4, e, 4.5, 4.4, 1.95, miscUV(0), .8); lit(0xffd9a0, .66); b.box(0, 4.12, 4.45, e * 2 + .3, .1, .1); b.box(X, 4.12, 2.2, .1, .1, 4.5); lit(0xffe0b0, .82); b.q(-e, 4.17, .1, e, 4.17, .1, e, 4.17, 4.4, -e, 4.17, 4.4); glowAt(o, 0, .1, 2.5, 9, WARM, .22, 1); mural(sd, sd * w / 2, 5.6, -17, -9, 6.6, 0); },
    dingbat(o, sd, L, s) { // flats on thin posts over their car port, a star on the blank wall
      const w = L - 5, x0 = -w / 2, x1 = w / 2, h = 3 * (2 + (R() * 2 | 0)), c = pick(STUC); b.col(c); b.vol(WALL, R() * .5, x0, x1, 2.7, 2.7 + h, -16, 0, 3, 3.4); solid(0x4a443c, .6); b.q(x0, -.3, -5, x1, -.3, -5, x1, 2.7, -5, x0, 2.7, -5); b.q(x0, 2.69, -16, x1, 2.69, -16, x1, 2.69, 0, x0, 2.69, 0); b.col(c, .9); b.vol(WALL, .2, x0, x1, -.3, 2.7, -16, -5, 3, 4); solid(0xe0d8c6); for (let x = x0 + .3; x <= x1; x += (w - .6) / 4) b.box(x, -.3, -.3, .16, 3, .16, 3); flat(x0, x1, -16, 0, 2.7 + h, 0xe0d8c6, .7, .28);
      solid(pick([0x2f6f72, 0xb84c35, 0xc98a2c]), .95); b.box(sd * w * .28, 2.7, .1, 4.4, h, .3, 5); solid(0xe9dfc8); b.poly(starP(sd * w * .28, 2.7 + h * .62, 1.3, 8, .24), .32, 0); if (h < 8 && R() < .4) blade(sd, sd * w * .4, 3.4, 1.2, 1.5, 6, pick([12, 4, 8, 13])); else if (h > 8) mural(sd, sd * w / 2, 3.2, -13.5, -5, 8, 1 + (R() * 3 | 0)); },
    casa(o, sd, L, s) { // Spanish revival: arches, barrel tiles, a tower, cypresses
      const w = L - 7, x0 = -w / 2, x1 = w / 2, c = pick([0xd8ccb2, 0xd2cec2, 0xcfb898]); b.col(c); b.vol(WALL, .82, x0, x1, -.3, 6.3, -13, -1, 3.2, 2.9); hip(x0, x1, -13, -1, 6.3, 2.5); const t = sd * (w / 2 - 2.6); b.col(c, 1.03); b.vol(WALL, .56, t - 2.4, t + 2.4, -.3, 10, -5, .4, 5, 2.4); hip(t - 2.4, t + 2.4, -5, .4, 10, 1.8, .6); for (const k of [-1, 1]) cypress(-t * .3 + k * 2.2, 0, 1.8, rnd(6, 9.5)); blob(-t, -.2, 1.6, 1.5, 1.6, 0x8a3a5a, 1, 6); if (R() < .5) blade(sd, t + sd * 2.6, 3.4, 1.5, 1.3, 5, pick([9, 11, 8, 14])); },
    modern(o, sd, L, s) { // white block with ribbon glazing over shops
      const w = L - 5, x0 = -w / 2, x1 = w / 2, fl = 2 + (R() * 3 | 0), h = 4.2 + fl * 3.4, c = pick([0xd2cec2, 0xcfc3a8, 0xc9b8a4, 0xa9b8b0]); b.col(0x6f6a62); b.vol(SHOP, R(), x0, x1, -.3, 4.2, -18, 0, 4.5, 3.2); b.col(c); const sx = sd * 1; b.vol(WALL, .60 + .17 * R(), x0, x1, 4.2, h, -18, .5, 3.4, 4); flat(x0, x1, -18, .5, h, c, .25, .5); solid(0xe0d8c6); for (let i = 1; i <= fl; i++) b.box(0, 4.2 + i * 3.4 - .5, .85, w + .5, .16, .8, 5); solid(0x3a3631, .8, 1); b.box(0, 3.75, 1.4, w, .28, 2, 5); lit(0xffe2b4, .86); b.q(x0, 3.73, .5, x1, 3.73, .5, x1, 3.73, 2.3, x0, 3.73, 2.3); blade(sd, sd * (w / 2 - 1), 5, 1.9, 1.6, Math.min(6.4, h - 5), pick([4, 7, 8, 10, 12, 14, 15])); if (fl > 2) mural(sd, sd * w / 2, 5, -15, -6, 8.4, R() * 4 | 0); glowAt(o, 0, .1, 2.5, 8, WARM, .12, 1); },
    lot(o, sd, L, s) { billboard(s, sd > 0 ? FR + 7 : FL - 7, sd, bb++ % 4, rnd(6.8, 9.5)); for (let k = 0; k < 4; k++) agave(s + rnd(-L / 2, L / 2), (sd > 0 ? FR : FL) + sd * rnd(-2, 6), 0, rnd(1, 1.6), R() < .3); tree(s + L * .3, (sd > 0 ? FR + 14 : FL - 14), 0, rnd(7, 9), pick([0x7a6694, 0x5a6338])); },
  };
  function shop(o, sd, L, s, sign, bl, cols, aw) { const w = Math.min(L - 4, 18), x0 = -w / 2, x1 = w / 2, c = pick(cols), h = rnd(5, 6.2); b.col(c); b.vol(SHOP, R(), x0, x1, -.3, 3.7, -14, 0, 4, 2.8); solid(c); b.box(0, 3.7, -7, w, h - 3.7, 14, 4); solid(0xe0d8c6); b.box(0, h, -7, w + .3, .25, 14.3, 5); awning(x0 + .5, x1 - .5, 3.7, .05, aw[0], aw[1]); solid(0x3a3631); b.box(0, h + .1, -.6, 9, .3, .3); board(at(s - 1, sd > 0 ? FR + .4 : FL - .4, 0, sd * .5), h + .7, 7.2, 2.7, wideUV(sign), .95, .8); b.fr(o); blade(sd, sd * (w / 2 - .4), 3.9, 1.5, 1.2, 4.6, bl); glowAt(o, 0, .1, 2, 7, WARM, .13, 1); mural(sd, sd * w / 2, .8, -10.5, -6.5, 4, 1 + (s | 0) % 3); }

  const END = s => Math.min(s - r0.a, r0.b - s);
  function* palms(S0) {
    const S1 = S0 + CL, k = Math.round(S0 / CL), lift = s => clamp(END(s) / 16, 0, 1);
    /* pavement, kerb strip, forecourts, back land; joined to the plain ground at both ends */
    b.fr(ID); const X = { 1: [11.32, 14.6, FR + .4, 46, 78], '-1': [-30.02, -33.6, FL - .4, -66, -98] }, Y = (s, x, y) => lerp(gnd(s, x) - .05, y, lift(s));
    for (const sd of [1, -1]) { const N = 24, D = CL / N, xs = X[sd]; for (let i = 0; i < N; i++) { const s = S0 + i * D; for (let j = 0; j < 4; j++) { const A = pt(s, xs[j], Y(s, xs[j], -.04 - (j > 2) * .3)), B = pt(s, xs[j + 1], Y(s, xs[j + 1], j > 1 ? -.35 : -.04)), C = pt(s + D, xs[j + 1], Y(s + D, xs[j + 1], j > 1 ? -.35 : -.04)), F = pt(s + D, xs[j], Y(s + D, xs[j], -.04 - (j > 2) * .3)), h = hsh(i >> 1, k * 2 + sd); solid(j === 0 ? 0x6b7245 : j === 1 ? 0xa39c8e : h < .5 ? 0x8b857a : 0x6d6a45, j ? .8 : .85); if (j === 1) b.kind(SOLID, .5, 0, 2.2); b.q(...B, ...A, ...F, ...C); } } } yield;
    /* the front row */
    const seq = { 1: ['diner', 'dingbat', 'records', 'modern', 'casa', 'lot', 'cinema', 'surf', 'dingbat', 'motel', 'modern', 'donut', 'casa', 'tacos', 'modern', 'lot', 'wash', 'dingbat'], '-1': ['motel', 'casa', 'wash', 'modern', 'tacos', 'dingbat', 'lot', 'modern', 'donut', 'casa', 'cinema', 'dingbat', 'records', 'lot', 'diner', 'modern', 'surf', 'casa'] }, LEN = { diner: 27, motel: 34, records: 22, wash: 31, surf: 21, donut: 19, tacos: 21, cinema: 30, dingbat: 25, casa: 26, modern: 27, lot: 21 };
    for (const sd of [1, -1]) { let n = Math.round((S0 - r0.a) / CL) * 10 + (r0.id * 5) % 18, s = S0 + 1; while (s < S1 - 17) { let t = seq[sd][n++ % 18], L = LEN[t]; if (s + L > S1 + 1) { t = S1 - s > 24 ? 'casa' : 'lot'; L = S1 - s - 1; } if (END(s + L / 2) < 34) t = 'garden'; const m = s + L / 2;
      if (t === 'garden') garden(m, sd, L); else { const o = front(m, sd > 0 ? FR : FL, sd); b.fr(o); LOTS[t](o, sd, L, m); } s += L + rnd(1, 4); yield; } }
    /* what stands behind: flats, offices, gardens */
    for (const sd of [1, -1]) { for (let i = 0; i < 9; i++) { const s = S0 + (i + rnd(.2, .8)) * CL / 9, x = (sd > 0 ? 52 : -72) + sd * rnd(0, 20), h = 3.2 * (2 + (R() * R() * (sd > 0 ? 6 : 3) | 0)), w = rnd(16, 24), d = rnd(12, 18), c = pick(STUC); if (END(s) < 50) continue; b.fr(front(s, x, sd)); b.col(c); b.vol(WALL, R(), -w / 2, w / 2, -.8, h, -d, 0, 3.2, 3.3); if (h < 10 && R() < .6) hip(-w / 2, w / 2, -d, 0, h, 2.2); else { flat(-w / 2, w / 2, -d, 0, h, c, .3, .6); if (h > 15 && R() < .7) board(at(s - 4, x + sd * 5, 0, sd * .2), h + 1.4, 9, 3.4, wideUV(R() * 8 | 0), .5, 1.4); } }
      yield; for (let i = 0; i < 15; i++) { const s = S0 + R() * CL, x = (sd > 0 ? 47 : -67) + sd * rnd(0, 60); tree(s, x, gnd(s, x) * .5, rnd(6, 10), pick([0x4f5a33, 0x5d6638, 0x47522f, 0x6f5f86])); } yield;
      for (let i = 0; i < 10; i++) { const s = S0 + R() * CL, x = (sd > 0 ? 88 : -106) + sd * rnd(0, 40), w = rnd(11, 16), c = pick(STUC); if (END(s) < 50) continue; b.fr(front(s, x, sd, gnd(s, x))); b.col(c); b.vol(WALL, R(), -w / 2, w / 2, -.8, 4, -9, 0, 3.4, 3.2); hip(-w / 2, w / 2, -9, 0, 4, 2, .7, pick([0xa8583a, 0x8a5a44, 0x6f6a62])); } yield; }
    /* city sign once, at the way in */
    if (S0 - r0.a < 1) { const o = at(S0 + 74, 16.4, 0, .2); b.fr(o); solid(0xb9a98c, 1, 0, .8); b.box(0, -.3, -.5, 9.6, 1.6, .9); board(o, 1.3, 9, 3.3, miscUV(2), .5); }
    /* palms: the ones behind first, then right, then median and left, which also throw shadows across the road */
    for (let i = 0; i < 16; i++) { const s = S0 + (i + R()) * CL / 16, sd = i & 1 ? 1 : -1; palm(s, (sd > 0 ? 47 : -66) + sd * rnd(0, 34), -.5, rnd(15, 25), 1); if (i % 4 === 3) yield; }
    const st = 15.7, i0 = Math.ceil((S0 - r0.a) / st), i1 = Math.ceil((S1 - r0.a) / st); for (let i = i0; i < i1; i++) { const s = r0.a + i * st; palm(s + rnd(-1.6, 1.6), 13.1 + rnd(-.25, .4), 0, rnd(16, 25) + (i % 5 === 0 ? 3 : 0), 2); if (i % 3 === 0) agave(s + 7, 13.2, 0, 1.3, i % 6 === 0); if (i % 2) yield; }
    sl.p0 = b.ni; for (let i = i0; i < i1; i++) { const s = r0.a + i * st; palm(s + 7 + rnd(-1.6, 1.6), -31.8 + rnd(-.4, .25), 0, rnd(16, 26), 2); if (i % 3 === 1 && END(s) > 24) palm(s + rnd(3, 9), -11.35, 0, rnd(11, 16), 2); if (i % 2) yield; } sl.p1 = b.ni;
  }
  const pt = (s, x, y) => { path.pos(s, x, y, P).sub(org); return [P.x, P.y, P.z]; };
  function garden(m, sd, L) { const x = sd > 0 ? 15 : -33.5; for (let i = 0; i < 7; i++) agave(m + rnd(-L / 2, L / 2), x + sd * rnd(1, 12), Math.min(0, gnd(m, x + sd * 5) * .5), rnd(1.1, 1.9), i % 3 === 0); for (let i = 0; i < 6; i++) bush(m + rnd(-L / 2, L / 2), x + sd * rnd(3, 16), Math.min(0, gnd(m, x + sd * 8) * .7), rnd(1.4, 2.6), pick([0x59633a, 0x8a3a5a, 0x6b6c40])); for (let i = 0; i < 3; i++) palm(m + rnd(-L / 2, L / 2), x + sd * rnd(4, 18), Math.min(0, gnd(m, x + sd * 9) - .2), rnd(12, 23), 2); }

  /* ================= coast ================= */
  const shore = s => { const q = r0, t0 = 1 - smooth(0, 170, s - q.a), t1 = 1 - smooth(10, 330, q.b - s); return 76 + 22 * Math.sin(s / 148 + q.sd) + 11 * Math.sin(s / 63 + 2) + 270 * t0 * t0 + 310 * t1 * t1; };
  const turnout = s => { const t = s - r0.a - 330, n = (r0.b - r0.a) / 2; let k = 0; for (const c of [0, n]) k = Math.max(k, smooth(75, 45, Math.abs(t - c))); return k; };
  const bluff = s => { const d = END(s), n = vno(s / 118 + r0.sd, 3.3); return (3 + 25 * smooth(.16, .62, n) + 5 * vno(s / 27, 8.1)) * smooth(18, 150, d); };
  const edgeMix = s => smooth(0, 75, END(s)), edgeS = s => s - r0.a < r0.b - s ? Math.max(0, r0.a - .5) : r0.b + .5;
  // columns [x, y above the road, rock, sand] of the land to the right and to the left at station s
  function landR(s) {
    const e = path.elev(s), W = r0.W - e, sh = shore(s), t = turnout(s), k = edgeMix(s), es = edgeS(s), x1 = 14.4 + 12 * t, xb = sh - 36, hd = 1 - smooth(20, 300, r0.b - s), O = [[11.31, -.35, 0, 0], [13, -.3, 0, 0], [x1, -.35, 0, 0]], n = q => vno(s / 23 + q, q * 7.7);
    for (const q of [.10, .25, .45, .65, .85, 1]) { const x = lerp(x1, xb, q), g = q * q * (3 - 2 * q); let y = lerp(-.6, W + 2.6, Math.pow(q, .55)) + (n(q) - .5) * 4 * Math.sin(q * PI); y += hd * 15 * Math.sin(Math.min(1, q * 1.15) * PI) * (.7 + .6 * n(q + 3)); O.push([x, y, q > .04 && q < .7 ? .30 + .5 * n(q + 1) : .15, q > .9 ? .8 : 0]); }
    for (const q of [.3, .62, .85, 1.25]) O.push([lerp(xb, sh, q), W + lerp(2.6, 0, Math.min(1.3, Math.pow(q, .8))), 0, 1]);
    for (const c of O) if (k < 1) { c[1] = lerp(gnd(es, c[0]) - .05, c[1], k); c[2] *= k; } return O;
  }
  function landL(s) {
    const T = bluff(s), k = edgeMix(s), es = edgeS(s), n = q => vno(s / 13.5 + q * 5, q * 3.1), m = ridge(s / 46, 5.5), g = 9 * m * m; const O = [[-30.05, -.35, 0, 0], [-31.6, -.2, .1, .3], [-33.4 - n(1), .5 + n(2), .5, .2], [-35.2 - g * .5 - 1.6 * n(3), T * .36, 1, 0], [-37.8 - g * .6 - 2 * n(4), T * .42, .85, 0], [-39.2 - g - 1.8 * n(5), T * .74, 1, 0], [-42 - g - 1.6 * n(6), T * .80, .8, 0], [-43.4 - g * 1.2 - n(7), T * .98, 1, 0], [-46.5 - g * 1.2, T * 1.03 + .3, .25, 0], [-58, T * 1.06 + 1, 0, 0], [-80, T * 1.1 + 3, 0, 0], [-112, T * 1.1 + 5, 0, 0], [-160, T * .8, 0, 0]];
    for (const c of O) if (k < 1) { c[1] = lerp(gnd(es, c[0]) - .05, c[1], k); c[2] *= k; } return O;
  }
  // a skin over rows of columns, with smooth normals across chunk borders
  function* sheet(S0, len, NR, fn, uv0) {
    const A = []; for (let j = -1; j <= NR + 1; j++) { const s = S0 + j * len / NR, sc = clamp(s, r0.a, r0.b), c = fn(sc); A.push(c.map(q => { path.pos(s, q[0], q[1], P).sub(org); return [P.x, P.y, P.z, q[2], q[3], q[1], q[0]]; })); if (j % 14 === 13) yield; }
    const n = A[0].length, o = b.nv; if (!b.room(n * (NR + 1), (n - 1) * NR * 6)) return; b.fr(ID).col(0xffffff); const N = [0, 0, 0];
    for (let j = 1; j <= NR + 1; j++) { for (let i = 0; i < n; i++) { const p = A[j][i], a = A[j - 1][i], c = A[j + 1][i], d = A[j][Math.max(0, i - 1)], e = A[j][Math.min(n - 1, i + 1)], ux = c[0] - a[0], uy = c[1] - a[1], uz = c[2] - a[2], vx = e[0] - d[0], vy = e[1] - d[1], vz = e[2] - d[2]; N[0] = uy * vz - uz * vy; N[1] = uz * vx - ux * vz; N[2] = ux * vy - uy * vx; let l = 1 / (Math.hypot(...N) || 1); if (N[1] < 0) l = -l; b.kind(TERR, .5, p[3], p[4], p[5]); b.v(p[0], p[1], p[2], N[0] * l, N[1] * l, N[2] * l, S0 + (j - 1) * len / NR - uv0, p[6]); } if (j % 12 === 0) yield; }
    for (let j = 0; j < NR; j++) for (let i = 0; i < n - 1; i++) { const a = o + j * n + i; b.tri(a, a + 1, a + n + 1, a + n); }
  }
  const landY = (fn, s, x) => { const c = fn(s); for (let i = 1; i < c.length; i++) { const p = c[i - 1], q = c[i]; if ((x - p[0]) * (x - q[0]) <= 0) return lerp(p[1], q[1], (x - p[0]) / (q[0] - p[0] || 1)); } return c[c.length - 1][1]; };
  function glassHouse(s, x, sd, y, big) { // white slabs, glass between, the upper floor pushed out over the edge
    const o = at(s, x, y, (sd > 0 ? PI / 2 : -PI / 2) + rnd(-.5, .1) * sd), w = rnd(13, 19) * (big ? 1.15 : 1), d = rnd(8, 11), c = 0xd6d2c6; b.fr(o); solid(0x9a9184, .8); b.box(0, -7, -d / 2 - 1, w * .7, 7, d * .7, 3); solid(c); b.box(0, -.35, -d / 2 + 1.5, w + 2, .4, d + 4); b.col(0x5c5852); b.vol(GLASS, R(), -w / 2, w / 2, .05, 3.1, -d, 1, 3.1, 2.2, 1); solid(c); b.box(-.6, 3.1, -d / 2 + 1.2, w + 3, .42, d + 4); const u = w * .58, e = rnd(-1, 1) * w * .2; b.col(0x5c5852); b.vol(GLASS, R(), e - u / 2, e + u / 2, 3.5, 6.3, -d + .5, 2.6, 2.9, 2.4, 1); solid(c); b.box(e, 6.3, -d / 2 + 1.4, u + 2, .4, d + 4.4); solid(pick([0xb99b74, 0xd6d2c6, 0x8a6a4c])); b.box(e - u * .5 - .3, -.2, -d / 2, .7, 7.2, d + 1); solid(0xa8b4b4, .8, 1); b.box(0, 1.0, 3.4, w + 1.8, .06, .06, 5); for (let i = 0; i <= 6; i++) b.box(-w / 2 - .8 + i * (w + 1.6) / 6, .05, 3.4, .05, 1, .05, 3); glowAt(o, 0, 2, 2, 5, WARM, .10); }
  function van(s, x, rot, c1, c2, boards) { // a round-nosed bus, two colours, boards on the roof
    const o = at(s, x, .02, rot); b.fr(o); const w = .88, F = [[-2.15, .45], [-2.2, 1.0], [-2.05, 1.12], [-1.72, 1.86], [-1.45, 2.0], [1.95, 2.0], [2.15, 1.8], [2.2, .45]], side = (z, sg) => { solid(c1, 1, 1); b.q(-2.2, .4, z, 2.2, .4, z, 2.2, 1.12, z, -2.2, 1.12, z); solid(c2, 1, 1); b.q(-2.05, 1.12, z, 2.2, 1.12, z, 2.12, 1.98, z, -1.6, 1.98, z); solid(0x1c2428, 1, 1); for (let i = 0; i < 4; i++) { const a = -1.62 + i * .93; b.q(a + (i ? 0 : -.12), 1.22, z + sg * .015, a + .8, 1.22, z + sg * .015, a + .8, 1.78, z + sg * .015, a + (i ? 0 : .1), 1.78, z + sg * .015); } for (const a of [-1.35, 1.35]) { solid(0x17171a, 1); b.poly(Array.from({ length: 9 }, (_, i) => [a + Math.cos(i * .698) * .34, .33 + Math.sin(i * .698) * .34]), z + sg * .03, 0); } };
    side(w, 1); side(-w, -1); for (let i = 0; i < F.length - 1; i++) { const p = F[i], q = F[i + 1]; solid(i === 2 ? 0x1c2428 : i < 2 || i === 6 ? c1 : c2, 1, 1); b.q(p[0], p[1], -w, p[0], p[1], w, q[0], q[1], w, q[0], q[1], -w); } solid(0x1c2428, 1, 1); b.q(2.22, 1.25, -.6, 2.22, 1.25, .6, 2.16, 1.75, .6, 2.16, 1.75, -.6); if (boards) for (let i = 0; i < 2; i++) { solid(pick([0xd9593c, 0xe8c15a, 0x2f7f8c, 0xe9e2d0]), 1, 1); b.box((i - .5) * .3, 2.14 + i * .11, (i - .5) * .5, 3, .08, .5, 5); } solid(0x2a2724, .45); b.q(-2.5, .02, -1.2, 2.5, .02, -1.2, 2.5, .02, 1.2, -2.5, .02, 1.2); }
  function rock(s, x, h, r) { path.pos(s, x, 0, P).sub(org); const X = P.x, Z = P.z, Y = r0.W - org.y; b.fr(ID); const tw = () => rnd(-.16, .16) * r, L = [[Y - 1, r * 1.12]]; for (let i = 1; i < 5; i++) L.push([Y + h * i / 5 * rnd(.9, 1.1), r * (1.05 - .13 * i) * rnd(.85, 1.1), tw(), tw()]); L.push([Y + h, r * .22, tw(), tw()]); b.kind(TERR, .5, 1, 0, 0).col(0xffffff, .86); const o = b.nv; b.lathe(X, Z, L, 9, 1, .34, R); for (let i = o; i < b.nv; i++) { b.x[i * 4 + 3] = b.p[i * 3 + 1] - Y; b.u[i * 2] += s * .3; if (i - o >= 50) b.x[i * 4 + 1] = .25; } }
  function* pier(s) { // boardwalk on piles, pavilion, a small wheel at the end
    const sh = shore(s), e = path.elev(s), W = r0.W - e, y = W + 6.2, x0 = sh - 26, x1 = sh + 205, o = at(s, 0); b.fr(o); const z = 0; solid(0x8a7458, .85); b.box((x0 + x1) / 2, y - .5, z, x1 - x0, .5, 13); solid(0xc9c0ac); for (const k of [-6.4, 6.4]) { b.box((x0 + x1) / 2, y + .95, k, x1 - x0, .1, .12, 5); b.box((x0 + x1) / 2, y + .45, k, x1 - x0, .07, .08, 5); } solid(0x5a4a3a, .75); for (let x = x0 + 6, i = 0; x < x1; x += 9, i++) { for (const k of [-5.6, 0, 5.6]) b.box(x, W - 1, k, .5, 6.8, .5, 3); b.bar(x, W + .5, -5.6, x, y - .6, 5.6, .2); solid(0xc9c0ac); if (i % 2 === 0) { b.box(x, y, 6.4, .14, 1.05, .14, 3); b.box(x, y, -6.4, .14, 1.05, .14, 3); } if (i % 3 === 1) { solid(0x3f4a48, .9); b.box(x, y, 6.1, .14, 4.4, .14, 3); lit(0xffe0b0, .5); b.box(x, y + 4.4, 6.1, .34, .4, .34); glowAt(o, x, y + 4.6, 6.1, .9, WARM, .45); } solid(0x5a4a3a, .75); } yield;
    const hut = (x, w, d, h, c, rc) => { b.col(c); b.vol(SHOP, R(), x - w / 2, x + w / 2, y, y + h, -d / 2, d / 2, 4, 3, 1); hip(x - w / 2, x + w / 2, -d / 2, d / 2, y + h, 2.4, 1, rc); }; hut(x0 + 40, 15, 8, 3.8, 0xc9b48f, 0x2f6f72); hut(x0 + 78, 12, 8, 3.6, 0xc98f6c, 0xb84c35); hut(x0 + 112, 18, 9, 4.2, 0xd2cec2, 0x2f6f72); hut(x1 - 9, 12, 9, 4, 0xd2cec2, 0xa8583a); solid(0xd2cec2); b.box(x1 - 9, y + 5, 0, 3.4, 5, 3.4); hip(x1 - 10.7, x1 - 7.3, -1.7, 1.7, y + 10, 2, .5, 0xa8583a); yield;
    // coaster-like hump of white trestles
    solid(0xd2cec2, .95); let py = 0; for (let i = 0; i <= 14; i++) { const x = x0 + 128 + i * 2.6, h = 4 + 6.5 * Math.abs(Math.sin(i * .42)); b.bar(x, y, -3.4, x, y + h, -3.4, .22); if (i) { b.col(0xb84c35); b.bar(x - 2.6, y + py, -3.4, x, y + h, -3.4, .4); b.col(0xd2cec2, .95); b.bar(x - 2.6, y, -3.4, x, y + h, -3.4, .14); } py = h; }
    const wx = x1 - 34, wr = 14.5, wy = y + wr + 3, n = 18, C = [0xd9593c, 0xe8c15a, 0x2f7f8c, 0xd98a9a]; for (const q of [-1.1, 1.1]) { for (let i = 0; i < n; i++) { const a = i / n * 6.283, c = (i + 1) / n * 6.283; solid(0xdcd6c8); b.bar(wx + Math.cos(a) * wr, wy + Math.sin(a) * wr, q, wx + Math.cos(c) * wr, wy + Math.sin(c) * wr, q, .34); if (i % 2 === 0) b.bar(wx, wy, q, wx + Math.cos(a) * wr, wy + Math.sin(a) * wr, q, .16); lit(i & 1 ? 0xff8f78 : 0xffd9a0, .70); b.bar(wx + Math.cos(a) * wr * .93, wy + Math.sin(a) * wr * .93, q * 1.1, wx + Math.cos(c) * wr * .93, wy + Math.sin(c) * wr * .93, q * 1.1, .14); } solid(0xc9c0ac); b.bar(wx - 6, y, q * 2, wx, wy, q, .5); b.bar(wx + 6, y, q * 2, wx, wy, q, .5); } for (let i = 0; i < n; i += 2) { const a = i / n * 6.283; solid(C[i / 2 % 4]); b.box(wx + Math.cos(a) * wr, wy + Math.sin(a) * wr - 2.0, 0, 1.9, 1.5, 1.7); b.box(wx + Math.cos(a) * wr, wy + Math.sin(a) * wr - .1, 0, 2.2, .16, 2); } glowAt(o, wx, wy, 1.6, 9, PINK, .10);
    // arch where the pier leaves the promenade
    solid(0x20405a); for (const k of [-6, 6]) b.box(x0 + 10, y, k, .5, 7, .5, 4); b.fr(at(s - 7.2, x0 + 16, 0, .1)); board(b.o, y + 4.6, 12, 4.4, miscUV(3), .8, 4.6); yield; }
  function lighthouse(s, x) { const y = landY(landR, s, x) - .5, o = at(s, x, y); b.fr(o); solid(0xd8d3c6, 1, 0, 2); b.lathe(0, 0, [[0, 3.1], [1, 2.8], [11, 2.15], [16, 1.9]], 12); solid(0xa83a2c); b.lathe(0, 0, [[6.2, 2.52], [9.4, 2.33]], 12); solid(0x2f3234, .9, 1); b.lathe(0, 0, [[16, 2.6], [16.4, 2.6]], 12); b.lathe(0, 0, [[17.4, 2.55], [17.5, 2.55]], 12); lit(0xffe3b4, .55); b.lathe(0, 0, [[16.4, 1.35], [18.9, 1.35]], 8); solid(0xa83a2c); b.lathe(0, 0, [[18.8, 1.8], [19.8, 1.0], [20.8, .06]], 12); b.col(0xd8d3c6); b.vol(WALL, .35, 5, 15, -.5, 3.4, -4, 3, 3.6, 3.2, 1); hip(5, 15, -4, 3, 3.4, 2.4, .6, 0xa83a2c); glowAt(o, 0, 17.6, 0, 3.2, CREAM, .8); }
  function* coast(S0) {
    const S1 = S0 + CL, n = r0.b - r0.a, inC = s => s >= S0 && s < S1; yield* sheet(S0, CL, 60, landL, r0.a); yield* sheet(S0, CL, 40, landR, r0.a); yield;
    /* bluffs: houses on the lip, scrub on the ledges, agaves by the road */
    for (let i = 0; i < 5; i++) { const s = S0 + (i + rnd(.25, .75)) * CL / 5, T = bluff(s); if (T > 11 && END(s) > 90 && R() < .62) { if (R() < .3) { const w = rnd(12, 17); b.fr(at(s, -50, T * 1.04 + .6, -PI / 2 + rnd(0, .5))); solid(0x9a9184, .8); b.box(0, -6, -5, w * .9, 6.2, 9, 3); b.col(pick([0xd2cec2, 0xc9b48f, 0xc98f6c])); b.vol(WALL, .82, -w / 2, w / 2, 0, 6.3, -11, 0, 3.2, 3); hip(-w / 2, w / 2, -11, 0, 6.3, 2.5); } else glassHouse(s, -50 - rnd(0, 3), -1, T * 1.04 + 1.4, R() < .4); b.fr(at(s, 0)); for (let k = 0; k < 3; k++) { path.pos(s + rnd(-14, 14), -57 - rnd(0, 6), T + 1, P).sub(org); b.fr(ID); cypress(P.x, P.y, P.z, rnd(6, 10)); } } else if (END(s) > 60) { palm(s, -44, landY(landL, s, -44) - .3, rnd(9, 14), 2); palm(s + 5, -48, landY(landL, s + 5, -48) - .3, rnd(11, 16), 2); } yield; }
    for (let i = 0; i < 70; i++) { const s = S0 + R() * CL, q = R(), x = q < .35 ? rnd(-32, -34) : q < .7 ? rnd(-37, -44) : rnd(-46, -76), y = landY(landL, s, x); if (END(s) < 12) continue; bush(s, x, y - .25, rnd(.7, q < .7 ? 1.5 : 2.6)); if (i % 12 === 0) yield; }
    for (let i = 0; i < 12; i++) { const s = S0 + R() * CL, x = i & 1 ? rnd(-31.4, -33) : rnd(13, 14.6); agave(s, x, (x > 0 ? -.3 : 0) + (END(s) < 60 ? gnd(edgeS(s), x) * (1 - edgeMix(s)) : 0), rnd(.8, 1.5), x < 0 && R() < .4); } yield;
    /* seaward slope: scrub, a few palms, the turn-out with its vans */
    for (let i = 0; i < 34; i++) { const s = S0 + R() * CL, x = lerp(16, shore(s) - 40, R()), t = turnout(s); if (x < 30 && t > .05) continue; bush(s, x, landY(landR, s, x) - .3, rnd(.9, 2.2)); if (i % 12 === 0) yield; }
    for (const c of [330, 330 + n / 2]) for (let i = 0; i < 9; i++) { const s = r0.a + c - 38 + i * 8.4; if (!inC(s)) continue; const V = [[0x2f7f8c, 0xe0d8c6], [0xd2763c, 0xe0d8c6], [0x9cab7c, 0xe4dcc8], [0xb23a2c, 0xe0d0b0], [0xd9b04a, 0xe9e2d0]][i % 5]; if (hsh(i, c | 0) < .82) van(s, 19.5 + rnd(-.3, .3), .35 + rnd(-.06, .06), V[0], V[1], R() < .75); if (i % 3 === 0) palm(s + 4, 25.5, -.4, rnd(10, 16), 2); }
    yield; for (let i = 0; i < 5; i++) { const s = S0 + (i + R()) * CL / 5; if (END(s) > 70 && turnout(s) < .1 && R() < .6) { const y = landY(landR, s, 17); palm(s, 17 + rnd(0, 3), y - .4, rnd(9, 15), 2); if (R() < .6) palm(s + 3.4, 18.6, y - .8, rnd(8, 12), 2); } } yield;
    /* houses on stilts along the sand */
    for (let s = Math.ceil(S0 / 17) * 17; s < S1; s += 17) { const f = (s - r0.a) / n; if (!((f > .25 && f < .36) || (f > .64 && f < .75))) continue; const x = shore(s) - 24, W = r0.W - path.elev(s), w = rnd(10.5, 13.5), y = W + 2.7, h = 3 * (R() < .7 ? 1 : 2), c = pick([0xd2cec2, 0x9fb0ac, 0xc9b48f, 0xc98f6c, 0xb8a58c, 0x7f98a0]); b.fr(at(s, x, 0, -PI / 2)); /* +z looks at the sea */ solid(0x5a4a3a, .8); for (const a of [-w / 2 + .4, 0, w / 2 - .4]) for (const z of [-10, -4, 3.4]) b.box(a, W - .5, z, .34, 3.2, .34, 3); solid(0x9a8464); b.box(0, y - .3, -2.8, w + .6, .3, 14.4); b.col(c); b.vol(R() < .25 ? GLASS : WALL, .1 + .3 * R(), -w / 2, w / 2, y, y + h, -10, 0, 3.1, 3, 1); R() < .55 ? hip(-w / 2, w / 2, -10, 0, y + h, 2.3, .7, pick([0x8f887c, 0x9a6a50, 0x7d8a8c])) : flat(-w / 2, w / 2, -10, 0, y + h, 0xd6d2c6, .8, .3); solid(0xe0d8c6); b.box(0, y + .95, 4.3, w + .5, .08, .08, 5); if (R() < .5) glowAt(b.o, 0, y + 2, -10.6, 2.2, WARM, .22); yield; }
    /* out at sea */
    for (let i = 0; i < 5; i++) { const s = S0 + (i + R()) * CL / 5, f = (s - r0.a) / n, h = rnd(6, 21); if (END(s) < 120 || Math.abs(f - .5) < .05) continue; const x = shore(s) + rnd(40, 170); rock(s, x, h, h * rnd(.38, .6)); if (R() < .6) rock(s + rnd(8, 14), x + rnd(-10, 10), h * .4, h * .28); } yield;
    if (inC(r0.a + n * .5)) yield* pier(r0.a + n * .5); if (inC(r0.b - 120)) lighthouse(r0.b - 120, shore(r0.b - 120) - 66);
  }

  /* ================= the hills of a run: one mesh in a frame along the chord of the road ================= */
  const F = { o: new THREE.Vector3(), cs: 1, sn: 0, h: 0, n: 0, v: [], e: [], st: 25 };
  function frame(q) { // tabulates how far the road strays from its chord
    path.pos(q.a, 0, 0, F.o); path.pos(q.b, 0, 0, Q); F.h = Math.atan2(Q.x - F.o.x, -(Q.z - F.o.z)); F.cs = Math.cos(F.h); F.sn = Math.sin(F.h); F.v.length = F.e.length = 0; let s = Math.max(0, q.a - 400), pu = -1e9, pv = 0, pe = 0; const U0 = -400; F.len = Math.hypot(Q.x - F.o.x, Q.z - F.o.z); F.us = Math.min(F.len * .56, 1150);
    for (; F.v.length * F.st + U0 < F.len + 400; s += 8) { path.pos(s, 0, 0, P); const dx = P.x - F.o.x, dz = P.z - F.o.z, u = dx * F.sn - dz * F.cs, v = dx * F.cs + dz * F.sn; while (F.v.length * F.st + U0 <= u && F.v.length < 400) { const t = clamp((F.v.length * F.st + U0 - pu) / (u - pu || 1), 0, 1); F.v.push(lerp(pu < -1e8 ? v : pv, v, t)); F.e.push(lerp(pu < -1e8 ? P.y : pe, P.y, t)); } pu = u; pv = v; pe = P.y; }
  }
  const tab = (T, u) => { const f = clamp((u + 400) / F.st, 0, T.length - 1.001), i = f | 0; return lerp(T[i], T[i + 1], f - i); };
  function hillY(q, u, d) { // height above the road, d = metres from the road (+ right)
    const c = q.kind === 'coast', bump = c || d > 0 ? 0 : 46 * Math.exp(-(((u - F.us) / 190) ** 2) - (((d + 370) / 130) ** 2)), a = Math.abs(d), sg = Math.sign(d), k = smooth(-30, 330, u) * smooth(-30, 330, F.len - u), n1 = vno(u / 260 + q.sd, d / 330 + 9), n2 = ridge(u / 150 + q.sd * 1.7, d / 260), n3 = ridge(u / 62, d / 85 + 4), n4 = vno(u / 24, d / 24);
    const low = smooth(c ? 125 : 135, 420, a), hi = smooth(300, 820, a); let y = (low * (34 + 52 * n2 + 26 * n1) + hi * (40 + 74 * n1) + low * (13 * n3 + 5 * n4)) * (sg > 0 ? .42 : c ? 1.15 : 1); return (c ? -4 : -3.2) + (y + bump) * k + (c ? smooth(400, 125, a) * 6 * k : 0);
  }
  const hillAt = (q, u, d, rot = 0) => { const v = tab(F.v, u) + d; return { x: F.o.x + F.sn * u + F.cs * v - H.org.x, y: tab(F.e, u) + hillY(q, u, d) - H.org.y, z: F.o.z - F.cs * u + F.sn * v - H.org.z, cs: Math.cos(F.h + rot), sn: Math.sin(F.h + rot) }; };
  function* buildHills(q) {
    const sides = q.kind === 'coast' ? [-1] : [-1, 1], cols = [q.kind === 'coast' ? 128 : 126, 142, 160, 180, 202, 226, 252, 282, 316, 354, 396, 444, 500, 566, 644, 740, 860, 1000]; frame(q); H.org.copy(F.o); r0 = q; b = hb; b.clear(); sl = null; const save = () => { b = hb; r0 = q; sl = null; org.copy(H.org); R = H.R; }; H.R = rng(q.id * 977 + 5); save();
    const U0 = -40, U1 = F.len + 40, NU = Math.ceil((U1 - U0) / 19), Yh = (u, d) => tab(F.e, u) + hillY(q, u, d);
    for (const sg of sides) { const o = b.nv, n = cols.length; for (let j = 0; j <= NU; j++) { const u = lerp(U0, U1, j / NU), v0 = tab(F.v, u); for (let i = 0; i < n; i++) { const d = sg * cols[i], v = v0 + d, y = Yh(u, d), yu = (Yh(u + 6, d) - Yh(u - 6, d)) / 12, yd = (Yh(u, d + 5) - Yh(u, d - 5)) / 10, sl2 = Math.hypot(yu, yd); let nx = -yd, nz = yu; const l = 1 / Math.hypot(nx, 1, nz); b.fr(ID).col(0xffffff); b.kind(TERR, .5, smooth(.42, .85, sl2) * .85, 0, y - F.o.y); const wx = F.o.x + F.sn * u + F.cs * v - H.org.x, wz = F.o.z - F.cs * u + F.sn * v - H.org.z; b.v(wx, y - H.org.y, wz, (nx * F.cs - nz * F.sn) * l, l, (nx * F.sn + nz * F.cs) * l, u, d); } if (j % 2) { yield; save(); } } for (let j = 0; j < NU; j++) for (let i = 0; i < n - 1; i++) { const a = o + j * n + i; b.tri(a, a + 1, a + n + 1, a + n); } yield; save(); }
    /* houses on the slopes, with their cypresses */
    const nh = Math.round(F.len / (q.kind === 'coast' ? 34 : 17)); for (let i = 0; i < nh; i++) { const sg = q.kind === 'coast' || R() < .72 ? -1 : 1, u = rnd(120, F.len - 120), d = sg * (165 + R() * R() * 330), w = rnd(12, 20), o = hillAt(q, u, d, (sg > 0 ? PI / 2 : -PI / 2) + sg * rnd(-.9, .3)); b.fr(o); solid(0x9a8a72, .75); b.box(0, -9, -5, w * .9, 9.3, 9, 3); const white = R() < .5; if (white) { solid(0xd2cec2); b.box(0, .2, -4, w + 2, .4, 12, 5); b.col(0x5c5852); b.vol(GLASS, R(), -w / 2, w / 2, .5, 3.6, -9, 1, 3.1, 2.6); solid(0xd2cec2); b.box(0, 3.6, -4, w + 2.4, .45, 12.5, 5); if (R() < .5) { b.col(0xd2cec2); b.vol(WALL, .6, -w * .1, w / 2, 4, 7, -9, -1, 3, 3); solid(0xd2cec2); b.box(w * .2, 7, -5, w * .64, .35, 9, 5); } } else { const h = R() < .5 ? 3.6 : 6.6; b.col(pick(STUC)); b.vol(WALL, .82 * R(), -w / 2, w / 2, 0, h, -9, 0, 3.2, 3.2); hip(-w / 2, w / 2, -9, 0, h, 2.4); } for (let k = 0; k < 3; k++) cypress(rnd(-w * .8, w * .8), -2, rnd(-12, 5), rnd(6, 11)); yield; save(); }
    /* trees in the folds */
    for (let i = 0; i < 110; i++) { const sg = q.kind === 'coast' || R() < .6 ? -1 : 1, u = rnd(60, F.len - 60), d = sg * (140 + R() * 330), o = hillAt(q, u, d); b.fr(ID); const r = rnd(2.4, 5.2); blob(o.x, o.y - .8, o.z, r, r * 1.25, pick([0x47522f, 0x59633a, 0x4c5a36]), rnd(.75, 1), 6); if (i % 6 === 5) { yield; save(); } }
    if (q.kind === 'palms') {
      /* the big letters, one after the other along a contour, turned towards the rider coming in */
      const us = F.us, best = d => hillY(q, us, d); let D = -270; for (let d = -250; d > -420; d -= 10) if (best(d) > 88) { D = d; break; } else D = d; const LW = 15, LH = 22, rot = -.62, T = 3.1, S = { R: [[0, 0, 0, 1], [0, 1, .72, 1], [.72, 1, .72, .5], [.72, .5, 0, .5], [.25, .5, .78, 0]], E: [[0, 0, 0, 1], [0, 1, .78, 1], [0, .5, .62, .5], [0, 0, .78, 0]], D: [[0, 0, 0, 1], [0, 1, .5, 1], [.5, 1, .78, .75], [.78, .75, .78, .25], [.78, .25, .5, 0], [.5, 0, 0, 0]], L: [[0, 0, 0, 1], [0, 0, .74, 0]], I: [[.38, 0, .38, 1]], N: [[0, 0, 0, 1], [0, 1, .78, 0], [.78, 0, .78, 1]] };
      const c0 = Math.cos(rot), s0 = Math.sin(rot); [...'REDLINE'].forEach((ch, i) => { const t = (i - 3) * (LW + 2.6), u = us - t * s0, d = D + t * c0, o = hillAt(q, u, d, rot); o.y += 2.5 + 1.2 * Math.sin(i * 2.1); b.fr(o); for (const [x0, y0, x1, y1] of S[ch]) { const w = LW - T, X0 = -LW / 2 + T / 2 + x0 * w / .78, X1 = -LW / 2 + T / 2 + x1 * w / .78, Y0 = T / 2 + y0 * (LH - T), Y1 = T / 2 + y1 * (LH - T), l = Math.hypot(X1 - X0, Y1 - Y0) || 1, ex = (X1 - X0) / l * T / 2, ey = (Y1 - Y0) / l * T / 2, ax = X0 - ex, ay = Y0 - ey, bx = X1 + ex, by = Y1 + ey; b.kind(SOLID, .5, 0, 0, 1).col(0xe2ded2, 1, .955); b.q(ax + ey, ay - ex, 0, bx + ey, by - ex, 0, bx - ey, by + ex, 0, ax - ey, ay + ex, 0); b.col(0xa8a294, .8); b.q(ax + ey, ay - ex, 0, bx + ey, by - ex, 0, bx + ey, by - ex, -1, ax + ey, ay - ex, -1); b.q(ax - ey, ay + ex, 0, bx - ey, by + ex, 0, bx - ey, by + ex, -1, ax - ey, ay + ex, -1); b.q(ax + ey, ay - ex, 0, ax - ey, ay + ex, 0, ax - ey, ay + ex, -1, ax + ey, ay - ex, -1); b.q(bx + ey, by - ex, 0, bx - ey, by + ex, 0, bx - ey, by + ex, -1, bx + ey, by - ex, -1); } solid(0x7a6f5e, .7); for (const x of [-LW * .3, LW * .3]) { b.bar(x, -6, -1.2, x, LH * .75, -1, .5); b.bar(x, -6, -9, x, LH * .7, -1.2, .4); } }); yield; save();
      /* the observatory on its ridge */
      const uo = Math.min(F.len - 260, us + 430); let Do = -330, yb = -1; for (let d = -290; d > -560; d -= 15) { const y = hillY(q, uo, d); if (y > yb) { yb = y; Do = d; } } const o = hillAt(q, uo, Do, -.5); o.y += 1; b.fr(o); solid(0xb9ac94, .85); b.box(0, -14, 0, 62, 14, 24, 4); b.col(0xd8d3c6); b.vol(WALL, .25, -29, 29, 0, 6.5, -9, 7, 6.5, 4.4); solid(0xd8d3c6); b.box(0, 6.5, -1, 59, .7, 17, 5); const dome = (x, r, y, w) => { b.kind(WALL, .3, w, w, 2.6).col(0xd8d3c6); b.lathe(x, 0, [[y, r], [y + w, r]], 16); solid(0x7f8f88, 1, 1); b.lathe(x, 0, Array.from({ length: 6 }, (_, i) => [y + w + Math.sin(i / 5 * PI / 2) * r * 1.02, Math.cos(i / 5 * PI / 2) * r * 1.02 + .02]), 16); }; dome(0, 9, 6.5, 5); dome(-25, 4.6, 6.5, 2.4); dome(25, 4.6, 6.5, 2.4); lit(0xffdcae, .90); b.box(0, .2, 7.4, 56, .25, .2, 5); yield; save();
    }
    yield; save(); hb.upload('hills'); hills.position.copy(H.org); hills.updateMatrixWorld();
  }
  function buildWater(q) {
    if (waterR === q) return; waterR = q; r0 = q; const n = WD.length, a = q.a - 40, l = q.b - q.a + 80; path.pos(q.a, 0, 0, Q); let i = 0; for (let j = 0; j < WR; j++) { const s = a + l * j / (WR - 1), sh = shore(clamp(s, q.a, q.b)); for (const d of WD) { path.pos(s, sh + d, 0, P); wP[i * 3] = P.x - Q.x; wP[i * 3 + 1] = 0; wP[i * 3 + 2] = P.z - Q.z; wD[i * 2] = d; wD[i * 2 + 1] = s - q.a; i++; } }
    const h = (path.heading(q.a) + path.heading((q.a + q.b) / 2) + path.heading(q.b)) / 3, c = Math.cos(h), sn = Math.sin(h); let lo = 1e9, L = 0; for (let s = q.a; s <= q.b; s += 40) { path.pos(s, 0, 0, P); lo = Math.min(lo, (P.x - Q.x) * c + (P.z - Q.z) * sn); L = Math.max(L, (P.x - Q.x) * sn - (P.z - Q.z) * c); }
    for (const [u, v] of [[-200, lo + 60], [-200, 4200], [L + 3200, 4200], [L + 3200, lo + 60]]) { wP[i * 3] = sn * u + c * v; wP[i * 3 + 1] = -.4; wP[i * 3 + 2] = -c * u + sn * v; wD[i * 2] = 900; wD[i * 2 + 1] = 0; i++; }
    wG.attributes.position.needsUpdate = wG.attributes.aD.needsUpdate = true; water.position.set(Q.x, q.W, Q.z); water.updateMatrixWorld();
    sea.value.set(c, sn, sea.value.z); treePos.length = 0; for (let k = Math.ceil(q.a / 160); k * 160 < q.b; k++) treePos.push(path.pos(k * 160, 0, 0).clone());
  }

  /* ---- what other modules draw here and must not: plain ground and tree belt where the sea is, the city skyline out over the water ---- */
  const sea = { value: new THREE.Vector3(1, 0, 0) }, treePos = [], hid = []; let chunksG = null;
  { const g = ctx.modules.scenery?.group, ring = g?.children.find(o => o.isMesh && o.material?.uniforms?.uDay && o.material.uniforms.map); if (ring) { const m = ring.material; m.uniforms.uSea = sea; m.fragmentShader = 'uniform vec3 uSea;' + m.fragmentShader.replace(/\}\s*$/, ' float az=vU.x*3.14159265-1.25; gl_FragColor.a*=1.-uSea.z*smoothstep(-.42,-.05,dot(vec2(sin(az),-cos(az)),uSea.xy)); }'); m.needsUpdate = true; } chunksG = g; }
  function tidy(q, s) {
    const G = ctx.modules.road?.slots; if (G) for (let i = 0; i < G.length; i++) { const g = G[i], z = g.i === null ? -1 : g.i * 100, on = q && z >= q.a && z < q.b; if (on) { g.ground.mesh.visible = false; hid[i] = 1; } else if (hid[i]) { hid[i] = 0; g.ground.mesh.visible = true; } }
    if (q && chunksG) for (const g of chunksG.children) if (!g.isMesh) for (let i = 0; i < treePos.length; i++) if (Math.abs(g.position.x - treePos[i].x) + Math.abs(g.position.z - treePos[i].z) < .5) { for (const m of g.children) if (m.isInstancedMesh) m.visible = false; break; }
    sea.value.z = q ? smooth(q.a - 600, q.a - 60, s) * (1 - smooth(q.b - 260, q.b - 20, s)) : 0;
  }

  /* ================= streaming ================= */
  function* build(q) {
    const S0 = q.c * CL; path.pos(S0, 0, 0, q.org); q.b.clear(); q.gn = 0; q.p0 = q.p1 = 0; q.r = run(S0 + 1); q.R = rng(q.c * 6151 + 29); const g = q.r.kind === 'coast' ? coast(S0) : palms(S0);
    while (true) { sl = q; b = q.b; org.copy(q.org); R = q.R; r0 = q.r; if (g.next().done) break; yield; }
    yield; q.b.upload(q.c); for (let i = q.gn; i < GL; i++) gA.setW(q.k * GL + i, 0); q.m.position.copy(q.org); q.m.updateMatrixWorld(); q.sh.position.copy(q.org); q.sh.updateMatrixWorld();
  }
  let cell = NaN, warm = 8, next = null, day = true;
  const up = q => { gA.addUpdateRange(q.k * GL * 4, GL * 4); gB.addUpdateRange(q.k * GL * 4, GL * 4); gA.needsUpdate = gB.needsUpdate = true; }; gA.onUploadCallback = () => gA.clearUpdateRanges(); gB.onUploadCallback = () => gB.clearUpdateRanges();
  const want = [];
  function stream(s, all) {
    const c = Math.floor(s / 10);
    if (c !== cell || all) {
      cell = c; want.length = 0; for (let k = Math.max(0, Math.floor((s - 12) / CL)); k * CL < s + 1400 && want.length < NC; k++) if (KINDS[path.area(k * CL + 1)]) want.push(k);
      for (const q of slots) if (q.c >= 0 && !want.includes(q.c)) { q.c = -1; q.job = null; q.ready = false; q.m.visible = q.sh.visible = false; if (q.gn) { for (let i = 0; i < GL; i++) gA.setW(q.k * GL + i, 0); up(q); } q.gn = 0; }
      for (const k of want) if (!slots.some(q => q.c === k)) { const q = slots.find(q => q.c < 0); if (q) { q.c = k; q.ready = false; q.m.visible = q.sh.visible = false; q.job = build(q); } }
      next = want.length ? run(want[0] * CL + 1) : null; if (next && H.r !== next) { H.r = next; H.ready = false; hills.visible = false; H.job = buildHills(next); if (next.kind === 'coast') buildWater(next); }
    }
    let busy = !!H.job; for (let i = 0; i < NC; i++) if (slots[i].job) busy = true; if (busy) { const t0 = performance.now(); let late = false; for (const k of want) { const q = slots.find(q => q.c === k); while (q?.job) { if (q.job.next().done) { q.job = null; q.ready = true; up(q); if (!all) late = true; } if (!all && (late || performance.now() - t0 > .8)) return show(s); } } while (H.job) { if (H.job.next().done) { H.job = null; H.ready = true; } if (!all && performance.now() - t0 > .8) break; } }
    show(s);
  }
  function show(s) {
    if (warm > 0) return; const q = next, on = q && q.a - s < 950 && q.b > s - 12, co = on && q.kind === 'coast';
    for (const q of slots) { const a = q.c * CL - s, z = a + CL; q.m.visible = q.ready && a < 945 && z > -12; if (q.ready) q.m.material = z > 780 ? matF : mat; q.sh.visible = q.m.visible && day && q.p1 > q.p0 && a < 105 && z > 0; }
    hills.visible = on && H.ready; if (on) uIn.value = 1 - smooth(700, 940, q.a - s); water.visible = co && waterR === q; glow.visible = on && U.uDk.value > 0; tidy(co ? q : null, s);
  }
  return {
    root, slots, hills, stats: () => ({ chunks: slots.map(q => [q.c, q.m.visible, q.b.nv, q.b.ni / 3, (q.p1 - q.p0) / 3]), hills: [hills.visible, hb.nv, hb.ni / 3], water: water.visible }),
    update(dt, st) { U.uT.value = st.t % 3600; if (warm > 0 && !--warm) { for (const q of slots) q.m.frustumCulled = q.sh.frustumCulled = true; hills.frustumCulled = true; } stream(st.s, false); },
    reset(st) { stream(st.s, true); },
    setTheme(t) {
      U.uNight.value = t === 'night' ? 1.45 : t === 'day' ? 0 : 1; U.uDk.value = t === 'night' ? 1 : t === 'day' ? 0 : .6; day = t !== 'night'; const T = ctx.modules.sky?.theme; if (!T) return;
      E.uSun.value.copy(T.sunDir); E.uSunC.value.copy(T.sun).multiplyScalar(T.sunI); E.uAmb.value.copy(T.mid).lerp(T.horizon, .5).multiplyScalar(t === 'day' ? 1.1 : .9); E.uHor.value.copy(T.horizon); E.uMid.value.copy(T.mid); E.uFogC.value.copy(T.fog); E.uFogD.value = T.fogD;
      E.uDeep.value.setRGB(...(t === 'day' ? [.012, .058, .098] : t === 'dusk' ? [.020, .030, .046] : [.0014, .0018, .0042])); E.uShal.value.setRGB(...(t === 'day' ? [.075, .185, .185] : t === 'dusk' ? [.050, .062, .070] : [.0030, .0036, .0060]));
    },
  };
}
