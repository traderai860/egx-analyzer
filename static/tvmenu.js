/* قايمة المؤشرات بشكل TradingView: بحث + مجموعات (متوسطات، اتجاه، مذبذبات، تقلب، حجم، مستويات).
   نفس عناصر القايمة القديمة بتتنقل زي ما هي (بنفس الـ input والـ ⚙️ والإعدادات) — مفيش مؤشر اتشال. */
(function(){
const $=id=>document.getElementById(id);
const MENU=$('ind');if(!MENU)return;

/* الأسماء بشكل TradingView: الاسم الإنجليزي الأول وبعده العربي */
const NAME={
 sma20:'SMA 20 — متوسط بسيط 20',sma50:'SMA 50 — متوسط بسيط 50',ema:'EMA — متوسط أسّي (أكتر من خط)',
 vol:'Volume — الحجم',rsi:'RSI — القوة النسبية + دايفرجنس',
 bb:'Bollinger Bands — بولنجر',macd:'MACD — ماكد',rvol:'RVOL — الحجم النسبي',
 vwap:'VWAP — متوسط مرجّح بالحجم',obv:'OBV — الحجم التراكمي',vp:'Volume Profile — بروفايل الحجم',
 wyk:'Wyckoff range — نطاق وايكوف + قمة/قاع 20 يوم',rs:'Relative Strength — مقارنة بمؤشر EGX30',
 fvg:'📦 FVG — فجوات السعر',gann:'🪐 Gann — الكواكب',pl:'🪐 Planetary levels — مستويات الكواكب',
 as:'🪐 Planetary aspects — فواصل زمنية بالكواكب',
 time:'Time zones — الفواصل الزمنية',tgt:'Entry & targets — الدخول والأهداف',
 headcb:'Top margin — مساحة فوق السعر',freecb:'Free price scale — مقياس سعري حر',
 barbox:'ألوان الأعمدة (شموع وأعمدة الإغلاق)',keys:'⌨️ اختصارات الكيبورد (؟)'
};
const GROUPS=[
 {t:'المتوسطات',e:'Moving averages',k:['sma20','sma50','ema']},
 {t:'الاتجاه',e:'Trend',k:['ichimoku','supertrend','psar','adx','rs']},
 {t:'المذبذبات والزخم',e:'Oscillators',k:['rsi','macd','stoch','stochrsi','cci','wpr','ao']},
 {t:'التقلب',e:'Volatility',k:['bb','keltner','atr']},
 {t:'الحجم',e:'Volume',k:['vol','rvol','obv','vwap','vp','mfi']},
 {t:'المستويات',e:'Levels',k:['pivots','wyk']},
 {t:'أدوات الموقع',e:'Site tools',k:['fvg','gann','pl','as']},
 {t:'الشارت',e:'Chart',k:['time','tgt','headcb','freecb','barbox','keys']}
];

/* ---- نجمع كل عنصر موجود في القايمة قبل ما نعيد ترتيبها ---- */
const nodes={},loose=[];
Array.from(MENU.children).forEach(el=>{
 const inp=el.querySelector&&el.querySelector('input[type=checkbox]');
 let key=null;
 if(inp)key=inp.dataset.i||inp.id;
 else if(el.id==='barbox')key='barbox';
 else if(/اختصارات/.test(el.textContent||''))key='keys';
 if(key)nodes[key]=el;else loose.push(el);
});
function rename(el,txt){
 const tn=Array.from(el.childNodes).find(n=>n.nodeType===3);
 if(tn)tn.nodeValue=' '+txt;
 else{const s=document.createElement('span');s.textContent=' '+txt;el.appendChild(s)}
}
Object.keys(nodes).forEach(k=>{if(NAME[k])rename(nodes[k],NAME[k])});

/* ---- الهيكل الجديد ---- */
const css=document.createElement('style');
css.textContent=`
#ind{min-width:min(330px,92vw);max-width:min(390px,92vw);padding:0;overflow:hidden;display:none}
#ind .twh{display:flex;align-items:center;gap:6px;padding:7px 8px;border-bottom:1px solid var(--line);direction:rtl}
#ind .twh b{font-size:13px;white-space:nowrap}
#ind #twq{flex:1;min-width:0;background:#131722;border:1px solid var(--line);border-radius:6px;padding:5px 8px;font-size:12px;direction:rtl}
#ind #twx{color:#9aa4b2;font-size:13px;padding:2px 6px}
#ind #twx:hover{color:#fff}
#ind .twb{max-height:min(64vh,520px);overflow-y:auto;overscroll-behavior:contain;padding:2px 4px 6px}
#ind .tgh{display:flex;justify-content:space-between;align-items:baseline;gap:6px;padding:7px 8px 3px;cursor:pointer;color:#9aa4b2;font-size:11px;direction:rtl;user-select:none}
#ind .tgh b{color:#d1d4dc;font-size:12px;font-weight:600}
#ind .tgh:hover b{color:#fff}
#ind .twl{padding-bottom:2px}
#ind label{display:flex;gap:7px;align-items:center;padding:5px 9px;font-size:12px;border-radius:5px;line-height:1.35;direction:rtl;text-align:right}
#ind label:hover{background:var(--hov)}
#ind .twb::-webkit-scrollbar{width:7px}#ind .twb::-webkit-scrollbar-thumb{background:#363a45;border-radius:4px}
#ind .twnone{padding:10px;color:#787b86;font-size:12px;text-align:center}
@media(max-width:600px){#ind .twb{max-height:58vh}#ind label{padding:7px 9px}}
`;
document.head.appendChild(css);

MENU.innerHTML='';
const hd=document.createElement('div');hd.className='twh';
hd.innerHTML='<b>📊 المؤشرات</b><input id="twq" placeholder="بحث… (RSI، حجم، سحابة)" autocomplete="off"><button id="twx" title="إغلاق">✕</button>';
MENU.appendChild(hd);
const body=document.createElement('div');body.className='twb';MENU.appendChild(body);

const used={};
GROUPS.forEach(g=>{
 const items=g.k.filter(k=>nodes[k]);
 if(!items.length)return;
 const sec=document.createElement('div');sec.className='tg';
 const head=document.createElement('div');head.className='tgh';
 head.innerHTML='<b>'+g.t+'</b><span>'+g.e+'</span>';
 const box=document.createElement('div');box.className='twl';
 items.forEach(k=>{
  const el=nodes[k];used[k]=1;
  el.classList.add('tw-i');
  el.dataset.tw=((NAME[k]||el.textContent||'')+' '+g.t+' '+g.e).toLowerCase();
  box.appendChild(el)});
 sec.appendChild(head);sec.appendChild(box);body.appendChild(sec);
 head.onclick=()=>{box.style.display=box.style.display==='none'?'':'none'};
});
/* أي عنصر مش في المجموعات (مؤشر جديد بعدين) يتحط في "أخرى" — مفيش حاجة تضيع */
const rest=Object.keys(nodes).filter(k=>!used[k]).map(k=>nodes[k]).concat(loose).filter(Boolean);
if(rest.length){
 const sec=document.createElement('div');sec.className='tg';
 const head=document.createElement('div');head.className='tgh';head.innerHTML='<b>أخرى</b><span>More</span>';
 const box=document.createElement('div');box.className='twl';
 rest.forEach(el=>{el.classList.add('tw-i');el.dataset.tw=(el.textContent||'').toLowerCase();box.appendChild(el)});
 sec.appendChild(head);sec.appendChild(box);body.appendChild(sec);
 head.onclick=()=>{box.style.display=box.style.display==='none'?'':'none'};
}

/* ---- البحث ---- */
const q=$('twq');
q.oninput=()=>{
 const v=q.value.trim().toLowerCase();
 let total=0;
 body.querySelectorAll('.tg').forEach(sec=>{
  let any=0;
  sec.querySelectorAll('.twl > *').forEach(it=>{
   const hit=!v||(it.dataset.tw||it.textContent||'').toLowerCase().indexOf(v)>=0;
   it.style.display=hit?'':'none';if(hit)any++});
  sec.style.display=any?'':'none';
  if(v){const b=sec.querySelector('.twl');if(b)b.style.display=''}
  total+=any});
 const old=body.querySelector('.twnone');if(old)old.remove();
 if(v&&!total){const d=document.createElement('div');d.className='twnone';d.textContent='مفيش مؤشر بالاسم ده';body.appendChild(d)}
};
q.addEventListener('keydown',e=>{e.stopPropagation();if(e.key==='Escape'){MENU.style.display='none'}});
$('twx').onclick=()=>{MENU.style.display='none'};

/* ---- لازم البانل يفضل جوه الشاشة (خصوصًا على الموبايل) ---- */
function clamp(){
 if(MENU.style.display!=='block')return;
 const w=MENU.offsetWidth,vw=document.documentElement.clientWidth||window.innerWidth;
 const l=Math.max(4,Math.min(parseFloat(MENU.style.left)||0,vw-w-6));
 MENU.style.left=l+'px';MENU.style.right='auto';
 MENU.style.top=Math.max(44,Math.min(44,window.innerHeight-MENU.offsetHeight-6))+'px'}
const ib=$('indbtn'),orig=ib&&ib.onclick;
if(ib)ib.onclick=function(e){if(orig)orig.call(this,e);clamp()};
window.addEventListener('resize',clamp);
})();
