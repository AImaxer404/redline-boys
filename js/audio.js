// All sound is synthesised: an inline-four with a race exhaust (AudioWorklet), pre-rendered exhaust bangs, noise beds, one-shots, tunnel reverb.
import { clamp, smooth } from './util.js';

/* ---------- engine voice (runs on the audio thread) ----------
   One engine cycle (two crank turns) is a wavetable, rebuilt about every 10 ms from its harmonics and crossfaded.
   Harmonic k sits at k*rpm/120 Hz: every 4th is a firing order (F, 2F, 3F..), k%4==2 are the half orders that growl, odd ones the cylinder
   imbalance. Each harmonic is weighted by a complex, frequency-fixed exhaust response, so formants stay put while the note climbs, and nothing
   is ever generated above the band: no aliasing. Saturation is applied to the table, so it can only add true harmonics. */
export const WORKLET = `
const RPM=[4500,6000,7500,9000,10500,12000], ON=[
[-20,-21,-13,0,-21,-18,-19,-8,-20,-19,-21,-14,-24,-20,-21,-18,-24,-24,-25,-22,-25,-25,-26,-23,-25,-25,-26,-25,-27,-26,-28,-27],
[-17,-18,-18,0,-21,-19,-22,-9,-22,-20,-24,-13,-25,-22,-26,-18,-26,-24,-27,-21,-26,-24,-28,-23,-28,-27,-29,-26,-30,-28,-30,-28],
[-15,-15,-17,0,-18,-18,-21,-9,-21,-20,-23,-12,-23,-21,-24,-15,-23,-23,-25,-19,-25,-24,-27,-22,-27,-25,-27,-24,-28,-27,-29,-27],
[-12,-12,-16,0,-14,-17,-18,-7,-18,-18,-20,-10,-18,-18,-20,-13,-19,-20,-21,-18,-22,-20,-23,-19,-23,-23,-25,-23,-26,-25,-27,-25],
[-13,-13,-16,0,-14,-17,-17,-8,-18,-18,-17,-6,-16,-17,-17,-13,-16,-18,-18,-16,-21,-20,-21,-20,-24,-23,-24,-22,-25,-25,-26,-25],
[-13,-13,-14,0,-14,-15,-16,-6,-17,-14,-15,-7,-13,-16,-15,-10,-14,-14,-16,-15,-19,-20,-20,-19,-20,-22,-23,-22,-25,-25,-26,-25]],
OFF=[-6,-9,-13,0,-16,-20,-20,-13,-22,-23,-23,-18,-23,-23,-22,-18,-23,-24,-24,-21,-24,-21,-23,-18,-24,-23,-26,-21,-28,-26,-29,-26];
const S01=x=>{ x=Math.min(1,Math.max(0,x)); return x*x*(3-2*x); };
class Engine extends AudioWorkletProcessor {
  static get parameterDescriptors(){ const k=(name,defaultValue,minValue,maxValue)=>({name,defaultValue,minValue,maxValue,automationRate:'k-rate'});
    return [k('rpm',1300,300,20000),k('load',0,0,1),k('cut',0,0,1),k('lim',0,0,1),k('growl',1,.5,2)]; }
  constructor(o){ super(); const p=(o&&o.processorOptions)||{}; this.r=(p.seed||1)>>>0; this.lite=!!p.lite; this.still=!!p.still; this.dead=0;
    const N=this.N=this.lite?1024:2048; this.hop=Math.max(1,Math.round((this.lite?1024:512)*sampleRate/48000/128))*128; this.pos=this.hop;
    this.re=new Float64Array(N); this.im=new Float64Array(N); this.cs=new Float64Array(N/2); this.sn=new Float64Array(N/2); this.rv=new Uint16Array(N);
    for(let i=0;i<N/2;i++){ this.cs[i]=Math.cos(2*Math.PI*i/N); this.sn[i]=Math.sin(2*Math.PI*i/N); } const b=Math.log2(N); for(let i=0;i<N;i++){ let x=i,y=0; for(let j=0;j<b;j++){ y=y<<1|x&1; x>>=1; } this.rv[i]=y; }
    this.A=[new Float32Array(N+1),new Float32Array(N+1)]; this.B=[new Float32Array(N+1),new Float32Array(N+1)];
    // each engine has its own imbalance: fixed phase and size per class of harmonic
    this.ph=this.rnd(); this.q=[0,1,2,3].map(()=>({a:.75+.5*this.rnd(),p:6.283*this.rnd()})); this.lv=new Float64Array(41); this.rpm=1300; this.load=0; this.gate=1; this.grow=1; this.surge=0; this.f=0; this.amp=1; this.ampT=1; this.jit=0; this.jitT=0; this.cyc=0;
    this.wob=0; this.wobT=0; this.flu=0; this.fluT=0; this.env=0; this.r1=0; this.r2=0; this.h1=0; this.h2=0; this.s1=0; this.s2=0; this.g1=0; this.g2=0; this.live=this.still?0:1; this.cy=[0,1,2,3].map(()=>.72+.56*this.rnd()); this.limT=0; this.limOn=0; this.dip=0; this.n1=0; this.n2=0; this.n3=0; this.first=1;
    this.port.onmessage=e=>{ if(e.data==='stop') this.dead=1; }; }
  rnd(){ let x=this.r|0; x^=x<<13; x^=x>>>17; x^=x<<5; this.r=x>>>0; return this.r/4294967296; }
  fft(){ const {re,im,cs,sn,rv,N}=this; for(let i=0;i<N;i++){ const j=rv[i]; if(j>i){ let t=re[i]; re[i]=re[j]; re[j]=t; t=im[i]; im[i]=im[j]; im[j]=t; } }
    for(let h=1,st=N/2;h<N;h<<=1,st>>=1) for(let j=0,w=0;j<h;j++,w+=st){ const c=cs[w],s=sn[w]; for(let a=j;a<N;a+=h<<1){ const d=a+h,x=re[d]*c-im[d]*s,y=re[d]*s+im[d]*c; re[d]=re[a]-x; im[d]=im[a]-y; re[a]+=x; im[a]+=y; } } }
  build(rpm,ld,gr){
    const {re,im,N}=this, f0=rpm/120, hi=Math.min(1.15,rpm/14000), g=gr-1, S=(a,b,x)=>{ x=Math.min(1,Math.max(0,(x-a)/(b-a))); return x*x*(3-2*x); };
    const T=this.A; this.A=this.B; this.B=T; re.fill(0); im.fill(0);
    const scr=S(.42,.86,hi)*S(.25,.85,ld), mid=S(.25,.5,hi)*(1-S(.68,.95,hi))*S(.3,.9,ld), idle=1-S(.10,.30,hi), sh=1-.22*g; // scream, midrange honk, idle lump, pipe size
    const on=S(.05,.35,ld), fu=S(.35,1,ld), fc=(360+290*on+430*fu+600*scr+200*mid-60*idle)*sh, n=2.8+1.1*on-1.9*fu-.35*scr-.9*idle*(1-fu), F0=1+.9*scr+.7*mid;
    // pipe and airbox resonances: frequency, Q, gain
    const P=[[125*sh,.9,1+1.05*idle+.6*g+.5*scr],[570*sh,1.5,2.5],[930*sh,2.2,1+1.5*mid+.5*scr],[1420*sh,2.0,1+3.6*scr+1.2*mid],[2750*sh,1.8,1+4.2*scr+.6*mid],[4100*sh,2.0,1+2.6*scr]];
    // weight of the half orders and the quarter orders against the firing orders
    const half=(.27+.13*ld+.12*mid+.22*idle+.62*g)*(1+.55*scr), quar=(.075+.05*(1-ld)+.06*mid+.10*idle+.55*Math.max(0,g))*(1+.5*scr), q=this.q;
    const LV=this.lv, hx0=Math.min(1,rpm/13000), tw=S(2200,4200,rpm); { let z=0; while(z<4&&rpm>RPM[z+1]) z++; const u=Math.min(1.25,Math.max(0,(rpm-RPM[z])/(RPM[z+1]-RPM[z]))), w=S(.02,.55,ld); for(let k=1;k<33;k++){ const c=k&3, on=ON[z][k-1]+(ON[z+1][k-1]-ON[z][k-1])*u; LV[k]=Math.pow(10,(OFF[k-1]+(on-OFF[k-1])*w+(c===2?1.5+7*g:c?7+9*Math.max(0,g):0)+1.5*(c===0&&k>4?fu:0))/20); } }
    const K=Math.min(N/2-2,this.lite?170:440,Math.floor(Math.min(8800,sampleRate*.42)/f0));
    for(let k=1;k<=K;k++){
      const f=k*f0, c=k&3; let m=(Math.pow(1+(f/fc)*(f/fc),-n/2)+(.03+.035*scr+.02*mid)/(1+(f/2900)*(f/2900)))/(1+(f/6200)*(f/6200)), a=-n*Math.atan(f/fc)*.8, x=1, y=0;
      for(let i=0;i<6;i++){ const w=f/P[i][0], u=1-w*w, v=w/P[i][1], G=P[i][2], d=u*u+v*v, hr=(u*u+v*v*G)/d, hq=(G-1)*u*v/d, t=x*hr-y*hq; y=x*hq+y*hr; x=t; } // peaking sections
      const e1=f*.00086*6.2832/sh, e2=f*.0035*6.2832/sh, er=1+.16*Math.cos(e1)-.13*Math.cos(e2), eq=-.16*Math.sin(e1)+.13*Math.sin(e2); { const t=x*er-y*eq; y=x*eq+y*er; x=t; } // reflections from collector and tail pipe
      m*=f*f/(f*f+38*38); if(c===2){ m*=half*q[2].a; a+=q[2].p; } else if(c){ m*=quar*q[c].a; a+=q[c].p+(c===3?k*.13:0); } else if(k===4) m*=F0;
      if(tw>0){ const h=Math.hypot(x,y)||1e-9, lv=(k<33?LV[k]:LV[29+c-(c?1:-3)]*Math.pow(10,-(k-32)*.03))*(.55+.45*Math.hypot(er,eq))*(1+(1.9-1.4*hx0)*Math.exp(-Math.pow(Math.log2(f/(700*sh))/.75,2))+.3*fu*hx0*Math.exp(-Math.pow(Math.log2(f/2600)/.5,2)))/(1+(f/6500)*(f/6500)); m=(Math.pow(m*h+1e-9,1-tw)*Math.pow(lv,tw))/h; }
      // the two channels hear the imbalance and the upper partials from slightly different places
      const co=Math.cos(a),si=Math.sin(a), lr=m*(x*co-y*si), li=m*(x*si+y*co), wd=this.lite?0:(c?.30:.0)+.22*f/(f+900), cw=Math.cos(wd),sw=Math.sin(wd);
      const Lr=lr*cw-li*sw, Li=lr*sw+li*cw, Rr=lr*cw+li*sw, Ri=li*cw-lr*sw;
      re[k]=Lr-Ri; im[k]=Li+Rr; re[N-k]=Lr+Ri; im[N-k]=Rr-Li;
    }
    this.fft(); let e=0; for(let i=0;i<N;i++) e+=re[i]*re[i]+im[i]*im[i];
    const dr=(.24+.40*ld+.55*scr+.25*Math.max(0,g))*(1-.6*tw)/Math.sqrt(e/(2*N)+1e-12), bi=.15+.12*ld, sh0=bi/Math.sqrt(1+bi*bi); let ml=0,mr=0,e2=0; const X=this.B[0],Y=this.B[1];
    for(let i=0;i<N;i++){ let s=re[i]*dr+bi; ml+=X[i]=s/Math.sqrt(1+s*s)-sh0; s=im[i]*dr+bi; mr+=Y[i]=s/Math.sqrt(1+s*s)-sh0; } ml/=N; mr/=N;
    for(let i=0;i<N;i++){ const l=X[i]-=ml, r=Y[i]-=mr; e2+=l*l+r*r; }
    const lev=(.047+.028*hi)*(1-ld)+(.22+.20*Math.min(1,hi))*Math.pow(ld,.8)+.05*idle, k=lev/Math.sqrt(e2/(2*N)+1e-12); for(let i=0;i<N;i++){ X[i]*=k; Y[i]*=k; } X[N]=X[0]; Y[N]=Y[0];
    if(this.first){ this.first=0; this.A[0].set(X); this.A[1].set(Y); }
  }
  process(_,out,P){
    if(this.dead) return false; const L=out[0][0], R=out[0][1]||L, sr=sampleRate, n=L.length, N=this.N, hop=this.hop, live=this.still?0:1;
    const tr=P.rpm[0], tl=P.load[0], tc=P.cut[0], lim=P.lim[0]>.5, dt=n/sr, ks=1-Math.exp(-1/(sr*.010)), kl=1-Math.exp(-1/(sr*.016)), kc=1-Math.exp(-1/(sr*.0016)), ksu=Math.exp(-1/(sr*.10)), kn=1-Math.exp(-2*Math.PI*1500/sr);
    this.grow=P.growl[0];
    // slow life: the note leans and breathes, more with load
    this.wob+=(this.wobT-this.wob)*dt*9; if(this.rnd()<dt*7) this.wobT=(this.rnd()*2-1); this.flu+=(this.fluT-this.flu)*dt*26; if(this.rnd()<dt*19) this.fluT=this.rnd()*2-1;
    const ld0=this.load, hi0=Math.min(1,this.rpm/14000), bend=1+live*(this.wob*(.0035+.010*Math.max(0,.25-hi0)*4)+this.flu*.0024), breathe=1+live*(this.wob*.05+this.flu*.055*(.5+.5*ld0));
    // limiter: the ignition stutters, a little unevenly
    if(lim){ this.limT-=dt; if(this.limT<=0){ this.limOn^=1; this.limT=this.limOn?.020+.010*this.rnd():.030+.016*this.rnd(); } } else this.limOn=0;
    const gt=(1-.965*tc)*(this.limOn?.10:1), off=Math.max(0,1-ld0*3.2), idle=Math.max(0,1-hi0*4.5), rough=live*(.030+.03*ld0+.26*idle+.34*off*Math.min(1,hi0*3)), jr=live*(.0006+.006*idle+.0022*off), dipT=this.limOn?.035:0,
      hx=Math.min(1,this.rpm/14000), fr=(1250+2300*hx)/Math.max(.8,this.grow), wr=Math.min(1.2,2*Math.sin(Math.PI*fr/sr)), wl=2*Math.sin(Math.PI*(560+260*hx)/sr), ed=Math.exp(-this.rpm/30/sr*3.1), ra0=live*(.10+.34*hx)*Math.pow(ld0,1.3)*.78, lowx=S01((this.rpm-3200)/1600), bs=(this.lite?.03:.085)*live*(.18*(1-ld0)+ld0)*(1+.35*Math.max(0,1-hx*1.6)), kh=1-Math.exp(-6.2832*4600/sr), gw=live*(.006+.010*hx)*(1-.45*ld0)*Math.min(1,hx*3);
    for(let i=0;i<n;i++){
      if(this.pos>=hop){ this.pos=0; this.build(Math.max(500,this.rpm),Math.min(1,Math.max(0,this.load*(1+live*(this.rnd()-.55)*.08))),this.grow*(1+live*(this.rnd()-.5)*.02)); }
      const x=this.pos++/hop, A=this.A, B=this.B;
      this.rpm+=(tr-this.rpm)*ks; this.load+=(tl-this.load)*kl; this.dip+=(dipT-this.dip)*ks; if(gt>this.gate+.6&&this.surge<.05) this.surge=.55*this.load; this.gate+=(gt-this.gate)*kc; this.surge*=ksu;
      const inc=this.rpm*bend*(1-this.dip)/120/sr; this.ph+=inc; if(this.ph>=1) this.ph-=1;
      const c=(this.ph*4)|0; if(c!==this.f){ this.f=c; let a=1+(this.rnd()*2-1)*rough; if(off>.4&&hi0>.25&&live){ const u=this.rnd(); if(u<.16) a*=.35; else if(u>.92) a*=1.7; } this.ampT=a; this.env=a*(live?this.cy[c]*(.7+.6*this.rnd()):1); this.jitT=(this.rnd()*2-1)*jr; }
      const gl=Math.min(.5,inc*22); this.amp+=(this.ampT-this.amp)*gl; this.jit+=(this.jitT-this.jit)*gl;
      let p=this.ph+this.jit; if(p<0)p+=1; else if(p>=1)p-=1; p*=N; const j=p|0, t=p-j;
      const la=A[0][j]+(A[0][j+1]-A[0][j])*t, lb=B[0][j]+(B[0][j+1]-B[0][j])*t, gn=this.gate*this.amp*breathe*(1+this.surge); let l=(la+(lb-la)*x)*gn;
      this.n1+=((this.rnd()*2-1)-this.n1)*kn; this.n2+=(this.n1-this.n2)*kn; const tb=live*this.n2*(Math.abs(l)*(.14+.26*this.load)+.004*this.gate*this.load); // gas rush, only ever riding on the pulses
      // rasp: every firing tears a burst of noise through the pipe; gears whine underneath
      this.env*=ed; const nz=(this.rnd()*2-1)*this.env; this.r1+=wr*this.r2; this.r2+=wr*(nz-this.r1-.95*this.r2); this.s1+=wl*this.s2; this.s2+=wl*(nz-this.s1-.8*this.s2);
      const w=this.rpm/60/sr; this.g1+=w*9.7; if(this.g1>=1) this.g1-=1; this.g2+=w*14.3; if(this.g2>=1) this.g2-=1;
      this.h1+=kh*(this.r2-this.h1); this.h2+=kh*(this.h1-this.h2);
      const th=6.283185*this.ph, sub=(Math.sin(th)*lowx+Math.sin(2*th)*(1-.55*lowx))*bs*this.gate*(1+this.surge);
      const ex=sub+(this.h2*1.5+this.s2*.9)*ra0*this.gate*(1+this.surge)+(Math.sin(6.2832*this.g1)+.5*Math.sin(6.2832*this.g2))*gw*(1+this.flu*.5);
      if(R===L){ L[i]=l+tb+ex; continue; }
      const ra=A[1][j]+(A[1][j+1]-A[1][j])*t, rb=B[1][j]+(B[1][j+1]-B[1][j])*t; L[i]=l+tb+ex; R[i]=(ra+(rb-ra)*x)*gn+tb+sub+(ex-sub)*.86;
    }
    return true;
  }
}
registerProcessor('i4-engine',Engine);`;

