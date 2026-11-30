/* الفاحص + الملخص الفني + تفاصيل السهم (بيانات ماسح TradingView عبر /api/screener، طلب واحد لكل الأسهم) */
(function(){
const $=id=>document.getElementById(id);
const DATA={rows:{},t:0};
const NAMES=()=>{const m={};(S.stocks||[]).forEach(s=>m[s.symbol]=s.name||'');return m};
const nz=v=>v!=null&&isFinite(v);
const fx=(v,d)=>nz(v)?(+v).toFixed(d==null?2:d):'-';
const fpx=v=>{if(!nz(v))return '-';const a=Math.abs(v);return a>=1000?(+v).toFixed(0):a>=100?(+v).toFixed(1):(+v).toFixed(2)};
const fvol=v=>{if(!nz(v)||v<=0)return '-';return v>=1e9?(v/1e9).toFixed(2)+'B':v>=1e6?(v/1e6).toFixed(2)+'M':v>=1e3?(v/1e3).toFixed(1)+'K':String(Math.round(v))};
const fpc=v=>nz(v)?((v>0?'+':'')+(+v).toFixed(2)+'%'):'-';
const cls=v=>!nz(v)?'':v>0?'up':v<0?'dn':'';

/* ---------- التصويت الفني ---------- */
const LAB=['بيع قوي','بيع','محايد','شراء','شراء قوي'],COL=['#c62828','#ef5350','#9598a1','#26a69a','#00c9a7'];
const lvl=s=>s>=0.5?4:s>=0.1?3:s<=-0.5?0:s<=-0.1?1:2;
function votes(r){
 const osc=[],ma=[];
 const act=(a)=>a>0?'شراء':a<0?'بيع':'محايد';
 if(nz(r.rsi))osc.push(['RSI (14)',fx(r.rsi,1),r.rsi<30?1:r.rsi>70?-1:0]);
 if(nz(r.sk)&&nz(r.sd))osc.push(['Stoch %K',fx(r.sk,1),r.sk<20&&r.sk>r.sd?1:r.sk>80&&r.sk<r.sd?-1:0]);
 if(nz(r.mac)&&nz(r.sig))osc.push(['MACD',fx(r.mac,3),r.mac>r.sig?1:r.mac<r.sig?-1:0]);
 if(nz(r.adx)&&nz(r.dip)&&nz(r.dim))osc.push(['ADX (14)',fx(r.adx,1),r.adx>20&&r.dip>r.dim?1:r.adx>20&&r.dim>r.dip?-1:0]);
 [['SMA 20','s20'],['SMA 50','s50'],['SMA 200','s200'],['EMA 20','e20'],['EMA 50','e50'],['EMA 200','e200']].forEach(([n,k])=>{
  if(nz(r[k])&&nz(r.c))ma.push([n,fx(r[k],2),r.c>r[k]?1:r.c<r[k]?-1:0])});
 const cnt=l=>({b:l.filter(x=>x[2]>0).length,s:l.filter(x=>x[2]<0).length,n:l.filter(x=>x[2]===0).length,list:l});
 const o=cnt(osc),m=cnt(ma),all=osc.concat(ma),sm=cnt(all);
 const sc=n=>n.list.length?(n.b-n.s)/n.list.length:null;
 o.score=sc(o);m.score=sc(m);sm.score=sc(sm);
 sm.lvl=sm.score==null?null:lvl(sm.score);o.lvl=o.score==null?null:lvl(o.score);m.lvl=m.score==null?null:lvl(m.score);
 sm.act=act;return{osc:o,ma:m,sum:sm}}
const rateOf=r=>{if(!r)return null;if(r._v)return r._v;r._v=votes(r);return r._v};

/* ---------- CSS ---------- */
const css=document.createElement('style');css.textContent=`
#tabs button{padding:10px 4px;font-size:12px}
#right.wide{width:min(720px,62vw)}
.gz{display:flex;flex-direction:column;align-items:center;gap:4px}
.gz svg{width:210px;height:118px}
.gz .gl{font-size:18px;font-weight:700;margin-top:-6px}
.gz .gc{display:flex;gap:6px;width:100%;margin-top:6px}
.gz .gc div{flex:1;background:var(--panel);border-radius:6px;padding:5px 4px;text-align:center;font-size:11px;color:var(--dim)}
.gz .gc b{display:block;font-size:13px;margin-top:2px}
.vt{width:100%;border-collapse:collapse;font-size:12px;margin-top:6px}.vt td{padding:3px 4px;border-bottom:1px solid #1b1f2b}.vt td:nth-child(2){direction:ltr;text-align:left;color:var(--dim)}.vt td:nth-child(3){text-align:left;font-weight:600}
.dg{display:grid;grid-template-columns:1fr 1fr;gap:6px;margin-top:8px}
.dg div{background:var(--panel);border-radius:6px;padding:5px 6px;font-size:11px;color:var(--dim);text-align:center}.dg b{display:block;font-size:13px;margin-top:2px;direction:ltr}
.rb{position:relative;height:6px;background:linear-gradient(90deg,#ef5350,#9598a1,#26a69a);border-radius:3px;margin:14px 6px 4px}
.rb i{position:absolute;top:-4px;width:3px;height:14px;background:#fff;border-radius:2px;transform:translateX(-50%)}
.rbl{display:flex;justify-content:space-between;font-size:11px;color:var(--dim);direction:ltr}
.vb{height:6px;background:var(--panel);border-radius:3px;margin:6px 0 2px;overflow:hidden}.vb i{display:block;height:100%;background:#2962ff}
#scr-bar{padding:8px;display:flex;flex-direction:column;gap:6px;border-bottom:1px solid var(--line);position:sticky;top:0;background:var(--bg);z-index:3}
#scr-bar .r{display:flex;gap:4px;flex-wrap:wrap;align-items:center}
.sbt{padding:5px 9px;border-radius:5px;color:var(--dim);background:var(--panel);font-size:12px}.sbt.on{color:#fff;background:#1b2a4d;outline:1px solid #2962ff}
.chip{padding:4px 9px;border-radius:12px;background:var(--panel);color:var(--txt);font-size:11px;border:1px solid var(--line)}.chip.on{background:#1b2a4d;border-color:#2962ff;color:#7fa4ff}
#scr-q,#scr-rt{background:var(--panel);border:1px solid var(--line);border-radius:6px;padding:5px 8px;font-size:12px}#scr-q{flex:1;min-width:90px}
#scr-wrap{overflow-x:auto}
#scr-tbl{width:100%;border-collapse:collapse;font-size:12px;white-space:nowrap}
#scr-tbl th{position:sticky;top:0;background:var(--bg);color:var(--dim);font-weight:600;padding:6px 6px;cursor:pointer;border-bottom:1px solid var(--line);text-align:left;direction:ltr}
#scr-tbl th:first-child,#scr-tbl td:first-child{text-align:right;direction:ltr}
#scr-tbl td{padding:5px 6px;border-bottom:1px solid #1b1f2b;text-align:left;direction:ltr}
#scr-tbl tr.sr{cursor:pointer}#scr-tbl tr.sr:hover{background:var(--hov)}#scr-tbl tr.cur{background:#1b2a4d}
#scr-tbl small{display:block;color:var(--dim);font-size:10px;max-width:110px;overflow:hidden;text-overflow:ellipsis;direction:rtl;text-align:left}
#scr-cnt{font-size:11px;color:var(--dim)}
.rt{font-weight:700;font-size:11px}
`;document.head.appendChild(css);

/* ---------- الجيج ---------- */
function arc(cx,cy,r,a0,a1){const p=a=>[cx+r*Math.cos(a*Math.PI/180),cy+r*Math.sin(a*Math.PI/180)];const[x0,y0]=p(a0),[x1,y1]=p(a1);return `M${x0.toFixed(1)} ${y0.toFixed(1)}A${r} ${r} 0 0 1 ${x1.toFixed(1)} ${y1.toFixed(1)}`}
function gauge(score,l){
 let segs='';for(let i=0;i<5;i++)segs+=`<path d="${arc(105,100,78,180+i*36+1.5,180+(i+1)*36-1.5)}" stroke="${COL[i]}" stroke-width="${i===l?15:9}" fill="none" opacity="${i===l?1:.45}"/>`;
 const a=(180+(Math.max(-1,Math.min(1,score))+1)/2*180)*Math.PI/180,x=105+62*Math.cos(a),y=100+62*Math.sin(a);
 return `<svg viewBox="0 0 210 118">${segs}<line x1="105" y1="100" x2="${x.toFixed(1)}" y2="${y.toFixed(1)}" stroke="#fff" stroke-width="3" stroke-linecap="round"/><circle cx="105" cy="100" r="5" fill="#fff"/><text x="14" y="116" fill="#787b86" font-size="10">بيع</text><text x="178" y="116" fill="#787b86" font-size="10">شراء</text></svg>`}

/* ---------- كروت التحليل: الملخص الفني + تفاصيل السهم ---------- */
const an=$('p-an');
const gcard=document.createElement('div');gcard.className='card';gcard.id='tgcard';
const dcard=document.createElement('div');dcard.className='card';dcard.id='sdcard';
if(an){an.insertBefore(dcard,an.firstChild);an.insertBefore(gcard,an.firstChild)}
function cntBox(t,n){if(!n||!n.list.length)return `<div>${t}<b>-</b></div>`;return `<div>${t}<b style="direction:ltr"><span class="dn">${n.s}</span> · <span style="color:var(--dim)">${n.n}</span> · <span class="up">${n.b}</span></b><i style="font-style:normal;font-size:9px;display:block;direction:ltr">sell · neutral · buy</i></div>`}
function renderCards(){
 const sym=S.sym,r=DATA.rows[sym];
 if(!r){const m=DATA.t?'غير متاح لهذا الرمز (المؤشرات مش داخل الفاحص)':(DATA.err?'تعذر تحميل بيانات الفاحص، جرّب تحديث التطبيق':'جاري تحميل البيانات...');gcard.innerHTML=`<h3 style="margin:0 0 6px">📊 الملخص الفني</h3><div style="color:var(--dim)">${m}</div>`;dcard.innerHTML=`<h3 style="margin:0 0 6px">📋 تفاصيل السهم</h3><div style="color:var(--dim)">${m}</div>`;return}
 const v=rateOf(r),sm=v.sum;
 if(sm.score==null)gcard.innerHTML=`<h3 style="margin:0 0 6px">📊 الملخص الفني</h3><div style="color:var(--dim)">بيانات المؤشرات غير كافية (سهم قليل التداول)</div>`;
 else gcard.innerHTML=`<h3 style="margin:0 0 4px">📊 الملخص الفني</h3><div class="gz">${gauge(sm.score,sm.lvl)}<div class="gl" style="color:${COL[sm.lvl]}">${LAB[sm.lvl]}</div>
  <div class="gc">${cntBox('المتذبذبات',v.osc)}${cntBox('المتوسطات',v.ma)}${cntBox('الإجمالي',sm)}</div></div>
  <details style="margin-top:8px"><summary style="cursor:pointer;color:var(--dim);font-size:12px">تفاصيل التصويت (${sm.list.length} مؤشر)</summary><table class="vt">${sm.list.map(x=>`<tr><td>${x[0]}</td><td>${x[1]}</td><td class="${x[2]>0?'up':x[2]<0?'dn':''}">${x[2]>0?'شراء':x[2]<0?'بيع':'محايد'}</td></tr>`).join('')}</table></details>
  <div style="color:var(--dim);font-size:10px;margin-top:6px">تصويت بسيط على RSI وStoch وMACD وADX والمتوسطات SMA/EMA (20/50/200) على الإطار اليومي. للمعلومات فقط.</div>`;
 const rv=nz(r.v)&&nz(r.av)&&r.av>0?r.v/r.av:null;
 const pos=nz(r.c)&&nz(r.h)&&nz(r.l)&&r.h>r.l?Math.max(0,Math.min(100,(r.c-r.l)/(r.h-r.l)*100)):null;
 const pf=[['أسبوع',r.pw],['شهر',r.p1],['3 شهور',r.p3],['6 شهور',r.p6],['من أول السنة',r.py],['سنة',r.p12]];
 const nm=(NAMES()[sym]||'');
 dcard.innerHTML=`<h3 style="margin:0 0 6px">📋 تفاصيل السهم</h3>
  <div style="display:flex;align-items:baseline;gap:8px;direction:ltr;justify-content:flex-end"><span class="${cls(r.ch)}" style="font-size:12px">${fpc(r.ch)}</span><b style="font-size:20px">${fpx(r.c)}</b><span style="color:var(--dim)">${sym}</span></div>
  <div style="color:var(--dim);font-size:11px;text-align:right">${nm}${r.sec?' · '+r.sec:''}</div>
  <div style="margin-top:8px;font-size:12px;display:flex;justify-content:space-between"><span>الحجم: <b style="direction:ltr;display:inline-block">${fvol(r.v)}</b></span><span>متوسط 30 يوم: <b style="direction:ltr;display:inline-block">${fvol(r.av)}</b></span></div>
  <div class="vb"><i style="width:${rv==null?0:Math.min(100,rv*50)}%;${rv!=null&&rv>=2?'background:#ffeb3b':''}"></i></div>
  <div style="font-size:12px;color:var(--dim)">الحجم النسبي: <b class="${rv!=null&&rv>=1.5?'up':''}" style="direction:ltr;display:inline-block">${rv==null?'-':rv.toFixed(2)+'x'}</b></div>
  <div class="dg">${pf.map(([t,x])=>`<div>${t}<b class="${cls(x)}">${fpc(x)}</b></div>`).join('')}</div>
  <div style="margin-top:12px;font-size:12px">نطاق 52 أسبوع${pos!=null?` <span style="color:var(--dim)">(${pos.toFixed(0)}% من القاع${nz(r.h)&&r.h>0?` · ${((r.c/r.h-1)*100).toFixed(1)}% من القمة`:''})</span>`:''}</div>
  <div class="rb"><i style="left:${pos==null?50:pos}%"></i></div><div class="rbl"><span>${fpx(r.l)}</span><span>${fpx(r.h)}</span></div>`}

/* ---------- تبويب الفاحص ---------- */
const tabs=$('tabs'),right=$('right');
const btn=document.createElement('button');btn.dataset.p='scr';btn.textContent='🔎 الفاحص';tabs.appendChild(btn);
const pane=document.createElement('div');pane.className='pane';pane.id='p-scr';
pane.innerHTML=`<div id="scr-bar"><div class="r"><button class="sbt on" data-v="ov">نظرة عامة</button><button class="sbt" data-v="pf">الأداء</button><button class="sbt" data-v="tc">الفني</button><span style="flex:1"></span><button class="sbt" id="scr-w" title="توسيع/تصغير اللوحة">↔</button><button class="sbt" id="scr-csv" title="تصدير CSV">⬇ CSV</button></div>
<div class="r"><input id="scr-q" placeholder="بحث بالرمز أو الاسم..."><select id="scr-rt"><option value="">كل التقييمات</option><option value="4">شراء قوي</option><option value="3">شراء</option><option value="2">محايد</option><option value="1">بيع</option><option value="0">بيع قوي</option></select></div>
<div class="r" id="scr-chips"><button class="chip" data-c="hi">🔝 قرب أعلى 52 أسبوع</button><button class="chip" data-c="rv">📈 حجم نسبي عالي</button><button class="chip" data-c="os">🧊 ذروة بيع (RSI&lt;30)</button><button class="chip" data-c="ob">🔥 ذروة شراء (RSI&gt;70)</button></div>
<div id="scr-cnt"></div></div><div id="scr-wrap"><table id="scr-tbl"></table></div>`;
right.appendChild(pane);
const ST={v:'ov',chips:{},sortK:'ch',sortD:-1,q:'',rt:''};
const ratingOf=r=>{const v=rateOf(r);return v&&v.sum.lvl!=null?v.sum.lvl:null};
const rvOf=r=>nz(r.v)&&nz(r.av)&&r.av>0?r.v/r.av:null;
const posOf=r=>nz(r.c)&&nz(r.h)&&nz(r.l)&&r.h>r.l?(r.c-r.l)/(r.h-r.l)*100:null;
const ratTxt=r=>{const l=ratingOf(r);return l==null?'<span style="color:var(--dim)">-</span>':`<span class="rt" style="color:${COL[l]}">${LAB[l]}</span>`};
const macH=r=>nz(r.mac)&&nz(r.sig)?r.mac-r.sig:null;
const maVotes=r=>{const v=rateOf(r);return v&&v.ma.list.length?v.ma.b-v.ma.s:null};
const COLS={
 ov:[['sym','رمز',r=>r._s,null,r=>r._s],['c','آخر',r=>r.c,r=>fpx(r.c)],['ch','التغير%',r=>r.ch,r=>`<span class="${cls(r.ch)}">${fpc(r.ch)}</span>`],['rv','حجم نسبي',rvOf,r=>{const x=rvOf(r);return x==null?'-':`<span class="${x>=2?'up':''}">${x.toFixed(2)}x</span>`}],['v','الحجم',r=>r.v,r=>fvol(r.v)],['pos','موقع 52أ',posOf,r=>{const x=posOf(r);return x==null?'-':x.toFixed(0)+'%'}],['rt','التقييم',ratingOf,ratTxt]],
 pf:[['sym','رمز',r=>r._s,null,r=>r._s],['pw','أسبوع',r=>r.pw,r=>`<span class="${cls(r.pw)}">${fpc(r.pw)}</span>`],['p1','شهر',r=>r.p1,r=>`<span class="${cls(r.p1)}">${fpc(r.p1)}</span>`],['p3','3 شهور',r=>r.p3,r=>`<span class="${cls(r.p3)}">${fpc(r.p3)}</span>`],['p6','6 شهور',r=>r.p6,r=>`<span class="${cls(r.p6)}">${fpc(r.p6)}</span>`],['py','YTD',r=>r.py,r=>`<span class="${cls(r.py)}">${fpc(r.py)}</span>`],['p12','سنة',r=>r.p12,r=>`<span class="${cls(r.p12)}">${fpc(r.p12)}</span>`]],
 tc:[['sym','رمز',r=>r._s,null,r=>r._s],['rt','التقييم',ratingOf,ratTxt],['rsi','RSI',r=>r.rsi,r=>`<span class="${r.rsi<30?'up':r.rsi>70?'dn':''}">${fx(r.rsi,1)}</span>`],['sk','Stoch',r=>r.sk,r=>fx(r.sk,1)],['mh','MACD',macH,r=>{const x=macH(r);return x==null?'-':`<span class="${cls(x)}">${x>0?'▲':'▼'}</span>`}],['adx','ADX',r=>r.adx,r=>fx(r.adx,1)],['mv','متوسطات',maVotes,r=>{const x=maVotes(r);return x==null?'-':`<span class="${cls(x)}">${x>0?'+':''}${x}/6</span>`}]]};
const sub=(s)=>`<small>${s}</small>`;
let VIEW=[];
function filtered(){
 const nm=NAMES(),q=ST.q.trim().toUpperCase();let L=[];
 for(const s in DATA.rows){const r=DATA.rows[s];if(r.c==null)continue;r._s=s;r._n=nm[s]||'';
  if(q&&!s.includes(q)&&!r._n.toUpperCase().includes(q)&&!r._n.includes(ST.q.trim()))continue;
  if(ST.rt!==''&&ratingOf(r)!==+ST.rt)continue;
  if(ST.chips.hi&&!(nz(r.h)&&r.h>0&&r.c>=r.h*0.95))continue;
  if(ST.chips.rv&&!((rvOf(r)||0)>=2))continue;
  if(ST.chips.os&&!(nz(r.rsi)&&r.rsi<30))continue;
  if(ST.chips.ob&&!(nz(r.rsi)&&r.rsi>70))continue;
  L.push(r)}
 const col=COLS[ST.v].find(c=>c[0]===ST.sortK)||COLS[ST.v][1];
 const g=col[2];
 L.sort((a,b)=>{if(col[0]==='sym')return ST.sortD*a._s.localeCompare(b._s);const x=g(a),y=g(b);if(x==null&&y==null)return 0;if(x==null)return 1;if(y==null)return -1;return ST.sortD*(x-y)});
 return L}
function renderTable(){
 const cols=COLS[ST.v];VIEW=filtered();
 $('scr-cnt').textContent=DATA.t?`${VIEW.length} سهم${DATA.t?' · آخر تحديث '+new Date(DATA.t*1000).toLocaleTimeString('ar-EG',{hour:'2-digit',minute:'2-digit'}):''} · بيانات متأخرة ~15 دقيقة`:'جاري التحميل...';
 const head='<tr>'+cols.map(c=>`<th data-k="${c[0]}">${c[1]}${ST.sortK===c[0]?(ST.sortD>0?' ▲':' ▼'):''}</th>`).join('')+'</tr>';
 const body=VIEW.slice(0,300).map(r=>'<tr class="sr'+(r._s===S.sym?' cur':'')+'" data-s="'+r._s+'">'+cols.map((c,i)=>i===0?`<td><b>${r._s}</b>${sub(r._n)}</td>`:`<td>${c[3](r)}</td>`).join('')+'</tr>').join('');
 $('scr-tbl').innerHTML=head+body}
pane.addEventListener('click',e=>{
 const t=e.target.closest('[data-v]');if(t){ST.v=t.dataset.v;if(!COLS[ST.v].some(c=>c[0]===ST.sortK)){ST.sortK=COLS[ST.v][1][0];ST.sortD=-1}pane.querySelectorAll('.sbt[data-v]').forEach(b=>b.classList.toggle('on',b===t));renderTable();return}
 const c=e.target.closest('.chip');if(c){ST.chips[c.dataset.c]=!ST.chips[c.dataset.c];c.classList.toggle('on',!!ST.chips[c.dataset.c]);renderTable();return}
 const h=e.target.closest('th[data-k]');if(h){const k=h.dataset.k;if(ST.sortK===k)ST.sortD=-ST.sortD;else{ST.sortK=k;ST.sortD=k==='sym'?1:-1}renderTable();return}
 const r=e.target.closest('tr.sr');if(r&&window.go)go(r.dataset.s)});
$('scr-q').oninput=e=>{ST.q=e.target.value;renderTable()};
$('scr-rt').onchange=e=>{ST.rt=e.target.value;renderTable()};
$('scr-w').onclick=()=>{right.classList.toggle('wide');SV&&SV('egx_scrwide',right.classList.contains('wide'));if(window.fit)try{fit()}catch(_){}};
/* CSV: كل الأعمدة للصفوف الظاهرة بعد الفلاتر (UTF-8 مع BOM علشان Excel يقرأ العربي) */
$('scr-csv').onclick=()=>{
 const H=['الرمز','الاسم','السعر','التغير%','الحجم','متوسط حجم 30 يوم','الحجم النسبي','أداء أسبوع%','أداء شهر%','أداء 3 شهور%','أداء 6 شهور%','أداء YTD%','أداء سنة%','أعلى 52 أسبوع','أدنى 52 أسبوع','الموقع في نطاق 52 أسبوع%','RSI','Stoch K','ADX','التقييم الفني','القطاع'];
 const q=v=>{const s=v==null?'':String(v);return /[",\n]/.test(s)?'"'+s.replace(/"/g,'""')+'"':s};
 const rows=VIEW.map(r=>{const l=ratingOf(r),rv=rvOf(r),p=posOf(r);return [r._s,r._n,r.c,r.ch,r.v,r.av,rv==null?'':rv.toFixed(2),r.pw,r.p1,r.p3,r.p6,r.py,r.p12,r.h,r.l,p==null?'':p.toFixed(0),r.rsi==null?'':(+r.rsi).toFixed(1),r.sk==null?'':(+r.sk).toFixed(1),r.adx==null?'':(+r.adx).toFixed(1),l==null?'':LAB[l],r.sec].map(q).join(',')});
 const blob=new Blob(['\ufeff'+[H.map(q).join(',')].concat(rows).join('\r\n')],{type:'text/csv;charset=utf-8'});
 const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download='egx-screener-'+new Date().toISOString().slice(0,10)+'.csv';document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(a.href),4000)};
btn.onclick=()=>{document.querySelectorAll('#tabs button').forEach(x=>x.classList.toggle('on',x===btn));document.querySelectorAll('.pane').forEach(p=>p.classList.toggle('on',p.id==='p-scr'));load().then(renderTable);renderTable()};
try{if(LS('egx_scrwide',false))right.classList.add('wide')}catch(_){}

/* ---------- تحميل ---------- */
let busy=false;
/* المصدر الأساسي: ماسح TradingView مباشرة من متصفح المستخدم (سيرفر Render بيتحظر منه بـ 429).
   طلب POST بسيط (بدون preflight). لو فشل نجرب /api/screener على السيرفر. */
const TVC=['name','type','close','change','volume','average_volume_30d_calc','Perf.W','Perf.1M','Perf.3M','Perf.6M','Perf.YTD','Perf.Y','price_52_week_high','price_52_week_low','RSI','Stoch.K','Stoch.D','ADX','ADX+DI','ADX-DI','MACD.macd','MACD.signal','SMA20','SMA50','SMA200','EMA20','EMA50','EMA200','Recommend.All','sector'];
const TVK={close:'c',change:'ch',volume:'v',average_volume_30d_calc:'av','Perf.W':'pw','Perf.1M':'p1','Perf.3M':'p3','Perf.6M':'p6','Perf.YTD':'py','Perf.Y':'p12',price_52_week_high:'h',price_52_week_low:'l',RSI:'rsi','Stoch.K':'sk','Stoch.D':'sd',ADX:'adx','ADX+DI':'dip','ADX-DI':'dim','MACD.macd':'mac','MACD.signal':'sig',SMA20:'s20',SMA50:'s50',SMA200:'s200',EMA20:'e20',EMA50:'e50',EMA200:'e200','Recommend.All':'tv',sector:'sec'};
async function direct(){
 const r=await fetch('https://scanner.tradingview.com/egypt/scan',{method:'POST',body:JSON.stringify({columns:TVC,range:[0,1000]})});
 if(!r.ok)throw new Error('tv '+r.status);const j=await r.json();const rows={};
 (j.data||[]).forEach(d=>{const v={};TVC.forEach((c,i)=>v[c]=d.d[i]);const sym=d.s.split(':')[1];if(v.type!=='stock'||sym.includes('-'))return;
  const o={};for(const k in TVK){let x=v[k];if(typeof x==='number')x=isFinite(x)?Math.round(x*10000)/10000:null;o[TVK[k]]=x}rows[sym]=o});
 if(!Object.keys(rows).length)throw new Error('empty');return{t:Math.floor(Date.now()/1000),rows}}
async function viaServer(){const r=await fetch('/api/screener');if(!r.ok)throw new Error('srv '+r.status);return r.json()}
async function load(){if(busy)return;if(DATA.t&&Date.now()/1000-DATA.t<50)return;busy=true;
 let j=null;try{j=await direct()}catch(e){try{j=await viaServer()}catch(e2){}}
 if(j&&j.rows){DATA.rows=j.rows;DATA.t=j.t;DATA.err=false}else DATA.err=true;
 busy=false;renderCards();if(pane.classList.contains('on'))renderTable()}
renderCards();
setTimeout(()=>load(),600);
setInterval(()=>{if(!document.hidden)load()},60000);
if(typeof go==='function'){const og=go;const upd=()=>{try{renderCards();if(pane.classList.contains('on'))renderTable()}catch(e){}};
 go=function(){const p=og.apply(this,arguments);upd();return Promise.resolve(p).then(r=>{upd();return r})}}
window.__scr={DATA,votes,rateOf,renderTable,renderCards};
})();
