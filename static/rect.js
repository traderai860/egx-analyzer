/* مستطيل زي TradingView: 4 أركان دائرية + 4 مقابض مربعة في منتصف كل ضلع.
   سحب المقبض الجانبي بيكبّر في اتجاه واحد بس، والركن بيكبّر الاتجاهين، والجسم بيتحرك.
   لوحة إعدادات من دبل كليك / كليك يمين / ⚙️ إعدادات، و"احفظ كافتراضي" بيخزنها في localStorage (egx_rectdef). */
(function(){
const $=id=>document.getElementById(id);
const KEY='egx_rectdef';
const K=['lw','ls','op','fo','fc','nf','nb','inf','xl','xr','tfs','tb','ti','tc','tbg','tp','tv'];
let DEF=LS(KEY,{});
let PT='mouse';
window.addEventListener('pointerdown',e=>{PT=e.pointerType||'mouse'},true);
const redraw=()=>{try{dirty=true}catch(e){}};
const commit=()=>{try{saveDr()}catch(e){}redraw()};
const pane=()=>{try{return paneW()}catch(e){return 1e4}};
const big=()=>innerWidth<700;
const has=t=>t==='rect';

/* حدود الرسمة بالبكسل (من غير التمديد) */
function bnd(q){return{x0:Math.min(q[0].x,q[1].x),x1:Math.max(q[0].x,q[1].x),y0:Math.min(q[0].y,q[1].y),y1:Math.max(q[0].y,q[1].y)}}
/* الصندوق المرسوم فعلاً: التمديد بيوصل للحافة */
function box(d,q){const b=bnd(q),W=pane();
 return{x0:d.xl?0:b.x0,x1:d.xr?W:b.x1,y0:b.y0,y1:b.y1,bx0:b.x0,bx1:b.x1}}

function handles(q){const b=bnd(q),mx=(b.x0+b.x1)/2,my=(b.y0+b.y1)/2,h=[];
 [[-1,-1],[1,-1],[1,1],[-1,1]].forEach(([sx,sy])=>h.push({x:sx<0?b.x0:b.x1,y:sy<0?b.y0:b.y1,sx,sy,k:'c',id:''+sx+sy}));
 h.push({x:mx,y:b.y0,sx:0,sy:-1,k:'e',id:'0-1'});
 h.push({x:mx,y:b.y1,sx:0,sy:1,k:'e',id:'01'});
 h.push({x:b.x0,y:my,sx:-1,sy:0,k:'e',id:'-10'});
 h.push({x:b.x1,y:my,sx:1,sy:0,k:'e',id:'10'});
 return h}

function hit(d,q,x,y){const tol=PT==='touch'?16:10;let id=null,bd=1e9;
 handles(q).forEach(h=>{const dd=Math.hypot(x-h.x,y-h.y);if(dd<=tol&&dd<bd){bd=dd;id=h.id}});
 return id}

function cursor(id){const m=/^(-?\d)(-?\d)$/.exec(String(id==null?'':id));if(!m)return'';
 const sx=+m[1],sy=+m[2];
 if(sx&&sy)return sx===sy?'nwse-resize':'nesw-resize';
 return sy?'ns-resize':'ew-resize'}

/* تكبير من المقبض: كل مقبض بيحرّك حافته هو بس */
function drag(g,s){if(!g||!g.orig||g.orig.length<2||!s)return;
 const m=/^(-?\d)(-?\d)$/.exec(String(g.h==null?'':g.h));if(!m)return;
 const sx=+m[1],sy=+m[2],o=g.orig;
 let t0=Math.min(o[0].t,o[1].t),t1=Math.max(o[0].t,o[1].t),pHi=Math.max(o[0].p,o[1].p),pLo=Math.min(o[0].p,o[1].p);
 if(sx<0)t0=Math.min(s.t,t1-1);else if(sx>0)t1=Math.max(s.t,t0+1);
 if(sy<0)pHi=Math.max(s.p,pLo+1e-9);else if(sy>0)pLo=Math.min(s.p,pHi-1e-9);
 g.d.pts=[{t:t0,p:pHi},{t:t1,p:pLo}]}

/* الرسم الأساسي: تعبئة بلون مستقل + إطار يقدر يتقفل + تمديد يمين/شمال */
function draw(c,d,q,col){const b=box(d,q),fc=d.fc||col,w=b.x1-b.x0,h=b.y1-b.y0;
 if(!d.nf){c.globalAlpha=.18;c.fillStyle=fc;c.fillRect(b.x0,b.y0,w,h);c.globalAlpha=1}
 if(!d.nb){c.strokeStyle=col;c.strokeRect(b.x0,b.y0,w,h)}
 if(d.inf)info(c,d,col,b)}

/* سطر معلومات: فرق السعر والنسبة وعدد الشموع */
function info(c,d,col,b){const o=d.pts,p1=Math.max(o[0].p,o[1].p),p2=Math.min(o[0].p,o[1].p);
 const dp=p1-p2,pc=p2?dp/p2*100:0;let bars=0;
 try{bars=Math.round(Math.abs(t2l(o[1].t)-t2l(o[0].t)))}catch(e){}
 const t=`${f(dp)} (${pc>=0?'+':''}${pc.toFixed(2)}%) · ${bars} bars`;
 c.save();c.font='11px system-ui';c.textAlign='left';c.textBaseline='alphabetic';
 const w=c.measureText(t).width+12,y=b.y0-26<2?b.y0+6:b.y0-26;
 c.fillStyle='rgba(19,23,34,.92)';c.strokeStyle=col;c.lineWidth=1;c.beginPath();c.rect(b.x0,y,w,18);c.fill();c.stroke();
 c.fillStyle='#fff';c.fillText(t,b.x0+6,y+13);c.restore()}

/* علامات السعر على حافة الشارت (زي تاجات المحور عند TradingView) + المقابض */
function decor(c,d,q,col){const b=bnd(q),W=pane();
 c.save();c.setLineDash([]);c.font='11px system-ui';c.textBaseline='alphabetic';
 const tag=(p,y)=>{const t=f(p);const tw=c.measureText(t).width+12,yy=Math.max(9,Math.min(paneH()-9,y));
  c.fillStyle=col;c.globalAlpha=.95;c.fillRect(W-tw-2,yy-8,tw,16);c.globalAlpha=1;
  c.fillStyle='#fff';c.textAlign='left';c.fillText(t,W-tw+4,yy+4)};
 tag(Math.max(d.pts[0].p,d.pts[1].p),b.y0);tag(Math.min(d.pts[0].p,d.pts[1].p),b.y1);
 const R=big()?6.5:5.5,SQ=big()?13:10;
 handles(q).forEach(h=>{c.lineWidth=2;c.strokeStyle=col;c.fillStyle='#131722';
  if(h.k==='c'){c.beginPath();c.arc(h.x,h.y,R,0,7);c.fill();c.stroke()}
  else{c.beginPath();c.rect(h.x-SQ/2,h.y-SQ/2,SQ,SQ);c.fill();c.stroke()}});
 c.restore()}

function def(d){K.forEach(k=>{if(DEF[k]!=null)d[k]=DEF[k]})}
function snapshot(d){const o={};K.forEach(k=>{if(d[k]!=null)o[k]=d[k]});return o}

function open(d){
 const old=$('dset');if(old){old.remove();return}
 const mob=big();
 const p=document.createElement('div');p.id='dset';p.className='lvd';p.dataset.id=d.id;
 p.style.cssText='position:fixed;z-index:60;background:#1e222d;border:1px solid #2a2e39;border-radius:12px;padding:12px 14px;box-shadow:0 6px 24px #000b;direction:rtl;color:#d1d4dc;font-size:13px;display:flex;flex-direction:column;gap:9px;'+(mob?'left:0;right:0;bottom:0;width:auto;border-radius:14px 14px 0 0;max-height:72vh':'left:50%;top:56px;transform:translateX(-50%)');
 const body=document.createElement('div');body.style.cssText='display:flex;flex-direction:column;gap:9px';
 const hd=document.createElement('div');hd.style.cssText='display:flex;justify-content:space-between;align-items:center';
 hd.innerHTML='<b>⚙️ مستطيل — إعدادات</b><button id="rcx" style="background:none;border:0;color:#fff;font-size:18px;cursor:pointer">✕</button>';
 const ft=document.createElement('div');ft.className='fb';
 const btn=(t,fn)=>{const b=document.createElement('button');b.textContent=t;b.onclick=fn;ft.appendChild(b);return b};
 const sec=t=>{const h=document.createElement('div');h.className='sec';h.textContent=t;body.appendChild(h)};
 const row=(l,el)=>{const r=document.createElement('div');r.className='lr';const s=document.createElement('span');s.textContent=l;s.style.cssText='width:74px;color:#9aa0ad;text-align:right';
  r.append(s);const w=document.createElement('div');w.style.cssText='flex:1;display:flex;gap:6px;align-items:center;flex-wrap:wrap';if(el)w.appendChild(el);r.appendChild(w);body.appendChild(r);return w};
 const tog=(label,get,set)=>{const r=document.createElement('label');r.className='ro';const s=document.createElement('span');s.textContent=label;
  const x=document.createElement('input');x.type='checkbox';x.checked=!!get();x.style.accentColor='#2962ff';r.append(s,x);
  x.onchange=()=>{set(x.checked);commit()};body.appendChild(r);return x};
 const seg=(opts,get,set)=>{const w=document.createElement('div');w.style.cssText='display:flex;gap:4px;flex-wrap:wrap';
  opts.forEach(([v,t])=>{const b=document.createElement('button');b.textContent=t;
   b.style.cssText='padding:5px 8px;border-radius:6px;border:1px solid #2a2e39;background:'+(get()===v?'#2962ff':'#131722')+';color:#fff;font:inherit;cursor:pointer';
   b.onclick=()=>{set(v);commit();build()};w.appendChild(b)});
  return w};
 const colr=(get,set)=>{const x=document.createElement('input');x.type='color';x.value=/^#[0-9a-f]{6}$/i.test(get()||'')?get():'#2962ff';
  x.oninput=()=>{set(x.value);commit()};return x};
 const num=(get,set,st)=>{const x=document.createElement('input');x.type='number';x.step=st||'any';x.value=get();
  x.style.cssText='width:88px;background:#131722;color:#d1d4dc;border:1px solid #2a2e39;border-radius:5px;padding:3px 5px;font-size:12px';
  x.onchange=()=>{const v=parseFloat(x.value);if(isFinite(v)){set(v);commit();build()}};return x};

 function build(){
  body.innerHTML='';
  sec('الإطار');
  row('اللون',colr(()=>d.color,v=>{d.color=v}));
  row('السُمك',seg([1,2,3,4,5,6].map(w=>[w,w+'px']),()=>d.lw||2,v=>{d.lw=v}));
  row('النمط',seg([['s','───'],['d','- - -'],['o','···']],()=>d.ls||'s',v=>{if(v==='s')delete d.ls;else d.ls=v}));
  tog('إظهار الإطار',()=>!d.nb,v=>{if(v)delete d.nb;else d.nb=1});
  const so=document.createElement('input');so.type='range';so.min=10;so.max=100;so.value=Math.round((d.op==null?1:d.op)*100);so.style.cssText='flex:1;min-width:90px';
  const sov=document.createElement('span');sov.style.cssText='width:36px;color:#9aa0ad';sov.textContent=so.value+'%';
  so.oninput=()=>{d.op=+so.value/100;if(d.op>=1)delete d.op;sov.textContent=so.value+'%';commit()};
  const wo=row('شفافية الرسمة',so);wo.appendChild(sov);

  sec('التعبئة');
  row('لون التعبئة',colr(()=>d.fc||d.color,v=>{d.fc=v}));
  const rb=document.createElement('button');rb.textContent='زي لون الإطار';
  rb.style.cssText='padding:4px 8px;border-radius:6px;border:1px solid #2a2e39;background:#131722;color:#d1d4dc;font:inherit;cursor:pointer';
  rb.onclick=()=>{delete d.fc;commit();build()};
  row('',rb);
  const sl=document.createElement('input');sl.type='range';sl.min=0;sl.max=100;sl.value=Math.round((d.fo==null?.18:d.fo)*100);sl.style.cssText='flex:1;min-width:90px';
  const slv=document.createElement('span');slv.style.cssText='width:36px;color:#9aa0ad';slv.textContent=sl.value+'%';
  sl.oninput=()=>{d.fo=+sl.value/100;slv.textContent=sl.value+'%';commit()};
  const wf=row('الشفافية',sl);wf.appendChild(slv);
  tog('إظهار التعبئة',()=>!d.nf,v=>{if(v)delete d.nf;else d.nf=1});

  sec('التمديد');
  tog('تمديد لليمين ⟶',()=>!!d.xr,v=>{if(v)d.xr=1;else delete d.xr});
  tog('تمديد للشمال ⟵',()=>!!d.xl,v=>{if(v)d.xl=1;else delete d.xl});

  sec('الأسعار');
  const p1=Math.max(d.pts[0].p,d.pts[1].p),p2=Math.min(d.pts[0].p,d.pts[1].p);
  row('أعلى',num(()=>+p1.toFixed(4),v=>{const t0=Math.min(d.pts[0].t,d.pts[1].t),t1=Math.max(d.pts[0].t,d.pts[1].t);
   d.pts=[{t:t0,p:v},{t:t1,p:Math.min(p2,v-1e-9)}]}));
  row('أسفل',num(()=>+p2.toFixed(4),v=>{const t0=Math.min(d.pts[0].t,d.pts[1].t),t1=Math.max(d.pts[0].t,d.pts[1].t);
   d.pts=[{t:t0,p:Math.max(p1,v+1e-9)},{t:t1,p:v}]}));
  tog('معلومات (فرق السعر والنسبة)',()=>!!d.inf,v=>{if(v)d.inf=1;else delete d.inf});

  sec('النص');
  const ti=document.createElement('input');ti.type='text';ti.maxLength=80;ti.value=d.label||'';ti.placeholder='نص على الرسمة';
  ti.style.cssText='flex:1;min-width:120px;background:#131722;border:1px solid #2a2e39;color:#fff;border-radius:6px;padding:5px 8px;font:inherit';
  ti.oninput=()=>{const v=ti.value.trim();if(v)d.label=v;else delete d.label;commit()};
  row('التسمية',ti);
  row('حجم/لون',seg([10,12,14,16,20].map(n=>[n,n]),()=>d.tfs||12,v=>{if(v===12)delete d.tfs;else d.tfs=v}));
  const tc=colr(()=>d.tc||d.color,v=>{d.tc=v});row('لون النص',tc);
  const wb=row('النمط',null);
  const mkT=(t,get,set)=>{const b=document.createElement('button');b.innerHTML=t;
   b.style.cssText='padding:5px 9px;border-radius:6px;border:1px solid #2a2e39;background:'+(get()?'#2962ff':'#131722')+';color:#fff;font:inherit;cursor:pointer';
   b.onclick=()=>{set();commit();build()};wb.appendChild(b)};
  mkT('<b>B</b>',()=>d.tb!==0,()=>{if(d.tb===0)delete d.tb;else d.tb=0});
  mkT('<i>I</i>',()=>!!d.ti,()=>{if(d.ti)delete d.ti;else d.ti=1});
  mkT('خلفية',()=>!!d.tbg,()=>{if(d.tbg)delete d.tbg;else d.tbg=1});
  row('الموضع',seg([['s','بداية'],['m','منتصف'],['e','نهاية']],()=>d.tp||'m',v=>{if(v==='m')delete d.tp;else d.tp=v;delete d.tox;delete d.toy}));
  row('رأسي',seg([['a','فوق'],['c','وسط'],['b','تحت']],()=>d.tv||'c',v=>{d.tv=v;delete d.tox;delete d.toy}));
 }

 build();
 btn('↺ إعادة ضبط',()=>{K.forEach(k=>delete d[k]);commit();build()});
 btn('💾 احفظ كافتراضي',()=>{DEF=snapshot(d);SV(KEY,DEF);try{toast&&toast('✅ المستطيل الجديد هياخد الإعدادات دي')}catch(e){}});
 btn('🗑 امسح الافتراضي',()=>{DEF={};SV(KEY,DEF);try{toast&&toast('🗑 الافتراضي اتمسح')}catch(e){}});
 btn(d.lock?'🔒 مقفولة':'🔓 قفل',()=>{if(d.lock)delete d.lock;else d.lock=1;commit();p.remove();try{selUI()}catch(e){}});
 btn('⧉ نسخ',()=>{const n=JSON.parse(JSON.stringify(d));n.id=uid();delete n.lock;
  const bt=(typeof S!=='undefined'&&S.bars&&S.bars.length>1)?S.bars[S.bars.length-1].time-S.bars[S.bars.length-2].time:86400;
  n.pts=n.pts.map(q=>({t:q.t+bt,p:q.p}));try{D.list.push(n);D.sel=n.id}catch(e){}
  commit();p.remove();try{selUI()}catch(e){}});
 const dl=document.createElement('button');dl.textContent='🗑 حذف';
 dl.style.cssText='background:#ef5350;color:#fff;border:0;border-radius:6px;padding:6px 9px;cursor:pointer;font:inherit';
 dl.onclick=()=>{try{D.list=D.list.filter(x=>x.id!==d.id);D.sel=null}catch(e){}commit();p.remove();try{selUI()}catch(e){}};
 ft.appendChild(dl);

 p.append(hd,body,ft);document.body.appendChild(p);
 p.querySelectorAll('input[type=checkbox]').forEach(x=>x.style.accentColor='#2962ff');
 p.addEventListener('pointerdown',e=>e.stopPropagation());
 p.addEventListener('keydown',e=>e.stopPropagation());
 $('rcx').onclick=()=>p.remove();
}

window.RCT={has,box,bnd,handles,hit,cursor,drag,draw,decor,def,open};
})();