/* one exhaust bang: a pressure thump, the pipe ringing, and a very short crack. size 1 = gunshot, 0 = small pop */
function bangBuffer(ac, size, r) {
  const sr = ac.sampleRate, n = sr * (.16 + .34 * size) | 0, b = ac.createBuffer(2, n, sr), f1 = 150 + r() * 40 - 50 * size + 70 * (1 - size), f2 = 52 + 40 * (1 - size), k = .9 + r() * .25, a1 = 6.283 * r(), at = .0006;
  for (let ch = 0; ch < 2; ch++) {
    const d = b.getChannelData(ch), w = 1 + ch * .012; let ph = 0, l1 = 0, l2 = 0, m1 = 0, m2 = 0, hp = 0; const c1 = 1 - Math.exp(-6.283 * 3000 / sr), c2 = 1 - Math.exp(-6.283 * 700 / sr); let pk = 0;
    for (let i = 0; i < n; i++) {
      const t = i / sr, e = x => Math.exp(-t / x), z = Math.random() * 2 - 1; l1 += (z - l1) * c1; l2 += (l1 - l2) * c1; m1 += (z - m1) * c2; m2 += (m1 - m2) * c2; ph += 6.283 * (f2 + (f1 - f2) * e(.03)) / sr;
      let s = 1.25 * Math.sin(ph + .4) * e(.028 + .055 * size) + .62 * Math.sin(6.283 * 590 * k * w * t + a1) * e(.012 + .012 * size) + .5 * Math.sin(6.283 * 1210 * k * t) * e(.008 + .005 * size) + .3 * Math.sin(6.283 * 2150 * k * w * t) * e(.004) + 1.9 * l2 * e(.0045 + .003 * size) + 3.2 * size * m2 * e(.05);
      s = Math.tanh(s * 1.5) * Math.min(1, t / at) * Math.min(1, (n - i) / (sr * .02)); hp += (s - hp) * 6.283 * 25 / sr; d[i] = s - hp; pk = Math.max(pk, Math.abs(d[i]));
    } for (let i = 0; i < n; i++) d[i] /= pk;
  } return b;
}

