/* Drawing layers panel: create / rename / delete / reorder, active layer, show-hide, lock. State lives in LY (index.html), saved per stock. */
(function(){
const css=document.createElement('style');css.textContent=`#lypanel{position:absolute;right:56px;top:46px;z-index:32;width:310px;max-width:92vw;max-height:70vh;overflow:auto;background:#1e222d;border:1px solid #2a2e39;border-radius:10px;padding:8px;box-shadow:0 8px 24px #000b;direction:rtl;color:#d1d4dc;font-size:13px}
#lypanel .lyh{display:flex;align-items:center;gap:6px;margin-bottom:6px}#lypanel .lyh b{flex:1}
#lypanel .lyr{display:flex;flex-wrap:wrap;align-items:center;gap:4px;padding:5px 4px;border-radius:7px;border:1px solid transparent}
#lypanel .lyr.act{background:#2a2e39;border-color:#2962ff}#lypanel .lyr.off .lyn{opacity:.45;text-decoration:line-through}
#lypanel .lyn{flex:1 1 100%;min-width:0;cursor:pointer;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
#lypanel .lyr.ed{border-color:#2962ff;background:#2962ff22}
#lypanel .lye{flex:1 1 100%;min-width:0;box-sizing:border-box;background:#131722;color:#d1d4dc;border:1px solid #2962ff;border-radius:6px;padding:4px 6px;font:inherit;font-size:16px;outline:none}
#lypanel button{background:#2a2e39;color:#d1d4dc;border:0;border-radius:6px;padding:5px 8px;cursor:pointer;font:inherit;min-width:34px}
#lypanel button.on{background:#c62828;color:#fff}#lypanel button:disabled{opacity:.3}
#lypanel .lyo{display:flex;align-items:center;gap:3px;padding:3px 2px 3px 2px;margin-right:14px;border-radius:6px;font-size:12px}#lypanel .lyo.sel{background:#2962ff33}#lypanel .lyo.off .lyn2{opacity:.45;text-decoration:line-through}#lypanel .lyo .lyn2{flex:1;min-width:0;cursor:pointer;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}#lypanel .lyo button{padding:3px 5px;min-width:26px;font-size:12px}#lypanel .lybulk{display:flex;flex-wrap:wrap;gap:4px;align-items:center;background:#2a2e39;border-radius:8px;padding:5px;margin:4px 0}#lypanel .lybulk select{background:#131722;color:#d1d4dc;border:1px solid #2a2e39;border-radius:6px;padding:3px;max-width:110px}#lypanel small{color:#787b86;display:block;margin-top:6px;line-height:1.5}`;document.head.appendChild(css);
const esc=s=>String(s).replace(/[<>&"]/g,c=>({'<':'&lt;','>':'&gt;','&':'&amp;','"':'&quot;'}[c]));
const cnt=id=>D.list.filter(d=>!d.temp&&(d.ly||'L0')===id).length;
const uidL=()=>'L'+Date.now().toString(36)+Math.floor(Math.random()*1e3).toString(36);
function after(){saveLy();saveDr();if(D.sel){const d=D.list.find(x=>x.id===D.sel);if(!d||lyOff(d)||lyLk(d)){D.sel=null}}try{selUI()}catch(e){}dirty=true;render()}
const OPEN=new Set(),PICK=new Set();
let EDIT=null; // id of the layer whose name is being edited inline
const TN={trend:'خط اتجاه',hline:'أفقي',vline:'رأسي',rect:'مستطيل',ray:'شعاع',text:'نص',brush:'فرشاة',fib:'فيبو',emoji:'إيموجي',channel:'قناة',measure:'قياس'};
const nmOf=d=>d.nm||((TN[d.type]||d.type)+(d.label?' · '+String(d.label).slice(0,14):''));
function objs(id){return D.list.filter(d=>!d.temp&&(d.ly||'L0')===id).reverse()}
function zmove(d,dir){const id=d.ly||'L0';const ix=[];D.list.forEach((x,i)=>{if(!x.temp&&(x.ly||'L0')===id)ix.push(i)});const k=ix.findIndex(i=>D.list[i]===d);const j=k+dir;if(k<0||j<0||j>=ix.length)return;const a=ix[k],b=ix[j];[D.list[a],D.list[b]]=[D.list[b],D.list[a]]}
function zedge(d,top){const id=d.ly||'L0';D.list=D.list.filter(x=>x!==d);const ix=[];D.list.forEach((x,i)=>{if(!x.temp&&(x.ly||'L0')===id)ix.push(i)});const at=top?(ix.length?ix[ix.length-1]+1:D.list.length):(ix.length?ix[0]:D.list.length);D.list.splice(at,0,d)}
function ask(title,def,cb){const p=document.getElementById('lypanel');if(!p)return;const o=document.getElementById('lyask');if(o)o.remove();
 const d=document.createElement('div');d.id='lyask';d.style.cssText='position:sticky;bottom:0;background:#2a2e39;border:1px solid #2962ff;border-radius:8px;padding:8px;margin-top:6px;display:flex;gap:6px;flex-wrap:wrap;align-items:center';
 d.innerHTML='<b style="flex:1 1 100%">'+esc(title)+'</b><input id="lyin" maxlength="30" style="flex:1;min-width:0;background:#131722;color:#d1d4dc;border:1px solid #363a45;border-radius:6px;padding:6px;font:inherit"><button id="lyok">تمام</button><button id="lyno">إلغاء</button>';
 p.appendChild(d);const i=d.querySelector('#lyin');i.value=def||'';
 const go=()=>{const v=i.value.trim().slice(0,30);d.remove();if(v)cb(v)};
 d.querySelector('#lyok').onclick=go;d.querySelector('#lyno').onclick=()=>d.remove();
 i.onkeydown=e=>{e.stopPropagation();if(e.key==='Enter'){e.preventDefault();go()}else if(e.key==='Escape')d.remove()};
 i.onkeyup=e=>e.stopPropagation();setTimeout(()=>{try{i.focus();i.select();d.scrollIntoView({block:'nearest'})}catch(x){}},30)}
function openEdit(id){const p=document.getElementById('lypanel');if(!p)return;
 const l=LY.list.find(x=>x.id===id),r=p.querySelector('.lyr[data-id="'+id+'"]');if(!l||!r)return;
 const sp=r.querySelector('.lyn');if(!sp)return;
 const inp=document.createElement('input');inp.className='lye';inp.value=l.name;inp.maxLength=30;inp.setAttribute('inputmode','text');inp.title='اكتب الاسم واضغط Enter';
 sp.replaceWith(inp);EDIT=id;r.classList.add('ed');
 const openedAt=Date.now();let done=false;
 const fin=ok=>{if(done||EDIT!==id)return;done=true;EDIT=null;try{window.removeEventListener('keydown',onWin,true)}catch(x){}const v=String(inp.value||'').trim().slice(0,30);
  if(ok&&v&&v!==l.name){l.name=v;saveLy()}else render()};
 const keep=()=>{if(EDIT===id&&inp.isConnected&&document.activeElement!==inp){try{inp.focus()}catch(x){}}};
 const ins=ch=>{const a=inp.selectionStart==null?inp.value.length:inp.selectionStart,b=inp.selectionEnd==null?a:inp.selectionEnd;
  inp.value=inp.value.slice(0,a)+ch+inp.value.slice(b);const c=a+ch.length;try{inp.setSelectionRange(c,c)}catch(x){}};
 const printable=e=>typeof e.key==='string'&&e.key.length===1&&!e.ctrlKey&&!e.metaKey&&!e.altKey;
 // some pages/containers eat the character key before the field ever sees it: if the value did not change, type it ourselves
 inp.onkeydown=e=>{e.stopPropagation();if(e.key==='Enter'){e.preventDefault();fin(true);return}
  if(e.key==='Escape'){e.preventDefault();fin(false);return}
  if(printable(e)){const k=e.key,before=inp.value;setTimeout(()=>{if(EDIT===id&&inp.isConnected&&inp.value===before)ins(k)},0)}};
 inp.onkeyup=e=>e.stopPropagation();inp.onkeypress=e=>e.stopPropagation();inp.onpointerdown=e=>e.stopPropagation();
 // ... and if the field lost focus to the page, pull the keystroke back into it
 const onWin=e=>{if(EDIT!==id||document.activeElement===inp)return;if(!printable(e))return;
  e.preventDefault();e.stopPropagation();try{inp.focus()}catch(x){}ins(e.key)};
 window.addEventListener('keydown',onWin,true);
 // a phone can pull focus back to the tapped button right after we focus the field: that blur is not the user leaving
 inp.onblur=()=>{if(Date.now()-openedAt<700){setTimeout(keep,0);return}fin(true)};
 try{inp.focus();inp.select()}catch(x){}
 setTimeout(keep,120);setTimeout(keep,400);
 try{r.scrollIntoView({block:'nearest'})}catch(x){}}
function render(){const p=document.getElementById('lypanel');if(!p)return;
 const L=LY.list;
 p.innerHTML=`<div class="lyh"><b>🗂 الطبقات — ${esc(S.sym)}</b><button id="lyadd">＋ طبقة</button><button id="lyx">✕</button></div>`
 +`<div class="lybulk"><button id="lyhall">${L.every(l=>l.hide)?'👁 إظهار الكل':'🙈 إخفاء الكل'}</button><button id="lylall">${L.every(l=>l.lock)?'🔓 فك قفل الكل':'🔒 قفل الكل'}</button></div>`
 +(PICK.size?`<div class="lybulk"><b>${PICK.size} محدد</b><select id="lybmv">${L.map(l=>`<option value="${l.id}">${esc(l.name)}</option>`).join('')}</select><button id="lybgo">نقل</button><button id="lybh">إخفاء</button><button id="lybl">قفل</button><button id="lybd">حذف</button><button id="lybx">✕</button></div>`:'')
 +L.map((l,i)=>`<div class="lyr${LY.act===l.id?' act':''}${l.hide?' off':''}" data-id="${l.id}">
  <span class="lyn" data-a="act" title="دوس عشان تخليها الطبقة النشطة، ودوس تاني على الاسم عشان تغيّره">${LY.act===l.id?'● ':'○ '}${esc(l.name)} <small style="display:inline;color:#787b86">(${cnt(l.id)})</small></span>
  <button data-a="exp" title="رسومات الطبقة">${OPEN.has(l.id)?'▾':'▸'}</button><button data-a="up" title="فوق" ${i===0?'disabled':''}>▲</button><button data-a="dn" title="تحت" ${i===L.length-1?'disabled':''}>▼</button>
  <button data-a="ren" title="تغيير الاسم">✏️</button>
  <button data-a="eye" title="${l.hide?'إظهار':'إخفاء'}" class="${l.hide?'on':''}">${l.hide?'🙈':'👁'}</button>
  <button data-a="lock" title="${l.lock?'فك القفل':'قفل (مينفعش تتحدد)'}" class="${l.lock?'on':''}">${l.lock?'🔒':'🔓'}</button>
  <button data-a="del" title="حذف الطبقة" ${l.id==='L0'?'disabled':''}>🗑</button></div>`+(OPEN.has(l.id)?(objs(l.id).map((d,k,A)=>`<div class="lyo${d.hid?' off':''}${D.sel===d.id?' sel':''}" data-o="${d.id}"><input type="checkbox" data-o="pk" ${PICK.has(d.id)?'checked':''}><span class="lyn2" data-o="go" title="تحديد على الشارت">${esc(nmOf(d))}</span><button data-o="fw" title="قدّام" ${k===0?'disabled':''}>▲</button><button data-o="bk" title="ورا" ${k===A.length-1?'disabled':''}>▼</button><button data-o="ren" title="اسم">✏️</button><button data-o="eye" class="${d.hid?'on':''}">${d.hid?'🙈':'👁'}</button><button data-o="lk" class="${d.lock?'on':''}">${d.lock?'🔒':'🔓'}</button><button data-o="rm">🗑</button></div>`).join('')||'<div class="lyo"><span class="lyn2" style="opacity:.5">مفيش رسومات</span></div>'):'')).join('')
 +`<small>الطبقة النشطة (●) بتستقبل الرسومات الجديدة. لنقل رسمة لطبقة تانية: حددها واختار الطبقة من الشريط اللي فوق. الطبقة المخفية أو المقفولة مش بتتحدد. بتتحفظ لكل سهم.</small>`;
 p.querySelector('#lyx').onclick=()=>p.remove();
 p.querySelector('#lyadd').onclick=()=>{const id=uidL();L.push({id,name:'تحليل '+(L.length+1),hide:0,lock:0});LY.act=id;after();openEdit(id)};
 const pk=()=>D.list.filter(d=>PICK.has(d.id));
 p.querySelector('#lyhall').onclick=()=>{const v=L.every(l=>l.hide)?0:1;L.forEach(l=>l.hide=v);after()};
 p.querySelector('#lylall').onclick=()=>{const v=L.every(l=>l.lock)?0:1;L.forEach(l=>l.lock=v);after()};
 const g=id=>p.querySelector(id);
 if(g('#lybgo')){g('#lybgo').onclick=()=>{const t=g('#lybmv').value;pk().forEach(d=>d.ly=t);PICK.clear();after()};
  g('#lybh').onclick=()=>{const a=pk(),v=a.every(d=>d.hid)?0:1;a.forEach(d=>d.hid=v);after()};
  g('#lybl').onclick=()=>{const a=pk(),v=a.every(d=>d.lock)?0:1;a.forEach(d=>d.lock=v);after()};
  g('#lybd').onclick=()=>{const a=pk();if(!confirm('حذف '+a.length+' رسمة؟ (ينفع تراجع بـ Ctrl+Z)'))return;D.list=D.list.filter(d=>!PICK.has(d.id));PICK.clear();D.sel=null;after()};
  g('#lybx').onclick=()=>{PICK.clear();render()}}
 p.querySelectorAll('.lyo[data-o]').forEach(r=>{const d=D.list.find(x=>x.id===r.dataset.o);if(!d)return;
  r.querySelectorAll('[data-o]').forEach(b=>b.onclick=e=>{e.stopPropagation();const a=b.dataset.o;
   if(a==='pk'){b.checked?PICK.add(d.id):PICK.delete(d.id);render();return}
   if(a==='go'){if(!lyOff(d)&&!lyLk(d)){D.sel=d.id;selUI();dirty=true}render();return}
   if(a==='fw')zmove(d,1);else if(a==='bk')zmove(d,-1);
   else if(a==='ren'){ask('اسم الرسمة',nmOf(d),nm=>{d.nm=nm;after()});return}
   else if(a==='eye'){d.hid=d.hid?0:1}
   else if(a==='lk'){d.lock=d.lock?0:1}
   else if(a==='rm'){D.list=D.list.filter(x=>x!==d);PICK.delete(d.id);if(D.sel===d.id)D.sel=null}
   after()})});
 p.querySelectorAll('.lyr').forEach(r=>{const id=r.dataset.id,i=L.findIndex(l=>l.id===id),l=L[i];
  r.querySelectorAll('[data-a]').forEach(b=>b.onclick=e=>{e.stopPropagation();const a=b.dataset.a;
   if(a==='exp'){OPEN.has(id)?OPEN.delete(id):OPEN.add(id);render();return}
   if(a==='act'){if(LY.act===id){openEdit(id);return}LY.act=id;if(l.hide||l.lock){l.hide=0;l.lock=0}}
   else if(a==='up'&&i>0){[L[i-1],L[i]]=[L[i],L[i-1]]}
   else if(a==='dn'&&i<L.length-1){[L[i+1],L[i]]=[L[i],L[i+1]]}
   else if(a==='ren'){e.preventDefault();openEdit(id);return}
   else if(a==='eye'){l.hide=l.hide?0:1}
   else if(a==='lock'){l.lock=l.lock?0:1}
   else if(a==='del'&&id!=='L0'){const n=cnt(id);if(n&&!confirm(`الطبقة فيها ${n} رسمة. حذف الطبقة وكل رسوماتها؟ (ينفع تراجع بـ Ctrl+Z)`))return;
    if(n){D.list=D.list.filter(d=>(d.ly||'L0')!==id);D.sel=null;saveDr()}L.splice(i,1);if(LY.act===id)LY.act='L0'}
   after()})})}
window.lyRender=render;
function toggle(){const o=document.getElementById('lypanel');if(o){o.remove();return}
 const p=document.createElement('div');p.id='lypanel';document.getElementById('chartwrap').parentNode.appendChild(p);render();
 p.addEventListener('pointerdown',e=>e.stopPropagation())}
const b=document.createElement('button');b.className='tbtn';b.id='lybtn';b.title='طبقات الرسم';b.textContent='🗂 طبقات';b.onclick=toggle;
const ib=document.getElementById('indbtn');if(ib)ib.parentNode.insertBefore(b,ib);
})();
