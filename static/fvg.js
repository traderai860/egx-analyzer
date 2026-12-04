/* FVG zones on the chart: fair value gaps, three states.
   Bullish FVG (low[i] > high[i-2]) -> green.  Bearish FVG (high[i] < low[i-2]) -> red.
   When price closes through the gap the other way it inverts (IFVG) -> blue, drawn from the
   inverting bar forward until price closes back through it.
   Charting tool only: our own test found no predictive edge in these zones (2026-12-04).
   Off by default; toggle in the indicators panel. */
(function(){
if(!window.chart||typeof render!=='function')return;
/* colours and borders per state (bull / bear / inverse). Fills are translucent so candles stay readable;
   the border is the part that separates a zone from a candle of a similar colour. */
const PRESETS={
 'افتراضي':{fills:{bull:'#26a69a',bear:'#ef5350',inv:'#2962ff'},borders:{bull:'#26a69a',bear:'#ef5350',inv:'#2962ff'},alpha:.16,bw:1},
 'حدود واضحة':{fills:{bull:'#26a69a',bear:'#ef5350',inv:'#2962ff'},borders:{bull:'#7cf5d0',bear:'#ff9e9e',inv:'#8ab4ff'},alpha:.08,bw:2},
 'تباين عالي':{fills:{bull:'#00c853',bear:'#d50000',inv:'#00b0ff'},borders:{bull:'#b9f6ca',bear:'#ff8a80',inv:'#82b1ff'},alpha:.26,bw:2},
 'محدد فقط':{fills:{bull:'#26a69a',bear:'#ef5350',inv:'#2962ff'},borders:{bull:'#26a69a',bear:'#ef5350',inv:'#2962ff'},alpha:.04,bw:2}};
const defCfg={on:false,max:14,extend:true,alpha:.16,bw:1,
 fills:{bull:'#26a69a',bear:'#ef5350',inv:'#2962ff'},
 borders:{bull:'#26a69a',bear:'#ef5350',inv:'#2962ff'},preset:'افتراضي'};
let cfg=Object.assign({},defCfg,(function(){try{return LS('egx_fvg',{})}catch(e){return {}}})());
cfg.fills=Object.assign({},defCfg.fills,cfg.fills||{});
cfg.borders=Object.assign({},defCfg.borders,cfg.borders||{});
const save=()=>{try{SV('egx_fvg',cfg)}catch(e){}};
const FILL=k=>cfg.fills[k]||defCfg.fills[k], BORD=k=>cfg.borders[k]||defCfg.borders[k];
const BW=()=>Math.max(1,Math.min(4,+cfg.bw||1));
const on=()=>{try{return !!(S.tgl&&S.tgl.fvg)}catch(e){return false}};
const W=()=>paneW(),H=()=>paneH();
const Xc=i=>{try{const b=S.bars[i];if(!b)return null;return X(b.time)}catch(e){return null}};
const Yc=p=>{try{const y=Y(p);return (y==null||!isFinite(y))?null:y}catch(e){return null}};

/* ---- build the zones once per bar set ---- */
let cache={key:'',zones:[]};
function build(){
  const B=S.bars||[];
  const key=[S.sym,S.tf,B.length,B.length?B[B.length-1].time:0].join('|');
  if(cache.key===key)return cache.zones;
  const out=[];
  for(let i=2;i<B.length;i++){
    const h2=B[i-2].high,l2=B[i-2].low,hi=B[i].high,lo=B[i].low;
    if(!(h2>0&&l2>0&&hi>0&&lo>0))continue;
    if(lo>h2)out.push({dir:1,top:lo,bot:h2,i0:i,i1:null,inv:false,invAt:null,invEnd:null});
    else if(hi<l2)out.push({dir:-1,top:l2,bot:hi,i0:i,i1:null,inv:false,invAt:null,invEnd:null});
  }
  for(const f of out){
    for(let j=f.i0+1;j<B.length;j++){
      const b=B[j];
      if(f.dir>0){
        if(b.close<f.bot){f.i1=j;f.inv=true;f.invAt=j;break}      /* closed through -> inverse */
        if(b.low<=f.bot){f.i1=j;break}                            /* filled -> done */
      }else{
        if(b.close>f.top){f.i1=j;f.inv=true;f.invAt=j;break}
        if(b.high>=f.top){f.i1=j;break}
      }
    }
  }
  for(const f of out){
    if(!f.inv)continue;
    for(let j=f.invAt+1;j<B.length;j++){
      const b=B[j];
      if(f.dir>0){if(b.close>f.top){f.invEnd=j;break}}
      else{if(b.close<f.bot){f.invEnd=j;break}}
    }
  }
  cache={key,zones:out};
  return out;
}

/* ---- drawing ---- */
function draw(c){
  if(!on()||!S.bars||S.bars.length<4)return;
  const z=build();if(!z.length)return;
  const w=W(),h=H();if(!w||!h)return;
  c.save();c.beginPath();c.rect(0,0,w,h);c.clip();
  const last=S.bars.length-1;
  /* keep the newest boxes only, so the chart stays readable */
  let shown=0;
  for(let k=z.length-1;k>=0&&shown<cfg.max;k--){
    const f=z[k];
    if(f.inv&&f.invEnd!=null&&f.invEnd<0)continue;
    const x0=Xc(f.i0);if(x0==null)continue;
    /* active segment: the gap itself (green/red) */
    if(!f.inv||f.invAt>last){
      const x1=f.i1!=null?Xc(f.i1):(cfg.extend?w:Xc(Math.min(last,f.i0+30)));
      if(x1==null)continue;
      if(x1<0)continue;
      const yt=Yc(f.top),yb=Yc(f.bot);
      if(yt==null||yb==null)continue;
      const top=Math.min(yt,yb),hh=Math.max(2,Math.abs(yb-yt));
      const k=f.dir>0?'bull':'bear';
      c.fillStyle=FILL(k);c.globalAlpha=cfg.alpha;c.fillRect(x0,top,Math.max(1,x1-x0),hh);
      c.globalAlpha=.95;c.strokeStyle=BORD(k);c.lineWidth=BW();c.strokeRect(x0,top,Math.max(1,x1-x0),hh);
      c.globalAlpha=1;
      shown++;
      continue;
    }
    /* inverted: draw the original gap faintly up to the inversion, then the inverse zone in blue */
    const xa=Xc(f.i0),xb=Xc(f.invAt);
    const yt=Yc(f.top),yb=Yc(f.bot);
    if(yt==null||yb==null)continue;
    const top=Math.min(yt,yb),hh=Math.max(2,Math.abs(yb-yt));
    if(xa!=null&&xb!=null&&xb>xa){
      c.fillStyle=FILL(f.dir>0?'bull':'bear');c.globalAlpha=cfg.alpha*0.5;
      c.fillRect(xa,top,Math.max(1,xb-xa),hh);c.globalAlpha=1;
    }
    const xi=xb, xend=(f.invEnd!=null?Xc(f.invEnd):(cfg.extend?w:Xc(Math.min(last,f.invAt+30))));
    if(xi==null||xend==null||xend<0)continue;
    c.fillStyle=FILL('inv');c.globalAlpha=cfg.alpha;c.fillRect(xi,top,Math.max(1,xend-xi),hh);
    c.globalAlpha=.95;c.strokeStyle=BORD('inv');c.lineWidth=BW();c.strokeRect(xi,top,Math.max(1,xend-xi),hh);
    c.globalAlpha=1;
    if(xend-xi>34&&f.invEnd==null){
      c.fillStyle=BORD('inv');c.font='10px system-ui';c.textAlign='left';c.textBaseline='top';
      c.fillText('IFVG',xi+4,top+2);c.textAlign='left';c.textBaseline='alphabetic';
    }
    shown++;
  }
  c.restore();
}

const prevRender=render;
render=function(){prevRender();try{draw(ctx)}catch(e){}};

/* ---- toggle in the indicators panel ---- */
function addToggle(){
  const host=document.getElementById('ind');if(!host)return;
  if(host.querySelector('input[data-i="fvg"]'))return;
  const lab=document.createElement('label');
  lab.innerHTML='<input type="checkbox" data-i="fvg"> 📦 فجوات FVG <button type="button" id="fvgset" title="ألوان وحدود الفجوات" style="background:#2a2e39;border:1px solid #363a45;border-radius:5px;color:#d1d4dc;font-size:12px;padding:0 5px;margin-inline-start:4px;cursor:pointer">⚙</button>';
  host.appendChild(lab);
  const inp=lab.querySelector('input');
  inp.checked=on();
  inp.onchange=()=>{S.tgl.fvg=inp.checked;try{SV('egx_tgl',S.tgl)}catch(e){}try{render()}catch(e){}};
  const g=lab.querySelector('#fvgset');
  if(g)g.onclick=ev=>{ev.preventDefault();ev.stopPropagation();togglePanel()};
}

/* ---- settings panel: fill + border per state, opacity, border width, presets ---- */
const css=document.createElement('style');
css.textContent=`#fvgpanel{position:absolute;left:62px;top:30px;z-index:8;width:318px;background:#1e222dee;border:1px solid var(--line,#2a2e39);border-radius:8px;padding:9px;display:none;direction:rtl;font-size:12px;max-height:calc(100% - 60px);overflow:auto;color:#d1d4dc}
#fvgpanel .hd{display:flex;justify-content:space-between;align-items:center;font-weight:700;margin-bottom:6px}
#fvgpanel .sec{margin:8px 0 3px;color:#9aa4b2}
#fvgpanel table{border-collapse:collapse;width:100%}
#fvgpanel td{padding:2px 3px;text-align:right}
#fvgpanel input[type=color]{width:40px;height:22px;padding:0;border:1px solid #363a45;background:none;border-radius:4px}
#fvgpanel input[type=range]{width:110px;vertical-align:middle}
#fvgpanel button.pb{background:#2a2e39;border:1px solid #363a45;color:#d1d4dc;border-radius:6px;padding:3px 7px;margin:2px 2px 2px 0;cursor:pointer}
#fvgpanel button.pb.on{background:#2962ff;border-color:#2962ff;color:#fff}
#fvgpanel .x{background:#2a2e39;border:1px solid #363a45;color:#d1d4dc;border-radius:4px;width:22px;height:20px;cursor:pointer}`;
document.head.appendChild(css);
const box=document.createElement('div');box.id='fvgpanel';
box.innerHTML=`<div class="hd"><span>📦 ألوان وحدود الفجوات</span><button class="x" id="fvgx">×</button></div>
<div class="sec">اللون والتعبئة</div>
<table><tr><th></th><th>التعبئة</th><th>الحد</th></tr>
<tr><td>صاعدة</td><td><input type="color" data-f="bull"></td><td><input type="color" data-b="bull"></td></tr>
<tr><td>هابطة</td><td><input type="color" data-f="bear"></td><td><input type="color" data-b="bear"></td></tr>
<tr><td>معكوسة</td><td><input type="color" data-f="inv"></td><td><input type="color" data-b="inv"></td></tr></table>
<div class="sec">شفافية التعبئة <span id="fvgav"></span></div><input type="range" id="fvga" min="0" max="60" step="1">
<div class="sec">سُمك الحد</div><div id="fvgw"></div>
<div class="sec">أوضاع جاهزة</div><div id="fvgp"></div>
<div class="sec">عدد الفجوات المعروضة <input type="number" id="fvgmax" min="1" max="40" step="1" style="width:56px"></div>
<div style="margin-top:7px"><button class="pb" id="fvgreset">↺ رجّع الافتراضي</button></div>
<div class="sec" style="color:#8b95a5;line-height:1.6">الحد هو اللي بيفصل الفجوة عن الشمعة. التعبئة خليها خفيفة عشان الشارت يفضل مقروء. أداة رسم فقط، من غير ميزة مقاسة.</div>`;
let mounted=false;
function mount(){if(mounted)return;const w=document.getElementById('chartwrap');if(!w)return;w.appendChild(box);mounted=true;
 box.querySelector('#fvgx').onclick=()=>{box.style.display='none'};
 box.querySelectorAll('input[type=color]').forEach(i=>{i.oninput=()=>{
   if(i.dataset.f)cfg.fills[i.dataset.f]=i.value; else cfg.borders[i.dataset.b]=i.value;
   cfg.preset='';save();syncP();try{render()}catch(e){}}});
 box.querySelector('#fvga').oninput=e=>{cfg.alpha=+e.target.value/100;save();syncP();try{render()}catch(e){}};
 box.querySelector('#fvgmax').onchange=e=>{cfg.max=Math.max(1,Math.min(40,+e.target.value||14));save();try{render()}catch(e){}};
 box.querySelector('#fvgreset').onclick=()=>{applyPreset('افتراضي')};
}
function syncP(){
 if(!mounted)return;
 box.querySelectorAll('input[type=color]').forEach(i=>{
  i.value=i.dataset.f?FILL(i.dataset.f):BORD(i.dataset.b)});
 box.querySelector('#fvga').value=Math.round(cfg.alpha*100);
 box.querySelector('#fvgav').textContent=Math.round(cfg.alpha*100)+'%';
 box.querySelector('#fvgw').innerHTML=[1,2,3,4].map(n=>`<button class="pb${BW()===n?' on':''}" data-w="${n}">${n}</button>`).join('');
 box.querySelector('#fvgp').innerHTML=Object.keys(PRESETS).map(k=>`<button class="pb${cfg.preset===k?' on':''}" data-p="${k}">${k}</button>`).join('');
 box.querySelector('#fvgmax').value=cfg.max;
}
function applyPreset(k){
 const p=PRESETS[k];if(!p)return;
 cfg.fills=Object.assign({},p.fills);cfg.borders=Object.assign({},p.borders);cfg.alpha=p.alpha;cfg.bw=p.bw;cfg.preset=k;
 save();syncP();try{render()}catch(e){}
}
box.addEventListener('click',e=>{
 const t=e.target.closest('button');if(!t)return;
 if(t.dataset.p)return applyPreset(t.dataset.p);
 if(t.dataset.w){cfg.bw=+t.dataset.w;cfg.preset='';save();syncP();try{render()}catch(e){}}
});
function togglePanel(){
 mount();if(!mounted)return;
 /* one panel at a time: hide the aspects and planet-levels panels so they never stack */
 ['aspanel','plpanel'].forEach(id=>{const p=document.getElementById(id);if(p)p.style.display='none'});
 box.style.display=box.style.display==='block'?'none':'block';
 syncP();
}
addToggle();
try{window.__fvg={zones:()=>build(),cfg};}catch(e){}
})();
