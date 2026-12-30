// The camera: motion blur, cockpit composite, bloom, exposure, film curve, grade, wide lens.
import * as THREE from 'three';
import { clamp, damp } from './util.js';

export const LENS = {
  BARREL: .13,    // r_src = r(1+k r^2), r in half screen heights. The world is rendered wider to match, so the centre keeps its scale
  SHUTTER: .37 / 30, // seconds the shutter stays open, whatever the display rate
  MAX_BLUR: .14,   // longest streak, fraction of screen height
  SAMPLES: 15,     // for the longest streaks; short ones use fewer
};
const GRADE = {
  day: { exp: 1.12, sat: 1.16, con: 1.085, shadow: [.995, .995, 1.01], high: [1.02, 1.005, .968], lift: -.007, wet: .07, base: [.40, .47, .58], bloom: .055, vig: .30, blue: .18 },
  dusk: { exp: 1.42, sat: 1.14, con: 1.06, shadow: [.94, 1.0, 1.07], high: [1.035, 1.0, .965], lift: -.002, wet: .42, base: [.26, .24, .27], bloom: .10, vig: .40, blue: .05 },
  night: { exp: 1.45, sat: 1.16, con: 1.07, shadow: [1.015, .972, 1.045], high: [1.01, .99, 1.0], lift: -.001, wet: .30, base: [.008, .006, .014], bloom: .06, vig: .62, blue: .0, grain: 1.7, streak: .010, tunnel: -.28, deck: 2.2, street: { market: .55, metro: .5, downtown: .22, cable: .12, palms: .42, coast: .55, ocean: .55, causeway: .25, open: .2, industrial: .25 },
    shut: 1.75, halo: [.62, .60, 1.30], ghost: 1e-6 }, // shut: longer shutter, as a real action cam at night. halo: tint of the bloom around white lamps. ghost: lens reflections of the lamps, off: large signs left blocky shapes on the road
};
const VS = 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,0.,1.); }';

const BLUR_FS = /* glsl */`
precision highp float; varying vec2 vUv;
uniform sampler2D tWorld, tBike, tNoise, tFx; uniform float uFx, uN; uniform highp sampler2D tDepth; uniform mat4 uReproj; uniform float uShut, uAsp, uMax, uFrame, uCrash; uniform vec2 uRes;
vec4 ok(vec4 c){ return (c.r+c.g+c.b<1e4&&c.r+c.g+c.b>=0.)?c:vec4(0.,0.,0.,c.a>=0.&&c.a<=1.?c.a:1.); } // one bad pixel must not poison bloom
void main(){
  vec4 b=ok(texture2D(tBike,vUv));
  if(b.a>.996){ gl_FragColor=vec4(b.rgb,-1.); return; }
  vec4 c=ok(texture2D(tWorld,vUv)); if(c.a<.004){ gl_FragColor=vec4(b.rgb,0.); return; } // outside what the lens shows
  float z=texture2D(tDepth,vUv).r;
  vec4 p=uReproj*vec4(vUv*2.-1.,z*2.-1.,1.);
  vec2 v=(vUv-(p.xy/p.w*.5+.5))*uShut*c.a + (vUv-.5)*uCrash*.10;
  float l=length(v*vec2(uAsp,1.)); v*=min(1.,uMax/max(l,1e-6));
  vec3 col=c.rgb; float k=0.;
  if(l*uRes.y>1.2){
    float j=fract(texture2D(tNoise,gl_FragCoord.xy/64.).r+uFrame*.6180340);
    vec4 s=vec4(c.rgb,1.)*(.05+c.a);  s.a=.05+c.a;
    float lp=min(l,uMax)*uRes.y, n=min(uN,lp<9.?6.:lp<20.?10.:float(N));
    for(int i=0;i<N;i++){ if(float(i)>=n) break;
      vec2 q=vUv+v*((float(i)+j)/n-.5), e=step(abs(q-.5),vec2(.5)); vec4 t=ok(texture2D(tWorld,q)); float w=(.05+t.a)*e.x*e.y*step(.004,t.a); // things riding with us (low alpha) barely bleed into the road
      s+=vec4(t.rgb*w,w);
    }
    col=s.rgb/s.a; k=smoothstep(4.,40.,min(l,uMax)*uRes.y);
  }
  if(uFx>0.){ vec4 f=texture2D(tFx,vUv); col*=f.a; if(abs(c.a-.97)<.012) col=max(col+f.rgb,col*.35); } // contact shading, then what the road mirrors
  gl_FragColor=vec4(b.rgb+col*(1.-b.a),k*(1.-b.a)-step(.996,b.a)); // alpha tells the final pass how smeared this pixel is, -1 = solid cockpit
}`;
/* Half resolution. a: ambient occlusion, so things sit on the ground. rgb: signed reflection for the road deck (world alpha .97):
   a short ray march for what stands close by, and for rays that hit nothing the picture at their vanishing point, which is
   where lamps, sky glow and the skyline are. Depth below .01 means masked: cockpit in front, or outside the lens. */
