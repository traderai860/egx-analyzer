/* Planet Levels: second planetary Gann indicator.
   Each planet's unwrapped ecliptic longitude L(t) is turned into a price level on every bar:
   forward  = unit*(L + A) + k*360*unit
   mirror   = unit*(A - L) + k*360*unit
   There is no anchor point. Lines are drawn for every k whose level is within +/-N cycles of the last close.
   Separate from the anchored indicator in gann.js (only reuses its ephemeris function lon()). Off by default. */
(function(){
if(!window.__gann||!window.__gann.lon)return;
const lon=window.__gann.lon;
/* id, label, body code for lon(), color, geo allowed, helio allowed */
const PL=[['sun','الشمس',9,'#f5d442',1,0],['ear','الأرض',0,'#4fc3f7',0,1],['moon','القمر',10,'#e0e0e0',1,0],['mer','عطارد',1,'#9be37a',1,1],['ven','الزهرة',2,'#d291f0',1,1],
 ['mar','المريخ',3,'#f0524f',1,1],['jup','المشتري',4,'#ffa133',1,1],['sat','زحل',5,'#58b8f5',1,1],['ura','أورانوس',6,'#26b5a0',1,1],['nep','نبتون',7,'#7a7cf0',1,1],['plu','بلوتو',8,'#f08a7a',1,1]];
const ASP=[['☌',0,'اقتران'],['⚹',60,'سدس'],['□',90,'تربيع'],['△',120,'تثليث'],['☍',180,'مقابلة']];
const defCfg={sel:{sat:[1,0,0,0,0]},fwd:true,mir:false,geo:true,helio:false,cyc:1,unit:0,lw:1,ls:'solid',labels:true,fut:10};
const cfg=Object.assign({},defCfg,LS('egx_pl',{}));cfg.sel=cfg.sel||{};
const save=()=>SV('egx_pl',cfg);
const on=()=>!!S.tgl.pl&&!!S.tgl.astro;
const autoUnit=p=>Math.pow(10,Math.round(Math.log10(Math.max(p,1e-9)))-3);
const unitOf=p=>cfg.unit>0?cfg.unit:autoUnit(p);
/* ---- longitude series (unwrapped), cached per symbol / timeframe / bars ---- */
let cache={key:'',T:null,L:{}};
function times(){const n=S.bars.length,T=[];for(let i=0;i<n;i++)T.push(S.bars[i].time);
 const st=n>1?S.bars[n-1].time-S.bars[n-2].time:86400;for(let j=1;j<=cfg.fut;j++)T.push(S.bars[n-1].time+j*st);return T}
function series(id,body,geo){
 const key=[S.sym,S.tf,S.bars.length,S.bars.length?S.bars[S.bars.length-1].time:0,cfg.fut].join('|');
 if(cache.key!==key)cache={key,T:times(),L:{}};
 const ck=id+(geo?'g':'h');if(cache.L[ck])return cache.L[ck];
 const T=cache.T,out=new Float64Array(T.length);let prev=0,cum=0;
 for(let i=0;i<T.length;i++){const l=lon(T[i],body,geo);if(i===0){cum=l}else{let d=l-prev;d=((d+540)%360+360)%360-180;cum+=d}prev=l;out[i]=cum}
 return cache.L[ck]=out}
/* ---- build the list of lines (each = one planet/aspect/mode/frame, with its k copies) ---- */
function lines(){
 if(!S.bars.length)return null;
 const price=S.bars[S.bars.length-1].close,u=unitOf(price),C=360*u,out=[];
 const frames=[];if(cfg.geo)frames.push(true);if(cfg.helio)frames.push(false);
 const modes=[];if(cfg.fwd)modes.push(1);if(cfg.mir)modes.push(-1);
 for(const[id,nm,body,col,g,h]of PL){const sel=cfg.sel[id];if(!sel||!sel.some(Boolean))continue;
  for(const geo of frames){if(geo&&!g)continue;if(!geo&&!h)continue;
   const L=series(id,body,geo),last=S.bars.length-1;
   for(let a=0;a<5;a++){if(!sel[a])continue;
    for(const m of modes){
     const A=ASP[a][1],base=i=>u*(A+m*L[i]);
     const b0=base(last),kmin=Math.ceil((price-cfg.cyc*C-b0)/C),kmax=Math.floor((price+cfg.cyc*C-b0)/C);
     for(let k=kmin;k<=kmax;k++)out.push({id,nm,col,geo,m,a,A,k,f:i=>base(i)+k*C,sym:ASP[a][0]})}}}}
 return{lines:out,u,C,price}}
const labelOf=l=>S.sym+' '+l.nm+' '+l.A+'°'+(l.m<0?' R':'')+(l.geo?'':' H');
/* ---- drawing ---- */
function draw(c){
 if(!on()||!S.bars.length)return;
 const R=lines();if(!R||!R.lines.length)return;
 const W=paneW(),H=paneH(),vr=ts().getVisibleLogicalRange();if(!vr)return;
 const T=cache.T,n=T.length,la=Math.round(vr.from),lb=Math.max(la+1,Math.round(vr.to)),xa=ts().logicalToCoordinate(la),xb=ts().logicalToCoordinate(lb);
 if(xa==null||xb==null)return;const kx=(xb-xa)/(lb-la),gx=i=>xa+(i-la)*kx;
 const i0=Math.max(0,la-1),i1=Math.min(n-1,lb+1);
 c.save();c.beginPath();c.rect(0,0,W,H);c.clip();
 const dash=cfg.ls==='dashed'?[8,5]:cfg.ls==='dotted'?[2,4]:[];
 const labs=[];
 for(const ln of R.lines){
  c.strokeStyle=ln.col;c.lineWidth=cfg.lw+(ln.A===0?1:0);c.setLineDash(dash);c.globalAlpha=ln.m<0?.8:1;c.beginPath();let pen=false;
  for(let i=i0;i<=i1;i++){const x=gx(i),y=Y(ln.f(i));if(x==null||y==null||!isFinite(y)){pen=false;continue}if(!pen){c.moveTo(x,y);pen=true}else c.lineTo(x,y)}
  c.stroke();c.globalAlpha=1;c.setLineDash([]);
  if(cfg.labels){const y=Y(ln.f(n-1));if(y!=null&&isFinite(y)&&y>-5&&y<H+5)labs.push({y,ln,v:ln.f(n-1)})}}
 /* axis labels at the right edge, nudged apart so they do not overlap */
 if(cfg.labels){labs.sort((p,q)=>p.y-q.y);let prev=-99;for(const l of labs){l.yy=Math.max(l.y,prev+13);prev=l.yy}
  c.font='11px system-ui';c.textBaseline='middle';
  for(const l of labs){const txt=labelOf(l.ln)+'  '+l.v.toFixed(l.v<10?4:2),w=c.measureText(txt).width+10,x=W-w-2;
   c.fillStyle=l.ln.col;c.fillRect(x,l.yy-7,w,14);c.fillStyle='#10131a';c.textAlign='left';c.fillText(txt,x+5,l.yy+0.5)}
  c.textBaseline='alphabetic'}
 c.restore()}
const prevRender=render;
render=function(){prevRender();draw(ctx)};
/* ---- UI ---- */
const css=document.createElement('style');css.textContent=`#plpanel{position:absolute;left:62px;top:30px;z-index:7;width:300px;background:#1e222dee;border:1px solid var(--line);border-radius:8px;padding:8px;display:none;direction:rtl;font-size:12px;max-height:calc(100% - 60px);overflow:auto}
#plpanel .hd{display:flex;justify-content:space-between;align-items:center;margin-bottom:4px;font-weight:700}
#plpanel button.pb{background:#2a2e39;padding:4px 8px;margin:2px 2px 2px 0;border-radius:6px}#plpanel button.pb.on{background:#2962ff}
#plpanel table{border-collapse:collapse;direction:ltr;width:100%}#plpanel td,#plpanel th{padding:1px 2px;text-align:center}#plpanel td.nm{text-align:left;white-space:nowrap}
#plpanel button.ch{width:30px;height:22px;padding:0;background:#2a2e39;border-radius:5px;font-size:13px}#plpanel button.ch.on{background:#f5a623;color:#10131a}
#plpanel input[type=number]{width:80px;background:var(--panel);border:1px solid var(--line);border-radius:4px;padding:2px 4px}
#plpanel .sec{margin:6px 0 2px;color:#9aa4b2}`;document.head.appendChild(css);
const box=document.createElement('div');box.id='plpanel';
box.innerHTML=`<div class="hd"><span>🪐 مستويات الكواكب</span><button class="pb" id="plmin">—</button><button class="pb" id="plclose" title="إغلاق">✕</button></div><div id="plbody">
<div class="disc" id="plsum"></div><div id="plnote" style="color:#f5a623;margin:2px 0"></div>
<table id="pltbl"></table>
<div style="margin:4px 0"><button class="pb" id="plall">الكل</button><button class="pb" id="plclr">مسح</button><button class="pb" id="pldef">زحل ☌ فقط</button></div>
<div class="sec">الاتجاه</div><div><button class="pb" id="plfwd">طبيعي (+)</button><button class="pb" id="plmir">معكوس (R)</button></div>
<div class="sec">المنظور</div><div><button class="pb" id="plgeo">من الأرض (Geo)</button><button class="pb" id="plhel">من الشمس (Helio)</button></div>
<div class="sec">عدد الدورات فوق وتحت السعر</div><div id="plcyc"></div>
<div class="sec">وحدة السعر لكل درجة</div><div id="plunits"></div>
<div style="margin:4px 0"><input type="number" id="plcu" step="any" min="0" placeholder="وحدة مخصصة"> <span id="plun" class="disc"></span></div>
<div class="sec">الشكل</div><div><select id="plls"><option value="solid">متصل</option><option value="dashed">شرطات</option><option value="dotted">نقط</option></select>
 <select id="pllw"><option value="1">1px</option><option value="2">2px</option><option value="3">3px</option><option value="4">4px</option></select>
 <label><input type="checkbox" id="pllab"> أسماء الخطوط</label></div>
<div class="disc" style="margin-top:6px">كل كوكب: خط السعر = الوحدة × (درجة الكوكب + زاوية الجانب)، ومعاه نسخ كل 360×الوحدة. بدون نقطة ارتكاز. معلومات للاطلاع مش توصية.</div></div>`;
let _closed=true,_userOpen=false;
$('chartwrap').appendChild(box);
const tbl=$('pltbl');
function isOn(id,a){return !!(cfg.sel[id]&&cfg.sel[id][a])}
function setSel(id,a,v){const s=cfg.sel[id]=cfg.sel[id]||[0,0,0,0,0];s[a]=v?1:0}
function build(){
 let h='<tr><th></th>'+ASP.map((x,a)=>`<th><button class="ch" data-col="${a}" title="${x[2]}">${x[0]}</button></th>`).join('')+'<th></th></tr>';
 for(const[id,nm,b,col,g,hh]of PL)h+=`<tr><td class="nm" style="color:${col}">${nm}${g&&hh?'':(hh?' (H)':' (G)')}</td>`+ASP.map((x,a)=>`<td><button class="ch${isOn(id,a)?' on':''}" data-id="${id}" data-a="${a}" title="${x[2]} ${x[1]}°">${x[0]}</button></td>`).join('')+`<td><button class="ch" data-row="${id}" title="كل الجوانب">★</button></td></tr>`;
 tbl.innerHTML=h}
function sync(){
 box.style.display=(on()&&!_closed&&_userOpen)?'block':'none';build();
 const rows=PL.filter(p=>cfg.sel[p[0]]&&cfg.sel[p[0]].some(Boolean)),cnt=rows.reduce((s,p)=>s+cfg.sel[p[0]].filter(Boolean).length,0);
 $('plsum').textContent=cnt?`${rows.length} كوكب × ${cnt} خط جانب`:'مفيش خطوط مختارة';
 {const nt=[];for(const[id,nm,b,col,g,hh]of PL){if(!(cfg.sel[id]&&cfg.sel[id].some(Boolean)))continue;if(!hh&&!cfg.geo)nt.push(nm+' بيترسم في Geo بس: فعّل Geo');if(!g&&!cfg.helio)nt.push(nm+' بيترسم في Helio بس: فعّل Helio')}$('plnote').textContent=nt.join(' | ')}
 $('plfwd').classList.toggle('on',cfg.fwd);$('plmir').classList.toggle('on',cfg.mir);$('plgeo').classList.toggle('on',cfg.geo);$('plhel').classList.toggle('on',cfg.helio);
 $('plcyc').innerHTML=[1,2,3,4,5].map(n=>`<button class="pb${cfg.cyc===n?' on':''}" data-cyc="${n}">${n}</button>`).join('');
 $('plunits').innerHTML=`<button class="pb${!cfg.unit?' on':''}" data-u="0">تلقائي</button>`+[0.001,0.01,0.1,1,10,100].map(v=>`<button class="pb${cfg.unit===v?' on':''}" data-u="${v}">${v}</button>`).join('');
 const px=S.bars.length?S.bars[S.bars.length-1].close:null;
 $('plcu').value=cfg.unit&&![0.001,0.01,0.1,1,10,100].includes(cfg.unit)?cfg.unit:'';
 $('plun').textContent=px?`الوحدة الفعلية ${+unitOf(px).toPrecision(3)} / درجة (دورة = ${+(360*unitOf(px)).toPrecision(4)})`:'';
 $('plls').value=cfg.ls;$('pllw').value=String(cfg.lw);$('pllab').checked=cfg.labels;
 dirty=true}
const chg=()=>{save();cache.key='';sync()};
box.addEventListener('click',e=>{const t=e.target.closest('button');if(!t)return;
 if(t.dataset.id){setSel(t.dataset.id,+t.dataset.a,!isOn(t.dataset.id,+t.dataset.a));return chg()}
 if(t.dataset.row){const all=ASP.every((x,a)=>isOn(t.dataset.row,a));ASP.forEach((x,a)=>setSel(t.dataset.row,a,!all));return chg()}
 if(t.dataset.col!=null){const a=+t.dataset.col,all=PL.every(p=>isOn(p[0],a));PL.forEach(p=>setSel(p[0],a,!all));return chg()}
 if(t.dataset.cyc){cfg.cyc=+t.dataset.cyc;return chg()}
 if(t.dataset.u!=null){cfg.unit=+t.dataset.u;return chg()}
 if(t.id==='plall'){PL.forEach(p=>ASP.forEach((x,a)=>setSel(p[0],a,1)));return chg()}
 if(t.id==='plclr'){cfg.sel={};return chg()}
 if(t.id==='pldef'){cfg.sel={sat:[1,0,0,0,0]};return chg()}
 if(t.id==='plfwd'){cfg.fwd=!cfg.fwd;if(!cfg.fwd&&!cfg.mir)cfg.mir=true;return chg()}
 if(t.id==='plmir'){cfg.mir=!cfg.mir;if(!cfg.fwd&&!cfg.mir)cfg.fwd=true;return chg()}
 if(t.id==='plgeo'){cfg.geo=!cfg.geo;if(!cfg.geo&&!cfg.helio)cfg.helio=true;return chg()}
 if(t.id==='plhel'){cfg.helio=!cfg.helio;if(!cfg.geo&&!cfg.helio)cfg.geo=true;return chg()}
 if(t.id==='plmin'){const b=$('plbody');b.style.display=b.style.display==='none'?'block':'none'}
 if(t.id==='plclose'){_closed=true;sync();return}});
$('plcu').onchange=e=>{cfg.unit=Math.max(0,+e.target.value||0);chg()};
$('plls').onchange=e=>{cfg.ls=e.target.value;chg()};$('pllw').onchange=e=>{cfg.lw=+e.target.value;chg()};$('pllab').onchange=e=>{cfg.labels=e.target.checked;chg()};
const lab=document.createElement('label');lab.innerHTML='<input type="checkbox" data-i="pl"> 🪐 مستويات الكواكب (جديد)';$('ind').appendChild(lab);
const inp=lab.querySelector('input');inp.checked=on();
inp.onchange=()=>{S.tgl.pl=inp.checked;if(inp.checked){S.tgl.astro=true;_closed=false;_userOpen=true;try{window.__astroBtn&&window.__astroBtn()}catch(e){}}SV('egx_tgl',S.tgl);sync()};
let lastSym=null;setInterval(()=>{const k=S.sym+'|'+S.tf;if(k!==lastSym){lastSym=k;sync()}},400);
sync();
window.__pl={cfg,lines:()=>{const R=lines();if(!R)return null;const n=cache.T.length-1-cfg.fut;return{unit:R.u,cycle:R.C,price:R.price,lines:R.lines.map(l=>({label:labelOf(l),k:l.k,level:+l.f(n).toFixed(3)}))}},series};
})();
