/* فئات المستثمرين: صفحة كاملة (رسوم + جدول). الأرقام = موقع البورصة المصرية عبر /api/investors، والسجل اليومي من data/investors.json */
(function(){
const $=id=>document.getElementById(id);
const NAT=[['eg','مصريين','#2962ff'],['ar','عرب','#f0b90b'],['fo','أجانب','#ab47bc']];
const TY=[['ind','أفراد'],['inst','مؤسسات']];
const UP='#26a69a',DN='#ef5350';
const HIST_URL='https://raw.githubusercontent.com/traderai860/egx-analyzer/main/data/investors.json';
let LIVE=null,HIST={},scope='stocks',hg='nat',err='',loading=false;
const M=v=>{const a=Math.abs(v);const s=v<0?'-':'';return a>=1e9?s+(a/1e9).toFixed(2)+'B':a>=1e6?s+(a/1e6).toFixed(1)+'M':a>=1e3?s+(a/1e3).toFixed(0)+'K':s+Math.round(a)};
const SM=v=>(v>0?'+':'')+M(v);
const cl=v=>v>0?'up':v<0?'dn':'';
const z={b:0,s:0,n:0};

const css=document.createElement('style');
css.textContent=`#invpg{position:fixed;inset:46px 0 0 0;z-index:40;background:var(--bg);display:none;flex-direction:row-reverse;direction:rtl}
#invpg.on{display:flex}
#invmain{flex:1;overflow:auto;padding:10px 14px;min-width:0}
#invside{width:430px;max-width:44vw;border-right:1px solid var(--line);overflow:auto;padding:10px;background:var(--panel)}
#invpg h3{margin:4px 0 8px;font-size:15px}
#invpg .row{display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-bottom:8px}
#invpg .tb{background:var(--panel);border:1px solid var(--line);color:var(--txt);border-radius:6px;padding:6px 12px;cursor:pointer;font:inherit}
#invpg .tb.on{background:var(--acc);border-color:var(--acc);color:#fff}
#invpg .box{background:var(--panel);border:1px solid var(--line);border-radius:8px;padding:8px;margin-bottom:10px}
#invpg .box h4{margin:0 0 4px;font-size:13px;color:var(--dim)}
#invpg canvas{width:100%;display:block}
#invpg table{width:100%;border-collapse:collapse;font-size:12.5px}
#invpg th{color:var(--dim);font-weight:500;padding:6px 4px;text-align:left;border-bottom:1px solid var(--line)}
#invpg td{padding:6px 4px;border-bottom:1px solid var(--line);text-align:left;direction:ltr;white-space:nowrap}
#invpg th:first-child,#invpg td:first-child{text-align:right;direction:rtl}
#invpg tr.tot td{font-weight:700;background:#ffffff08}
#invpg .src{font-size:11px;color:var(--dim);line-height:1.7;margin-top:8px}
#invpg .up{color:var(--up)}#invpg .dn{color:var(--dn)}
#invx{margin-right:auto;background:#ef5350;border:0;color:#fff;border-radius:6px;padding:6px 14px;cursor:pointer;font:inherit}
@media(max-width:900px){#invpg{flex-direction:column-reverse}#invside{width:auto;max-width:none;border-right:0;border-top:1px solid var(--line);max-height:46%}}`;
document.head.appendChild(css);

const pg=document.createElement('div');pg.id='invpg';
pg.innerHTML=`<div id="invside"><h3>📋 الجدول</h3><div id="invtbl"></div><div class="src" id="invsrc"></div></div>
<div id="invmain"><div class="row"><h3 style="margin:0">👥 فئات المستثمرين في البورصة المصرية</h3><button id="invx">✕ رجوع للشارت</button></div>
<div class="row" id="invsc"><button class="tb" data-s="all">كل الأدوات (أسهم + سندات + أذون)</button><button class="tb on" data-s="stocks">الأسهم فقط</button></div>
<div id="invmsg" class="src"></div>
<div class="box"><h4>صافي التدفق اليوم (شراء - بيع) بالجنيه</h4><canvas id="inv1" height="210"></canvas></div>
<div class="box"><h4>توزيع الشراء والبيع بين الفئات (٪)</h4><canvas id="inv2" height="150"></canvas></div>
<div class="box"><h4>حصة كل فئة من إجمالي التداول (شراء + بيع)</h4><canvas id="inv3" height="230"></canvas></div>
<div class="box"><div class="row" style="margin:0 0 4px"><h4 style="margin:0">صافي التدفق يوم بيوم</h4><span id="invhg"><button class="tb on" data-g="nat">حسب الجنسية</button> <button class="tb" data-g="ty">أفراد / مؤسسات</button></span></div><canvas id="inv4" height="240"></canvas><div class="src" id="invh"></div></div>
</div>`;
document.body.appendChild(pg);

const top=$('top');
const btn=document.createElement('button');btn.className='tbtn';btn.id='invbtn';btn.textContent='👥 فئات المستثمرين';btn.title='تعاملات المصريين والعرب والأجانب، أفراد ومؤسسات';
const pb=$('panelbtn');top.insertBefore(btn,pb);

function sec(){const d=LIVE&&LIVE[scope];return d||null}
function natTot(d,k){return d.nat[k]||z}
function tyTot(d,t){const o={b:0,s:0,n:0};NAT.forEach(([k])=>{const x=(d[t]||{})[k]||z;o.b+=x.b;o.s+=x.s;o.n+=x.n});return o}

function setup(cv){const dpr=window.devicePixelRatio||1;const w=cv.clientWidth||600;const h=+cv.getAttribute('height');cv.width=w*dpr;cv.height=h*dpr;const c=cv.getContext('2d');c.setTransform(dpr,0,0,dpr,0,0);c.clearRect(0,0,w,h);c.font='12px sans-serif';c.direction='ltr';return {c,w,h}}
function txt(c,t,x,y,col,al){c.fillStyle=col||'#d1d4dc';c.textAlign=al||'center';c.fillText(t,x,y)}

function bars(cv,items){ // items:[{l,v,col?}]
  const {c,w,h}=setup(cv);if(!items.length)return;
  const pad=30,bw=Math.min(70,(w-20)/items.length*0.55);
  const pos=Math.max(0,...items.map(i=>i.v)),neg=Math.max(0,...items.map(i=>-i.v)),rng=(pos+neg)||1,ph=h-pad-22;
  const y0=22+ph*(pos/rng);
  c.strokeStyle='#2a2e39';c.beginPath();c.moveTo(0,y0);c.lineTo(w,y0);c.stroke();
  items.forEach((it,i)=>{const x=10+(w-20)*(i+.5)/items.length;const bh=ph*Math.abs(it.v)/rng;
    c.fillStyle=it.v>=0?UP:DN;c.fillRect(x-bw/2,it.v>=0?y0-bh:y0,bw,Math.max(1,bh));
    txt(c,SM(it.v),x,it.v>=0?y0-bh-5:y0+bh+13,it.v>=0?UP:DN);
    txt(c,it.l,x,h-8,'#9aa0ad')});
}
function stack(cv,cols){ // cols:[{l,parts:[{v,col,l}]}] horizontal 100% bars
  const {c,w,h}=setup(cv);const lh=34,left=48;
  cols.forEach((r,i)=>{const y=14+i*(lh+14);const tot=r.parts.reduce((a,p)=>a+p.v,0)||1;let x=left;const W=w-left-8;
    txt(c,r.l,left-6,y+lh/2+4,'#d1d4dc','right');
    r.parts.forEach(p=>{const pw=W*p.v/tot;c.fillStyle=p.col;c.fillRect(x,y,pw,lh);if(pw>44)txt(c,(100*p.v/tot).toFixed(1)+'%',x+pw/2,y+lh/2+4,'#fff');x+=pw});
  });
  let lx=w-8;NAT.forEach(([k,n,col])=>{c.fillStyle=col;c.fillRect(lx-10,h-14,10,10);txt(c,n,lx-14,h-5,'#9aa0ad','right');lx-=c.measureText(n).width+34});
}
function donut(cv,parts){
  const {c,w,h}=setup(cv);const tot=parts.reduce((a,p)=>a+p.v,0)||1;const R=Math.min(h/2-10,w/4),cx=w*0.3,cy=h/2;let a=-Math.PI/2;
  parts.forEach(p=>{const d=2*Math.PI*p.v/tot;c.beginPath();c.moveTo(cx,cy);c.arc(cx,cy,R,a,a+d);c.closePath();c.fillStyle=p.col;c.fill();a+=d});
  c.beginPath();c.arc(cx,cy,R*0.55,0,7);c.fillStyle='#1e222d';c.fill();txt(c,M(tot/2),cx,cy+4,'#d1d4dc');
  parts.forEach((p,i)=>{const y=26+i*((h-40)/parts.length);c.fillStyle=p.col;c.fillRect(w*0.62,y-9,11,11);txt(c,p.l+'  '+(100*p.v/tot).toFixed(2)+'%',w*0.62+16,y,'#d1d4dc','left')});
}
function histChart(cv){
  const {c,w,h}=setup(cv);const days=Object.keys(HIST).sort().slice(-30);
  if(!days.length){txt(c,'لسه مفيش أيام محفوظة',w/2,h/2,'#787b86');return}
  const series=hg==='nat'?NAT.map(([k,n,col])=>({n,col,f:d=>natTot(d,k).n})):[['ind','أفراد','#26c6da'],['inst','مؤسسات','#ff7043']].map(([t,n,col])=>({n,col,f:d=>tyTot(d,t).n}));
  const vals=days.map(dy=>{const d=HIST[dy][scope];return d?series.map(s=>s.f(d)):series.map(()=>0)});
  const pos=Math.max(0,...vals.flat()),neg=Math.max(0,...vals.flat().map(v=>-v)),rng=(pos+neg)||1,ph=h-50;const y0=14+ph*pos/rng;
  c.strokeStyle='#2a2e39';c.beginPath();c.moveTo(0,y0);c.lineTo(w,y0);c.stroke();
  const gw=(w-20)/days.length,bw=Math.min(26,gw*0.8/series.length);
  days.forEach((dy,i)=>{const gx=10+gw*(i+.5);series.forEach((s,j)=>{const v=vals[i][j];const bh=ph*Math.abs(v)/rng;const x=gx+(j-(series.length-1)/2)*bw;c.fillStyle=s.col;c.fillRect(x-bw/2+1,v>=0?y0-bh:y0,bw-2,Math.max(1,bh))});
    txt(c,dy.slice(5),gx,h-6,'#9aa0ad')});
  let lx=w-8;series.forEach(s=>{c.fillStyle=s.col;c.fillRect(lx-10,2,10,10);txt(c,s.n,lx-14,11,'#9aa0ad','right');lx-=c.measureText(s.n).width+34});
  $('invh').textContent=days.length<3?`السجل بدأ من ${days[0]} وبيكبر كل يوم تداول (لقطة بعد الإغلاق). مفيش بيانات تاريخية قبل كده متاحة من مصدر مجاني.`:`آخر ${days.length} يوم تداول.`;
}
function table(){
  const d=sec();if(!d){$('invtbl').innerHTML='';return}
  const tot={b:0,s:0,n:0};NAT.forEach(([k])=>{const x=natTot(d,k);tot.b+=x.b;tot.s+=x.s});
  const turn=tot.b+tot.s||1;let rows='';
  NAT.forEach(([k,n,col])=>{TY.forEach(([t,tn])=>{const x=(d[t]||{})[k]||z;rows+=`<tr><td><span style="color:${col}">●</span> ${n} - ${tn}</td><td>${M(x.b)}</td><td>${M(x.s)}</td><td class="${cl(x.n)}">${SM(x.n)}</td><td>${(100*(x.b+x.s)/turn).toFixed(1)}%</td></tr>`});
    const x=natTot(d,k);rows+=`<tr class="tot"><td>إجمالي ${n}</td><td>${M(x.b)}</td><td>${M(x.s)}</td><td class="${cl(x.n)}">${SM(x.n)}</td><td>${(100*(x.b+x.s)/turn).toFixed(1)}%</td></tr>`});
  TY.forEach(([t,tn])=>{const x=tyTot(d,t);rows+=`<tr class="tot"><td>إجمالي ${tn}</td><td>${M(x.b)}</td><td>${M(x.s)}</td><td class="${cl(x.n)}">${SM(x.n)}</td><td>${(100*(x.b+x.s)/turn).toFixed(1)}%</td></tr>`});
  $('invtbl').innerHTML=`<table><tr><th>الفئة</th><th>شراء</th><th>بيع</th><th>الصافي</th><th>الحصة</th></tr>${rows}</table>`;
}
function draw(){
  const d=sec();
  $('invsc').querySelectorAll('.tb').forEach(b=>b.classList.toggle('on',b.dataset.s===scope));
  $('invhg').querySelectorAll('.tb').forEach(b=>b.classList.toggle('on',b.dataset.g===hg));
  if(!d){$('invmsg').textContent=err||'جاري تحميل البيانات...';['inv1','inv2','inv3'].forEach(i=>setup($(i)));histChart($('inv4'));return}
  $('invmsg').textContent='';
  bars($('inv1'),[...NAT.map(([k,n])=>({l:n,v:natTot(d,k).n})),...TY.map(([t,n])=>({l:n,v:tyTot(d,t).n}))]);
  stack($('inv2'),[{l:'شراء',parts:NAT.map(([k,n,col])=>({v:natTot(d,k).b,col}))},{l:'بيع',parts:NAT.map(([k,n,col])=>({v:natTot(d,k).s,col}))}]);
  const parts=[];NAT.forEach(([k,n,col],i)=>TY.forEach(([t,tn],j)=>{const x=(d[t]||{})[k]||z;parts.push({v:x.b+x.s,l:n+' '+tn,col:['#2962ff','#7ea2ff','#f0b90b','#f7d56b','#ab47bc','#d08be0'][i*2+j]})}));
  donut($('inv3'),parts);table();histChart($('inv4'));
  const t=new Date(LIVE.ts*1000);
  $('invsrc').innerHTML=`المصدر: أرقام البورصة المصرية (فئات المستثمرين، القيم بالجنيه) منقولة عن موقع <b>foudalens.com</b>، وقارنّاها بالموقع الرسمي egx.com.eg بنفس اللحظة وطابقت في كل الفئات. الموقع الرسمي بيحجب سيرفرات الاستضافة فمش ممكن نقراه مباشرة.<br>تاريخ الجلسة: ${LIVE.day||'-'} · آخر تحديث للصفحة: ${t.toLocaleTimeString('ar-EG')} · الأرقام شاملة الصفقات، والتحديث تقريباً كل دقيقتين. مفيش مصدر مجاني لتوزيع الفئات لكل سهم لوحده.`;
}
async function load(){
  if(loading)return;loading=true;
  try{const r=await fetch('/api/investors');if(!r.ok)throw new Error('HTTP '+r.status);LIVE=await r.json();err=''}catch(e){err='تعذر تحميل بيانات فئات المستثمرين ('+e.message+'). جرّب بعد شوية.'}
  try{const r=await fetch(HIST_URL,{cache:'no-cache'});if(r.ok){HIST=(await r.json()).hist||{}}}catch(e){}
  if(LIVE&&LIVE.day){HIST[LIVE.day]={all:LIVE.all,stocks:LIVE.stocks}} // اليوم الحالي دايماً من اللايف
  loading=false;if(pg.classList.contains('on'))draw();
}
let tm=null;
function open(){pg.classList.add('on');draw();load();clearInterval(tm);tm=setInterval(()=>{if(pg.classList.contains('on'))load()},120000)}
function close(){pg.classList.remove('on');clearInterval(tm)}
btn.onclick=()=>pg.classList.contains('on')?close():open();
$('invx').onclick=close;
$('invsc').onclick=e=>{const b=e.target.closest('.tb');if(!b)return;scope=b.dataset.s;draw()};
$('invhg').onclick=e=>{const b=e.target.closest('.tb');if(!b)return;hg=b.dataset.g;draw()};
addEventListener('resize',()=>{if(pg.classList.contains('on'))draw()});
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&pg.classList.contains('on'))close()});
window.__inv={open,close};
})();
