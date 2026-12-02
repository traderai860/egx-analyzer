/* صفقات البوت: the button formats the deal message (+ chart) and sends it to the admin's Telegram chat only, to forward by hand. No key, no subscriber send from the site. */
(function(){
const esc=s=>String(s).replace(/[<>&"]/g,c=>({'<':'&lt;','>':'&gt;','&':'&amp;','"':'&quot;'}[c]));
const css=document.createElement('style');css.textContent=`#bdpanel{position:fixed;left:50%;top:60px;transform:translateX(-50%);z-index:60;width:420px;max-width:94vw;max-height:84vh;overflow:auto;background:#1e222d;border:1px solid #363a45;border-radius:10px;padding:12px;display:none;direction:rtl;font-size:13px;color:#d1d4dc;box-shadow:0 8px 30px #000a}
#bdpanel input[type=text],#bdpanel input[type=number],#bdpanel textarea{width:100%;box-sizing:border-box;background:#131722;color:#d1d4dc;border:1px solid #363a45;border-radius:6px;padding:6px;font:inherit;margin:2px 0 6px}
#bdpanel .r3{display:grid;grid-template-columns:1fr 1fr 1fr;gap:6px}#bdpanel button{background:#2a2e39;color:#d1d4dc;border:0;border-radius:6px;padding:7px 10px;cursor:pointer;font:inherit;margin:2px 2px 2px 0}
#bdpanel button.pri{background:#2962ff;color:#fff}#bdpanel button.red{background:#c62828;color:#fff}#bdpanel button:disabled{opacity:.4;cursor:default}
#bdpanel pre{white-space:pre-wrap;background:#131722;border:1px solid #363a45;border-radius:6px;padding:8px;margin:6px 0;font:inherit}#bdpanel img{max-width:100%;border-radius:6px;border:1px solid #363a45}`;document.head.appendChild(css);
const box=document.createElement('div');box.id='bdpanel';
box.innerHTML=`<div style="display:flex;align-items:center"><b style="flex:1">📨 صفقات البوت (بتتبعت ليك انت بس على البوت)</b><button id="bdx">✕</button></div>
<label>السهم</label><input type="text" id="bdsym" list="bdlist" autocomplete="off"><datalist id="bdlist"></datalist>
<div class="r3"><div><label>📥 دخول</label><input type="number" step="any" id="bden"></div><div><label>🎯 قريب (ساعة)</label><input type="number" step="any" id="bdtg"></div><div><label>🛑 وقف (بالإغلاق)</label><input type="number" step="any" id="bdsl"></div></div>
<div class="r3"><div><label>🎯 متوسط (يومي)</label><input type="number" step="any" id="bdtg2"></div><div><label>🎯 بعيد (أسبوعي)</label><input type="number" step="any" id="bdtg3"></div><div></div></div>
<button id="bdfill">هات الأرقام من التحليل</button>
<label>ملاحظة (اختياري)</label><textarea id="bdnote" rows="2" maxlength="300"></textarea>
<label><input type="checkbox" id="bdsrv" checked> صورة شارت بالمستويات (بترسمها السيرفر، شارت بس من غير القايمة)</label>
<label>🖼 أو ارفع صورتك من الجهاز (JPEG أو PNG) أو الصق صورة بـ Ctrl+V: <input type="file" id="bdfile" accept="image/jpeg,image/png"></label><div id="bdfnote" class="disc"></div>
<label><input type="checkbox" id="bdimg"> أو بدلها: أرفق صورة الشارت الحالي (السهم لازم يكون مفتوح على الشارت)</label>
<div><button class="pri" id="bdprev">📨 ابعتها لي على البوت</button></div>
<div style="border-top:1px solid #363a45;margin-top:8px;padding-top:6px"><b>إرسال للمشتركين (محمي بباسورد)</b><div class="disc">الباسورد بتكتبه وقت الإرسال بس ومبيتحفظش على الجهاز. هتشوف معاينة على تليجرام الأول وعدد المشتركين، وبعدين تأكد.</div>
<input type="password" id="bdpw" placeholder="باسورد الإرسال" autocomplete="new-password" style="width:100%;box-sizing:border-box;background:#131722;color:#d1d4dc;border:1px solid #363a45;border-radius:6px;padding:6px;font:inherit;margin:2px 0 6px">
<button id="bdsubprev">🔒 جهّز الإرسال للمشتركين (معاينة)</button></div>
<div id="bdout"></div>`;
document.body.appendChild(box);
const $=id=>document.getElementById(id);
let img=null,upl=null,tok=null,subs=0,busy=false;
function syncList(){try{$('bdlist').innerHTML=S.stocks.map(s=>`<option value="${esc(s.symbol)}">${esc(s.name||'')}</option>`).join('')}catch(e){}}
function capture(){const c=chart.takeScreenshot();const o=document.createElement('canvas');o.width=c.width;o.height=c.height;const x=o.getContext('2d');x.drawImage(c,0,0);
 try{x.drawImage(ov,0,0,c.width,c.height)}catch(e){}
 x.fillStyle='#fff';x.font=Math.round(14*(c.width/900)+8)+'px system-ui';x.fillText(S.sym+' · '+(S.tf||''),12,Math.round(22*(c.width/900)+8));return o.toDataURL('image/jpeg',0.85)}
function payload(mode){return {password:$('bdpw').value,mode,symbol:$('bdsym').value.trim(),entry:$('bden').value,target:$('bdtg').value,target2:$('bdtg2').value,target3:$('bdtg3').value,stop:$('bdsl').value,note:$('bdnote').value,image:img,server_chart:$('bdsrv').checked&&!img,token:tok,confirm_subs:subs}}
async function call(mode,url){const r=await fetch(url||'/api/deal-to-admin',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload(mode))});let j={};try{j=await r.json()}catch(e){}
 if(!r.ok)throw new Error(j.detail||('خطأ '+r.status));return j}
function reset(){tok=null;$('bdout').innerHTML=''}
['bdsym','bden','bdtg','bdtg2','bdtg3','bdsl','bdnote'].forEach(i=>$(i).addEventListener('input',reset));
function takeImg(f,src){upl=null;$('bdfnote').textContent='';reset();if(!f)return;
 if(!/^image\/(jpeg|png)$/.test(f.type)){$('bdfnote').textContent='⚠️ الصورة لازم تكون JPEG أو PNG';if(src==='file')$('bdfile').value='';return}
 if(f.size>12e6){$('bdfnote').textContent='⚠️ الصورة كبيرة (أكتر من 12MB)';if(src==='file')$('bdfile').value='';return}
 const u=URL.createObjectURL(f),im=new Image();im.onload=()=>{const k=Math.min(1,1600/Math.max(im.width,im.height)),c=document.createElement('canvas');c.width=Math.round(im.width*k);c.height=Math.round(im.height*k);const x=c.getContext('2d');x.fillStyle='#fff';x.fillRect(0,0,c.width,c.height);x.drawImage(im,0,0,c.width,c.height);URL.revokeObjectURL(u);upl=c.toDataURL('image/jpeg',0.88);$('bdsrv').checked=false;$('bdimg').checked=false;$('bdfnote').innerHTML='✅ الصورة جاهزة وهتتبعت مع الرسالة ('+Math.round(upl.length*0.75/1024)+' KB) <img src="'+upl+'" style="max-height:80px;vertical-align:middle">'};
 im.onerror=()=>{URL.revokeObjectURL(u);$('bdfnote').textContent='⚠️ مش قادر أقرا الصورة دي';$('bdfile').value=''};im.src=u}
$('bdfile').onchange=()=>takeImg($('bdfile').files[0],'file');
document.addEventListener('paste',e=>{if(box.style.display!=='block')return;const it=[...((e.clipboardData||{}).items||[])].find(x=>x.kind==='file'&&x.type.startsWith('image/'));if(!it)return;const f=it.getAsFile();if(!f)return;e.preventDefault();$('bdfile').value='';takeImg(f,'paste')});
const clrUp=()=>{upl=null;$('bdfile').value='';$('bdfnote').textContent=''};$('bdimg').onchange=()=>{if($('bdimg').checked){$('bdsrv').checked=false;clrUp()}reset()};$('bdsrv').onchange=()=>{if($('bdsrv').checked){$('bdimg').checked=false;clrUp()}reset()};
$('bdx').onclick=()=>{box.style.display='none'};
$('bdfill').onclick=async()=>{const s=$('bdsym').value.trim().toUpperCase();if(!s)return;$('bdout').textContent='جاري الجلب...';
 try{const j=await (await fetch('/api/pump/'+encodeURIComponent(s))).json();const t=j.trade;if(!t||!t.entry)throw new Error('مفيش أرقام');const r2=x=>(+x).toFixed(2);$('bden').value=r2(t.entry);$('bdsl').value=r2(t.stop_loss);const m=await (await fetch('/api/mtf/'+encodeURIComponent(s))).json();const g=k=>{const x=(m.mt||[]).find(y=>y.k===k);return x&&x.v&&x.v>t.entry?r2(x.v):''};$('bdtg').value=g('near');$('bdtg2').value=g('mid');$('bdtg3').value=g('far');const miss=['near','mid','far'].filter(k=>!g(k)).map(k=>({near:'قريب',mid:'متوسط',far:'بعيد'}[k]));reset();$('bdout').textContent='اتملت من التحليل (مقاومات حقيقية: قريب=ساعة، متوسط=يومي، بعيد=أسبوعي)'+(miss.length?'. مفيش مقاومة فوق السعر على: '+miss.join('، ')+(g('near')?'':' (املا الهدف القريب بنفسك لو عايز تبعت)'):'')+'. عدّلها زي ما تحب.'}catch(e){$('bdout').textContent='⚠️ '+e.message}};
$('bdprev').onclick=async()=>{if(busy)return;busy=true;reset();img=upl;
 try{if($('bdimg').checked){if(S.sym!==$('bdsym').value.trim().toUpperCase().replace('.CA','')){throw new Error('افتح السهم ده على الشارت الأول علشان الصورة تطلع صح (الشارت الحالي: '+S.sym+')')}img=capture()}
  $('bdout').textContent='جاري الإرسال على البوت...';const j=await call('send');
  if(!j.sent){throw new Error('الرسالة ماوصلتش على تليجرام، جرب تاني')}
  $('bdout').innerHTML=`<div class="disc">✅ وصلتك على البوت (انت بس، مفيش حد تاني اتبعتله). ابعتها بنفسك. ده النص:</div><pre>${esc(j.text)}</pre>${j.chart_failed?'<div class="disc">⚠️ الشارت معملش، الرسالة نصية بس.</div>':''}`}
 catch(e){$('bdout').innerHTML='⚠️ '+esc(e.message)}finally{busy=false}};
$('bdsubprev').onclick=async()=>{if(busy)return;busy=true;reset();img=upl;
 try{if(!$('bdpw').value){throw new Error('اكتب الباسورد الأول')}
  if($('bdimg').checked){if(S.sym!==$('bdsym').value.trim().toUpperCase().replace('.CA','')){throw new Error('افتح السهم ده على الشارت الأول علشان الصورة تطلع صح (الشارت الحالي: '+S.sym+')')}img=capture()}
  $('bdout').textContent='جاري إرسال المعاينة ليك...';const j=await call('preview','/api/manual-signal');subs=j.subs;
  if(!j.admin_preview_ok){throw new Error('المعاينة ماوصلتش ليك على تليجرام، مفيش إرسال')}
  tok=j.token;
  $('bdout').innerHTML=`<div class="disc">✅ المعاينة وصلتك على تليجرام. ده نص الرسالة بالظبط:</div><pre>${esc(j.text)}</pre>${img?`<img src="${img}">`:(j.image?`<img src="${j.image}">`:'')}
  <div style="margin:6px 0"><b>هتتبعت لـ ${j.subs} مشترك مفعّل + نسخة ليك.</b></div>
  <label><input type="checkbox" id="bdok"> أنا راجعت الرسالة وعايز أبعتها للمشتركين فعلاً</label>
  <div><button class="red" id="bdsend" disabled>2) إرسال لـ ${j.subs} مشترك</button></div>`;
  $('bdok').onchange=e=>{$('bdsend').disabled=!e.target.checked};
  $('bdsend').onclick=async()=>{if(busy||!$('bdok').checked)return;busy=true;$('bdsend').disabled=true;$('bdsend').textContent='جاري الإرسال...';
   try{const k=await call('send','/api/manual-signal');const r=k.result;tok=null;
    $('bdout').innerHTML=`<pre>${esc(k.text)}</pre><div><b>${r.fail===0&&r.admin?'✅':'⚠️'} نتيجة التسليم الفعلية:</b> وصلت لـ ${r.ok} من ${k.subs} مشترك${r.fail?`، فشلت مع ${r.fail} (آخر أرقام الشات: ${esc(r.failed_chats.join(', '))})`:''}. نسخة الأدمن: ${r.admin?'وصلت':'فشلت'}.</div>`}
   catch(e){$('bdout').innerHTML='⚠️ '+esc(e.message)}finally{busy=false;$('bdpw').value=''}}}
 catch(e){$('bdout').innerHTML='⚠️ '+esc(e.message)}finally{busy=false;$('bdpw').value=''}};
const b=document.createElement('button');b.className='tbtn';b.id='bdbtn';b.textContent='📨 صفقات البوت';
b.onclick=()=>{syncList();if(!$('bdsym').value)$('bdsym').value=S.sym;box.style.display=box.style.display==='block'?'none':'block'};
const ib=document.getElementById('indbtn');if(ib&&ib.parentNode)ib.parentNode.insertBefore(b,ib);
})();
