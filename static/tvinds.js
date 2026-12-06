/* مؤشرات على طريقة TradingView: Ichimoku, Supertrend, Parabolic SAR, ADX/DMI, Stochastic,
   Stochastic RSI, CCI, Williams %R, Awesome Oscillator, ATR, Keltner, MFI, Pivot Points Standard.
   و RSI بقى بيقول دايفرجنس صاعد/هابط ويرسمه على الشارت وعلى بانل الـ RSI.
   الحساب كله محلي على S.bars (زي باقي مؤشرات الموقع)، والرسم إما خطوط على الشارت الرئيسي
   أو بانل مستقل تحت الشارت زي MACD/OBV. */
(function(){
const $=id=>document.getElementById(id);
const MID=$('mid');
const B=()=>S.bars||[];
const C=()=>B().map(b=>b.close),HI=()=>B().map(b=>b.high),LO=()=>B().map(b=>b.low),VOL=()=>B().map(b=>b.value||0);
const has=k=>!!S.tgl[k];
const fmt=v=>v==null?'-':(Math.abs(v)>=1000?v.toFixed(0):v.toFixed(2));
const last=a=>{for(let i=a.length-1;i>=0;i--)if(a[i]!=null)return a[i];return null};

/* ---------- حسابات ---------- */
const smaA=(a,n)=>a.map((_,i)=>{if(i<n-1)return null;let s=0;for(let j=i-n+1;j<=i;j++)s+=a[j];return s/n});
const emaA=(a,n)=>{const k=2/(n+1);let e=null;return a.map((v,i)=>{e=e==null?v:v*k+e*(1-k);return i<n-1?null:e})};
const wilder=(a,n)=>{const o=new Array(a.length).fill(null);let s=0,cnt=0;
 for(let i=0;i<a.length;i++){const v=a[i];if(v==null)continue;s+=v;cnt++;
  if(cnt===n)o[i]=s/n;else if(cnt>n)o[i]=(o[i-1]*(n-1)+v)/n}
 return o};
const trA=()=>{const h=HI(),l=LO(),c=C();return h.map((_,i)=>i===0?h[0]-l[0]:Math.max(h[i]-l[i],Math.abs(h[i]-c[i-1]),Math.abs(l[i]-c[i-1])))};
const atrA=n=>wilder(trA(),n);
const hlA=(n)=>{const h=HI(),l=LO();return h.map((_,i)=>{if(i<n-1)return null;let hh=-1e18,ll=1e18;for(let j=i-n+1;j<=i;j++){hh=Math.max(hh,h[j]);ll=Math.min(ll,l[j])}return(hh+ll)/2})};
const rsiA=(a,n)=>{let g=0,l=0;const o=new Array(a.length).fill(null);
 for(let i=1;i<a.length;i++){const d=a[i]-a[i-1],u=Math.max(d,0),w=Math.max(-d,0);
  if(i<=n){g+=u;l+=w;if(i===n){g/=n;l/=n;o[i]=100-100/(1+(l===0?1e9:g/l))}}
  else{g=(g*(n-1)+u)/n;l=(l*(n-1)+w)/n;o[i]=100-100/(1+(l===0?1e9:g/l))}}
 return o};
const toL=(a,shift)=>{const o=[];const sh=shift||0;for(let i=0;i<a.length;i++){if(a[i]==null)continue;const j=i+sh;const t=sh?S.T[i]+sh*S.step:S.T[j];if(t==null)continue;o.push({time:t,value:a[i]})}return o};

/* ---------- سلسلة على الشارت الرئيسي ---------- */
const OV={};
function ov(k,opts){if(OV[k])return OV[k];OV[k]=chart.addLineSeries(Object.assign({priceLineVisible:false,lastValueVisible:false,crosshairMarkerVisible:false},opts));return OV[k]}
function ovDrop(keys){keys.forEach(k=>{if(OV[k]){try{chart.removeSeries(OV[k])}catch(e){}delete OV[k]}})}

/* ---------- بانل مستقل ---------- */
const PN={};
function pane(key,title){
 if(PN[key])return PN[key];
 const wrap=document.createElement('div');wrap.id='tw-'+key;
 wrap.style.cssText='height:20%;min-height:92px;border-top:1px solid var(--line);position:relative;display:none';
 const lbl=document.createElement('div');lbl.textContent=title;
 lbl.style.cssText='position:absolute;left:8px;top:2px;z-index:3;color:#9aa4b2;font-size:12px;direction:ltr';
 const host=document.createElement('div');host.style.cssText='position:absolute;inset:0';
 wrap.appendChild(lbl);wrap.appendChild(host);MID.appendChild(wrap);
 const ch=LightweightCharts.createChart(host,{layout:{background:{color:'#000'},textColor:'#b2b5be',fontSize:11},
  grid:{vertLines:{visible:false},horzLines:{visible:false}},rightPriceScale:{borderColor:'#2a2e39'},
  timeScale:{borderColor:'#2a2e39',visible:false,rightOffset:14,barSpacing:8},crosshair:{mode:0}});
 const o={wrap,lbl,host,chart:ch,S:{}};PN[key]=o;
 let lk=false;
 chart.timeScale().subscribeVisibleLogicalRangeChange(r=>{if(lk||!r||wrap.style.display==='none')return;lk=true;try{ch.timeScale().setVisibleLogicalRange(r)}catch(e){}lk=false});
 ch.timeScale().subscribeVisibleLogicalRangeChange(r=>{if(lk||!r)return;lk=true;try{chart.timeScale().setVisibleLogicalRange(r)}catch(e){}lk=false});
 return o}
function pshow(key,on){
 const p=PN[key];if(!p)return;
 const was=p.wrap.style.display!=='none';
 p.wrap.style.display=on?'block':'none';
 if(on&&!was){p.chart.resize(p.host.clientWidth,p.host.clientHeight);try{p.chart.timeScale().setVisibleLogicalRange(chart.timeScale().getVisibleLogicalRange())}catch(e){}}
}
function pser(key,sk,type,opts){
 const p=PN[key];
 if(!p.S[sk])p.S[sk]=(type==='hist'?p.chart.addHistogramSeries.bind(p.chart):p.chart.addLineSeries.bind(p.chart))(Object.assign({priceLineVisible:false,lastValueVisible:false,crosshairMarkerVisible:false},opts||{}));
 return p.S[sk]}
function lvl(key,sk,vals){ /* خط مستوى ثابت في البانل، مرة واحدة بس */
 const p=PN[key];if(!p.S['_lvl'+sk]){p.S['_lvl'+sk]=1;vals.forEach(v=>p.S[sk].createPriceLine({price:v,color:'#787b86',lineWidth:1,lineStyle:2,axisLabelVisible:false,title:''}))}}
new ResizeObserver(()=>{Object.keys(PN).forEach(k=>{const p=PN[k];if(p.wrap.style.display!=='none')p.chart.resize(p.host.clientWidth,p.host.clientHeight)})}).observe(MID);

/* ---------- مؤشرات الاتجاه ---------- */
function dmi(n){
 const h=HI(),l=LO(),c=C();
 const pdm=[0],ndm=[0],tr=[Math.max(h[0]-l[0],0)];
 for(let i=1;i<h.length;i++){const up=h[i]-h[i-1],dn=l[i-1]-l[i];
  pdm.push(up>dn&&up>0?up:0);ndm.push(dn>up&&dn>0?dn:0);
  tr.push(Math.max(h[i]-l[i],Math.abs(h[i]-c[i-1]),Math.abs(l[i]-c[i-1])))}
 const st=wilder(tr,n),sp=wilder(pdm,n),sn=wilder(ndm,n);
 const pdi=sp.map((x,i)=>x==null||!st[i]?null:100*x/st[i]);
 const ndi=sn.map((x,i)=>x==null||!st[i]?null:100*x/st[i]);
 const dx=pdi.map((x,i)=>x==null||ndi[i]==null||(x+ndi[i])===0?null:100*Math.abs(x-ndi[i])/(x+ndi[i]));
 const adx=wilder(dx,n).map((x,i)=>i<2*n-1?null:x);
 return {pdi,ndi,adx}}
function superTrend(p,mult){
 const h=HI(),l=LO(),c=C(),atr=atrA(p);
 const up=[],dn=[],dir=[];
 let fu=null,fl=null,st=null;
 for(let i=0;i<c.length;i++){
  if(atr[i]==null||i<1){up.push(null);dn.push(null);dir.push(null);continue}
  const hl=(h[i]+l[i])/2,bu=hl+mult*atr[i],bl=hl-mult*atr[i];
  fu=(fu==null||bu<fu||c[i-1]>fu)?bu:fu;
  fl=(fl==null||bl>fl||c[i-1]<fl)?bl:fl;
  st=(st==null)?fu:(st===fu?(c[i]>fu?fl:fu):(c[i]<fl?fu:fl));
  const d=st===fl?1:0;   // 1 = صاعد
  up.push(d?st:null);dn.push(d?null:st);dir.push(d)}
 return {up,dn,dir}}
function psar(step,max){
 const h=HI(),l=LO(),c=C();
 const out=[];let up=true,ep=null,af=step;
 for(let i=0;i<c.length;i++){
  if(i===0){up=c[0]>c[1]?false:true;ep=up?h[0]:l[0];out.push({v:up?l[0]:h[0],up});continue}
  let v=out[i-1].v+(af*(ep-out[i-1].v));
  if(up){ if(l[i]<v){up=false;v=ep;ep=l[i];af=step} else if(h[i]>ep){ep=h[i];af=Math.min(max,af+step)} }
  else { if(h[i]>v){up=true;v=ep;ep=h[i];af=step} else if(l[i]<ep){ep=l[i];af=Math.min(max,af+step)} }
  out.push({v,up})}
 return out}
function ichimoku(){
 const tenkan=hlA(9),kijun=hlA(26),spanB=hlA(52);
 const spanA=tenkan.map((x,i)=>x==null||kijun[i]==null?null:(x+kijun[i])/2);
 return {tenkan,kijun,spanA,spanB,chikou:C()}}

/* ---------- مؤشرات الزخم ---------- */
function stochK(n,k,d){
 const h=HI(),l=LO(),c=C();
 const raw=c.map((_,i)=>{if(i<n-1)return null;let hh=-1e18,ll=1e18;
  for(let j=i-n+1;j<=i;j++){hh=Math.max(hh,h[j]);ll=Math.min(ll,l[j])}
  return hh===ll?50:100*(c[i]-ll)/(hh-ll)});
 const K=smaA(raw.map(x=>x==null?50:x),k).map((x,i)=>raw[i]==null?null:x);
 const D=smaA(K.map(x=>x==null?50:x),d).map((x,i)=>K[i]==null?null:x);
 return {K,D}}
function stochRsi(n,k,d){
 const r=rsiA(C(),n);
 const raw=r.map((_,i)=>{if(i<n-1)return null;let mn=1e9,mx=-1e9;
  for(let j=i-n+1;j<=i;j++){const x=r[j];if(x==null)return null;mn=Math.min(mn,x);mx=Math.max(mx,x)}
  return mx===mn?50:100*(r[i]-mn)/(mx-mn)});
 const K=smaA(raw.map(x=>x==null?50:x),k).map((x,i)=>raw[i]==null?null:x);
 const D=smaA(K.map(x=>x==null?50:x),d).map((x,i)=>K[i]==null?null:x);
 return {K,D}}
function cciA(n){
 const b=B(),tp=b.map(x=>(x.high+x.low+x.close)/3),m=smaA(tp,n);
 return tp.map((x,i)=>{if(m[i]==null)return null;let s=0;for(let j=i-n+1;j<=i;j++)s+=Math.abs(tp[j]-m[i]);
  const md=s/n;return md===0?0:(x-m[i])/(0.015*md)})}
function wprA(n){
 const h=HI(),l=LO(),c=C();
 return c.map((_,i)=>{if(i<n-1)return null;let hh=-1e18,ll=1e18;
  for(let j=i-n+1;j<=i;j++){hh=Math.max(hh,h[j]);ll=Math.min(ll,l[j])}
  return hh===ll?-50:-100*(hh-c[i])/(hh-ll)})}
function aoA(){
 const b=B(),hl=b.map(x=>(x.high+x.low)/2),f=smaA(hl,5),s=smaA(hl,34);
 return hl.map((_,i)=>f[i]==null||s[i]==null?null:f[i]-s[i])}
function mfiA(n){
 const b=B(),tp=b.map(x=>(x.high+x.low+x.close)/3),v=b.map(x=>x.value||0);
 const pos=[0],neg=[0];
 for(let i=1;i<tp.length;i++){const mf=tp[i]*v[i];
  pos.push(tp[i]>tp[i-1]?mf:0);neg.push(tp[i]<tp[i-1]?mf:0)}
 const sp=wilder(pos,n),sn=wilder(neg,n);
 return sp.map((x,i)=>x==null?null:(sn[i]===0?100:100-100/(1+x/sn[i])))}

/* ---------- Pivot Points ---------- */
const DAY=86400,TZO=2*3600,dayIdx=t=>Math.floor((t+TZO)/DAY);
function pivots(){
 const b=B();if(!b||b.length<2)return null;
 let hi,lo,cl;
 if(S.tf==='D'||S.tf==='W'){const p=b[b.length-2];hi=p.high;lo=p.low;cl=p.close}
 else{
  const lastDay=dayIdx(b[b.length-1].time);let d=null;
  for(let i=b.length-1;i>=0;i--){const dd=dayIdx(b[i].time);if(dd!==lastDay){d=dd;break}}
  if(d==null)return null;
  hi=-1e18;lo=1e18;cl=null;
  for(const x of b){if(dayIdx(x.time)!==d)continue;hi=Math.max(hi,x.high);lo=Math.min(lo,x.low);cl=x.close}
  if(cl==null)return null}
 const p=(hi+lo+cl)/3;
 return {P:p,R1:2*p-lo,S1:2*p-hi,R2:p+(hi-lo),S2:p-(hi-lo),R3:hi+2*(p-lo),S3:lo-2*(hi-p)}}
let pivL=[];
function pivDraw(on){
 pivL.forEach(l=>{try{cs.removePriceLine(l)}catch(e){}});pivL=[];
 if(!on)return;
 const p=pivots();if(!p)return;
 [['R3','#ef5350'],['R2','#ef5350'],['R1','#ef9a9a'],['P','#b2b5be'],['S1','#a5d6a7'],['S2','#26a69a'],['S3','#26a69a']]
  .forEach(([k,c])=>pivL.push(cs.createPriceLine({price:p[k],color:c,lineWidth:1,lineStyle:k==='P'?0:2,axisLabelVisible:true,title:k})))}

/* ---------- دايفرجنس RSI ---------- */
let DIV=null,divVer=0;
function rsiPeriod(){try{const g=JSON.parse(localStorage.getItem('egx_icfg')||'{}');return (g.rsi&&+g.rsi.p)||14}catch(e){return 14}}
function divergences(){
 const c=C(),n=rsiPeriod();
 if(c.length<40)return null;
 const r=rsiA(c,n),K=3,piv=[];
 for(let i=K;i<c.length-K;i++){
  let lo=true,hi=true;
  for(let j=i-K;j<=i+K;j++){if(j===i)continue;if(c[j]<=c[i])lo=false;if(c[j]>=c[i])hi=false}
  if(lo)piv.push({i,t:'low'});else if(hi)piv.push({i,t:'high'})}
 const bull=[],bear=[];let pl=null,ph=null;
 for(const p of piv){
  if(p.t==='low'){
   if(pl&&c[p.i]<c[pl.i]&&r[p.i]!=null&&r[pl.i]!=null&&r[p.i]>r[pl.i]+0.5&&r[p.i]<50)bull.push({i:p.i,prev:pl.i});
   pl=p}
  else{
   if(ph&&c[p.i]>c[ph.i]&&r[p.i]!=null&&r[ph.i]!=null&&r[p.i]<r[ph.i]-0.5&&r[p.i]>50)bear.push({i:p.i,prev:ph.i});
   ph=p}}
 return {r,bull,bear}}

/* ---------- الرسم ---------- */
let PSAR=null,ICHI=null;
function draw(){
 if(!S.bars||!S.bars.length){pivDraw(false);return}
 const c=C();

 /* ATR */
 if(has('atr')){const p=pane('atr','ATR 14');pshow('atr',1);const a=atrA(14);
  pser('atr','l','line',{color:'#f0b90b',lineWidth:1}).setData(toL(a));p.lbl.textContent='ATR 14  '+fmt(last(a))}
 else pshow('atr',0);

 /* ADX / DMI */
 if(has('adx')){const p=pane('adx','ADX / DMI 14');pshow('adx',1);const d=dmi(14);
  pser('adx','adx','line',{color:'#f0b90b',lineWidth:2}).setData(toL(d.adx));
  pser('adx','pdi','line',{color:'#26a69a',lineWidth:1}).setData(toL(d.pdi));
  pser('adx','ndi','line',{color:'#ef5350',lineWidth:1}).setData(toL(d.ndi));
  lvl('adx','adx',[20]);p.lbl.textContent='ADX 14  '+fmt(last(d.adx))+'   +DI '+fmt(last(d.pdi))+'   -DI '+fmt(last(d.ndi))}
 else pshow('adx',0);

 /* Stochastic */
 if(has('stoch')){const p=pane('stoch','Stochastic 14,3,3');pshow('stoch',1);const s=stochK(14,3,3);
  pser('stoch','k','line',{color:'#2962ff',lineWidth:1}).setData(toL(s.K));
  pser('stoch','d','line',{color:'#ff9800',lineWidth:1}).setData(toL(s.D));
  lvl('stoch','k',[20,80]);p.lbl.textContent='Stoch %K '+fmt(last(s.K))+'   %D '+fmt(last(s.D))}
 else pshow('stoch',0);

 /* Stochastic RSI */
 if(has('stochrsi')){const p=pane('stochrsi','Stoch RSI 14,14,3,3');pshow('stochrsi',1);const s=stochRsi(14,3,3);
  pser('stochrsi','k','line',{color:'#7e57c2',lineWidth:1}).setData(toL(s.K));
  pser('stochrsi','d','line',{color:'#ff9800',lineWidth:1}).setData(toL(s.D));
  lvl('stochrsi','k',[20,80]);p.lbl.textContent='StochRSI %K '+fmt(last(s.K))+'   %D '+fmt(last(s.D))}
 else pshow('stochrsi',0);

 /* CCI */
 if(has('cci')){const p=pane('cci','CCI 20');pshow('cci',1);const v=cciA(20);
  pser('cci','l','line',{color:'#00bcd4',lineWidth:1}).setData(toL(v));
  lvl('cci','l',[100,-100]);p.lbl.textContent='CCI 20  '+fmt(last(v))}
 else pshow('cci',0);

 /* Williams %R */
 if(has('wpr')){const p=pane('wpr','Williams %R 14');pshow('wpr',1);const v=wprA(14);
  pser('wpr','l','line',{color:'#ab47bc',lineWidth:1}).setData(toL(v));
  lvl('wpr','l',[-20,-80]);p.lbl.textContent='Williams %R 14  '+fmt(last(v))}
 else pshow('wpr',0);

 /* Awesome Oscillator */
 if(has('ao')){const p=pane('ao','Awesome Oscillator');pshow('ao',1);const v=aoA();
  const h=v.map((x,i)=>x==null?null:{time:S.T[i],value:x,color:i&&v[i-1]!=null?(x>=v[i-1]?'#26a69a':'#ef5350'):'#787b86'}).filter(Boolean);
  pser('ao','h','hist',{}).setData(h);p.lbl.textContent='AO  '+fmt(last(v))}
 else pshow('ao',0);

 /* MFI */
 if(has('mfi')){const p=pane('mfi','MFI 14');pshow('mfi',1);const v=mfiA(14);
  pser('mfi','l','line',{color:'#26a69a',lineWidth:1}).setData(toL(v));
  lvl('mfi','l',[20,80]);p.lbl.textContent='MFI 14  '+fmt(last(v))}
 else pshow('mfi',0);

 /* Keltner Channels */
 if(has('keltner')){const m=emaA(c,20),a=atrA(10);
  const up=m.map((x,i)=>x==null||a[i]==null?null:x+2*a[i]),dn=m.map((x,i)=>x==null||a[i]==null?null:x-2*a[i]);
  ov('kelU',{color:'#2962ff',lineWidth:1}).setData(toL(up));
  ov('kelM',{color:'#ff9800',lineWidth:1,lineStyle:2}).setData(toL(m));
  ov('kelL',{color:'#2962ff',lineWidth:1}).setData(toL(dn))}
 else ovDrop(['kelU','kelM','kelL']);

 /* Ichimoku */
 if(has('ichimoku')){
  const I=ichimoku();ICHI=I;
  ov('ichT',{color:'#ff9800',lineWidth:1}).setData(toL(I.tenkan));
  ov('ichK',{color:'#2962ff',lineWidth:1}).setData(toL(I.kijun));
  ov('ichA',{color:'#26a69a',lineWidth:1}).setData(toL(I.spanA,26));
  ov('ichB',{color:'#ef5350',lineWidth:1}).setData(toL(I.spanB,26));
  ov('ichC',{color:'#9e9e9e',lineWidth:1,lineStyle:2}).setData(toL(I.chikou,-26))}
 else {ICHI=null;ovDrop(['ichT','ichK','ichA','ichB','ichC'])}

 /* Supertrend */
 if(has('supertrend')){const st=superTrend(10,3);
  ov('stU',{color:'#26a69a',lineWidth:2}).setData(toL(st.up));
  ov('stD',{color:'#ef5350',lineWidth:2}).setData(toL(st.dn))}
 else ovDrop(['stU','stD']);

 /* Parabolic SAR (نقط على الكانفس) */
 PSAR=has('psar')?psar(0.02,0.2):null;

 /* Pivot Points */
 pivDraw(has('pivots'));

 /* دايفرجنس RSI */
 DIV=has('rsi')?divergences():null;
 const l=$('rsilbl');
 if(l){
  if(!has('rsi'))l.textContent='RSI '+rsiPeriod();
  else{
   const n=S.T.length-1;let msg='';
   if(DIV&&DIV.bull.length){const b=DIV.bull[DIV.bull.length-1];if(n-b.i<=30)msg=' · دايفرجنس صاعد (Bull)'}
   if(DIV&&DIV.bear.length){const b=DIV.bear[DIV.bear.length-1];if(n-b.i<=30&&!msg)msg=' · دايفرجنس هابط (Bear)'}
   l.textContent='RSI '+rsiPeriod()+msg}}
 divVer++;
 dirty=true}

/* ---------- طبقة الرسم على الشارت الرئيسي ---------- */
function psarDots(c){
 if(!PSAR)return;
 c.save();c.beginPath();c.rect(0,0,paneW(),paneH());c.clip();
 for(let i=0;i<PSAR.length;i++){const p=PSAR[i];if(!p)continue;
  const x=X(S.T[i]),y=Y(p.v);if(x==null||y==null)continue;
  c.beginPath();c.arc(x,y,2,0,6.2832);c.fillStyle=p.up?'#26a69a':'#ef5350';c.fill()}
 c.restore()}
function ichiCloud(c){
 if(!S.tgl.ichimoku||!ICHI)return;
 const st=26*S.step,pts=[];
 for(let i=0;i<ICHI.spanA.length;i++){const a=ICHI.spanA[i],b=ICHI.spanB[i];if(a==null||b==null)continue;
  const x=X(S.T[i]+st),ya=Y(a),yb=Y(b);if(x==null||ya==null||yb==null)continue;
  pts.push([x,ya,yb])}
 if(pts.length<2)return;
 c.save();c.beginPath();c.rect(0,0,paneW(),paneH());c.clip();
 c.beginPath();pts.forEach((p,k)=>k?c.lineTo(p[0],p[1]):c.moveTo(p[0],p[1]));
 for(let k=pts.length-1;k>=0;k--)c.lineTo(pts[k][0],pts[k][2]);
 c.closePath();c.fillStyle='rgba(38,166,154,.12)';c.fill();
 c.restore()}
function divLabels(c){
 if(!DIV||!S.tgl.rsi)return;
 c.save();c.beginPath();c.rect(0,0,paneW(),paneH());c.clip();
 c.font='11px system-ui';c.textAlign='center';
 const one=(list,col,txt,pick,off)=>{list.forEach(d=>{
  const p1=S.bars[d.prev],p2=S.bars[d.i];if(!p1||!p2)return;
  const x1=X(p1.time),y1=Y(pick(p1)),x2=X(p2.time),y2=Y(pick(p2));
  if(x1==null||y1==null||x2==null||y2==null)return;
  c.strokeStyle=col;c.lineWidth=1;c.setLineDash([3,2]);
  c.beginPath();c.moveTo(x1,y1);c.lineTo(x2,y2);c.stroke();c.setLineDash([]);
  c.fillStyle=col;c.fillText(txt,x2,y2+off)})};
 one(DIV.bull,'#26a69a','دايفرجنس صاعد',b=>b.low,16);
 one(DIV.bear,'#ef5350','دايفرجنس هابط',b=>b.high,-8);
 c.restore()}
const prevRender=render;
render=function(){prevRender();try{psarDots(ctx);ichiCloud(ctx);divLabels(ctx)}catch(e){}};

/* ---------- طبقة الرسم على بانل الـ RSI ---------- */
const rc=document.createElement('canvas');
rc.style.cssText='position:absolute;inset:0;pointer-events:none;z-index:2';
$('rsiwrap').appendChild(rc);
function rsize(){const w=$('rsiwrap').clientWidth,h=$('rsiwrap').clientHeight,dpr=window.devicePixelRatio||1;
 if(!w||!h)return;
 if(rc.width!==Math.round(w*dpr)||rc.height!==Math.round(h*dpr)){rc.width=Math.round(w*dpr);rc.height=Math.round(h*dpr);rc.style.width=w+'px';rc.style.height=h+'px'}}
function divPane(){
 rsize();
 const c=rc.getContext('2d'),dpr=window.devicePixelRatio||1;
 c.setTransform(dpr,0,0,dpr,0,0);c.clearRect(0,0,rc.width,rc.height);
 if(!DIV||!S.tgl.rsi)return;
 const ts2=rsiChart.timeScale();
 c.font='10px system-ui';c.textAlign='center';
 const one=(list,col,txt,off)=>{list.forEach(d=>{
  const t1=S.T[d.prev],t2=S.T[d.i],v1=DIV.r[d.prev],v2=DIV.r[d.i];
  if(t1==null||t2==null||v1==null||v2==null)return;
  const x1=ts2.timeToCoordinate(t1),x2=ts2.timeToCoordinate(t2);
  const y1=rsiS.priceToCoordinate(v1),y2=rsiS.priceToCoordinate(v2);
  if(x1==null||y1==null||x2==null||y2==null)return;
  c.strokeStyle=col;c.lineWidth=1;c.setLineDash([3,2]);
  c.beginPath();c.moveTo(x1,y1);c.lineTo(x2,y2);c.stroke();c.setLineDash([]);
  c.fillStyle=col;c.fillText(txt,x2,y2+off)})};
 one(DIV.bull,'#26a69a','Bull',-6);
 one(DIV.bear,'#ef5350','Bear',12)}
let lastSig='';
(function loop(){requestAnimationFrame(loop);
 if(!S.tgl||!S.tgl.rsi){return}
 const r=rsiChart.timeScale().getVisibleLogicalRange();
 const sig=[r&&r.from,r&&r.to,S.T?S.T.length:0,divVer,$('rsiwrap').clientWidth].join('|');
 if(sig!==lastSig){lastSig=sig;try{divPane()}catch(e){}}})();

/* ---------- التوجلز في قايمة المؤشرات ---------- */
[['ichimoku','Ichimoku Cloud — سحابة إيشيموكو'],['supertrend','Supertrend — الاتجاه اللحظي'],
 ['psar','Parabolic SAR — نقاط الانعكاس'],['adx','ADX / DMI — قوة الاتجاه'],
 ['stoch','Stochastic — ستوكاستيك'],['stochrsi','Stoch RSI — ستوكاستيك RSI'],
 ['cci','CCI — مؤشر قناة السلع'],['wpr','Williams %R — ويليامز'],
 ['ao','Awesome Oscillator — أوسوم'],['atr','ATR — متوسط المدى الحقيقي'],
 ['keltner','Keltner Channels — قنوات كيلتنر'],['mfi','MFI — تدفق الأموال'],
 ['pivots','Pivot Points — نقاط البيفوت']].forEach(([k,t])=>{
 const l=document.createElement('label');
 l.innerHTML='<input type="checkbox" data-i="'+k+'"> '+t;
 $('ind').appendChild(l);
 const i=l.querySelector('input');
 i.checked=!!S.tgl[k];
 i.onchange=()=>{S.tgl[k]=i.checked;SV('egx_tgl',S.tgl);try{setLines()}catch(e){}dirty=true}});

const base=setLines;
setLines=function(){base();try{draw()}catch(e){console.error('tvinds',e.stack)}};
try{draw()}catch(e){console.error('tvinds',e.stack)}
})();
