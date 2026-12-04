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
/* What our own backtest measured for each pair/aspect, on GOLD daily bars 2011-2026 (OANDA:XAUUSD):
   n = number of aspect dates, r = mean 5-day forward return after the date (%), b = baseline mean of
   5-day returns on random dates (%), p = two-sided permutation-style p vs that baseline. One observation
   per event date, in-sample, close-based. Anything absent here was not measured (too few events), and
   the popup says so instead of guessing. Key = "A-B@angle". */
const EXP={"mer-mar@120":{"n":19,"r":0.22,"b":0.12,"p":0.855},"mer-mar@90":{"n":29,"r":0.59,"b":0.14,"p":0.293},"mer-mar@60":{"n":39,"r":0.33,"b":0.13,"p":0.601},"mer-mar@0":{"n":23,"r":-1.11,"b":0.14,"p":0.01},"ven-mar@120":{"n":19,"r":0.43,"b":0.13,"p":0.559},"ven-mar@90":{"n":24,"r":-0.03,"b":0.13,"p":0.73},"ven-mar@60":{"n":20,"r":-0.27,"b":0.14,"p":0.403},"ven-mar@0":{"n":10,"r":-1.15,"b":0.11,"p":0.078},"sun-moon@120":{"n":381,"r":0.12,"b":0.14,"p":0.889},"sun-moon@90":{"n":382,"r":0.07,"b":0.14,"p":0.592},"sun-moon@60":{"n":382,"r":0.14,"b":0.14,"p":0.996},"sun-moon@0":{"n":191,"r":0.22,"b":0.13,"p":0.568},"sun-moon@180":{"n":191,"r":0.2,"b":0.13,"p":0.701}};

const ASPCOL=['#ffd54f','#f06292','#4dd0e1','#ef5350','#81c784','#b39ddb','#90a4ae','#ffb74d','#a1887f','#4fc3f7','#ba68c8','#aed581','#9575cd'];

/* per-aspect orbs, defaults from PyraTime (conj 1.5, opp 1.5, trine 1.2, square 1.2, sextile 1.0, minors 0.8).
   Range 0.1-15 so BlueprintResearch-style wide orbs (8/6/6/6/2) are possible too. */
const ORB_DEF=[1.5,1.5,1.2,1.2,1.0,0.8,0.8,0.8,0.8,0.8,0.8,0.8,0.8];
const defCfg={A:'mer',B:'mar',mode:'transit',geo:true,days:45,labels:true,bands:true,on:true,
 asp:{0:1,1:1,2:1,3:1,4:1},natal:0,fixed:0,lw:1,
 orbs:{},cols:{},hud:true,hist:true,fut:true,lpos:'top',retro:false,bgA:12,tsz:11,engine:'exact'};
const cfg=Object.assign({},defCfg,LS('egx_as',{}));
delete cfg.orb;
cfg.orbs=Object.assign({},cfg.orbs||{});cfg.cols=Object.assign({},cfg.cols||{});
const orbOf=ai=>Math.min(15,Math.max(0.1,+cfg.orbs[ai]||ORB_DEF[ai]||1));
/* "زي PyraTime": their mean-longitude model (L0 + n*days since 2000-01-01 12:00 UTC, their published
   table), no perturbation terms, no root-finding - a marker sits on the first bar inside the orb.
   Approximation by construction: good to a few tenths of a degree, not to the minute. */
const PYRA={sun:[280.460,0.9856474],moon:[218.316,13.1763965],mer:[252.251,4.0923344],ven:[181.980,1.6021305],
 mar:[355.433,0.5240330],jup:[34.351,0.0830853],sat:[50.077,0.0334442],ura:[314.055,0.0117258],
 nep:[304.349,0.0059813],plu:[238.929,0.0039640]};