const FX_FS = /* glsl */`
precision highp float; varying vec2 vUv;
uniform sampler2D tWorld, tNoise; uniform highp sampler2D tDepth; uniform vec2 uRes, uTan; uniform vec3 uUp, uBase; uniform float uFrame, uWet, uAo, uSsr; uniform mat3 uV2W; uniform vec3 uCam;
const float NE=.05, FA=4000.;
float lin(float d){ return NE*FA/(FA-d*(FA-NE)); }
vec3 at(vec2 uv,float z){ return vec3((uv*2.-1.)*uTan*z,-z); }
float rz(vec2 uv){ float d=texture2D(tDepth,uv).r; return d<.01?-1.:lin(d); }
float h2(vec2 p){ vec3 q=fract(vec3(p.xyx)*.1031); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
float vn(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h2(i),h2(i+vec2(1,0)),f.x),mix(h2(i+vec2(0,1)),h2(i+vec2(1,1)),f.x),f.y); }
void main(){
  gl_FragColor=vec4(0.,0.,0.,1.); vec2 px=1./uRes, uv=(floor(vUv*uRes)+.5)*px; float d=texture2D(tDepth,uv).r; if(d<.01||d>.99999) return;
  float z=lin(d), nz=texture2D(tNoise,gl_FragCoord.xy/64.).r, j=fract(nz+uFrame*.6180340); vec3 P=at(uv,z);
  bool road=abs(texture2D(tWorld,uv).a-.97)<.004;
  if(uAo>0.&&z<70.){
    vec3 N=uUp;
    if(!road){ float a=rz(uv+vec2(px.x,0.)), b=rz(uv-vec2(px.x,0.)), c=rz(uv+vec2(0.,px.y)), e=rz(uv-vec2(0.,px.y)); 
      vec3 dx=abs(a-z)<abs(b-z)?at(uv+vec2(px.x,0.),a)-P:P-at(uv-vec2(px.x,0.),b), dy=abs(c-z)<abs(e-z)?at(uv+vec2(0.,px.y),c)-P:P-at(uv-vec2(0.,px.y),e); N=normalize(cross(dx,dy)); }
    float R=.95, rad=min(R/(z*uTan.y*2.),.16), o=0.;
    for(int i=0;i<8;i++){ float k=(float(i)+j)/8., an=nz*6.2832+float(i)*2.39996; vec2 q=uv+vec2(cos(an)*uTan.y/uTan.x,sin(an))*rad*k; float s=rz(q); if(s<0.) continue;
      vec3 v=at(q,s)-P; float l2=dot(v,v); o+=max(0.,dot(v,N)*inversesqrt(l2+1e-5)-.10-z*.0012)*max(0.,1.-l2/(R*R*1.6)); }
    gl_FragColor.a=1.-min(.72,uAo*o*.30)*smoothstep(70.,35.,z);
  }
  if(uSsr>0.&&road){
    vec3 V=normalize(P); float nv=max(0.,-dot(V,uUp)), F=.02+.98*pow(1.-nv,5.); if(F<.03) return;
    vec2 w=(uV2W*P+uCam).xz; float damp=.45+.75*smoothstep(.35,.72,vn(w*vec2(.22,.22))*.65+vn(w*1.1)*.35);
    vec3 Rn=normalize(reflect(V,normalize(uUp+vec3(vn(w*5.)-.5,0.,vn(w*5.+9.)-.5)*.010))); if(Rn.z>-.02) return;
    float t=.35*(.7+.6*j), t0=0.; bool hit=false; vec2 h=vec2(0.);
    for(int i=0;i<12;i++){ vec3 Q=P+Rn*t; vec2 q=Q.xy/(-Q.z*uTan)*.5+.5; if(q.x<0.||q.x>1.||q.y>1.||q.y<0.) break; float s=rz(q), g=-Q.z-s; if(s>0.&&g>0.&&g<.5+t*.35){ hit=true; h=q; break; } t0=t; t=t*1.56+.05; }
    if(hit){ float a=t0,b=t; for(int i=0;i<4;i++){ float m=(a+b)*.5; vec3 Q=P+Rn*m; vec2 q=Q.xy/(-Q.z*uTan)*.5+.5; float s=rz(q); if(s>0.&&-Q.z>s){ b=m; h=q; } else a=m; } }
    else { h=Rn.xy/(-Rn.z*uTan)*.5+.5; float s=rz(h); if(s<55.) return; }
    vec4 c=texture2D(tWorld,h); if(c.a<.004||!(c.r+c.g+c.b>=0.)) return;
    vec2 e=min(h,1.-h); float ed=smoothstep(0.,.06,e.x)*smoothstep(0.,.05,e.y);
    gl_FragColor.rgb=(min(c.rgb,vec3(14.))-uBase)*F*damp*uWet*uSsr*ed*smoothstep(260.,90.,z);
  }
}`;
// clean-up: reflections smear along the vertical, as they do on damp asphalt; occlusion gets a small tent
const FXB_FS = /* glsl */`
precision highp float; varying vec2 vUv; uniform sampler2D tSrc; uniform vec2 uPx, uUpS;
void main(){ vec3 c=vec3(0.); float w=0.; vec2 d=uUpS*uPx*3.4; for(int i=-3;i<=3;i++){ float k=exp(-float(i*i)*.16); c+=texture2D(tSrc,vUv+d*float(i)).rgb*k; w+=k; }
  float a=0.; for(int y=0;y<3;y++) for(int x=0;x<3;x++) a+=texture2D(tSrc,vUv+uPx*(vec2(float(x),float(y))-1.)*1.9).a; gl_FragColor=vec4(c/w,a/9.); }`;
