// HUD, menus and touch controls. Plain DOM in #ui; text nodes are written only when their value changes.
import { clamp } from './util.js';

const CSS = `
#ui{--ink:#0a0b0d;--red:#d8141c;--red-hi:#f0202a;--amber:#ffb21e;--dim:rgba(255,255,255,.84);--line:rgba(255,255,255,.3);
 --disp:"Sofia Sans Extra Condensed","Barlow Condensed","Avenir Next Condensed","Arial Narrow",Impact,sans-serif;--text:"Sofia Sans Condensed","Barlow Semi Condensed","Avenir Next Condensed","Arial Narrow",sans-serif;
 --l:max(22px,env(safe-area-inset-left));--r:max(22px,env(safe-area-inset-right));--t:max(18px,env(safe-area-inset-top));--b:max(20px,env(safe-area-inset-bottom));
 position:fixed;inset:0;z-index:10;pointer-events:none;color:#fff;font:600 17px/1.25 var(--text);font-variant-numeric:tabular-nums;-webkit-font-smoothing:antialiased;user-select:none;-webkit-user-select:none;overflow:hidden}
#ui *{box-sizing:border-box}
#ui [hidden]{display:none!important}
#ui button{font:inherit;color:inherit;background:none;border:0;padding:0;cursor:pointer;pointer-events:auto;touch-action:manipulation}
#ui button:focus-visible,#ui input:focus-visible+span{outline:3px solid #fff;outline-offset:3px}
.d{font-family:var(--disp);font-style:italic;font-weight:900;line-height:.82;letter-spacing:-.005em}
/* ---- HUD ---- */
.hud{position:absolute;inset:0;opacity:0;transition:opacity .35s;text-shadow:0 1px 2px rgba(0,0,0,.75),0 0 12px rgba(0,0,0,.55)}
.hud.on{opacity:1}
.hud::before{content:"";position:absolute;inset:0 0 auto;height:120px;background:linear-gradient(rgba(6,8,11,.3),rgba(6,8,11,0))}
.prog{position:absolute;left:0;right:0;top:0;height:4px;background:rgba(255,255,255,.28)}
.prog i{position:absolute;left:0;top:0;width:100%;height:100%;background:var(--red-hi);transform-origin:0 50%;transform:scaleX(0)}
.prog b{position:absolute;top:0;left:0;width:3px;height:11px;margin-left:-1px;background:#fff;box-shadow:0 0 0 1px rgba(0,0,0,.35)}
.prog b.me{width:5px;height:15px;margin-left:-2px;background:var(--red-hi)}
.tl{position:absolute;left:var(--l);top:var(--t)}
.rec{display:flex;align-items:center;gap:8px;font-size:15px;letter-spacing:.03em}
.rec::before{content:"";width:10px;height:10px;border-radius:50%;background:var(--red-hi);animation:rec 1.6s steps(1) infinite}
@keyframes rec{0%,60%{opacity:1}61%,100%{opacity:.15}}
.pos{display:flex;align-items:baseline;gap:7px;margin-top:14px;font-size:76px}
.pos small{font-size:30px;font-weight:800;color:var(--dim)}
.gaps{margin:10px 0 0;padding:0;list-style:none;font-size:16px}
.gaps li{display:grid;grid-template-columns:16px 72px auto;gap:6px;color:var(--dim);line-height:1.4}
.gaps li>:nth-child(2){overflow:hidden;white-space:nowrap;text-overflow:ellipsis}
.net .gaps li{grid-template-columns:16px 104px auto}
.gaps li.me{color:#fff}
.gaps li.me span:nth-child(2){justify-self:start;box-shadow:inset 0 -2px var(--red-hi)}
.tr{position:absolute;right:var(--r);top:var(--t);text-align:right;display:flex;flex-direction:column;align-items:flex-end}
.tools{display:flex;gap:6px;margin:-6px -8px 4px 0}
#ui .ib{width:40px;height:40px;display:grid;place-items:center;border-radius:50%}
#ui .ib:hover{background:rgba(255,255,255,.16)}
.ib svg{width:21px;height:21px;fill:none;stroke:currentColor;stroke-width:2.2;stroke-linecap:round;stroke-linejoin:round;filter:drop-shadow(0 1px 2px rgba(0,0,0,.6))}
.ib .off,.muted .ib .on{display:none}.muted .ib .off{display:inline}
.score{font-size:50px}
.combo{display:flex;align-items:center;gap:9px;margin-top:7px;height:24px;opacity:0;transition:opacity .2s}
.combo.on{opacity:1}
.combo .d{font-size:29px}
.combo u{display:block;width:78px;height:4px;background:rgba(255,255,255,.3)}
.combo u i{display:block;height:100%;background:#fff;transform-origin:100% 50%}
.meta{margin-top:7px;font-size:17px;color:var(--dim)}
.meta span+span{margin-left:12px}
.pop{position:absolute;top:43%;opacity:0;line-height:1}
.pop .d{display:block;font-size:42px}
.pop em{display:block;margin-top:5px;font-style:normal;font-size:17px;color:#fff}
.pop.L{left:var(--l)}.pop.R{right:var(--r);text-align:right}
.pop.N{left:var(--l);top:57%;white-space:nowrap}.pop.N .d{font-size:32px}
.place{font-size:34px;opacity:0;margin-top:10px}
.big{position:absolute;left:50%;top:28%;font-size:190px;opacity:0;margin-right:-50%;transform:translate(-50%,-50%);text-shadow:0 4px 30px rgba(0,0,0,.35)}
.big.go{color:var(--red-hi)}
/* ---- crash ---- */
.crash{position:absolute;inset:0;display:flex;flex-direction:column;align-items:flex-start;justify-content:center;padding:0 var(--r) 12vh var(--l);opacity:0;visibility:hidden;transition:opacity .25s,visibility .25s}
.crash.on{opacity:1;visibility:visible}
.crash .d{font-size:clamp(72px,13vw,150px)}
.crash p{margin:14px 0 0;font-size:20px}
.flash{position:absolute;inset:0;background:#fff;opacity:0}
/* ---- panels ---- */
.panel{position:absolute;inset:0;display:flex;flex-direction:column;justify-content:center;align-items:flex-start;padding:var(--t) var(--r) var(--b) max(5vw,var(--l));opacity:0;visibility:hidden;transition:opacity .3s,visibility .3s;overflow:auto;
 background:linear-gradient(90deg,rgba(8,9,11,.94) 0,rgba(8,9,11,.88) 18%,rgba(8,9,11,.72) 28%,rgba(8,9,11,.46) 37%,rgba(8,9,11,.2) 46%,rgba(8,9,11,.06) 54%,rgba(8,9,11,0) 62%)}
.panel.on{transition:opacity .3s,visibility 0s;opacity:1;visibility:visible;pointer-events:auto}
.panel>*{width:min(372px,100%);flex:none}
.panel h1,.panel h2{margin:0;width:auto}
.panel h1{font-size:clamp(70px,15.5vh,140px);line-height:.8;text-transform:uppercase}
.panel h1 span{display:block}
.panel h2{font-size:clamp(64px,14vh,108px)}
.lede{margin:14px 0 0;color:var(--dim);font-size:18px}
.opts{border:0;margin:18px 0 0;padding:0;display:grid;gap:8px;grid-template-columns:1fr 1fr}
.opts:has([name$=theme]){grid-template-columns:repeat(3,minmax(0,1fr))}
.opts legend{padding:0;margin-bottom:6px;color:var(--dim);font-size:16px}
.opts label{position:relative;display:block;cursor:pointer}
.opts input{position:absolute;inset:0;opacity:0;margin:0;width:100%;height:100%;cursor:pointer}
.opts span{display:block;padding:11px 14px 10px;border-radius:3px;background:rgba(255,255,255,.1);transition:background .15s,color .15s}
.opts label:hover span{background:rgba(255,255,255,.2)}
.opts input:checked+span{background:#fff;color:var(--ink)}
.opts strong{display:block;font:italic 800 25px/1 var(--disp)}
.opts small{display:block;margin-top:3px;font-size:15px;font-weight:500;line-height:1.2;opacity:.86}
#ui .cta{margin-top:20px;height:58px;border-radius:3px;background:var(--red);font:italic 900 36px/1 var(--disp);display:flex;align-items:center;justify-content:space-between;padding:0 20px;text-align:left;transition:background .15s}
#ui .cta:hover{background:var(--red-hi)}#ui .cta:active{background:#b50f16}
.cta kbd{border-color:rgba(255,255,255,.6)!important}
#ui .sec{margin-top:8px;height:48px;border-radius:3px;background:rgba(255,255,255,.12);font:italic 800 25px/1 var(--disp);text-align:left;padding:0 20px}
#ui .sec:hover{background:rgba(255,255,255,.22)}
.keys{margin:20px 0 0;display:grid;grid-template-columns:auto 1fr auto 1fr;gap:7px 10px;align-items:center;font-size:16px;color:var(--dim)}
.keys dt{display:flex;gap:4px}.keys dd{margin:0}
#ui kbd{font:600 14px/1 var(--text);min-width:25px;height:25px;padding:0 6px;display:inline-grid;place-items:center;border:1px solid var(--line);border-radius:4px;color:#fff}
.foot{margin-top:10px;display:flex;align-items:center;gap:6px;color:var(--dim);font-size:16px}
.foot .ib{margin-left:-10px;color:#fff}
.stats{margin:22px 0 0;display:grid;grid-template-columns:1fr auto;font-size:19px}
.stats dt,.stats dd{margin:0;padding:8px 0;border-top:1px solid rgba(255,255,255,.2)}
.stats dt{color:var(--dim)}.stats dd{text-align:right;font:italic 800 26px/1 var(--disp)}
.best{color:var(--amber)}
.stats dd.best,.newbest{color:#fff}.newbest::after{content:"New best";margin-left:10px;padding:3px 8px 2px;background:var(--red);font:italic 800 17px/1 var(--disp);vertical-align:3px}
/* ---- garage ---- */
#ui .gb{margin-top:18px;height:52px;border-radius:3px;background:rgba(255,255,255,.12);display:flex;align-items:center;gap:12px;padding:0 14px;text-align:left;transition:background .15s}
#ui .gb:hover{background:rgba(255,255,255,.22)}
.gb b{display:block;font:italic 800 25px/1 var(--disp);white-space:nowrap}.gb span{min-width:0}.gb small{display:block;margin-top:2px;color:var(--dim);font-size:15px;font-weight:500;line-height:1.1;overflow:hidden;white-space:nowrap;text-overflow:ellipsis}
.two{display:flex;gap:8px;margin-top:18px}#ui .two .gb{margin:0;flex:1 1 0;min-width:0}#ui .two .gb+.gb{flex:none}
.gb .sw{width:30px}
.sw{height:22px;flex:none;border-radius:2px;background:linear-gradient(112deg,var(--c1) 0 46%,var(--c2) 46% 74%,var(--c3) 74%)}
.panel.gar.on{pointer-events:none}
.gar{justify-content:center;background:linear-gradient(90deg,rgba(8,9,11,.80) 0,rgba(8,9,11,.62) 20%,rgba(8,9,11,.24) 36%,rgba(8,9,11,0) 48%);transition:opacity .3s,visibility .3s,background-color .45s}
.gar.wait{background-color:#08090b}.gar.wait>:not(.gload):not(.gback){visibility:hidden}
.gload{position:absolute;left:50%;top:50%;width:auto!important;transform:translate(-50%,-50%);font:italic 800 28px/1 var(--disp);opacity:0;transition:opacity .2s;white-space:nowrap}
.gload::after{content:"";display:block;height:3px;margin-top:12px;background:linear-gradient(90deg,transparent,var(--red-hi),transparent) 0 0/50% 100% no-repeat rgba(255,255,255,.18);animation:gl 1s linear infinite}
@keyframes gl{from{background-position:-100% 0}to{background-position:200% 0}}
.gar.wait .gload,.gar.fetch .gload{opacity:1}
#ui .gback{position:absolute;left:max(5vw,var(--l));top:var(--t);width:auto;height:44px;display:flex;align-items:center;gap:6px;padding:0 14px 0 6px;border-radius:3px;font:italic 800 24px/1 var(--disp)}
#ui .gback:hover{background:rgba(255,255,255,.16)}.gback svg,.garr svg{width:24px;height:24px;fill:none;stroke:currentColor;stroke-width:2.6;stroke-linecap:round;stroke-linejoin:round}
.gnum{font-size:30px;color:var(--dim)}
.panel.gar h2{font-size:clamp(58px,11.5vh,104px);margin-top:6px;text-transform:uppercase;width:min(430px,100%)}
.gar .lede{margin-top:12px;min-height:2.5em}
.gst{margin:16px 0 0;display:grid;grid-template-columns:auto 1fr;gap:11px 14px;align-items:center;font-size:17px}
.gst dt{color:var(--dim)}.gst dd{margin:0;height:7px;background:rgba(255,255,255,.2)}.gst i{display:block;height:100%;background:#fff;transform-origin:0 50%;transition:transform .45s cubic-bezier(.2,.8,.2,1)}
.gsel{margin-top:22px;display:flex;gap:6px}
#ui .garr{width:46px;height:58px;flex:none;display:grid;place-items:center;border-radius:3px;background:rgba(255,255,255,.12)}
#ui .garr:hover{background:rgba(255,255,255,.24)}
.gth{gap:3px}.gtk{margin-top:16px}#ui .gtk .cta{margin:0;flex:1;height:58px;white-space:nowrap}
#ui .gth button{flex:1;min-width:0;height:48px;display:grid;place-items:center;border-radius:3px;position:relative}
#ui .gth button::before{content:"";position:absolute;inset:5px 1px;border-radius:2px;background:linear-gradient(112deg,var(--c1) 0 46%,var(--c2) 46% 74%,var(--c3) 74%);transition:inset .15s}
#ui .gth button[aria-current=true]::before{inset:0}#ui .gth button[aria-current=true]::after{content:"";position:absolute;left:0;right:0;bottom:-7px;height:3px;background:#fff}
.gcred{margin-top:14px;color:var(--dim);font-size:14px;font-weight:500;line-height:1.3}
/* ---- touch ---- */
.touch{position:absolute;inset:0;opacity:0;transition:opacity .3s}
.touch.on{opacity:1}
#ui .tz{position:absolute;bottom:var(--b);display:grid;place-items:center;border-radius:14px;background:rgba(10,11,13,.34);box-shadow:inset 0 0 0 1.5px rgba(255,255,255,.42);touch-action:none;font:italic 800 19px/1 var(--disp);-webkit-tap-highlight-color:transparent;pointer-events:none}
#ui .touch.on .tz{pointer-events:auto}
#ui .tz.dn{background:rgba(255,255,255,.3)}
#ui .tz.gas.dn{background:var(--red)}
.tz svg{width:30px;height:30px;fill:none;stroke:#fff;stroke-width:2.6;stroke-linecap:round;stroke-linejoin:round}
.tz.l{left:var(--l);width:72px;height:92px}.tz.r{left:calc(var(--l) + 80px);width:72px;height:92px}
.tz.gas{right:var(--r);width:76px;height:124px}.tz.brk{right:calc(var(--r) + 84px);width:72px;height:92px}.tz.whl{right:var(--r);bottom:calc(var(--b) + 132px)!important;width:76px;height:52px}
/* ---- smaller screens ---- */
@media (max-width:760px),(max-height:520px){
 .pos{font-size:56px;margin-top:9px}.pos small{font-size:24px}.score{font-size:38px}.gaps{font-size:15px;margin-top:7px}.pop .d{font-size:32px}.pop em{font-size:16px}.big{font-size:140px}.meta{font-size:16px}
}
@media (max-width:760px) and (orientation:portrait){
 .panel{justify-content:space-between;padding-left:var(--l);background:linear-gradient(rgba(8,9,11,.82) 0,rgba(8,9,11,.3) 27%,rgba(8,9,11,0) 38%,rgba(8,9,11,.72) 56%,rgba(8,9,11,.94) 74%)}
 .panel::before{content:none}
 .panel>*{width:100%}
 .panel h1{font-size:min(27vw,120px)}.panel h2{font-size:min(20vw,92px)}
 .panel .lede{margin-bottom:auto;max-width:30ch}
 .opts{margin-top:14px}.keys{margin-top:16px;font-size:15px;gap:6px 9px}#ui .cta{margin-top:16px}.foot{margin-top:8px}.stats{margin-top:auto}
 #ui .gb,.two{margin-top:14px}
 .gar{justify-content:flex-start;background:linear-gradient(rgba(8,9,11,.7) 0,rgba(8,9,11,.2) 22%,rgba(8,9,11,0) 32%,rgba(8,9,11,0) 50%,rgba(8,9,11,.8) 66%,rgba(8,9,11,.92) 100%)}
 #ui .gback{left:calc(var(--l) - 8px)}.gar .gnum{margin-top:48px}.panel.gar h2{font-size:min(17vw,76px);margin-top:2px;width:100%}.gar .lede{min-height:0;margin-top:8px;font-size:17px}
 .gst{grid-template-columns:auto 1fr auto 1fr;gap:10px;font-size:15px}.gst dd{height:6px}.gsel{margin-top:18px}.gcred{margin-top:10px}.gload{top:42%}
 .opts legend{margin-bottom:5px}
 .pop{top:36%}.pop.N{top:46%}
}
@media (max-height:770px) and (min-height:641px) and (min-width:761px){ /* small laptops: the whole menu fits */
 .panel h1{font-size:12.1vh}[data-e=menu] .opts,[data-e=menu] .two{margin-top:14px}#ui [data-e=menu] .cta{margin-top:15px}[data-e=menu] .keys{margin-top:15px}
}
@media (max-height:520px){
 .gaps{display:none}.pop{top:37%}.pop.N{top:55%}.pop.N .d{font-size:26px}.tz.gas{height:92px}#ui .tz.whl{bottom:calc(var(--b) + 100px)!important;height:46px}
}
@media (max-height:640px) and (orientation:landscape){
 .panel{justify-content:flex-start}.panel h1{font-size:62px}.panel h1 span{display:inline}.panel h1 span+span{margin-left:.18em}.panel h2{font-size:58px}
 .lede{margin-top:8px;font-size:16px}.opts{margin-top:11px}.opts legend{margin-bottom:4px}.opts span{padding:7px 12px 6px}.opts small{display:none}#ui .cta{margin-top:12px;height:50px}#ui .sec{height:42px}.keys{margin-top:12px}.foot{margin-top:6px}.stats{margin-top:12px;font-size:17px}.stats dt,.stats dd{padding:5px 0}
 #ui .gb,.two{margin-top:11px}#ui .gb{height:42px}.gb small{display:none}
 .panel.gar{justify-content:flex-end}.gar>*{width:min(310px,38%)}.panel.gar h2{font-size:44px;margin-top:0;width:min(310px,38%)}.gar .gnum{display:none}.gar .lede{min-height:0;font-size:15px;line-height:1.2;margin-top:6px}.gst{margin-top:10px;gap:5px 12px;font-size:14px;line-height:1.15}.gst dd{height:5px}.gsel{margin-top:10px}#ui .gth button{height:40px}.gtk{margin-top:13px}#ui .garr{width:42px;height:46px}#ui .gtk .cta{height:46px;font-size:27px;padding:0 14px}.gcred{margin-top:6px;font-size:12px}
}
#ui.coarse .keys,#ui.coarse .cta kbd{display:none}
@media (prefers-reduced-motion:reduce){#ui *{transition-duration:.01s!important}.rec::before{animation:none}.flash{display:none}}
`;

