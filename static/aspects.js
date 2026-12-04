/* فواصل زمنية بالكواكب — planetary aspect timing overlay (our own implementation).
   Visual shape (full-height coloured lines, bias chips, pair/countdown strip) follows
   "Planetary Aspect Lines [PyraTime]": https://www.tradingview.com/script/gJ0OAAxo-Planetary-Aspect-Lines-PyraTime/
   The timing idea (transit/natal/fixed modes, orb scanning, aspect markers) follows
   "Planetary Aspects [BlueprintResearch]": https://www.tradingview.com/script/HNybyD8H-Planetary-Aspects-BlueprintResearch/
   No third-party code was copied: the maths here is our own, on our own ephemeris
   (window.__gann.lon, JPL approximate elements, tropical longitude of date).
   Separate indicator from planetlevels.js and gann.js. Off by default.

   Modes: transit (both bodies at bar time), natal (B fixed at a natal date, A at bar time),
   fixed point (B fixed at a longitude). The orb is scanned bar by bar, the passage is detected
   where the orb stops shrinking, and the exact moment is root-found between the neighbouring
   bars (to the minute), so the marker sits at the real aspect time, not at the orb edge.
   One marker per passage; vertical dashed lines, bias + pair labels, orb bands, next-events table. */
(function(){
if(!window.__gann||!window.__gann.lon)return;
const lonP=window.__gann.lon;
const R2D=180/Math.PI,D2R=Math.PI/180;

/* ---- bodies: id, Arabic name, ephemeris body code (null = computed here), geo, helio ---- */
const BODIES=[
 ['sun','الشمس',9,1,0],['moon','القمر',10,1,0],
 ['mer','عطارد',1,1,1],['ven','الزهرة',2,1,1],['mar','المريخ',3,1,1],['jup','المشتري',4,1,1],
 ['sat','زحل',5,1,1],['ura','أورانوس',6,1,1],['nep','نبتون',7,1,1],['plu','بلوتو',8,1,1],
 ['ear','الأرض',0,0,1],
 ['nn','العقدة الصاعدة',null,1,0],['ns','العقدة الهابطة',null,1,0]];
const BID={};BODIES.forEach(b=>BID[b[0]]=b);

/* mean lunar node (Meeus): enough for a timing overlay, not the true (osculating) node */
function meanNode(t){const T=(t/86400+2440587.5-2451545.0)/36525;
 const o=125.0445479-1934.1362891*T+0.0020754*T*T+T*T*T/467441-T*T*T*T/60616000;
 return ((o%360)+360)%360}
function lon(t,id,geo){
 if(id==='nn')return meanNode(t);
 if(id==='ns')return (meanNode(t)+180)%360;
 const b=BID[id];if(!b)return 0;
 return lonP(t,b[2],geo)
}
const sep=(a,b)=>Math.abs((((a-b+540)%360)+360)%360-180);

/* ---- aspects: glyph, angle, name, default orb ---- */
const ASP=[['☌',0,'اقتران',2.0,1],['☍',180,'مقابلة',2.0,1],['△',120,'تثليث',1.5,1],['□',90,'تربيع',1.5,1],['⚹',60,'سدس',1.2,1],
 ['⯛',30,'نصف سدس',0.8,0],['⚼',150,'كوايكانكس',0.8,0],['∠',45,'نصف تربيع',0.7,0],['⦣',135,'جيب كوايكانكس',0.7,0],
 ['✶',72,'خماسي',0.6,0],['✷',144,'خماسي٢',0.6,0],['⟡',360/7,'سبعي',0.5,0],['✳',40,'نوناجون',0.5,0]];
/* 1 bullish, -1 bearish, 0 neutral, in ASP order: conj, opp, trine, square, sextile, semi-sextile,
   quincunx, semi-square, sesquiquadrate, quintile, biquintile, septile, novile.
   This is the astrological convention only. Our own backtest (gold, silver, oil, EGX30, EGX100 daily)
   found no usable edge in it, so it is a label, not a signal. */
const BIAS=[0,-1,1,-1,1,0,0,-1,-1,0,0,0,0];
const BIAS_AR={1:'صاعد',[-1]:'هابط',0:'محايد'};
const ASPCOL=['#ffd54f','#f06292','#4dd0e1','#ef5350','#81c784','#b39ddb','#90a4ae','#ffb74d','#a1887f','#4fc3f7','#ba68c8','#aed581','#9575cd'];

const defCfg={A:'mer',B:'mar',mode:'transit',geo:true,orb:1.5,days:45,labels:true,bands:true,on:true,
 asp:{0:1,1:1,2:1,3:1,4:1},natal:0,fixed:0,lw:1};
const cfg=Object.assign({},defCfg,LS('egx_as',{}));
cfg.asp=Object.assign({},defCfg.asp,cfg.asp||{});
Object.keys(cfg.asp).forEach(k=>{if(+k>12)delete cfg.asp[k]});  // older saves keyed by angle
const save=()=>SV('egx_as',cfg);
const on=()=>!!S.tgl.as;

/* ---- longitude series over bars + future slots, cached ---- */
let cache={key:'',T:null,LA:null,LB:null};
function futureSlots(){const n=S.bars.length,st=S.step||86400;return Math.min(2000,Math.max(0,Math.round((cfg.days||45)*86400/st)))}
function times(){
 /* scan grid: 8 sub-steps per bar (clamped to 15 min - 6 h) so a fast body's short pass through a
    narrow orb is not stepped over. The bars themselves stay the x-axis. */
 const n=S.bars.length,st=S.step||86400,fine=Math.max(900,Math.min(21600,Math.round(st/8)));
 const start=S.bars[0].time,last=S.bars[n-1].time,T=[];
 for(let t=start;t<=last;t+=fine)T.push(t);
 if(T[T.length-1]!==last)T.push(last);
 const f=Math.min(6000,Math.round((cfg.days||45)*86400/fine));
 for(let j=1;j<=f;j++)T.push(last+j*fine);
 return T}
function orbFn(){ /* returns f(t) = |sep(lonA,lonB) - angle| for a given angle, in the current mode */
 const A=cfg.A,B=cfg.B,geo=!!cfg.geo,mode=cfg.mode;
 return angle=>{
  if(mode==='natal'){const lb=lon(cfg.natal,B,geo);return t=>Math.abs(sep(lon(t,A,geo),lb)-angle)}
  if(mode==='fixed'){const lb=((cfg.fixed%360)+360)%360;return t=>Math.abs(sep(lon(t,A,geo),lb)-angle)}
  return t=>Math.abs(sep(lon(t,A,geo),lon(t,B,geo))-angle)}}
function sepAt(){
 const A=cfg.A,B=cfg.B,geo=!!cfg.geo,mode=cfg.mode;
 if(mode==='natal'){const lb=lon(cfg.natal,B,geo);return t=>sep(lon(t,A,geo),lb)}
 if(mode==='fixed'){const lb=((cfg.fixed%360)+360)%360;return t=>sep(lon(t,A,geo),lb)}
 return t=>sep(lon(t,A,geo),lon(t,B,geo))}
function build(){
 if(!S.bars.length)return null;
 const key=[S.sym,S.tf,S.bars.length,S.bars[S.bars.length-1].time,cfg.A,cfg.B,cfg.mode,cfg.geo,cfg.natal,cfg.fixed,cfg.days,JSON.stringify(cfg.asp)].join('|');
 if(cache.key===key&&cache.T)return cache;
 const T=times(),n=T.length,geo=!!cfg.geo,mode=cfg.mode;
 const LA=new Float64Array(n),LB=new Float64Array(n);
 const lbFix=mode==='natal'?lon(cfg.natal,cfg.B,geo):mode==='fixed'?((cfg.fixed%360)+360)%360:null;
 for(let i=0;i<n;i++){LA[i]=lon(T[i],cfg.A,geo);LB[i]=lbFix==null?lon(T[i],cfg.B,geo):lbFix}
 cache={key,T,LA,LB,lbFix};return cache}

/* ---- exact time: ternary search for the smallest orb inside [t0,t1] ---- */
function refine(t0,t1,f){
 let a=t0,b=t1;
 for(let k=0;k<80&&b-a>60;k++){const m1=a+(b-a)/3,m2=b-(b-a)/3;if(f(m1)<f(m2))b=m2;else a=m1}
 const t=Math.round((a+b)/2);return{t,orb:f(t)}}

/* ---- passages: one marker per entry into the orb ---- */
function pairLabel(){const A=BID[cfg.A],B=BID[cfg.B];return (A?A[1]:'?')+' – '+(B?B[1]:'?')}
function degenerate(){return cfg.A===cfg.B||((cfg.A==='nn'||cfg.A==='ns')&&(cfg.B==='nn'||cfg.B==='ns'))}
let evCache={key:'',ev:[]};
function events(){
 const G=build();if(!G||degenerate())return[];
 const ekey=cache.key+'|'+(cfg.orb||1.5)+'|'+JSON.stringify(cfg.asp);
 if(evCache.key===ekey)return evCache.ev;
 const {T,LA,LB}=G,lastT=S.bars[S.bars.length-1].time,out=[],pair=pairLabel();
 ASP.forEach((a,ai)=>{
  if(!cfg.asp[ai])return;
  const angle=a[1],lim=Math.min(10,Math.max(0.1,cfg.orb||1.5));
  const f=orbFn()(angle),sa=sepAt();
  const orb=i=>Math.abs(sep(LA[i],LB[i])-angle);
  let fired=false;
  for(let i=1;i<T.length-1;i++){
   const o=orb(i);
   if(o>lim){fired=false;continue}
   if(fired)continue;
   /* the real passage is where the orb stops shrinking (or the exact crossing, when it is inside
      the orb for a single bar). The marker is then root-found between the neighbouring bars. */
   if(!(o<=orb(i-1)&&o<=orb(i+1)))continue;
   fired=true;
   const r=refine(T[i-1],T[i+1],f);
   const t=r.orb<=lim?r.t:T[i],orbv=r.orb<=lim?r.orb:o;
   const actual=sa(t);
   let i0=i,i1=i;   /* orb window, for the translucent band */
   while(i0>0&&orb(i0-1)<=lim)i0--;
   while(i1<T.length-1&&orb(i1+1)<=lim)i1++;
   out.push({ai,g:a[0],nm:a[2],angle,t,orb:orbv,actual,pair,bias:BIAS[ai]||0,
             future:t>lastT,t0:T[i0],t1:T[i1],col:ASPCOL[ai%ASPCOL.length]});
  }});
 out.sort((p,q)=>p.t-q.t);evCache={key:ekey,ev:out};return out}

/* ---- drawing ---- */
function xmap(){
 const vr=ts().getVisibleLogicalRange();if(!vr)return null;
 const la=Math.round(vr.from),lb=Math.max(la+1,Math.round(vr.to));
 const xa=ts().logicalToCoordinate(la),xb=ts().logicalToCoordinate(lb);
 if(xa==null||xb==null)return null;
 const k=(xb-xa)/(lb-la);
 return {la,xa,k,x:t=>xa+(t2l(t)-la)*k}}
const fmtD=t=>{const d=new Date(t*1000);return d.toLocaleDateString('ar-EG',{day:'2-digit',month:'short',year:'2-digit'})};
const fmtDT=t=>{const d=new Date(t*1000);return d.toLocaleDateString('ar-EG',{day:'2-digit',month:'short',year:'2-digit'})+' '+d.toLocaleTimeString('ar-EG',{hour:'2-digit',minute:'2-digit'})};
function draw(c){
 if(!on()||!S.bars.length)return;
 const ev=events();if(!ev.length)return;
 const M=xmap();if(!M)return;
 const W=paneW(),H=paneH();
 c.save();c.beginPath();c.rect(0,0,W,H);c.clip();
 /* orb bands first (behind the lines) */
 if(cfg.bands)for(const e of ev){
  const x0=M.x(e.t0),x1=M.x(e.t1);
  if(x1<0||x0>W)continue;
  c.globalAlpha=.12;c.fillStyle=e.col;c.fillRect(Math.min(x0,x1),0,Math.max(1,Math.abs(x1-x0)),H);c.globalAlpha=1}
 /* full-height vertical lines + label chips (history on top rows, future on bottom rows) */
 c.font='11px system-ui';c.textBaseline='middle';
 const rows=[[48,66],[H-12,H-30]],seen=[];
 for(const e of ev){
  const x=M.x(e.t);
  if(x==null||x<-20||x>W+20)continue;
  c.strokeStyle=e.col;c.lineWidth=cfg.lw||1;c.setLineDash(e.future?[6,4]:[3,4]);c.globalAlpha=e.future?.95:.85;
  c.beginPath();c.moveTo(x,0);c.lineTo(x,H);c.stroke();c.setLineDash([]);c.globalAlpha=1;
  if(cfg.labels)seen.push({x,e})}
 if(cfg.labels){
  seen.sort((p,q)=>p.x-q.x);
  const used=rows.map(()=>-999);
  for(const it of seen){
   const e=it.e,tag=BIAS_AR[BIAS[e.ai]||0];
   const txt=tag+' · '+e.pair+' '+e.g+' '+e.nm+' · '+e.actual.toFixed(2)+'° (Δ '+e.orb.toFixed(2)+')'+(e.orb<0.05?' [دقيق]':'');
   const w=c.measureText(txt).width+10;
   const rr=e.future?1:0;
   let x=Math.max(2,Math.min(W-w-2,it.x-w/2)),row=-1;
   for(let k=0;k<2;k++){if(x>used[rr*2+k]+3){row=rr*2+k;break}}
   if(row<0){row=rr*2;x=Math.max(used[row]+3,2)}
   if(x+w>W-1)continue;
   used[row]=x+w;
   const y=rows[rr][row%2];
   c.fillStyle=e.col;c.globalAlpha=.9;c.fillRect(x,y-8,w,16);c.globalAlpha=1;
   c.fillStyle='#10131a';c.fillText(txt,x+5,y+0.5)}}
 c.restore();
 drawInfo(c,W,ev);
 updPanel(ev)}
/* top-right strip: pair, next aspect, countdown, bias (the TradingView look) */
function drawInfo(c,W,ev){
 const lastBar=S.bars.length?S.bars[S.bars.length-1].time:0;
 const nx=ev.find(e=>e.t>=lastBar);
 if(!nx)return;
 const A=BID[cfg.A],B=BID[cfg.B];
 const days=Math.max(0,(nx.t-lastBar)/86400);
 const cols=[['الزوج',(A?A[1]:'?')+' ⇄ '+(B?B[1]:'?')],
  ['الجانب القادم',nx.g+' '+nx.nm+' · '+nx.actual.toFixed(2)+'°'],
  ['باقي',days<1?(days*24).toFixed(1)+' ساعة':days.toFixed(1)+' يوم'],
  ['الميل',BIAS_AR[BIAS[nx.ai]||0]]];
 c.save();c.font='11px system-ui';c.textBaseline='middle';
 const pad=8,gap=14;let tw=0;
 const widths=cols.map(([h,v])=>{const w=Math.max(c.measureText(h).width,c.measureText(v).width)+2;tw+=w+gap;return w});
 const bw=tw+pad*2-gap,bh=34,x0=Math.max(2,W-bw-2),y0=4;
 c.globalAlpha=.82;c.fillStyle='#131722';c.fillRect(x0,y0,bw,bh);c.globalAlpha=1;
 c.strokeStyle='#2a2e39';c.lineWidth=1;c.strokeRect(x0+0.5,y0+0.5,bw,bh);
 c.fillStyle='#8b95a5';c.direction='rtl';
 let x=x0+bw-pad;
 cols.forEach(([h,v],i)=>{
  c.fillStyle='#8b95a5';c.fillText(h,x-widths[i],y0+10);
  c.fillStyle=i===3?nx.col:'#d1d4dc';c.fillText(v,x-widths[i],y0+24);
  x-=widths[i]+gap});
 c.restore()}
/* ---- panel ---- */
const css=document.createElement('style');css.textContent=`#aspanel{position:absolute;right:76px;top:30px;z-index:7;width:296px;background:#1e222dee;border:1px solid var(--line);border-radius:8px;padding:8px;display:none;direction:rtl;font-size:12px;max-height:calc(100% - 60px);overflow:auto}
#aspanel .hd{display:flex;justify-content:space-between;align-items:center;margin-bottom:4px;font-weight:700}
#aspanel button.ab{background:#2a2e39;padding:4px 8px;margin:2px 2px 2px 0;border-radius:6px;color:#d1d4dc;border:1px solid #363a45}
#aspanel button.ab.on{background:#2962ff;border-color:#2962ff}
#aspanel button.ch{width:28px;height:22px;padding:0;background:#2a2e39;border-radius:5px;font-size:13px;border:1px solid #363a45;color:#d1d4dc}
#aspanel button.ch.on{background:#f5a623;color:#10131a;border-color:#f5a623}
#aspanel select,#aspanel input[type=number],#aspanel input[type=datetime-local]{background:var(--panel);border:1px solid var(--line);border-radius:4px;padding:2px 4px;color:#d1d4dc;font-size:12px}
#aspanel input[type=number]{width:66px}#aspanel input[type=datetime-local]{width:170px}
#aspanel .sec{margin:6px 0 2px;color:#9aa4b2}
#aspanel table{border-collapse:collapse;width:100%;font-size:11px;margin-top:4px}#aspanel td,#aspanel th{padding:1px 3px;text-align:right;border-bottom:1px solid #2a2e39}
#aspanel .disc{color:#8b95a5;font-size:11px;line-height:1.5}`;document.head.appendChild(css);
const box=document.createElement('div');box.id='aspanel';
box.innerHTML=`<div class="hd"><span>🪐 فواصل زمنية بالكواكب</span><button class="ab" id="asmin">—</button></div><div id="asbody">
<div class="sec">النمط</div>
<div><button class="ab" data-mode="transit">عبور</button><button class="ab" data-mode="natal">ميلاد</button><button class="ab" data-mode="fixed">نقطة ثابتة</button></div>
<div class="sec">الكوكبين</div>
<div>A <select id="asA"></select> &nbsp; B <select id="asB"></select></div>
<div style="margin:4px 0"><button class="ab" id="asgeo">من الأرض (Geo)</button><button class="ab" id="ashel">من الشمس (Helio)</button><button class="ab" id="asswap">⇄ تبديل</button></div>
<div id="asnatal" style="margin:4px 0;display:none">
<div class="sec">تاريخ B (ميلاد / نقطة)</div>
<select id="aspreset"></select>
<div style="margin-top:3px"><input type="datetime-local" id="asdt"></div></div>
<div id="asfixed" style="margin:4px 0;display:none"><div class="sec">درجة B الثابتة (0-360)</div><input type="number" id="asdeg" min="0" max="360" step="0.1"></div>
<div class="sec">الجوانب (اضغط للتفعيل)</div><div id="asasp"></div>
<div style="margin:4px 0">الأورب ± <input type="number" id="asorb" min="0.1" max="10" step="0.1"> درجة &nbsp; مدى المستقبل <input type="number" id="asdays" min="1" max="365" step="1"> يوم</div>
<div style="margin:4px 0"><label><input type="checkbox" id="aslab"> أسماء الخطوط</label> <label><input type="checkbox" id="asband"> نطاق الأورب</label> <button class="ab" id="asgo">⏭ روح للمستقبل</button></div>
<div class="sec" id="assum"></div>
<table id="astbl"></table>
<div class="disc" style="margin-top:6px">الشكل: Planetary Aspect Lines [PyraTime] — tradingview.com/script/gJ0OAAxo<br>الفكرة والتوقيت: Planetary Aspects [BlueprintResearch] — tradingview.com/script/HNybyD8H<br>الكود والحساب بتاعنا (JPL)، مفيش كود منسوخ. العقدة عقدة متوسطة مش حقيقية. وسم صاعد/هابط عُرف فلكي قديم، والباك تست بتاعنا مالقيش فيه ميزة. معلومات للاطلاع مش توصية.</div></div>`;
$('chartwrap').appendChild(box);
const selA=$('asA'),selB=$('asB');
BODIES.forEach(b=>{selA.appendChild(new Option(b[1],b[0]));selB.appendChild(new Option(b[1],b[0]))});
const PRESETS=[['أول شمعة على الشارت',null],['S&P 500 · 1957-03-04','1957-03-04T00:00'],['DJIA · 1896-05-26','1896-05-26T00:00'],
 ['الذهب · 1974-12-31','1974-12-31T00:00'],['الفضة · 1931-06-15','1931-06-15T00:00'],['النحاس · 1929-05-15','1929-05-15T00:00'],
 ['10Y T-Note · 1982-05-03','1982-05-03T00:00'],['SPDR · 1993-01-22','1993-01-22T00:00'],['LME Gold · 2017-07-10','2017-07-10T00:00'],['LME Silver · 2017-07-10','2017-07-10T00:00']];
const pre=$('aspreset');PRESETS.forEach(p=>pre.appendChild(new Option(p[0],p[1]||'')));
function localStr(t){const d=new Date(t*1000);const p=n=>String(n).padStart(2,'0');
 return d.getFullYear()+'-'+p(d.getMonth()+1)+'-'+p(d.getDate())+'T'+p(d.getHours())+':'+p(d.getMinutes())}
function aspChips(){
 $('asasp').innerHTML=ASP.map((a,i)=>`<button class="ch${cfg.asp[i]?' on':''}" data-a="${i}" title="${a[2]} ${+a[1].toFixed(2)}°">${a[0]}</button>`).join('')}
function syncUI(){
 box.style.display=on()?'block':'none';
 selA.value=cfg.A;selB.value=cfg.B;
 box.querySelectorAll('[data-mode]').forEach(b=>b.classList.toggle('on',cfg.mode===b.dataset.mode));
 $('asgeo').classList.toggle('on',!!cfg.geo);$('ashel').classList.toggle('on',!cfg.geo);
 $('asnatal').style.display=cfg.mode==='natal'?'block':'none';
 $('asfixed').style.display=cfg.mode==='fixed'?'block':'none';
 $('asdt').value=cfg.natal?localStr(cfg.natal):'';
 $('asdeg').value=cfg.fixed||'';
 $('asorb').value=cfg.orb;$('asdays').value=cfg.days;
 $('aslab').checked=!!cfg.labels;$('asband').checked=!!cfg.bands;
 aspChips();updPanel(events());dirty=true}
function updPanel(ev){
 const A=BID[cfg.A],B=BID[cfg.B];
 if(!ev)ev=[];
 const nowT=S.bars.length?S.bars[S.bars.length-1].time:0;
 const nxt=ev.filter(e=>e.t>=nowT).slice(0,8);
 const frame=cfg.geo?'من الأرض':'من الشمس';
 $('assum').innerHTML=`A: <b style="color:#d1d4dc">${A?A[1]:'-'}</b> · B: <b style="color:#d1d4dc">${B?B[1]:'-'}</b> · ${frame} · ${cfg.mode==='transit'?'عبور':cfg.mode==='natal'?'ميلاد':'نقطة ثابتة'} · الأورب ±${cfg.orb}°`;
 let h='<tr><th>الجانب</th><th>التاريخ</th><th>الأورب</th></tr>';
 if(degenerate())h+='<tr><td colspan="3" style="color:#f5a623">الزوج ده ثابت (نفس الجرم أو العقدتين) — مش هيدي فواصل</td></tr>';
 else if(!nxt.length)h+='<tr><td colspan="3" style="color:#8b95a5">مفيش جوانب جوه الأورب في المدى ده</td></tr>';
 for(const e of nxt)h+=`<tr><td style="color:${e.col}">${e.g} ${e.nm}${BIAS[e.ai]?(BIAS[e.ai]>0?' · صاعد':' · هابط'):''}</td><td>${e.future?fmtDT(e.t):fmtD(e.t)}</td><td>${e.orb.toFixed(2)}°</td></tr>`;
 $('astbl').innerHTML=h;
 if(window.__as)window.__as._ev=ev}

/* ---- UI events ---- */
box.addEventListener('click',e=>{
 const t=e.target.closest('button');if(!t)return;
 if(t.dataset.a!=null){const i=+t.dataset.a;cfg.asp[i]=cfg.asp[i]?0:1;save();cache.key='';syncUI();return}
 if(t.dataset.mode){cfg.mode=t.dataset.mode;save();cache.key='';syncUI();return}
 if(t.id==='asgeo'){cfg.geo=true;save();cache.key='';syncUI();return}
 if(t.id==='ashel'){cfg.geo=false;save();cache.key='';syncUI();return}
 if(t.id==='asswap'){const a=cfg.A;cfg.A=cfg.B;cfg.B=a;save();cache.key='';syncUI();return}
 if(t.id==='asgo'){const n=S.bars.length;if(n){ts().setVisibleLogicalRange({from:n-70,to:n+futureSlots()});dirty=true}return}
 if(t.id==='asmin'){const b=$('asbody');b.style.display=b.style.display==='none'?'block':'none'}});
selA.onchange=()=>{cfg.A=selA.value;save();cache.key='';syncUI()};
selB.onchange=()=>{cfg.B=selB.value;save();cache.key='';syncUI()};
pre.onchange=()=>{const v=pre.value;
 if(!v){if(S.bars.length)cfg.natal=S.bars[0].time}
 else{const d=new Date(v);if(!isNaN(d))cfg.natal=Math.round(d.getTime()/1000)}
 save();cache.key='';syncUI()};
$('asdt').onchange=e=>{const d=new Date(e.target.value);if(!isNaN(d)){cfg.natal=Math.round(d.getTime()/1000);save();cache.key='';syncUI()}};
$('asdeg').onchange=e=>{cfg.fixed=Math.max(0,Math.min(360,+e.target.value||0));save();cache.key='';syncUI()};
$('asorb').onchange=e=>{cfg.orb=Math.max(0.1,Math.min(10,+e.target.value||1.5));save();cache.key='';syncUI()};
$('asdays').onchange=e=>{cfg.days=Math.max(1,Math.min(365,+e.target.value||45));save();cache.key='';syncUI()};
$('aslab').onchange=e=>{cfg.labels=e.target.checked;save();dirty=true};
$('asband').onchange=e=>{cfg.bands=e.target.checked;save();dirty=true};

/* ---- menu + render hook ---- */
const lab=document.createElement('label');lab.innerHTML='<input type="checkbox" data-i="as"> 🪐 فواصل زمنية بالكواكب';$('ind').appendChild(lab);
const inp=lab.querySelector('input');inp.checked=on();
inp.onchange=()=>{S.tgl.as=inp.checked;SV('egx_tgl',S.tgl);syncUI()};
const prevRender=render;
render=function(){prevRender();if(on())draw(ctx)};
let lastSym=null;setInterval(()=>{const k=S.sym+'|'+S.tf;if(k!==lastSym){lastSym=k;cache.key='';syncUI()}},400);
if(!cfg.natal&&S.bars.length)cfg.natal=S.bars[0].time;
syncUI();
window.__as={cfg,lon,sep,events,times,build:()=>build(),findAspect:(a,b,angle,t0,t1,geo)=>{const f=t=>Math.abs(sep(lon(t,a,geo===undefined?true:geo),lon(t,b,geo===undefined?true:geo))-angle);return refine(t0,t1,f)}};
})();