const DOWN_FS = /* glsl */`
precision highp float; varying vec2 vUv; uniform sampler2D tSrc; uniform vec2 uPx; uniform float uFirst;
vec3 f(vec2 o){ vec3 c=texture2D(tSrc,vUv+o*uPx).rgb; if(uFirst>.5){ c=min(c,vec3(24.)); float l=max(c.r,max(c.g,c.b)); if(!(c.r+c.g+c.b>=0.)) c=vec3(0.); c*=smoothstep(.75,1.9,l)*.94+.06; c/=1.+l*.04; } return c; }
void main(){ gl_FragColor=vec4((f(vec2(-1.,-1.))+f(vec2(1.,-1.))+f(vec2(-1.,1.))+f(vec2(1.,1.)))*.25,1.); }`;
const UP_FS = /* glsl */`
precision highp float; varying vec2 vUv; uniform sampler2D tSrc; uniform vec2 uPx; uniform float uW;
void main(){ vec3 c=texture2D(tSrc,vUv).rgb*4.; vec2 d=uPx;
  c+=(texture2D(tSrc,vUv+vec2(d.x,0.)).rgb+texture2D(tSrc,vUv-vec2(d.x,0.)).rgb+texture2D(tSrc,vUv+vec2(0.,d.y)).rgb+texture2D(tSrc,vUv-vec2(0.,d.y)).rgb)*2.;
  c+=texture2D(tSrc,vUv+d).rgb+texture2D(tSrc,vUv-d).rgb+texture2D(tSrc,vUv+vec2(d.x,-d.y)).rgb+texture2D(tSrc,vUv+vec2(-d.x,d.y)).rgb;
  gl_FragColor=vec4(c/16.*uW,1.); }`;
const FINAL_VS = /* glsl */`
varying vec2 vUv; varying float vSun; uniform highp sampler2D tDepth; uniform sampler2D tBike; uniform vec3 uSunUv; // xy = screen, z = strength
void main(){ vUv=uv; gl_Position=vec4(position.xy,0.,1.); vSun=0.;
  if(uSunUv.z>0.){ for(int i=0;i<9;i++){ vec2 o=vec2(float(i%3)-1.,float(i/3)-1.)*.007; vec2 q=clamp(uSunUv.xy+o,0.002,.998); vSun+=step(.99999,textureLod(tDepth,q,0.).r)*(1.-textureLod(tBike,q,0.).a); } vSun*=uSunUv.z/9.; } }`;
