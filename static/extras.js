/* Chart type (candles / Heikin Ashi / line / area) and Technical Summary gauge. Free, all client-side. */
(function(){
const $=id=>document.getElementById(id);
const top=$('top'),ref=$('indbtn');
/* ---------- chart type ---------- */
let CT=(function(){try{return localStorage.getItem('egx_ctype')||'candle'}catch(e){return'candle'}})(),ln=null;
const OFF='rgba(0,0,0,0)';
function ha(b){const o=[];let po=null,pc=null;b.forEach(x=>{const c=(x.open+x.high+x.low+x.close)/4;const op=po==null?(x.open+x.close)/2:(po+pc)/2;o.push({time:x.time,open:op,high:Math.max(x.high,op,c),low:Math.min(x.low,op,c),close:c});po=op;pc=c});return o}
const UP='#26a69a',DN='#ef5350',EXS=[];
function ctApply(){
 const had=EXS.length;
 EXS.splice(0).forEach(x=>{try{chart.removeSeries(x)}catch(e){}});ln=null;
 const B=S.bars,addX=x=>{EXS.push(x);return x};
 /* bar colours follow the two codes set in the indicator panel */
 const U=(typeof S!=='undefined'&&S.bcol&&S.bcol.up)||UP,D=(typeof S!=='undefined'&&S.bcol&&S.bcol.dn)||DN;
 const hide=()=>cs.applyOptions({upColor:OFF,downColor:OFF,wickUpColor:OFF,wickDownColor:OFF,borderUpColor:OFF,borderDownColor:OFF,borderVisible:false,priceLineVisible:false,lastValueVisible:false});
 /* Close-only is a standing preference: both the candle type and the OHLC-bar type draw closes only.
    The candle series is already drawn close-only by applyBars, so only the bar type needs building here.
    Removing an extra series leaves the chart blank until the main series is re-applied, so re-apply it once. */
 if(typeof S!=='undefined'&&S.bstyle==='close'&&(CT==='candle'||CT==='bars')){
  if(CT==='candle'){if(had)setTimeout(()=>{try{_ab(true)}catch(e){}},0);return}
  let mn=Infinity,mx=-Infinity;for(const b of B){if(b.low<mn)mn=b.low;if(b.high>mx)mx=b.high}
  const eps=Math.max((mx-mn)/80,Math.abs(mx||1)*1e-6);
  hide();
  const lb=addX(chart.addBarSeries({thinBars:true,priceLineVisible:true,lastValueVisible:true}));
  lb.setData(B.map((b,i)=>{const up=i===0?true:b.close>=B[i-1].close;return{time:b.time,open:b.close,high:b.close+eps,low:b.close-eps,close:b.close,color:up?U:D}}));
  return;
 }
 const raw=B.map(({time,open,high,low,close})=>({time,open,high,low,close}));
 cs.applyOptions({upColor:U,downColor:D,wickUpColor:U,wickDownColor:D,borderUpColor:U,borderDownColor:D,borderVisible:false,wickVisible:true,priceLineVisible:true,lastValueVisible:true});
 if(CT==='candle'){cs.setData(raw);return}
 if(CT==='ha'){cs.setData(ha(B));return}
 if(CT==='hollow'){cs.applyOptions({borderVisible:true});cs.setData(B.map(b=>b.close>=b.open?{time:b.time,open:b.open,high:b.high,low:b.low,close:b.close,color:OFF,borderColor:U,wickColor:U}:{time:b.time,open:b.open,high:b.high,low:b.low,close:b.close,color:D,borderColor:D,wickColor:D}));return}
 if(CT==='vcandle'){const v=B.map(b=>b.value||0),mx=Math.max(...v.slice(-300),1);cs.setData(B.map(b=>{const a=(0.25+0.75*Math.min(1,(b.value||0)/mx*2)).toFixed(2),up=b.close>=b.open,c=up?'38,166,154':'239,83,80';return{time:b.time,open:b.open,high:b.high,low:b.low,close:b.close,color:'rgba('+c+','+a+')',wickColor:'rgb('+c+')',borderColor:'rgb('+c+')'}}));return}
 if(CT==='hilo'){cs.applyOptions({upColor:'#2962ff',downColor:'#2962ff',wickUpColor:OFF,wickDownColor:OFF,borderVisible:false});cs.setData(B.map(b=>({time:b.time,open:b.low,high:b.high,low:b.low,close:b.high})));return}
 hide();cs.setData(raw);
 const C=B.map(b=>({time:b.time,value:b.close}));
 if(CT==='bars'){ln=addX(chart.addBarSeries({upColor:U,downColor:D,thinBars:false}));ln.setData(raw)}
 else if(CT==='line'){ln=addX(chart.addLineSeries({color:'#2962ff',lineWidth:2,priceLineVisible:true,lastValueVisible:true}));ln.setData(C)}
 else if(CT==='linem'){ln=addX(chart.addLineSeries({color:'#2962ff',lineWidth:2,pointMarkersVisible:true,priceLineVisible:true,lastValueVisible:true}));ln.setData(C)}
 else if(CT==='step'){ln=addX(chart.addLineSeries({color:'#2962ff',lineWidth:2,lineType:1,priceLineVisible:true,lastValueVisible:true}));ln.setData(C)}
 else if(CT==='area'){ln=addX(chart.addAreaSeries({lineColor:'#2962ff',topColor:'rgba(41,98,255,.35)',bottomColor:'rgba(41,98,255,.02)',lineWidth:2}));ln.setData(C)}
 else if(CT==='hlc'){ln=addX(chart.addAreaSeries({lineColor:'#2962ff',topColor:'rgba(41,98,255,.25)',bottomColor:'rgba(41,98,255,.02)',lineWidth:2}));ln.setData(C);
  [['high',U],['low',D]].forEach(k=>{const l=addX(chart.addLineSeries({color:k[1],lineWidth:1,priceLineVisible:false,lastValueVisible:false,crosshairMarkerVisible:false}));l.setData(B.map(b=>({time:b.time,value:b[k[0]]})))})}
 else if(CT==='base'){const cl=B.slice(-150).map(b=>b.close),bv=(Math.max(...cl)+Math.min(...cl))/2;ln=addX(chart.addBaselineSeries({baseValue:{type:'price',price:bv},topLineColor:U,topFillColor1:'rgba(212,175,55,.3)',topFillColor2:'rgba(212,175,55,.02)',bottomLineColor:D,bottomFillColor1:'rgba(139,26,26,.02)',bottomFillColor2:'rgba(139,26,26,.3)',lineWidth:2}));ln.setData(C)}
 else if(CT==='col'){ln=addX(chart.addHistogramSeries({priceLineVisible:true,lastValueVisible:true,base:Math.min(...B.slice(-150).map(b=>b.low))*0.98}));ln.setData(B.map((b,i)=>({time:b.time,value:b.close,color:b.close>=(i?B[i-1].close:b.open)?U:D})))}
}
const _ab=applyBars;applyBars=function(){const r=_ab.apply(this,arguments);try{ctApply()}catch(e){}return r};

/* ---------- non-time charts (Renko, Line Break, Range) in a window ---------- */
function atr(B,n=14){let s=0,k=0;for(let i=Math.max(1,B.length-n);i<B.length;i++){s+=Math.max(B[i].high-B[i].low,Math.abs(B[i].high-B[i-1].close),Math.abs(B[i].low-B[i-1].close));k++}return k?s/k:1}
function renko(B,sz){const c=B.map(b=>b.close),o=[];let top=Math.round(c[0]/sz)*sz,bot=top;let last={o:top,c:top};let hi=top,lo=top;
 for(let i=1;i<c.length;i++){const p=c[i];for(let g=0;g<500;g++){if(p>=hi+sz){o.push({o:hi,c:hi+sz});lo=hi;hi=hi+sz}else if(p<=lo-sz){o.push({o:lo,c:lo-sz});hi=lo;lo=lo-sz}else break}}
 return o}
function lbreak(B,n=3){const c=B.map(b=>b.close),L=[];L.push({o:c[0],c:c[0]});let started=false;
 for(let i=1;i<c.length;i++){const p=c[i],l=L[L.length-1];if(!started){if(p===l.c)continue;L[0]={o:l.c,c:p};started=true;continue}
  const up=l.c>l.o,ref=L.slice(-n),hiX=Math.max(...ref.map(x=>Math.max(x.o,x.c))),loX=Math.min(...ref.map(x=>Math.min(x.o,x.c)));
  if(up){if(p>l.c)L.push({o:l.c,c:p});else if(p<loX)L.push({o:l.o,c:p})}else{if(p<l.c)L.push({o:l.c,c:p});else if(p>hiX)L.push({o:l.o,c:p})}}
 return L}
function rangeBars(B,R){const c=B.map(b=>b.close),o=[];let op=c[0],h=op,l=op;for(let i=1;i<c.length;i++){const p=c[i];h=Math.max(h,p);l=Math.min(l,p);for(let g=0;g<500&&h-l>=R;g++){const up=p>=(h+l)/2&&p>op||p>=h;const cl=up?l+R:h-R;o.push({o:op,h:up?cl:h,l:up?l:cl,c:cl});op=cl;h=Math.max(op,p);l=Math.min(op,p);if(Math.abs(h-l)<R)break}}return o}
let NTT='renko';
function nonTime(t){NTT=t||NTT;let m=document.getElementById('ntwin');if(m)m.remove();
 m=document.createElement('div');m.id='ntwin';m.style.cssText='position:fixed;inset:0;z-index:85;background:#000b;display:flex;align-items:center;justify-content:center';m.onclick=e=>{if(e.target===m)m.remove()};document.body.appendChild(m);
 const B=S.bars,a=atr(B),def=NTT==='range'?a*0.5:a;
 const box=document.createElement('div');box.style.cssText='background:#1e222d;border:1px solid #2a2e39;border-radius:12px;padding:12px;width:min(900px,96vw);direction:rtl;color:#d1d4dc;font-size:13px';
 box.innerHTML=`<div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap"><b>${S.sym}</b>`+[['renko','Renko'],['lb','Line Break (3)'],['range','Range']].map(x=>`<button data-t="${x[0]}" style="padding:4px 10px;border-radius:6px;border:1px solid #2a2e39;background:${x[0]===NTT?'#2962ff':'#131722'};color:#fff;cursor:pointer">${x[1]}</button>`).join('')+`<span style="margin-right:auto"></span><label id="szl">حجم الطوبة/النطاق <input id="ntsz" type="number" step="0.01" value="${def.toFixed(2)}" style="width:80px;background:#131722;color:#fff;border:1px solid #2a2e39;border-radius:6px;padding:4px"></label><button id="ntx" style="background:none;border:0;color:#fff;font-size:18px;cursor:pointer">✕</button></div><div id="ntc" style="height:460px;margin-top:8px"></div><div style="color:#787b86;font-size:11px;line-height:1.6;margin-top:6px">رسم مش مرتبط بالوقت (الشموع بتتولد من حركة السعر على الإغلاق بس، فهو تقريبي لـ Range). المحور الأفقي ترتيب الطوب مش تاريخ. الافتراضي = متوسط المدى الحقيقي ATR14 للإطار الحالي. الرسومات والمؤشرات مش بتظهر هنا.</div>`;
 m.appendChild(box);
 const cc=LightweightCharts.createChart(box.querySelector('#ntc'),{layout:{background:{color:'#131722'},textColor:'#d1d4dc'},grid:{vertLines:{color:'#1e222d'},horzLines:{color:'#1e222d'}},timeScale:{visible:false,rightOffset:3},rightPriceScale:{borderColor:'#2a2e39'}});
 const sr=cc.addCandlestickSeries({upColor:UP,downColor:DN,borderVisible:false,wickUpColor:UP,wickDownColor:DN});
 const go=()=>{const sz=Math.max(+box.querySelector('#ntsz').value||def,0.0001);let L;
  if(NTT==='renko')L=renko(B,sz).map(x=>({open:x.o,close:x.c,high:Math.max(x.o,x.c),low:Math.min(x.o,x.c)}));
  else if(NTT==='lb')L=lbreak(B,3).map(x=>({open:x.o,close:x.c,high:Math.max(x.o,x.c),low:Math.min(x.o,x.c)}));
  else L=rangeBars(B,sz).map(x=>({open:x.o,close:x.c,high:x.h,low:x.l}));
  box.querySelector('#szl').style.display=NTT==='lb'?'none':'';
  sr.setData(L.slice(-600).map((x,i)=>({time:1700000000+i*86400,...x})));cc.timeScale().fitContent();
  if(!L.length)box.querySelector('#ntc').insertAdjacentHTML('afterbegin','<div style="position:absolute;color:#ef5350;padding:8px;z-index:2">مفيش طوب كفاية، صغّر الحجم</div>')};
 box.querySelectorAll('[data-t]').forEach(b=>b.onclick=()=>{NTT=b.dataset.t;nonTime(NTT)});box.querySelector('#ntx').onclick=()=>m.remove();box.querySelector('#ntsz').onchange=go;go()}

/* ---------- volume footprint (approximation from 15-minute bars) ---------- */
const fmtV=v=>v>=1e6?(v/1e6).toFixed(1)+'M':v>=1e3?(v/1e3).toFixed(0)+'K':String(Math.round(v));
function footCalc(B,ND,ROWS,auc){
 const dayOf=t=>new Date(t*1000).toLocaleDateString('en-CA',{timeZone:'Africa/Cairo'});
 const days={};B.forEach(b=>{(days[dayOf(b.time)]=days[dayOf(b.time)]||[]).push(b)});
 const keys=Object.keys(days).sort();
  const ks=keys.slice(-ND),D=ks.map(k=>days[k]);
  const hi=Math.max(...D.flat().map(b=>b.high)),lo=Math.min(...D.flat().map(b=>b.low)),step=(hi-lo)/ROWS||1;
  const cols=D.map((bars,di)=>{const cells=new Array(ROWS).fill(0).map(()=>({v:0,up:0,dn:0}));
   bars.forEach((b,bi)=>{const v=b.value||0;if(!v)return;let a=Math.max(0,Math.floor((b.low-lo)/step)),z=Math.min(ROWS-1,Math.floor((b.high-lo)/step));if(auc&&bi===bars.length-1&&new Date(b.time*1000).toLocaleTimeString('en-GB',{timeZone:'Africa/Cairo',hour:'2-digit',minute:'2-digit'})>='14:15'){a=z=Math.max(0,Math.min(ROWS-1,Math.floor((b.close-lo)/step)))}const n=z-a+1;for(let r=a;r<=z;r++){const x=v/n;cells[r].v+=x;(b.close>=b.open?cells[r].up+=x:cells[r].dn+=x)}});
   const o=bars[0].open,c=bars[bars.length-1].close,h=Math.max(...bars.map(b=>b.high)),l=Math.min(...bars.map(b=>b.low)),tot=cells.reduce((p,q)=>p+q.v,0),dl=cells.reduce((p,q)=>p+q.up-q.dn,0);
   let poc=0;cells.forEach((q,i)=>{if(q.v>cells[poc].v)poc=i});return{k:ks[di],cells,o,c,h,l,tot,dl,poc}});
 return{ks,lo,hi,step,cols}}
window.EGXFootCalc=footCalc;
async function footprint(){
 let m=document.getElementById('ftwin');if(m)m.remove();
 m=document.createElement('div');m.id='ftwin';m.style.cssText='position:fixed;inset:0;z-index:85;background:#000b;display:flex;align-items:center;justify-content:center';m.onclick=e=>{if(e.target===m)m.remove()};document.body.appendChild(m);
 const box=document.createElement('div');box.style.cssText='background:#1e222d;border:1px solid #2a2e39;border-radius:12px;padding:12px;width:min(1000px,97vw);direction:rtl;color:#d1d4dc;font-size:13px';m.appendChild(box);
 box.innerHTML='<div style="padding:20px">...جاري تحميل شموع 15 دقيقة لـ '+S.sym+'</div>';
 let B;try{const j=await(await fetch('/api/bars/'+S.sym+'?tf=15')).json();B=j.bars}catch(e){}
 if(!B||B.length<30){box.innerHTML='<div style="padding:20px;color:#ef5350">مفيش بيانات 15 دقيقة كفاية للسهم ده <button id="fx">✕</button></div>';box.querySelector('#fx').onclick=()=>m.remove();return}
 const dayOf=t=>new Date(t*1000).toLocaleDateString('en-CA',{timeZone:'Africa/Cairo'});
 const days={};B.forEach(b=>{(days[dayOf(b.time)]=days[dayOf(b.time)]||[]).push(b)});
 const keys=Object.keys(days).sort();let ND=8,ROWS=22,AUC=true;
 const draw=()=>{
  const R=footCalc(B,ND,ROWS,AUC),ks=R.ks,lo=R.lo,hi=R.hi,step=R.step,cols=R.cols;
  const mx=Math.max(...cols.flatMap(c=>c.cells.map(q=>q.v)),1);
  const W=980,H=520,PL=56,PT=34,cw=(W-PL-8)/ND,rh=(H-PT-8)/ROWS;
  const cv=box.querySelector('canvas');cv.width=W*2;cv.height=H*2;const x=cv.getContext('2d');x.scale(2,2);x.fillStyle='#131722';x.fillRect(0,0,W,H);x.direction='ltr';
  x.font='10px sans-serif';x.fillStyle='#787b86';x.textAlign='right';for(let r=0;r<=ROWS;r+=2){const p=lo+r*step,y=PT+(ROWS-r)*rh;x.fillText(p.toFixed(2),PL-4,y+3);x.strokeStyle='#1e222d';x.beginPath();x.moveTo(PL,y);x.lineTo(W,y);x.stroke()}
  cols.forEach((c,i)=>{const x0=PL+i*cw+3,w=cw-6;
   c.cells.forEach((q,r)=>{if(!q.v)return;const y=PT+(ROWS-1-r)*rh,a=0.12+0.78*q.v/mx,net=q.up>=q.dn;x.fillStyle=net?`rgba(38,166,154,${a})`:`rgba(239,83,80,${a})`;x.fillRect(x0,y+0.5,w,rh-1);
    if(r===c.poc){x.strokeStyle='#ffeb3b';x.lineWidth=1.5;x.strokeRect(x0,y+0.5,w,rh-1);x.lineWidth=1}
    if(rh>=13&&w>50){x.fillStyle='#fff';x.textAlign='center';x.fillText(fmtV(q.v),x0+w/2,y+rh/2+3)}});
   const yv=p=>PT+(ROWS-(p-lo)/step)*rh;x.strokeStyle=c.c>=c.o?'#26a69a':'#ef5350';x.lineWidth=2;x.beginPath();x.moveTo(x0+w+1,yv(c.h));x.lineTo(x0+w+1,yv(c.l));x.stroke();x.lineWidth=1;
   x.fillStyle='#d1d4dc';x.textAlign='center';x.font='11px sans-serif';x.fillText(c.k.slice(5),x0+w/2,14);x.font='10px sans-serif';x.fillStyle=c.dl>=0?'#26a69a':'#ef5350';x.fillText('Δ '+(c.dl>=0?'+':'')+fmtV(c.dl)+' | '+fmtV(c.tot),x0+w/2,27)});
 };
 box.innerHTML=`<div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap"><b>👣 بصمة حجم التداول (تقريبية): ${S.sym}</b><span style="margin-right:auto"></span><label>أيام <select id="fnd" style="background:#131722;color:#fff;border:1px solid #2a2e39;border-radius:6px;padding:3px"><option>5</option><option selected>8</option><option>12</option></select></label><label>مستويات <select id="frw" style="background:#131722;color:#fff;border:1px solid #2a2e39;border-radius:6px;padding:3px"><option>14</option><option selected>22</option><option>30</option></select></label><label title="شمعة 14:15 هي مزاد الإغلاق وبتتنفذ على سعر واحد"><input type="checkbox" id="fauc" checked> شمعة المزاد (14:15) على سعر الإغلاق</label><button id="fx" style="background:none;border:0;color:#fff;font-size:18px;cursor:pointer">✕</button></div><div style="overflow:auto"><canvas style="width:980px;height:520px;max-width:none;display:block"></canvas></div><div style="color:#ef9a9a;font-size:12px;line-height:1.7;margin-top:6px">⚠️ دي مش بصمة حقيقية: الـ Footprint الحقيقي محتاج بيانات صفقات (bid/ask) لكل سعر وده مش متاح ببلاش. اللي معروض: حجم كل يوم متوزع على مستويات السعر من شموع 15 دقيقة (موزّع بالتساوي على مدى كل شمعة، ما عدا شمعة المزاد الأخيرة 14:15 اللي بتتحط كلها على سعر الإغلاق وتقدر تقفل ده من المربع فوق)، واللون = اتجاه شموع الـ15 دقيقة (أخضر صاعدة / أحمر هابطة) مش شراء/بيع فعلي. Δ = فرق حجم الصاعدة والهابطة (تقدير). الإطار الأصفر = أعلى حجم (POC). آخر ~حوالي 100 يوم بس متاحة.</div>`;
 box.querySelector('#fx').onclick=()=>m.remove();box.querySelector('#fauc').onchange=e=>{AUC=e.target.checked;draw()};box.querySelector('#fnd').onchange=e=>{ND=+e.target.value;draw()};box.querySelector('#frw').onchange=e=>{ROWS=+e.target.value;draw()};draw()}
const sel=document.createElement('select');sel.id='ctype';sel.title='نوع الشارت';sel.className='tbtn';
sel.style.cssText='background:var(--bg2,#1e222d);color:var(--txt,#d1d4dc);border:1px solid #2a2e39;border-radius:4px;padding:5px 4px;font:inherit';
[['candle','🕯 شموع'],['hollow','🕯 شموع مفرغة'],['vcandle','🕯 شموع بالحجم'],['ha','🕯 هايكن آشي'],['bars','📊 أعمدة OHLC'],['hilo','▮ High-Low'],['line','📈 خط'],['linem','📈 خط بنقاط'],['step','📈 خط درجات'],['area','📈 مساحة'],['hlc','📈 مساحة HLC'],['base','📈 Baseline'],['col','▮ أعمدة (إغلاق)'],['_renko','🧱 Renko (نافذة)'],['_lb','🧱 Line Break (نافذة)'],['_range','🧱 Range (نافذة)'],['_foot','👣 بصمة الحجم (تقريبي)']].forEach(x=>{const o=document.createElement('option');o.value=x[0];o.textContent=x[1];sel.appendChild(o)});
if(![...sel.options].some(o=>o.value===CT))CT='candle';sel.value=CT;sel.onchange=()=>{if(sel.value[0]==='_'){const t=sel.value.slice(1);sel.value=CT;if(t==='foot')footprint();else nonTime(t);return}CT=sel.value;try{localStorage.setItem('egx_ctype',CT)}catch(e){}ctApply();if(typeof dirty!=='undefined')dirty=true};
top.insertBefore(sel,ref);
setTimeout(()=>{try{if(S.bars&&S.bars.length)ctApply()}catch(e){}},1500);
/* ---------- technical summary ---------- */
const SMA=(a,n)=>{const o=[];for(let i=0;i<a.length;i++){if(i<n-1){o.push(null);continue}let s=0;for(let j=i-n+1;j<=i;j++)s+=a[j];o.push(s/n)}return o};
const EMA=(a,n)=>{const k=2/(n+1);let e=null;return a.map((v,i)=>{e=e==null?v:v*k+e*(1-k);return e})};
const last=a=>a[a.length-1];
function rsi(c,n=14){let g=0,l=0;for(let i=1;i<=n;i++){const d=c[i]-c[i-1];d>0?g+=d:l-=d}g/=n;l/=n;for(let i=n+1;i<c.length;i++){const d=c[i]-c[i-1];g=(g*(n-1)+Math.max(d,0))/n;l=(l*(n-1)+Math.max(-d,0))/n}return l===0?100:100-100/(1+g/l)}
function indicators(B){
 const c=B.map(b=>b.close),h=B.map(b=>b.high),l=B.map(b=>b.low),n=c.length,P=last(c);
 const osc=[],ma=[];
 const v=(name,val,sig)=>osc.push({name,val,sig});
 const r=rsi(c);v('RSI (14)',r,r<30?1:r>70?-1:0);
 // stochastic 14,3
 const K=[];for(let i=13;i<n;i++){const hh=Math.max(...h.slice(i-13,i+1)),ll=Math.min(...l.slice(i-13,i+1));K.push(hh===ll?50:100*(c[i]-ll)/(hh-ll))}
 const Kd=SMA(K,3),k=last(K),d=last(Kd);v('Stochastic %K',k,(k<20&&d!=null&&k>d)?1:(k>80&&d!=null&&k<d)?-1:0);
 // CCI 20
 const tp=B.map((b,i)=>(h[i]+l[i]+c[i])/3),sm=SMA(tp,20),i0=n-1;let md=0;for(let j=i0-19;j<=i0;j++)md+=Math.abs(tp[j]-sm[i0]);md/=20;const cci=md?(tp[i0]-sm[i0])/(0.015*md):0;v('CCI (20)',cci,cci<-100?1:cci>100?-1:0);
 // ADX 14
 let tr=[],pd=[],md2=[];for(let i=1;i<n;i++){const up=h[i]-h[i-1],dn=l[i-1]-l[i];pd.push(up>dn&&up>0?up:0);md2.push(dn>up&&dn>0?dn:0);tr.push(Math.max(h[i]-l[i],Math.abs(h[i]-c[i-1]),Math.abs(l[i]-c[i-1])))}
 const W=a=>{let s=a.slice(0,14).reduce((x,y)=>x+y,0);const o=[s];for(let i=14;i<a.length;i++){s=s-s/14+a[i];o.push(s)}return o};
 const T=W(tr),PD=W(pd),MD=W(md2);const DX=T.map((t,i)=>{const p=100*PD[i]/t,m=100*MD[i]/t;return{p,m,dx:p+m?100*Math.abs(p-m)/(p+m):0}});
 const adxA=SMA(DX.map(x=>x.dx),14).filter(x=>x!=null),adx=last(adxA)||0,lp=last(DX).p,lm=last(DX).m;v('ADX (14)',adx,adx>20?(lp>lm?1:-1):0);
 // awesome osc
 const mid=B.map((b,i)=>(h[i]+l[i])/2),ao=last(SMA(mid,5))-last(SMA(mid,34)),ao1=SMA(mid,5)[n-2]-SMA(mid,34)[n-2];v('Awesome Osc.',ao,ao>0&&ao>ao1?1:ao<0&&ao<ao1?-1:0);
 // momentum 10
 const mom=P-c[n-11];v('Momentum (10)',mom,mom>0?1:mom<0?-1:0);
 // MACD
 const e12=EMA(c,12),e26=EMA(c,26),mc=e12.map((x,i)=>x-e26[i]),sg=EMA(mc,9),mcv=last(mc),sgv=last(sg);v('MACD (12,26)',mcv,mcv>sgv?1:mcv<sgv?-1:0);
 // williams %R
 const hh=Math.max(...h.slice(-14)),ll=Math.min(...l.slice(-14)),wr=hh===ll?-50:-100*(hh-c[n-1])/(hh-ll);v('Williams %R',wr,wr<-80?1:wr>-20?-1:0);
 [10,20,30,50,100,200].forEach(p=>{if(n>p){const s=last(SMA(c,p));ma.push({name:'SMA '+p,val:s,sig:P>s?1:-1});const e=last(EMA(c,p));ma.push({name:'EMA '+p,val:e,sig:P>e?1:-1})}});
 return{osc,ma,price:P}}
const cnt=a=>({buy:a.filter(x=>x.sig>0).length,sell:a.filter(x=>x.sig<0).length,neu:a.filter(x=>x.sig===0).length});
const score=a=>{const t=a.length||1;return(a.filter(x=>x.sig>0).length-a.filter(x=>x.sig<0).length)/t};
const lab=s=>s<=-.5?'بيع قوي':s<-.1?'بيع':s<.1?'محايد':s<.5?'شراء':'شراء قوي';
const col=s=>s<-.1?'#ef5350':s>.1?'#26a69a':'#9aa0ad';
function gauge(title,s,c){const ang=(-90+90*Math.max(-1,Math.min(1,s))+90)*Math.PI/180-Math.PI/2; // -90..90 deg from vertical
 const a=s*90,rad=a*Math.PI/180,nx=60+42*Math.sin(rad),ny=60-42*Math.cos(rad);
 const seg=(f,t,cl)=>{const p=d=>{const r=(d)*Math.PI/180;return[60+50*Math.sin(r),60-50*Math.cos(r)]};const A=p(f),B=p(t);return`<path d="M${A[0]} ${A[1]} A50 50 0 0 1 ${B[0]} ${B[1]}" stroke="${cl}" stroke-width="9" fill="none"/>`};
 return`<div style="text-align:center;flex:1;min-width:100px"><div style="color:#9aa0ad;font-size:12px">${title}</div><svg viewBox="0 0 120 72" style="width:100%;max-width:140px">${seg(-90,-54,'#ef5350')}${seg(-54,-18,'#e57373')}${seg(-18,18,'#787b86')}${seg(18,54,'#4db6ac')}${seg(54,90,'#26a69a')}<line x1="60" y1="60" x2="${nx}" y2="${ny}" stroke="#fff" stroke-width="2.5" stroke-linecap="round"/><circle cx="60" cy="60" r="4" fill="#fff"/></svg><div style="font-weight:700;color:${col(s)}">${lab(s)}</div><div style="font-size:11px;color:#9aa0ad">بيع ${c.sell} · محايد ${c.neu} · شراء ${c.buy}</div></div>`}
const TFS=[['15','15 د'],['60','1 س'],['240','4 س'],['D','يوم'],['W','أسبوع']];
let tfSel='D';
function tbl(a){return'<table style="width:100%;border-collapse:collapse;font-size:12px">'+a.map(x=>`<tr style="border-top:1px solid #2a2e39"><td style="padding:3px 4px">${x.name}</td><td style="text-align:left;direction:ltr;color:#9aa0ad">${x.val==null?'':(+x.val).toFixed(2)}</td><td style="text-align:left;width:60px;color:${x.sig>0?'#26a69a':x.sig<0?'#ef5350':'#9aa0ad'}">${x.sig>0?'شراء':x.sig<0?'بيع':'محايد'}</td></tr>`).join('')+'</table>'}
async function open(){
 let m=$('tsum');if(m){m.remove();return}
 m=document.createElement('div');m.id='tsum';m.style.cssText='position:fixed;inset:0;z-index:85;background:#000a;display:flex;align-items:center;justify-content:center';
 m.onclick=e=>{if(e.target===m)m.remove()};document.body.appendChild(m);
 const draw=async()=>{
  const sym=S.sym;m.innerHTML='<div style="background:#1e222d;border:1px solid #2a2e39;border-radius:12px;padding:16px;color:#d1d4dc;direction:rtl">...جاري الحساب</div>';
  let B;try{const r=await fetch('/api/bars/'+sym+'?tf='+tfSel);const j=await r.json();B=j.bars}catch(e){}
  if(!B||B.length<60){m.innerHTML='<div style="background:#1e222d;border-radius:12px;padding:16px;color:#ef5350;direction:rtl">مفيش بيانات كفاية للإطار ده <button id="tsx" style="margin-right:12px">✕</button></div>';$('tsx').onclick=()=>m.remove();return}
  const I=indicators(B),all=I.osc.concat(I.ma),co=cnt(I.osc),cm=cnt(I.ma),ca=cnt(all);
  m.innerHTML=`<div style="background:#1e222d;border:1px solid #2a2e39;border-radius:12px;padding:14px 16px;width:min(560px,94vw);max-height:90vh;overflow:auto;direction:rtl;color:#d1d4dc">
  <div style="display:flex;justify-content:space-between;align-items:center"><b>🎯 الملخص الفني: ${sym}</b><button id="tsx" style="background:none;border:0;color:#fff;font-size:18px;cursor:pointer">✕</button></div>
  <div style="display:flex;gap:4px;margin:8px 0">${TFS.map(t=>`<button data-tf="${t[0]}" style="flex:1;padding:5px;border-radius:6px;border:1px solid #2a2e39;background:${t[0]===tfSel?'#2962ff':'#131722'};color:#fff;cursor:pointer">${t[1]}</button>`).join('')}</div>
  <div style="display:flex;gap:6px;direction:ltr">${gauge('المتوسطات',score(I.ma),cm)}${gauge('الملخص',score(all),ca)}${gauge('المذبذبات',score(I.osc),co)}</div>
  <div style="display:flex;gap:10px;margin-top:10px"><div style="flex:1"><b style="font-size:12px">المذبذبات</b>${tbl(I.osc)}</div><div style="flex:1"><b style="font-size:12px">المتوسطات المتحركة</b>${tbl(I.ma)}</div></div>
  <div style="color:#787b86;font-size:11px;margin-top:8px;line-height:1.6">محسوب من بيانات الشموع الحالية على الإطار المختار. تقدير فني آلي مش توصية استثمار.</div></div>`;
  $('tsx').onclick=()=>m.remove();m.querySelectorAll('[data-tf]').forEach(b=>b.onclick=()=>{tfSel=b.dataset.tf;draw()})};
 draw()}
const bt=document.createElement('button');bt.className='tbtn';bt.id='tsbtn';bt.textContent='🎯 ملخص فني';bt.title='الملخص الفني (مذبذبات ومتوسطات) على عدة أطر';bt.onclick=open;top.insertBefore(bt,ref);
window.EGXSummary={open,indicators};
})();
