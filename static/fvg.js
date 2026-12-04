/* FVG zones on the chart: fair value gaps, three states.
   Bullish FVG (low[i] > high[i-2]) -> green.  Bearish FVG (high[i] < low[i-2]) -> red.
   When price closes through the gap the other way it inverts (IFVG) -> blue, drawn from the
   inverting bar forward until price closes back through it.
   Charting tool only: our own test found no predictive edge in these zones (2026-12-04).
   Off by default; toggle in the indicators panel. */
(function(){
if(!window.chart||typeof render!=='function')return;
const defCfg={on:false,max:14,extend:true,alpha:.16};
let cfg=Object.assign({},defCfg,(function(){try{return LS('egx_fvg',{})}catch(e){return {}}})());
const save=()=>{try{SV('egx_fvg',cfg)}catch(e){}};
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
const COL={bull:'#26a69a',bear:'#ef5350',inv:'#2962ff'};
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
      const col=f.dir>0?COL.bull:COL.bear;
      c.fillStyle=col;c.globalAlpha=cfg.alpha;c.fillRect(x0,top,Math.max(1,x1-x0),hh);
      c.globalAlpha=.9;c.strokeStyle=col;c.lineWidth=1;c.strokeRect(x0,top,Math.max(1,x1-x0),hh);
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
      c.fillStyle=f.dir>0?COL.bull:COL.bear;c.globalAlpha=cfg.alpha*0.5;
      c.fillRect(xa,top,Math.max(1,xb-xa),hh);c.globalAlpha=1;
    }
    const xi=xb, xend=(f.invEnd!=null?Xc(f.invEnd):(cfg.extend?w:Xc(Math.min(last,f.invAt+30))));
    if(xi==null||xend==null||xend<0)continue;
    c.fillStyle=COL.inv;c.globalAlpha=cfg.alpha;c.fillRect(xi,top,Math.max(1,xend-xi),hh);
    c.globalAlpha=.95;c.strokeStyle=COL.inv;c.lineWidth=1;c.strokeRect(xi,top,Math.max(1,xend-xi),hh);
    c.globalAlpha=1;
    if(xend-xi>34&&f.invEnd==null){
      c.fillStyle=COL.inv;c.font='10px system-ui';c.textAlign='left';c.textBaseline='top';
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
  lab.innerHTML='<input type="checkbox" data-i="fvg"> ð¦ ÙØ¬ÙØ§Øª FVG';
  host.appendChild(lab);
  const inp=lab.querySelector('input');
  inp.checked=on();
  inp.onchange=()=>{S.tgl.fvg=inp.checked;try{SV('egx_tgl',S.tgl)}catch(e){}try{render()}catch(e){}};
}
addToggle();
try{window.__fvg={zones:()=>build(),cfg};}catch(e){}
})();
