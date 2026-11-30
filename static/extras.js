/* Chart type (candles / Heikin Ashi / line / area) and Technical Summary gauge. Free, all client-side. */
(function(){
const $=id=>document.getElementById(id);
const top=$('top'),ref=$('indbtn');
/* ---------- chart type ---------- */
let CT=(function(){try{return localStorage.getItem('egx_ctype')||'candle'}catch(e){return'candle'}})(),ln=null;
const OFF='rgba(0,0,0,0)';
function ha(b){const o=[];let po=null,pc=null;b.forEach(x=>{const c=(x.open+x.high+x.low+x.close)/4;const op=po==null?(x.open+x.close)/2:(po+pc)/2;o.push({time:x.time,open:op,high:Math.max(x.high,op,c),low:Math.min(x.low,op,c),close:c});po=op;pc=c});return o}
function ctApply(){
 if(ln){try{chart.removeSeries(ln)}catch(e){}ln=null}
 const up='#26a69a',dn='#ef5350';
 if(CT==='line'||CT==='area'){
  cs.applyOptions({upColor:OFF,downColor:OFF,wickUpColor:OFF,wickDownColor:OFF,borderUpColor:OFF,borderDownColor:OFF,borderVisible:false,priceLineVisible:false,lastValueVisible:false});
  ln=CT==='line'?chart.addLineSeries({color:'#2962ff',lineWidth:2,priceLineVisible:true,lastValueVisible:true,crosshairMarkerVisible:true}):chart.addAreaSeries({lineColor:'#2962ff',topColor:'rgba(41,98,255,.35)',bottomColor:'rgba(41,98,255,.02)',lineWidth:2,priceLineVisible:true,lastValueVisible:true});
  ln.setData(S.bars.map(b=>({time:b.time,value:b.close})));
 }else{
  cs.applyOptions({upColor:up,downColor:dn,wickUpColor:up,wickDownColor:dn,borderUpColor:up,borderDownColor:dn,borderVisible:false,priceLineVisible:true,lastValueVisible:true});
  if(CT==='ha')cs.setData(ha(S.bars));
  else cs.setData(S.bars.map(({time,open,high,low,close})=>({time,open,high,low,close})));
 }
}
const _ab=applyBars;applyBars=function(){const r=_ab.apply(this,arguments);try{ctApply()}catch(e){}return r};
const sel=document.createElement('select');sel.id='ctype';sel.title='نوع الشارت';sel.className='tbtn';
sel.style.cssText='background:var(--bg2,#1e222d);color:var(--txt,#d1d4dc);border:1px solid #2a2e39;border-radius:4px;padding:5px 4px;font:inherit';
[['candle','🕯 شموع'],['ha','🕯 هايكن آشي'],['line','📈 خط'],['area','📈 مساحة']].forEach(x=>{const o=document.createElement('option');o.value=x[0];o.textContent=x[1];sel.appendChild(o)});
sel.value=CT;sel.onchange=()=>{CT=sel.value;try{localStorage.setItem('egx_ctype',CT)}catch(e){}ctApply();if(typeof dirty!=='undefined')dirty=true};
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