const ICON = {
  snd: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5z"/><path class="on" d="M15.5 9a4.2 4.2 0 0 1 0 6M18 6.5a8 8 0 0 1 0 11"/><path class="off" d="M16 9.5l5 5M21 9.5l-5 5"/></svg>',
  pause: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8.5 6v12M15.5 6v12"/></svg>',
  l: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg>', r: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 5l7 7-7 7"/></svg>',
};
const PLACE = { city: 'Uptown', palms: 'Palm Boulevard', trench: 'Lowline', metro: 'Under the Metro', downtown: 'Downtown', causeway: 'Bay Causeway', ocean: 'Flamingo Beach', coast: 'Cliff Coast', market: 'Market Street', bridge: 'River Viaduct', open: 'Open Highway', industrial: 'Dockyards', cable: 'Harbour Bridge' };
const radio = (name, v, title, sub) => `<label><input type="radio" name="${name}" value="${v}"><span><strong>${title}</strong><small>${sub}</small></span></label>`;
const HTML = `
<div class="hud" data-e="hud">
  <div class="prog" data-e="prog"><i data-e="fill"></i></div>
  <div class="tl"><div class="rec"><span data-e="tc">00:00:00</span></div>
    <div class="pos d" data-e="posBox"><span data-e="pos">4</span><small data-e="of">/4</small></div>
    <ol class="gaps" data-e="gaps"></ol><div class="place d" data-e="place"></div></div>
  <div class="tr"><div class="tools"><button class="ib" data-a="mute" aria-label="Mute sound" aria-pressed="false" title="Mute (M)">${ICON.snd}</button><button class="ib" data-a="pause" aria-label="Pause" title="Pause (P)">${ICON.pause}</button></div>
    <div class="score d" data-e="score">0</div>
    <div class="meta"><span data-e="left"></span><span data-e="time">0:00.0</span></div>
    <div class="combo" data-e="combo"><span class="d" data-e="mult">x1</span><u><i data-e="cbar"></i></u></div>
</div>
  <div class="big d" data-e="big" aria-live="assertive"></div>
  <div data-e="pops"></div>
</div>
<div class="touch" data-e="touch" hidden>
  <button class="tz l" data-k="left" aria-label="Lean left">${ICON.l}</button><button class="tz r" data-k="right" aria-label="Lean right">${ICON.r}</button>
  <button class="tz brk" data-k="brake">Brake</button><button class="tz gas" data-k="throttle">Gas</button><button class="tz whl" data-k="wheelie">Wheelie</button>
</div>
<div class="crash" data-e="crash"><div class="d">You’re down</div><p>Picking the bike up. Your combo is gone.</p></div>
<div class="flash" data-e="flash"></div>
<section class="panel" data-e="menu" aria-label="Start menu">
  <h1 class="d"><span>Redline</span><span>Boys</span></h1>
  <p class="lede">One helmet cam. Seven bikes. Live traffic.</p>
  <fieldset class="opts"><legend>Ride</legend>${radio('mode', 'race', 'Race the boys', '12 km, three rivals')}${radio('mode', 'free', 'Free ride', 'No finish line, 48 km of road')}</fieldset>
  <fieldset class="opts"><legend>Light</legend>${radio('theme', 'day', 'Day', 'Blue sky')}${radio('theme', 'dusk', 'Dusk', 'Orange sky')}${radio('theme', 'night', 'Night', 'City lights')}</fieldset>
  <div class="two"><button class="gb" data-a="garage"><i class="sw" data-e="gSw"></i><span><b>Garage</b><small data-e="gCur"></small></span></button><button class="gb" data-a="friends" data-e="friends"><span><b>Play with friends</b><small>Up to six riders</small></span></button></div>
  <button class="cta" data-a="ride" data-e="ride">Ride <kbd>Enter</kbd></button>
  <dl class="keys"><dt><kbd>W</kbd><kbd>↑</kbd></dt><dd>Throttle</dd><dt><kbd>Space</kbd></dt><dd>Wheelie</dd><dt><kbd>S</kbd><kbd>↓</kbd></dt><dd>Brake</dd><dt><kbd>P</kbd></dt><dd>Pause</dd><dt><kbd>A</kbd><kbd>D</kbd><kbd>←</kbd><kbd>→</kbd></dt><dd>Lean</dd><dt><kbd>R</kbd></dt><dd>Restart</dd></dl>
  <div class="foot"><button class="ib" data-a="mute" aria-label="Mute sound" aria-pressed="false" title="Mute (M)">${ICON.snd}</button><span data-e="menuBest">Sound: M</span></div>
</section>
<section class="panel" data-e="pause" role="dialog" aria-label="Paused">
  <h2 class="d">Paused</h2><p class="lede" data-e="pauseInfo"></p>
  <button class="cta" data-a="pause" data-e="resume">Keep riding <kbd>P</kbd></button><button class="sec" data-a="again" data-e="pAgain">Restart</button><button class="sec" data-a="menu" data-e="pMenu">Quit to menu</button>
  <div class="foot"><button class="ib" data-a="mute" aria-label="Mute sound" aria-pressed="false" title="Mute (M)">${ICON.snd}</button><span>Sound</span></div>
</section>
<section class="panel" data-e="finish" role="dialog" aria-label="Race result">
  <h2 class="d" data-e="fPos"></h2><p class="lede" data-e="fLine"></p>
  <dl class="stats"><dt>Time</dt><dd data-e="fTime"></dd><dt>Top speed</dt><dd data-e="fTop"></dd><dt>Near misses</dt><dd data-e="fNear"></dd><dt>Score</dt><dd data-e="fScore"></dd><dt>Best score</dt><dd data-e="fBest"></dd></dl>
  <button class="cta" data-a="again" data-e="again">Race again <kbd>Enter</kbd></button><button class="sec" data-a="menu">Menu</button>
</section>
<section class="panel gar" data-e="garage" aria-label="Garage">
  <div class="gnum d" data-e="gNum"></div><h2 class="d" data-e="gName" aria-live="polite"></h2><p class="lede" data-e="gTag"></p>
  <dl class="gst"><dt>Top speed</dt><dd><i data-e="gTop"></i></dd><dt>Drive</dt><dd><i data-e="gAcc"></i></dd><dt>Steering</dt><dd><i data-e="gTurn"></i></dd><dt>Brakes</dt><dd><i data-e="gBrake"></i></dd></dl>
  <div class="gsel gth" data-e="gThumbs"></div>
  <div class="gsel gtk"><button class="garr" data-a="gPrev" aria-label="Previous bike">${ICON.l}</button><button class="garr" data-a="gNext" aria-label="Next bike">${ICON.r}</button><button class="cta" data-a="gTake" data-e="gTake">Ride this bike <kbd>Enter</kbd></button></div>
  <p class="gcred" data-e="gCred" hidden></p>
  <div class="gload" data-e="gLoad" role="status">Opening the garage</div>
  <button class="gback" data-a="gBack">${ICON.l}Back</button>
</section>`;