/* ================================================================== */
// Works on a live AudioContext or an OfflineAudioContext (used for testing).
const LOUD = 1.62; // master drive into the soft ceiling
const RIVAL = 1.7; // how loud a rival is right beside you
export class Sound {
  constructor(ac) {
    this.ac = ac; const G = (v, to) => { const g = ac.createGain(); g.gain.value = v; if (to) g.connect(to); return g; }, F = (type, f, q, to) => { const b = ac.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q; if (to) b.connect(to); return b; };
    this.G = G; this.F = F;
    /* master: gentle compressor -> ceiling that is straight up to 60% and only then bends */
    const curve = (fn, n = 2049) => { const c = new Float32Array(n); for (let i = 0; i < n; i++) c[i] = fn(i / (n - 1) * 2 - 1); return c; };
    this.out = G(0, ac.destination);
    const lim = ac.createWaveShaper(); lim.curve = curve(x => { const a = Math.abs(x) * 1.6, y = a < .58 ? a : .58 + .29 * Math.tanh((a - .58) / .29); return Math.sign(x) * y; }, 4097); lim.connect(this.out);
    const comp = ac.createDynamicsCompressor(); comp.threshold.value = -9; comp.knee.value = 8; comp.ratio.value = 4; comp.attack.value = .012; comp.release.value = .14;
    const post = G(LOUD / 1.6, lim); lim.oversample = '2x'; comp.connect(post); this.bus = G(1, comp); this.ui = G(.55, comp);
    this.duck = G(1, this.bus); // everything on the road goes through here
    /* tunnel */
    // tunnel: slaps bouncing wall to wall every ~27 ms, a dense dark tail and a few standing waves that ring with the exhaust
    const ir = ac.createBuffer(2, ac.sampleRate * 2.4 | 0, ac.sampleRate);
    for (let ch = 0; ch < 2; ch++) { const d = ir.getChannelData(ch), n = d.length, sr = ac.sampleRate; let lp = 0, l2 = 0; for (let i = 0; i < n; i++) { const t = i / sr, c = .42 * Math.exp(-t * 2.2) + .07; lp += ((Math.random() * 2 - 1) - lp) * c; l2 += (lp - l2) * Math.min(1, c * 1.6); d[i] = l2 * Math.exp(-t * 2.7) * Math.min(1, t / .02) * .5; }
      for (const [f, a] of [[118, .010], [187, .010], [296, .008], [412, .007], [590, .006]]) { const w = 6.2832 * f * (1 + ch * .013) / sr; for (let i = 0; i < n; i++) d[i] += a * Math.sin(w * i) * Math.exp(-i / sr * 3.2) * Math.min(1, i / sr / .03); }
      for (let e = 0; e < 16; e++) { const t = .009 + e * .0272 * (1 + ch * .05) + (e % 3) * .0031, a = .95 * Math.pow(.80, e) * ((e + ch) % 2 ? .75 : 1) * (e % 4 === 2 ? -1 : 1), k = t * sr | 0, w = 3 + e * 1.3; for (let j = 0; j < w * 8; j++) d[k + j] += a * Math.exp(-j / w) * (4 / (w + 1)); } }
    const conv = ac.createConvolver(); conv.normalize = true; conv.buffer = ir; conv.connect(this.duck); this.rev = G(0, conv);
    /* open air: the street answers back. three slaps off the fronts, darker each time */
    this.echo = G(1); this.echoOut = G(0, this.duck); const eh = F('highpass', 170, .5); this.echo.connect(eh);
    for (const [t, a, p, f] of [[.083, .62, -.75, 2300], [.137, .5, .8, 1700], [.241, .36, -.3, 1050], [.390, .24, .4, 700]]) { const d = ac.createDelay(.6), l = F('lowpass', f, .4), g = G(a, l), pn = ac.createStereoPanner?.(); d.delayTime.value = t; eh.connect(d); d.connect(g); if (pn) { pn.pan.value = p; l.connect(pn); pn.connect(this.echoOut); } else l.connect(this.echoOut); }
    /* noise */
    const nb = this.noise = ac.createBuffer(2, ac.sampleRate * 3 | 0, ac.sampleRate); for (let ch = 0; ch < 2; ch++) { const d = nb.getChannelData(ch); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; }
    const bed = rate => { const s = ac.createBufferSource(); s.buffer = nb; s.loop = true; s.playbackRate.value = rate; s.start(0, Math.random() * 2); return s; };
    // wind: rumble in the helmet/mic, broadband rush, hiss. a very slow noise gives gusts
    const w1 = bed(.61), w2 = bed(1), w3 = bed(.83);
    const mic = ac.createWaveShaper(); mic.curve = curve(x => Math.tanh(2.4 * x) / 1.35); this.gust = G(1, this.duck); mic.connect(this.gust);
    this.wLow = G(0, mic); this.wMid = G(0, mic); this.wHi = G(0, this.gust);
    this.fLow = F('lowpass', 120, .5, this.wLow); w1.connect(this.fLow); this.fMid = F('bandpass', 420, .45, this.wMid); w2.connect(this.fMid); this.fHi = F('highpass', 2600, .3, this.wHi); w3.connect(this.fHi);
    const slow = bed(.0021), slowLP = F('lowpass', 7, .4), gd = G(.55, this.gust.gain); slow.connect(slowLP); slowLP.connect(gd);
    // tyres / road texture
    const rd = bed(.47); this.road = G(0, this.duck); this.fRoad = F('bandpass', 180, .7, this.road); rd.connect(this.fRoad); this.road.connect(this.rev);
    // scrape loop is one-shot noise; engines come once the worklet is ready
    this.eng = G(0, this.duck); this.eng.connect(this.rev); this.eng.connect(this.echo);
    this.bangs = [[], []]; for (let i = 0; i < 5; i++) { this.bangs[0].push(bangBuffer(ac, .05 + i * .06, Math.random)); this.bangs[1].push(bangBuffer(ac, .7 + i * .075, Math.random)); }
    this.seen = new WeakMap(); this.rv = []; this.last = {}; this.t = 0; this.crashed = 0; this.master = 0; this.cutEnd = 0; this.lead = 0; this.lastRpm = 0; this.limPop = 0;
  }
  /* each bike's own voice: pitch scales the firing rate; growl makes the pipes bigger (lower formants) and brings up the uneven orders */
  setVoice(v) { this.voice = v; this.set(this.growl, clamp(v.growl || 1, .8, 1.5), .05); this.engK = 1; }
  async load() {
    const ac = this.ac;
    try {
      const url = URL.createObjectURL(new Blob([WORKLET], { type: 'application/javascript' })); await ac.audioWorklet.addModule(url); URL.revokeObjectURL(url);
      const mk = o => new AudioWorkletNode(ac, 'i4-engine', { numberOfInputs: 0, outputChannelCount: [2], processorOptions: o });
      const e = this.node = mk({ seed: 7331 }), p = k => e.parameters.get(k); this.rpm = p('rpm'); this.load_ = p('load'); this.cut = p('cut'); this.lim = p('lim'); this.growl = p('growl'); if (this.voice) this.growl.value = clamp(this.voice.growl || 1, .8, 1.5); e.connect(this.eng);
      for (let i = 0; i < 3; i++) { const o = this.rival(mk({ seed: 91 + i * 777, lite: 1 }), i); o.growl = o.n.parameters.get('growl'); o.growl.value = o.growl0 = [1.2, .92, 1.08][i]; }
    } catch (err) { this.fallback(); }
  }
  /* a rival's exhaust reaches you twice, straight and off the road. the gap between the two changes as they go by, and that sweeps */
  rival(n, i) {
    const ac = this.ac, pan = ac.createStereoPanner ? ac.createStereoPanner() : this.G(1), g = this.G(0, pan), lp = this.F('lowpass', 4000, .4), low = this.F('lowshelf', 210, .7, g), dl = ac.createDelay(.02), far = this.G(0, this.echo); low.gain.value = 3;
    pan.connect(this.duck); pan.connect(this.rev); pan.connect(far); n.connect(lp); lp.connect(low); lp.connect(dl); dl.connect(this.G(.62, low));
    this.rv[i] = { rpm: n.parameters.get('rpm'), load: n.parameters.get('load'), cut: n.parameters.get('cut'), g: g.gain, pan: pan.pan, lp: lp.frequency, dl: dl.delayTime, far: far.gain, in: lp, n, pitch: [.95, 1.07, 1.01][i], pitch0: [.95, 1.07, 1.01][i], r: null, want: null, sw: 0, held: 0, used: false, voice: null, gear: 0, ds: 0, hot: 0, next: 0 }; return this.rv[i];
  }
  /* three voices for up to five riders. alone, voice i belongs to rider i for ever; among friends the nearest three are heard.
     a voice changes hands in silence: fade out, swap, let pitch and filters settle, fade in */
  voices(rs, st, dt) {
    const rv = this.rv, far = r => Math.abs(r.s - st.s) + Math.abs(r.x - st.x); let shared = rs.length > rv.length; for (let i = 0; i < rs.length; i++) if (rs[i].player) shared = true;
    if (!shared) for (let i = 0; i < rv.length; i++) rv[i].want = rs[i] || null;
    else {
      for (let i = 0; i < rv.length; i++) { const o = rv[i]; o.held += dt; if (o.want && rs.indexOf(o.want) < 0) o.want = null; }
      for (let n = 0; n < rv.length; n++) {
        let c = null, cd = 1e9; for (let j = 0; j < rs.length; j++) { const r = rs[j]; let has = false; for (let i = 0; i < rv.length; i++) if (rv[i].want === r) has = true; const d = far(r); if (!has && d < cd) { c = r; cd = d; } } if (!c) break; // nearest rider without a voice
        let o = null, od = -1; for (let i = 0; i < rv.length; i++) { const q = rv[i], d = q.want ? far(q.want) : 1e9; if (d > od) { o = q; od = d; } } // free voice, or the one furthest away
        if (o.want && (o.held < .7 || o.sw > 0 || cd > od * .8 - 3)) break; o.want = c; o.held = 0;
      }
    }
    for (let i = 0; i < rv.length; i++) {
      const o = rv[i]; if (o.sw > 0) o.sw -= dt; if (o.r === o.want) { o.out = false; continue; }
      if (o.r) { if (!o.out) { o.out = true; o.sw = .11; } if (o.sw > 0) continue; } // fading out
      o.out = false; o.r = o.want; o.sw = o.used ? .09 : 0; if (!o.r) continue; if (o.used) { o.ds = 0; o.hot = 0; o.gear = 9; o.next = this.t + .3; } o.used = true;
    }
  }
  fallback() { // no worklet: detuned wavetable stack through a waveshaper and formants
    const ac = this.ac, N = 40, re = new Float32Array(N), im = new Float32Array(N); for (let i = 1; i < N; i++) im[i] = (i % 4 === 0 ? 1 : i % 2 === 0 ? .32 : .16) / Math.pow(i, .62) * (i % 3 ? 1 : -1);
    const wave = ac.createPeriodicWave(re, im), sh = ac.createWaveShaper(); const c = new Float32Array(1025); for (let i = 0; i < 1025; i++) c[i] = Math.tanh((i / 512 - 1) * 2.2) * .5; sh.curve = c; this.osc = [];
    const lp = this.fbLP = this.F('lowpass', 1800, .7, this.eng); const ct = this.fbCut = this.G(1); sh.connect(ct); ct.connect(this.F('peaking', 590, 1.6, lp)); const pk = this.F('bandpass', 1500, .8, lp); ct.connect(pk); this.fbPk = pk;
    for (const dt of [-7, 0, 6]) { const o = ac.createOscillator(); o.setPeriodicWave(wave); o.detune.value = dt; const g = this.G(.32, sh); o.connect(g); o.start(); this.osc.push(o.frequency); }
    
  }
  set(p, v, tc = .03) { if (p && Number.isFinite(v)) p.setTargetAtTime(v, this.ac.currentTime, tc); }

