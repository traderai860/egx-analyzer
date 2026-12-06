/* إعدادات مستويات فيبوناتشي وجان: إظهار/إخفاء كل مستوى، تعديل القيمة واللون، إضافة مستوى، رجوع للافتراضي.
   محفوظة في localStorage (egx_lvl). الأدوات بتسأل LVS(key, defaults) وقت الرسم؛ من غير تعديل بترجع الافتراضي زي ما هو. */
(function(){
const $=id=>document.getElementById(id);
const DEFS=window.__lvdef=window.__lvdef||{};
let CFG=LS('egx_lvl',{});
const save=()=>SV('egx_lvl',CFG);
const redraw=()=>{try{dirty=true}catch(e){}};
const isFan=k=>k==='gannfan';
const NAMES={fib:'Fib Retracement — ارتداد فيبو',fibext:'Fib Extension — امتداد فيبو',fibchannel:'Fib Channel — قناة فيبو',fibfan:'Fib Fan — مروحة فيبو',fibcircles:'Fib Circles — دوائر فيبو',gannbox:'Gann Box — مربع جان',gannfan:'Gann Fan — مروحة جان (النسب u×v)'};
const ent=a=>isFan(a.k)?{u:a.d[0],v:a.d[1],c:a.d[2],on:true}:{v:a.d[0],c:a.d[1],on:true};

/* بيرجع المستويات المفعّلة بنفس شكل الافتراضي: [قيمة,لون] أو [u,v,لون] للمروحة */
window.LVS=function(k,def){
 const s=CFG[k];if(!s)return def;
 const o=s.filter(e=>e.on&&isFinite(e.v)&&(!isFan(k)||isFinite(e.u)&&e.u>0));
 return isFan(k)?o.map(e=>[+e.u,+e.v,e.c]):o.map(e=>[+e.v,e.c]).sort((a,b)=>a[0]-b[0])};

const css=document.createElement('style');
css.textContent=`
#lvp{position:fixed;right:4px;top:44px;z-index:60;width:min(340px,calc(100vw - 8px));max-height:calc(100vh - 56px);display:none;flex-direction:column;background:var(--panel);border:1px solid var(--line);border-radius:8px;box-shadow:0 8px 24px rgba(0,0,0,.5);direction:rtl;font-size:12px}
#lvp .lh{display:flex;align-items:center;gap:6px;padding:7px 8px;border-bottom:1px solid var(--line)}
#lvp .lh b{flex:1;font-size:13px}
#lvp select{width:100%;background:#131722;color:var(--txt);border:1px solid var(--line);border-radius:6px;padding:5px;margin:6px 0}
#lvp .lb{padding:0 8px 6px;overflow-y:auto;overscroll-behavior:contain}
#lvp .lr{display:flex;align-items:center;gap:6px;padding:3px 0;direction:ltr}
#lvp .lr input[type=number]{width:68px;background:#131722;color:var(--txt);border:1px solid var(--line);border-radius:5px;padding:3px 5px;font-size:12px}
#lvp .lr input[type=color]{width:30px;height:24px;padding:0;border:1px solid var(--line);border-radius:4px;background:none}
#lvp .lr input[type=checkbox]{width:18px;height:18px}
#lvp .lr .lx{margin-left:auto;color:#9aa4b2;cursor:pointer;padding:2px 6px}
#lvp .lf{display:flex;gap:6px;flex-wrap:wrap;padding:7px 8px;border-top:1px solid var(--line)}
#lvp .lf button,#lvp .lh button{background:var(--hov);color:var(--txt);border:1px solid var(--line);border-radius:6px;padding:5px 9px;cursor:pointer}
#lvp .ln{color:#787b86;padding:2px 0 6px}`;
document.head.appendChild(css);

const P=document.createElement('div');P.id='lvp';
P.innerHTML='<div class="lh"><b>📐 مستويات فيبو وجان</b><button id="lvx">✕</button></div><div style="padding:0 8px"><select id="lvk"></select></div><div class="lb" id="lvb"></div><div class="lf"><button id="lva">+ مستوى</button><button id="lvr">↺ افتراضي للأداة دي</button><button id="lvR">↺ الكل</button></div>';
document.body.appendChild(P);
const sel=$('lvk');
const keys=()=>Object.keys(NAMES).filter(k=>DEFS[k]);
function rows(k){return CFG[k]||DEFS[k].map(d=>ent({k,d}))}
function ensure(k){if(!CFG[k])CFG[k]=DEFS[k].map(d=>ent({k,d}));return CFG[k]}
function build(){
 const k=sel.value,b=$('lvb'),fan=isFan(k);b.innerHTML='';
 const n=document.createElement('div');n.className='ln';
 n.textContent=fan?'كل سطر = خط في المروحة بنسبة u×v (مثال 1×2). علّم للإظهار، عدّل الأرقام واللون.':'علّم المستوى للإظهار، عدّل القيمة (مثال 0.618) واللون. التعديل بيتطبق على كل الرسومات من الأداة دي.';
 b.appendChild(n);
 rows(k).forEach((e,i)=>{
  const r=document.createElement('div');r.className='lr';
  const cb=document.createElement('input');cb.type='checkbox';cb.checked=!!e.on;
  const mk=(val,min)=>{const x=document.createElement('input');x.type='number';x.step='any';if(min!=null)x.min=min;x.value=val;return x};
  const col=document.createElement('input');col.type='color';col.value=/^#[0-9a-f]{6}$/i.test(e.c)?e.c:'#787b86';
  const del=document.createElement('span');del.className='lx';del.textContent='✕';
  r.appendChild(cb);
  let a=null,v;
  if(fan){a=mk(e.u,0);v=mk(e.v,0);const t=document.createElement('span');t.textContent='×';r.append(a,t,v)}else{v=mk(e.v);r.appendChild(v)}
  r.append(col,del);b.appendChild(r);
  const upd=()=>{const s=ensure(k)[i];s.on=cb.checked;s.v=parseFloat(v.value);if(fan)s.u=parseFloat(a.value);s.c=col.value;save();redraw()};
  cb.onchange=upd;col.oninput=upd;v.onchange=upd;if(a)a.onchange=upd;
  del.onclick=()=>{ensure(k).splice(i,1);save();redraw();build()}});
}
sel.onchange=build;
$('lva').onclick=()=>{const k=sel.value,s=ensure(k);s.push(isFan(k)?{u:1,v:1,c:'#2962ff',on:true}:{v:0.5,c:'#787b86',on:true});save();redraw();build()};
$('lvr').onclick=()=>{delete CFG[sel.value];save();redraw();build()};
$('lvR').onclick=()=>{CFG={};save();redraw();build()};
$('lvx').onclick=()=>{P.style.display='none'};
P.addEventListener('keydown',e=>e.stopPropagation());

const btn=document.createElement('button');btn.className='tbtn';btn.id='lvbtn';btn.title='إعدادات مستويات فيبو وجان';btn.textContent='📐 مستويات';
const ib=$('indbtn');if(ib&&ib.parentNode)ib.parentNode.insertBefore(btn,ib.nextSibling);
btn.onclick=()=>{
 if(P.style.display==='flex'){P.style.display='none';return}
 const old=sel.value;sel.innerHTML='';keys().forEach(k=>{const o=document.createElement('option');o.value=k;o.textContent=NAMES[k];sel.appendChild(o)});
 if(old&&DEFS[old])sel.value=old;
 P.style.display='flex';build()};
})();
