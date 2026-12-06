/* إعدادات رسومات فيبوناتشي وجان زي TradingView: دوس مرتين على الرسمة (أو كليك يمين، أو ⚙️ إعدادات من شريط الرسمة).
   كل رسمة بتحتفظ بإعداداتها (d.lv)؛ "احفظ كافتراضي" بيخزنها للأداة كلها في localStorage (egx_lvl).
   الأدوات بتسأل LVS / LVO وقت الرسم؛ من غير تعديل بترجع الافتراضي زي ما هو. */
(function(){
const $=id=>document.getElementById(id);
const DEFS=window.__lvdef=window.__lvdef||{};
let CFG=LS('egx_lvl',{});
const save=()=>SV('egx_lvl',CFG);
const redraw=()=>{try{dirty=true}catch(e){}};
const isFan=k=>k==='gannfan';

/* بيرجع المستويات المفعّلة: [قيمة,لون,نمط] أو [u,v,لون,نمط] للمروحة */
window.LVS=function(k,def,d){
 const s=(d&&d.lv&&d.lv.rows)||CFG[k];if(!s)return def;
 const o=s.filter(e=>e.on&&isFinite(e.v)&&(!isFan(k)||isFinite(e.u)&&e.u>0));
 return isFan(k)?o.map(e=>[+e.u,+e.v,e.c,e.ls]):o.map(e=>[+e.v,e.c,e.ls]).sort((a,b)=>a[0]-b[0])};
/* اختيارات الرسمة (إظهار النسب/الأسعار/الخلفية...) — بس اللي المستخدم غيّره */
window.LVO=function(k,d){return(d&&d.lv)?(d.lv.o||{}):(CFG['o:'+k]||{})};

const BG=['bg','تعبئة الخلفية','b'],LAB=['lab','إظهار النسب','b'],PR=['pr','إظهار الأسعار','b'];
const SPEC={
 fib:{n:'Fib Retracement — ارتداد فيبو',lv:'v',o:[BG,LAB,PR]},
 fibext:{n:'Fib Extension — امتداد فيبو',lv:'v',o:[BG,LAB,PR]},
 fibchannel:{n:'Fib Channel — قناة فيبو',lv:'v',o:[BG,LAB]},
 fibfan:{n:'Fib Fan — مروحة فيبو',lv:'v',o:[LAB]},
 fibcircles:{n:'Fib Circles — دوائر فيبو',lv:'v',o:[BG,LAB]},
 gannbox:{n:'Gann Box — مربع جان',lv:'v',o:[BG,LAB,['diag','خطوط الزوايا','b']]},
 gannfan:{n:'Gann Fan — مروحة جان',lv:'u',o:[BG,['lab','إظهار النسبة (u×v)','b'],PR]},
 gannsq:{n:'Gann Square — مربع جان',o:[['n','عدد التقسيمات','n',2,24],['grid','الشبكة','b'],['diag','الأقطار','b'],['circ','الدايرة','b'],['cross','خطوط المنتصف','b'],BG,['cmaj','لون الخطوط الرئيسية','c'],['cmin','لون الخطوط الفرعية','c'],['cdia','لون الأقطار','c'],['ccir','لون الدايرة','c']]},
 gannsqfix:{n:'Gann Square Fixed — مربع جان ثابت',o:[['n','عدد التقسيمات','n',2,24],['grid','الشبكة','b'],['diag','الأقطار','b'],['circ','الدايرة','b'],BG,['cmaj','لون الخطوط الرئيسية','c'],['cmin','لون الخطوط الفرعية','c'],['cdia','لون الأقطار','c'],['ccir','لون الدايرة','c']]}
};
const css=document.createElement('style');
css.textContent=`
#dset.lvd{max-height:calc(100vh - 70px);overflow:auto;width:min(360px,calc(100vw - 8px))}
#dset.lvd .lr{display:flex;align-items:center;gap:6px;direction:ltr}
#dset.lvd .lr input[type=number]{width:62px;background:#131722;color:#d1d4dc;border:1px solid #2a2e39;border-radius:5px;padding:3px 5px;font-size:12px}
#dset.lvd .lr select{background:#131722;color:#d1d4dc;border:1px solid #2a2e39;border-radius:5px;padding:3px;font-size:12px}
#dset.lvd .lr input[type=color],#dset.lvd .ro input[type=color]{width:30px;height:24px;padding:0;border:1px solid #2a2e39;border-radius:4px;background:none}
#dset.lvd .lr input[type=checkbox],#dset.lvd .ro input[type=checkbox]{width:18px;height:18px}
#dset.lvd .lr .lx{margin-left:auto;color:#9aa4b2;cursor:pointer;padding:2px 6px}
#dset.lvd .ro{display:flex;align-items:center;gap:8px;justify-content:space-between}
#dset.lvd .sec{color:#9aa0ad;font-size:12px;border-bottom:1px solid #2a2e39;padding-bottom:3px}
#dset.lvd .fb{display:flex;gap:6px;flex-wrap:wrap}
#dset.lvd .fb button,#dset.lvd .add{background:#131722;color:#d1d4dc;border:1px solid #2a2e39;border-radius:6px;padding:6px 9px;cursor:pointer;font:inherit}`;
document.head.appendChild(css);

function open(d){
 const old=$('dset');if(old){old.remove();return}
 const k=d.type,sp=SPEC[k];if(!sp)return;
 const mob=innerWidth<700,fan=isFan(k);
 const p=document.createElement('div');p.id='dset';p.className='lvd';p.dataset.id=d.id;
 p.style.cssText='position:fixed;z-index:60;background:#1e222d;border:1px solid #2a2e39;border-radius:12px;padding:12px 14px;box-shadow:0 6px 24px #000b;direction:rtl;color:#d1d4dc;font-size:13px;display:flex;flex-direction:column;gap:9px;'+(mob?'left:0;right:0;bottom:0;width:auto;border-radius:14px 14px 0 0;max-height:72vh':'left:50%;top:56px;transform:translateX(-50%)');
 const DO=(window.__lvopt&&window.__lvopt[k])||{};
 const initRows=()=>CFG[k]?CFG[k].map(e=>Object.assign({},e)):(DEFS[k]||[]).map(x=>fan?{u:x[0],v:x[1],c:x[2],on:true,ls:'s'}:{v:x[0],c:x[1],on:true,ls:'s'});
 const ensure=()=>{if(!d.lv)d.lv={rows:sp.lv?initRows():[],o:Object.assign({},CFG['o:'+k]||{})};return d.lv};
 const commit=()=>{saveDr();redraw()};
 const optVal=key=>Object.assign({},DO,window.LVO?LVO(k,d):{})[key];
 const body=document.createElement('div');body.style.cssText='display:flex;flex-direction:column;gap:9px';
 function build(){
  body.innerHTML='';
  if(sp.lv){
   const h=document.createElement('div');h.className='sec';
   h.textContent=fan?'خطوط المروحة — كل سطر نسبة زاوية u×v (مثال 1×2 أو 2×1)':'المستويات — علّم للإظهار، عدّل القيمة واللون والنمط';body.appendChild(h);
   const rows=d.lv?d.lv.rows:initRows();
   rows.forEach((e,i)=>{
    const r=document.createElement('div');r.className='lr';
    const cb=document.createElement('input');cb.type='checkbox';cb.checked=!!e.on;
    const mk=(val,min)=>{const x=document.createElement('input');x.type='number';x.step='any';if(min!=null)x.min=min;x.value=val;return x};
    let a=null,v;r.appendChild(cb);
    if(fan){a=mk(e.u,0);v=mk(e.v,0);const t=document.createElement('span');t.textContent='×';r.append(a,t,v)}else{v=mk(e.v);r.appendChild(v)}
    const col=document.createElement('input');col.type='color';col.value=/^#[0-9a-f]{6}$/i.test(e.c)?e.c:'#787b86';
    const st=document.createElement('select');[['s','───'],['d','- - -'],['o','···']].forEach(([val,t])=>{const o=document.createElement('option');o.value=val;o.textContent=t;st.appendChild(o)});st.value=e.ls||'s';
    const del=document.createElement('span');del.className='lx';del.textContent='✕';
    r.append(col,st,del);body.appendChild(r);
    const upd=()=>{const s=ensure().rows[i];s.on=cb.checked;s.v=parseFloat(v.value);if(fan)s.u=parseFloat(a.value);s.c=col.value;s.ls=st.value;commit()};
    cb.onchange=upd;col.oninput=upd;st.onchange=upd;v.onchange=upd;if(a)a.onchange=upd;
    del.onclick=()=>{ensure().rows.splice(i,1);commit();build()}});
   const add=document.createElement('button');add.className='add';add.textContent=fan?'+ خط جديد':'+ مستوى';
   add.onclick=()=>{ensure().rows.push(fan?{u:1,v:1,c:'#2962ff',on:true,ls:'s'}:{v:0.5,c:'#787b86',on:true,ls:'s'});commit();build()};
   body.appendChild(add)}
  const h2=document.createElement('div');h2.className='sec';h2.textContent='خيارات';body.appendChild(h2);
  sp.o.forEach(([key,label,type,min,max])=>{
   const r=document.createElement('label');r.className='ro';const t=document.createElement('span');t.textContent=label;
   const x=document.createElement('input');
   if(type==='b'){x.type='checkbox';x.checked=!!optVal(key)}
   else if(type==='c'){x.type='color';x.value=optVal(key)||'#787b86'}
   else{x.type='number';x.min=min;x.max=max;x.step=1;x.value=optVal(key);x.style.cssText='width:62px;background:#131722;color:#d1d4dc;border:1px solid #2a2e39;border-radius:5px;padding:3px 5px'}
   r.append(t,x);body.appendChild(r);
   const set=()=>{ensure().o[key]=type==='b'?(x.checked?1:0):type==='c'?x.value:Math.max(min,Math.min(max,Math.round(+x.value)||DO[key]));commit()};
   x.onchange=set;if(type!=='n')x.oninput=set});
 }
 const hd=document.createElement('div');hd.style.cssText='display:flex;justify-content:space-between;align-items:center';
 hd.innerHTML='<b>⚙️ '+sp.n+'</b><button id="lvx" style="background:none;border:0;color:#fff;font-size:18px;cursor:pointer">✕</button>';
 const ft=document.createElement('div');ft.className='fb';
 const btn=(t,fn)=>{const b=document.createElement('button');b.textContent=t;b.onclick=fn;ft.appendChild(b);return b};
 btn('↺ إعادة ضبط',()=>{delete d.lv;commit();build()});
 btn('💾 احفظ كافتراضي',()=>{const lv=ensure();if(sp.lv)CFG[k]=lv.rows.map(e=>Object.assign({},e));CFG['o:'+k]=Object.assign({},lv.o);save();redraw()});
 btn('🗑 امسح الافتراضي المحفوظ',()=>{delete CFG[k];delete CFG['o:'+k];save();redraw();build()});
 p.append(hd,body,ft);document.body.appendChild(p);
 p.addEventListener('pointerdown',e=>e.stopPropagation());
 p.addEventListener('keydown',e=>e.stopPropagation());
 $('lvx').onclick=()=>p.remove();
 build();
}
window.LVD={has:t=>!!SPEC[t],open};

/* كليك يمين على رسمة فيبو/جان = نفس الإعدادات */
if(typeof wrap!=='undefined')wrap.addEventListener('contextmenu',e=>{
 if(D.creating||D.tool!=='cursor'||inUI(e))return;const{x,y}=rel(e);if(!inPane(x,y))return;
 const h=hitAll(x,y);if(!h)return;
 const rc=window.RCT&&RCT.has(h.d.type),lv=!!SPEC[h.d.type];if(!rc&&!lv)return;
 e.preventDefault();D.sel=h.d.id;selUI();const o=$('dset');if(o)o.remove();if(rc)RCT.open(h.d);else open(h.d)});
})();
