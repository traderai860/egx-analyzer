/* Auto backup of drawings, templates, settings and saved AI analyses to a file on the user's device
   (File System Access API: Chrome/Edge/installed PWA on desktop). Fallback: export/import all as JSON. */
(function(){
const EX=new Set(['egx_skey','egx_vid','egx_bk_mt']);
const ok=k=>!!k&&k.indexOf('egx_')===0&&!EX.has(k);
const LSset=Storage.prototype.setItem,LSrem=Storage.prototype.removeItem;
const hasFS=!!(window.showSaveFilePicker&&window.showOpenFilePicker);
let lastErr='',handle=null,timer=null,state=hasFS?'off':'nofs',lastSave=0,pill=null;
const mt=()=>+localStorage.getItem('egx_bk_mt')||0;
const touch=()=>LSset.call(localStorage,'egx_bk_mt',String(Date.now()));
function snap(){const o={};for(let i=0;i<localStorage.length;i++){const k=localStorage.key(i);if(ok(k))o[k]=localStorage.getItem(k)}return o}
const hasUser=()=>{for(let i=0;i<localStorage.length;i++){const k=localStorage.key(i);if(/^egx_(dr_|ai_|tpl$|icfg$|pf$|gann_a_)/.test(k))return true}return false};
Storage.prototype.setItem=function(k,v){LSset.call(this,k,v);if(this===localStorage&&ok(k)){touch();sched()}};
Storage.prototype.removeItem=function(k){LSrem.call(this,k);if(this===localStorage&&ok(k)){touch();sched()}};
const T=()=>{const d=new Date();return d.toTimeString().slice(0,5)};
/* المؤشر قاعد في الفراغ تحت آخر زرار في شريط الأدوات الشمال (مش فوق محور الوقت) */
function paint(){
 if(!pill){pill=document.createElement('div');
  pill.style.cssText='margin-top:auto;margin-bottom:2px;flex:none;width:44px;display:flex;flex-direction:column;align-items:center;justify-content:center;background:#1e222d;border:1px solid #2a2e39;color:#9aa0ad;border-radius:8px;padding:3px 1px;cursor:pointer;direction:rtl;text-align:center;line-height:1.1';
  pill.onclick=dialog}
 const host=document.getElementById('left');
 if(host){if(pill.parentElement!==host)host.appendChild(pill)}
 else{pill.style.position='fixed';pill.style.left='6px';pill.style.bottom='6px';pill.style.zIndex='40';if(pill.parentElement!==document.body)document.body.appendChild(pill)}
 const m={off:'💾 نسخ احتياطي: مش مفعّل',need:'💾 اضغط لتفعيل النسخ',ok:'💾 اتحفظ '+T(),err:'💾 فشل الحفظ',nofs:'💾 نسخ احتياطي'};
 const full=m[state]||m.off;
 pill.title=full;pill.style.color=state==='ok'?'#26a69a':state==='err'||state==='need'?'#ef5350':'#9aa0ad';
 pill.innerHTML='';
 const ic=document.createElement('span');ic.textContent=full.slice(0,2);ic.style.cssText='font-size:13px;line-height:1';pill.appendChild(ic);
 if(state==='ok'){const tm=document.createElement('span');tm.textContent=T();tm.style.cssText='font-size:9px;line-height:1.2';pill.appendChild(tm)}}
/* handle storage */
const idb=()=>new Promise((res,rej)=>{const r=indexedDB.open('egxbk',1);r.onupgradeneeded=()=>r.result.createObjectStore('h');r.onsuccess=()=>res(r.result);r.onerror=()=>rej(r.error)});
async function hget(){try{const d=await idb();return await new Promise(r=>{const q=d.transaction('h').objectStore('h').get('handle');q.onsuccess=()=>r(q.result||null);q.onerror=()=>r(null)})}catch(e){return null}}
async function hset(h){try{const d=await idb();await new Promise(r=>{const t=d.transaction('h','readwrite');if(h)t.objectStore('h').put(h,'handle');else t.objectStore('h').delete('handle');t.oncomplete=r;t.onerror=r})}catch(e){}}
const payload=()=>JSON.stringify({app:'egx-analyzer',kind:'backup',version:1,mt:mt()||Date.now(),savedAt:new Date().toISOString(),data:snap()});
async function perm(ask){if(!handle)return false;try{let p=await handle.queryPermission({mode:'readwrite'});if(p!=='granted'&&ask)p=await handle.requestPermission({mode:'readwrite'});return p==='granted'}catch(e){return false}}
async function save(){if(!handle)return;if(!(await perm(false))){state='need';paint();return}
 try{const w=await handle.createWritable();await w.write(payload());await w.close();lastSave=Date.now();state='ok'}catch(e){state='err';lastErr=(e&&e.name||'')+' '+(e&&e.message||'');}paint()}
function sched(){if(!handle||state==='need')return;clearTimeout(timer);timer=setTimeout(save,2500)}
function applyData(o){const d=o&&o.data;if(!d)return false;Object.keys(d).forEach(k=>{if(ok(k))LSset.call(localStorage,k,d[k])});LSset.call(localStorage,'egx_bk_mt',String(o.mt||Date.now()));return true}
async function readFile(){const f=await handle.getFile();const t=await f.text();if(!t.trim())return null;try{const o=JSON.parse(t);return o&&o.data?o:null}catch(e){return null}}
async function sync(){/* called when permission is granted: restore if file is newer or storage is empty, else save */
 const o=await readFile();
 if(o&&Object.keys(o.data).length&&(!hasUser()||(o.mt||0)>mt())){const key=String(o.mt||0);if(sessionStorage.getItem('egx_bk_rst')!==key){sessionStorage.setItem('egx_bk_rst',key);applyData(o);location.reload();return}}
 await save()}
async function init(){paint();if(!hasFS)return;handle=await hget();if(!handle)return;
 if(await perm(false)){await sync()}else{state='need';paint()}}
async function link(h,restoreFirst){handle=h;await hset(h);if(!(await perm(true))){state='need';paint();return}
 if(restoreFirst)await sync();else await save();paint()}
function dl(name,txt){const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([txt],{type:'application/json'}));a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),2000)}
function dialog(){const old=document.getElementById('bkdlg');if(old){old.remove();return}
 if(state==='need'&&handle){perm(true).then(async g=>{if(g){await sync()}paint()});}
 const d=document.createElement('div');d.id='bkdlg';d.style.cssText='position:fixed;inset:0;z-index:85;background:#000a;display:flex;align-items:center;justify-content:center';
 const b='style="padding:8px 10px;border-radius:8px;border:1px solid #2a2e39;background:#131722;color:#fff;font:inherit;cursor:pointer;text-align:center"';
 const st={off:'مش مفعّل',need:'محتاج إذن (اضغط تفعيل)',ok:'شغال، آخر حفظ '+T()+(handle&&handle.name?' ('+handle.name+')':''),err:'فشل الحفظ: '+lastErr,nofs:'متصفحك مش بيدعم الحفظ التلقائي في ملف'}[state];
 d.innerHTML=`<div style="background:#1e222d;border:1px solid #2a2e39;border-radius:12px;padding:14px 16px;max-width:92vw;width:360px;direction:rtl;color:#d1d4dc;font-size:13px;display:flex;flex-direction:column;gap:9px"><div style="display:flex;justify-content:space-between"><b>💾 نسخة احتياطية تلقائية</b><button id="bkx" style="background:none;border:0;color:#fff;font-size:18px;cursor:pointer">✕</button></div>
 <div style="color:#9aa0ad;line-height:1.6">بتحفظ الرسومات والقوالب والإعدادات وآخر تحليل AI لكل سهم في ملف على جهازك تلقائياً، وبترجعهم لو بيانات المتصفح اتمسحت. الحالة: <b>${st}</b></div>
 ${hasFS?`<button id="bkc" style="padding:14px 10px;border-radius:10px;border:0;background:#2962ff;color:#fff;font:inherit;font-size:15px;font-weight:700;cursor:pointer">${handle?'تغيير ملف النسخ الاحتياطي':'اختار ملف النسخ الاحتياطي'}</button>${handle?`<button id="bks" ${b}>حفظ دلوقتي</button>`:''}<button id="bko" ${b}>استرجاع من ملف نسخة احتياطية</button>${handle?`<button id="bkq" ${b}>إيقاف الربط بالملف</button>`:''}`:`<div style="color:#ef5350;line-height:1.6">الحفظ التلقائي في ملف مش متاح هنا (المتصفح أو التطبيق ده مش بيدعم اختيار ملف). استخدم التصدير والاستيراد تحت، أو افتح الموقع من Chrome/Edge.</div>`}
 <div style="border-top:1px solid #2a2e39;margin-top:2px"></div>
 <button id="bke" ${b}>تصدير كل البيانات (تنزيل ملف)</button><button id="bki" ${b}>استيراد من ملف</button><button id="bksym" ${b}>تصدير السهم الحالي بس (رسوماته)</button>
 <div style="color:#787b86;font-size:11px;line-height:1.6">ملف النسخ الاحتياطي بيحفظ كل الأسهم (الرسومات والقوالب والإعدادات وآخر تحليل AI). تصدير السهم الحالي بيطلع رسومات سهم واحد بس.<br>بعد قفل البرنامج ممكن يطلب إذن تاني: اضغط على الشريط الصغير تحت مرة. لو البيانات اتمسحت اختار "استرجاع من ملف نسخة احتياطية".</div></div>`;
 d.onclick=e=>{if(e.target===d||e.target.id==='bkx')d.remove()};document.body.appendChild(d);
 const $=i=>d.querySelector('#'+i);
 if($('bkc'))$('bkc').onclick=async()=>{try{const h=await window.showSaveFilePicker({id:'egxbk',suggestedName:'egx-backup.json',types:[{description:'JSON',accept:{'application/json':['.json']}}]});d.remove();await link(h,false);if(state==='ok')alert('تم. الملف '+(h.name||'')+' اتربط وبيتحفظ فيه كل حاجة تلقائياً.\nلاسترجاعها: افتح الشريط الصغير 💾 واختار "استرجاع من ملف نسخة احتياطية".');else if(state!=='need')alert('الملف اتاختار بس الحفظ فشل: '+lastErr)}catch(e){if(!e||e.name!=='AbortError')alert('مقدرتش أفتح اختيار الملف: '+(e&&e.name||'')+' '+(e&&e.message||'')+'\nاستخدم "تصدير كل البيانات" بدل كده.')}};
 if($('bko'))$('bko').onclick=async()=>{try{const [h]=await window.showOpenFilePicker({id:'egxbk',types:[{description:'JSON',accept:{'application/json':['.json']}}]});d.remove();sessionStorage.removeItem('egx_bk_rst');handle=h;await hset(h);if(!(await perm(true))){state='need';paint();return}const o=await readFile();if(!o){alert('الملف فاضي أو مش نسخة صحيحة');return}if(confirm('هترجع الرسومات والإعدادات من الملف وتستبدل اللي على الجهاز. تكمل؟')){applyData(o);LSset.call(localStorage,'egx_bk_mt',String(o.mt||Date.now()));sessionStorage.setItem('egx_bk_rst',String(o.mt||0));location.reload()}}catch(e){if(!e||e.name!=='AbortError')alert('مقدرتش أفتح الملف: '+(e&&e.name||'')+' '+(e&&e.message||''))}};
 if($('bks'))$('bks').onclick=async()=>{await perm(true);await save();d.remove()};
 if($('bkq'))$('bkq').onclick=async()=>{handle=null;await hset(null);state='off';paint();d.remove()};
 if($('bksym'))$('bksym').onclick=()=>{d.remove();if(window.exportDr)exportDr()};
 $('bke').onclick=()=>{dl('egx-backup.json',payload())};
 $('bki').onclick=()=>{const i=document.createElement('input');i.type='file';i.accept='.json,application/json';i.onchange=async()=>{try{const o=JSON.parse(await i.files[0].text());if(o&&o.data&&confirm('هترجع البيانات من الملف وتستبدل اللي على الجهاز. تكمل؟')){applyData(o);location.reload()}else if(o&&o.drawings&&o.sym){if(confirm('ده ملف رسومات سهم واحد بس ('+o.sym+', '+o.drawings.length+' رسم). هيستبدل رسومات '+o.sym+' على الجهاز. تكمل؟')){LSset.call(localStorage,'egx_dr_'+o.sym,JSON.stringify(o.drawings));touch();location.reload()}}else if(!(o&&o.data))alert('الملف مش نسخة صحيحة')}catch(e){alert('الملف مش نسخة صحيحة')}};i.click()};
}
async function saveNow(){if(!handle){dialog();return}await perm(true);await save();const m=state==='ok'?'💾 اتحفظت النسخة الكاملة (كل الأسهم) '+T():'فشل الحفظ: '+lastErr;typeof toast==='function'&&state==='ok'?toast(m):alert(m)}
window.EGXBackup={dialog,save,saveNow};
/* permission is dropped between sessions: re-grant it on the first click anywhere, so autosave resumes by itself into the SAME file */
document.addEventListener('pointerdown',()=>{if(state==='need'&&handle)perm(true).then(g=>{if(g)sync().then(paint)})},true);
window.addEventListener('visibilitychange',()=>{if(document.visibilityState==='hidden'&&handle&&state==='ok'){clearTimeout(timer);save()}});
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init);else init();
})();
