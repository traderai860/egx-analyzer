/* Planetary Gann overlay (port of "Planetary Gann EGX V7"), anchored to a user-picked swing point */
(function(){
const R2D=180/Math.PI,D2R=Math.PI/180;
/* JPL approximate elements (a,da,e,de,I,dI,L,dL,peri,dperi,node,dnode) */
const EL={
 0:[1.00000261,0.00000562,0.01671123,-0.00004392,-0.00001531,-0.01294668,100.46457166,35999.37244981,102.93768193,0.32327364,0,0],
 1:[0.38709927,0.00000037,0.20563593,0.00001906,7.00497902,-0.00594749,252.25032350,149472.67411175,77.45779628,0.16047689,48.33076593,-0.12534081],
 2:[0.72333566,0.00000390,0.00677672,-0.00004107,3.39467605,-0.00078890,181.97909950,58517.81538729,131.60246718,0.00268329,76.67984255,-0.27769418],
 3:[1.52371034,0.00001847,0.09339410,0.00007882,1.84969142,-0.00813131,-4.55343205,19140.30268499,-23.94362959,0.44441088,49.55953891,-0.29257343],
 4:[5.20288700,-0.00011607,0.04838624,-0.00013253,1.30439695,-0.00183714,34.39644051,3034.74612775,14.72847983,0.21252668,100.47390909,0.20469106],
 5:[9.53667594,-0.00125060,0.05386179,-0.00050991,2.48599187,0.00193609,49.95424423,1222.49362201,92.59887831,-0.41897216,113.66242448,-0.28867794],
 6:[19.18916464,-0.00196176,0.04725744,-0.00004397,0.77263783,-0.00242939,313.23810451,428.48202785,170.95427630,0.40805281,74.01692503,0.04240589],
 7:[30.06992276,0.00026291,0.00859048,0.00005105,1.77004347,0.00035372,-55.12002969,218.45945325,44.96476227,-0.32241464,131.78422574,-0.00508664],
 8:[39.48168677,0,0.24880766,0,17.14175,0,238.92881,145.19655477,224.06676,0,110.30347,0]};
function Tof(t){return (2440587.5+t/86400-2451545.0)/36525}
function planetXY(t,b){const e=EL[b],T=Tof(t);
 const a=e[0]+e[1]*T,ec=e[2]+e[3]*T,inc=(e[4]+e[5]*T)*D2R,L=e[6]+e[7]*T,peri=e[8]+e[9]*T,node=e[10]+e[11]*T,om=(peri-node)*D2R,nd=node*D2R;
 let M=(L-peri)%360;M=((M+540)%360+360)%360-180;
 const eD=ec*R2D;let E=M+eD*Math.sin(M*D2R);
 for(let k=0;k<12;k++){const Er=E*D2R;E+=(M-E+eD*Math.sin(Er))/(1-ec*Math.cos(Er))}
 const Er=E*D2R,xp=a*(Math.cos(Er)-ec),yp=a*Math.sqrt(1-ec*ec)*Math.sin(Er);
 const co=Math.cos(om),so=Math.sin(om),cn=Math.cos(nd),sn=Math.sin(nd),ci=Math.cos(inc);
 return[(co*cn-so*sn*ci)*xp+(-so*cn-co*sn*ci)*yp,(co*sn+so*cn*ci)*xp+(-so*sn+co*cn*ci)*yp]}
function moonLonLat(t){const T=Tof(t),T2=T*T,T3=T2*T,T4=T3*T,s=x=>Math.sin(x*D2R);
 const Lp=218.3164477+481267.88123421*T-0.0015786*T2+T3/538841-T4/65194000;
 const D=297.8501921+445267.1114034*T-0.0018819*T2+T3/545868-T4/113065000;
 const M=357.5291092+35999.0502909*T-0.0001536*T2+T3/24490000;
 const Mp=134.9633964+477198.8675055*T+0.0087414*T2+T3/69699-T4/14712000;
 const F=93.272095+483202.0175233*T-0.0034029*T2-T3/3526000+T4/863310000;
 const E=1-0.002516*T-0.0000074*T2,A1=119.75+131.849*T,A2=53.09+479264.29*T;
 let sl=6288774*s(Mp)+1274027*s(2*D-Mp)+658314*s(2*D)+213618*s(2*Mp)-185116*E*s(M)-114332*s(2*F)+58793*s(2*D-2*Mp)+57066*E*s(2*D-M-Mp)+53322*s(2*D+Mp)+45758*E*s(2*D-M)-40923*E*s(M-Mp)-34720*s(D)-30383*E*s(M+Mp)+15327*s(2*D-2*F)-12528*s(Mp+2*F)+10980*s(Mp-2*F)+10675*s(4*D-Mp)+10034*s(3*Mp)+8548*s(4*D-2*Mp)-7888*E*s(2*D+M-Mp)-6766*E*s(2*D+M)-5163*s(D-Mp)+4987*E*s(D+M)+4036*E*s(2*D-M+Mp);
 sl+=3958*s(A1)+1962*s(Lp-F)+318*s(A2);
 const sb=5128122*s(F)+280602*s(Mp+F)+277693*s(Mp-F)+173237*s(2*D-F)+55413*s(2*D+F-Mp)+46271*s(2*D-F-Mp)+32573*s(2*D+F)+17198*s(2*Mp+F)+9266*s(2*D+Mp-F)+8822*s(2*Mp-F)+8216*E*s(2*D-M-F)+4324*s(2*D-F-2*Mp);
 return[((Lp+sl/1e6)%360+360)%360,sb/1e6]}
const ang=(x,y)=>((Math.atan2(y,x)*R2D)%360+360)%360;
/* tropical longitude of date. Planet elements are J2000 ecliptic, so add general precession (the Moon series is already of date). */
function lon(t,body,geo){const T=Tof(t),prec=1.3969713*T,[ex,ey]=planetXY(t,0);let x,y,isMoon=false;
 if(body===9){x=-ex;y=-ey}
 else if(body===10){const[ml,mb]=moonLonLat(t),d=384400/149597870.7;const mx=d*Math.cos(mb*D2R)*Math.cos(ml*D2R),my=d*Math.cos(mb*D2R)*Math.sin(ml*D2R);
  isMoon=true;if(geo){x=mx;y=my}else{x=ex+mx;y=ey+my}}
 else{const[px,py]=planetXY(t,body);if(geo){x=px-ex;y=py-ey}else{x=px;y=py}}
 const a=ang(x,y);return isMoon&&geo?a:(a+prec)%360}
const BODIES=[['mer','عطارد',1,'#c0c0c0'],['ven','الزهرة',2,'#ff00ff'],['sun','الشمس',9,'#ffeb3b'],['moon','القمر',10,'#ffffff'],['mar','المريخ',3,'#f44336'],['jup','المشتري',4,'#ff9800'],['sat','زحل',5,'#00bcd4'],['ura','أورانوس',6,'#009688'],['nep','نبتون',7,'#2962ff'],['plu','بلوتو',8,'#9c27b0']];
const defCfg={on:{mer:1,ven:1,sun:1,moon:0,mar:1,jup:1,sat:1,ura:0,nep:0,plu:0},geo:true,helio:false,unit:0,days:60,fut:true,panel:true,labels:true,wrap:false,zone:false,zd:3,cross:false};
const cfg=Object.assign({},defCfg,LS('egx_gann',{}));cfg.wrap=false;cfg.on=Object.assign({},defCfg.on,cfg.on);
const save=()=>SV('egx_gann',cfg);
const akey=()=>'egx_gann_a_'+S.sym;
let anchor=null,picking=false,cache=null;
const nice=v=>{const e=Math.pow(10,Math.floor(Math.log10(v))),m=v/e;return(m<1.5?1:m<3.5?2:m<7.5?5:10)*e};
const autoUnit=p=>nice(Math.max(p,1e-6)/1000);
const unit=()=>cfg.unit>0?cfg.unit:autoUnit(anchor.p);
function loadAnchor(){anchor=LS(akey(),null);cache=null}
function lastBarT(){return S.bars.length?S.bars[S.bars.length-1].time:0}
function build(){
 const t0=anchor.t,tl=lastBarT(),t1=tl+cfg.days*86400,first=S.bars.length?S.bars[0].time:t0;
 const lo=Math.min(first,t0),span=(t1-lo)/86400,step=span>1500?86400:span>60?21600:3600;
 const key=[S.sym,t0,anchor.p,tl,cfg.days,cfg.geo,cfg.helio,cfg.unit,cfg.wrap,JSON.stringify(cfg.on),step,first].join('|');
 if(cache&&cache.key===key)return cache;
 const kmin=-Math.ceil((t0-lo)/step),kmax=Math.ceil((t1-t0)/step),u=unit(),tracks=[];
 for(const[id,nm,b,col]of BODIES){if(!cfg.on[id])continue;
  for(const geo of[true,false]){if(geo&&!cfg.geo)continue;if(!geo&&(!cfg.helio||b===9))continue;
   const l0=lon(t0,b,geo),n=kmax-kmin+1,P=new Float64Array(n),dir=anchor.kind==='H'?-1:1;
   if(cfg.wrap){for(let k=kmin;k<=kmax;k++){const l=lon(t0+k*step,b,geo);P[k-kmin]=anchor.p+u*(((l-l0+540)%360+360)%360-180)}}
   else{let cum=0,prev=l0;P[-kmin]=anchor.p;
   for(let k=1;k<=kmax;k++){const l=lon(t0+k*step,b,geo);let d=l-prev;d=((d+540)%360+360)%360-180;cum+=d;prev=l;P[k-kmin]=anchor.p+dir*u*cum}
   cum=0;prev=l0;
   for(let k=-1;k>=kmin;k--){const l=lon(t0+k*step,b,geo);let d=l-prev;d=((d+540)%360+360)%360-180;cum+=d;prev=l;P[k-kmin]=anchor.p+dir*u*cum}}
   tracks.push({id,nm,col:(cfg.cols&&cfg.cols[id])||col,geo,P,kmin,kmax,lonNow:lon(tl,b,geo)})}}
 cache={key,t0,step,u,tracks,tl};return cache}
let XL=null;const gX=t=>XL?XL.xa+(t2l(t)-XL.la)*XL.k:null;
function drawGann(c){
 if(!S.tgl.gann||!S.bars.length||!anchor)return;
 const G=build(),W=paneW(),H=paneH(),vr=ts().getVisibleLogicalRange();if(!vr)return;
 const ta=l2t(vr.from),tb=l2t(vr.to);
 {const la=Math.round(vr.from),lb=Math.max(la+1,Math.round(vr.to)),xa=ts().logicalToCoordinate(la),xb=ts().logicalToCoordinate(lb);XL=(xa==null||xb==null)?null:{la,xa,k:(xb-xa)/(lb-la)}}
 if(!XL)return;
 c.save();c.beginPath();c.rect(0,0,W,H);c.clip();
 const ax=gX(anchor.t),ay=Y(anchor.p);
 c.setLineDash([2,4]);c.strokeStyle='rgba(255,255,255,.35)';c.lineWidth=1;if(ay!=null){c.beginPath();c.moveTo(0,ay);c.lineTo(W,ay);c.stroke()}
 c.setLineDash([]);
 for(const tr of G.tracks){
  const i0=Math.max(tr.kmin,Math.floor((ta-G.t0)/G.step)-1),i1=Math.min(tr.kmax,Math.ceil((tb-G.t0)/G.step)+1);
  c.strokeStyle=tr.col;c.globalAlpha=(cfg.op==null?1:cfg.op)*(tr.geo?1:.55);c.lineWidth=(cfg.lw||1)*(tr.geo?1.6:1.4);c.beginPath();let pen=false;
  const tl=G.tl;let futStart=false;
  let px=null,py=null;
  for(let k=i0;k<=i1;k++){const t=G.t0+k*G.step,x=gX(t),y=Y(tr.P[k-tr.kmin]);if(x==null||y==null||!isFinite(y)||Math.abs(y)>1e6){pen=false;px=null;continue}
   if(cfg.wrap&&k>i0&&Math.abs(tr.P[k-tr.kmin]-tr.P[k-1-tr.kmin])>180*G.u){pen=false;px=null}
   if(!pen){c.moveTo(x,y);pen=true;px=x;py=y}else{const mx=(px+x)/2,my=(py+y)/2;c.quadraticCurveTo(px,py,mx,my);px=x;py=y}}
  if(pen&&px!=null)c.lineTo(px,py);
  c.stroke();
  /* future part dashed overlay marker: thicker dots at end */
  if(cfg.labels&&cfg.fut){const k=Math.min(tr.kmax,Math.round((G.tl+cfg.days*86400-G.t0)/G.step));const x=gX(G.t0+k*G.step),y=Y(tr.P[k-tr.kmin]);
   if(x!=null&&y!=null){c.globalAlpha=1;c.font='11px system-ui';const txt=tr.nm+(tr.geo?'':' (H) ')+' '+tr.P[k-tr.kmin].toFixed(2);c.fillStyle=tr.col;const w=c.measureText(txt).width;c.fillText(txt,Math.min(x+4,W-w-2),y-3)}}
  c.globalAlpha=1}
 if(cfg.zone||cfg.cross){const kk=G.tracks.length?G.tracks[0]:null;
  if(kk){const i0=Math.max(kk.kmin,Math.floor((ta-G.t0)/G.step)-1),i1=Math.min(kk.kmax,Math.ceil((tb-G.t0)/G.step)+1);
   if(cfg.zone){const hw=Math.max(0,cfg.zd||0)*G.u;
    for(const tr of G.tracks){const up=[],dn=[];
     for(let k=i0;k<=i1;k++){const x=gX(G.t0+k*G.step),v=tr.P[k-tr.kmin],y1=Y(v+hw),y2=Y(v-hw);if(x==null||y1==null||y2==null||!isFinite(y1)||!isFinite(y2)||Math.abs(v)>1e6)continue;up.push([x,y1]);dn.push([x,y2])}
     if(up.length>1){c.globalAlpha=.16*(cfg.op==null?1:cfg.op)*(tr.geo?1:.6);c.fillStyle=tr.col;c.beginPath();up.forEach((p,i)=>i?c.lineTo(p[0],p[1]):c.moveTo(p[0],p[1]));for(let i=dn.length-1;i>=0;i--)c.lineTo(dn[i][0],dn[i][1]);c.closePath();c.fill();c.globalAlpha=1}}}
   if(cfg.cross){let n=0;c.lineWidth=1.5;c.strokeStyle='#fff';
    for(let a=0;a<G.tracks.length&&n<80;a++)for(let b=a+1;b<G.tracks.length&&n<80;b++){const A=G.tracks[a],B=G.tracks[b];
     for(let k=i0+1;k<=i1;k++){const d0=A.P[k-1-A.kmin]-B.P[k-1-B.kmin],d1=A.P[k-A.kmin]-B.P[k-B.kmin];
      if(d0===0||d0*d1>=0&&d1!==0)continue;if(!isFinite(d0)||!isFinite(d1))continue;const f=d0/(d0-d1),t=G.t0+(k-1+f)*G.step,v=A.P[k-1-A.kmin]+(A.P[k-A.kmin]-A.P[k-1-A.kmin])*f,x=gX(t),y=Y(v);
      if(x==null||y==null||x<0||x>W||y<0||y>H)continue;c.fillStyle=A.col;c.beginPath();c.arc(x,y,4,0,7);c.fill();c.strokeStyle='#fff';c.stroke();n++}}}}}
 /* separator for "now" */
 const nx=gX(G.tl);if(nx!=null){c.strokeStyle='rgba(255,255,255,.25)';c.setLineDash([4,4]);c.beginPath();c.moveTo(nx,0);c.lineTo(nx,H);c.stroke();c.setLineDash([])}
 if(ax!=null&&ay!=null){c.fillStyle='#fff';c.strokeStyle='#2962ff';c.lineWidth=2;c.beginPath();c.arc(ax,ay,5,0,7);c.fill();c.stroke();c.fillStyle='#fff';c.font='12px system-ui';c.fillText('⚓ '+anchor.p.toFixed(2)+(anchor.kind==='H'?' قمة':' قاع'),Math.min(Math.max(ax+8,2),W-110),ay+(anchor.kind==='H'?-10:18))}
 c.restore();updPanel(G)}
function updPanel(G){const el=$('gpanelTbl');if(!el)return;
 if(!cfg.panel||!anchor){el.innerHTML='';return}
 const rows={};for(const tr of G.tracks){const k=Math.round((G.tl-G.t0)/G.step);const v=tr.P[Math.max(0,Math.min(tr.P.length-1,k-tr.kmin))];(rows[tr.id]=rows[tr.id]||{nm:tr.nm,col:tr.col})[tr.geo?'g':'h']=v;rows[tr.id].l=tr.geo?tr.lonNow:(rows[tr.id].l??tr.lonNow)}
 let h='<tr><th>الجرم</th><th>الدرجة</th><th>Geo</th><th>Helio</th></tr>';
 for(const id in rows){const r=rows[id];h+=`<tr><td style="color:${r.col}">${r.nm}</td><td>${r.l.toFixed(1)}°</td><td>${r.g!=null?r.g.toFixed(2):'-'}</td><td>${r.h!=null?r.h.toFixed(2):'-'}</td></tr>`}
 el.innerHTML=h}
/* ---------- UI ---------- */
const css=document.createElement('style');css.textContent=`#gpanel{position:absolute;right:76px;top:30px;z-index:7;width:236px;background:#1e222dee;border:1px solid var(--line);border-radius:8px;padding:8px;display:none;direction:rtl;font-size:12px;max-height:calc(100% - 60px);overflow:auto}
#gpanel button.gb{background:#2a2e39;padding:5px 8px;margin:2px 2px 2px 0;border-radius:6px}#gpanel button.gb.on{background:#2962ff}
#gpanel .chips label{display:inline-flex;gap:3px;align-items:center;margin:2px 6px 2px 0}
#gpanel table{font-size:11px;direction:ltr}#gpanel td,#gpanel th{padding:2px 4px;text-align:right}
#gpanel input[type=number]{width:70px;background:var(--panel);border:1px solid var(--line);border-radius:4px;padding:2px 4px}
#gpanel .hd{display:flex;justify-content:space-between;align-items:center;margin-bottom:4px;font-weight:700}`;document.head.appendChild(css);
const box=document.createElement('div');box.id='gpanel';
box.innerHTML=`<div class="hd"><span>🪐 Gann الكواكب</span><button class="gb" id="gmin">—</button></div><div id="gbody">
<div><button class="gb" id="gpick">📍 حدّد قمة/قاع على الشارت</button></div>
<div><button class="gb" id="ghi">آخر قمة</button><button class="gb" id="glo">آخر قاع</button><button class="gb" id="gclr">مسح</button></div>
<div class="disc" id="ginfo" style="margin:4px 0"></div>
<div class="chips" id="gchips"></div>
<div><label><input type="checkbox" id="ggeo"> Geo</label> <label><input type="checkbox" id="ghel"> Helio</label> <label><input type="checkbox" id="gfut"> مستقبل</label> <label><input type="checkbox" id="glab"> أسماء</label> <label><input type="checkbox" id="gpan"> جدول</label> <label><input type="checkbox" id="gzone"> منطقة حول الخط</label> <label><input type="checkbox" id="gcross"> تقاطع الخطوط</label> <label><input type="checkbox" id="gwrap"> لفّ ±180° (خطوط متقطعة)</label></div>
<div style="margin:4px 0">وحدة السعر لكل درجة: <input type="number" id="gunit" step="any" min="0" placeholder="تلقائي"></div>
<div style="margin:4px 0">عرض المنطقة (± درجة): <input type="number" id="gzd" min="0" max="30" step="0.5"></div><div style="margin:4px 0">أيام المستقبل: <input type="number" id="gdays" min="5" max="365"></div>
<div style="margin:4px 0">سُمك الخطوط: <select id="glw"><option value="0.6">رفيع</option><option value="1">عادي</option><option value="1.6">سميك</option><option value="2.2">أسمك</option></select> شفافية: <input type="range" id="gop" min="20" max="100" style="width:80px;vertical-align:middle"> <button class="gb" id="grc">ألوان افتراضية</button></div>
<table id="gpanelTbl"></table></div>`;
$('chartwrap').appendChild(box);
const ch=$('gchips');BODIES.forEach(([id,nm,b,col])=>{const l=document.createElement('label');l.innerHTML=`<input type="checkbox" data-b="${id}"><span style="color:${col}">${nm}</span><input type="color" data-gc="${id}" value="${(cfg.cols&&cfg.cols[id])||col}" style="width:18px;height:16px;padding:0;border:0;background:none">`;ch.appendChild(l)});
ch.addEventListener('input',e=>{const id=e.target.dataset&&e.target.dataset.gc;if(!id)return;cfg.cols=cfg.cols||{};cfg.cols[id]=e.target.value;e.target.previousSibling.style.color=e.target.value;save();cache=null;dirty=true})
function syncUI(){box.style.display=S.tgl.gann?'block':'none';
 ch.querySelectorAll('input').forEach(i=>i.checked=!!cfg.on[i.dataset.b]);
 $('ggeo').checked=cfg.geo;$('ghel').checked=cfg.helio;$('gfut').checked=cfg.fut;$('glab').checked=cfg.labels;$('gpan').checked=cfg.panel;$('gwrap').checked=cfg.wrap;$('gunit').value=cfg.unit||'';$('gzone').checked=!!cfg.zone;$('gcross').checked=!!cfg.cross;$('gzd').value=cfg.zd;$('gdays').value=cfg.days;
 $('gpick').classList.toggle('on',picking);
 $('ginfo').textContent=picking?'اضغط على الشمعة (فوق/تحت منتصفها = قمة أو قاع)':anchor?`النقطة: ${anchor.kind==='H'?'قمة':'قاع'} ${anchor.p.toFixed(2)} بتاريخ ${fmtT(anchor.t,{day:'numeric',month:'short',year:'numeric'})} | 1° = ${(unit()).toPrecision(3)}`:'حدّد نقطة البداية (قمة أو قاع) علشان الخطوط تترسم منها'}
ch.onchange=e=>{if(!e.target.dataset.b)return;cfg.on[e.target.dataset.b]=e.target.checked?1:0;save();cache=null;dirty=true};
$('ggeo').onchange=e=>{cfg.geo=e.target.checked;save();dirty=true};$('ghel').onchange=e=>{cfg.helio=e.target.checked;save();dirty=true};
$('gfut').onchange=e=>{cfg.fut=e.target.checked;save();dirty=true};$('glab').onchange=e=>{cfg.labels=e.target.checked;save();dirty=true};
$('gwrap').onchange=e=>{cfg.wrap=e.target.checked;save();cache=null;dirty=true};
$('gzone').onchange=e=>{cfg.zone=e.target.checked;save();dirty=true};$('gcross').onchange=e=>{cfg.cross=e.target.checked;save();dirty=true};$('gzd').onchange=e=>{cfg.zd=Math.min(30,Math.max(0,+e.target.value||0));save();dirty=true};
$('gpan').onchange=e=>{cfg.panel=e.target.checked;save();dirty=true};
$('gunit').onchange=e=>{cfg.unit=Math.max(0,+e.target.value||0);save();syncUI();dirty=true};
$('glw').value=String(cfg.lw||1);$('gop').value=Math.round((cfg.op==null?1:cfg.op)*100);
$('glw').onchange=e=>{cfg.lw=+e.target.value;save();dirty=true};$('gop').oninput=e=>{cfg.op=+e.target.value/100;save();dirty=true};
$('grc').onclick=()=>{delete cfg.cols;delete cfg.lw;delete cfg.op;save();cache=null;dirty=true;ch.querySelectorAll('[data-gc]').forEach(i=>{const b=BODIES.find(x=>x[0]==i.dataset.gc);if(b){i.value=b[3];i.previousSibling.style.color=b[3]}});$('glw').value='1';$('gop').value='100'};
$('gdays').onchange=e=>{cfg.days=Math.min(365,Math.max(5,+e.target.value||60));save();dirty=true};
$('gmin').onclick=()=>{const b=$('gbody');b.style.display=b.style.display==='none'?'block':'none'};
function setAnchor(t,p,k){anchor={t,p,kind:k};SV(akey(),anchor);cache=null;picking=false;wrap.style.cursor='';syncUI();dirty=true}
$('gpick').onclick=()=>{picking=!picking;wrap.style.cursor=picking?'crosshair':'';syncUI()};
$('gclr').onclick=()=>{anchor=null;localStorage.removeItem(akey());cache=null;syncUI();dirty=true};
function swing(kind){const n=S.bars.length;if(!n)return;const from=Math.max(0,n-120);let bi=from;
 for(let i=from;i<n;i++){if(kind==='H'?S.bars[i].high>S.bars[bi].high:S.bars[i].low<S.bars[bi].low)bi=i}
 setAnchor(S.bars[bi].time,kind==='H'?S.bars[bi].high:S.bars[bi].low,kind)}
$('ghi').onclick=()=>swing('H');$('glo').onclick=()=>swing('L');
$('mid').addEventListener('pointerdown',e=>{if(!picking||!S.tgl.gann)return;const{x,y}=rel(e);if(!inPane(x,y))return;
 e.preventDefault();e.stopPropagation();const l=Math.round(ts().coordinateToLogical(x)),b=S.bars[Math.max(0,Math.min(S.bars.length-1,l))];if(!b)return;
 const dh=Math.abs(Y(b.high)-y),dl=Math.abs(Y(b.low)-y);dh<=dl?setAnchor(b.time,b.high,'H'):setAnchor(b.time,b.low,'L')},true);
/* hook menu, symbol change and render */
const lab=document.createElement('label');lab.innerHTML='<input type="checkbox" data-i="gann"> 🪐 Gann الكواكب';$('ind').appendChild(lab);
const inp=lab.querySelector('input');inp.checked=!!S.tgl.gann;
inp.onchange=()=>{S.tgl.gann=inp.checked;SV('egx_tgl',S.tgl);syncUI();dirty=true};
const baseRender=render;
render=function(){baseRender();drawGann(ctx)};
let lastSym=null;
setInterval(()=>{if(S.sym!==lastSym){lastSym=S.sym;loadAnchor();syncUI();dirty=true}},300);
syncUI();
function state(){if(!anchor)return{enabled:!!S.tgl.gann,anchor:null,note:'لسه مفيش نقطة ارتكاز محددة'};
 const G=build(),out=[];const k0=Math.round((G.tl-G.t0)/G.step);
 for(const tr of G.tracks){const at=d=>{const k=Math.max(tr.kmin,Math.min(tr.kmax,k0+Math.round(d*86400/G.step)));return +tr.P[k-tr.kmin].toFixed(2)};
  out.push({body:tr.nm,frame:tr.geo?'geo':'helio',longitude_deg:+tr.lonNow.toFixed(1),price_now:at(0),price_in_10d:at(10),price_in_30d:at(30),price_in_60d:at(Math.min(60,cfg.days))})}
 return{enabled:!!S.tgl.gann,anchor:{kind:anchor.kind==='H'?'swing_high':'swing_low',price:anchor.p,time:new Date(anchor.t*1000).toISOString()},price_per_degree:+G.u.toPrecision(3),mode:cfg.wrap?'wrapped_180':'continuous',bodies:out}}
window.__gann={state,lon,build:()=>anchor&&build(),setAnchor,cfg};
})();