const FINAL_FS = /* glsl */`
precision highp float; varying vec2 vUv; varying float vSun;
uniform sampler2D tSrc, tBloom, tDust; uniform vec2 uRes, uShake; uniform vec3 uSunUv, uShadow, uHigh, uSunCol; uniform float uAsp, uK, uNorm, uExp, uSat, uCon, uLift, uBloom, uVig, uBlue, uT, uCrash, uDown, uGrain, uStreak, uAA, uGhost; uniform vec3 uHalo;
vec3 aces(vec3 v){ // RRT+ODT fit (S. Hill)
  v=mat3(.59719,.07600,.02840,.35458,.90834,.13383,.04823,.01566,.83777)*v; v=(v*(v+.0245786)-.000090537)/(v*(.983729*v+.4329510)+.238081);
  return clamp(mat3(1.60475,-.10208,-.00327,-.53108,1.10813,-.07276,-.07367,-.00605,1.07602)*v,0.,1.); }
float luma(vec3 c){ return dot(c,vec3(.2126,.7152,.0722)); }
float hash(vec2 p){ vec3 q=fract(vec3(p.xyx)*.1031); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
void main(){
  vec2 p=(vUv*2.-1.)*vec2(uAsp,1.); float r2=dot(p,p);
  vec2 dir=(vUv-.5)*(1.+uK*r2)/uNorm, uv=.5+dir+uShake; vec2 px=1./uRes;
  float ca=(.0005+uCrash*.004)*r2;
  vec4 c4=texture2D(tSrc,uv); vec3 c=c4.rgb; c.r=texture2D(tSrc,uv+dir*ca).r; c.b=texture2D(tSrc,uv-dir*ca).b;
  // edges: the four corners give the direction, two or four taps along it smooth what MSAA leaves
  // (the solid cockpit is 4x MSAA and carries small print: there the taps are a plain cross and nothing is smoothed)
  bool solid=c4.a<-.98; c4.a=max(c4.a,0.); vec4 o=solid?vec4(1.,0.,0.,1.):vec4(.75,-.75,.75,.75);
  vec3 c1=texture2D(tSrc,uv-px*o.zw).rgb, c2=texture2D(tSrc,uv+px*o.xy).rgb, c3=texture2D(tSrc,uv-px*o.xy).rgb, c5=texture2D(tSrc,uv+px*o.zw).rgb, n=.25*(c1+c2+c3+c5);
  if(uAA>0.&&!solid&&c4.a<.5){ vec4 L=vec4(luma(c1),luma(c2),luma(c3),luma(c5))*uExp; L=L/(L+.35); float lm=luma(c)*uExp; lm=lm/(lm+.35); float lo=min(lm,min(min(L.x,L.y),min(L.z,L.w))), hi=max(lm,max(max(L.x,L.y),max(L.z,L.w)));
    if(hi-lo>max(.09,hi*.30)){ vec2 g=vec2((L.z+L.w)-(L.x+L.y),(L.x+L.z)-(L.y+L.w)); float q=1./(min(abs(g.x),abs(g.y))+max((L.x+L.y+L.z+L.w)*.03,.008)); g=clamp(g*q,-2.5,2.5)*px;
      g*=uAA; vec3 a=.5*(texture2D(tSrc,uv-g*.1667).rgb+texture2D(tSrc,uv+g*.1667).rgb), b=a*.5+.25*(texture2D(tSrc,uv-g*.5).rgb+texture2D(tSrc,uv+g*.5).rgb); float lb=luma(b)*uExp; lb=lb/(lb+.35); c=lb<lo||lb>hi?a:b; } }
  // action-cam sharpening on luma, limited so highlights do not ring
  float lc=luma(c), ln=luma(n); // smeared areas take the neighbourhood average instead: cleans up the sampling noise
  c*=1.+clamp((lc-ln)/(lc+ln+.02)*2.3,-.26,.30)*(1.-c4.a); c=mix(c,n,c4.a*.8);
  vec3 bl=texture2D(tBloom,uv).rgb; float dust=texture2D(tDust,vUv).r;
  if(uGhost>0.){ float hi=max(bl.r,max(bl.g,bl.b)), wh=smoothstep(.45,.85,min(bl.r,min(bl.g,bl.b))/max(hi,1e-4)); bl*=mix(vec3(1.),uHalo,wh); // white lamps bloom violet-blue, tail lights stay red
    vec2 m=.5-dir; vec3 g1=max(texture2D(tBloom,.5+(m-.5)*.62).rgb-.9,0.), g2=max(texture2D(tBloom,.5+(m-.5)*1.35).rgb-1.,0.); c+=(min(g1,vec3(1.5))*vec3(.35,.55,1.)+min(g2,vec3(1.5))*vec3(.45,.35,.9))*uGhost; }
  c+=bl*uBloom*(1.+dust*2.2);
  if(uStreak>0.){ vec3 k=vec3(0.); for(int i=1;i<5;i++){ float x=float(i)*.0036, w=1.-float(i)*.2; k+=w*(max(texture2D(tBloom,uv+vec2(x,0.)).rgb-.4,0.)+max(texture2D(tBloom,uv-vec2(x,0.)).rgb-.4,0.)); } c+=k*vec3(.75,.9,1.15)*uStreak; } // faint anamorphic smear on hard lights
  if(vSun>.001){ // veil + a few ghosts when the sun is in frame
    vec2 s=(uSunUv.xy-uv)*vec2(uAsp,1.); float d=length(s); vec3 f=uSunCol*(.10/(d*d*9.+.12)*(.35+dust*.8)+.05*exp(-abs(s.y)*60.)*exp(-abs(s.x)*2.2));
    vec2 a=(uv-.5)*vec2(uAsp,1.), h=(uSunUv.xy-.5)*vec2(uAsp,1.);
    f+=vec3(.05,.10,.06)*smoothstep(.09,.07,length(a+h*.45))+vec3(.09,.04,.03)*smoothstep(.045,.035,length(a+h*.8))+vec3(.03,.05,.10)*smoothstep(.16,.14,length(a+h*1.25))*.5; c+=f*vSun; }
  c*=uExp*(1.-uVig*smoothstep(.5,4.6,r2));
  { float m=max(c.r,max(c.g,c.b)), q=min(c.r,min(c.g,c.b)); c=mix(c,vec3(luma(c)),.10*smoothstep(.10,.9,m-q)); } // keep saturated paint inside the curve
  c=aces(c*1.35);
  c=pow(c,vec3(1./2.2)); // grade in display space
  float l=luma(c); 
  c=c*mix(uShadow,uHigh,smoothstep(.12,.72,l));
  float rd=smoothstep(.15,.45,c.r-max(c.g,c.b)); c.b=mix(c.b,min(c.b,c.g*1.08+.01),rd*.85); // paint red, not magenta
  float sat=uSat-(uGhost>0.?0.:.62)*smoothstep(.0,.05,c.b-c.r)*smoothstep(.42,.16,l)+uBlue*smoothstep(.16,.40,c.b-c.r)-.30*smoothstep(.0,.05,c.b-c.r)*smoothstep(.22,.10,c.b-c.r)-.12*rd; sat*=1.-.75*uCrash;
  c=mix(vec3(l),c,sat);
  c=c+uLift; c=mix(c,c*c*(3.-2.*c),clamp((uCon-1.)*3.,0.,1.));
  c=pow(max(c,0.),vec3(2.2)); // back to linear, then the one and only sRGB encode
  c=mix(c*12.92,1.055*pow(max(c,1e-5),vec3(1./2.4))-.055,step(.0031308,c));
  if(uDown>0.) c=mix(c,vec3(((dot(clamp(c,0.,1.),vec3(.2126,.7152,.0722))-.5)*1.12+.5)*.72),uDown); // rider down: grey picture (a CSS backdrop-filter over the canvas costs dropped frames)
  float g=hash(gl_FragCoord.xy+fract(uT*7.13)*vec2(311.,173.)), g2=hash(gl_FragCoord.yx+fract(uT*3.71)*vec2(97.,211.));
  c+=(g+g2-1.)*(.016*uGrain*(1.-l*.6)+1./255.);
  gl_FragColor=vec4(c,1.);
}`;