  /* ---------- one-shots ---------- */
  burst({ f = 1000, f2 = f, q = 1, a = .3, at = .003, d = .2, pan = 0, pan2 = pan, delay = 0, type = 'bandpass', to = this.duck, rate = 1, rev = 0 }) {
    const ac = this.ac, t = ac.currentTime + delay, s = ac.createBufferSource(); s.buffer = this.noise; s.loop = true; s.playbackRate.value = rate; const b = this.F(type, f, q), g = this.G(0), p = ac.createStereoPanner?.();
    b.frequency.setValueAtTime(f, t); b.frequency.exponentialRampToValueAtTime(Math.max(20, f2), t + at + d); g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(a, t + at); g.gain.setTargetAtTime(0, t + at, d / 3.2);
    s.connect(b); b.connect(g); if (p) { p.pan.setValueAtTime(clamp(pan, -1, 1), t); p.pan.linearRampToValueAtTime(clamp(pan2, -1, 1), t + at + d); g.connect(p); p.connect(to); if (rev) p.connect(this.rev); } else g.connect(to);
    s.start(t, Math.random() * 2.5); s.stop(t + at + d * 2.2);
  }
  tonal({ f = 440, f2 = f, a = .2, at = .004, hold = .05, d = .1, type = 'triangle', delay = 0, lp = 6000, to = this.ui, pan = 0 }) {
    const ac = this.ac, t = ac.currentTime + delay, o = ac.createOscillator(), g = this.G(0), l = this.F('lowpass', lp, .5); o.type = type; o.frequency.setValueAtTime(f, t); if (f2 !== f) o.frequency.exponentialRampToValueAtTime(f2, t + at + hold + d);
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(a, t + at); g.gain.setValueAtTime(a, t + at + hold); g.gain.setTargetAtTime(0, t + at + hold, d / 3); o.connect(l); l.connect(g);
    const p = pan && ac.createStereoPanner?.(); if (p) { p.pan.value = clamp(pan, -1, 1); g.connect(p); p.connect(to); } else g.connect(to); o.start(t); o.stop(t + at + hold + d * 2.2);
  }
  ignCut(len) { this.cutEnd = this.t + len + .02; const c = this.cut || this.fbCut?.gain; if (!c) return; const t = this.ac.currentTime, on = this.cut ? 1 : .05, off = this.cut ? 0 : 1; c.cancelScheduledValues(t); c.setValueAtTime(on, t); c.setValueAtTime(off, t + len); }
  whoosh(side, rel, near, big) { // a vehicle sliding past: air slap, pitch falls as it goes by
    const k = clamp(rel / 45, .15, 1.3), d = clamp(14 / Math.max(rel, 8), .16, .7), a = clamp(near * (.18 + .5 * k), 0, .75), at = d * .42;
    this.burst({ f: 900 + 900 * k, f2: 260 + 120 * k, q: .7, a, at, d, pan: side * .45, pan2: side * .95, rev: 1 }); this.burst({ f: 190, f2: 85, q: .6, a: a * (big ? 1.5 : .9), at, d: d * 1.3, pan: side * .5, pan2: side * .9, type: 'lowpass' });
    this.tonal({ f: (big ? 74 : 128) * (1 + k * .16), f2: (big ? 74 : 128) * (1 - k * .15), a: a * .22, at, hold: d * .2, d, type: 'sawtooth', lp: 620, to: this.duck, pan: side * .7 }); // its engine/tyres
  }
  bang(a = .6, delay = 0, size = a > .5 ? 1 : 0, to = null) { // pre-rendered, so it starts on the exact sample
    const ac = this.ac, r = Math.random, t = ac.currentTime + delay, bk = this.bangs[size], s = ac.createBufferSource(), g = this.G(a * 1.3), p = ac.createStereoPanner?.();
    s.buffer = bk[(this.bi = (this.bi || 0) + 1 + (r() * 2 | 0)) % bk.length]; s.playbackRate.value = (.86 + r() * .3) / Math.pow(this.voice?.growl || 1, .35); s.connect(g); if (to) { g.connect(to); s.start(t); return; }
    if (p) { p.pan.value = r() * .36 - .18; g.connect(p); p.connect(this.duck); p.connect(this.rev); p.connect(this.echo); } else { g.connect(this.duck); g.connect(this.rev); } s.start(t);
  }
  thump(a, delay = 0, f = 135, f2 = 44, d = .20) { this.tonal({ f, f2, a, at: .003, hold: .02, d, type: 'sine', delay, lp: 900, to: this.duck }); } // a clean hit in the chest
  clunk(a) { // the shift drum and dogs: a dull knock with a short metal edge
    this.burst({ f: 210, f2: 90, q: .9, a: a * .9, at: .001, d: .05, type: 'lowpass' }); this.burst({ f: 2300, f2: 1500, q: 2.2, a: a * .42, at: .001, d: .022, delay: .004 });
    this.tonal({ f: 880, f2: 640, a: a * .10, at: .001, hold: .004, d: .035, type: 'square', lp: 3800, to: this.duck }); this.tonal({ f: 1730, a: a * .06, at: .001, hold: .002, d: .05, delay: .009, to: this.duck });
  }
  crackle(power, len) { // irregular burst train as unburnt fuel lights in the pipe, dying away
    let t = .05; while (t < len) { const k = 1 - t / len, big = Math.random() < .30; this.bang(power * (.45 + .55 * k) * (big ? .85 + Math.random() * .3 : .28 + Math.random() * .3), t, big ? 1 : 0); let u = t; while (Math.random() < .42) { u += .014 + Math.random() * .022; this.bang(power * (.2 + .25 * Math.random()) * (.4 + .6 * k), u, 0); } t = u + .04 + Math.random() * (.07 + .16 * (1 - k)); }
    this.nextCrackle = this.t + len * .8;
  }
  horn(side) { for (const f of [392, 494]) this.tonal({ f: f * 1.13, f2: f * .88, a: .085, at: .03, hold: .32, d: .35, type: 'sawtooth', lp: 2300, to: this.duck, pan: side * .8 }); }
  metal(a, d, n = 5) { for (let i = 0; i < n; i++) this.tonal({ f: 420 * (1 + i * .83) * (.9 + Math.random() * .25), a: a / (1 + i * .5), at: .002, hold: .01, d: d * (.5 + Math.random() * .7), type: 'square', lp: 5200, to: this.duck, pan: Math.random() * .8 - .4 }); }

