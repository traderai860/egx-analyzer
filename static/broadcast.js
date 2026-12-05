/* Admin-only: send one message to the activated subscribers.
   The button only appears in a browser that has the admin key stored, and every call is checked by the server. */
(function(){
const $=id=>document.getElementById(id);
const KEY='egx_adminkey';
const getKey=()=>{try{return localStorage.getItem(KEY)||''}catch(e){return''}};
const setKey=k=>{try{k?localStorage.setItem(KEY,k):localStorage.removeItem(KEY)}catch(e){}};
const top=$('top');
if(!top)return;

const btn=document.createElement('button');
btn.id='bcbtn';btn.className='tbtn';btn.title='رسالة للمشتركين (أدمن)';btn.textContent='📣 رسالة';
btn.style.display='none';
top.appendChild(btn);

let wrap=null,lastPreview='',count=0,busy=false;

function build(){
 if(wrap)return;
 wrap=document.createElement('div');
 wrap.id='bcwrap';
 wrap.style.cssText='position:fixed;inset:0;background:#000a;z-index:60;display:none;align-items:center;justify-content:center';
 wrap.innerHTML='<div style="width:min(560px,92vw);max-height:86vh;overflow:auto;background:#1e222d;border:1px solid #363a45;border-radius:10px;padding:14px;direction:rtl;color:#d1d4dc;font-size:13px;box-shadow:0 10px 30px #0009">'
 +'<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px"><b>📣 رسالة للمشتركين</b><button id="bcx" style="background:#2a2e39;border:1px solid #363a45;color:#d1d4dc;border-radius:6px;padding:2px 8px">✕</button></div>'
 +'<div id="bclock" style="display:none"><div style="color:#8b95a5;margin-bottom:6px">مفتاح الأدمن (مرة واحدة على كل متصفح)</div>'
 +'<input id="bckey" type="password" autocomplete="off" style="width:100%;background:#131722;border:1px solid #363a45;border-radius:6px;padding:6px;color:#d1d4dc">'
 +'<div style="margin-top:8px"><button id="bcok" style="background:#2962ff;border:0;color:#fff;border-radius:6px;padding:6px 14px">فتح</button></div></div>'
 +'<div id="bcmain" style="display:none"><textarea id="bctext" rows="7" placeholder="اكتب الرسالة اللي هتوصل للمشتركين..." style="width:100%;background:#131722;border:1px solid #363a45;border-radius:6px;padding:8px;color:#d1d4dc;font:13px/1.6 system-ui;resize:vertical"></textarea>'
 +'<div id="bcmeta" style="color:#8b95a5;margin:6px 0">0 حرف</div>'
 +'<div style="display:flex;gap:8px;flex-wrap:wrap"><button id="bcprev" style="background:#2a2e39;border:1px solid #363a45;color:#d1d4dc;border-radius:6px;padding:6px 14px">معاينة</button>'
 +'<button id="bcsend" disabled style="background:#2a2e39;border:1px solid #363a45;color:#6b7280;border-radius:6px;padding:6px 14px">إرسال</button>'
 +'<button id="bcforget" style="background:none;border:0;color:#6b7280;font-size:11px">مسح المفتاح من المتصفح</button></div>'
 +'<div id="bcprevbox" style="margin-top:10px"></div>'
 +'<div id="bcout" style="margin-top:10px"></div></div></div>';
 document.body.appendChild(wrap);
 $('bcx').onclick=()=>{wrap.style.display='none'};
 $('bcok').onclick=unlock;
 $('bckey').addEventListener('keydown',e=>{if(e.key==='Enter')unlock()});
 $('bctext').addEventListener('input',()=>{
   const n=$('bctext').value.length;
   $('bcmeta').textContent=n+' حرف'+(n>4000?' — أطول من حد تليجرام':'');
   if($('bctext').value!==lastPreview)setSend(false);
 });
 $('bcprev').onclick=preview;
 $('bcsend').onclick=send;
 $('bcforget').onclick=()=>{setKey('');btn.style.display='none';wrap.style.display='none'};
}
function setSend(on){
 const b=$('bcsend');b.disabled=!on;
 b.style.background=on?'#2962ff':'#2a2e39';b.style.color=on?'#fff':'#6b7280';
}
function esc(s){return s.replace(/[&<>]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;'}[c]))}
function show(){build();wrap.style.display='flex'}
function openUnlock(){build();$('bclock').style.display='block';$('bcmain').style.display='none';show();setTimeout(()=>$('bckey').focus(),50)}
function openCompose(){build();$('bclock').style.display='none';$('bcmain').style.display='block';show();refreshCount()}

async function audience(key){
 const r=await fetch('/api/admin/audience?key='+encodeURIComponent(key));
 if(!r.ok)throw new Error(r.status===404?'key':'http'+r.status);
 return r.json();
}
async function unlock(){
 const k=$('bckey').value.trim();
 if(!k)return;
 try{const j=await audience(k);setKey(k);btn.style.display='';$('bckey').value='';openCompose();}
 catch(e){$('bcout').textContent='المفتاح مش صح';}
}
async function refreshCount(){
 try{const j=await audience(getKey());count=j.recipients||0;$('bcmeta').textContent=count+' مشترك مفعّل';}
 catch(e){count=0;setKey('');btn.style.display='none';wrap.style.display='none';}
}
async function preview(){
 const txt=$('bctext').value.trim();
 const out=$('bcout');out.textContent='';
 if(!txt){out.textContent='اكتب الرسالة الأول';return}
 try{
   const j=await audience(getKey());
   count=j.recipients||0;
   $('bcmeta').textContent=count+' مشترك مفعّل';
   $('bcprevbox').innerHTML='<div style="color:#8b95a5;margin-bottom:4px">المعاينة زي ما هتوصل:</div>'
    +'<div style="background:#182533;border:1px solid #2a3a4a;border-radius:10px;padding:8px 10px;white-space:pre-wrap;line-height:1.6">'+esc(txt)+'</div>'
    +'<div style="color:#8b95a5;margin-top:6px">هتوصل لـ <b style="color:#d1d4dc">'+count+'</b> مشترك مفعّل، غيرك أنت.</div>';
   lastPreview=txt;setSend(count>0);
 }catch(e){out.textContent='المفتاح مش صح أو السيرفر مش متاح';setSend(false);}
}
async function send(){
 const txt=$('bctext').value.trim();
 if(!txt||txt!==lastPreview||busy)return;
 if(!confirm('إرسال الرسالة لـ '+count+' مشترك؟ مفيش رجوع بعد كده.'))return;
 busy=true;const out=$('bcout');out.textContent='جاري الإرسال...';setSend(false);
 try{
   const r=await fetch('/api/admin/broadcast?key='+encodeURIComponent(getKey()),{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({text:txt,confirm:true})});
   const j=await r.json().catch(()=>({}));
   if(!r.ok)throw new Error(j.detail||('HTTP '+r.status));
   out.innerHTML='<div style="color:#26a69a">تم الإرسال: '+j.ok+' من '+j.recipients+'</div>'+(j.failed?'<div style="color:#ef5350">فشل: '+j.failed+'</div>':'');
   lastPreview='';
 }catch(e){out.innerHTML='<div style="color:#ef5350">فشل الإرسال: '+esc(String(e.message||e))+'</div>';}
 busy=false;
}

btn.onclick=()=>{getKey()?openCompose():openUnlock()};
document.addEventListener('keydown',e=>{
 if(e.ctrlKey&&e.shiftKey&&(e.key==='A'||e.key==='a')){e.preventDefault();getKey()?openCompose():openUnlock();}
 if(e.key==='Escape'&&wrap&&wrap.style.display!=='none')wrap.style.display='none';
});
if(getKey())btn.style.display='';
if(/[?&]admin=1/.test(location.search)){getKey()?openCompose():openUnlock();}
})();
