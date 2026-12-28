/* Pump (buy-only): port of the bot's /pump command + the indicators it uses (Bollinger, MACD, RVOL, Wyckoff range, 20d breakout levels) */
(function(){
const css=document.createElement('style');css.textContent=`#p-pm{padding:0 0 20px}#p-pm .pb{display:flex;gap:6px;flex-wrap:wrap;padding:8px}
#p-pm .pb button{background:#2a2e39;padding:6px 10px}#p-pm .pb button.hot{background:#c62828;color:#fff}
#p-pm .pb button.auto{background:#1b5e20;color:#fff}
#p-pm .rep{padding:8px 12px;line-height:1.8;font-size:13px}
#p-pm .pf{display:flex;gap:6px;flex-wrap:wrap;padding:6px 0;direction:rtl}#p-pm .pf input{width:86px;background:#131722;border:1px solid var(--line);border-radius:6px;padding:4px 6px}#p-pm .pf input#pfq{width:120px}#p-pm .pf select{background:#131722;border:1px solid var(--line);border-radius:6px;padding:4px;max-width:150px}#p-pm .pf label{display:flex;align-items:center;gap:3px}#p-pm .pf button{background:#2a2e39;padding:4px 10px}.badge{display:inline-block;padding:2px 8px;border-radius:6px;font-weight:700}
.badge.bu{background:#1b5e20}.badge.be{background:#7f1d1d}.badge.ne{background:#37474f}
#p-pm ul{padding-right:18px;margin:4px 0}#p-pm .sc{border-top:1px solid var(--line);padding:6px 12px;cursor:pointer;direction:rtl}
#p-pm .sc:hover{background:var(--hov)}#macdwrap{height:22%;min-height:110px;border-top:1px solid var(--line);position:relative;display:none}
#macd{position:absolute;inset:0}#macdlbl{position:absolute;left:8px;top:2px;z-index:3;color:#90caf9;font-size:12px}`;document.head.appendChild(css);
/* ---- toggles in the indicators menu ---- */
const ind=document.getElementById('ind');
[['bb','Bollinger Bands (20,2)'],['macd','MACD (12,26,9)'],['rvol','RVOL (تلوين الحجم)'],['wyk','نطاق Wyckoff + قمة/قاع 20 يوم'],['vwap','VWAP (20)'],['obv','OBV (الحجم التراكمي)'],['vp','Volume Profile (POC + Value Area)'],['rs','مقارنة بالمؤشر EGX30 %']].forEach(([k,t])=>{
 const l=document.createElement('label');l.innerHTML=`<input type="checkbox" data-i="${k}"> ${t}`;ind.appendChild(l);
 const i=l.querySelector('input');i.checked=!!S.tgl[k];i.onchange=()=>{S.tgl[k]=i.checked;SV('egx_tgl',S.tgl);setLines();dirty=true}});
/* ---- MACD pane ---- */
const mw=document.createElement('div');mw.id='macdwrap';mw.innerHTML='<div id="macdlbl">MACD 12,26,9</div><div id="macd"></div>';
document.getElementById('mid').appendChild(mw);
/* ---- OBV pane ---- */
const ow=document.createElement('div');ow.id='obvwrap';ow.style.cssText='height:22%;min-height:110px;border-top:1px solid var(--line);position:relative;display:none';
ow.innerHTML='<div style="position:absolute;left:8px;top:2px;z-index:3;color:#80cbc4;font-size:12px">OBV (الحجم التراكمي)</div><div id="obvp" style="position:absolute;inset:0"></div>';
document.getElementById('mid').appendChild(ow);
/* compact axis labels so the pane's price scale never grows wider than the main chart's */
const cfmt=v=>{const a=Math.abs(v);return a>=1e9?(v/1e9).toFixed(1)+'B':a>=1e6?(v/1e6).toFixed(1)+'M':a>=1e3?(v/1e3).toFixed(1)+'K':v.toFixed(2)};
const oc=LightweightCharts.createChart(document.getElementById('obvp'),{layout:{background:{color:'#131722'},textColor:'#b2b5be',fontSize:11},
 grid:{vertLines:{color:'#1c2030'},horzLines:{color:'#1c2030'}},rightPriceScale:{borderColor:'#2a2e39'},timeScale:{borderColor:'#2a2e39',visible:false,rightOffset:14,barSpacing:8},crosshair:{mode:0}});
const oa=oc.addAreaSeries({lineColor:'#26a69a',topColor:'rgba(38,166,154,.25)',bottomColor:'rgba(38,166,154,0)',lineWidth:1,priceLineVisible:false,lastValueVisible:false,priceFormat:{type:'custom',formatter:cfmt,minMove:0.01}});
let lk2=false;
chart.timeScale().subscribeVisibleLogicalRangeChange(r=>{if(lk2||!r||ow.style.display==='none')return;lk2=true;try{oc.timeScale().setVisibleLogicalRange(r)}catch(e){}lk2=false});
oc.timeScale().subscribeVisibleLogicalRangeChange(r=>{if(lk2||!r)return;lk2=true;try{chart.timeScale().setVisibleLogicalRange(r)}catch(e){}lk2=false});
const fitO=()=>{if(ow.style.display!=='none')oc.resize(ow.clientWidth,ow.clientHeight)};
new ResizeObserver(fitO).observe(document.getElementById('mid'));
/* ---- Volume Profile: horizontal volume-by-price over the visible range, computed locally from
   the candles (typical price buckets), with POC + 70% value area. Canvas overlay, no library. ---- */
const vpc=document.createElement('canvas');vpc.id='vpov';vpc.style.cssText='position:absolute;inset:0;pointer-events:none;z-index:2';
document.getElementById('chartwrap').appendChild(vpc);
function vpCalc(bars,from,to,ROWS,VA){
 let lo=Infinity,hi=-Infinity,tv=0;
 for(let i=from;i<=to;i++){const b=bars[i];lo=Math.min(lo,b.low);hi=Math.max(hi,b.high);tv+=b.value||0}
 if(!(tv>0)||!(hi>lo))return null;
 const bw=(hi-lo)/ROWS,rows=new Array(ROWS).fill(0);
 for(let i=from;i<=to;i++){const b=bars[i],v=b.value||0;if(!v)continue;const tp=(b.high+b.low+b.close)/3;let k=Math.floor((tp-lo)/bw);if(k>=ROWS)k=ROWS-1;if(k<0)k=0;rows[k]+=v}
 let poc=0;for(let i=1;i<ROWS;i++)if(rows[i]>rows[poc])poc=i;
 const target=tv*(VA||0.7);let acc=rows[poc],up=poc,dn=poc;
 while(acc<target&&(up<ROWS-1||dn>0)){const u=up<ROWS-1?rows[up+1]:-1,d=dn>0?rows[dn-1]:-1;if(u>=d){up++;acc+=Math.max(u,0)}else{dn--;acc+=Math.max(d,0)}}
 return{rows,poc,lo,hi,bw,vah:lo+(up+1)*bw,val:lo+dn*bw,pocP:lo+(poc+0.5)*bw,maxV:rows[poc]}}
function drawVP(){
 const w=document.getElementById('chartwrap').clientWidth,h=document.getElementById('chartwrap').clientHeight,dpr=window.devicePixelRatio||1;
 if(vpc.width!==Math.round(w*dpr)||vpc.height!==Math.round(h*dpr)){vpc.width=Math.round(w*dpr);vpc.height=Math.round(h*dpr);vpc.style.width=w+'px';vpc.style.height=h+'px'}
 const ctx=vpc.getContext('2d');ctx.setTransform(dpr,0,0,dpr,0,0);ctx.clearRect(0,0,w,h);
 if(!S.tgl.vp||!S.bars||!S.bars.length)return;
 const r=chart.timeScale().getVisibleLogicalRange();if(!r)return;
 const n=S.bars.length,from=Math.max(0,Math.floor(r.from)),to=Math.min(n-1,Math.ceil(r.to));
 if(to-from<5)return;
 const VC=window.__VPC||{};const v=vpCalc(S.bars,from,to,VC.rows||24,VC.va||0.7);if(!v)return;
 const yOf=p=>{const y=cs.priceToCoordinate(p);return y==null?null:y};
 const maxW=w*(VC.w||0.16);
 for(let i=0;i<v.rows.length;i++){if(!v.rows[i])continue;const y1=yOf(v.lo+i*v.bw),y2=yOf(v.lo+(i+1)*v.bw);if(y1==null||y2==null)continue;
  ctx.fillStyle=i===v.poc?(VC.cp||'rgba(255,213,79,.5)'):(VC.cb||'rgba(41,98,255,.3)');
  ctx.fillRect(w-v.rows[i]/v.maxV*maxW,Math.min(y1,y2),v.rows[i]/v.maxV*maxW,Math.max(1,Math.abs(y1-y2)-1))}
 const line=(p,col,lbl,dash)=>{const y=yOf(p);if(y==null)return;ctx.strokeStyle=col;ctx.lineWidth=1;ctx.setLineDash(dash);ctx.beginPath();ctx.moveTo(0,y);ctx.lineTo(w,y);ctx.stroke();ctx.setLineDash([]);
  ctx.fillStyle=col;ctx.font='11px sans-serif';ctx.textAlign='left';ctx.fillText(lbl+' '+f2(p),6,y-3)};
 if(VC.lines!==0){line(v.pocP,VC.lp||'#ffd54f','POC',[]);line(v.vah,VC.lh||'#26a69a','VAH',[4,3]);line(v.val,VC.ll||'#ef5350','VAL',[4,3])}}
chart.timeScale().subscribeVisibleLogicalRangeChange(()=>drawVP());
new ResizeObserver(()=>drawVP()).observe(document.getElementById('chartwrap'));
const mc=LightweightCharts.createChart(document.getElementById('macd'),{layout:{background:{color:'#131722'},textColor:'#b2b5be',fontSize:11},
 grid:{vertLines:{color:'#1c2030'},horzLines:{color:'#1c2030'}},rightPriceScale:{borderColor:'#2a2e39'},timeScale:{borderColor:'#2a2e39',visible:false,rightOffset:14,barSpacing:8},crosshair:{mode:0}});
const mh=mc.addHistogramSeries({priceLineVisible:false,lastValueVisible:false}),ml=mc.addLineSeries({color:'#2962ff',lineWidth:1,priceLineVisible:false,lastValueVisible:false}),ms=mc.addLineSeries({color:'#ff9800',lineWidth:1,priceLineVisible:false,lastValueVisible:false});
let lk=false;
chart.timeScale().subscribeVisibleLogicalRangeChange(r=>{if(lk||!r||mw.style.display==='none')return;lk=true;try{mc.timeScale().setVisibleLogicalRange(r)}catch(e){}lk=false});
mc.timeScale().subscribeVisibleLogicalRangeChange(r=>{if(lk||!r)return;lk=true;try{chart.timeScale().setVisibleLogicalRange(r)}catch(e){}lk=false});
const fitM=()=>{if(mw.style.display!=='none')mc.resize(mw.clientWidth,mw.clientHeight)};
new ResizeObserver(fitM).observe(document.getElementById('mid'));
/* keep both panes' price scales exactly as wide as the main chart's, so the same logical range maps to the same x on every pane */
let lastPW=0;const syncPW=()=>{try{const w=chart.priceScale('right').width();if(w>0&&w!==lastPW){lastPW=w;oc.applyOptions({rightPriceScale:{minimumWidth:w}});mc.applyOptions({rightPriceScale:{minimumWidth:w}});try{rsiChart.applyOptions({rightPriceScale:{minimumWidth:w}})}catch(e){}}}catch(e){}};
chart.timeScale().subscribeVisibleLogicalRangeChange(syncPW);
/* ---- chart indicators ---- */
const sdev=(a,n)=>a.map((_,i)=>{if(i<n-1)return null;let m=0;for(let j=i-n+1;j<=i;j++)m+=a[j];m/=n;let v=0;for(let j=i-n+1;j<=i;j++)v+=(a[j]-m)**2;return Math.sqrt(v/(n-1))});
const emaF=(a,n)=>{const k=2/(n+1);let e=null;return a.map(v=>{e=e==null?v:v*k+e*(1-k);return e})};
let bbS={},pl=[];
let idxBars=[],idxKey='';
async function loadIdx(){const k=S.tf;if(k===idxKey&&idxBars.length)return idxBars;
 try{const r=await fetch('/api/bars/EGX30?tf='+k);const j=await r.json();if(j&&j.bars){idxBars=j.bars;idxKey=k}}catch(e){}
 return idxBars}
/* Sub-panes only get data from their first valid bar (RSI from bar 14, MACD from 26), so their own logical index 0 is a later bar than the main chart's.
   A whitespace series carrying every bar time gives each pane the main chart's exact time grid, so the synced logical range lines up bar for bar. */
const _padS=new Map();
function padPanes(){const T=S.T||[];if(!T.length)return;const ws=T.map(t=>({time:t})),P=[['rsi',rsiChart],['macd',mc],['obv',oc]];
 P.forEach(([k,c])=>{let s=_padS.get(k);if(!s){s=c.addLineSeries({color:'rgba(0,0,0,0)',lineWidth:1,priceLineVisible:false,lastValueVisible:false,crosshairMarkerVisible:false});_padS.set(k,s)}s.setData(ws)});
 try{const r=chart.timeScale().getVisibleLogicalRange();if(r)P.forEach(([k,c])=>c.timeScale().setVisibleLogicalRange(r))}catch(e){}}
window.padPanes=padPanes;
const baseSet=setLines;
setLines=function(){baseSet();
 const c=S.bars.map(b=>b.close),n=c.length;
 /* Bollinger */
 if(S.tgl.bb&&n>20){const m=sma(c,20),s=sdev(c,20);
  const defs={mid:['#ff9800',m.map(x=>x)],up:['#2196f3',m.map((x,i)=>x==null?null:x+2*s[i])],low:['#2196f3',m.map((x,i)=>x==null?null:x-2*s[i])]};
  for(const k in defs){if(!bbS[k])bbS[k]=chart.addLineSeries({color:defs[k][0],lineWidth:1,lineStyle:k==='mid'?2:0,priceLineVisible:false,lastValueVisible:false,crosshairMarkerVisible:false});bbS[k].setData(toLine(defs[k][1]))}}
 else{for(const k in bbS){chart.removeSeries(bbS[k]);delete bbS[k]}}
 /* MACD */
 if(S.tgl.macd&&n>26){const e12=emaF(c,12),e26=emaF(c,26),mac=e12.map((v,i)=>v-e26[i]),sig=emaF(mac,9),h=mac.map((v,i)=>v-sig[i]);
  mw.style.display='block';fit();fitM();syncPW();
  const L=(a,from)=>a.map((v,i)=>i<from?null:{time:S.T[i],value:v}).filter(Boolean);
  mh.setData(h.map((v,i)=>i<26?null:{time:S.T[i],value:v,color:v>=0?(v>=h[i-1]?'#26a69a':'#80cbc4'):(v<=h[i-1]?'#ef5350':'#ef9a9a')}).filter(Boolean));
  ml.setData(L(mac,26));ms.setData(L(sig,34));
  try{const r=chart.timeScale().getVisibleLogicalRange();if(r)mc.timeScale().setVisibleLogicalRange(r)}catch(e){}}
 else if(mw.style.display!=='none'){mw.style.display='none';fit()}
 /* RVOL coloring of volume */
 if(S.tgl.rvol&&extra.vol&&n>20){const v=S.bars.map(b=>b.value||0);
  extra.vol.setData(S.bars.map((b,i)=>{const a=i>=20?v.slice(i-20,i).reduce((x,y)=>x+y,0)/20:0,r=a>0?v[i]/a:0;
   const up=b.close>=b.open;return{time:b.time,value:v[i],color:r>=1.5?'#ffeb3b':r>=1.2?(up?'#9ccc65':'#ff8a65'):(up?'rgba(38,166,154,.45)':'rgba(239,83,80,.45)')}}))}
 /* VWAP (20) */
 const tpv=i=>(S.bars[i].high+S.bars[i].low+S.bars[i].close)/3;
 if(S.tgl.vwap&&n>22){const vw=c.map((_,i)=>{if(i<19)return null;let pv=0,vv=0;for(let j=i-19;j<=i;j++){pv+=tpv(j)*(S.bars[j].value||0);vv+=(S.bars[j].value||0)}return vv>0?pv/vv:null});
  if(!bbS.vwap)bbS.vwap=chart.addLineSeries({color:'#00bcd4',lineWidth:2,priceLineVisible:false,lastValueVisible:true,crosshairMarkerVisible:false,title:'VWAP'});
  bbS.vwap.setData(toLine(vw))}
 else if(bbS.vwap){chart.removeSeries(bbS.vwap);delete bbS.vwap}
 /* OBV pane */
 if(S.tgl.obv&&n>2){let o=0;const od=c.map((_,i)=>{if(i===0)return{time:S.T[0],value:0};o+=(c[i]>c[i-1]?1:c[i]<c[i-1]?-1:0)*(S.bars[i].value||0);return{time:S.T[i],value:o}});
  ow.style.display='block';fit();fitO();syncPW();oa.setData(od);
  try{const r=chart.timeScale().getVisibleLogicalRange();if(r)oc.timeScale().setVisibleLogicalRange(r)}catch(e){}}
 else if(ow.style.display!=='none'){ow.style.display='none';fit()}
 try{padPanes()}catch(e){}
 /* RS vs EGX30 (% normalized from first visible bar) */
 if(S.tgl.rs&&n>30){loadIdx().then(()=>{
  if(!S.tgl.rs)return;const im={};idxBars.forEach(b=>im[b.time]=b.close);
  const rows=S.bars.map(b=>({t:b.time,c:b.close,i:im[b.time]})).filter(r=>r.i!=null);
  if(rows.length<10)return;const c0=rows[0].c,i0=rows[0].i;
  if(!bbS.rs)bbS.rs=chart.addLineSeries({color:'#ffd54f',lineWidth:2,lineStyle:2,priceScaleId:'rs',priceLineVisible:false,lastValueVisible:false,crosshairMarkerVisible:false,title:'مؤشر %'});
  chart.priceScale('rs').applyOptions({visible:false});
  bbS.rs.setData(rows.map(r=>({time:r.t,value:(r.i/i0-1)*100})));
  if(!bbS.rsS)bbS.rsS=chart.addLineSeries({color:'#90caf9',lineWidth:1,priceScaleId:'rs',priceLineVisible:false,lastValueVisible:false,crosshairMarkerVisible:false,title:'السهم %'});
  bbS.rsS.setData(rows.map(r=>({time:r.t,value:(r.c/c0-1)*100})));
  try{const C=window.__RSC||{};bbS.rs.applyOptions({color:C.ci||'#ffd54f',lineWidth:C.lw||2,lineStyle:C.ls!=null?C.ls:2});bbS.rsS.applyOptions({color:C.cs||'#90caf9',lineWidth:C.lw2||1})}catch(e){}})}
 else{if(bbS.rs){chart.removeSeries(bbS.rs);delete bbS.rs}if(bbS.rsS){chart.removeSeries(bbS.rsS);delete bbS.rsS}}
 /* Wyckoff range + 20d levels */
 pl.forEach(l=>cs.removePriceLine(l));pl=[];
 if(S.tgl.wyk&&n>46){const ref=S.bars.slice(-45,-5),rh=Math.max(...ref.map(b=>b.high)),rl=Math.min(...ref.map(b=>b.low));
  const lb=S.bars.slice(-21,-1),h20=Math.max(...lb.map(b=>b.high)),l20=Math.min(...lb.map(b=>b.low));
  const WC=window.__WYC||{};[[rh,WC.cr||'#ab47bc','Wyckoff علوي',0],[rl,WC.cr||'#ab47bc','Wyckoff سفلي',0],[h20,WC.c2||'#ffd54f','قمة 20',2],[l20,WC.c2||'#ffd54f','قاع 20',2]].filter((_,i)=>i<2?WC.sr!==0:WC.s2!==0).forEach(([p,col,t,st])=>pl.push(cs.createPriceLine({price:p,color:col,lineWidth:WC.lw||1,lineStyle:WC.ls!=null?WC.ls:st,axisLabelVisible:true,title:t})))}
 drawVP();dirty=true};
/* ---- Pump tab ---- */
const tabs=document.getElementById('tabs'),tb=document.createElement('button');tb.dataset.p='pm';tb.textContent='🔥 Pump';tabs.appendChild(tb);
const pane=document.createElement('div');pane.className='pane';pane.id='p-pm';
pane.innerHTML=`<div class="pb"><button class="hot" id="pmscan">🔍 Scan: أسهم البامب المتوقع</button><button id="pmgo">🔥 تحليل السهم الحالي</button><button id="pmai">🤖 تحليل AI</button><button id="pmind">📊 فعّل مؤشرات الـ Pump</button><button id="pmauto5">⏱ تلقائي 5د</button><button id="pmauto30">⏱ تلقائي 30د</button></div><div id="pmautost"></div><div class="rep" id="pmrep">اضغط "تحليل السهم الحالي".</div><div id="pmscanbox"></div>`;
document.getElementById('right').appendChild(pane);
const showTab=()=>{document.querySelectorAll('#tabs button').forEach(x=>x.classList.toggle('on',x===tb));document.querySelectorAll('.pane').forEach(p=>p.classList.toggle('on',p===pane));document.getElementById('right').classList.add('show')};
tb.onclick=()=>{showTab();if(!lastSym||lastSym!==S.sym)run()};
const esc=t=>String(t).replace(/[&<>]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;'}[c]));
const md=t=>esc(t).replace(/\*\*(.+?)\*\*/g,'<b>$1</b>').replace(/\n/g,'<br>');
const f2=x=>x==null?'-':(+x).toFixed(2);
let lastSym=null;
function enableInds(){['bb','macd','rvol','wyk','vol','vwap','obv'].forEach(k=>S.tgl[k]=true);SV('egx_tgl',S.tgl);ind.querySelectorAll('input').forEach(i=>i.checked=!!S.tgl[i.dataset.i]);setLines()}
async function run(){const sym=S.sym;lastSym=sym;const rep=document.getElementById('pmrep');rep.textContent='جاري التحليل...';
 try{const r=await fetch('/api/pump/'+sym);const j=await r.json();if(!r.ok)throw new Error(j.detail||r.status);if(sym!==S.sym)return;
  const s=j.setup,t=j.trade,bear=s.direction==='bearish',bull=s.direction==='bullish';
  const badge=bear?'❌ لا يستوفي شروط الـ Pump (الاتجاه هابط — لا شراء)':(s.core_pump?'✅ Pump مؤكد (شراء)':'❌ لا يستوفي شروط الـ Pump');
  let h=`<h3 style="margin:0 0 4px">${esc(j.name)} <small>(${esc(j.symbol)})</small></h3>
  <span class="badge ${bull?'bu':bear?'be':'ne'}">${esc(s.signal)}</span> <span class="badge ${s.core_pump?'bu':'ne'}">${badge}</span><br>
  السعر <b>${f2(s.price)}</b> <span class="${s.price_change>=0?'up':'dn'}">${s.price_change>=0?'+':''}${f2(s.price_change)}%</span> | نقاط <b>${s.score}</b> | RSI <b>${s.rsi}</b> | RVOL <b>${s.rvol}×</b><br>`;
  if(s.wyckoff_phase)h+=`🧭 Wyckoff: ${esc(s.wyckoff_phase)}<br>`;
  if(t&&t.direction==='long')h+=`📥 دخول شراء <b>${f2(t.entry)}</b> | 🎯 هدف <b>${f2(t.target1)}</b> (+${f2(t.t1_pct)}%) | 🛑 وقف بالإغلاق (قفلة الشمعة اليومية تحت) <b>${f2(t.stop_loss)}</b> | RR 1:${f2(t.rr1)}<br>`;
  if(j.breakouts&&j.breakouts.length)h+=`<div style="margin:4px 0"><b>🔔 اختراقات حديثة:</b><br>${j.breakouts.map(x=>esc(x.text)).join('<br>')}</div>`;
  if(t&&t.direction==='long')h+=`<div id="pmstop" style="margin:6px 0;padding:6px;border:1px solid var(--line);border-radius:6px">✏️ عدّل وقف الخسارة (بالإغلاق: لو الشمعة اليومية قفلت تحته): <input type="number" step="any" id="pmstopv" style="width:90px" value="${f2(t.stop_loss)}"> <button id="pmstopr" class="gb">الافتراضي</button><div id="pmstopo" class="disc" style="margin-top:4px"></div></div>`;
  h+=`<b>الأسباب:</b><ul>${(s.reasons||[]).map(x=>`<li>${esc(x)}</li>`).join('')}</ul><div class="disc">كشف تقريبي بالسعر والحجم. للمعلومات فقط وليس نصيحة مالية. بيانات متأخرة ~15 دقيقة.</div><div id="pmaibox"></div>`;
  rep.innerHTML=h;enableInds();
  if(t&&t.direction==='long'){const inp=document.getElementById('pmstopv'),out=document.getElementById('pmstopo'),key='egx_stp_'+j.symbol;
   const calc=()=>{const sv=+inp.value,en=+t.entry;if(!(sv>0)||sv>=en){out.textContent='⚠️ الوقف لازم يكون أقل من سعر الدخول '+f2(en);return}
    const risk=en-sv,rp=risk/en*100,rr=(t.target1-en)/risk,t2=en+2*risk;
    out.innerHTML=`دخول ${f2(en)} | 🛑 وقف بالإغلاق تحت <b>${f2(sv)}</b> (-${rp.toFixed(1)}%) | 🎯 هدف ${f2(t.target1)} (+${f2(t.t1_pct)}%) | RR <b>1:${rr.toFixed(2)}</b><br>لو عايز RR 1:2 من وقفك: هدف ${f2(t2)} (+${(risk*2/en*100).toFixed(1)}%)`};
    const sv0=localStorage.getItem(key);if(sv0)inp.value=sv0;
    inp.oninput=()=>{localStorage.setItem(key,inp.value);calc()};
    document.getElementById('pmstopr').onclick=()=>{localStorage.removeItem(key);inp.value=f2(t.stop_loss);calc()};calc()}}
 catch(e){rep.textContent='⚠️ '+e.message}}
document.getElementById('pmgo').onclick=run;document.getElementById('pmind').onclick=()=>{enableInds()};
document.getElementById('pmai').onclick=async()=>{const sym=S.sym;let box=document.getElementById('pmaibox');if(!box){await run();box=document.getElementById('pmaibox')}
 box.innerHTML='<div class="disc">🤖 جاري تحليل AI (ممكن ياخد دقيقة)...</div>';
 try{const r=await fetch('/api/pump-ai/'+sym);const j=await r.json();if(!r.ok)throw new Error(j.detail||r.status);box.innerHTML=`<div style="border-top:1px solid var(--line);margin-top:8px;padding-top:6px">${md(j.text)}<div class="disc">النموذج: ${esc(j.model)}</div></div>`}catch(e){box.textContent='⚠️ '+e.message}};
let poll=null,scanTF=null;
/* ---- screener filters over scan results (works on the Pump scan too): free filters on
   RSI / RVOL / change% / sector / Wyckoff phase / score / strong / priority, with sort.
   Client-side over the loaded results; persisted per browser; re-renders without refetch. */
const secF=s=>(typeof secOf==='function')?secOf(s):(((typeof SECTORS!=='undefined'&&SECTORS[s])||'أخرى'));
const FILT=Object.assign({q:'',score:'',rvol:'',rsimin:'',rsimax:'',chmin:'',chmax:'',sector:'',wyk:'',strong:false,star:false,sort:'score',_open:false},LS('egx_pfilters',{}));
let lastScanJ=null,lastScanLbl='';
const saveF=()=>SV('egx_pfilters',FILT);
const num=v=>{const n=parseFloat(v);return isNaN(n)?null:n};
function applyF(a){let out=a.filter(x=>{
 if(FILT.q){const q=FILT.q.toUpperCase();if(!(x.symbol.toUpperCase().includes(q)||(x.name||'').toUpperCase().includes(q)||(x.name||'').includes(FILT.q)))return false}
 let n;if((n=num(FILT.score))!=null&&!((x.score||0)>=n))return false;
 if((n=num(FILT.rvol))!=null&&!((x.rvol||0)>=n))return false;
 if((n=num(FILT.rsimin))!=null&&!((x.rsi||0)>=n))return false;
 if((n=num(FILT.rsimax))!=null&&!((x.rsi||0)<=n))return false;
 if((n=num(FILT.chmin))!=null&&!((x.change||0)>=n))return false;
 if((n=num(FILT.chmax))!=null&&!((x.change||0)<=n))return false;
 if(FILT.sector&&secF(x.symbol)!==FILT.sector)return false;
 if(FILT.wyk&&String(x.wyckoff_phase||'')!==FILT.wyk)return false;
 if(FILT.strong&&!x.strong)return false;
 if(FILT.star&&!x.priority)return false;
 return true});
 const m={score:x=>x.score||0,rvol:x=>x.rvol||0,rsi:x=>x.rsi||0,ch:x=>x.change||0,rs:x=>x.rs==null?-999:x.rs}[FILT.sort]||(x=>x.score||0);
 return out.sort((a,b)=>m(b)-m(a))}
const gateNoteOf=j=>j.mkt_gate===false?'<div class="rep">⚠️ تنبيه: مؤشر EGX30 تحت متوسط 50 يوم — السوق سلبي، خد بالك من المخاطرة</div>':'';
const row=(x,c)=>`<div class="sc" onclick="go('${x.symbol}')"><b>${scanTF&&autoPrev[scanTF]&&!autoPrev[scanTF].has(x.symbol)?'🆕 ':''}${esc(x.symbol)}</b>${x.strong?' 💪':x.priority?' ⭐':''} ${esc(x.name||'')}<br><span class="${c}">${esc(x.signal)}</span> | نقاط ${x.score} | RVOL ${x.rvol}× | RSI ${x.rsi} | ${f2(x.price)} (${x.change>=0?'+':''}${f2(x.change)}%)${x.volbrk?' <b style="color:#ffd54f">🚨 كسر مؤكد بالحجم</b>':''}${x.rs!=null?` | 💪 مقابل المؤشر ${x.rs>=0?'+':''}${f2(x.rs)}%`:''}${x.entry?`<br>📥 دخول <b>${f2(x.entry)}</b> | 🎯 هدف <b>${f2(x.target)}</b> | 🛑 وقف <b>${f2(x.stop)}</b> | RR 1:${f2(x.rr)}${x.wide?' <b style="color:#ffb74d">⚠️ وقف أوسع من 5%</b>':''}`:''}${(x.wyckoff_phase&&x.wyckoff_phase.indexOf('⚪')!==0)?`<br>🧭 Wyckoff: ${esc(x.wyckoff_phase)}`:''}</div>`;
function filtHTML(j){const all=[...(j.bull||[]),...(j.bear||[])];const f=FILT;
 const wyks=[...new Set(all.map(x=>x.wyckoff_phase).filter(Boolean))];
 const secs=[...new Set(all.map(x=>secF(x.symbol)))].sort();
 return `<details class="rep" id="pmfildet"${f._open?' open':''}><summary>🎛 فلاتر النتايج (ظاهر ${applyF(all).length} من ${all.length})</summary><div class="pf">
 <input id="pfq" placeholder="بحث رمز/اسم" value="${esc(f.q)}">
 <input id="pfscore" type="number" placeholder="نقاط ≥" value="${f.score}">
 <input id="pfrvol" type="number" step="0.1" placeholder="RVOL ≥" value="${f.rvol}">
 <input id="pfrsimin" type="number" placeholder="RSI من" value="${f.rsimin}">
 <input id="pfrsimax" type="number" placeholder="RSI إلى" value="${f.rsimax}">
 <input id="pfchmin" type="number" step="0.5" placeholder="تغير% من" value="${f.chmin}">
 <input id="pfchmax" type="number" step="0.5" placeholder="تغير% إلى" value="${f.chmax}">
 <select id="pfsector"><option value="">كل القطاعات</option>${secs.map(x=>`<option${x===f.sector?' selected':''}>${esc(x)}</option>`).join('')}</select>
 <select id="pfwyk"><option value="">أي مرحلة Wyckoff</option>${wyks.map(x=>`<option${x===f.wyk?' selected':''}>${esc(x)}</option>`).join('')}</select>
 <select id="pfsort"><option value="score"${f.sort==='score'?' selected':''}>ترتيب: النقاط</option><option value="rvol"${f.sort==='rvol'?' selected':''}>ترتيب: RVOL</option><option value="rsi"${f.sort==='rsi'?' selected':''}>ترتيب: RSI</option><option value="ch"${f.sort==='ch'?' selected':''}>ترتيب: التغير%</option><option value="rs"${f.sort==='rs'?' selected':''}>ترتيب: مقابل المؤشر</option></select>
 <label><input type="checkbox" id="pfstrong"${f.strong?' checked':''}> 💪 قوي بس</label>
 <label><input type="checkbox" id="pfstar"${f.star?' checked':''}> ⭐ أولوية بس</label>
 <button id="pfclr">مسح الفلاتر</button></div></details>`}
function bindFilt(){const g=id=>document.getElementById(id);if(!g('pfq'))return;
 const rerender=()=>{if(lastScanJ)renderDone(lastScanJ,lastScanLbl)};
 [['pfq','q'],['pfscore','score'],['pfrvol','rvol'],['pfrsimin','rsimin'],['pfrsimax','rsimax'],['pfchmin','chmin'],['pfchmax','chmax']].forEach(([id,k])=>{g(id).oninput=e=>{FILT[k]=e.target.value;saveF();rerender()}});
 [['pfsector','sector'],['pfwyk','wyk'],['pfsort','sort']].forEach(([id,k])=>{g(id).onchange=e=>{FILT[k]=e.target.value;saveF();rerender()}});
 g('pfstrong').onchange=e=>{FILT.strong=e.target.checked;saveF();rerender()};
 g('pfstar').onchange=e=>{FILT.star=e.target.checked;saveF();rerender()};
 g('pfclr').onclick=()=>{Object.keys(FILT).forEach(k=>{if(k!=='_open'&&k!=='sort')FILT[k]=typeof FILT[k]==='boolean'?false:''});FILT.sort='score';saveF();rerender()};
 const det=g('pmfildet');if(det)det.ontoggle=()=>{FILT._open=det.open;saveF()}}
const PATN={double_bottom:'قاع مزدوج (W) 🟢',double_top:'قمة مزدوجة (M) 🔻',inverse_hs:'رأس وكتفين مقلوب 🟢',head_shoulders:'رأس وكتفين 🔻'};
function patHTML(j){const p=(j.patterns||[]).filter(x=>x.dir==='long');if(!p.length)return '';return '<div class="rep"><b>📐 نماذج سعرية (كسر خط العنق النهارده)</b><br><small>معلومة مش إشارة دخول: الاختبار التاريخي ما أثبتش ميزة على السوق.</small></div>'+p.map(x=>`<div class="sc" onclick="go('${x.symbol}')"><b>${esc(x.symbol)}</b> ${esc(x.name||'')}<br><span class="${x.dir==='long'?'up':'dn'}">${PATN[x.kind]||x.kind}</span> | ${f2(x.price)}<br>خط العنق <b>${f2(x.neck)}</b> | 🎯 هدف النموذج <b>${f2(x.target)}</b> (${x.dir==='long'?'+':'-'}${f2(x.t_pct)}%) | 🛑 وقف <b>${f2(x.stop)}</b> (${x.dir==='long'?'-':'+'}${f2(x.s_pct)}%) | RR 1:${f2(x.rr)}</div>`).join('')}
function renderDone(j,lbl){const box=document.getElementById('pmscanbox');
 const bs=applyF(j.bull||[]),br=applyF(j.bear||[]);
 box.innerHTML=`${j.private?'<div class="rep">🔒 مسح خاص بيك — النتايج دي ظاهرة ليك بس على جهازك، ومفيش إشارات اتبعتت منها.</div>':''}<div class="rep"><b>مرشحات Pump (${lbl}، شراء فقط، نقاط ≥ 12)</b><br>🟢 شراء: ${j.bull.length} · مطابق للفلاتر: ${bs.length}<br>تم مسح ${j.total-(j.nodata||[]).length-(j.short||[]).length} من ${j.total} سهم</div>`+filtHTML(j)+(((j.nodata||[]).length+(j.short||[]).length)?`<details class="rep"><summary>⚠️ بدون بيانات كافية (${(j.nodata||[]).length+(j.short||[]).length})</summary>${[...(j.nodata||[]),...(j.short||[])].join('، ')}</details>`:'')+(bs.length?'<div class="rep"><b>🟢 Pump</b></div>'+bs.map(x=>row(x,'up')).join(''):'')+(!bs.length?'<div class="rep">مفيش نتايج مطابقة للفلاتر الحالية — خففها شوية.</div>':'')+patHTML(j)+gateNoteOf(j);
 bindFilt()}
/* visitor identity + admin key: every browser gets a random vid; the admin opens the ?adm= link
   once (bot command /site) and his scans become the shared ones everyone sees. Without the key
   a scan is private: only polls carrying the same vid see it, and nothing is broadcast. */
const VID=localStorage.getItem('egx_vid')||(()=>{const v=(window.crypto&&crypto.randomUUID)?crypto.randomUUID():String(Math.random()).slice(2)+Date.now();localStorage.setItem('egx_vid',v);return v})();
{const q=new URLSearchParams(location.search);const a=q.get('adm');if(a){localStorage.setItem('egx_skey',a);history.replaceState(null,'',location.pathname)}}
const SKEY=localStorage.getItem('egx_skey')||'';
const scanURL=(tf,refresh,auto,loop)=>'/api/pump-scan?tf='+tf+'&vid='+encodeURIComponent(VID)+(SKEY?'&key='+encodeURIComponent(SKEY):'')+(refresh?'&refresh=1':'')+(auto?'&auto=1':'')+(loop?'&loop=1':'');
/* auto scan (5m/30m): one press starts a loop of full scans for the session, next press stops. One loop at a time. */
const AUTO_WAIT={'5':2,'30':10}; /* minutes to wait AFTER a run finishes; data is ~15min delayed, faster gains nothing */
let autoTF=null,autoTimer=null;const autoPrev={};
const cairoNow=()=>new Date(new Date().toLocaleString('en-US',{timeZone:'Africa/Cairo'}));
const egxOpen=d=>{const g=d.getDay();if(g===5||g===6)return false;const m=d.getHours()*60+d.getMinutes();return m>=600&&m<=890}; /* Sun-Thu 10:00-14:30 Cairo */
const autoSt=t=>{const el=document.getElementById('pmautost');if(el)el.innerHTML=t||''};
const hhmm=()=>new Date().toLocaleTimeString('ar-EG',{hour:'2-digit',minute:'2-digit'});
function stopAuto(msg){if(autoTF){const b=document.getElementById('pmauto'+autoTF);if(b){b.classList.remove('auto');b.textContent='⏱ تلقائي '+autoTF+'د'}delete autoPrev[autoTF]}autoTF=null;clearTimeout(autoTimer);autoTimer=null;autoSt(msg?`<div class="rep">${msg}</div>`:'')}
function startAuto(tf){stopAuto();
 if(!egxOpen(cairoNow())){autoSt('<div class="rep">⏹ الجلسة مقفولة دلوقتي — السكان التلقائي بيشتغل بس أثناء جلسة البورصة (الأحد-الخميس من 10ص لـ 2:30م).</div>');return}
 autoTF=tf;const b=document.getElementById('pmauto'+tf);b.classList.add('auto');b.textContent='⏹ وقف التلقائي '+tf+'د';
 autoSt(`<div class="rep">⏱ السكان التلقائي شغال (${ARTF[tf]||tf}) — بيعيد المسح طول الجلسة ويبعت فرص الشراء القوية الجديدة على البوت. اضغط الزرار تاني للإيقاف.</div>`);
 scan(1,tf)}
const ARTF={'5':'5 دقايق','15':'15 دقيقة','30':'30 دقيقة','60':'ساعة','240':'4 ساعات','1D':'يومي','1W':'أسبوعي'};
const apiTF=()=>S.tf==='D'?'1D':S.tf==='W'?'1W':S.tf;
async function scan(refresh,tf,auto){const box=document.getElementById('pmscanbox');showTab();
 tf=tf||apiTF();scanTF=tf;
 try{const r=await fetch(scanURL(tf,refresh,auto,refresh&&autoTF===tf));const j=await r.json();
  if(j.tf)tf=j.tf;scanTF=tf;const lbl=ARTF[tf]||tf;
  const gateNote=j.mkt_gate===false?'<div class="rep">⚠️ تنبيه: مؤشر EGX30 تحت متوسط 50 يوم — السوق سلبي، خد بالك من المخاطرة</div>':'';
  if(j.busy_note){box.innerHTML=`<div class="rep">⏳ ${esc(j.busy_note)}</div>`;return}
  if(j.state==='prep'){box.innerHTML=`<div class="rep">⚙️ جاري تجهيز بيانات السيولة (${lbl}) — أول مسح بعد تحديث الموقع بياخد دقايق، استنى...</div>`;clearTimeout(poll);poll=setTimeout(()=>scan(0,tf,1),4000);return}
  if(j.state==='running'){
   const bs=applyF(j.bull||[]),br=applyF(j.bear||[]);
   box.innerHTML=`${j.private?'<div class="rep">🔒 مسح خاص بيك — النتايج ظاهرة ليك بس على جهازك.</div>':''}<div class="rep">🔍 جاري المسح (${lbl})... ${j.done}/${j.total} — 🟢 ${j.bull.length} بامب</div>`+filtHTML(j)
    +(bs.length?'<div class="rep"><b>🟢 Pump لحد دلوقتي</b></div>'+bs.map(x=>row(x,'up')).join(''):'');
   clearTimeout(poll);poll=setTimeout(()=>scan(0,tf,1),4000);return}
  if(j.state==='error'){box.innerHTML=`<div class="rep">⚠️ المسح وقف بمشكلة (${lbl}): ${esc(j.error||'غير معروفة')}<br>اضغط "Scan" للمحاولة تاني.</div>`;
  if(autoTF===tf){clearTimeout(autoTimer);const w=AUTO_WAIT[tf]||5;autoSt(`<div class="rep">⚠️ مسح (${lbl}) فشل — هحاول تاني بعد ~${w} دقيقة</div>`);autoTimer=setTimeout(()=>{if(autoTF===tf)scan(1,tf)},w*60000)}
  return}
  if(j.state==='idle'){box.innerHTML=`<div class="rep">مفيش مسح جاهز على فريم (${lbl}). اضغط "Scan" للبدء — بياخد 4-8 دقايق.</div>`;
  if(autoTF===tf){clearTimeout(autoTimer);const w=AUTO_WAIT[tf]||5;autoSt(`<div class="rep">⏱ التلقائي شغال (${lbl}) — السيرفر اتعمله ريستارت، هيكمل من جديد بعد ~${w} دقيقة</div>`);autoTimer=setTimeout(()=>{if(autoTF===tf)scan(1,tf)},w*60000)}
  return}
  lastScanJ=j;lastScanLbl=lbl;renderDone(j,lbl);
  if(autoTF===tf){
   autoPrev[tf]=new Set([...(j.bull||[]),...(j.bear||[])].map(x=>x.symbol));
   clearTimeout(autoTimer);
   if(!egxOpen(cairoNow())){stopAuto('⏹ الجلسة خلصت — السكان التلقائي اتوقف. آخر مسح '+hhmm());return}
   const w=AUTO_WAIT[tf]||5;
   autoSt(`<div class="rep">⏱ التلقائي شغال (${lbl}) — آخر مسح ${hhmm()} · الجاي بعد ~${w} دقيقة · البيانات متأخرة ~15د أصلًا · 💪 شراء قوي ⭐ أولوية 🆕 جديد من آخر مسح</div>`);
   autoTimer=setTimeout(()=>{if(autoTF===tf)scan(1,tf)},w*60000)}}
 catch(e){box.textContent='⚠️ '+e.message+' — هحاول تاني تلقائياً';clearTimeout(poll);poll=setTimeout(()=>scan(0,scanTF||apiTF(),1),8000)}}
document.getElementById('pmscan').onclick=()=>scan(1);
/* auto-scan loop buttons are admin-only: hidden for visitors, and the server also ignores loop without the key */
if(!SKEY){const a5=document.getElementById('pmauto5'),a30=document.getElementById('pmauto30');if(a5)a5.style.display='none';if(a30)a30.style.display='none'}
document.getElementById('pmauto5').onclick=()=>{if(!SKEY)return;autoTF==='5'?stopAuto('⏹ السكان التلقائي (5د) اتوقف.'):startAuto('5')};
document.getElementById('pmauto30').onclick=()=>{if(!SKEY)return;autoTF==='30'?stopAuto('⏹ السكان التلقائي (30د) اتوقف.'):startAuto('30')};
/* toolbar button */
const btn=document.createElement('button');btn.className='tbtn';btn.id='pumpbtn';btn.textContent='🔥 Pump';btn.onclick=()=>{showTab();run()};
document.getElementById('indbtn').after(btn);
setInterval(()=>{if(!pane.classList.contains('on'))return;
 if(lastSym&&lastSym!==S.sym)run();
 if(scanTF&&scanTF!==apiTF()&&!autoTF)scan(0,null,1)},1000); /* auto loop owns the scan box: no chart-tf hijack while it runs */
window.__PI={get bbS(){return bbS},ml,ms,mh,oa,mw,ow};
/* ---- crosshair sync: one vertical line, one time coordinate, across the price chart and the indicator panes ----
   The pointer is the single source of truth: wherever it moves, its time is painted on every open pane, and it is
   cleared everywhere at once when the pointer leaves. The panes keep their own horizontal line hidden, so only the
   vertical line travels; drawing, zoom and pan are untouched (this only reads crosshair events). */
(function(){
 const rw=document.getElementById('rsiwrap');
 const P=[{c:rsiChart,s:rsiS,vis:()=>!!S.tgl.rsi&&!!rw&&rw.style.display!=='none'},
          {c:mc,s:mh,vis:()=>!!S.tgl.macd&&mw.style.display!=='none'},
          {c:oc,s:oa,vis:()=>!!S.tgl.obv&&ow.style.display!=='none'}];
 P.forEach(p=>{try{p.c.applyOptions({crosshair:{horzLine:{visible:false,labelVisible:false}}})}catch(e){}});
 let syncing=false,lastT=null;
 const closeAt=t=>{const B=S.bars||[];for(let i=B.length-1;i>=0&&i>B.length-600;i--)if(B[i].time===t)return B[i].close;return null};
 function clearAll(){lastT=null;P.forEach(p=>{try{p.c.clearCrosshairPosition()}catch(e){}})}
 function paint(t,src){
  if(t==null){clearAll();return}
  if(t===lastT)return;
  lastT=t;syncing=true;
  P.forEach(p=>{
   if(!p.vis()){try{p.c.clearCrosshairPosition()}catch(e){}return}
   try{p.c.setCrosshairPosition(0,t,p.s)}catch(e){}});
  if(src!=='main'){const c=closeAt(t);if(c!=null){try{chart.setCrosshairPosition(c,t,cs)}catch(e){}}}
  syncing=false}
 chart.subscribeCrosshairMove(pr=>{if(syncing)return;paint(pr&&pr.point&&pr.time!=null?pr.time:null,'main')});
 P.forEach(p=>{try{p.c.subscribeCrosshairMove(pr=>{if(syncing)return;paint(pr&&pr.point&&pr.time!=null?pr.time:null,'pane')})}catch(e){}});
 window.__xhair={paint:paint,clear:clearAll};
})();
setLines();
})();