  /* ---------- game events ---------- */
  event(n, d, st) {
    switch (n) {
      case 'count': this.tonal({ f: 660, a: .3, hold: .11, d: .09, type: 'square', lp: 2100 }); break;
      case 'go': if (st.t > .1) { this.tonal({ f: 1320, a: .32, hold: .42, d: .25, type: 'square', lp: 3600 }); } this.thump(.7, .01, 120, 38, .42); this.crashed = 0; break;
      case 'shiftUp': if (st.phase === 'ride') { const hard = st.throttle > .5, k = clamp(st.rpm / 13000, .5, 1.1); this.clunk(hard ? .6 : .4); this.ignCut(hard ? .062 : .042); this.lead = .26; this.jerkT = hard ? -.062 : 9;
          if (hard) { this.bang(1.35 * k, .050, 1); this.thump(.62 * k, .050); if (Math.random() < .75) this.bang(.5 * k, .088 + Math.random() * .03, 0); if (Math.random() < .4) this.bang(.34, .135 + Math.random() * .04, 0); } else this.bang(.42, .040, 0); } break;
      case 'shiftDown': this.blip = .22; if (st.phase === 'ride') { this.clunk(.5); this.thump(.34, .02, 110, 50, .13); for (let i = 0, n = 3 + (Math.random() * 4 | 0), t = .12; i < n; i++, t += .03 + Math.random() * .065) { const big = Math.random() < .38; this.bang(big ? .85 : .34 + Math.random() * .28, t, big ? 1 : 0); } } break;
      case 'nearMiss': { const s = d?.side || 1, big = /truck|bus|semi|lorry/i.test(d?.kind || ''); this.whoosh(s, 48, 1.15, big); this.tonal({ f: 1180, f2: 1560, a: .07, hold: .02, d: .07 }); if (Math.random() < .28) this.horn(s); break; }
      case 'wheelie': this.burst({ f: 900, f2: 380, q: .8, a: .2, d: .12 }); this.burst({ f: 90, q: .7, a: .35, d: .1, type: 'lowpass' }); break;
      case 'scrape': { const a = clamp(.22 + (d?.hit || 2) * .05, .2, .75), s = (d?.side || 1) * .7; if (this.t - (this.lastScrape || -9) < .12) break; this.lastScrape = this.t; this.burst({ f: 3100, f2: 1700, q: 1.8, a, d: .34, pan: s, rev: 1 }); this.burst({ f: 640, q: 2.5, a: a * .7, d: .22, pan: s }); this.metal(a * .12, .2, 3); break; }
      case 'bump': this.burst({ f: 150, f2: 70, q: .8, a: .7, d: .13, type: 'lowpass' }); this.burst({ f: 1300, q: 1, a: .22, d: .07 }); this.metal(.05, .1, 2); break;
      case 'crash': this.crashed = 1; this.burst({ f: 420, f2: 60, q: .5, a: 1, d: .5, type: 'lowpass', rev: 1 }); this.burst({ f: 2300, f2: 900, q: .6, a: .7, d: .28, rev: 1 }); this.metal(.2, .5, 6);
        for (let i = 0; i < 6; i++) { const t = .22 + i * .19 + Math.random() * .1, p = Math.random() - .5; this.burst({ f: 1900 - i * 170, f2: 900, q: 1.4, a: .42 / (1 + i * .35), d: .16, delay: t, pan: p }); this.burst({ f: 170, q: .7, a: .5 / (1 + i * .4), d: .08, delay: t, type: 'lowpass', pan: p }); } this.burst({ f: 3200, f2: 1300, q: 1.6, a: .3, at: .1, d: 1.2, delay: .15 }); break;
      case 'respawn': this.crashed = 0; this.tonal({ f: 520, f2: 780, a: .1, hold: .04, d: .1 }); break;
      case 'overtake': this.tonal({ f: 784, a: .1, hold: .04, d: .08 }); this.tonal({ f: 1175, a: .11, hold: .06, d: .14, delay: .075 }); break;
      case 'overtaken': this.tonal({ f: 523, f2: 392, a: .09, hold: .06, d: .14 }); break;
      case 'comboLost': this.tonal({ f: 330, f2: 247, a: .06, hold: .04, d: .1 }); break;
      case 'finish': { const win = (d?.position || 4) === 1, ch = win ? [261.6, 329.6, 392, 523.3] : [220, 261.6, 329.6, 440];
        ch.forEach((f, i) => { for (const k of [.997, 1.004]) { this.tonal({ f: f * k, a: .05, at: .012, hold: .1, d: .1, type: 'sawtooth', lp: 2600, delay: i * .1 }); this.tonal({ f: f * k * (win ? 1.5 : 1), a: .05, at: .02, hold: .7, d: 1.1, type: 'sawtooth', lp: 2300, delay: .44 }); } }); this.burst({ f: 5200, q: .5, a: .12, d: 1, delay: .44, to: this.ui, type: 'highpass' }); break; }
      case 'ui': this.tonal({ f: 1650, a: .06, at: .001, hold: .008, d: .025, lp: 5000 }); this.burst({ f: 3600, q: 2, a: .05, at: .001, d: .012, to: this.ui }); break;
      case 'start': case 'menu': this.crashed = 0; break;
    }
  }