const two = n => (n < 10 ? '0' : '') + n;
const fmt = t => { const d = Math.floor(t * 10), s = Math.floor(d / 10); return `${Math.floor(s / 60)}:${two(s % 60)}.${d % 10}`; };
const nth = n => ['0', '1st', '2nd', '3rd'][n] || n + 'th';
const num = n => Math.round(n).toLocaleString('en-US');
const store = { get: k => { try { return +localStorage.getItem('redline-boys:' + k) || 0; } catch { return 0; } }, set: (k, v) => { try { localStorage.setItem('redline-boys:' + k, v); } catch { /* private mode */ } } };

export async function create(ctx) {
  const { state, input } = ctx, Q = new URLSearchParams(location.search), AUTO = Q.has('auto'), FORCE = Q.has('menu');
  const calm = matchMedia('(prefers-reduced-motion:reduce)').matches;
  const link = (rel, href, x) => { const l = document.createElement('link'); l.rel = rel; l.href = href; if (x) l.crossOrigin = ''; document.head.append(l); };
  link('preconnect', 'https://fonts.gstatic.com', true);
  link('stylesheet', 'https://fonts.googleapis.com/css2?family=Sofia+Sans+Condensed:wght@500;600;700&family=Sofia+Sans+Extra+Condensed:ital,wght@1,800;1,900&display=swap');
  const st = document.createElement('style'); st.textContent = CSS; document.head.append(st);
  const root = document.getElementById('ui'); root.innerHTML = HTML;
  const E = {}; root.querySelectorAll('[data-e]').forEach(e => { E[e.dataset.e] = e; });
  const coarse = Q.has('touch') || matchMedia('(pointer:coarse)').matches; root.classList.toggle('coarse', coarse); E.touch.hidden = !coarse;

  /* write-if-changed text */
  const T = {}; const text = (k, v) => { if (T[k] !== v) { T[k] = v; E[k].textContent = v; } };
  const on = (k, v) => { if (T['.' + k] !== v) { T['.' + k] = v; E[k].classList.toggle('on', v); } };

  /* reusable animations */
  const anim = (el, frames, opt) => { const a = el.animate(frames, { fill: 'both', ...opt }); a.cancel(); return a; };
  const play = a => { a.cancel(); a.play(); };
  const aPlace = anim(E.place, [{ opacity: 0 }, { opacity: 1, offset: .1 }, { opacity: 1, offset: .75 }, { opacity: 0 }], { duration: 4200 });
  const aBig = anim(E.big, calm ? [{ opacity: 1 }, { opacity: 1, offset: .8 }, { opacity: 0 }] : [{ opacity: 0, transform: 'translate(-50%,-50%) scale(1.5)' }, { opacity: 1, transform: 'translate(-50%,-50%) scale(1)', offset: .16 }, { opacity: 1, transform: 'translate(-50%,-50%) scale(.98)', offset: .72 }, { opacity: 0, transform: 'translate(-50%,-50%) scale(.92)' }], { duration: 950, easing: 'ease-out' });
  const aFlash = anim(E.flash, [{ opacity: 1 }, { opacity: .85, offset: .12 }, { opacity: 0 }], { duration: 650, easing: 'ease-out' });
  const aCombo = anim(E.cbar, [{ transform: 'scaleX(1)' }, { transform: 'scaleX(0)' }], { duration: 4500 });
  const pops = [0, 1, 2, 3].map(() => {
    const el = document.createElement('div'); el.className = 'pop L'; el.innerHTML = '<span class="d"></span><em></em>'; E.pops.append(el);
    return { el, a: el.firstChild, b: el.lastChild, side: '', end: 0, an: anim(el, calm ? [{ opacity: 1 }, { opacity: 1, offset: .8 }, { opacity: 0 }] : [{ opacity: 0, translate: '0 14px' }, { opacity: 1, translate: '0 0', offset: .1 }, { opacity: 1, translate: '0 0', offset: .74 }, { opacity: 0, translate: '0 -12px' }], { duration: 1500, easing: 'ease-out' }) };
  });
  function pop(side, title, sub, color = '') { // L and R beside the road, N (news about friends) below L, a little longer // newest replaces whatever is showing on that side
    let p = pops.find(q => q.side === side && state.t < q.end) || pops.find(q => state.t >= q.end) || pops[0];
    if (p.side !== side) { p.side = side; p.el.className = 'pop ' + side; }
    p.a.textContent = title; p.a.style.color = color; p.b.textContent = sub; const k = side === 'N' ? 1.7 : 1; p.end = state.t + 1.5 * k; p.an.playbackRate = 1 / k; play(p.an);
  }

  /* progress markers + gap list */
  const marks = [], rows = [];
  const mark = cls => { const b = document.createElement('b'); b.className = cls; E.prog.append(b); return { b, v: -1 }; };
  const setMark = (m, f) => { const v = Math.round(clamp(f, 0, 1) * innerWidth); if (v !== m.v) { m.v = v; m.b.style.transform = `translateX(${v}px)`; } };
  const me = mark('me');
  for (let i = 0; i < 6; i++) { const li = document.createElement('li'); li.innerHTML = '<span></span><span></span><span></span>'; li.hidden = i > 3; E.gaps.append(li); const [p, n, g] = li.children; p.textContent = i + 1; rows.push({ li, n, g, name: '', gap: '', me: false }); }
  const order = [], self = { s: 0, name: 'You', self: true };
  const fin = o => o.player?.finish || 0, byS = (a, b) => { const p = fin(a), q = fin(b); return p && q ? p - q : p ? -1 : q ? 1 : b.s - a.s; }; // friends already home stay in front, in finishing order
  const away = g => { const a = Math.abs(g); return (g > 0 ? '+' : g < 0 ? '−' : '') + (a < 1000 ? `${a} m` : `${(a / 1000).toFixed(1)} km`); };
  const hooks = {}; // room.js answers here: home() panel to show on 'menu', again(), pause(), finish(d). Without a room nothing is set or they return nothing

  /* ---- actions ---- */
  let muted = !!store.get('muted'), recT = 0, last = { score: 0, mode: 'race' }, screen = null;
  const radios = n => root.querySelectorAll(`input[name=${n}]`), val = n => root.querySelector(`input[name=${n}]:checked`)?.value;
  const pick = (n, v) => radios(n).forEach(r => { r.checked = r.value === v; });
  function mute(v) { muted = v; store.set('muted', v ? 1 : 0); root.classList.toggle('muted', v); root.querySelectorAll('[data-a=mute]').forEach(b => { b.setAttribute('aria-pressed', v); b.setAttribute('aria-label', v ? 'Unmute sound' : 'Mute sound'); }); ctx.modules.audio?.setMuted?.(v); }
  function bank(mode, score) { const k = 'best-' + mode, b = store.get(k); score = Math.round(score); if (score > b) { store.set(k, score); return [score, true]; } return [b, false]; }
  const go = () => ctx.actions.start({ mode: val('mode') || 'race', theme: val('theme') || 'day' });
  const again = () => hooks.again?.() || ctx.actions.start({ mode: state.mode, theme: state.theme });
  /* ---- garage: look at the bikes, then take one ---- */
  const BK = ctx.bikes.BIKES, hex = c => '#' + c.toString(16).padStart(6, '0'), paint = (el, b) => { el.style.setProperty('--c1', hex(b.col.base)); el.style.setProperty('--c2', hex(b.col.second)); el.style.setProperty('--c3', hex(b.col.accent)); };
  let look = state.bike;
  const thumbs = BK.map(b => { const t = document.createElement('button'); t.dataset.a = 'gPick'; t.dataset.id = b.id; t.setAttribute('aria-label', b.name); t.title = b.name; paint(t, b); E.gThumbs.append(t); return t; });
  function current() { text('gCur', state.bike.name); paint(E.gSw, state.bike); }
  function card(b) {
    look = b; text('gNum', 'No. ' + b.num); text('gName', b.name); text('gTag', b.tag); E.gCred.hidden = !b.credit; E.gCred.replaceChildren(...(b.credit ? [['3D model: '], ...b.credit] : []).map(([s, href]) => { if (!href) return s; const a = document.createElement('a'); a.textContent = s; a.href = href; a.target = '_blank'; a.rel = 'noopener'; a.style.cssText = 'color:inherit;text-underline-offset:2px;pointer-events:auto'; return a; }));
    for (const [e, k] of [['gTop', 'top'], ['gAcc', 'acc'], ['gTurn', 'turn'], ['gBrake', 'brake']]) E[e].style.transform = `scaleX(${clamp((b.stat[k] - .86) / .28, .08, 1)})`;
    thumbs.forEach((t, i) => t.setAttribute('aria-current', BK[i] === b));
  }
  const lookAt = b => { if (b === look) return; card(b); ctx.modules.garage?.select?.(b); }, step = d => lookAt(BK[(BK.indexOf(look) + d + BK.length) % BK.length]);
  const take = () => { if (E.garage.classList.contains('wait')) return; if (look !== state.bike) ctx.actions.setBike(look.id); ctx.actions.garage(false); };
  if (ctx.modules.garage) ctx.modules.garage.on = (n, b) => { E.garage.classList.toggle('fetch', n === 'load'); if (n === 'load') text('gLoad', 'Fetching the ' + b.name); if (n === 'open') E.garage.classList.remove('wait'); };
  addEventListener('keydown', e => { // before the ride's own keys
    if (screen !== 'garage' || e.metaKey || e.ctrlKey || e.altKey || e.code === 'Tab' || e.code === 'KeyM') return; e.stopImmediatePropagation();
    if (e.code === 'ArrowLeft' || e.code === 'KeyA') { e.preventDefault(); step(-1); } else if (e.code === 'ArrowRight' || e.code === 'KeyD') { e.preventDefault(); step(1); }
    else if (e.code === 'Escape') { e.preventDefault(); if (!e.repeat) ctx.actions.garage(false); }
    else if (e.code === 'Enter' || e.code === 'NumpadEnter') { const b = e.target.closest?.('.gar button'); if (b && b.dataset.a !== 'gTake' && b.dataset.id !== look.id) return; e.preventDefault(); if (!e.repeat) take(); }
  }, true);
  const act = { garage: () => ctx.actions.garage(true), gBack: () => ctx.actions.garage(false), gPrev: () => step(-1), gNext: () => step(1), gPick: b => lookAt(ctx.bikes.byId(b.dataset.id)), gTake: take, ride: go, again, pause: () => ctx.actions.togglePause(), menu: () => ctx.actions.menu(), mute: () => mute(!muted) };
  const enter = { menu: go, finish: again }, focusOn = { menu: () => E.ride, pause: () => E.resume, finish: () => E.again, garage: () => E.gTake };
  function addPanel(name, html, focus) { root.insertAdjacentHTML('beforeend', html); for (const e of [root.lastElementChild, ...root.lastElementChild.querySelectorAll('[data-e]')]) E[e.dataset.e] = e; focusOn[name] = focus; } // the section's data-e is the panel's name
  root.addEventListener('click', e => { const b = e.target.closest('[data-a]'); if (!b) return; act[b.dataset.a]?.(b); if (b.closest('.hud')) b.blur(); });
  root.addEventListener('change', e => { if (e.target.name === 'theme') ctx.actions.setTheme(e.target.value); if (e.target.name === 'mode') menuBest(); });
  addEventListener('keydown', e => {
    if (e.repeat || e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.code === 'KeyM') return mute(!muted);
    if (e.code !== 'Enter' && e.code !== 'NumpadEnter') return;
    if (e.target.closest?.('button') && root.contains(e.target)) return; // the focused button handles it
    if (enter[screen]) { e.preventDefault(); enter[screen](); }
  });
  function show(name) { // '' = riding
    if (screen === name) return; screen = name;
    for (const k in focusOn) on(k, k === name);
    on('hud', name === '' || name === 'crash'); on('crash', name === 'crash'); on('touch', name === '');
    const f = focusOn[name]?.();
    if (f) f.focus({ preventScroll: true, focusVisible: false }); else document.activeElement?.blur?.();
  }
  function menuBest() { const b = store.get('best-' + (val('mode') || 'race')); text('menuBest', b ? `Best score ${num(b)}` : coarse ? 'Sound' : 'Sound on or off: M'); }

  /* ---- touch ---- */
  if (coarse) {
    const release = b => { b.classList.remove('dn'); input[b.dataset.k] = 0; };
    E.touch.querySelectorAll('.tz').forEach(b => {
      b.addEventListener('pointerdown', e => { e.preventDefault(); try { b.setPointerCapture(e.pointerId); } catch { /* synthetic */ } b.classList.add('dn'); input[b.dataset.k] = 1; });
      for (const n of ['pointerup', 'pointercancel', 'lostpointercapture']) b.addEventListener(n, () => release(b));
      b.addEventListener('contextmenu', e => e.preventDefault());
    });
    addEventListener('blur', () => E.touch.querySelectorAll('.tz').forEach(release));
  }

  function syncMode() { const r = state.mode === 'race'; E.posBox.hidden = E.prog.hidden = !r; E.gaps.hidden = !r && !ctx.net?.live; E.place.hidden = r; T.ar = ''; aPlace.cancel(); }
  const ev = {
    garage() { E.garage.classList.add('wait'); text('gLoad', 'Opening the garage'); card(state.bike); show('garage'); },
    menu() { if (last.score > 0) bank(last.mode, last.score); last.score = 0; pick('mode', state.mode); pick('theme', state.theme); menuBest(); const h = hooks.home?.(); if (h || !AUTO || FORCE) show(h || 'menu'); },
    start() { if (last.score > 0) bank(last.mode, last.score); last = { score: 0, mode: state.mode }; recT = 0; aCombo.cancel(); pops.forEach(p => { p.an.cancel(); p.end = 0; }); syncMode(); show(''); },
    count(d) { text('big', String(d.n)); E.big.classList.remove('go'); play(aBig); },
    go() { syncMode(); if (AUTO) { if (!FORCE) show(''); return; } text('big', 'Go'); E.big.classList.add('go'); play(aBig); },
    nearMiss(d) { play(aCombo); pop(d.side < 0 ? 'L' : 'R', d.gap < .25 ? 'Paint swap' : d.gap < .6 ? 'Close one' : 'Near miss', `${Math.max(.1, d.gap).toFixed(1)} m gap, +${num(d.points)}`); },
    wheelie(d) { pop('L', 'Wheelie', `${d.time.toFixed(1)} s on the back wheel`); },
    overtake(d) { pop('L', `Up to ${nth(d.position)}`, '+500'); },
    overtaken(d) { pop('L', `Down to ${nth(d.position)}`, 'They got past', 'var(--amber)'); },
    scrape(d) { if (d.hit > 3) pop(d.side < 0 ? 'L' : 'R', 'Barrier', 'Speed and combo lost', 'var(--amber)'); aCombo.cancel(); },
    comboLost() { aCombo.cancel(); },
    crash() { aCombo.cancel(); show('crash'); if (!calm) play(aFlash); },
    respawn() { show(''); pop('L', 'Back on the bike', 'Three seconds of grace'); },
    finish(d) {
      if (hooks.finish?.(d)) return;
      const [b, fresh] = bank(state.mode, d.score); last.score = 0;
      text('fPos', d.position === 1 ? 'You won' : `${nth(d.position)} place`);
      text('fLine', d.position === 1 ? 'All three of the boys are behind you.' : d.position === state.racers ? 'The boys are already at the gas station.' : 'Quick, but someone was quicker.');
      text('fTime', fmt(d.time)); text('fTop', `${Math.round(state.topSpeed)} mph`); text('fNear', num(state.nearMiss)); text('fScore', num(d.score)); text('fBest', num(b)); E.fScore.classList.toggle('newbest', fresh); show('finish');
    },
    pause() { aCombo.pause(); aBig.playState === 'running' && aBig.pause(); if (!hooks.pause?.()) text('pauseInfo', state.mode === 'race' ? `${nth(state.position)} of ${state.racers}, ${(Math.max(0, state.raceLen - state.dist) / 1000).toFixed(1)} km to go` : `${num(state.score)} points so far`); show('pause'); },
    resume() { if (aCombo.playState === 'paused') aCombo.play(); if (aBig.playState === 'paused') aBig.play(); show(''); },
  };

  let slowT = 0;
  function update(dt, s) {
    if (screen && screen !== 'crash') return;
    recT += dt; const r = recT | 0; if (r !== T.r) { T.r = r; text('tc', `${two(r / 3600 | 0)}:${two((r / 60 | 0) % 60)}:${two(r % 60)}`); }
    const d = s.raceTime * 10 | 0; if (d !== T.d) { T.d = d; text('time', fmt(s.raceTime)); }
    const sc = Math.round(s.score); if (sc !== T.sc) { T.sc = sc; text('score', num(sc)); last.score = sc; last.mode = s.mode; }
    if (s.combo !== T.cb) { T.cb = s.combo; if (s.combo > 1) text('mult', 'x' + s.combo); on('combo', s.combo > 1); }
    if (s.mode !== 'race') { // free ride: where you are and how far you have come
      if ((slowT -= dt) > 0) return; slowT = .25; const a = ctx.path.area(s.s + 30), k = s.dist / 100 | 0; if (a !== T.ar) { T.ar = a; text('place', PLACE[a] || ''); aPlace.cancel(); aPlace.play(); }
      if (k !== T.l) { T.l = k; text('left', `${(k / 10).toFixed(1)} km`); }
      const live = !!ctx.net?.live; if (E.gaps.hidden === live) E.gaps.hidden = !live; if (live) gaps(s, ctx.modules.rivals?.riders || none); return;
    }
    const px = Math.round(clamp(s.dist / s.raceLen, 0, 1) * innerWidth); if (px !== T.px) { T.px = px; E.fill.style.transform = `scaleX(${px / innerWidth})`; setMark(me, px / innerWidth); }
    if (s.position !== T.p) { T.p = s.position; text('pos', String(s.position)); }
    if (s.racers !== T.rc) { T.rc = s.racers; text('of', '/' + s.racers); }
    slowT -= dt; if (slowT > 0) return; slowT = .2;
    const left = Math.round(Math.max(0, s.raceLen - s.dist) / 100); if (left !== T.l) { T.l = left; text('left', `${(left / 10).toFixed(1)} km left`); }
    const rs = ctx.modules.rivals?.riders; if (!rs) { if (!E.gaps.hidden) E.gaps.hidden = true; return; }
    const s0 = s.s - s.dist; while (marks.length < rs.length) marks.push(mark(''));
    for (let i = 0; i < marks.length; i++) { const m = marks[i], r = rs[i]; if (m.b.hidden !== !r) m.b.hidden = !r; if (r) setMark(m, (r.s - s0) / s.raceLen); }
    gaps(s, rs);
  }
  const none = [];
  function gaps(s, rs) { // the riders in road order, up to five others
    self.s = s.s; order.length = 0; order.push(self); for (let i = 0; i < rs.length && i < 5; i++) order.push(rs[i]); order.sort(byS); const live = !!ctx.net?.live;
    for (let i = 0; i < rows.length; i++) {
      const o = order[i], w = rows[i]; if (w.li.hidden !== !o) w.li.hidden = !o; if (!o) continue; const nm = o.player?.name || o.name;
      if (w.name !== nm) { w.name = nm; w.n.textContent = nm; }
      if (w.me !== !!o.self) { w.me = !!o.self; w.li.className = w.me ? 'me' : ''; }
      const g = Math.round(o.s - s.s), gs = o.self ? '' : live ? (s.mode === 'race' && fin(o) ? 'home' : away(g)) : `${g > 0 ? '+' : g < 0 ? '−' : ''}${Math.abs(g)} m`; if (w.gap !== gs) { w.gap = gs; w.g.textContent = gs; }
    }
  }
  pick('mode', state.mode); pick('theme', state.theme); mute(muted); current(); card(state.bike);
  if (FORCE) { state.phase = 'menu'; menuBest(); show('menu'); }
  if (Q.has('ui')) setTimeout(() => { // ?ui=finish|pause|crash|count|pops: hold a screen for screenshots
    const k = Q.get('ui'); if (k === 'finish') ev.finish({ position: 2, time: 143.4, score: 18420 }); else if (k === 'count') ev.count({ n: 3 }); else if (k !== 'pops') ev[k]?.({});
    else { state.combo = 4; ev.nearMiss({ side: 1, gap: .42, points: 472 }); ev.wheelie({ time: 2.34 }); }
    for (const a of [aBig, aCombo, ...pops.map(p => p.an)]) if (a.playState === 'running') { a.pause(); a.currentTime = 300; }
  }, 300);
  return {
    update,
    // for room.js
    root, E, text, on, show, act, enter, addPanel, hooks, pop, pick, val, paint, bank, fmt, nth, num, radio, ICON, coarse, get screen() { return screen; },
    setTheme(t) { pick('theme', t); },
    setBike: current,
    reset() { slowT = 0; T.px = -1; syncMode(); },
    event(n, d) { ev[n]?.(d || {}); },
  };
}
