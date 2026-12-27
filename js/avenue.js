// avenue.js: two area kinds of the route. metro: an elevated railway on pillars along the median, station, trains, shops below.
// market: dense shop-houses, signs, balconies, awnings, bulbs, parked autos and trucks, a petrol station.
// 160 m chunks, each ONE merged mesh with one material (what a surface is = ex.x), built a slice per frame ahead of the rider.
import * as THREE from 'three';
import { rng, canvasTex } from './util.js';

const CL = 160, NC = 7, CAP = 60000;
const DX = -11.1, DY = 11.2, DBOT = 8.8;                  // metro: deck centre, deck top, girder soffit
const FRONT = { market: [17, -34], metro: [19.5, -35] };  // shop fronts, right and left
const K = { WALL: 0, WIN: 1, SHUT: 2, SHOP: 3, SIGN: 4, PAINT: 5, STRIPE: 6, PAVE: 7, SOFF: 8, LINE: 9, AWN: 10, TRAIN: 11, FARF: 12, RAIL: 13, CORR: 14 };
// the railway swings in from the left at both ends of an area; d = metres from the area start
const deckX = d => { const u = Math.max(0, d < 400 ? (190 - d) / 160 : (d - 610) / 160); return DX - 80 * u * u; };
const D0 = 30, D1 = 770, ST0 = 355, ST1 = 445;

/* ================= sign atlas: 2048 x 2048, 4 x 14 boards, 16 blades, posters ================= */
const DEV = '"Kohinoor Devanagari","Devanagari Sangam MN","Noto Sans Devanagari","Helvetica Neue",Arial,sans-serif', LAT = '"Avenir Next Condensed","Helvetica Neue",Arial,sans-serif';
const BOARDS = [['चाय • नाश्ता', 'GOPI TEA STALL', '#c8161d', '#fff3c4'], ['मेडिकल', 'NIRVAN MEDICO', '#0c7a45', '#ffffff'], ['मिठाई भंडार', 'Madhuvan Sweets', '#f4b41a', '#7a1010'], ['RAMYA SILKS', 'साड़ी • Sarees', '#7b1457', '#ffe08a'], ['मोबाइल', 'ZIVA MOBILES', '#1246a8', '#ffffff'], ['KIRAN ELECTRICALS', 'बिजली • Fans • Lights', '#f6f2e6', '#b3141c'], ['जूते चप्पल', 'Kadam Footwear', '#19191c', '#ffc73a'], ['HOTEL ANVI', 'शुद्ध शाकाहारी', '#0e5a37', '#ffe94a'],
  ['ढाबा', 'Pavan Da Dhaba', '#a81f12', '#ffdf5a'], ['TARANG TAILORS', 'सूट • शर्ट', '#eae5d8', '#1b2f6e'], ['किराना स्टोर', 'Omkari Kirana', '#e8581a', '#ffffff'], ['BLUE LOTUS CAFE', 'Coffee  Snacks', '#0b2c4d', '#7fe3ff'], ['पान', 'SHREENA PAAN', '#0f7d3b', '#fff36b'], ['ARJAN TYRES', 'टायर • पंचर', '#ffd21c', '#141414'], ['चश्मा घर', 'DRISHTA OPTICS', '#ffffff', '#0a59a8'], ['NOVA COMPUTERS', 'Repair  Print  Xerox', '#17191f', '#37e08a'],
  ['फल सब्ज़ी', 'Hariyal Fresh', '#2b8a2e', '#ffffff'], ['MEHRAN BIRYANI', 'दम बिरयानी', '#5a0d12', '#ffb52e'], ['गहने', 'SUVARNI JEWELS', '#2a0a26', '#f3c65a'], ['BOLT AUTO PARTS', 'ऑटो पार्ट्स', '#c51a1a', '#ffffff'], ['लस्सी', 'PUNAM LASSI', '#fff6df', '#c2410c'], ['STAR BRIGHT PAINTS', 'रंग • पेंट', '#5b2bc0', '#ffffff'], ['किताबें', 'VIDYANI BOOKS', '#f3eee0', '#123f7a'], ['FIT ZONE GYM', '1st Floor', '#101013', '#ff4a2e'],
  ['कपड़े', 'TRISHA FASHION', '#e01b6a', '#ffffff'], ['ATM', '24 HOURS', '#0d3e91', '#ffffff'], ['बेकरी', 'OVEN & CO BAKERY', '#5c3217', '#ffe2ad'], ['ROYALTON LODGE', 'Rooms AC / Non AC', '#0b1d3f', '#ffd76b'], ['हार्डवेयर', 'SETHIYA HARDWARE', '#ffcf1f', '#a31212'], ['QUICKLY PHOTO', 'पासपोर्ट फोटो', '#1aa3b8', '#ffffff'], ['जूस', 'RASILA JUICE', '#ff8a00', '#ffffff'], ['DR. A. VENU CLINIC', 'दवाखाना', '#ffffff', '#c1121f'],
  ['VASANT NAGAR', 'वसंत नगर  मेट्रो', '#143a8c', '#ffffff'], ['LAKSHYA CHOWK', 'लक्ष्य चौक  मेट्रो', '#143a8c', '#ffffff'], ['NAVYA FUEL', 'पेट्रोल • डीज़ल', '#ffffff', '#0a7a3e'], ['NAVYA FUEL', '', '#0a7a3e', '#ffffff']];
const BLADES = [['होटल', '#c8161d', '#fff'], ['मेडिकल', '#0c7a45', '#fff'], ['LODGE', '#0b1d3f', '#ffd76b'], ['चाय', '#f4b41a', '#7a1010'], ['CAFE', '#0b2c4d', '#7fe3ff'], ['मोबाइल', '#1246a8', '#fff'], ['SWEETS', '#e01b6a', '#fff'], ['ज्वेलर्स', '#2a0a26', '#f3c65a'], ['OPTICS', '#fff', '#0a59a8'], ['ढाबा', '#a81f12', '#ffdf5a'], ['TAILOR', '#17191f', '#37e08a'], ['पान', '#0f7d3b', '#fff36b'], ['CLINIC', '#fff', '#c1121f'], ['मिठाई', '#ff8a00', '#fff'], ['BOOKS', '#123f7a', '#fff'], ['BAR', '#101013', '#ff4a2e']];
const cellB = i => { const x = (i % 4) * 512, y = (i >> 2) * 128; return [(x + 3) / 2048, 1 - (y + 125) / 2048, (x + 509) / 2048, 1 - (y + 3) / 2048]; };
const cellV = i => { const x = i * 128; return [(x + 3) / 2048, 1 - (1533) / 2048, (x + 125) / 2048, 1 - 1155 / 2048]; };
const cellP = i => { const x = i * 341; return [(x + 3) / 2048, 1 - 2045 / 2048, (x + 338) / 2048, 1 - 1539 / 2048]; }; // posters, tall
function atlas() {
  return canvasTex(2048, 2048, g => {
    g.fillStyle = '#777'; g.fillRect(0, 0, 2048, 2048); g.textAlign = 'center'; g.textBaseline = 'middle'; const r = rng(77);
    const fit = (t, x, y, max, z, w, f) => { do { g.font = `${w} ${z}px ${f}`; z -= 2; } while (g.measureText(t).width > max && z > 10); g.fillText(t, x, y); };
    const isDev = t => /[\u0900-\u097f]/.test(t);
    BOARDS.forEach(([a, b, bg, fg], i) => {
      const x = (i % 4) * 512, y = (i >> 2) * 128; g.save(); g.beginPath(); g.rect(x, y, 512, 128); g.clip(); g.translate(x, y); g.fillStyle = bg; g.fillRect(0, 0, 512, 128);
      const gr = g.createLinearGradient(0, 0, 0, 128); gr.addColorStop(0, 'rgba(255,255,255,.16)'); gr.addColorStop(1, 'rgba(0,0,0,.22)'); g.fillStyle = gr; g.fillRect(0, 0, 512, 128); g.strokeStyle = fg; g.lineWidth = 5; g.globalAlpha = .8; if (i % 3) g.strokeRect(8, 8, 496, 112); g.globalAlpha = 1;
      const ic = i < 32 && i % 4 !== 1; let x0 = 0; g.fillStyle = fg; if (ic) { x0 = 88; g.beginPath(); g.arc(58, 64, 34, 0, 7); g.fill(); g.fillStyle = bg; g.beginPath(); if (i % 3 === 0) { g.moveTo(58, 40); g.lineTo(80, 80); g.lineTo(36, 80); } else if (i % 3 === 1) g.rect(42, 48, 32, 32); else g.arc(58, 64, 17, 0, 7); g.fill(); g.fillStyle = fg; }
      const cx = x0 + (512 - x0) / 2, w = 512 - x0 - 34; fit(a, cx, b ? 50 : 66, w, isDev(a) ? 62 : 58, 800, isDev(a) ? DEV : LAT); if (b) { g.globalAlpha = .92; fit(b, cx, 98, w, 30, 600, isDev(b) ? DEV : LAT); g.globalAlpha = 1; } g.restore();
    });
    BLADES.forEach(([t, bg, fg], i) => {
      const x = i * 128; g.save(); g.translate(x, 1152); g.fillStyle = bg; g.fillRect(0, 0, 128, 384); g.strokeStyle = fg; g.lineWidth = 5; g.strokeRect(7, 7, 114, 370); g.fillStyle = fg;
      if (isDev(t)) { g.translate(64, 192); g.rotate(-Math.PI / 2); fit(t, 0, 4, 330, 84, 800, DEV); } else [...t].forEach((c, k) => { g.font = `800 ${Math.min(76, 330 / t.length)}px ${LAT}`; g.fillText(c, 64, 192 + (k - (t.length - 1) / 2) * Math.min(80, 345 / t.length)); }); g.restore();
    });
    const PO = [['#0b2447', '#19a7ce', 'नई फ़िल्म', 'RAFTAAR ROAD'], ['#7a0c2e', '#ffb000', 'महा सेल', 'UPTO 50% OFF'], ['#0f5132', '#c6f432', 'TUTOR HUB', 'कक्षा 6 से 12'], ['#3c096c', '#ff7bd5', 'LIVE MUSIC', 'शनिवार रात'], ['#f3efe2', '#d62828', 'मसाला चाय', 'रोज़ ताज़ा'], ['#13131a', '#4cc9f0', 'FIBRE NET', '300 Mbps']];
    PO.forEach(([bg, fg, a, b], i) => { const x = i * 341; g.save(); g.beginPath(); g.rect(x, 1536, 341, 512); g.clip(); g.translate(x, 1536); const q = g.createLinearGradient(0, 0, 341, 512); q.addColorStop(0, bg); q.addColorStop(1, fg); g.fillStyle = q; g.fillRect(0, 0, 341, 512); for (let k = 0; k < 9; k++) { g.globalAlpha = .12; g.fillStyle = k & 1 ? '#fff' : '#000'; g.beginPath(); g.arc(r() * 341, 120 + r() * 300, 30 + r() * 90, 0, 7); g.fill(); } g.globalAlpha = 1; g.fillStyle = 'rgba(0,0,0,.45)'; g.fillRect(0, 330, 341, 130); g.fillStyle = '#fff'; fit(a, 170, 372, 300, 60, 800, DEV); g.fillStyle = '#ffe89a'; fit(b, 170, 430, 300, 36, 700, DEV); g.strokeStyle = '#ddd'; g.lineWidth = 10; g.strokeRect(5, 5, 331, 502); g.restore(); });
  }, { aniso: 12 });
}

/* ================= material ================= */
function material(U, far) {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .88, metalness: 0 }); if (far) m.defines = { ...m.defines, FAR_FADE: 1 };
  m.customProgramCacheKey = () => 'avenue' + (far ? 1 : 0);
  m.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, U);
    sh.vertexShader = 'attribute vec4 ex;varying vec4 vEx;varying vec2 vM;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvEx=ex;vM=uv;');
    sh.fragmentShader = `uniform float uNight,uTime;uniform sampler2D tSign;varying vec4 vEx;varying vec2 vM;float fR=.88,fMe=0.;vec3 fEm=vec3(0.),fN=vec3(0.);
float h21(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
float vn(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h21(i),h21(i+vec2(1,0)),f.x),mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x),f.y);}
float ln(float x,float per,float hw,float w){float d=abs(mod(x+per*.5,per)-per*.5);return clamp((hw+w*.5-d)/max(w,1e-4),0.,1.)*min(1.,2.*hw/max(w,1e-4)+step(w,2.*hw));}
float bd(float f,float a,float b,float w){w=max(w,1e-4);return clamp((f-a)/w+.5,0.,1.)-clamp((f-b)/w+.5,0.,1.);}
vec3 pal(float h){return h<.2?vec3(.62,.10,.07):h<.36?vec3(.75,.48,.08):h<.5?vec3(.10,.32,.55):h<.64?vec3(.12,.42,.20):h<.82?vec3(.70,.66,.58):vec3(.55,.20,.42);}
const vec3 WARM=vec3(1.,.62,.28);
` + sh.fragmentShader.replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
#ifdef FAR_FADE
 { float fd=smoothstep(800.,945.,vViewPosition.z); if(fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))))<fd) discard; }
