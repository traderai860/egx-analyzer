/* إعدادات المؤشرات (زي TradingView): دوس على اسم المؤشر في الشارت أو زرار ⚙️ في قايمة المؤشرات.
   EMA مدموج في مؤشر واحد بأكتر من خط. كل الإعدادات في localStorage (egx_icfg). */
(function(){
const $=id=>document.getElementById(id),PI=window.__PI||{};
const DEF={
 sma20:{color:'#f0b90b',lw:1,ls:0,vis:1},sma50:{color:'#ab47bc',lw:1,ls:0,vis:1},
 bb:{n:20,m:2,cu:'#2196f3',cm:'#ff9800',lw:1,ls:0,vu:1,vm:1,vl:1},
 macd:{f:12,s:26,g:9,cm:'#2962ff',cs:'#ff9800',lw:1,vm:1,vs:1,vh:1},
 rsi:{p:14,col:'#b39ddb',lw:1,vis:1},
 vwap:{n:20,col:'#00bcd4',lw:2,ls:0,vis:1},
 obv:{col:'#26a69a',lw:1,vis:1},
 vol:{up:'#26a69a',dn:'#ef5350',op:45,hi:'#ffeb3b',lbl:1,ma:1,mn:20,mc:'#ff9800'},
 vp:{rows:24,va:70,w:16,cb:'#2962ff',ob:30,cp:'#ffd54f',lines:1,lp:'#ffd54f',lh:'#26a69a',ll:'#ef5350'},
 wyk:{cr:'#ab47bc',c2:'#ffd54f',lw:1,sr:1,s2:1},
 rs:{ci:'#ffd54f',cs:'#90caf9',lw:2,lw2:1,ls:2}};
const EMA0=[[20,'#29b6f6'],[50,'#ff9800'],[100,'#e91e63'],[200,'#8bc34a']];
let CFG=LS('egx_icfg',{});
const save=()=>SV('egx_icfg',CFG);
const cfg=k=>Object.assign({},DEF[k],CFG[k]||{});
const hex2rgba=(h,a)=>{h=String(h||"#888");if(h[0]!=="#"||h.length<7)return h;return `rgba(${parseInt(h.slice(1,3),16)},${parseInt(h.slice(3,5),16)},${parseInt(h.slice(5,7),16)},${a})`};
/* ---- migration: EMA 20/50/100/200 القديمة -> مؤشر EMA واحد ---- */
if(!CFG.ema){
 const old=['ema20','ema50','ema100','ema200'],any=old.some(k=>S.tgl[k]);
 CFG.ema={lines:EMA0.map(([len,color],i)=>({len,color,lw:2,ls:0,vis:S.tgl[old[i]]?1:(any?0:1)}))};
 if(any)S.tgl.ema=true;
 old.forEach(k=>{delete S.tgl[k]});SV('egx_tgl',S.tgl);save()}
if(S.tgl.ema===undefined)S.tgl.ema=false;
const emaCfg=()=>CFG.ema.lines;
/* ---- القايمة: شيل EMA القديمة، ضيف EMA واحد، وزرار ⚙️ لكل مؤشر ---- */
const menu=$('ind');
['ema20','ema50','ema100','ema200'].forEach(k=>{const i=menu.querySelector(`input[data-i="${k}"]`);if(i)i.parentNode.remove()});
const nl=document.createElement('label');nl.innerHTML='<input type="checkbox" data-i="ema"> EMA (أكتر من خط)';
const sm50=menu.querySelector('input[data-i="sma50"]');menu.insertBefore(nl,sm50.parentNode.nextSibling);
const ei=nl.querySelector('input');ei.checked=!!S.tgl.ema;ei.onchange=()=>{S.tgl.ema=ei.checked;SV('egx_tgl',S.tgl);setLines();dirty=true};
const NAMES={sma20:'SMA 20',sma50:'SMA 50',ema:'EMA',bb:'Bollinger Bands',macd:'MACD',rsi:'RSI',vwap:'VWAP',obv:'OBV',vol:'الحجم',vp:'Volume Profile',wyk:'Wyckoff',rs:'RS vs EGX30'};
const gcss=document.createElement('style');gcss.textContent='#ind label{position:relative}#ind .gear{margin-right:auto;background:none;border:0;color:#9aa0ad;cursor:pointer;font-size:15px;padding:0 4px}#ind .gear:hover{color:#fff}#indlegend{pointer-events:auto!important}#indlegend .il{cursor:pointer;pointer-events:auto}#indlegend .il:hover{outline:1px solid #2962ff}#macdlbl,#rsilbl{cursor:pointer;pointer-events:auto!important}.obvl{cursor:pointer}';
document.head.appendChild(gcss);
['sma20','sma50','ema','bb','macd','rsi','vwap','obv','vol','vp','wyk','rs'].forEach(k=>{const i=menu.querySelector(`input[data-i="${k}"]`);if(!i)return;
 const b=document.createElement('button');b.className='gear';b.textContent='⚙️';b.title='إعدادات '+NAMES[k];
 b.onclick=e=>{e.preventDefault();e.stopPropagation();openSet(k)};i.parentNode.appendChild(b)});
{const rl=document.createElement('label');rl.style.display='none';}
/* ---- حسابات ---- */
const emaF=(a,n)=>{const k=2/(n+1);let e=null;return a.map(v=>{e=e==null?v:v*k+e*(1-k);return e})};
const emaL=(a,n)=>{const e=emaF(a,n);return e.map((v,i)=>i<n-1?null:v)};
const smaL=(a,n)=>a.map((_,i)=>{if(i<n-1)return null;let s=0;for(let j=i-n+1;j<=i;j++)s+=a[j];return s/n});
const sdv=(a,n)=>a.map((_,i)=>{if(i<n-1)return null;let m=0;for(let j=i-n+1;j<=i;j++)m+=a[j];m/=n;let v=0;for(let j=i-n+1;j<=i;j++)v+=(a[j]-m)**2;return Math.sqrt(v/(n-1))});
const rsiP=(a,n)=>{let g=0,l=0;const o=new Array(a.length).fill(null);for(let i=1;i<a.length;i++){const d=a[i]-a[i-1],u=Math.max(d,0),w=Math.max(-d,0);
 if(i<=n){g+=u;l+=w;if(i===n){g/=n;l/=n;o[i]=100-100/(1+(l===0?1e9:g/l))}}else{g=(g*(n-1)+u)/n;l=(l*(n-1)+w)/n;o[i]=100-100/(1+(l===0?1e9:g/l))}}return o};
const LS_=v=>v||0; // 0 solid,1 dotted,2 dashed (lightweight-charts)
const toL=vals=>vals.map((v,i)=>v==null?null:{time:S.T[i],value:v}).filter(Boolean);
let emaS=[];
function applyAll(){
 const c=S.bars.map(b=>b.close),n=c.length;if(!n)return;
 const chips=[];const lastv=a=>{const v=a.filter(x=>x!=null).pop();return v!=null?' '+f(v):''};
 const chip=(k,col,t)=>chips.push(`<span class="il" data-k="${k}"><i style="background:${col}"></i>${t}</span>`);
 ['sma20','sma50'].forEach(k=>{const cf=cfg(k),s=extra[k];if(!s)return;
  s.applyOptions({color:cf.color,lineWidth:cf.lw,lineStyle:LS_(cf.ls),visible:cf.vis!==0});
  if(cf.vis!==0)chip(k,cf.color,NAMES[k]+lastv(smaL(c,+k.slice(3))))});
 /* EMA المدموج */
 const L=emaCfg();
 while(emaS.length>L.length){chart.removeSeries(emaS.pop().s)}
 if(!S.tgl.ema){emaS.forEach(o=>chart.removeSeries(o.s));emaS=[]}
 else{
  L.forEach((ln,i)=>{if(!emaS[i])emaS[i]={s:chart.addLineSeries({priceLineVisible:false,lastValueVisible:true,crosshairMarkerVisible:false})};
   const len=Math.max(1,Math.min(500,+ln.len||20)),arr=emaL(c,len);
   emaS[i].s.applyOptions({color:ln.color,lineWidth:ln.lw||2,lineStyle:LS_(ln.ls),visible:ln.vis!==0,title:'EMA '+len});
   emaS[i].s.setData(toL(arr));
   if(ln.vis!==0)chip('ema',ln.color,'EMA '+len+lastv(arr))})}
 /* Bollinger */
 if(S.tgl.bb&&PI.bbS&&PI.bbS.mid){const cf=cfg('bb'),m=smaL(c,cf.n),sd=sdv(c,cf.n),B=PI.bbS;
  B.mid.applyOptions({color:cf.cm,lineWidth:cf.lw,lineStyle:2,visible:cf.vm!==0});
  B.up.applyOptions({color:cf.cu,lineWidth:cf.lw,lineStyle:LS_(cf.ls),visible:cf.vu!==0});
  B.low.applyOptions({color:cf.cu,lineWidth:cf.lw,lineStyle:LS_(cf.ls),visible:cf.vl!==0});
  B.mid.setData(toL(m));B.up.setData(toL(m.map((x,i)=>x==null?null:x+cf.m*sd[i])));B.low.setData(toL(m.map((x,i)=>x==null?null:x-cf.m*sd[i])));
  chip('bb',cf.cu,`BB ${cf.n},${cf.m}`)}
 /* VWAP */
 if(S.tgl.vwap&&PI.bbS&&PI.bbS.vwap){const cf=cfg('vwap'),N=cf.n,v=S.bars.map(b=>b.value||0),tp=S.bars.map(b=>(b.high+b.low+b.close)/3);
  const vw=c.map((_,i)=>{if(i<N-1)return null;let pv=0,vv=0;for(let j=i-N+1;j<=i;j++){pv+=tp[j]*v[j];vv+=v[j]}return vv>0?pv/vv:null});
  PI.bbS.vwap.applyOptions({color:cf.col,lineWidth:cf.lw,lineStyle:LS_(cf.ls),visible:true,title:'VWAP'});PI.bbS.vwap.setData(toL(vw));
  chip('vwap',cf.col,`VWAP ${N}`+lastv(vw))}
 /* MACD */
 if(S.tgl.macd&&PI.ml){const cf=cfg('macd'),e1=emaF(c,cf.f),e2=emaF(c,cf.s),mac=e1.map((v,i)=>v-e2[i]),sig=emaF(mac,cf.g),h=mac.map((v,i)=>v-sig[i]),st=Math.max(cf.f,cf.s);
  const Lr=(a,from)=>a.map((v,i)=>i<from?null:{time:S.T[i],value:v}).filter(Boolean);
  PI.ml.applyOptions({color:cf.cm,lineWidth:cf.lw,visible:cf.vm!==0});PI.ms.applyOptions({color:cf.cs,lineWidth:cf.lw,visible:cf.vs!==0});PI.mh.applyOptions({visible:cf.vh!==0});
  PI.ml.setData(Lr(mac,st));PI.ms.setData(Lr(sig,st+cf.g-1));
  PI.mh.setData(h.map((v,i)=>i<st?null:{time:S.T[i],value:v,color:v>=0?(v>=h[i-1]?'#26a69a':'#80cbc4'):(v<=h[i-1]?'#ef5350':'#ef9a9a')}).filter(Boolean));
  const l=$('macdlbl');if(l)l.textContent=`MACD ${cf.f},${cf.s},${cf.g}`}
 /* RSI */
 if(S.tgl.rsi){const cf=cfg('rsi');rsiS.applyOptions({color:cf.col,lineWidth:cf.lw,visible:cf.vis!==0});rsiS.setData(toL(rsiP(c,cf.p)));const l=$('rsilbl');if(l)l.textContent='RSI '+cf.p}
 /* OBV */
 if(S.tgl.obv&&PI.oa){const cf=cfg('obv');PI.oa.applyOptions({lineColor:cf.col,lineWidth:cf.lw,topColor:cf.col+'40',bottomColor:cf.col+'00',visible:cf.vis!==0})}
 if(!S.tgl.vol&&extra.volma){try{(window.__volChart||chart).removeSeries(extra.volma)}catch(e){}delete extra.volma}
 if(S.tgl.vol&&extra.vol){const cf=cfg('vol'),v=S.bars.map(b=>b.value||0);
  extra.vol.applyOptions({lastValueVisible:cf.lbl!==0,priceFormat:{type:'volume'}});
  if(cf.ma!==0){if(!extra.volma)extra.volma=(window.__volChart||chart).addLineSeries({lineWidth:1,priceLineVisible:false,lastValueVisible:false,crosshairMarkerVisible:false});
   extra.volma.applyOptions({color:cf.mc,priceFormat:{type:'volume'}});const N=Math.max(2,cf.mn|0),o=[];let sm=0;for(let i=0;i<v.length;i++){sm+=v[i];if(i>=N)sm-=v[i-N];if(i>=N-1)o.push({time:S.bars[i].time,value:sm/N})}extra.volma.setData(o)}
  else if(extra.volma){try{(window.__volChart||chart).removeSeries(extra.volma)}catch(e){}delete extra.volma}
  extra.vol.setData(S.bars.map((b,i)=>{const up=b.close>=b.open;let col=hex2rgba(up?cf.up:cf.dn,cf.op/100);
   if(S.tgl.rvol&&i>=20){const a=v.slice(i-20,i).reduce((x,y)=>x+y,0)/20,r=a>0?v[i]/a:0;if(r>=1.5)col=cf.hi;else if(r>=1.2)col=up?'#9ccc65':'#ff8a65'}
   return{time:b.time,value:v[i],color:col}}))}
 if(S.tgl.vp)chip('vp',cfg('vp').cb,'VP');
 if(S.tgl.wyk)chip('wyk',cfg('wyk').cr,'Wyckoff');
 if(S.tgl.rs)chip('rs',cfg('rs').ci,'RS');
 const lg=$('indlegend');if(lg)lg.innerHTML=chips.join('')}
const base=setLines;
setLines=function(){base();try{applyAll()}catch(e){console.error('indset',e)}try{padPanes()}catch(e){}};
/* ---- فتح الإعدادات من الشارت ---- */
document.addEventListener('click',e=>{const il=e.target.closest&&e.target.closest('#indlegend .il');if(il){e.stopPropagation();openSet(il.dataset.k)}});
['macdlbl','rsilbl'].forEach(id=>{const el=$(id);if(el)el.onclick=()=>openSet(id==='macdlbl'?'macd':'rsi')});
{const o=document.querySelector('#obvwrap>div');if(o){o.classList.add('obvl');o.style.pointerEvents='auto';o.onclick=()=>openSet('obv')}}
/* ---- لوحة الإعدادات ---- */
const SCH={
 sma20:[['color','اللون','c'],['lw','السُمك','w'],['ls','النمط','s'],['vis','إظهار','b']],
 sma50:[['color','اللون','c'],['lw','السُمك','w'],['ls','النمط','s'],['vis','إظهار','b']],
 bb:[['n','الطول','n',2,200],['m','الانحراف (σ)','n',0.5,5,0.5],['cu','لون العلوي/السفلي','c'],['cm','لون الوسط','c'],['lw','السُمك','w'],['ls','نمط العلوي/السفلي','s'],['vu','الخط العلوي','b'],['vm','خط الوسط','b'],['vl','الخط السفلي','b']],
 macd:[['f','سريع','n',2,100],['s','بطيء','n',3,200],['g','الإشارة','n',2,100],['cm','لون MACD','c'],['cs','لون الإشارة','c'],['lw','السُمك','w'],['vm','خط MACD','b'],['vs','خط الإشارة','b'],['vh','الهيستوجرام','b']],
 rsi:[['p','الطول','n',2,100],['col','اللون','c'],['lw','السُمك','w'],['vis','إظهار','b']],
 vwap:[['n','الطول','n',2,200],['col','اللون','c'],['lw','السُمك','w'],['ls','النمط','s']],
 obv:[['col','اللون','c'],['lw','السُمك','w'],['vis','إظهار','b']],
 vol:[['up','لون الصاعد','c'],['dn','لون الهابط','c'],['op','الشفافية %','n',10,100,5],['hi','لون الحجم الشاذ (RVOL)','c'],['lbl','قيمة الحجم (أرقام)','b'],['ma','متوسط الحجم (خط)','b'],['mn','طول المتوسط','n',2,200,1],['mc','لون المتوسط','c']],
 vp:[['rows','عدد الصفوف','n',8,60],['va','منطقة القيمة %','n',50,95,5],['w','عرض الأعمدة %','n',5,40,1],['cb','لون الأعمدة','c'],['ob','شفافية الأعمدة %','n',10,100,5],['cp','لون POC','c'],['lines','خطوط POC/VAH/VAL','b'],['lp','لون خط POC','c'],['lh','لون VAH','c'],['ll','لون VAL','c']],
 wyk:[['cr','لون نطاق Wyckoff','c'],['c2','لون قمة/قاع 20','c'],['lw','السُمك','w'],['ls','النمط','s'],['sr','نطاق Wyckoff','b'],['s2','قمة/قاع 20','b']],
 rs:[['ci','لون المؤشر','c'],['cs','لون السهم','c'],['lw','سُمك المؤشر','w'],['lw2','سُمك السهم','w'],['ls','نمط المؤشر','s']]};
function syncExt(){
 const v=cfg('vp'),w=cfg('wyk'),r=cfg('rs'),vo=cfg('vol');window.__VOLC={lbl:vo.lbl!==0,ma:vo.ma!==0,n:Math.max(2,vo.mn|0),mc:vo.mc};
 window.__VPC={rows:v.rows,va:v.va/100,w:v.w/100,cb:hex2rgba(v.cb,v.ob/100),cp:hex2rgba(v.cp,Math.min(1,v.ob/100+.2)),lines:v.lines,lp:v.lp,lh:v.lh,ll:v.ll};
 window.__WYC={cr:w.cr,c2:w.c2,lw:w.lw,ls:(CFG.wyk&&CFG.wyk.ls!=null)?CFG.wyk.ls:undefined,sr:w.sr,s2:w.s2};
 window.__RSC={ci:r.ci,cs:r.cs,lw:r.lw,lw2:r.lw2,ls:r.ls}}
syncExt();
const PAL=['#2962ff','#ef5350','#26a69a','#f0b90b','#ab47bc','#29b6f6','#ff9800','#e91e63','#8bc34a','#ffffff'];
const btn=(on,t,at)=>`<button ${at} style="flex:1;padding:6px 4px;border-radius:6px;border:1px solid #2a2e39;background:${on?'#2962ff':'#131722'};color:#fff;font:inherit;cursor:pointer">${t}</button>`;
const inp='background:#131722;border:1px solid #2a2e39;color:#fff;border-radius:6px;padding:5px 6px;font:inherit';
function openSet(k){const old=$('iset');const same=old&&old.dataset.k===k;if(old)old.remove();if(same)return;
 const p=document.createElement('div');p.id='iset';p.dataset.k=k;const mob=innerWidth<700;
 p.style.cssText='position:fixed;z-index:70;background:#1e222d;border:1px solid #2a2e39;border-radius:12px;padding:12px 14px;box-shadow:0 6px 24px #000b;direction:rtl;color:#d1d4dc;font-size:13px;display:flex;flex-direction:column;gap:9px;max-height:78vh;overflow:auto;'+(mob?'left:0;right:0;bottom:0;border-radius:14px 14px 0 0':'left:50%;top:56px;transform:translateX(-50%);width:340px');
 p.addEventListener('pointerdown',e=>e.stopPropagation());p.addEventListener('click',e=>e.stopPropagation());
 const redraw=()=>{syncExt();setLines();try{updLegend(null)}catch(e){}dirty=true};
 const head=`<div style="display:flex;justify-content:space-between;align-items:center"><b>⚙️ ${NAMES[k]}</b><span><button id="irst" style="background:none;border:1px solid #2a2e39;color:#9aa0ad;border-radius:6px;padding:3px 8px;font:inherit;cursor:pointer;margin-left:6px">افتراضي</button><button id="ix" style="background:none;border:0;color:#fff;font-size:18px;cursor:pointer">✕</button></span></div>`;
 const row=(l,h)=>`<div style="display:flex;align-items:center;gap:8px"><span style="width:96px;color:#9aa0ad">${l}</span><div style="flex:1;display:flex;gap:6px;align-items:center;flex-wrap:wrap">${h}</div></div>`;
 const colorH=(v,id)=>PAL.map(c=>`<i data-pc="${c}" data-id="${id}" style="width:18px;height:18px;border-radius:50%;background:${c};cursor:pointer;border:2px solid ${(v||'').toLowerCase()===c?'#fff':'#0000'}"></i>`).join('')+`<input type="color" data-cc="${id}" value="${(v&&v.length===7)?v:'#2962ff'}" style="width:28px;height:22px;padding:0;border:0;background:none">`;
 const lwH=(v,id)=>[1,2,3,4,5,6].map(w=>btn((v||1)===w,w,`data-lw="${w}" data-id="${id}"`)).join('');
 const lsH=(v,id)=>[[0,'—'],[2,'- - -'],[1,'· · ·']].map(([x,t])=>btn(v==null?false:(v||0)===x,t,`data-ls="${x}" data-id="${id}"`)).join('');
 let html=head;
 if(k==='ema'){
  html+=emaCfg().map((ln,i)=>`<div style="border:1px solid #2a2e39;border-radius:8px;padding:8px;display:flex;flex-direction:column;gap:7px" data-i="${i}">`
   +row('خط '+(i+1),`<input type="number" min="1" max="500" value="${ln.len}" data-e="len" data-i="${i}" style="width:70px;${inp}"><button data-e="vis" data-i="${i}" style="${inp};cursor:pointer">${ln.vis!==0?'👁 ظاهر':'🚫 مخفي'}</button><button data-e="del" data-i="${i}" style="${inp};cursor:pointer;color:#ef5350">🗑</button>`)
   +row('اللون',colorH(ln.color,'e'+i))+row('السُمك',lwH(ln.lw||2,'e'+i))+row('النمط',lsH(ln.ls,'e'+i))+`</div>`).join('')
   +(emaCfg().length<8?`<button id="eadd" style="${inp};cursor:pointer;background:#2962ff;border:0">➕ إضافة خط EMA</button>`:'');
 }else{
  const c=cfg(k);
  html+=SCH[k].map(([f,l,t,mn,mx,stp])=>{
   if(t==='c')return row(l,colorH(c[f],f));
   if(t==='w')return row(l,lwH(c[f],f));
   if(t==='s')return row(l,lsH((CFG[k]&&CFG[k][f]!=null)?c[f]:(DEF[k]&&DEF[k][f]!=null?DEF[k][f]:null),f));
   if(t==='b')return row(l,btn(c[f]!==0,c[f]!==0?'👁 ظاهر':'🚫 مخفي',`data-b="${f}"`));
   return row(l,`<input type="number" min="${mn}" max="${mx}" step="${stp||1}" value="${c[f]}" data-n="${f}" style="width:80px;${inp}">`)}).join('');
 }
 p.innerHTML=html;document.body.appendChild(p);
 const reopen=()=>{p.remove();openSet(k)};
 $('ix').onclick=()=>p.remove();
 $('irst').onclick=()=>{if(k==='ema')CFG.ema={lines:EMA0.map(([len,color])=>({len,color,lw:2,ls:0,vis:1}))};else delete CFG[k];save();redraw();reopen()};
 const setv=(id,key,v)=>{if(/^e\d+$/.test(id)){emaCfg()[+id.slice(1)][key]=v}else{CFG[k]=Object.assign({},cfg(k),CFG[k]||{});CFG[k][id]=v}save();redraw()};
 p.querySelectorAll('[data-pc]').forEach(i=>i.onclick=()=>{setv(i.dataset.id,'color',i.dataset.pc);reopen()});
 p.querySelectorAll('[data-cc]').forEach(i=>i.oninput=()=>setv(i.dataset.cc,'color',i.value));
 p.querySelectorAll('[data-lw]').forEach(i=>i.onclick=()=>{setv(i.dataset.id,'lw',+i.dataset.lw);reopen()});
 p.querySelectorAll('[data-ls]').forEach(i=>i.onclick=()=>{setv(i.dataset.id,'ls',+i.dataset.ls);reopen()});
 p.querySelectorAll('[data-b]').forEach(i=>i.onclick=()=>{const f=i.dataset.b;setv(f,f,cfg(k)[f]!==0?0:1);reopen()});
 p.querySelectorAll('[data-n]').forEach(i=>i.onchange=()=>{const v=Math.max(+i.min,Math.min(+i.max,+i.value||+i.min));setv(i.dataset.n,i.dataset.n,v)});
 if(k==='ema'){
  p.querySelectorAll('[data-e]').forEach(i=>{const idx=+i.dataset.i,e=i.dataset.e;
   if(e==='len')i.onchange=()=>{emaCfg()[idx].len=Math.max(1,Math.min(500,Math.round(+i.value)||20));save();redraw()};
   if(e==='vis')i.onclick=()=>{emaCfg()[idx].vis=emaCfg()[idx].vis!==0?0:1;save();redraw();reopen()};
   if(e==='del')i.onclick=()=>{emaCfg().splice(idx,1);save();redraw();reopen()}});
  const ad=$('eadd');if(ad)ad.onclick=()=>{emaCfg().push({len:[9,21,34,55,89,144,233,300][emaCfg().length%8],color:PAL[emaCfg().length%PAL.length],lw:2,ls:0,vis:1});save();redraw();reopen()}}
}
window.__indset={open:openSet,cfg:()=>CFG};
setLines();
})();