function lonPyra(t,id){const c=PYRA[id];if(!c)return null;const d=(t*1000-946728000000)/86400000;return ((c[0]+c[1]*d)%360+360)%360}
const pyraSep=(a,b,t)=>{const x=lonPyra(t,a),y=lonPyra(t,b);if(x==null||y==null)return null;
 return Math.abs((((x-y+540)%360)+360)%360-180)};
const fmtA=a=>{const v=+a.toFixed(2);return Number.isInteger(v)?String(v):v.toFixed(2)};
const colOf=ai=>cfg.cols[ai]||ASPCOL[ai%ASPCOL.length];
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
/* retrograde = longitude falling over the last day (Sun, Moon, Earth and the mean nodes are skipped) */
function isRetro(id,t,geo){
 if(['sun','moon','ear','nn','ns'].includes(id))return false;
 let d=lon(t,id,geo)-lon(t-86400,id,geo);d=((d+540)%360+360)%360-180;return d<0}
function degenerate(){return cfg.A===cfg.B||((cfg.A==='nn'||cfg.A==='ns')&&(cfg.B==='nn'||cfg.B==='ns'))}
let evCache={key:'',ev:[]};
function events(){ if(cfg.engine==='pyra')return eventsPyra();
 const G=build();if(!G||degenerate())return[];
 const ekey=cache.key+'|'+JSON.stringify(cfg.orbs)+'|'+JSON.stringify(cfg.cols)+'|'+cfg.retro+'|'+JSON.stringify(cfg.asp);
 if(evCache.key===ekey)return evCache.ev;
 const {T,LA,LB}=G,lastT=S.bars[S.bars.length-1].time,out=[],pair=pairLabel();
 ASP.forEach((a,ai)=>{
  if(!cfg.asp[ai])return;
  const angle=a[1],lim=orbOf(ai);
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
   if(r.orb>lim)continue;
   const t=r.t,orbv=r.orb;
   const actual=sa(t);
   if(cfg.retro&&(isRetro(cfg.A,t,!!cfg.geo)||(cfg.mode==='transit'&&isRetro(cfg.B,t,!!cfg.geo)))){continue}
   let i0=i,i1=i;   /* orb window, for the translucent band */
   while(i0>0&&orb(i0-1)<=lim)i0--;
   while(i1<T.length-1&&orb(i1+1)<=lim)i1++;
   out.push({ai,g:a[0],nm:a[2],angle,t,orb:orbv,actual,pair,bias:BIAS[ai]||0,
             future:t>lastT,t0:T[i0],t1:T[i1],col:colOf(ai)});
  }});
 out.sort((p,q)=>p.t-q.t);evCache={key:ekey,ev:out};return out}