  /* ---------- per frame ---------- */
  update(dt, st, M) {
    if (!(dt > 0)) dt = 0; this.t += dt; const v = clamp(st.speed || 0, 0, 120), n = v / 80, set = (p, x, tc) => this.set(p, x, tc);
    const open = st.zone === 'trench' ? .10 : st.zone === 'city' ? .035 : .015, tun = st.tunnel || 0;
    set(this.rev.gain, open + tun * 1.15, .05); set(this.echoOut.gain, (st.zone === 'city' ? .085 : st.zone === 'trench' ? .07 : .03) * (1 - tun), .2);
    /* shut the throttle at high revs: crackle on the overrun */
    const thr = st.throttle; this.hot = Math.max(thr, (this.hot || 0) - dt * 2.2); // recent throttle
    const revving = st.phase === 'ride' || st.phase === 'countdown';
    if (revving && !this.crashed && thr < .3 && this.hot > .5 && st.rpm > 4600 && this.t > (this.nextCrackle || 0)) { const e = clamp((st.rpm - 4000) / 8000, .2, 1); this.crackle(.95 + .5 * e, .7 + 1.3 * e); this.hot = 0; }
    if (revving && !this.crashed && thr < .12 && st.rpm > 4200 && this.t > (this.nextPop || 0)) { this.nextPop = this.t + .10 + Math.random() * .42; this.bang(.16 + Math.random() * .30, 0, Math.random() < .12 ? 1 : 0); } // it keeps gurgling all the way down
    /* engine */
    this.blip = Math.max(0, (this.blip || 0) - dt); const flare = this.blip > 0 ? Math.sin(Math.min(1, this.blip / .22) * Math.PI) : 0;
    const raw = clamp(st.rpm || 1300, 900, 15000), lim = !this.crashed && st.phase === 'ride' && st.rpm > 13850 && st.throttle > .8; let r = raw;
    // the game eases the revs down over a shift; look ahead along that curve so the note drops as fast as the gear engages
    if (this.lead > 0 && dt > 0) { this.lead -= dt; if (this.lastRpm) r = clamp(raw + (raw - this.lastRpm) / dt * .055 * Math.min(1, this.lead / .1), raw * .7, raw); } this.lastRpm = raw;
    const load = this.crashed ? 0 : clamp(Math.max(st.throttle * (1 - st.brake * .8), flare), 0, 1); this.jerkT = (this.jerkT ?? 9) + dt; const j = this.jerkT, shud = j > 0 && j < .5 ? Math.sin(j * 6.2832 * 10.5) * Math.exp(-j * 11) * .034 : 0, rpm = this.crashed ? 1500 : (r + flare * 2100) * (1 + shud);
    if (lim && this.t > this.limPop) { this.limPop = this.t + .06 + Math.random() * .12; this.bang(.42 + Math.random() * .4, 0, Math.random() < .25 ? 1 : 0); }
    const vp = this.voice?.pitch || 1, held = this.t < this.cutEnd; if (this.node) { set(this.rpm, rpm * vp, .010); set(this.load_, load, .022); set(this.lim, lim ? 1 : 0, .002); if (!held) set(this.cut, this.crashed ? .45 : 0, .003); }
    else if (this.osc) { for (const f of this.osc) set(f, rpm * vp / 120, .015); set(this.fbLP.frequency, 500 + rpm * .22 * (.25 + load * .75)); set(this.fbPk.frequency, 900 + rpm * .06); if (!held) set(this.fbCut.gain, lim && Math.sin(this.t * 90) > .3 ? .2 : 1, .003); }
    set(this.eng.gain, (this.crashed ? .6 : 1.72) * (1 + .4 * tun) * (this.engK || 1) * (this.osc ? .30 + .55 * load : 1) * (1 - .30 * (this.focus || 0)), .03); // your own bike steps back a little so a passing one can be heard
    /* wind and road: pressure goes with v squared */
    const q = n * n; set(this.wLow.gain, clamp(q * .20, 0, .24), .1); set(this.wMid.gain, clamp(q * .08, 0, .10), .1); set(this.wHi.gain, clamp(q * n * .010, 0, .015), .1);
    set(this.fLow.frequency, 90 + v * 2.2, .1); set(this.fMid.frequency, 300 + v * 9 + st.lean * 60, .1); set(this.gust.gain, .82 - tun * .15, .1);
    set(this.road.gain, clamp(v / 55, 0, 1) * (.09 + tun * .06) * (1 - smooth(.1, .3, st.wheelie) * .3), .08); set(this.fRoad.frequency, 110 + v * 4.2, .1);
    /* rivals: you hear them coming, they rip past, and they fade out down the road */
    const rs = M?.rivals?.riders; let focus = 0; if (rs) { let nearest = 1e9; this.voices(rs, st, dt); for (let i = 0; i < rs.length; i++) nearest = Math.min(nearest, Math.abs(rs[i].s - st.s) + Math.abs(rs[i].x - st.x));
      for (let i = 0; i < this.rv.length; i++) {
        const o = this.rv[i], r = o.r; if (o.out || !r) { if (o.used) set(o.g, 0, .02); continue; } const ds = r.s - st.s, dx = r.x - st.x, dist = Math.hypot(ds, dx, 1.2), rel = r.speed - st.speed, dir = ds / dist, closing = -rel * dir;
        if (o.voice !== (r.voice || null)) { o.voice = r.voice || null; o.pitch = o.voice ? clamp(o.voice.pitch, .8, 1.25) : o.pitch0; set(o.growl, o.voice ? clamp(o.voice.growl, .8, 1.5) : o.growl0, .02); }
        // the true shift at these closing speeds is under a semitone, so it is stretched to what the ear expects of a fly-by
        const push = 78 * Math.tanh(closing * 4.6 / 78), dop = 343 / (343 - push), on = st.phase === 'ride' || st.phase === 'countdown' || st.phase === 'finish' || st.phase === 'crash' ? 1 : .35;
        const passing = clamp(Math.abs(rel) / 5, 0, 1) * clamp(1.4 - dist / 70, 0, 1), lone = Math.abs(ds) + Math.abs(dx) <= nearest + 1.5 ? 1 : .62;
        const amp = 1 / (1 + Math.pow(dist / 15, 1.3)) * (dist > 300 ? 0 : Math.min(1, (300 - dist) / 60));
        set(o.rpm, clamp(r.rpm || 2000 + r.speed * 130, 900, 14500) * o.pitch * dop, .03); set(o.load, clamp(Math.max(r.throttle ?? .7, passing * .92), 0, 1), .05);
        set(o.g, o.sw > 0 ? 0 : RIVAL * on * lone * amp * (.80 + .20 * dir), .045); set(o.pan, clamp(dx / (Math.abs(ds) * .55 + 2.2), -1, 1) * .92, .045);
        set(o.lp, clamp(12500 * (.62 + .38 * dir) / (1 + Math.pow(dist / 30, 1.15)), 480, 12000), .05); // pipes point backwards: bright once they are in front, dull from behind and from far off
        set(o.dl, (Math.hypot(dist, 1.75) - Math.hypot(dist, .55)) / 343, .04); set(o.far, clamp(dist / 55, .25, 2.2), .1);
        if (on === 1) focus = Math.max(focus, amp * lone * (.45 + .55 * clamp(Math.abs(rel) / 4, 0, 1)));
        // gear changes, overrun and the punch of air as they go by
        const live = st.phase === 'ride' && dist < 170; let gr = 0; while (gr < 5 && r.speed / [36, 48, 59, 68, 77, 88][gr] > .9) gr++;
        if (live && gr > o.gear && r.throttle > .45 && this.t > o.next) { o.next = this.t + .4; const c = o.cut, t = this.ac.currentTime; c.cancelScheduledValues(t); c.setValueAtTime(1, t); c.setValueAtTime(0, t + .05); this.bang(.55, .046, 1, o.in); } o.gear = gr;
        o.hot = Math.max(r.throttle, o.hot - dt * 1.6); if (live && r.throttle < .22 && o.hot > .55 && this.t > o.next) { o.hot = 0; o.next = this.t + 1.3; for (let t = .03, k = 3 + Math.random() * 4; k > 0; k--) { this.bang(.22 + Math.random() * .4, t, Math.random() < .35 ? 1 : 0, o.in); t += .04 + Math.random() * .1; } }
        if (live && dt > 0 && o.ds * ds < 0 && Math.abs(o.ds - ds) < 6 && Math.abs(rel) > 1.2 && Math.abs(dx) < 9) this.whoosh(Math.sign(dx) || 1, 16 + Math.abs(rel) * 1.6, 1.25 / (1 + (Math.abs(dx) / 5) ** 2), false); o.ds = ds;
      } }
    this.focus = (this.focus || 0) + (focus - (this.focus || 0)) * (1 - Math.exp(-dt * 7));
    /* anything we pass, timed so the slap lands as it goes by */
    const cars = M?.traffic?.vehicles; if (cars && v > 8 && (st.phase === 'ride' || st.phase === 'menu')) for (let i = 0; i < cars.length; i++) {
      const c = cars[i], ds = c.s - st.s; if (ds < 0 || ds > 14) continue; const rel = v - c.speed; if (rel < 5 || ds > rel * .16 + 1) continue;
      const prev = this.seen.get(c); if (prev !== undefined && this.t - prev < 1.6) continue; this.seen.set(c, this.t);
      const dx = c.x - st.x, near = 1 / (1 + (Math.max(0, Math.abs(dx) - 1.6) / 3.4) ** 2); this.whoosh(Math.sign(dx) || 1, rel, near * .85, c.len > 7);
    }
  }
  volume(v, tc = .12) { if (v !== this.master) { this.master = v; this.set(this.out.gain, v, tc); } }
}

