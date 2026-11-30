/* Portfolio tracker: holdings, avg cost, P&L, sector concentration, correlation matrix, CSV import/export.
   Stored in localStorage key egx_pf (included in the automatic backup file). */
(function(){
const $=id=>document.getElementById(id);
const KEY='egx_pf';
const load=()=>{try{return JSON.parse(localStorage.getItem(KEY)||'[]')}catch(e){return[]}};
const save=l=>localStorage.setItem(KEY,JSON.stringify(l));
const f=(n,d=2)=>n==null||isNaN(n)?'-':Number(n).toLocaleString('en-US',{minimumFractionDigits:d,maximumFractionDigits:d});
let QX={};const px=s=>{let q=null;try{q=S.quotes&&S.quotes[s]}catch(e){}q=q||QX[s]||null;return q&&q.c!=null?q.c:null};
const sec=s=>typeof secOf==='function'?secOf(s):'أخرى';
const inp='background:#131722;color:#fff;border:1px solid #2a2e39;border-radius:6px;padding:6px;font:inherit;min-width:0';
function addPos(l,s,q,c){s=(s||'').toUpperCase().replace('.CA','').trim();q=+q;c=+c;if(!s||!(q>0)||!(c>=0))return false;
 const h=l.find(x=>x.s===s);if(h){const tq=h.q+q;h.c=(h.c*h.q+c*q)/tq;h.q=tq}else l.push({s,q,c});return true}
function corr(a,b){const n=Math.min(a.length,b.length);if(n<20)return null;a=a.slice(-n);b=b.slice(-n);const ma=a.reduce((x,y)=>x+y,0)/n,mb=b.reduce((x,y)=>x+y,0)/n;let sa=0,sb=0,sc=0;for(let i=0;i<n;i++){sa+=(a[i]-ma)**2;sb+=(b[i]-mb)**2;sc+=(a[i]-ma)*(b[i]-mb)}return sa&&sb?sc/Math.sqrt(sa*sb):null}
async function matrix(box,syms){
 box.innerHTML='...جاري حساب الارتباط';const R={};
 await Promise.all(syms.map(async s=>{try{const j=await(await fetch('/api/bars/'+s+'?tf=D')).json();const m={};let p=null;(j.bars||[]).slice(-150).forEach(b=>{if(p!=null)m[b.time]=b.close/p-1;p=b.close});R[s]=m}catch(e){R[s]={}}}));
 const get=(x,y)=>{const t=Object.keys(R[x]).filter(k=>k in R[y]);return[t.map(k=>R[x][k]),t.map(k=>R[y][k])]};
 const cl=v=>v==null?'#2a2e39':v>=0?`rgba(239,83,80,${.15+.7*v})`:`rgba(38,166,154,${.15+.7*-v})`;
 box.innerHTML='<table style="border-collapse:collapse;font-size:11px;direction:ltr"><tr><td></td>'+syms.map(s=>`<td style="padding:3px 5px;color:#9aa0ad">${s}</td>`).join('')+'</tr>'+syms.map(x=>`<tr><td style="padding:3px 5px;color:#9aa0ad">${x}</td>`+syms.map(y=>{const v=x===y?1:corr(...get(x,y));return`<td style="padding:3px 5px;text-align:center;background:${cl(v)}">${v==null?'-':v.toFixed(2)}</td>`}).join('')+'</tr>').join('')+'</table><div style="color:#787b86;font-size:11px;margin-top:4px">ارتباط العوائد اليومية آخر ~150 يوم. أحمر = بيتحركوا مع بعض (تركّز مخاطر)، أخضر = عكس بعض.</div>'}
function draw(m){
 const l=load();let tv=0,tc=0;const rows=l.map(h=>{const p=px(h.s),v=p==null?null:p*h.q,cost=h.c*h.q;if(v!=null){tv+=v}tc+=cost;return{...h,p,v,cost,pl:v==null?null:v-cost}});
 const bySec={};rows.forEach(r=>{const k=sec(r.s);bySec[k]=(bySec[k]||0)+(r.v!=null?r.v:r.cost)});const stot=Object.values(bySec).reduce((a,b)=>a+b,0)||1;
 const tpl=rows.map((r,i)=>{const w=r.v!=null&&tv?100*r.v/tv:null,cc=r.pl==null?'#9aa0ad':r.pl>=0?'#26a69a':'#ef5350';return`<tr style="border-top:1px solid #2a2e39"><td style="padding:4px"><b>${r.s}</b><div style="color:#787b86;font-size:10px">${sec(r.s)}</div></td><td>${f(r.q,0)}</td><td>${f(r.c)}</td><td>${f(r.p)}</td><td>${f(r.v,0)}</td><td style="color:${cc};direction:ltr">${r.pl==null?'-':(r.pl>=0?'+':'')+f(r.pl,0)}<div style="font-size:10px">${r.pl==null?'':(r.pl>=0?'+':'')+f(100*r.pl/r.cost,1)+'%'}</div></td><td>${w==null?'-':f(w,1)+'%'}</td><td><button data-d="${i}" style="background:none;border:0;color:#ef5350;cursor:pointer">✕</button></td></tr>`}).join('');
 const secs=Object.entries(bySec).sort((a,b)=>b[1]-a[1]).map(([k,v])=>{const w=100*v/stot;return`<div style="display:flex;align-items:center;gap:6px;font-size:12px"><span style="width:120px;overflow:hidden;white-space:nowrap">${k}</span><div style="flex:1;background:#131722;border-radius:3px;height:10px"><div style="width:${w}%;background:${w>40?'#ef5350':'#2962ff'};height:10px;border-radius:3px"></div></div><span style="width:44px;text-align:left;direction:ltr">${f(w,0)}%</span></div>`}).join('');
 const warn=Object.entries(bySec).filter(([k,v])=>100*v/stot>40).map(([k])=>k);
 const tp=tv-tc;
 m.innerHTML=`<div style="background:#1e222d;border:1px solid #2a2e39;border-radius:12px;padding:14px 16px;width:min(640px,96vw);max-height:92vh;overflow:auto;direction:rtl;color:#d1d4dc;font-size:13px">
 <div style="display:flex;justify-content:space-between;align-items:center"><b>💼 محفظتي</b><button id="pfx" style="background:none;border:0;color:#fff;font-size:18px;cursor:pointer">✕</button></div>
 <div style="display:flex;gap:6px;margin:8px 0;flex-wrap:wrap"><input id="pfs" placeholder="رمز السهم" style="${inp};width:90px"><input id="pfq" type="number" placeholder="الكمية" style="${inp};width:80px"><input id="pfc" type="number" step="0.01" placeholder="سعر الشراء" style="${inp};width:90px"><button id="pfa" style="${inp};background:#2962ff;border:0;cursor:pointer">إضافة / زيادة مركز</button></div>
 ${l.length?`<div style="display:flex;gap:14px;margin:6px 0"><div>القيمة: <b>${f(tv,0)}</b></div><div>التكلفة: <b>${f(tc,0)}</b></div><div style="color:${tp>=0?'#26a69a':'#ef5350'};direction:ltr">الربح/الخسارة: <b>${tp>=0?'+':''}${f(tp,0)} (${tc?f(100*tp/tc,1):'0'}%)</b></div></div>
 <div style="overflow:auto"><table style="width:100%;border-collapse:collapse;text-align:right"><tr style="color:#787b86;font-size:11px"><td>السهم</td><td>الكمية</td><td>متوسط التكلفة</td><td>آخر سعر</td><td>القيمة</td><td>ربح/خسارة</td><td>الوزن</td><td></td></tr>${tpl}</table></div>
 <div style="margin-top:10px"><b style="font-size:12px">توزيع القطاعات</b>${secs}${warn.length?`<div style="color:#ef5350;font-size:12px;margin-top:4px">⚠️ تركّز عالي (أكتر من 40%) في: ${warn.join('، ')}</div>`:''}</div>
 <div style="margin-top:10px"><button id="pfm" style="${inp};cursor:pointer">📊 مصفوفة الارتباط</button><div id="pfmx" style="margin-top:6px;overflow:auto"></div></div>`:'<div style="color:#9aa0ad;padding:10px">المحفظة فاضية. ضيف أول مركز من فوق، أو استورد ملف CSV.</div>'}
 <div style="display:flex;gap:6px;margin-top:10px;flex-wrap:wrap"><button id="pfi" style="${inp};cursor:pointer">استيراد CSV</button><button id="pfe" style="${inp};cursor:pointer">تصدير CSV</button></div>
 <div style="color:#787b86;font-size:11px;line-height:1.6;margin-top:8px">الأسعار من قائمة المتابعة (متأخرة حوالي 15 دقيقة). ملف CSV: أعمدة الرمز والكمية وسعر الشراء (symbol,qty,cost)، سطر لكل صفقة، والصفقات المتكررة لنفس السهم بتتجمع بمتوسط مرجّح. استيراد كشوف PDF من الوسطاء مش مدعوم. المحفظة محفوظة على جهازك وبتدخل في النسخة الاحتياطية.</div></div>`;
 $('pfx').onclick=()=>m.remove();
 $('pfa').onclick=()=>{const L=load();if(!addPos(L,$('pfs').value,$('pfq').value,$('pfc').value)){alert('اكتب الرمز والكمية وسعر الشراء');return}save(L);draw(m)};
 m.querySelectorAll('[data-d]').forEach(b=>b.onclick=()=>{const L=load();L.splice(+b.dataset.d,1);save(L);draw(m)});
 if($('pfm'))$('pfm').onclick=()=>matrix($('pfmx'),l.map(x=>x.s).slice(0,10));
 $('pfe').onclick=()=>{const t='symbol,qty,cost\n'+load().map(h=>h.s+','+h.q+','+h.c).join('\n');const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([t],{type:'text/csv'}));a.download='egx-portfolio.csv';a.click()};
 $('pfi').onclick=()=>{const i=document.createElement('input');i.type='file';i.accept='.csv,text/csv,text/plain';i.onchange=async()=>{const t=await i.files[0].text();const L=load();let n=0;const lines=t.split(/\r?\n/).map(s=>s.trim()).filter(Boolean);let ci=[0,1,2];const h=lines[0].toLowerCase().split(/[;,\t]/).map(x=>x.trim());if(h.some(x=>/symbol|رمز|ticker|سهم/.test(x))){const g=re=>h.findIndex(x=>re.test(x));ci=[g(/symbol|رمز|ticker|سهم/),g(/qty|quantity|كمية|shares/),g(/cost|price|سعر|avg/)];lines.shift()}
  lines.forEach(r=>{const p=r.split(/[;,\t]/).map(x=>x.trim());if(addPos(L,p[ci[0]],(p[ci[1]]||'').replace(/,/g,''),(p[ci[2]]||'').replace(/,/g,'')))n++});save(L);draw(m);alert('اتستورد '+n+' صف من '+lines.length)};i.click()}}
function open(){let m=$('pfdlg');if(m){m.remove();return}m=document.createElement('div');m.id='pfdlg';m.style.cssText='position:fixed;inset:0;z-index:85;background:#000a;display:flex;align-items:center;justify-content:center';m.onclick=e=>{if(e.target===m)m.remove()};document.body.appendChild(m);draw(m);fetch('/api/quotes').then(r=>r.json()).then(j=>{QX=j||{};if($('pfdlg'))draw(m)}).catch(()=>{})}
const b=document.createElement('button');b.className='tbtn';b.id='pfbtn';b.textContent='💼 محفظتي';b.onclick=open;$('top').insertBefore(b,$('indbtn'));
window.EGXPortfolio={open};
})();