/* bar-by-bar detection on PyraTime's own mean longitudes: fire on the first bar inside the per-aspect orb */
function eventsPyra(){
 const B=S.bars;if(!B.length||degenerate())return[];
 if(!PYRA[cfg.A]||!PYRA[cfg.B]||cfg.mode!=='transit'){return[]}
 const key='pyra|'+[S.sym,S.tf,B.length,B[B.length-1].time,cfg.A,cfg.B,cfg.days,JSON.stringify(cfg.orbs),JSON.stringify(cfg.asp)].join('|');
 if(evCache.key===key)return evCache.ev;
 const st=S.step||86400,lastT=B[B.length-1].time,T=B.map(b=>b.time);
 const nf=Math.min(2000,Math.max(0,Math.round((cfg.days||45)*86400/st)));
 for(let j=1;j<=nf;j++)T.push(lastT+j*st);
 const pair=pairLabel(),out=[];
 ASP.forEach((a,ai)=>{
  if(!cfg.asp[ai])return;
  const ang=a[1],lim=orbOf(ai);let prev=null;
  for(let i=0;i<T.length;i++){
   const s=pyraSep(cfg.A,cfg.B,T[i]);if(s==null)break;
   const d=Math.abs(s-ang),inOrb=d<=lim,was=prev!=null&&Math.abs(prev-ang)<=lim;
   if(inOrb&&!was&&prev!=null){
    out.push({ai,g:a[0],nm:a[2],angle:ang,t:T[i],orb:d,actual:s,pair,bias:BIAS[ai]||0,
      future:T[i]>lastT,t0:T[i],t1:T[i],col:colOf(ai)});
   }
   prev=s;
  }
 });
 out.sort((p,q)=>p.t-q.t);evCache={key,ev:out};return out}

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
const fmtFull=t=>{const d=new Date(t*1000);return d.toLocaleDateString('ar-EG',{day:'numeric',month:'long',year:'numeric'})+' · '+d.toLocaleTimeString('ar-EG',{hour:'2-digit',minute:'2-digit'})};
let lastDraw={M:null,ev:[],W:0,H:0};
function draw(c){
 lastDraw={M:null,ev:[],W:0,H:0};
 if(!on()||!S.bars.length)return;
 const ev=events();if(!ev.length)return;
 const M=xmap();if(!M)return;
 const W=paneW(),H=paneH();
 c.save();c.beginPath();c.rect(0,0,W,H);c.clip();
 /* orb bands first (behind the lines) */
 if(cfg.bands)for(const e of ev){
  if(e.future?!cfg.fut:!cfg.hist)continue;
  const x0=M.x(e.t0),x1=M.x(e.t1);
  if(x1<0||x0>W)continue;
  c.globalAlpha=Math.max(0,Math.min(1,(cfg.bgA==null?12:cfg.bgA)/100));c.fillStyle=e.col;c.fillRect(Math.min(x0,x1),0,Math.max(1,Math.abs(x1-x0)),H);c.globalAlpha=1}
 /* full-height vertical lines + label chips (history on top rows, future on bottom rows) */
 c.font=(cfg.tsz||11)+'px system-ui';c.textBaseline='middle';
 const rows=cfg.lpos==='bottom'?[[H-12,H-30],[48,66]]:[[48,66],[H-12,H-30]],seen=[];
 for(const e of ev){
  if(e.future?!cfg.fut:!cfg.hist)continue;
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
   const txt=cfg.engine==='pyra'
    ? tag+' · '+e.pair+' '+e.g+' '+e.nm+' · '+e.actual.toFixed(2)+'° (Δ '+e.orb.toFixed(2)+')'
    : tag+' · '+e.pair+' '+e.g+' '+e.nm+' '+fmtA(e.angle)+'° (Δ '+e.orb.toFixed(2)+')'+(e.orb<0.05?' [دقيق]':'');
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
 lastDraw={M,ev,W,H};
 if(cfg.hud!==false)drawInfo(c,W,ev);
 updPanel(ev)}
/* top-right strip: pair, next aspect, countdown, bias (the TradingView look) */
function drawInfo(c,W,ev){
 const lastBar=S.bars.length?S.bars[S.bars.length-1].time:0;
 const nx=ev.find(e=>e.t>=lastBar);
 if(!nx)return;
 const A=BID[cfg.A],B=BID[cfg.B];
 const days=Math.max(0,(nx.t-lastBar)/86400);
 const cols=[['الزوج',(A?A[1]:'?')+' ⇄ '+(B?B[1]:'?')],
  ['الجانب القادم',nx.g+' '+nx.nm+' · '+(cfg.engine==='pyra'?nx.actual.toFixed(2)+'°':fmtA(nx.angle)+'°')],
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
#aspanel .disc{color:#8b95a5;font-size:11px;line-height:1.5}
#aspop{position:absolute;display:none;z-index:40;direction:rtl;text-align:right;width:310px;background:#1e222df7;border:1px solid #363a45;border-radius:8px;padding:8px 10px;font:12px/1.65 system-ui;color:#d1d4dc;box-shadow:0 8px 24px #0009;pointer-events:auto}`;document.head.appendChild(css);
const box=document.createElement('div');box.id='aspanel';
box.innerHTML=`<div class="hd"><span>🪐 فواصل زمنية بالكواكب</span><button class="ab" id="asmin">—</button></div><div id="asbody">
<div class="sec">النمط</div>
<div><button class="ab" data-mode="transit">عبور</button><button class="ab" data-mode="natal">ميلاد</button><button class="ab" data-mode="fixed">نقطة ثابتة</button></div>
<div class="sec">طريقة الحساب</div>
<div><button class="ab" id="aseng-exact">حساب دقيق (عندنا)</button><button class="ab" id="aseng-pyra">زي PyraTime</button></div>
<div id="asengnote" class="disc" style="margin:2px 0 4px"></div>
<div class="sec">الكوكبين</div>
<div>A <select id="asA"></select> &nbsp; B <select id="asB"></select></div>
<div style="margin:4px 0"><button class="ab" id="asgeo">من الأرض (Geo)</button><button class="ab" id="ashel">من الشمس (Helio)</button><button class="ab" id="asswap">⇄ تبديل</button></div>
<div id="asnatal" style="margin:4px 0;display:none">
<div class="sec">تاريخ B (ميلاد / نقطة)</div>
<select id="aspreset"></select>
<div style="margin-top:3px"><input type="datetime-local" id="asdt"></div></div>
<div id="asfixed" style="margin:4px 0;display:none"><div class="sec">درجة B الثابتة (0-360)</div><input type="number" id="asdeg" min="0" max="360" step="0.1"></div>
<div class="sec">الجوانب (اضغط للتفعيل)</div><div id="asasp"></div>
<div style="margin:4px 0">مدى المستقبل <input type="number" id="asdays" min="1" max="365" step="1"> يوم &nbsp; <button class="ab" id="asorbreset" title="أورب PyraTime الافتراضي">↺ أورب افتراضي</button></div>
<div class="sec">العرض</div>
<div style="margin:4px 0;line-height:1.9"><label><input type="checkbox" id="aslab"> أسماء الخطوط</label> <label><input type="checkbox" id="asband"> نطاق الأورب</label> <label><input type="checkbox" id="ashud"> لوحة الجانب القادم</label><br>
<label><input type="checkbox" id="ashist"> الخطوط السابقة</label> <label><input type="checkbox" id="asfut"> الخطوط المستقبلية</label> <label><input type="checkbox" id="asretro"> تجاهل لو كوكب راجع</label></div>
<div style="margin:4px 0">مكان الأسماء <select id="aslpos"><option value="top">فوق للسابق</option><option value="bottom">تحت للسابق</option></select> &nbsp; حجم الخط <select id="astsz"><option>9</option><option>10</option><option>11</option><option>12</option><option>13</option><option>14</option></select></div>
<div style="margin:4px 0">شفافية النطاق % <input type="number" id="asbga" min="0" max="60" step="1"> &nbsp; سُمك الخط <input type="number" id="aslw" min="1" max="4" step="1"></div>
<div style="margin:4px 0"><button class="ab" id="asgo">⏭ روح للمستقبل</button></div>
<div class="sec" id="assum"></div>
<div id="asmm" style="margin:5px 0;padding:5px 6px;background:#2a2e39;border-radius:5px;font-size:11px;line-height:1.6"></div>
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
 $('asasp').innerHTML=ASP.map((a,i)=>`<div style="display:flex;align-items:center;gap:4px;margin:2px 0"><button class="ch${cfg.asp[i]?' on':''}" data-a="${i}" title="${a[2]} ${+a[1].toFixed(2)}°">${a[0]}</button><span style="width:78px;color:#9aa4b2">${a[2]}</span>أورب± <input type="number" class="aso" data-i="${i}" min="0.1" max="15" step="0.1" value="${orbOf(i)}" style="width:54px"> <input type="color" class="asc" data-i="${i}" value="${colOf(i)}" style="width:26px;height:20px;padding:0;border:0;background:none"></div>`).join('')}
function syncUI(){
 box.style.display=on()?'block':'none';
 selA.value=cfg.A;selB.value=cfg.B;
 box.querySelectorAll('[data-mode]').forEach(b=>b.classList.toggle('on',cfg.mode===b.dataset.mode));
 $('asgeo').classList.toggle('on',!!cfg.geo);$('ashel').classList.toggle('on',!cfg.geo);
 $('asnatal').style.display=cfg.mode==='natal'?'block':'none';
 $('asfixed').style.display=cfg.mode==='fixed'?'block':'none';
 $('asdt').value=cfg.natal?localStr(cfg.natal):'';
 $('asdeg').value=cfg.fixed||'';
 $('aseng-exact').classList.toggle('on',cfg.engine!=='pyra');$('aseng-pyra').classList.toggle('on',cfg.engine==='pyra');
 $('asengnote').innerHTML=cfg.engine==='pyra'
  ? '<span style="color:#f5a623">وضع تقريبي زي PyraTime: العلامة على أول شمعة جوه الأورب، والرقم هو الفصل عند الشمعة. مش توقيت دقيق.</span>'
  : 'العلامة على اللحظة الدقيقة (جذر تقاطعي للدقيقة)، والرقم هو زاوية الجانب.';
 $('asdays').value=cfg.days;$('ashud').checked=cfg.hud!==false;$('ashist').checked=cfg.hist!==false;$('asfut').checked=cfg.fut!==false;$('asretro').checked=!!cfg.retro;$('aslpos').value=cfg.lpos||'top';$('astsz').value=String(cfg.tsz||11);$('asbga').value=cfg.bgA==null?12:cfg.bgA;$('aslw').value=cfg.lw||1;
 $('aslab').checked=!!cfg.labels;$('asband').checked=!!cfg.bands;
 aspChips();updPanel(events());dirty=true}
function updPanel(ev){
 const A=BID[cfg.A],B=BID[cfg.B];
 if(!ev)ev=[];
 const nowT=S.bars.length?S.bars[S.bars.length-1].time:0;
 const nxt=ev.filter(e=>e.t>=nowT).slice(0,8);
 const frame=cfg.geo?'من الأرض':'من الشمس';
 $('assum').innerHTML=`A: <b style="color:#d1d4dc">${A?A[1]:'-'}</b> · B: <b style="color:#d1d4dc">${B?B[1]:'-'}</b> · ${frame} · ${cfg.mode==='transit'?'عبور':cfg.mode==='natal'?'ميلاد':'نقطة ثابتة'} · أورب ${ASP.map((a,i)=>cfg.asp[i]?a[0]+orbOf(i):'').filter(Boolean).join(' ')}`;
 let h='<tr><th>الجانب</th><th>التاريخ</th><th>الأورب</th></tr>';
 if(degenerate())h+='<tr><td colspan="3" style="color:#f5a623">الزوج ده ثابت (نفس الجرم أو العقدتين) — مش هيدي فواصل</td></tr>';
 else if(!nxt.length)h+='<tr><td colspan="3" style="color:#8b95a5">مفيش جوانب جوه الأورب في المدى ده</td></tr>';
 for(const e of nxt)h+=`<tr data-t="${e.t}" style="cursor:pointer" title="اضغط للتفاصيل والتوقع"><td style="color:${e.col}">${e.g} ${e.nm}${BIAS[e.ai]?(BIAS[e.ai]>0?' · صاعد':' · هابط'):''}</td><td>${e.future?fmtDT(e.t):fmtD(e.t)}</td><td>${e.orb.toFixed(2)}°</td></tr>`;
 $('astbl').innerHTML=h;
 const mm=$('asmm');if(mm)mm.innerHTML=mmLine();
 if(window.__as)window.__as._ev=ev}

/* ---- click / hover a marker: pair, crossing, exact time, direction, our measured expectation ---- */
const pop=document.createElement('div');pop.id='aspop';
$('chartwrap').appendChild(pop);
let pinned=null,hoverT=null;
function hidePop(){pop.style.display='none';pinned=null;hoverT=null}
function expLine(a,b,angle){
 const r=EXP[a+'-'+b+'@'+angle]||EXP[b+'-'+a+'@'+angle];
 if(!r)return '<span style="color:#8b95a5">مفيش ميزة مقاسة عندنا للتركيبة دي — عدد الأحداث قليل جدًا فمعملناش لها باك تست.</span>';
 const sig=r.p<0.05
  ? `<b style="color:${r.r<0?'#ef9a9a':'#a5d6a7'}">ميل ${r.r<0?'سلبي':'موجب'} وp&lt;0.05 في العينة دي</b> (عينة صغيرة، in-sample)`
  : '<b>مش معنوي (p≥0.05)</b> — مفيش ميزة واضحة نقدر نبني عليها';
 return `n=${r.n} حدث · متوسط 5 أيام بعد الحدث <b>${r.r>0?'+':''}${r.r}%</b> مقابل خط أساس ${r.b>0?'+':''}${r.b}% · p=${r.p}<br>${sig}`;
}
function popHtml(e){
 const A=BID[cfg.A],B=BID[cfg.B],d=new Date(e.t*1000);
 const tstr=d.toLocaleDateString('ar-EG',{weekday:'long',day:'2-digit',month:'long',year:'numeric'})+' · '+
  d.toLocaleTimeString('ar-EG',{hour:'2-digit',minute:'2-digit'});
 return `<div style="display:flex;justify-content:space-between;align-items:center;gap:10px;margin-bottom:5px">
  <b style="color:${e.col};font-size:13px">${e.g} ${e.nm} ${e.actual.toFixed(2)}°</b>
  <button id="aspopx" title="إغلاق" style="background:#2a2e39;border:1px solid #363a45;color:#d1d4dc;border-radius:4px;padding:0 6px;cursor:pointer;line-height:18px">×</button></div>
 <div><b>${A?A[1]:'?'} – ${B?B[1]:'?'}</b> · ${cfg.mode==='transit'?'عبور (الاثنين في وقت الشمعة)':cfg.mode==='natal'?'ميلاد (B مثبت)':'نقطة ثابتة (B مثبت)'} · ${cfg.geo?'من الأرض':'من الشمس'}</div>
 <div>الوقت الدقيق: <b>${tstr}</b> بتوقيت جهازك${e.future?' · <span style="color:#f5a623">لم يحصل بعد</span>':''}</div>
 <div>الميل الفلكي: <b style="color:${e.col}">${BIAS_AR[BIAS[e.ai]||0]}</b> · الأورب Δ ${e.orb.toFixed(2)}°${e.orb<0.05?' <b>[دقيق]</b>':''}</div>
 <div style="margin-top:6px;border-top:1px solid #2a2e39;padding-top:6px">توقعنا من الباك تست (الذهب اليومي 2011–2026):<br>${expLine(cfg.A,cfg.B,e.angle)}</div>
 <div style="margin-top:5px;color:#8b95a5;font-size:11px">وسم صاعد/هابط عرف فلكي مش تنبؤ مؤكد · القياس in-sample على الذهب بس · مش توصية</div>`;
}
function placePop(x,y){
 const wrap=$('chartwrap'),W=wrap.clientWidth,H=wrap.clientHeight,pw=pop.offsetWidth||300,ph=pop.offsetHeight||170;
 pop.style.left=Math.max(6,Math.min(x+14,W-pw-8))+'px';
 pop.style.top=Math.max(6,Math.min(y+10,H-ph-8))+'px';
 pop.style.display='block'}
function showPop(e,x,y,isPin){
 pop.innerHTML=popHtml(e);placePop(x,y);
 const xb=$('aspopx');if(xb)xb.onclick=ev=>{ev.stopPropagation();hidePop()};
 pinned=isPin?e.t:null;hoverT=e.t;
 if(window.__as)window.__as._pop=e.t}
function nearMarker(cx,cy){
 const M=lastDraw.M;if(!M)return null;
 let best=null,bd=1e9;
 for(const e of lastDraw.ev){
  const x=M.x(e.t);if(x==null)continue;
  const d=Math.abs(x-cx);
  if(d<8&&d<bd){bd=d;best={e,x}}}
 return best}
function wrapXY(ev){
 const r=$('chartwrap').getBoundingClientRect();
 return {x:ev.clientX-r.left,y:ev.clientY-r.top}}
let downXY=null;
const wrapEl=$('chartwrap');
wrapEl.addEventListener('mousedown',ev=>{downXY={x:ev.clientX,y:ev.clientY}},true);
wrapEl.addEventListener('mousemove',ev=>{
 if(!on())return;
 const p=wrapXY(ev),hit=nearMarker(p.x,p.y);
 wrapEl.style.cursor=hit?'pointer':'';
 if(pinned)return;
 if(hit){if(hoverT!==hit.e.t)showPop(hit.e,hit.x,p.y,false)}
 else if(hoverT!==null){hidePop()}
},true);
wrapEl.addEventListener('click',ev=>{
 if(!on())return;
 const p=wrapXY(ev),hit=nearMarker(p.x,p.y);
 if(!hit){if(pinned)hidePop();return}
 if(downXY&&(Math.abs(ev.clientX-downXY.x)>5||Math.abs(ev.clientY-downXY.y)>5))return;
 ev.stopPropagation();ev.preventDefault();
 showPop(hit.e,hit.x,p.y,true);
},true);
document.addEventListener('keydown',ev=>{if(ev.key==='Escape'&&pop.style.display==='block')hidePop()});

/* ---- next Mercury-Mars conjunction (the event we track on gold) ---- */
let mmCache={key:'',v:null};
function nextMM(){
 const last=S.bars.length?S.bars[S.bars.length-1].time:Math.round(Date.now()/1000);
 if(mmCache.key===last)return mmCache.v;
 const f=t=>Math.abs(sep(lon(t,'mer',true),lon(t,'mar',true)));
 const STEP=21600;let p2=null,p1=null,res=null;
 for(let t=last;t<=last+5*365*86400;t+=STEP){
  const o=f(t);
  if(p1!==null&&p2!==null&&p1<=p2&&p1<=o){
   const r=refine(t-2*STEP,t,f);
   if(r.orb<1.5&&r.t>last){res=r.t;break}}
  p2=p1;p1=o}
 mmCache={key:last,v:res};return res}
function mmLine(){
 const t=nextMM();
 if(!t)return '<b>☌ عطارد – المريخ</b>: مفيش اقتران في الخمس سنين الجاية';
 const nowT=S.bars.length?S.bars[S.bars.length-1].time:Math.round(Date.now()/1000);
 const dd=Math.round((t-nowT)/86400);
 return `<div><b>☌ عطارد – المريخ</b> <span style="color:#8b95a5">· متابعة الذهب</span></div>
 <div><b>${fmtFull(t)}</b> · بعد ${dd} يوم</div>
 <div style="color:#8b95a5;margin-top:2px">${expLine('mer','mar',0)}</div>`}

/* ---- UI events ---- */
box.addEventListener('click',e=>{
 const t=e.target.closest('button');if(!t)return;
 if(t.dataset.a!=null){const i=+t.dataset.a;cfg.asp[i]=cfg.asp[i]?0:1;save();cache.key='';syncUI();return}
 if(t.dataset.mode){cfg.mode=t.dataset.mode;save();cache.key='';syncUI();return}
 if(t.id==='aseng-exact'||t.id==='aseng-pyra'){cfg.engine=t.id==='aseng-pyra'?'pyra':'exact';save();evCache.key='';syncUI();dirty=true;return}
 if(t.id==='asgeo'){cfg.geo=true;save();cache.key='';syncUI();return}
 if(t.id==='ashel'){cfg.geo=false;save();cache.key='';syncUI();return}
 if(t.id==='asswap'){const a=cfg.A;cfg.A=cfg.B;cfg.B=a;save();cache.key='';syncUI();return}
 if(t.id==='asgo'){const n=S.bars.length;if(n){ts().setVisibleLogicalRange({from:n-70,to:n+futureSlots()});dirty=true}return}
 if(t.id==='asmin'){const b=$('asbody');b.style.display=b.style.display==='none'?'block':'none'}});
$('astbl').addEventListener('click',ev=>{
 const tr=ev.target.closest('tr');if(!tr||!tr.dataset.t)return;
 const t=+tr.dataset.t,e=(window.__as&&window.__as._ev||[]).find(z=>z.t===t);
 if(!e)return;
 const M=lastDraw.M,x=M?M.x(e.t):null,W=$('chartwrap').clientWidth;
 showPop(e,x==null||x<0||x>W?W/2:x,90,true)});
selA.onchange=()=>{cfg.A=selA.value;save();cache.key='';syncUI()};
selB.onchange=()=>{cfg.B=selB.value;save();cache.key='';syncUI()};
pre.onchange=()=>{const v=pre.value;
 if(!v){if(S.bars.length)cfg.natal=S.bars[0].time}
 else{const d=new Date(v);if(!isNaN(d))cfg.natal=Math.round(d.getTime()/1000)}
 save();cache.key='';syncUI()};
$('asdt').onchange=e=>{const d=new Date(e.target.value);if(!isNaN(d)){cfg.natal=Math.round(d.getTime()/1000);save();cache.key='';syncUI()}};
$('asdeg').onchange=e=>{cfg.fixed=Math.max(0,Math.min(360,+e.target.value||0));save();cache.key='';syncUI()};
$('asasp').addEventListener('change',e=>{const t=e.target,i=+t.dataset.i;
 if(t.classList.contains('aso')){cfg.orbs[i]=Math.max(0.1,Math.min(15,+t.value||ORB_DEF[i]));save();evCache.key='';syncUI()}
 else if(t.classList.contains('asc')){cfg.cols[i]=t.value;save();evCache.key='';syncUI()}});
$('asorbreset').onclick=()=>{cfg.orbs={};cfg.cols={};save();evCache.key='';syncUI()};
$('ashud').onchange=e=>{cfg.hud=e.target.checked;save();dirty=true};
$('ashist').onchange=e=>{cfg.hist=e.target.checked;save();dirty=true};
$('asfut').onchange=e=>{cfg.fut=e.target.checked;save();dirty=true};
$('asretro').onchange=e=>{cfg.retro=e.target.checked;save();evCache.key='';syncUI()};
$('aslpos').onchange=e=>{cfg.lpos=e.target.value;save();dirty=true};
$('astsz').onchange=e=>{cfg.tsz=+e.target.value;save();dirty=true};
$('asbga').onchange=e=>{cfg.bgA=Math.max(0,Math.min(60,+e.target.value||0));save();dirty=true};
$('aslw').onchange=e=>{cfg.lw=Math.max(1,Math.min(4,+e.target.value||1));save();dirty=true};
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
window.__as={cfg,lon,sep,events,times,EXP,popHtml,nextMM,mmLine,showPop,expLine,build:()=>build(),findAspect:(a,b,angle,t0,t1,geo)=>{const f=t=>Math.abs(sep(lon(t,a,geo===undefined?true:geo),lon(t,b,geo===undefined?true:geo))-angle);return refine(t0,t1,f)}};
})();