export async function create(ctx) {
  if (ctx.mobile) { LENS.BARREL = .085; LENS.SAMPLES = 10; } // a phone is wider: the same bend would spend half the pixels outside the picture. Small pixels hide the coarser blur
  const { renderer, scene, bikeScene, camera } = ctx, HF = THREE.HalfFloatType;
  const rt = (o = {}) => new THREE.WebGLRenderTarget(4, 4, { type: HF, depthBuffer: false, magFilter: THREE.LinearFilter, minFilter: THREE.LinearFilter, generateMipmaps: false, ...o });
  // 4x MSAA for both: nearly free on a tile GPU, and it keeps windows and signs crisp where an edge filter smears them
  const world = rt({ depthBuffer: true, samples: 4, depthTexture: new THREE.DepthTexture(4, 4, THREE.UnsignedIntType) });
  const bike = rt({ depthBuffer: true, samples: 4, resolveDepthBuffer: false });
  const comp = rt(), fx = rt(), fx2 = rt(), mips = [rt(), rt(), rt(), rt(), rt()];
  const quad = new THREE.Mesh(new THREE.BufferGeometry()), qs = new THREE.Scene(), qc = new THREE.Camera(); qs.matrixWorldAutoUpdate = false; quad.frustumCulled = false; qs.add(quad);
  quad.geometry.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3)); quad.geometry.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 2, 0, 0, 2], 2));
  const mat = (fs, uniforms, o = {}) => new THREE.ShaderMaterial({ vertexShader: VS, fragmentShader: fs, uniforms, depthTest: false, depthWrite: false, toneMapped: false, ...o });
  const v = value => ({ value }), res = v(new THREE.Vector2());
  // blue noise for the blur jitter: repeatedly high-pass a random field and re-rank it
  const NN = 64, nz = new Uint8Array(NN * NN); { let a = Float32Array.from({ length: NN * NN }, (_, i) => { const x = Math.sin(i * 12.9898 + 4.1) * 43758.5453; return x - Math.floor(x); }); const idx = Array.from(a, (_, i) => i);
    for (let it = 0; it < 7; it++) { const o = new Float32Array(NN * NN); for (let y = 0; y < NN; y++) for (let x = 0; x < NN; x++) { let s = 0, w = 0; for (let j = -2; j <= 2; j++) for (let i = -2; i <= 2; i++) { const g = Math.exp(-(i * i + j * j) / 2.2); s += g * a[((y + j) & 63) * NN + ((x + i) & 63)]; w += g; } o[y * NN + x] = a[y * NN + x] - s / w; } idx.sort((p, q) => o[p] - o[q]); idx.forEach((p, k) => { a[p] = k / (NN * NN); }); }
    a.forEach((q, i) => { nz[i] = q * 256; }); }
  const noise = new THREE.DataTexture(nz, NN, NN, THREE.RedFormat); noise.wrapS = noise.wrapT = THREE.RepeatWrapping; noise.needsUpdate = true;
  // lens dust
  const dc = document.createElement('canvas'); dc.width = 512; dc.height = 320; { const g = dc.getContext('2d'); g.fillStyle = '#000'; g.fillRect(0, 0, 512, 320); let s = 7; const R = () => (s = (s * 16807) % 2147483647) / 2147483647;
    for (let i = 0; i < 90; i++) { const x = R() * 512, y = R() * 320, r = 1 + R() * R() * R() * 26, a = .05 + R() * .25, q = g.createRadialGradient(x, y, r * .3, x, y, r); q.addColorStop(0, `rgba(255,255,255,${a})`); q.addColorStop(.8, `rgba(255,255,255,${a * .8})`); q.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = q; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); } }
  const dust = new THREE.CanvasTexture(dc);
  const mBlur = mat(BLUR_FS, { tWorld: v(world.texture), tBike: v(bike.texture), tNoise: v(noise), tFx: v(fx2.texture), uFx: v(1), uN: v(LENS.SAMPLES), tDepth: v(world.depthTexture), uReproj: v(new THREE.Matrix4()), uShut: v(0), uAsp: v(1), uMax: v(LENS.MAX_BLUR), uFrame: v(0), uCrash: v(0), uRes: res }, { defines: { N: LENS.SAMPLES } });
  const mFx = mat(FX_FS, { tWorld: v(world.texture), tNoise: v(noise), tDepth: v(world.depthTexture), uRes: res, uTan: v(new THREE.Vector2()), uUp: v(new THREE.Vector3()), uBase: v(new THREE.Vector3()), uFrame: v(0), uWet: v(0), uAo: v(1), uSsr: v(1), uV2W: v(new THREE.Matrix3()), uCam: v(new THREE.Vector3()) });
  const mFxB = mat(FXB_FS, { tSrc: v(fx.texture), uPx: v(new THREE.Vector2()), uUpS: v(new THREE.Vector2(0, 1)) });
  /* Never shade what cannot be seen. Two masks are drawn first at the near plane: the area the barrel lens throws away
     (about a fifth of the frame, both scenes) and, in the world, every pixel the opaque cockpit covers completely. */
  const maskM = new THREE.ShaderMaterial({ vertexShader: 'void main(){ gl_Position=vec4(position.xy,-.99999,1.); }', fragmentShader: 'void main(){ gl_FragColor=vec4(0.); }', colorWrite: false, side: THREE.DoubleSide, toneMapped: false, fog: false });
  const cockM = new THREE.ShaderMaterial({ vertexShader: 'void main(){ gl_Position=vec4(position.xy,-.99999,1.); }', fragmentShader: 'uniform sampler2D tBike; void main(){ if(texelFetch(tBike,ivec2(gl_FragCoord.xy),0).a<.999) discard; gl_FragColor=vec4(0.); }', uniforms: { tBike: v(bike.texture) }, colorWrite: false, side: THREE.DoubleSide, toneMapped: false, fog: false });
  const ringG = new THREE.BufferGeometry(), RN = 24, ringP = new Float32Array(4 * RN * 6 * 3); ringG.setAttribute('position', new THREE.BufferAttribute(ringP, 3));
  const early = (g, m, order) => { const o = new THREE.Mesh(g, m); o.frustumCulled = false; o.renderOrder = order; o.matrixAutoUpdate = false; o.name = 'mask'; return o; };
  scene.add(early(ringG, maskM, -1e6), early(quad.geometry, cockM, -1e6 + 1)); bikeScene.add(early(ringG, maskM, -1e6));
  function lensMask(asp) {
    let k = 0; const src = (x, y, o) => { const m = (1 + LENS.BARREL * (x * x + y * y)) / norm * 1.022; o[0] = clamp(x * m / asp, -1, 1); o[1] = clamp(y * m, -1, 1); }, a = [0, 0], b = [0, 0], put = (x, y) => { ringP[k++] = x; ringP[k++] = y; ringP[k++] = 0; };
    for (let e = 0; e < 4; e++) for (let i = 0; i < RN; i++) { const u0 = i / RN * 2 - 1, u1 = (i + 1) / RN * 2 - 1, sg = e & 1 ? 1 : -1; if (e < 2) { src(u0 * asp, sg, a); src(u1 * asp, sg, b); put(a[0], a[1]); put(b[0], b[1]); put(a[0], sg); put(b[0], b[1]); put(b[0], sg); put(a[0], sg); } else { src(sg * asp, u0, a); src(sg * asp, u1, b); put(a[0], a[1]); put(b[0], b[1]); put(sg, a[1]); put(b[0], b[1]); put(sg, b[1]); put(sg, a[1]); } }
    ringG.attributes.position.needsUpdate = true;
  }
  const mDown = mat(DOWN_FS, { tSrc: v(null), uPx: v(new THREE.Vector2()), uFirst: v(0) });
  const mUp = mat(UP_FS, { tSrc: v(null), uPx: v(new THREE.Vector2()), uW: v(1) }, { blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendEquation: THREE.AddEquation, transparent: true });
  const mFinal = mat(FINAL_FS, { tSrc: v(comp.texture), tBloom: v(mips[0].texture), tDust: v(dust), tDepth: v(world.depthTexture), tBike: v(bike.texture), uRes: res, uShake: v(new THREE.Vector2()), uSunUv: v(new THREE.Vector3()), uSunCol: v(new THREE.Color(1, .85, .6)), uShadow: v(new THREE.Vector3()), uHigh: v(new THREE.Vector3()),
    uAsp: v(1), uK: v(LENS.BARREL), uNorm: v(1), uExp: v(1), uSat: v(1), uCon: v(1), uLift: v(0), uBloom: v(0), uVig: v(0), uBlue: v(0), uT: v(0), uCrash: v(0), uDown: v(0), uGrain: v(1), uStreak: v(0), uAA: v(1), uGhost: v(0), uHalo: v(new THREE.Vector3(1, 1, 1)) }, { vertexShader: FINAL_VS });
  const pass = (m, target, clear = true) => { quad.material = m; renderer.autoClear = clear; renderer.setRenderTarget(target); renderer.render(qs, qc); };

  let G = GRADE.day, valid = false, exposure = 1, crash = 0, norm = 1, frame = 0;
  const vp = new THREE.Matrix4(), prev = new THREE.Matrix4(), inv = new THREE.Matrix4(), proj = new THREE.Matrix4(), projI = new THREE.Matrix4(), lastPos = new THREE.Vector3(), sv = new THREE.Vector4();

  function setSize(w, h, pr) {
    const W = Math.max(2, Math.floor(w * pr)), H = Math.max(2, Math.floor(h * pr)); if (W === res.value.x && H === res.value.y) return;
    res.value.set(W, H); world.setSize(W, H); bike.setSize(W, H); comp.setSize(W, H); fx.setSize(W >> 1, H >> 1); fx2.setSize(W >> 1, H >> 1);
    let a = W >> 1, b = H >> 1; for (const m of mips) { a = Math.max(2, a >> 1); b = Math.max(2, b >> 1); m.setSize(a, b); }
    const asp = W / H; norm = 1 + LENS.BARREL * (asp * asp + 1); mBlur.uniforms.uAsp.value = mFinal.uniforms.uAsp.value = asp; mFinal.uniforms.uNorm.value = norm; lensMask(asp); valid = false;
  }
  function setTheme(t) {
    G = GRADE[t] || GRADE.day; const f = mFinal.uniforms; f.uSat.value = G.sat; f.uCon.value = G.con; f.uLift.value = G.lift; f.uBloom.value = G.bloom; f.uVig.value = G.vig; f.uBlue.value = G.blue; f.uGrain.value = G.grain ?? 1; f.uStreak.value = G.streak ?? 0; f.uGhost.value = G.ghost ?? 0; f.uHalo.value.fromArray(G.halo ?? [1, 1, 1]); f.uShadow.value.fromArray(G.shadow); f.uHigh.value.fromArray(G.high);
  }
  /* First frame, behind the boot screen: draw everything once, culled and hidden things too, so that no shader, GPU pipeline,
     geometry or texture has to be set up while riding. Groups that hold lights stay as they are (the light count is part of the shaders). */
  let warm = false;
  function warmUp() {
    warm = true;
    for (const [t, sc] of [[bike, bikeScene], [world, scene]]) {
      const undo = [], lit = new Set(); sc.traverse(o => { if (o.isLight) for (let p = o; p; p = p.parent) lit.add(p); });
      sc.traverse(o => { if (lit.has(o) || o === sc) return; undo.push([o, o.visible, o.frustumCulled, o.count, o.castShadow]); o.visible = true; if (o.isMesh) o.castShadow = true; /* shadow shaders too: some things only start casting when they come close */ o.frustumCulled = false; if (o.isInstancedMesh && !o.count) o.count = 1;
        for (const m of [].concat(o.material || [])) for (const k in m) { const x = m[k]; if (x && x.isTexture && !x.isRenderTargetTexture && x.image) renderer.initTexture(x); } });
      renderer.setRenderTarget(t); renderer.render(sc, camera); renderer.render(sc, camera); // twice: the first shadow pass runs before the lights are known, which gives other shaders
      for (const [o, vis, cull, n, cast] of undo) { o.visible = vis; o.frustumCulled = cull; o.castShadow = cast; if (o.isInstancedMesh) o.count = n; }
    }
  }
  /* fallback: only the extras of this pass can go, and they fade over about a second. 3 everything, 2 no reflections, 1 also no
     contact shading, 0 also no edge filter. Steps down after two bad fps windows (main.js waits longer before it lowers the
     resolution). One step up is tried after a long clean stretch; if that fails the level is kept, so it cannot oscillate. */
  let bad = 0, level = 3, seen = 0, clean = -2, tried = 0, cap = 3, fixed = false, kS = 1, kA = 1, kE = 1; const up3 = new THREE.Vector3(), forced = new URLSearchParams(location.search).get('q'), auto = location.search.includes('auto');
  function apply() { mFx.uniforms.uSsr.value = kS; mFx.uniforms.uAo.value = kA; mBlur.uniforms.uFx.value = kS > 0 || kA > 0 ? 1 : 0; mFinal.uniforms.uAA.value = kE; }
  function setLevel(n) { level = n; kS = n > 2 ? 1 : 0; kA = n > 1 ? 1 : 0; kE = n > 0 ? 1 : 0; apply(); }
  if (forced !== null) setLevel(clamp(+forced, 0, 3));
  const toward = (a, b, d) => a < b ? Math.min(b, a + d) : Math.max(b, a - d);
  function tune(dt, state) {
    const d = Math.min(dt, .05); kS = toward(kS, level > 2 ? 1 : 0, d); kA = toward(kA, level > 1 ? 1 : 0, d); kE = toward(kE, level > 0 ? 1 : 0, d); apply();
    clean += dt; if (forced !== null || auto || fixed || dt <= 0 || clean < 0 || document.hidden || state.fps === seen) return; // fps changes once per window
    seen = state.fps;
    const top = state.hz || 60; bad = seen < top * .9 ? bad + 1 : 0; // hz: what the display gives, phones in low power mode stop at 30
    if (bad > 1 && level > 0) { bad = 0; if (tried) cap = level - 1; level--; clean = -1.2; tried = 0; } // let the fade finish before judging again
    else if (seen < top * .975) clean = 0;
    else if (clean > 25 && level < cap) { tried = 1; clean = 0; level++; }
    else if (tried && clean > 10) tried = 0;
  }
  function render(dt, state) {
    if (res.value.x === 0) { const s = renderer.getSize(new THREE.Vector2()); setSize(s.x, s.y, renderer.getPixelRatio()); }
    tune(dt, state);
    const b = mBlur.uniforms, f = mFinal.uniforms;
    // widen the lens for this frame only, restored below
    proj.copy(camera.projectionMatrix); projI.copy(camera.projectionMatrixInverse);
    camera.projectionMatrix.elements[0] /= norm; camera.projectionMatrix.elements[5] /= norm; camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
    vp.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    if (dt > 0) { // paused frames keep the last blur
      const jump = lastPos.distanceTo(camera.position) > state.speed * dt * 2 + 1.5;
      if (valid && !jump) { b.uReproj.value.multiplyMatrices(prev, inv.copy(vp).invert()); b.uShut.value = LENS.SHUTTER * (G.shut ?? 1) / dt; } else { b.uReproj.value.identity(); b.uShut.value = 0; }
      prev.copy(vp); lastPos.copy(camera.position); valid = true;
      exposure = damp(exposure, 1 + (G.tunnel ?? .7) * state.tunnel + (G.deck || 0) * (state.deck || 0) + (G.street?.[ctx.path.area(state.s)] || 0) * (1 - (state.tunnel || 0)), state.tunnel > .5 ? 2.6 : 3.4, dt);
      f.uDown.value = clamp(f.uDown.value + (state.phase === 'crash' ? dt : -dt) * 4, 0, 1);
      crash = Math.max(0, crash - dt / 1.8); frame = (frame + 1) % 64; b.uFrame.value = frame; f.uT.value = state.t % 100;
    }
    b.uCrash.value = f.uCrash.value = crash * crash; f.uExp.value = G.exp * exposure; f.uShake.value.set(Math.sin(state.t * 83), Math.cos(state.t * 71)).multiplyScalar(crash * crash * .006);
    const sd = ctx.modules.sky?.sunDir; f.uSunUv.value.z = 0;
    if (sd && state.theme === 'day') { sv.set(sd.x, sd.y, sd.z, 0).applyMatrix4(vp); if (sv.w > 0) { const x = sv.x / sv.w, y = sv.y / sv.w, e = Math.max(Math.abs(x), Math.abs(y)); f.uSunUv.value.set(x * .5 + .5, y * .5 + .5, clamp((1.25 - e) * 4, 0, 1)); } }

    const ac = renderer.autoClear; renderer.setClearColor(0x000000, 0); renderer.autoClear = true;
    if (!warm) warmUp();
    renderer.setRenderTarget(bike); renderer.render(bikeScene, camera); // cockpit first: the world skips every pixel it covers
    renderer.setRenderTarget(world); renderer.render(scene, camera);
    if (b.uFx.value) {
      const x = mFx.uniforms, e = camera.projectionMatrix.elements, w = camera.matrixWorldInverse; x.uTan.value.set(1 / e[0], 1 / e[5]); x.uFrame.value = frame; x.uWet.value = G.wet * (1 + .5 * (state.inTunnel || 0)); x.uBase.value.fromArray(G.base).multiplyScalar(1 - .8 * (state.inTunnel || 0));
      up3.set(0, 1, 0); if (ctx.path) { const h = ctx.path.heading(state.s + 12), gr = ctx.path.grade(state.s + 12); up3.set(-Math.sin(h) * gr, 1, Math.cos(h) * gr).normalize(); } x.uUp.value.copy(up3).transformDirection(w);
      x.uV2W.value.setFromMatrix4(camera.matrixWorld); x.uCam.value.set(camera.position.x % 512, 0, camera.position.z % 512);
      const u = x.uUp.value, l = Math.hypot(u.x, u.y) || 1; mFxB.uniforms.uUpS.value.set(u.x / l, u.y / l); mFxB.uniforms.uPx.value.set(1 / fx.width, 1 / fx.height);
      pass(mFx, fx); pass(mFxB, fx2); renderer.autoClear = true;
    }
    pass(mBlur, comp);
    let src = comp; const d = mDown.uniforms, up = mUp.uniforms;
    mips.forEach((m, i) => { d.tSrc.value = src.texture; d.uPx.value.set(1 / src.width, 1 / src.height); d.uFirst.value = i ? 0 : 1; pass(mDown, m); src = m; });
    for (let i = mips.length - 1; i > 0; i--) { up.tSrc.value = mips[i].texture; up.uPx.value.set(1 / mips[i].width, 1 / mips[i].height); up.uW.value = 1.15; pass(mUp, mips[i - 1], false); }
    pass(mFinal, null);
    renderer.autoClear = ac; camera.projectionMatrix.copy(proj); camera.projectionMatrixInverse.copy(projI);
  }
  setTheme(ctx.state.theme);
  return { render, setSize, setTheme, LENS, setLevel(n, lock = false, most = n) { setLevel(n); cap = most; fixed = lock; bad = tried = 0; clean = -2; }, get level() { return level; }, reset() { valid = false; exposure = 1; crash = 0; }, event(n) { if (n === 'crash') crash = 1; if (n === 'respawn') { valid = false; crash = Math.min(crash, .25); } if (n === 'start' || n === 'menu') { valid = false; crash = 0; mFinal.uniforms.uDown.value = 0; } } };
}
