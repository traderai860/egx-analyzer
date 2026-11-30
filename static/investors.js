/* فئات المستثمرين: صفحة كاملة (جدول فقط). الأرقام = موقع البورصة المصرية عبر /api/investors، والسجل اليومي من data/investors.json */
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
`;
document.head.appendChild(css);

const pg=document.createElement('div');pg.id='invpg';
pg.innerHTML=`<div id="invmain"><div class="row"><h3 style="margin:0">👥 فئات المستثمرين في البورصة المصرية</h3><button id="invx">✕ رجوع للشارت</button></div>
<div class="row" id="invsc"><button class="tb" data-s="all">كل الأدوات (أسهم + سندات + أذون)</button><button class="tb on" data-s="stocks">الأسهم فقط</button></div>
<div id="invmsg" class="src"></div>
<div class="box" id="invtbl"></div><div class="src" id="invsrc"></div></div>`;
document.body.appendChild(pg);

const top=$('top');
const btn=document.createElement('button');btn.className='tbtn';btn.id='invbtn';btn.textContent='👥 فئات المستثمرين';btn.title='تعاملات المصريين والعرب والأجانب، أفراد ومؤسسات';
const pb=$('panelbtn');top.insertBefore(btn,pb);

function sec(){const d=LIVE&&LIVE[scope];return d||null}
function natTot(d,k){return d.nat[k]||z}
function tyTot(d,t){const o={b:0,s:0,n:0};NAT.forEach(([k])=>{const x=(d[t]||{})[k]||z;o.b+=x.b;o.s+=x.s;o.n+=x.n});return o}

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
  if(!d){$('invmsg').textContent=err||'جاري تحميل البيانات...';return}
  $('invmsg').textContent='';
  table();
  const t=new Date(LIVE.ts*1000);
  $('invsrc').innerHTML=`المصدر: أرقام البورصة المصرية (فئات المستثمرين، القيم بالجنيه) منقولة عن موقع <b>foudalens.com</b>، وقارنّاها بالموقع الرسمي egx.com.eg بنفس اللحظة وطابقت في كل الفئات. الموقع الرسمي بيحجب سيرفرات الاستضافة فمش ممكن نقراه مباشرة.<br>تاريخ الجلسة: ${LIVE.day||'-'} · آخر تحديث للصفحة: ${t.toLocaleTimeString('ar-EG')} · الأرقام شاملة الصفقات، والتحديث تقريباً كل دقيقتين. مفيش مصدر مجاني لتوزيع الفئات لكل سهم لوحده.`;
}
async function load(){
  if(loading)return;loading=true;
  try{const r=await fetch('/api/investors');if(!r.ok)throw new Error('HTTP '+r.status);LIVE=await r.json();err=''}catch(e){err='تعذر تحميل بيانات فئات المستثمرين ('+e.message+'). جرّب بعد شوية.'}
  loading=false;if(pg.classList.contains('on'))draw();
}
let tm=null;
function open(){pg.classList.add('on');draw();load();clearInterval(tm);tm=setInterval(()=>{if(pg.classList.contains('on'))load()},120000)}
function close(){pg.classList.remove('on');clearInterval(tm)}
btn.onclick=()=>pg.classList.contains('on')?close():open();
$('invx').onclick=close;
$('invsc').onclick=e=>{const b=e.target.closest('.tb');if(!b)return;scope=b.dataset.s;draw()};
addEventListener('resize',()=>{if(pg.classList.contains('on'))draw()});
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&pg.classList.contains('on'))close()});
window.__inv={open,close};
})();