/* ---------- module ---------- */
export async function create(ctx) {
  let snd = null, dead = false, gestured = false; const { state } = ctx;
  const AC = window.AudioContext || window.webkitAudioContext;
  const safe = f => { try { return f(); } catch (e) { if (!api._w) { api._w = 1; console.warn('[audio]', e); } } };
  function wake() {
    if (dead) return; if (!AC) { dead = true; return; }
    safe(() => { if (!snd) { const ac = new AC({ latencyHint: 'interactive' }); snd = new Sound(ac); if (api.voice) snd.setVoice(api.voice); snd.load(); } if (snd.ac.state === 'suspended' && !document.hidden) snd.ac.resume()?.catch?.(() => {}); });
  }
  const gesture = () => { gestured = true; if (!snd || snd.ac.state === 'suspended') wake(); };
  for (const e of ['keydown', 'pointerdown', 'touchend']) addEventListener(e, gesture, { capture: true, passive: true });
  document.addEventListener('visibilitychange', () => { if (snd) safe(() => (document.hidden ? snd.ac.suspend() : snd.ac.resume())?.catch?.(() => {})); });
  let hov = null; const btn = e => e.target?.closest?.('button,[role=button],a');
  document.addEventListener('click', e => { if (snd && !api.muted && btn(e)) safe(() => snd.event('ui', null, state)); }, true);
  document.addEventListener('pointerover', e => { const b = btn(e); if (b && b !== hov && snd && !api.muted) safe(() => snd.tonal({ f: 1250, a: .022, at: .001, hold: .004, d: .015 })); hov = b; }, true);

  const level = () => api.muted ? 0 : state.phase === 'paused' ? 0 : state.phase === 'menu' || state.phase === 'garage' ? .22 : 1;
  const api = {
    muted: false, voice: null,
    setBike(S) { api.voice = { ...S.sound }; if (snd) safe(() => snd.setVoice(api.voice)); },
    get context() { return snd?.ac || null; },
    setMuted(b) { api.muted = !!b; if (snd) safe(() => snd.volume(level(), .04)); },
    event(name, data) {
      if (name === 'start' && (gestured || navigator.userActivation?.hasBeenActive)) wake();
      if (!snd) return; safe(() => { snd.event(name, data, state); if (name === 'pause') snd.volume(0, .06); if (name === 'resume') snd.volume(level(), .08); });
    },
    update(dt, st) { if (snd && snd.ac.state === 'running') safe(() => { snd.volume(level()); snd.update(dt, st, ctx.modules); }); },
  };
  return api;
}
