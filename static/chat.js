/* AI chat that sees the chart state */
(function(){
const css=document.createElement('style');css.textContent=`#p-ch{display:none;flex-direction:column}#p-ch.on{display:flex}
#chlog{flex:1;overflow-y:auto;padding:10px;direction:rtl}
.cm{margin:6px 0;padding:8px 10px;border-radius:10px;line-height:1.7;white-space:pre-wrap;word-break:break-word;font-size:13px}
.cm.u{background:#1b2a4d;margin-left:30px}.cm.a{background:var(--panel);margin-right:10px}.cm small{display:block;color:var(--dim);margin-top:4px;font-size:10px}
#chform{display:flex;gap:6px;padding:8px;border-top:1px solid var(--line);direction:rtl}
#chin{flex:1;background:var(--panel);border:1px solid var(--line);border-radius:8px;padding:8px;resize:none;height:44px;direction:rtl}
#chsend{background:#2962ff;color:#fff;padding:0 14px;border-radius:8px}
#chq{display:flex;flex-wrap:wrap;gap:4px;padding:6px 8px;direction:rtl}#chq button{background:#2a2e39;padding:4px 8px;font-size:12px}`;document.head.appendChild(css);
const tabs=document.getElementById('tabs');
const tb=document.createElement('button');tb.dataset.p='ch';tb.textContent='💬 شات AI';tabs.appendChild(tb);
const pane=document.createElement('div');pane.className='pane';pane.id='p-ch';
pane.innerHTML=`<div id="chq"></div><div id="chlog"></div><form id="chform"><textarea id="chin" placeholder="اسأل عن السهم والمؤشرات..."></textarea><button id="chsend" type="submit">إرسال</button></form>`;
document.getElementById('right').appendChild(pane);
tb.onclick=()=>{document.querySelectorAll('#tabs button').forEach(x=>x.classList.toggle('on',x===tb));document.querySelectorAll('.pane').forEach(p=>p.classList.toggle('on',p===pane))};
// tab handler of the existing tabs must also hide the chat pane
document.querySelectorAll('#tabs button').forEach(b=>{if(b!==tb)b.addEventListener('click',()=>{pane.classList.remove('on')})});
const log=document.getElementById('chlog'),inp=document.getElementById('chin');
const hist=[];
const esc=t=>t.replace(/[&<>]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;'}[c]));
const md=t=>esc(t).replace(/\*\*(.+?)\*\*/g,'<b>$1</b>');
function add(role,text,meta){const d=document.createElement('div');d.className='cm '+(role==='user'?'u':'a');d.innerHTML=md(text)+(meta?`<small>${meta}</small>`:'');log.appendChild(d);log.scrollTop=log.scrollHeight;return d}
const r2=x=>x==null?null:+(+x).toFixed(3);
function context(){
 const b=S.bars,n=b.length,closes=b.map(x=>x.close);
 const iso=t=>new Date(t*1000).toISOString().slice(0,16);
 const lastv=a=>{const v=a[a.length-1];return v==null?null:r2(v)};
 const s20=sma(closes,20),s50=sma(closes,50),e20=ema(closes,20),rs=rsi14(closes);
 const win=b.slice(-120);
 const ctx={symbol:S.sym,name:(S.stocks.find(x=>x.symbol===S.sym)||{}).name||'',timeframe:TFL[S.tf],bars_loaded:n,
  note_data:'بيانات TradingView متأخرة حوالي 15 دقيقة',
  last_close:n?r2(closes[n-1]):null,
  range_120_bars:n?{high:Math.max(...win.map(x=>x.high)),low:Math.min(...win.map(x=>x.low))}:null,
  last_40_bars:b.slice(-40).map(x=>[iso(x.time),r2(x.open),r2(x.high),r2(x.low),r2(x.close),Math.round(x.value||0)]),
  last_40_bars_format:'[time,open,high,low,close,volume]',
  indicators:{sma20:lastv(s20),sma50:lastv(s50),ema20:lastv(e20),rsi14:lastv(rs),rsi14_last5:rs.slice(-5).map(r2),
   sma20_10bars_ago:r2(s20[n-11]),avg_volume_20:n?Math.round(b.slice(-20).reduce((a,x)=>a+(x.value||0),0)/Math.min(20,n)):null},
  chart_toggles:S.tgl,system_recommendation:S.rec||null,time_analysis:S.time||null,
  user_drawings:(D.list||[]).filter(d=>!d.temp).map(d=>({type:d.type,points:d.pts.map(p=>({time:iso(p.t),price:r2(p.p)}))})).slice(0,30),
  gann:(window.__gann&&window.__gann.state())||null};
 return ctx}
const Q=['حلل السهم ده بالمؤشرات','فين الدعم والمقاومة؟','خطوط Gann الكواكب بتقول إيه؟','سيناريو الدخول والوقف'];
const q=document.getElementById('chq');Q.forEach(t=>{const b=document.createElement('button');b.type='button';b.textContent=t;b.onclick=()=>{inp.value=t;send()};q.appendChild(b)});
let busy=false;
async function send(){const text=inp.value.trim();if(!text||busy)return;busy=true;inp.value='';
 hist.push({role:'user',content:text});add('user',text);const w=add('a','...بحلل');
 try{const r=await fetch('/api/chat',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({messages:hist,context:context()})});
  const j=await r.json();if(!r.ok)throw new Error(j.detail||r.status);
  hist.push({role:'assistant',content:j.text});w.innerHTML=md(j.text)+`<small>النموذج: ${esc(j.model)}</small>`}
 catch(e){hist.pop();w.textContent='⚠️ '+e.message}
 busy=false;log.scrollTop=log.scrollHeight}
document.getElementById('chform').onsubmit=e=>{e.preventDefault();send()};
inp.addEventListener('keydown',e=>{if(e.key==='Enter'&&!e.shiftKey){e.preventDefault();send()}});
add('a','أهلاً. أنا شايف الشارت الحالي والمؤشرات (SMA/EMA/RSI) ومؤشر Gann ونقطة الارتكاز اللي حددتها. اسألني.');
})();