#endif`).replace('#include <color_fragment>', `#include <color_fragment>
{ float k=floor(vEx.x+.5), sd=vEx.y; vec2 u=vM, p=vEx.zw, pw=fwidth(vM); vec4 tx=texture2D(tSign,vM,-.6); vec3 c=diffuseColor.rgb; float mw=max(pw.x,pw.y), near=1.-smoothstep(.05,.5,mw);
  vec3 upV=vec3(viewMatrix[1][0],viewMatrix[1][1],viewMatrix[1][2]), Nw=normalize(vNormal), Uv=cross(upV,Nw), Vr=normalize(-vViewPosition); vec2 ray=vec2(dot(Vr,Uv),dot(Vr,upV))/max(-dot(Vr,Nw),.12);
  if(k<.5){ // plaster and concrete: p.x = top of the wall. uv in metres, v from the pavement
    float n=vn(u*.5+sd*37.)*.6+vn(u*2.7+sd*11.)*.4; c*=mix(1.,.72+.52*n,near*.8+.2); float cl=1.-smoothstep(.2,1.2,pw.x*2.4);
    float st=smoothstep(.48,.95,vn(vec2(u.x*2.4+sd*31.,u.y*.13)))*cl; c*=1.-.42*st; float tp=max(p.x-u.y,0.); c*=1.-.55*exp(-tp*1.1)*vn(vec2(u.x*1.7+sd*5.,1.5));
    float pl=smoothstep(.60,.67,vn(u*.75+sd*17.)*.7+vn(u*4.1)*.3)*near*(1.-p.y); c=mix(c,vec3(.34,.315,.28)*(.8+.4*n),pl*.65);
    c=mix(c,c*vec3(.50,.45,.40),smoothstep(1.3,0.,u.y+n*.8)*.8); c*=1.-.35*ln(u.y,3.25,.02,pw.y)*near; fN=(Uv*(vn(u*9.)-.5)+upV*(vn(u*9.+7.)-.5))*.10*near;
    fEm+=c*WARM*.16*exp(-max(u.y-2.4,0.)*.62)*(.25+.75*vn(vec2(u.x*.3+sd*9.,2.)))*step(0.,u.y);
  } else if(k<1.5){ // window: p = size. frame, reveal by parallax, glass, curtain, grille
    vec2 q=u+ray*.20; float o=bd(q.x,.05,p.x-.05,pw.x)*bd(q.y,.05,p.y-.05,pw.y); float n2=p.x>1.7?3.:2.; float fx=q.x/p.x*n2;
    float fr=1.-(1.-ln(fx,1.,.022,pw.x/p.x*n2))*(1.-ln(q.y-p.y*.68,9.,.03,pw.y))*bd(q.x,.11,p.x-.11,pw.x)*bd(q.y,.11,p.y-.11,pw.y); float pane=o*(1.-fr);
    vec3 wood=sd<.4?vec3(.13,.09,.06):sd<.7?vec3(.10,.16,.15):vec3(.32,.31,.28); vec3 gl=vec3(.07,.10,.12)*(.7+.6*h21(vec2(floor(fx),sd*9.))); float cu=step(.45,fract(sd*7.7)); vec3 cc=pal(fract(sd*13.3))*.5+.08; float hang=step(q.y,p.y*1.1)*cu*step(.38,abs(fract(q.x/p.x+.0)-.5)*2.+.25*sin(q.x*26.)*.3); gl=mix(gl,cc*(.75+.25*sin(q.x*34.)),hang*.75);
    float gr=ln(u.x,.13,.008,pw.x)*step(.55,fract(sd*3.1)); vec3 w=mix(c*.38,wood,o*fr); c=mix(w,gl,pane); c=mix(c,vec3(.05),gr*.8); fR=mix(.8,.10,pane); fMe=pane*.55*(1.-.7*hang); 
    float lit=step(fract(sd*31.7),.34); vec3 lc=fract(sd*5.3)<.6?vec3(1.,.66,.32):fract(sd*5.3)<.85?vec3(.80,.90,1.):vec3(.45,1.,.75); fEm+=lc*pane*lit*(.10+.30*smoothstep(0.,p.y,q.y+ray.y*2.))*mix(1.,.45,hang)*(1.-gr*.8);
  } else if(k<2.5){ // roller shutter
    float r=sin(u.y*62.8), kk=1.-smoothstep(.02,.07,pw.y); c*=1.+.20*r*kk; fN=upV*cos(u.y*62.8)*.55*kk; fR=.55; fMe=.25; float n=vn(u*1.3+sd*50.); c*=.62+.6*n; c=mix(c,vec3(.20,.10,.05),smoothstep(.62,.85,vn(vec2(u.x*3.+sd*9.,u.y*.7)))*.6*near); c=mix(c,c*vec3(.45,.42,.38),smoothstep(.9,0.,u.y)*.7);
    c*=1.-.6*(1.-bd(u.x,.08,p.x-.08,pw.x)); c*=1.-.5*bd(u.y,.0,.12,pw.y); c*=1.-.45*smoothstep(p.y-.5,p.y,u.y); fEm+=c*WARM*.30*vn(vec2(u.x*.5+sd*70.,.5));
  } else if(k<3.5){ // open shop: a lit room behind the opening
    float D=2.6+sd; vec3 d=vec3(ray,1.); float tb=D, tx1=(d.x>0.?p.x-u.x:-u.x)/(abs(d.x)<1e-3?1e-3:d.x), ty=(d.y>0.?p.y-u.y:-u.y)/(abs(d.y)<1e-3?1e-3:d.y), t=min(tb,min(tx1,ty)); vec3 h=vec3(u+d.xy*t,t); vec3 a; float br;
    vec3 lc=fract(sd*9.7)<.55?vec3(1.,.72,.40):fract(sd*9.7)<.85?vec3(.90,.95,1.):vec3(1.,.55,.62);
    if(t==ty){ a=d.y>0.?vec3(.62):vec3(.34,.27,.20)*(.8+.3*step(.5,fract(floor(h.x*2.)*.5+floor(h.z*2.)*.5))); br=d.y>0.?1.+2.6*bd(fract(h.x/1.4),.36,.64,.1)*bd(h.z,.5,D-.4,.1):.55; }
    else { float hx=t==tb?h.x:h.z+3.1; float sh=h.y/.44, si=floor(sh), sf=fract(sh), wd=.10+.14*h21(vec2(si,sd*9.)), it=floor(hx/wd), ih=h21(vec2(it,si+sd*33.)); a=pal(fract(ih*7.3+sd))*(.55+.6*ih); a=mix(a,vec3(dot(a,vec3(.4,.4,.2))),.28); float top=.45+.42*ih; float item=step(sf,top)*step(.08,fract(hx/wd))*step(.1,sf); a=mix(vec3(.16,.11,.07),a,item); a=mix(a,vec3(.42,.33,.22),1.-step(.1,sf)); br=(.75+.45*smoothstep(0.,p.y,h.y))*(t==tb?1.:.8);
      float ty2=fract(sd*6.13); if(ty2>.36&&ty2<.60){ float g=hx/.13, gi=h21(vec2(floor(g),sd*7.)), gy=smoothstep(.75+.25*gi,.80+.25*gi,h.y)*step(h.y,2.05); a=mix(vec3(.50,.44,.36),pal(fract(gi*5.+sd))*(.45+.75*sin(fract(g)*3.14))*(.8+.3*gi),gy); a=mix(a,vec3(.20,.14,.09),step(h.y,.7)); } // clothes on rails
      else if(ty2>=.60&&ty2<.84){ a=vec3(.60,.53,.42)*(.92+.08*step(.06,fract(h.x*3.3))*step(.06,fract(h.y*3.3))); a=mix(a,pal(fract(sd*19.))*.6,step(h.y,1.05)); float mb=bd(fract(hx/1.7+sd),.16,.84,.01)*bd(h.y,1.45,2.25,.02); a=mix(a,mix(pal(fract(sd*29.))*.5,vec3(.95,.85,.6),step(.55,fract(h.y*7.5))*step(.25,h21(vec2(floor(hx*9.),floor(h.y*7.5))))),mb); br*=1.+mb*.6; } // eatery: tiles and menu boards
      else if(ty2>=.84){ float sc=bd(fract(hx/.95),.06,.94,.01)*bd(fract(h.y/.62),.08,.92,.01)*step(.6,h.y); vec2 si2=vec2(floor(hx/.95),floor(h.y/.62)); a=mix(vec3(.10,.11,.13),mix(vec3(.12,.38,.85),vec3(.85,.90,.95),fract(h21(si2+sd*9.)*3.+h.x*.8-h.y*.6)),sc); } } // screens
    float tc=.75; vec2 cq=u+ray*tc; if(cq.y<.95&&cq.x>p.x*.12&&cq.x<p.x*.70&&t>tc){ float gl=step(.35,cq.y); a=mix(vec3(.30,.18,.10),pal(h21(vec2(floor(cq.x*6.),floor(cq.y*8.)+sd)))*.9,gl); br=.8+gl*.5; }
    float px=p.x*(.30+.4*fract(sd*17.)), hd=length((u+ray*1.2-vec2(px,1.52))*vec2(1.,.85)); vec2 bq=u+ray*1.2-vec2(px,.95); if(t>1.2&&fract(sd*23.)>.35&&(hd<.13||(abs(bq.x)<.24-.05*smoothstep(.1,.5,bq.y)&&bq.y<.45&&bq.y>-.1))){ a=hd<.13?vec3(.16,.09,.06):pal(fract(sd*41.)); br=.6; }
    float e=bd(u.x,.06,p.x-.06,pw.x)*bd(u.y,-1.,p.y-.04,pw.y); c=a*.34*e; fEm+=a*lc*br*e*(.92+.5*fract(sd*3.3)); fEm+=a*lc*br*e*.10*step(uNight,.01)*12.; fR=.6;
  } else if(k<4.5){ c=tx.rgb*(.80+.25*vn(u*90.)); fR=.42; float fl=sd>.90&&uNight<1.2?step(.28,h21(vec2(floor(uTime*11.),floor(sd*997.)))):1.; fEm+=tx.rgb*(p.x)*fl; // signs: p.x = light
  } else if(k<5.5){ fR=p.x>0.?p.x:.55; fMe=p.y; float n=vn(u*1.9+sd*20.); c*=.84+.28*n; // paint, metal, plastic; colour alpha = light
  } else if(k<6.5){ // black and white kerb paint, p.x = block length, p.y>0: yellow and black diagonals
    float s=p.y>0.?ln(u.x+u.y,.9,.225,pw.x+pw.y):ln(u.x,p.x*2.,p.x*.5,pw.x); vec3 a=p.y>0.?vec3(.62,.40,.03):vec3(.66,.65,.61); float n=vn(u*vec2(1.3,3.))*.6+vn(u*5.)*.4; float ch=smoothstep(.70,.80,n)*near; c=mix(vec3(.028),a,s)*(.62+.55*n); c=mix(c,vec3(.27,.25,.22),ch*.8); c=mix(c,c*vec3(.45,.40,.34),smoothstep(.35,0.,u.y)*.75); fR=.8;
  } else if(k<7.5){ // ground: p.x 1 pavers 2 asphalt 3 hatched forecourt; p.y = metres from the shop fronts
    float n=vn(u*.35)*.5+vn(u*1.9)*.5; c*=.66+.6*n; if(p.x<1.5){ vec2 g=u/vec2(.6,.6); float ch=mod(floor(g.x)+floor(g.y),2.); c*=mix(1.,.86+.20*ch,near); c*=1.-.45*max(ln(u.x,.6,.012,pw.x),ln(u.y,.6,.012,pw.y))*near; } else if(p.x>2.5){ float h=ln(u.x+u.y,3.2,.22,pw.x+pw.y)*step(1.6,fract(u.x/14.)*14.)*step(fract(u.x/14.)*14.,12.4); c=mix(c,vec3(.74,.50,.05)*(.7+.4*n),h*.9); }
    c=mix(c,c*.35,smoothstep(.62,.80,vn(u*.8+9.))*.6); fR=.62+.3*n; float w=exp(-max(p.y,0.)*.30); fEm+=c*WARM*w*(.35+1.*vn(vec2(u.x*.22,3.)))*(p.x>2.5?0.:.85); if(p.x>2.5) fEm+=c*vec3(.95,.98,1.)*.95*exp(-pow(max(abs(p.y)-7.,0.)*.25,2.));
  } else if(k<8.5){ // railway concrete: u along the line, v across; p.x = shade, p.y = metres below the light line
    float n=vn(u*vec2(.22,.8))*.6+vn(u*vec2(.9,3.)+4.)*.4; c*=.70+.5*n; c*=1.-.30*ln(u.x,3.,.016,pw.x)-.25*ln(u.y,1.2,.014,pw.y); float jd=abs(mod(u.x+14.,28.)-14.); c*=1.-.55*ln(u.x,28.,.05,pw.x); c=mix(c,vec3(.10,.085,.07),.5*exp(-jd*.8)*vn(vec2(u.x*1.5,u.y*2.)+3.));
    float st=smoothstep(.5,.95,vn(vec2(u.x*1.9,u.y*.16+7.)))*(1.-smoothstep(.2,1.4,pw.x*1.9)); c*=1.-.35*st; float g=step(.5,fract(u.x/24.)); fEm+=c*(mix(vec3(.25,1.,.42),vec3(1.,.82,.20),g)*.55*exp(-abs(p.y)*1.5)+vec3(.45,.47,.62)*.035);
  } else if(k<9.5){ float g=step(.5,fract(u.x/24.)); vec3 a=mix(vec3(.05,.62,.20),vec3(.95,.66,.04),g); c=a; fR=.4; fEm+=a*(1.15+.35*step(.03,fract(u.x/1.2)));
  } else if(k<10.5){ // awnings
    float s=ln(u.x,.62,.155,pw.x)*step(.3,sd); c=mix(c,vec3(.62,.60,.54),s); float n=vn(u*1.2+sd*30.); c*=.66+.5*n; c*=1.-.3*smoothstep(.55,.9,vn(vec2(u.x*3.,u.y*.4+sd))); fEm+=c*WARM*.34;
  } else if(k<11.5){ // train side: u.x along the car, u.y above the floor line
    float cx=mod(u.x,5.2), dr=bd(cx,1.9,3.3,pw.x)*bd(u.y,.12,2.35,pw.y), w=bd(u.y,1.05,2.05,pw.y)*(bd(cx,.35,1.65,pw.x)+bd(cx,3.55,4.85,pw.x)+bd(cx,2.0,2.55,pw.x)+bd(cx,2.65,3.2,pw.x)); vec3 b=vec3(.56,.58,.60); b=mix(b,vec3(.02,.20,.52),bd(u.y,.45,.80,pw.y)); b=mix(b,vec3(.02,.42,.22),bd(u.y,2.42,2.60,pw.y)); b*=1.-.6*(ln(cx-1.9,99.,.015,pw.x)+ln(cx-3.3,99.,.015,pw.x)+ln(cx-2.6,99.,.012,pw.x))*bd(u.y,.12,2.35,pw.y); c=mix(b,vec3(.03,.04,.05),w); fR=mix(.32,.08,w); fMe=mix(.5,.4,w); float pe=step(.45,h21(vec2(floor(u.x*2.1),3.)))*step(u.y,1.55+.2*h21(vec2(floor(u.x*2.1),8.)))*step(.2,fract(u.x*2.1)); fEm+=vec3(.92,.97,1.)*w*(1.25-.95*pe);
  } else if(k<12.5){ // plain blocks behind: 3.2 m bays. p.x = height
    vec2 g=u/vec2(3.1,3.2), id=floor(g), f=fract(g), w=pw/vec2(3.1,3.2); float r=h21(id+sd*91.), fa=smoothstep(.4,1.1,max(w.x,w.y)); float n=vn(u*.3+sd*9.); c*=.62+.6*n; c*=1.-.4*smoothstep(.5,.95,vn(vec2(u.x*1.9+sd*7.,u.y*.12)))*(1.-smoothstep(.3,1.,pw.x)); float top=step(u.y,p.x-1.2)*step(0.,u.y); vec2 q=f+ray*vec2(.2/3.1,.2/3.2)*(1.-fa); float o=mix(bd(f.x,.24,.76,w.x)*bd(f.y,.28,.74,w.y),.24,fa)*top, wi=o*mix(bd(q.x,.24,.76,w.x)*bd(q.y,.28,.74,w.y),1.,fa); c*=1.-.25*bd(f.y,.90,.97,w.y)*(1.-fa)*top; c*=1.+.12*bd(f.y,.0,.06,w.y)*(1.-fa); c=mix(c,c*.4,o-wi); { float cb=step(.58,h21(vec2(id.x,sd*77.)))*(1.-fa)*top, pr=bd(f.x,.06,.94,w.x)*bd(f.y,-.1,.30,w.y)*cb; c=mix(c,c*1.18*(.86+.14*ln(u.x,.24,.06,pw.x)),pr); c*=1.-.45*cb*bd(f.x,.06,.94,w.x)*bd(f.y,.86,1.,w.y); float sill=bd(f.x,.20,.80,w.x)*bd(f.y,.235,.28,w.y)*(1.-fa)*top*(1.-cb); c*=1.+.3*sill; float cj=bd(f.x,.18,.82,w.x)*bd(f.y,.76,.80,w.y)*(1.-fa)*top; c*=1.+.25*cj; c*=1.-.4*bd(f.x,.18,.82,w.x)*bd(f.y,.66,.76,w.y)*(1.-fa)*top; float ac=step(.72,fract(r*13.))*(1.-cb)*(1.-fa)*top*bd(f.x,.50,.80,w.x)*bd(f.y,.06,.23,w.y); c=mix(c,vec3(.50,.49,.45)*(.6+.4*ln(u.y,.07,.02,pw.y)),ac); }
    vec3 pg=vec3(.07,.09,.11)*(.7+.7*r); float mu=max(ln(q.x-.5,9.,.02,w.x),ln(q.y-.60,9.,.018,w.y))*(1.-fa); pg=mix(pg,vec3(.20,.17,.13),mu); pg=mix(pg,pal(fract(r*7.))*.35+.05,step(.6,fract(r*19.))*step(.5,abs(q.x-.5)*4.)*(1.-fa)); c=mix(c,pg,wi); fR=mix(.9,.15,wi); fMe=wi*.5; float on=mix(step(r,.17),.15,fa); fEm+=(fract(r*37.)<.7?vec3(1.,.66,.33):vec3(.78,.88,1.))*wi*on*(.25+.45*fract(r*91.)); fEm+=c*WARM*.06*exp(-max(u.y-4.,0.)*.3);
  } else if(k>13.5){ // container and lorry sides: pressed steel, rust runs
    float kk=1.-smoothstep(.04,.14,pw.x), r=sin(u.x*21.); c*=1.+.22*r*kk; fN=Uv*cos(u.x*21.)*.5*kk; float n=vn(u*1.1+sd*60.); c*=.68+.45*n; c=mix(c,vec3(.16,.075,.035),smoothstep(.62,.9,vn(vec2(u.x*2.6+sd*5.,u.y*.5)))*.7*near); c=mix(c,c*vec3(.5,.46,.4),smoothstep(1.7,1.1,u.y)*.7); c*=1.-.4*(1.-bd(u.y,1.2,3.25,pw.y)); fR=.55; fEm+=c*WARM*.05;
  } else { // railings and grilles, drawn opaque: bars over shadow
    float b=max(ln(u.x,p.x,p.x*.17,pw.x),max(bd(u.y,p.y-.09,p.y+.1,pw.y),bd(u.y,-.1,.08,pw.y))); vec3 a=c; c=mix(c*.13,a,b); fR=.6; fEm+=c*WARM*.07;
  }
  diffuseColor.rgb=c; }`).replace('#include <roughnessmap_fragment>', 'float roughnessFactor=fR;').replace('#include <metalnessmap_fragment>', 'float metalnessFactor=fMe;')
      .replace('#include <normal_fragment_maps>', 'normal=normalize(normal+fN);')
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance+=fEm*uNight*1.35+vColor.rgb*(1.-vColor.a)*mix(.6,7.,min(uNight,1.)); if(uNight>1.2){ float cm=max(totalEmissiveRadiance.r,max(totalEmissiveRadiance.g,totalEmissiveRadiance.b)); totalEmissiveRadiance*=.38/(1.+cm*1.4); }');
  };
  return m;
}

/* ================= geometry writer ================= */
const lin = new THREE.Color(), cc = new Map(), rgb = h => { let c = cc.get(h); if (!c) { lin.set(h); c = [lin.r * 255, lin.g * 255, lin.b * 255]; cc.set(h, c); } return c; };
const FRO = 1, RID = 2, AWA = 4, TOP = 8, BOT = 16, STD = 11, ALL = 31;
class Buf {
  constructor(nv, mat) {
    this.cap = nv; const g = this.g = new THREE.BufferGeometry(), A = (n, a, k, norm) => { g.setAttribute(n, new THREE.BufferAttribute(a, k, norm)); return a; };
    this.p = A('position', new Float32Array(nv * 3), 3); this.n = A('normal', new Int8Array(nv * 4), 4, true); this.c = A('color', new Uint8Array(nv * 4), 4, true); this.u = A('uv', new Float32Array(nv * 2), 2); this.x = A('ex', new Float32Array(nv * 4), 4);
    this.i = new Uint16Array(nv * 1.6 | 0); g.setIndex(new THREE.BufferAttribute(this.i, 1)); g.boundingSphere = new THREE.Sphere(); if (mat) { this.m = new THREE.Mesh(g, mat); this.m.receiveShadow = true; this.m.visible = false; } this.clear();
  }
  clear() { this.nv = this.ni = 0; this.full = false; this.k = 0; this.sd = 0; this.e0 = this.e1 = 0; this.R = this.G = this.B = 200; this.A = 255; this.f = null; }
  set(k, hex, m = 1, sd = 0, e0 = 0, e1 = 0, a = 1) { this.k = k; const c = rgb(hex); this.R = Math.min(255, c[0] * m); this.G = Math.min(255, c[1] * m); this.B = Math.min(255, c[2] * m); this.A = a * 255; this.sd = sd; this.e0 = e0; this.e1 = e1; return this; }
  v(x, y, z, nx, ny, nz, u, v) { const i = this.nv++, a = i * 3, b = i * 4, c = i * 2; this.p[a] = x; this.p[a + 1] = y; this.p[a + 2] = z; this.n[b] = nx * 127; this.n[b + 1] = ny * 127; this.n[b + 2] = nz * 127; this.c[b] = this.R; this.c[b + 1] = this.G; this.c[b + 2] = this.B; this.c[b + 3] = this.A; this.u[c] = u; this.u[c + 1] = v; this.x[b] = this.k; this.x[b + 1] = this.sd; this.x[b + 2] = this.e0; this.x[b + 3] = this.e1; return i; }
  room(nv, ni) { if (this.nv + nv > this.cap || this.ni + ni > this.i.length) { this.full = true; return false; } return true; }
  tri(a, b, c, d) { const I = this.i; I[this.ni++] = a; I[this.ni++] = b; I[this.ni++] = c; if (d !== undefined) { I[this.ni++] = a; I[this.ni++] = c; I[this.ni++] = d; } }
  // quad in the frame f: corners (along u, up y, out n), anticlockwise from outside
  q(u0, y0, n0, u1, y1, n1, u2, y2, n2, u3, y3, n3, a0, b0, a1, b1) {
    if (!this.room(4, 6)) return; const f = this.f, X = (u, n) => f.x + f.ux * u + f.nx * n, Z = (u, n) => f.z + f.uz * u + f.nz * n;
    const ax = X(u0, n0), ay = f.y + y0, az = Z(u0, n0), bx = X(u1, n1), by = f.y + y1, bz = Z(u1, n1), cx = X(u2, n2), cy = f.y + y2, cz = Z(u2, n2), dx = X(u3, n3), dy = f.y + y3, dz = Z(u3, n3);
    const ex = bx - ax, ey = by - ay, ez = bz - az, gx = dx - ax, gy = dy - ay, gz = dz - az; let nx = ey * gz - ez * gy, ny = ez * gx - ex * gz, nz = ex * gy - ey * gx; const l = 1 / (Math.hypot(nx, ny, nz) || 1); nx *= l; ny *= l; nz *= l;
    const o = this.v(ax, ay, az, nx, ny, nz, a0, b0); this.v(bx, by, bz, nx, ny, nz, a1, b0); this.v(cx, cy, cz, nx, ny, nz, a1, b1); this.v(dx, dy, dz, nx, ny, nz, a0, b1); this.tri(o, o + 1, o + 2, o + 3);
  }
  front(u0, u1, y0, y1, n, t) { t ? this.q(u0, y0, n, u1, y0, n, u1, y1, n, u0, y1, n, t[0], t[1], t[2], t[3]) : this.q(u0, y0, n, u1, y0, n, u1, y1, n, u0, y1, n, u0, y0, u1, y1); }
  side(u, n0, n1, y0, y1, dir, t) { const [a, b, c, d] = t || [n0, y0, n1, y1]; dir > 0 ? this.q(u, y0, n1, u, y0, n0, u, y1, n0, u, y1, n1, a, b, c, d) : this.q(u, y0, n0, u, y0, n1, u, y1, n1, u, y1, n0, a, b, c, d); } // facing +u or -u
  box(u0, u1, y0, y1, n0, n1, mask = STD) {
    const r = this.f.rs; if (mask & FRO) this.front(u0, u1, y0, y1, n1); if (mask & RID) this.side(r > 0 ? u1 : u0, n0, n1, y0, y1, r); if (mask & AWA) this.side(r > 0 ? u0 : u1, n0, n1, y0, y1, -r);
    if (mask & TOP) this.q(u0, y1, n1, u1, y1, n1, u1, y1, n0, u0, y1, n0, u0, n1, u1, n0); if (mask & BOT) this.q(u0, y0, n0, u1, y0, n0, u1, y0, n1, u0, y0, n1, u0, n0, u1, n1);
  }
  // lofted column: rings of [y, half width along u, half depth along n], superellipse section
  loft(cu, cn, rings, n = 18, pw = .62, cap = 0) {
    const m = rings.length; if (!this.room((n + 1) * m + n + 2, n * 6 * m)) return; const f = this.f, o = this.nv, S = (c, e) => Math.sign(c) * Math.pow(Math.abs(c), e);
    for (let j = 0; j < m; j++) { const [y, a, b] = rings[j], j0 = Math.max(0, j - 1), j1 = Math.min(m - 1, j + 1), dy = rings[j1][0] - rings[j0][0] || 1, sa = (rings[j1][1] - rings[j0][1]) / dy; for (let i = 0; i <= n; i++) { const t = -i / n * 6.28318, c = Math.cos(t), s = Math.sin(t), u = cu + S(c, pw) * a, w = cn + S(s, pw) * b; let nu = S(c, 2 - pw), nn = S(s, 2 - pw), ny = -sa * Math.abs(nu); const l = 1 / Math.hypot(nu, nn, ny); nu *= l; nn *= l; ny *= l; this.v(f.x + f.ux * u + f.nx * w, f.y + y, f.z + f.uz * u + f.nz * w, f.ux * nu + f.nx * nn, ny, f.uz * nu + f.nz * nn, -t * (a + b) * .5, y); } }
    for (let j = 0; j < m - 1; j++) for (let i = 0; i < n; i++) { const a = o + j * (n + 1) + i, b = a + n + 1; this.tri(a, b, b + 1, a + 1); }
    if (cap) { const [y, a, b] = rings[m - 1], z = this.nv; for (let i = 0; i < n; i++) { const t = -i / n * 6.28318, u = cu + S(Math.cos(t), pw) * a, w = cn + S(Math.sin(t), pw) * b; this.v(f.x + f.ux * u + f.nx * w, f.y + y, f.z + f.uz * u + f.nz * w, 0, 1, 0, u, w); } for (let i = 1; i < n - 1; i++) this.tri(z, z + i + 1, z + i); }
  }
  cyl(u, n, r, y0, y1, s = 8, cap = 1, r1 = r) { this.loft(u, n, [[y0, r, r], [y1, r1, r1]], s, 1, cap); }
  finish() {
    const g = this.g; for (const k in g.attributes) { const a = g.attributes[k]; a.clearUpdateRanges(); a.addUpdateRange(0, Math.max(1, this.nv) * a.itemSize); a.needsUpdate = true; } g.index.clearUpdateRanges(); g.index.addUpdateRange(0, Math.max(1, this.ni)); g.index.needsUpdate = true; g.setDrawRange(0, this.ni);
    let a = 1e9, b = -1e9, c = 1e9, d = -1e9, e = 1e9, f = -1e9; for (let i = 0; i < this.nv * 3; i += 3) { const x = this.p[i], y = this.p[i + 1], z = this.p[i + 2]; if (x < a) a = x; if (x > b) b = x; if (y < c) c = y; if (y > d) d = y; if (z < e) e = z; if (z > f) f = z; }
    g.boundingSphere.center.set((a + b) / 2, (c + d) / 2, (e + f) / 2); g.boundingSphere.radius = Math.hypot(b - a, d - c, f - e) / 2; if (this.full) console.warn('avenue buffer full', this.nv, this.ni);
  }
}

/* ================= module ================= */
export async function create(ctx) {
  const { scene, path } = ctx, root = new THREE.Group(); root.name = 'avenue'; scene.add(root);
  const U = { uNight: { value: 0 }, uTime: { value: 0 }, tSign: { value: atlas() } }, mat = material(U, false), matF = material(U, true);
  const slots = []; for (let i = 0; i < NC; i++) { const b = new Buf(CAP, mat); root.add(b.m); slots.push({ c: -1, b, m: b.m, job: null, ready: false }); }
  const warm = [mat, matF].map(m => { const b = new Buf(8, m); b.g.setDrawRange(0, 0); b.m.frustumCulled = false; b.m.castShadow = true; b.m.visible = true; root.add(b.m); return b.m; }); let warmN = 6;

  const org = new THREE.Vector3(), P = new THREE.Vector3(), Q = new THREE.Vector3(); let B, R, S0, A0, kind;
  const rnd = (a, b) => a + R() * (b - a), pick = a => a[R() * a.length | 0];
  // frame at (s, x) turned to the road: u along it, n towards it. sd = side of the road the thing stands on
  const fr = (s, x, sd, y = 0) => { path.pos(s, x, y, P).sub(org); const h = path.heading(s), fx = Math.sin(h), fz = -Math.cos(h), rx = Math.cos(h), rz = Math.sin(h); return B.f = { x: P.x, y: P.y, z: P.z, ux: -sd * fx, uz: -sd * fz, nx: -sd * rx, nz: -sd * rz, rs: sd, s, sd }; };
  // frame facing the rider: u = right, n = back towards the rider
  const rf = (s, x, y = 0) => { path.pos(s, x, y, P).sub(org); const h = path.heading(s); return B.f = { x: P.x, y: P.y, z: P.z, ux: Math.cos(h), uz: Math.sin(h), nx: -Math.sin(h), nz: Math.cos(h), rs: 1, s, sd: 1 }; };
  const lamp = (u0, u1, y0, y1, n0, n1, hex, m = STD | BOT, em = 0) => { B.set(K.PAINT, hex, 1, 0, .5, 0, em); B.box(u0, u1, y0, y1, n0, n1, m); };
  const board = (u0, u1, y0, y1, n, t, e = .8, sd = R()) => { B.set(K.SIGN, 0xffffff, 1, sd, e); B.front(u0, u1, y0, y1, n, t); };

  /* ---------- sweeps along the road: strips of [x0, y0, x1, y1, kind, colour, shade, e0, e1a, e1b] between stations ---------- */
  function sweep(sa, sb, step, set, X = () => 0, Y = () => 0) {
    const n = Math.max(1, Math.round((sb - sa) / step)); let prev = null;
    for (let i = 0; i <= n; i++) {
      const s = sa + (sb - sa) * i / n, x = X(s), y = Y(s), e = .5; path.pos(s - e, X(s - e), 0, P); path.pos(s + e, X(s + e), 0, Q); let dx = Q.x - P.x, dz = Q.z - P.z; const l = 1 / Math.hypot(dx, dz); dx *= l; dz *= l; path.pos(s, x, y, P).sub(org); const f = { x: P.x, y: P.y, z: P.z, rx: -dz, rz: dx, L: s };
      if (prev) for (const [x0, y0, x1, y1, k, hex, m = 1, e0 = 0, ea = 0, eb = 0, abs = 0] of set) {
        if (!B.room(4, 6)) return; const dr = x1 - x0, dh = y1 - y0, w = Math.hypot(dr, dh), nr = dh / w, nh = -dr / w; B.set(k, hex, m, .37, e0, ea); const p = (F, r, h, v, q) => { B.e1 = q; return B.v(F.x + F.rx * r, F.y + h, F.z + F.rz * r, F.rx * nr, nh, F.rz * nr, F.L, v); };
        const va = abs ? x0 : dh ? Math.min(y0, y1) === y0 ? 0 : w : 0, vb = abs ? x1 : va ? 0 : w, o = p(prev, x0, y0, va, ea); p(f, x0, y0, va, ea); p(f, x1, y1, vb, eb); p(prev, x1, y1, vb, eb); B.tri(o, o + 1, o + 2, o + 3);
      }
      prev = f;
    }
  }

  /* ---------- a shop-house ---------- */
  const WALLC = [0xd9b98c, 0xc98f7a, 0xa9c0b0, 0xb8c6cf, 0xdcd3bd, 0xa49d92, 0xc7a75a, 0xb57a5f, 0xcfc7b8, 0x8f9a9c, 0xd8a79a, 0xe3dcc8], SHC = [0x7d8a90, 0x9aa0a0, 0x35566e, 0x3f6b55, 0x7a3a2c, 0x8f8a7c, 0x2c4a7a], AWC = [0xb0261c, 0x1f5f9a, 0x1f7a45, 0xd98a1a, 0x5a2f77, 0x2f6f7a], CLO = [0xc23b3b, 0xe0c24a, 0x3f7fb5, 0xe8e2d6, 0x4d8f5a, 0xb85a9a];
  function windows(w, y, fh, s2, near) {
    const n = Math.max(1, Math.floor((w - .5) / 2.5)), cw = w / n, ww = rnd(1.15, Math.min(1.9, cw - .6)), wh = rnd(1.25, 1.55), y0 = y + .85, ch = R() < .75, ac = R();
    for (let i = 0; i < n; i++) {
      const u = -w / 2 + (i + .5) * cw; B.set(K.WIN, s2, 1, R(), ww, wh); B.q(u - ww / 2, y0, .025, u + ww / 2, y0, .025, u + ww / 2, y0 + wh, .025, u - ww / 2, y0 + wh, .025, 0, 0, ww, wh);
      if (ch) { B.set(K.WALL, s2, 1.02, .3, 99); B.box(u - ww / 2 - .15, u + ww / 2 + .15, y0 + wh + .08, y0 + wh + .18, 0, .55, near ? STD | BOT : FRO | RID | BOT); }
      if (near) { B.set(K.WALL, s2, 1.1, .3, 99); B.box(u - ww / 2 - .08, u + ww / 2 + .08, y0 - .1, y0, 0, .12, FRO | TOP | RID); }
      if (ac < .55 && R() < .5) { const q = u + (R() < .5 ? -1 : 1) * cw * .1; B.set(K.PAINT, 0xc9c7bd, 1, R(), .6); B.box(q - .42, q + .42, y0 - .72, y0 - .16, .06, .42, STD); B.set(K.RAIL, 0x9b9a92, .9, 0, .08, .4); B.q(q - .3, y0 - .66, .43, q + .15, y0 - .66, .43, q + .15, y0 - .22, .43, q - .3, y0 - .22, .43, 0, 0, .45, .44); }
    }
  }
  function balcony(w, y, col, near) {
    const d = rnd(.95, 1.35), h = 1.0, t = R(); B.set(K.WALL, col, .92, .2, 99); B.box(-w / 2, w / 2, y - .14, y + .04, 0, d, STD | BOT);
    if (t < .55) { B.set(K.RAIL, pick([0x3a3d3e, 0x7d2f22, 0x24564b, 0xb8b4a6]), 1, 0, .16, h); B.q(-w / 2, y + .04, d - .04, w / 2, y + .04, d - .04, w / 2, y + h, d - .04, -w / 2, y + h, d - .04, 0, 0, w, h); const r = B.f.rs, u = r * w / 2; r > 0 ? B.q(u, y + .04, d - .04, u, y + .04, 0, u, y + h, 0, u, y + h, d - .04, 0, 0, d, h) : B.q(u, y + .04, 0, u, y + .04, d - .04, u, y + h, d - .04, u, y + h, 0, 0, 0, d, h); }
    else { B.set(K.WALL, col, 1.06, R(), y + h); B.box(-w / 2, w / 2, y + .04, y + h, d - .12, d, STD); if (near) { B.set(K.WALL, col, 1.15, .5, 99); B.box(-w / 2 - .05, w / 2 + .05, y + h, y + h + .09, d - .18, d + .05, STD); } }
    if (near && R() < .5) for (let u = -w / 2 + .5; u < w / 2 - .7; u += rnd(.55, .95)) if (R() < .7) { B.set(K.PAINT, pick(CLO), .8, R(), .95); B.q(u, y + 1.05, d + .03, u + .45, y + 1.05, d + .03, u + .45, y + 1.72, d + .01, u, y + 1.72, d + .01, 0, 0, .45, .7); }
    return d;
  }
  function house(s, sd, x0, w, fl, near, o = {}) {
    const fh = rnd(3.05, 3.35), G = 4.05, H = G + (fl - 1) * fh, D = o.D || rnd(10, 13), col = pick(WALLC), f = fr(s, x0 + sd * rnd(0, .5), sd), seed = R();
    B.set(K.WALL, col, 1, seed, H + .9); B.front(-w / 2, w / 2, -.4, H, 0); B.set(K.WALL, col, .86, fract(seed * 7), H + .9); B.side(f.rs * w / 2, -D, 0, -.4, H + .9, f.rs); B.set(K.WALL, col, .8, fract(seed * 3), H + .9); B.side(-f.rs * w / 2, -D, 0, -.4, H + .9, -f.rs);
    if (fl > 1 && R() < .5) { const y = H - rnd(2.2, 2.8), c = cellB(R() * 32 | 0), W2 = Math.min(D - 2, 7.4), u = f.rs * (w / 2 + .03); B.set(K.SIGN, 0xd8d2c6, 1, .5, .10); B.side(u, -1 - W2, -1, y, y + W2 * .28, f.rs, f.rs > 0 ? c : c); }
    if (fl > 1 && near) for (let k = 1; k < fl; k++) if (R() < .7) { const y = G + (k - 1) * fh + 1.0, n = -rnd(2, D - 2.4), u = f.rs * (w / 2 + .035); B.set(K.WIN, col, 1, R(), 1.0, 1.1); B.side(u, n - 1, n, y, y + 1.1, f.rs, [0, 0, 1, 1.1]); }
    // roof and parapet
    B.set(K.WALL, col, 1.04, seed, H + .9); B.box(-w / 2 - .06, w / 2 + .06, H, H + .9, -.16, .06, FRO | RID); B.set(K.WALL, col, .7, .4, 99); B.q(-w / 2, H + .9, .06, w / 2, H + .9, .06, w / 2, H + .85, -D, -w / 2, H + .85, -D, 0, 0, w, D); B.set(K.WALL, col, 1.18, .5, 99); B.box(-w / 2 - .12, w / 2 + .12, H + .86, H + .97, -.2, .16, STD | BOT);
    // street level
    const nb = Math.max(1, Math.round(w / 3.5)), bw = w / nb;
    for (let i = 0; i < nb; i++) {
      const u = -w / 2 + (i + .5) * bw, ow = bw - .36, open = R() < (o.open ?? .72), oh = 2.75, y0 = .16;
      B.set(open ? K.SHOP : K.SHUT, open ? 0xffffff : pick(SHC), 1, R(), ow, oh); B.q(u - ow / 2, y0, .03, u + ow / 2, y0, .03, u + ow / 2, y0 + oh, .03, u - ow / 2, y0 + oh, .03, 0, 0, ow, oh);
      B.set(K.WALL, col, .8, .3, 99); B.box(u + ow / 2, u + ow / 2 + .36, 0, 3.0, 0, .22, FRO | RID | AWA);
      const lit = open ? rnd(.75, 1.15) : R() < .5 ? .5 : .06, sw = bw - rnd(.1, .5), sh = rnd(.85, 1.1), sy = 3.0; B.set(K.PAINT, 0x34363a, 1, 0, .6); B.box(u - sw / 2, u + sw / 2, sy, sy + sh, 0, .28, STD | BOT); board(u - sw / 2 + .03, u + sw / 2 - .03, sy + .03, sy + sh - .03, .30, cellB(R() * 32 | 0), lit);
      if (near && R() < .62) { const ad = rnd(1.1, 1.7), c = pick(AWC), a = sd > 0 ? 1 : -1; B.set(K.AWN, c, 1, R()); B.q(u - bw * .48, 2.35, .3 + ad, u + bw * .48, 2.35, .3 + ad, u + bw * .48, 2.95, .28, u - bw * .48, 2.95, .28, 0, 0, bw * .96, ad); B.q(u - bw * .48, 2.12, .3 + ad, u + bw * .48, 2.12, .3 + ad, u + bw * .48, 2.35, .3 + ad, u - bw * .48, 2.35, .3 + ad, 0, 0, bw * .96, .22); B.set(K.AWN, c, .55, .1); B.q(u - bw * .48, 2.94, .28, u + bw * .48, 2.94, .28, u + bw * .48, 2.34, .3 + ad, u - bw * .48, 2.34, .3 + ad, 0, 0, bw, ad);
        if (open) for (let k = -1; k <= 1; k++) lamp(u + k * bw * .3 - .07, u + k * bw * .3 + .07, 2.12, 2.27, ad * .6, ad * .6 + .14, 0xffc46a, STD); }
      else if (near && open) lamp(u - .5, u + .5, 2.88, 2.95, .32, .42, 0xf2f6ff, FRO | BOT);
    }
    // upper floors
    const style = R(), bal = R() < .6; for (let k = 1; k < fl; k++) { const y = G + (k - 1) * fh; if (bal && (style < .6 || k & 1)) { windows(w * .96, y, fh, col, near); balcony(w * (style < .3 ? 1 : .7), y, col, near); } else { windows(w, y, fh, col, near); if (near) { B.set(K.WALL, col, 1.1, .5, 99); B.box(-w / 2, w / 2, y - .08, y + .08, 0, .14, FRO | TOP | BOT | RID); } } }
    if (near && R() < .8) { const u = f.rs * (w / 2 - .22); B.set(K.PAINT, pick([0x3d4042, 0x8a8c86, 0x6d5a46]), 1, 0, .6); B.box(u - .06, u + .06, .2, H, .02, .16, FRO | RID | AWA); }
    // blades: signs square to the traffic, what a rider reads first
    const nbv = near ? (R() < .75 ? 1 : 0) + (fl > 2 && R() < .5 ? 1 : 0) : R() < .35 ? 1 : 0; for (let k = 0; k < nbv; k++) {
      const u = rnd(-.42, .42) * w, v = R() < .45, bwv = v ? .85 : rnd(1.5, 2.1), bh = v ? 2.5 : bwv * .42, y = G + .35 + k * 2.9 + rnd(0, .4), r = f.rs, n0 = 1.35; if (y + bh > H + 1.5) continue; B.set(K.PAINT, 0x2a2c30, 1, 0, .6); B.box(u - .09, u + .09, y, y + bh, n0, n0 + bwv, FRO | RID | AWA | BOT | TOP); B.box(u - .03, u + .03, y + bh * .5, y + bh * .5 + .05, 0, n0, FRO | RID | BOT);
      B.set(K.SIGN, 0xffffff, 1, R(), rnd(.8, 1.2)); const c = v ? cellV(R() * 16 | 0) : cellB(R() * 32 | 0), t = c; B.side(u + r * .1, n0 + .03, n0 + bwv - .03, y + .03, y + bh - .03, r, r > 0 ? [t[0], t[1], t[2], t[3]] : t);
    }
    // on the roof: tank, stair head, dish, hoarding
    if (R() < .8) { const u = rnd(-.3, .3) * w, n = -rnd(1.5, 4), c = pick([0x15171a, 0x15171a, 0xe5e3dc, 0x2f5f9a]); B.set(K.WALL, 0xa7a196, .9, .3, 99); B.box(u - .8, u + .8, H + .85, H + 1.5, n - .8, n + .8, STD); B.set(K.PAINT, c, 1, R(), .5); B.loft(u, n, [[H + 1.5, .68, .68], [H + 2.55, .68, .68], [H + 2.8, .42, .42], [H + 2.9, .3, .3]], 10, 1, 1); }
    if (fl > 2 && R() < .6) { const u = rnd(-.2, .25) * w; B.set(K.WALL, col, .92, .8, H + 3.3); B.box(u - 1.4, u + 1.4, H + .8, H + 3.3, -6.5, -3.6, STD); }
    if (near && R() < .28 && !o.noHoard) { const hw = Math.min(w, 8) * .46, c = cellB(R() * 32 | 0); B.set(K.PAINT, 0x3a3d40, 1, 0, .6); for (const u of [-hw * .8, hw * .8]) B.box(u - .06, u + .06, H + .9, H + 3.6, -.9, -.78, STD); B.box(-hw, hw, H + 1.6, H + 1.6 + hw * .5, -.75, -.6, STD); board(-hw, hw, H + 1.6, H + 1.6 + hw * .5, -.58, c, .9); }
    return H;
  }
  const fract = v => v - Math.floor(v);
  function farBlock(s, x, sd, w, D, h) { const f = fr(s, x, sd), c = pick(WALLC); B.set(K.FARF, c, .85, R(), h); B.box(-w / 2, w / 2, -2, h, -D, 0, FRO | RID | AWA); B.set(K.WALL, c, .6, .2, 99); B.q(-w / 2, h - .5, 0, w / 2, h - .5, 0, w / 2, h - .5, -D, -w / 2, h - .5, -D, 0, 0, w, D); B.set(K.WALL, c, .8, .7, 99); B.box(-w * .15, w * .12, h - .5, h + 2.6, -D * .6, -D * .3, STD); B.set(K.PAINT, pick([0x15171a, 0xdedbd2]), 1, .3, .5); B.cyl(w * .3, -D * .3, .8, h - .5, h + 1.3, 8); return f; }

  /* ---------- things at the kerb. Frame: u along the road, front of the vehicle at +fwd ---------- */
  function auto(s, x) { // three-wheeler: rounded tub and canvas roof
    rf(s, x, .16); const g = pick([0x1b5a34, 0x17191b, 0x1b5a34]), t = R() < .8 ? 0xc99312 : 0x1b5a38; B.set(K.PAINT, g, 1, R(), .4); B.loft(0, .1, [[.28, .58, 1.1], [.55, .66, 1.18], [1.0, .65, 1.12]], 12, .4); B.loft(0, -1.2, [[.3, .30, .30], [.75, .36, .34], [1.12, .30, .16]], 10, .7, 1); B.set(K.PAINT, 0x0d0f10, 1, .2, .25, .1); B.loft(0, .1, [[1.0, .62, 1.05], [1.5, .60, .95]], 12, .4);
    B.set(K.PAINT, t, 1, R(), .8); B.loft(0, .1, [[1.46, .66, 1.1], [1.62, .66, 1.08], [1.76, .56, .92], [1.82, .3, .6]], 12, .45, 1); for (const e of [-.63, .63]) B.box(e - .035, e + .035, .95, 1.5, .55, 1.14, FRO | RID | AWA); B.box(-.62, .62, .95, 1.08, 1.12, 1.19, FRO | TOP); B.box(-.62, .62, 1.36, 1.5, 1.08, 1.15, FRO); B.set(K.PAINT, 0x111214, 1, 0, .9); for (const e of [-.6, .6]) B.box(e - .07, e + .07, 0, .42, .5, .92, STD | AWA); B.box(-.05, .05, 0, .42, -1.45, -1.03, STD | AWA);
    lamp(-.58, -.42, .66, .78, 1.24, 1.27, 0xff2a18, FRO, .5); lamp(.42, .58, .66, .78, 1.24, 1.27, 0xff2a18, FRO, .5); B.set(K.PAINT, 0xe3c33a, 1, 0, .5); B.front(-.26, .26, .46, .6, 1.28);
  }
  function truck(s, x) { const f = rf(s, x, .16), c = pick([0xc2571a, 0x8c2020, 0x2a5a8f, 0xc79a1c, 0x2f6b46]); B.set(K.CORR, c, 1, R()); B.box(-1.15, 1.15, 1.1, 3.35, -2.2, 3.1, ALL); B.set(K.RAIL, c, 1.3, 0, .5, 2.2); B.q(-1.1, 1.12, 3.12, 1.1, 1.12, 3.12, 1.1, 3.3, 3.12, -1.1, 3.3, 3.12, 0, 0, 2.2, 2.2); B.set(K.PAINT, 0x1c1d1f, 1, 0, .8); B.box(-1, 1, .55, 1.1, -4.4, 3.0, FRO | RID | AWA); B.set(K.PAINT, pick([0xd98b1a, 0xe6e0cf, 0x9c2020]), 1, R(), .45); B.box(-1.1, 1.1, .7, 2.7, -4.5, -2.5, ALL); B.box(-1.15, 1.15, 2.7, 3.2, -4.0, -2.4, ALL); B.set(K.PAINT, 0x0d1012, 1, 0, .15, .3); B.box(-1.115, 1.115, 1.75, 2.5, -4.35, -3.35, RID | AWA); B.set(K.PAINT, pick([0xe3c33a, 0xd9d6cc, 0x1f5f9a]), 1, .2, .5); B.box(-1.12, 1.12, 1.35, 1.55, -4.5, -2.5, RID | AWA); B.box(-1.12, 1.12, .7, .9, -4.5, -2.5, RID | AWA); B.set(K.PAINT, 0x17181a, 1, 0, .6); for (const e of [-1.34, 1.34]) B.box(e - .1, e + .1, 1.7, 2.3, -4.5, -4.4, ALL); B.set(K.PAINT, 0x111, 1, 0, .9); for (const n of [1.9, -3.4]) for (const e of [-.98, .98]) B.box(e - .15, e + .15, 0, .95, n - .48, n + .48, ALL); B.set(K.STRIPE, 0xffffff, 1, 0, .3, 1); B.q(-1.1, .75, 3.14, 1.1, .75, 3.14, 1.1, 1.0, 3.14, -1.1, 1.0, 3.14, 0, .4, 2.2, .65); lamp(-1.0, -.8, 1.02, 1.12, 3.13, 3.17, 0xff2a18, FRO, .4); lamp(.8, 1.0, 1.02, 1.12, 3.13, 3.17, 0xff2a18, FRO, .4); }
  function scooter(s, x) { rf(s, x, .16); const c = pick([0x9c1f1f, 0x21466e, 0xd9d6cc, 0x1b1c1e, 0x2d6b62]); B.set(K.PAINT, 0x141414, 1, 0, .9); B.box(-.05, .05, 0, .46, .38, .84, ALL); B.box(-.05, .05, 0, .46, -.84, -.38, ALL); B.set(K.PAINT, c, 1, R(), .35); B.box(-.17, .17, .35, .72, .05, .85, ALL); B.box(-.2, .2, .3, .98, -.62, -.5, ALL); B.box(-.12, .12, .22, .34, -.5, .1, ALL); B.set(K.PAINT, 0x17181a, 1, 0, .8); B.box(-.14, .14, .72, .82, -.05, .8, ALL); B.box(-.34, .34, 1.0, 1.05, -.52, -.46, ALL); }
  function car(s, x) { rf(s, x, .16); const c = pick([0xdcdcd8, 0x9a9d9f, 0x7c1f1c, 0x21364f, 0x1c1d1f]); B.set(K.PAINT, c, 1, R(), .25, .2); B.box(-.84, .84, .32, .95, -2, 1.95, ALL); B.box(-.68, .68, 1.38, 1.46, -.9, 1.2, ALL); B.set(K.PAINT, 0x0e1012, 1, 0, .1, .4); B.box(-.72, .72, .95, 1.38, -1.1, 1.4, ALL); B.set(K.PAINT, 0x121212, 1, 0, .9); for (const n of [1.2, -1.3]) for (const e of [-.8, .8]) B.box(e - .1, e + .1, 0, .62, n - .31, n + .31, ALL); lamp(-.8, -.5, .68, .82, 1.95, 1.98, 0xff2a18, FRO, .5); lamp(.5, .8, .68, .82, 1.95, 1.98, 0xff2a18, FRO, .5); }
  function pole(s, x, h = 9.6) { const f = rf(s, x); B.set(K.WALL, 0xa8a297, .95, .6, h); B.box(-.13, .13, -.3, h, -.1, .1, FRO | RID | AWA | TOP); B.set(K.PAINT, 0x5c5f60, 1, 0, .6); B.box(-.9, .9, h - .5, h - .4, -.05, .05, ALL); B.box(-.6, .6, h - 1.3, h - 1.21, -.05, .05, ALL); return f; }
  function railing(sa, sb, x, sd) { for (let s = sa; s < sb - .1; s += 8) { fr(s + 4, x, sd, .16); B.set(K.RAIL, 0x2f6a50, 1, 0, .17, 1.05); B.q(-4, 0, 0, 4, 0, 0, 4, 1.05, 0, -4, 1.05, 0, 0, 0, 8, 1.05); } }

  /* ---------- petrol station, 44 m of frontage ---------- */
  function petrol(s) {
    const f = fr(s, 21, 1, .16), W = 13, n0 = -6.5, n1 = 5.2; // canopy box, u along the road
    B.set(K.PAVE, 0x9a968c, 1, 0, 3, 0); { const Z = 21, a = B.f; for (const [p, q, e] of [[-Z, 0, 1], [0, Z, 0]]) { const o = B.nv; B.q(p, .02, 9.4, q, .02, 9.4, q, .02, -13, p, .02, -13, p + 40, 0, q + 40, 22); for (let i = 0; i < 4; i++) B.x[(o + i) * 4 + 3] = (i === 1 || i === 2 ? q : p); } }
    B.set(K.PAINT, 0xf4f3ee, 1, .3, .4); B.box(-W, W, 5.1, 6.2, n0, n1, STD | AWA); B.set(K.PAINT, 0x0a7a3e, 1, .3, .4); B.box(-W - .03, W + .03, 5.75, 6.05, n0, n1 + .03, FRO | RID); B.set(K.PAINT, 0xe5e4dd, .9, .5, .5); B.box(-W, W, 5.1, 5.2, n0, n1, BOT); lamp(-W, W, 5.62, 5.7, n1 - .1, n1 + .06, 0xc8ffd9, FRO | RID, .3);
    board(-3.4, 3.4, 5.16, 6.16, n1 + .07, cellB(35), 1); { const r = f.rs; B.set(K.SIGN, 0xffffff, 1, .2, 1); B.side(r * W + .05, -3.2, 3.2, 5.16, 6.16, r, cellB(35)); }
    for (const u of [-9.6, -3.2, 3.2, 9.6]) for (const n of [-3.8, 0, 3.6]) lamp(u - .55, u + .55, 5.04, 5.1, n - .55, n + .55, 0xf4f8ff, BOT | FRO | RID, .02);
    for (const u of [-9, 0, 9]) for (const n of [-2.6, 2.2]) { B.set(K.PAINT, 0xecebe4, 1, .2, .5); B.box(u - .22, u + .22, 0, 5.1, n - .22, n + .22, STD | AWA); B.set(K.STRIPE, 0xffffff, 1, 0, .3, 1); B.box(u - .24, u + .24, 0, 1, n - .24, n + .24, FRO | RID | AWA); B.set(K.PAINT, 0xf0efe8, 1, .4, .4); B.box(u + .7, u + 1.6, .12, 2.0, n - .3, n + .3, ALL & ~BOT); B.set(K.PAINT, 0x0a7a3e, 1, .4, .4); B.box(u + .68, u + 1.62, 1.55, 2.02, n - .32, n + .32, STD | AWA); lamp(u + .9, u + 1.4, 1.2, 1.45, n + .3, n + .33, 0x9fe6ff, FRO, .2); B.set(K.WALL, 0x9a968c, 1, 0, 99); B.box(u - .8, u + 2, 0, .14, n - .6, n + .6, STD); }
    fr(s, 33.6, 1, .16); B.set(K.WALL, 0xe9e6dc, 1, .4, 4.4); B.box(-10, 10, -.3, 4.4, -7, 0, STD | AWA); for (let i = 0; i < 4; i++) { B.set(K.SHOP, 0xffffff, 1, .11 + i * .09, 4.2, 2.7); B.q(-9.4 + i * 4.8, .1, .03, -5.2 + i * 4.8, .1, .03, -5.2 + i * 4.8, 2.8, .03, -9.4 + i * 4.8, 2.8, .03, 0, 0, 4.2, 2.7); } board(-4.4, 4.4, 3.1, 4.2, .06, cellB(34), .9, .2);
    rf(s - 19, 14.6, .16); B.set(K.PAINT, 0xe9e8e2, 1, .2, .4); B.box(-1.1, 1.1, 0, 8.4, -.25, .25, ALL); board(-.95, .95, 1.4, 3.7, .27, cellP(4), .8, .3); board(-1.05, 1.05, 6.9, 7.9, .27, cellB(34), 1, .3); B.set(K.PAINT, 0x0a7a3e, 1, .2, .4); B.box(-1.12, 1.12, 8.0, 8.42, -.27, .27, ALL); for (let i = 0; i < 3; i++) { lamp(.1, .9, 5.9 - i * .8, 6.35 - i * .8, .25, .28, i === 1 ? 0x7dff9a : 0xffb347, FRO, .35); B.set(K.PAINT, 0x2b2d30, 1, 0, .6); B.box(-.95, 0, 5.9 - i * .8, 6.35 - i * .8, .25, .27, FRO); }
    car(s + 4, 17.2); car(s - 6.5, 21.6); scooter(s + 9, 17.6); scooter(s + 1.5, 23.4); truck(s + 13, 24);
  }

  /* ---------- one side of a street ---------- */
  function* row(sd, a, b, o) { // houses shoulder to shoulder from a to b
    let s = a; const x0 = FRONT[kind][sd > 0 ? 0 : 1], near = sd > 0;
    while (b - s > 4) {
      let w = rnd(5.2, 10.8); if (b - s - w < 4.6) w = b - s; if (w > 12.5) w /= 2; const m = s + w / 2;
      if (o.skip && o.skip(s, s + w)) { s += w; continue; }
      if (R() < o.gap) { s += rnd(2.4, o.gapW); yield; continue; }
      house(m, sd, x0, w + .03, o.fl(m), near, o); s += w; yield;
    }
  }
  const MEDS = [[-9.93, .36, -9.985, .97, K.STRIPE, 0xffffff, 1, 1], [-9.985, .97, -10.22, .97, K.STRIPE, 0xffffff, 1, 1]];
  function* market(d0) {
    const S1 = S0 + CL, edge = (d) => Math.min(d, 800 - d);
    const pet = d0 === 320 ? A0 + 421 : 1e9; // petrol station centre
    sweep(S0, S1, 8, [[11.31, .1, 14.5, .1, K.PAVE, 0x55524e, 1, 2, 5.7, 2.5, 1], [14.5, .1, 14.5, .24, K.STRIPE, 0xffffff, 1, .8], [14.5, .24, 17.6, .24, K.PAVE, 0x9c9282, 1, 1, 2.5, 0, 1], [17.6, .12, 46, .05, K.PAVE, 0x6e685e, 1, 2, 9, 30, 1], [-36, .24, -30.05, .24, K.PAVE, 0x9c9282, 1, 1, 0, 4, 1], [-66, .05, -36, .12, K.PAVE, 0x6e685e, 1, 2, 30, 9, 1], [11.33, .1, 11.33, 1.0, K.WALL, 0xa8a297, .8, 9]]);
    sweep(S0, S1, 8, MEDS); // painted barriers: median and right wall
    sweep(S0, S1, 8, [[10.97, 1.17, 11.31, 1.17, K.STRIPE, 0xffffff, 1, 1], [10.955, 1.0, 10.93, 1.17, K.STRIPE, 0xffffff, 1, 1], [10.90, .36, 10.955, 1.0, K.STRIPE, 0xffffff, 1, 1]].map(q => (q[0] > q[2] || q[1] < q[3]) ? [q[2], q[3], q[0], q[1], ...q.slice(4)] : q)); yield;
    const cut = pet < 1e9 ? [pet - 22.5, pet + 22.5] : null, FLO = [1, 2, 2, 3, 3, 3, 4, 4, 5], fl = s => { const e = edge(s - A0); return e < 24 ? pick([1, 2, 2]) : pick(FLO.slice(1)); }, ramp = (a, b) => path.flyovers(Math.max(0, a - 310), a).length > 0 && b - A0 < 95; // the city's flyover comes down here on the left
    const o = { gap: .06, gapW: 4.5, fl, open: .76 }; if (cut) { yield* row(1, S0 + .5, cut[0], o); petrol(pet); yield; yield* row(1, cut[1], S1 - .5, o); } else yield* row(1, S0 + (d0 ? .5 : 14), S1 - (d0 === 640 ? 14 : .5), o);
    yield* row(-1, S0 + (d0 ? .5 : 14), S1 - (d0 === 640 ? 14 : .5), { ...o, gap: .09, skip: ramp });
    for (let s = S0 + 8; s < S1 - 8; s += rnd(13, 21)) { if (!cut || s < cut[0] - 10 || s > cut[1] + 10) farBlock(s, rnd(31, 36), 1, rnd(11, 17), 14, rnd(11, 22)); if (!ramp(s - 12, s + 12)) farBlock(s + 5, -rnd(50, 56), -1, rnd(11, 18), 14, rnd(11, 21)); yield; }
    // kerb side
    for (let s = S0 + rnd(3, 8); s < S1 - 4;) { if (cut && s > cut[0] - 5 && s < cut[1] + 3) { s = cut[1] + 5; continue; } const t = R(), x = rnd(12.6, 13.0); if (t < .42) { const n = 1 + (R() * 3 | 0); for (let i = 0; i < n; i++) auto(s + i * 3.1, x); s += n * 3.1 + 1; } else if (t < .60) { truck(s + 4, 13.05); s += 9.5; } else if (t < .75) { car(s + 2, x); s += 5; } else { for (let i = 0; i < 4; i++) scooter(s + i * .95, rnd(15.0, 15.3)); s += 5; } s += rnd(1, 9); }
    for (let s = S0 + rnd(6, 30); s < S1 - 5; s += rnd(18, 42)) { const x = -32; R() < .6 ? auto(s, x) : R() < .5 ? truck(s, x) : car(s, x); } yield;
    // poles (scenery.js strings the wires), and festoons of bulbs across the whole road
    for (let d = 16; d < CL; d += 32) { pole(S0 + d, 14.9); pole(S0 + d, -31.4); }
    for (const d of [16, 80, 144]) { const N = 44; for (let i = 1; i < N; i++) { const t = i / N, x = 14.9 + (-31.4 - 14.9) * t, y = 9.3 - 1.5 * 4 * t * (1 - t); rf(S0 + d, x, y); const c = [0xffb84a, 0xffd890, 0xff5a3a, 0x7dffa0, 0xffd890][i % 5]; B.set(K.PAINT, c, 1, 0, .3, 0, .12); B.box(-.07, .07, -.24, -.06, -.07, .07, FRO | RID | AWA | BOT); } }
    for (let k = 0; k < 6; k++) { const s = S0 + 10 + k * 26; if (cut && s > cut[0] - 14 && s < cut[1]) continue; for (let i = 0; i < 16; i++) { const t = i / 15; rf(s + t * 12, 14.9 + (i % 2 ? .02 : 0), 5.2 - .9 * 4 * t * (1 - t)); B.set(K.PAINT, i & 1 ? 0xffc868 : 0xffe0a8, 1, 0, .3, 0, .1); B.box(-.05, .05, -.12, 0, -.05, .05, FRO | RID | BOT); } }
    yield;
  }

  /* ---------- metro ---------- */
  function pier(s, i) {
    const f = rf(s, DX), CON = 0xc4bcae; B.set(K.WALL, CON, .95, .2 + i % 7 * .1, 9.5, 1); B.loft(0, 0, [[-.3, .95, 1.25], [5.3, .95, 1.25], [6.1, 1.06, 1.25], [6.75, 1.42, 1.25], [7.3, 2.0, 1.25], [7.7, 2.55, 1.25], [8.0, 2.85, 1.25], [8.2, 2.9, 1.25], [DBOT + .05, 2.9, 1.25]], 24, .5);
    B.set(K.STRIPE, 0xffffff, 1, 0, .5, 1); B.loft(0, 0, [[.3, .97, 1.27], [1.55, .97, 1.27]], 24, .5); B.set(K.WALL, 0x9d978c, .9, .3, 99); B.box(-.6, .6, DBOT - .02, DBOT + .12, -.8, .8, FRO | RID | AWA);
    if (i % 2 === 0) { B.set(K.PAINT, 0x2a2c30, 1, 0, .6); B.box(-.82, .82, 2.0, 4.5, 1.2, 1.42, ALL); board(-.77, .77, 2.05, 4.45, 1.43, cellP(i / 2 % 6), .8, .3); }
  }
  function bent(s, xl) { rf(s, DX); B.set(K.WALL, 0xc4bcae, .95, .4, 9, 1); const L = xl - DX; for (const u of [0, L]) B.loft(u, 0, [[-1.5, .9, 1.1], [7.3, .9, 1.1]], 20, .5); B.set(K.STRIPE, 0xffffff, 1, 0, .5, 1); for (const u of [0, L]) B.loft(u, 0, [[.25, .92, 1.12], [1.5, .92, 1.12]], 20, .5); B.set(K.SOFF, 0xc4bcae, .95, 0, 0, 9); B.box(L - 1.2, 1.2, 7.15, DBOT + .05, -1.15, 1.15, FRO | RID | AWA | BOT | TOP); }
  const yard = (a, b, x) => { const d = (a + b) / 2 - A0; return Math.abs(deckX(d) - x) < 17 && d !== 0 && (d < 190 || d > 610); }; // left plots the railway passes over
  function* metro(d0) {
    const S1 = S0 + CL, CON = 0xc4bcae, d1 = d0 + CL, X = s => deckX(s - A0) , hw = 4.6, da = Math.max(d0, D0), db = Math.min(d1, D1), i0 = Math.ceil((d0 - 22) / 28);
    sweep(S0, S1, 8, [[11.31, .1, 14.2, .1, K.PAVE, 0x55524e, 1, 2, 8, 5.3, 1], [14.2, .1, 14.2, .24, K.STRIPE, 0xffffff, 1, .8], [14.2, .24, 20, .24, K.PAVE, 0x9c9282, 1, 1, 5.3, 0, 1], [20, .12, 48, .05, K.PAVE, 0x6e685e, 1, 2, 9, 30, 1], [-37, .24, -30.05, .24, K.PAVE, 0x9c9282, 1, 1, 0, 5, 1], [-104, .0, -37, .12, K.PAVE, 0x6e685e, 1, 2, 40, 9, 1],
      [11.31, 1.17, 10.97, 1.17, K.STRIPE, 0xffffff, 1, 1], [10.93, 1.17, 10.955, 1.0, K.STRIPE, 0xffffff, 1, 1], [10.955, 1.0, 10.90, .36, K.STRIPE, 0xffffff, 1, 1]].map(q => q[0] > q[2] && q[1] === q[3] ? [q[2], q[3], q[0], q[1], ...q.slice(4)] : q[1] > q[3] ? q : q)); yield;
    sweep(S0, S1, 8, MEDS);
    // planted median between the piers, on the far side of the barrier
    sweep(S0 + (d0 ? 0 : 6), S1 - (d1 === 800 ? 6 : 0), 8, [[-12.15, .36, -12.15, -.02, K.STRIPE, 0xffffff, 1, .8], [-11.95, .38, -12.15, .36, K.WALL, 0xb8b2a6, 1, 99], [-10.4, .30, -11.95, .30, K.PAVE, 0x3a2d1e, 1, 2, 30, 30, 1]].map(q => [q[2], q[3], q[0], q[1], ...q.slice(4)])); yield;
    // the deck
    if (db > da) {
      const rim = (st) => { const w = st ? 7.7 : hw; return [[w, -.55, w, 1.2, K.SOFF, CON, 1.05, 0, .9, 2.4], [w, 1.2, w - .22, 1.2, K.SOFF, CON, 1.1, 0, 9, 9], [w - .22, 1.2, w - .22, 0, K.SOFF, CON, .8, 0, 9, 9], [w - .22, 0, -w + .22, 0, K.SOFF, 0x8a857b, .5, 0, 9, 9], [-w + .22, 0, -w + .22, 1.2, K.SOFF, CON, .8, 0, 9, 9], [-w + .22, 1.2, -w, 1.2, K.SOFF, CON, 1.1, 0, 9, 9], [-w, 1.2, -w, -.55, K.SOFF, CON, 1.05, 0, 2.4, .9],
        [w + .05, -.32, w + .05, -.08, K.LINE, 0xffffff], [w, -.32, w + .05, -.32, K.LINE, 0xffffff], [w + .05, -.08, w, -.08, K.SOFF, CON, 1, 0, 0, 0], [-w - .05, -.08, -w - .05, -.32, K.LINE, 0xffffff], [-w - .05, -.32, -w, -.32, K.LINE, 0xffffff],
        [2.35, -.85, w, -.55, K.SOFF, CON, .42, 0, 2.5, .35], [-w, -.55, -2.35, -.85, K.SOFF, CON, .42, 0, .35, 2.5], [1.75, DBOT - DY, 2.35, -.85, K.SOFF, CON, .74, 0, 4, 2.6], [-2.35, -.85, -1.75, DBOT - DY, K.SOFF, CON, .74, 0, 2.6, 4], [-1.75, DBOT - DY, 1.75, DBOT - DY, K.SOFF, CON, .40, 0, 5, 5]]; };
      const Y = () => DY, seg = (a, b, st) => { a = Math.max(a, da); b = Math.min(b, db); if (b > a) sweep(A0 + a, A0 + b, 5, rim(st), X, Y); }; seg(D0, ST0, 0); yield; seg(ST0, ST1, 1); yield; seg(ST1, D1, 0); yield;
      for (let i = i0; 22 + i * 28 < d1; i++) {
        const d = 22 + i * 28, x = deckX(d); if (d < Math.max(d0, D0 + 6) || d > D1 - 6) continue; if (x > DX - .7) pier(A0 + d, i); else if (x > -33.5) bent(A0 + d, -31.4); else { rf(A0 + d, x); B.set(K.WALL, CON, .95, .4, 9.5, 1); B.loft(0, 0, [[-3, 1.1, 1.1], [6.8, 1.1, 1.1], [7.6, 1.7, 1.2], [8.2, 2.6, 1.3], [DBOT + .05, 2.7, 1.3]], 18, .55); }
        // overhead line masts on the deck
        if (d < ST0 - 6 || d > ST1 + 6) { rf(A0 + d, x, DY); B.set(K.PAINT, 0x7d8386, 1, 0, .5, .4); for (const e of [-4.1, 4.1]) { B.box(e - .09, e + .09, 0, 6.3, -.09, .09, FRO | RID | AWA); const q = -Math.sign(e); B.box(Math.min(e, e + q * 2.6), Math.max(e, e + q * 2.6), 5.7, 5.79, -.04, .04, FRO | TOP | BOT); } }
        yield;
      }
      if (d0 === 0 || d1 === 800) { const d = d0 === 0 ? D0 : D1, x = deckX(d); farBlock(A0 + d, x + 12, -1, 22, 24, 20); farBlock(A0 + d + (d0 ? 19 : -19), x + 14, -1, 15, 20, 15); } // the line disappears into a depot
    }
    if (d0 === 320) yield* station();
    // shops: loose on both sides, trees in between (scenery.js plants them)
    const fl = () => pick([1, 1, 2, 2, 3, 3, 4]), o = { gap: .22, gapW: 9, fl, open: .62, skip: (a, b) => b > A0 + 385 && a < A0 + 407 };
    yield* row(1, S0 + (d0 ? .5 : 22), S1 - (d1 === 800 ? 20 : .5), o); const x1 = FRONT.metro[1] - 6; yield* row(-1, S0 + (d0 ? .5 : 24), S1 - (d1 === 800 ? 22 : .5), { ...o, skip: (a, b) => yard(a, b, x1) });
    for (let s = S0 + 10; s < S1 - 6; s += rnd(17, 30)) { farBlock(s, rnd(35, 42), 1, rnd(12, 18), 14, rnd(9, 21)); const x = -rnd(52, 58); if (!yard(s - 4, s + 4, x - 8)) farBlock(s, x, -1, rnd(12, 19), 14, rnd(10, 20)); yield; }
    railing(S0 + 2, S1 - 2, 14.35, 1); railing(S0 + 2, S1 - 2, -30.35, -1);
    for (let s = S0 + rnd(4, 14); s < S1 - 6; s += rnd(9, 24)) { const t = R(); t < .5 ? auto(s, 12.9) : t < .7 ? truck(s, 12.9) : t < .85 ? car(s, 12.8) : [0, 1, 2].forEach(i => scooter(s + i, 15.4)); } yield;
  }
  function* station() { // side platforms, arched canopy, a footbridge over our side with a stair tower
    const a = A0 + ST0, b = A0 + ST1, X = () => DX, Y = () => DY, CON = 0xc4bcae;
    sweep(a + 1, b - 1, 11, [[4.4, .02, 4.4, 1.05, K.WALL, CON, .7, 99], [4.4, 1.05, 7.6, 1.05, K.PAVE, 0xb0aca2, 1, 1, 30, 30, 1], [-7.6, 1.05, -4.4, 1.05, K.PAVE, 0xb0aca2, 1, 1, 30, 30, 1], [-4.4, 1.05, -4.4, .02, K.WALL, CON, .7, 99]].map(q => q[1] === q[3] ? [q[2], q[3], q[0], q[1], ...q.slice(4)] : q), X, Y); yield;
    // canopy: shallow barrel, lit from inside
    const prof = [[-8.6, 5.3], [-7.4, 6.2], [-5, 7.1], [-2, 7.6], [2, 7.6], [5, 7.1], [7.4, 6.2], [8.6, 5.3]], set = []; for (let i = 0; i < 7; i++) { const [p, q] = prof[i], [r, t] = prof[i + 1]; set.push([r, t, p, q, K.PAINT, 0xd4dadd, 1, .4, .3, .3], [p, q - .14, r, t - .14, K.PAINT, 0xb9bec0, .8, .7]); } set.push([8.62, 4.75, 8.62, 5.35, K.PAINT, 0x143a8c, 1, .4], [-8.62, 5.35, -8.62, 4.75, K.PAINT, 0x143a8c, 1, .4], [8.62, 5.35, 8.5, 5.3, K.PAINT, 0x143a8c, 1, .4]); sweep(a, b, 10, set, X, Y); yield;
    for (let s = a + 4; s < b; s += 9.1) { rf(s, DX, DY); for (const e of [-6.9, 6.9]) { B.set(K.PAINT, 0xc9ccce, 1, 0, .4, .3); B.box(e - .14, e + .14, 1.05, 6.35, -.14, .14, FRO | RID | AWA); B.box(Math.min(e, e * .3), Math.max(e, e * .3), 6.2, 6.38, -.1, .1, FRO | BOT); lamp(e * .84 - .12, e * .84 + .12, 5.55, 5.66, -3.6, 3.6, 0xf3f7ff, ALL, .02); lamp(e * .4 - .1, e * .4 + .1, 6.35, 6.45, -3.4, 3.4, 0xfff0d4, ALL, .1); } if ((s - a | 0) % 2 === 0) for (const e of [6.2, -6.2]) board(e - 1.25, e + 1.25, 3.7, 4.32, .2, cellB(32 + (A0 / 800 % 2 | 0)), 1, .3); } yield;
    // glazed platform screens and name boards on the road side
    for (const sd of [-1, 1]) for (let s = a + 5; s < b - 3; s += 10) { const f = fr(s, DX - sd * 7.72, sd, DY); const w = 9.4; B.set(K.WIN, 0x9aa0a0, 1, 0.698, w / 3, 1.5); for (let i = 0; i < 3; i++) B.q(-w / 2 + i * w / 3, 1.25, 0, -w / 2 + (i + 1) * w / 3 - .06, 1.25, 0, -w / 2 + (i + 1) * w / 3 - .06, 2.75, 0, -w / 2 + i * w / 3, 2.75, 0, 0, 0, w / 3, 1.5); if (Math.abs(s - (a + b) / 2) < 6 || (s - a) % 30 < 6) board(-3, 3, -.02, 1.12, .07, cellB(32 + (A0 / 800 % 2 | 0)), 1, .3); }
    yield;
    // footbridge: floor 7.2 m above the lanes
    const sf = A0 + 396, y0 = 7.0, x0 = -3.6, x1 = 20, M = (x0 + x1) / 2, L = (x1 - x0) / 2; rf(sf, M); B.set(K.SOFF, CON, .5, 0, 0, 9); B.box(-L, L, y0, y0 + .02, -1.9, 1.9, BOT); B.set(K.PAINT, 0x143a8c, 1, .2, .45); B.box(-L, L, y0, y0 + .95, -1.9, 1.9, FRO | TOP); B.set(K.PAINT, 0xd4dadd, 1, .2, .45); B.box(-L - .2, L + .2, y0 + 3.5, y0 + 3.75, -2.2, 2.2, ALL);
    const n = 9; for (let i = 0; i < n; i++) { const w = 2 * L / n; B.set(K.WIN, 0x8a9092, 1, 0.698, w, 2.55); B.q(-L + i * w, y0 + .95, 1.88, -L + (i + 1) * w, y0 + .95, 1.88, -L + (i + 1) * w, y0 + 3.5, 1.88, -L + i * w, y0 + 3.5, 1.88, 0, 0, w, 2.55); } lamp(-L, L, y0 + 3.42, y0 + 3.5, 1.9, 1.98, 0xe9f1ff, FRO | BOT, .1);
    board(-5.4, 1.6, y0 + .02, y0 + 1.6, 1.96, cellB(32 + (A0 / 800 % 2 | 0)), 1, .3); B.set(K.PAINT, 0x20242a, 1, 0, .5); B.box(-5.5, 1.7, y0 - .06, y0 + 1.68, 1.9, 1.95, ALL); lamp(-L, L, y0 - .12, y0 - .02, 1.75, 1.9, 0x8fb4ff, FRO | BOT, .3);
    // stair tower on the pavement
    fr(sf, 16.2, 1); B.set(K.WALL, 0xcfd2d0, 1, .4, 11.4); B.box(-3.4, 3.4, 0, 11.2, -4.6, 0, STD | AWA); B.set(K.PAINT, 0x143a8c, 1, .3, .45); B.box(-3.6, 3.6, 11.2, 11.7, -4.8, .2, ALL); for (let i = 0; i < 3; i++) { B.set(K.WIN, 0x9aa0a0, 1, 0.698, 5.6, 1.9); B.q(-2.8, 1 + i * 3.2, .03, 2.8, 1 + i * 3.2, .03, 2.8, 2.9 + i * 3.2, .03, -2.8, 2.9 + i * 3.2, .03, 0, 0, 5.6, 1.9); } rf(sf - 3.45, 18.5); board(-2.1, 2.1, 8.9, 10.0, .02, cellB(32 + (A0 / 800 % 2 | 0)), 1, .3); for (let i = 0; i < 2; i++) { B.set(K.WIN, 0x9aa0a0, 1, 0.698, 3.4, 2.4); B.q(-1.7, 1.5 + i * 3.4, .03, 1.7, 1.5 + i * 3.4, .03, 1.7, 3.9 + i * 3.4, .03, -1.7, 3.9 + i * 3.4, .03, 0, 0, 3.4, 2.4); }
    yield;
  }

  /* ---------- trains: two sets of four cars, one instanced draw ---------- */
  const CARS = 8, LEN = 20.8; let train; {
    B = new Buf(900); B.f = { x: 0, y: 0, z: 0, ux: 0, uz: -1, nx: 1, nz: 0, rs: 1 }; const h = LEN / 2 - .25; // u forward (-z), n right
    for (const e of [1, -1]) { B.f = e > 0 ? { x: 0, y: 0, z: 0, ux: 0, uz: -1, nx: 1, nz: 0, rs: 1 } : { x: 0, y: 0, z: 0, ux: 0, uz: 1, nx: -1, nz: 0, rs: 1 }; B.set(K.TRAIN, 0xffffff); B.q(-h, 0, 1.45, h, 0, 1.45, h, 2.75, 1.45, -h, 2.75, 1.45, 0, 0, LEN, 2.75); B.set(K.PAINT, 0xaab0b3, 1, .2, .4, .3); B.q(-h, 2.75, 1.45, h, 2.75, 1.45, h, 3.3, .95, -h, 3.3, .95, 0, 0, LEN, .7); B.q(-h, 3.3, .95, h, 3.3, .95, h, 3.42, 0, -h, 3.42, 0, 0, 0, LEN, 1); B.set(K.PAINT, 0x1b1d20, 1, 0, .8); B.q(-h, -.7, 1.3, h, -.7, 1.3, h, 0, 1.35, -h, 0, 1.35, 0, 0, LEN, .7); }
    for (const e of [1, -1]) { B.f = e > 0 ? { x: 0, y: 0, z: h, ux: 1, uz: 0, nx: 0, nz: 1, rs: 1 } : { x: 0, y: 0, z: -h, ux: -1, uz: 0, nx: 0, nz: -1, rs: 1 }; B.set(K.PAINT, 0x143a8c, 1, .3, .35, .2); B.front(-1.45, 1.45, -.5, 2.75, 0); B.q(-1.45, 2.75, 0, 1.45, 2.75, 0, .95, 3.35, 0, -.95, 3.35, 0, 0, 0, 1, 1); B.set(K.PAINT, 0x0b0d10, 1, 0, .1, .4); B.front(-1.15, 1.15, 1.15, 2.4, .02); for (const x of [-1, 1]) lamp(x - .2, x + .2, .55, .75, 0, .05, e > 0 ? 0xff3020 : 0xf4f8ff, FRO, .15); lamp(-.7, .7, 2.5, 2.7, 0, .03, 0xffa030, FRO, .4); }
    B.finish(); train = new THREE.InstancedMesh(B.g, mat, CARS); train.frustumCulled = false; train.instanceMatrix.setUsage(THREE.DynamicDrawUsage); root.add(train);
  }
  const m4 = new THREE.Matrix4(), qt = new THREE.Quaternion(), eu = new THREE.Euler(0, 0, 0, 'YXZ'), one = new THREE.Vector3(1, 1, 1); let tA = -1, tT = 0;
  function trains(dt, s) {
    const ar = path.areas('metro', Math.max(0, s - 100), s + 900)[0]; train.visible = warmN > 0 || !!ar; if (!ar) { tA = -1; return; } if (tA !== ar.a) { tA = ar.a; tT = 0; } if (s > ar.a - 420) tT += dt;
    let n = 0; for (let k = 0; k < 2; k++) { // one coming towards us on the far track, one going our way on the near track
      const head = k ? 60 + ((tT * 24) % 1000) : 760 - ((tT * 24 + 30) % 1000), dir = k ? 1 : -1, r = k ? 2.15 : -2.15;
      for (let i = 0; i < 4; i++) { const d = head - dir * i * LEN; if (d < D0 + 8 || d > D1 - 8) continue; const e = 7, a = ar.a + d - e, b = ar.a + d + e; path.pos(a, deckX(d - e), 0, P); path.pos(b, deckX(d + e), 0, Q); let dx = Q.x - P.x, dz = Q.z - P.z; const l = 1 / Math.hypot(dx, dz), py = (Q.y - P.y) * l; dx *= l; dz *= l; const X = (P.x + Q.x) / 2 - dz * r, Z = (P.z + Q.z) / 2 + dx * r, Yy = (P.y + Q.y) / 2 + DY + .85; eu.set(Math.atan(py), Math.atan2(-dx, -dz), 0); if (dir < 0) { eu.y += Math.PI; eu.x *= -1; } m4.compose(P.set(X, Yy, Z), qt.setFromEuler(eu), one); train.setMatrixAt(n++, m4); }
    }
    if (n) train.count = n; else if (warmN <= 0) train.visible = false; train.instanceMatrix.needsUpdate = true;
  }

  /* ================= streaming ================= */
  function* build(sl) {
    const c = sl.c, b = sl.b; b.clear(); const ctxSet = () => { B = b; S0 = c * CL; A0 = Math.floor(S0 / 800) * 800; kind = path.area(S0 + 1); }; ctxSet(); R = rng(c * 131 + 17); const r = R; path.pos(S0, 0, 0, org); sl.m.position.copy(org);
    const it = kind === 'metro' ? metro(S0 - A0) : market(S0 - A0); while (!it.next().done) yield; b.finish();
  }
  const wanted = c => { const a = path.area(c * CL + 1); return a === 'metro' || a === 'market'; };
  function stream(s, all) {
    const c0 = Math.max(0, Math.floor((s - 25) / CL)), c1 = Math.floor((s + 1010) / CL); let busy = null;
    for (const sl of slots) if (sl.c >= 0 && (sl.c < c0 || sl.c > c1)) { sl.c = -1; sl.job = null; sl.ready = false; sl.m.visible = false; } else if (sl.job) busy = sl;
    for (;;) { // one chunk at a time: the builders share their scratch state
      if (!busy) { for (let c = c0; c <= c1 && !busy; c++) if (wanted(c) && !slots.some(q => q.c === c)) { const sl = slots.find(q => q.c < 0); if (!sl) break; sl.c = c; sl.ready = false; sl.job = build(sl); busy = sl; } } if (!busy) break;
      const t0 = performance.now(); while (busy.job) { if (busy.job.next().done) { busy.job = null; busy.ready = true; } if (!all && performance.now() - t0 > 1.2) break; } if (!all) break; busy = null;
    }
    for (const sl of slots) if (sl.c >= 0) { const a = sl.c * CL - s, z = a + CL; sl.m.visible = sl.ready && z > -20; sl.m.castShadow = a < 110 && z > -40; sl.m.material = z > 780 ? matF : mat; }
  }
  return {
    root, slots, stats: () => slots.map(q => [q.c, q.b.nv, q.b.ni / 3]),
    update(dt, st) { if (warmN && !--warmN) for (const m of warm) m.visible = false; U.uTime.value = st.t % 1000; stream(st.s, false); trains(dt, st.s); },
    reset(st) { tA = -1; stream(st.s, true); },
    setTheme(t) { U.uNight.value = t === 'night' ? 1.35 : t === 'day' ? 0 : 1; },
  };
}
