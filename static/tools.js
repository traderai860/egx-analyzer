/* TradingView-style drawing toolbar: grouped flyouts, favorites bar, Fib and Gann tools */
(function(){
const XD=window.XD={types:{}};
const PHI=1.618033988749895;
const LCOL={0:'#787b86',.236:'#f23645',.25:'#f23645',.382:'#ff9800',.5:'#4caf50',.618:'#089981',.75:'#089981',.786:'#00bcd4',1:'#787b86',1.272:'#2962ff',1.382:'#2962ff',1.618:'#2962ff',2:'#9c27b0',2.618:'#f23645',3:'#9c27b0',3.618:'#9c27b0',4.236:'#e91e63'};
let CUR=null;
const lc=l=>(CUR&&CUR[l])||LCOL[l]||'#787b86';
const xL=l=>{const f=Math.floor(l),x0=ts().logicalToCoordinate(f);if(l===f)return x0;const x1=ts().logicalToCoordinate(f+1);return x0==null||x1==null?null:x0+(x1-x0)*(l-f)};

/* ---- pen: one drawing routine serves both painting and hit-testing ---- */
function pen(c,rec,base){const segs=[],rings=[],fills=[];
 const P={segs,rings,fills,
 line(x1,y1,x2,y2,o){if(![x1,y1,x2,y2].every(isFinite))return;if(rec){segs.push([x1,y1,x2,y2]);return}o=o||{};
  c.save();c.strokeStyle=o.col||base.col;c.lineWidth=o.w||base.w;c.setLineDash(o.dash||[]);c.globalAlpha=o.a==null?1:o.a;c.beginPath();c.moveTo(x1,y1);c.lineTo(x2,y2);c.stroke();c.restore()},
 ray(a,b,o){const dx=b.x-a.x,dy=b.y-a.y;if(!dx&&!dy)return;const e=ext(a,b,false);P.line(e[0].x,e[0].y,e[1].x,e[1].y,o)},
 poly(pts,o){o=o||{};if(rec){if(o.fill)fills.push(pts.map(p=>[p.x,p.y]));for(let i=1;i<pts.length;i++)segs.push([pts[i-1].x,pts[i-1].y,pts[i].x,pts[i].y]);if(o.close&&pts.length>2)segs.push([pts[pts.length-1].x,pts[pts.length-1].y,pts[0].x,pts[0].y]);return}
  if(pts.some(p=>!isFinite(p.x)||!isFinite(p.y)))return;
  c.save();c.setLineDash(o.dash||[]);c.beginPath();pts.forEach((p,i)=>i?c.lineTo(p.x,p.y):c.moveTo(p.x,p.y));if(o.close)c.closePath();
  if(o.fill){c.globalAlpha=o.fa==null?.1:o.fa;c.fillStyle=o.fill;c.fill()}
  if(!o.nostroke){c.globalAlpha=o.a==null?1:o.a;c.strokeStyle=o.col||base.col;c.lineWidth=o.w||base.w;c.stroke()}c.restore()},
 circle(cx,cy,r,o){o=o||{};if(!(r>0)||r>1e5||!isFinite(cx+cy))return;if(rec){rings.push([cx,cy,r]);return}
  c.save();c.beginPath();c.arc(cx,cy,r,0,7);if(o.fill){c.globalAlpha=o.fa==null?.05:o.fa;c.fillStyle=o.fill;c.fill()}
  c.globalAlpha=o.a==null?1:o.a;c.strokeStyle=o.col||base.col;c.lineWidth=o.w||base.w;c.setLineDash(o.dash||[]);c.stroke();c.restore()},
 arc(cx,cy,r,a0,a1,o){o=o||{};if(!(r>0)||r>1e5||!isFinite(cx+cy))return;
  if(rec){const n=Math.max(8,Math.ceil(Math.abs(a1-a0)*14));let px=null,py=null;for(let i=0;i<=n;i++){const a=a0+(a1-a0)*i/n,x=cx+r*Math.cos(a),y=cy+r*Math.sin(a);if(px!=null)segs.push([px,py,x,y]);px=x;py=y}return}
  c.save();c.beginPath();c.arc(cx,cy,r,Math.min(a0,a1),Math.max(a0,a1));c.globalAlpha=o.a==null?1:o.a;c.strokeStyle=o.col||base.col;c.lineWidth=o.w||base.w;c.setLineDash(o.dash||[]);c.stroke();c.restore()},
 label(s,x,y,bg,fg){if(rec||!isFinite(x+y))return;c.save();c.font='12px system-ui';const w=c.measureText(s).width+12;c.fillStyle=bg||base.col;c.globalAlpha=.92;c.fillRect(x,y-10,w,20);c.globalAlpha=1;c.fillStyle=fg||'#fff';c.fillText(s,x+6,y+4);c.restore()},
 tbox(s,x,y,bg,fg){let w=s.length*7.5+16;if(rec){segs.push([x,y-16,x+w,y-16],[x+w,y-16,x+w,y+6],[x+w,y+6,x,y+6],[x,y+6,x,y-16],[x,y-16,x+w,y+6],[x,y+6,x+w,y-16],[x,y-5,x+w,y-5]);return w}
  c.save();c.font='bold 13px system-ui';w=c.measureText(s).width+16;c.fillStyle=bg||base.col;c.globalAlpha=.95;c.fillRect(x,y-16,w,22);c.globalAlpha=1;c.fillStyle=fg||'#fff';c.fillText(s,x+8,y);c.restore();return w},
 text(s,x,y,col,al){if(rec||!isFinite(x+y))return;c.save();c.font='11px system-ui';c.fillStyle=col||base.col;c.textAlign=al||'left';c.fillText(s,x,y);c.restore()}};
 return P}
const THIN=1;
const DASH={d:[6,4],o:[2,3]};
let CS=null;
const ld=l=>(CS&&DASH[CS[l]])||undefined;
const SQO={n:8,grid:1,diag:1,circ:1,bg:1,cmaj:'#2962ff',cmin:'#787b86',cdia:'#ff9800',ccir:'#00bcd4'};
const DEFO=window.__lvopt={fib:{bg:1,lab:1,pr:1},fibext:{bg:1,lab:1,pr:1},fibchannel:{bg:1,lab:1},fibfan:{lab:1},fibcircles:{bg:1,lab:1},gannbox:{bg:1,lab:1,diag:1},gannfan:{bg:0,lab:1,pr:1},gannsq:Object.assign({cross:1},SQO),gannsqfix:SQO};
const OPT=(k,d)=>Object.assign({},DEFO[k],window.LVO?LVO(k,d):{});
const LVN=(k,L,d)=>{const r=window.LVS?LVS(k,L.map(l=>[l,lc(l)]),d):L.map(l=>[l,lc(l)]);CUR={};CS={};r.forEach(([l,c,s])=>{CUR[l]=c;CS[l]=s});return r.map(x=>x[0])};
const lbl=(o,l,pr)=>{const a=[];if(o.lab)a.push(fmtl(l));if(o.pr&&pr!=null)a.push(o.lab?`(${f(pr)})`:f(pr));return a.join(' ')};
const fmtl=l=>String(+l.toFixed(3));

function reg(id,def){XD.types[id]=def;NEED[id]=def.n}
const padPts=(d,n)=>{const a=d.pts.slice();while(a.length<n)a.push(a[a.length-1]);return a};
XD.draw=function(c,d,q0,sel){const T=XD.types[d.type],q=q0.slice();while(q.length<T.n)q.push(q[q.length-1]);
 CUR=null;CS=null;const P=pen(c,false,{col:d.color||'#2962ff',w:d.lw||2});c.save();c.setLineDash([]);T.draw(P,d,q,padPts(d,T.n));c.restore();
 if(sel){q0.forEach(p=>{c.fillStyle='#131722';c.strokeStyle=d.color||'#2962ff';c.lineWidth=2;c.beginPath();c.arc(p.x,p.y,5,0,7);c.fill();c.stroke()});
  if(d.type==='longpos'||d.type==='shortpos'){const hp=posStopHandle(d,q0);if(hp){c.fillStyle='#131722';c.strokeStyle='#ef5350';c.lineWidth=2;c.beginPath();c.arc(hp.x,hp.y,5,0,7);c.fill();c.stroke()}}}};
const dseg2=(x,y,s)=>{const dx=s[2]-s[0],dy=s[3]-s[1],l=dx*dx+dy*dy;let t=l?((x-s[0])*dx+(y-s[1])*dy)/l:0;t=Math.max(0,Math.min(1,t));return Math.hypot(x-(s[0]+t*dx),y-(s[1]+t*dy))};
const inPoly2=(x,y,vs)=>{let c=false;for(let i=0,j=vs.length-1;i<vs.length;j=i++){const[a,b]=vs[i],[u,v]=vs[j];if((b>y)!==(v>y)&&x<(u-a)*(y-b)/(v-b)+a)c=!c}return c};
function posStopHandle(d,q0){const pts=padPts(d,2),ep=pts[0].p,tp=pts[1].p,sp=d.stop!=null?d.stop:ep-(tp-ep)/2,y=Y(sp);if(y==null)return null;const x=Math.max(Math.max(q0[0].x,q0[1].x),Math.min(q0[0].x,q0[1].x)+60);return{x,y}}
XD.hit=function(d,q0,x,y){if(d.id===D.sel){if(d.type==='longpos'||d.type==='shortpos'){const hp=posStopHandle(d,q0);if(hp&&Math.hypot(x-hp.x,y-hp.y)<=9)return{h:'stop'}}
 for(let i=0;i<q0.length;i++)if(Math.hypot(x-q0[i].x,y-q0[i].y)<=9)return{h:i}}
 const T=XD.types[d.type],q=q0.slice();while(q.length<T.n)q.push(q[q.length-1]);
 CUR=null;CS=null;const P=pen(null,true,{col:'',w:1});T.draw(P,d,q,padPts(d,T.n));
 for(const s of P.segs)if(dseg2(x,y,s)<=7)return{b:1};
 for(const r of P.rings)if(Math.abs(Math.hypot(x-r[0],y-r[1])-r[2])<=7)return{b:1};
 for(const fp of P.fills)if(inPoly2(x,y,fp))return{b:1};
 return null};

const W=()=>paneW(),H=()=>paneH();
const FIBL=[0,.236,.382,.5,.618,.786,1,1.618,2.618,3.618,4.236];
const FEXT=[0,.236,.382,.5,.618,.786,1,1.272,1.618,2.618,3.618,4.236],FCHAN=[0,.236,.382,.5,.618,.786,1,1.618,2.618];
const FANL=[.25,.382,.5,.618,.75,1];
const CIRL=[.236,.382,.5,.618,.786,1,1.618,2.618];

/* ---- Fibonacci tools ---- */
reg('fibext',{n:3,draw(P,d,q,p){const[a,b,c]=p,[qa,qb,qc]=q,x1=qc.x,x2=x1+Math.max(140,Math.abs(qb.x-qa.x)),L=LVN('fibext',FEXT,d),o=OPT('fibext',d);
 P.line(qa.x,qa.y,qb.x,qb.y,{col:'#787b86',dash:[4,4],w:THIN});P.line(qb.x,qb.y,qc.x,qc.y,{col:'#787b86',dash:[4,4],w:THIN});
 let py=null;L.forEach(l=>{const pr=c.p+(b.p-a.p)*l,y=Y(pr);if(y==null)return;
  if(py!=null&&o.bg)P.poly([{x:x1,y:py},{x:x2,y:py},{x:x2,y},{x:x1,y}],{fill:lc(l),fa:.07,nostroke:true});
  P.line(x1,y,x2,y,{col:lc(l),w:THIN,dash:ld(l)});P.text(lbl(o,l,pr),x1+4,y-3,lc(l));py=y})}});
reg('fibchannel',{n:3,draw(P,d,q){const[qa,qb,qc]=q,dxx=qb.x-qa.x||1e-6,ya=qa.y+(qb.y-qa.y)*(qc.x-qa.x)/dxx,dy=qc.y-ya,L=LVN('fibchannel',FCHAN,d),oo=OPT('fibchannel',d);
 let prev=null;L.forEach(l=>{const o=dy*l;
  if(prev!=null&&oo.bg)P.poly([{x:qa.x,y:qa.y+prev},{x:qb.x,y:qb.y+prev},{x:qb.x,y:qb.y+o},{x:qa.x,y:qa.y+o}],{fill:lc(l),fa:.07,nostroke:true,close:true});
  P.line(qa.x,qa.y+o,qb.x,qb.y+o,{col:lc(l),w:l===0||l===1?2:THIN,dash:ld(l)});P.text(oo.lab?fmtl(l):'',qb.x+4,qb.y+o+3,lc(l));prev=o})}});
reg('fibtime',{n:2,draw(P,d,q,p){const la=t2l(p[0].t),lb=t2l(p[1].t),u=lb-la;if(Math.abs(u)<1e-6)return;
 P.line(q[0].x,q[0].y,q[1].x,q[0].y,{col:'#787b86',dash:[4,4],w:THIN});
 let px=null;[0,1,2,3,5,8,13,21,34,55,89].forEach((n,i)=>{const x=xL(la+n*u);if(x==null)return;
  if(px!=null&&i%2===0)P.poly([{x:px,y:0},{x,y:0},{x,y:H()},{x:px,y:H()}],{fill:'#2962ff',fa:.05,nostroke:true});
  P.line(x,0,x,H(),{col:n===0||n===1?'#787b86':'#2962ff',w:THIN});P.text(String(n),x+3,14,'#b2b5be');px=x})}});
reg('fibtimeext',{n:3,draw(P,d,q,p){const la=t2l(p[0].t),lb=t2l(p[1].t),lcc=t2l(p[2].t),u=lb-la;if(Math.abs(u)<1e-6)return;
 P.line(q[0].x,q[0].y,q[1].x,q[1].y,{col:'#787b86',dash:[4,4],w:THIN});P.line(q[1].x,q[1].y,q[2].x,q[2].y,{col:'#787b86',dash:[4,4],w:THIN});
 [0,.382,.5,.618,1,1.382,1.618,2,2.618,3,4.236].forEach(l=>{const x=xL(lcc+u*l);if(x==null)return;P.line(x,0,x,H(),{col:lc(l),w:THIN});P.text(fmtl(l),x+3,14,lc(l))})}});
reg('fibfan',{n:2,draw(P,d,q){const[a,b]=q,dx=b.x-a.x,dy=b.y-a.y;
 P.poly([a,{x:b.x,y:a.y},b,{x:a.x,y:b.y}],{col:'#787b86',dash:[3,4],w:THIN,close:true});
 const o=OPT('fibfan',d);LVN('fibfan',FANL,d).forEach(l=>{const c=lc(l),dd=ld(l);
  P.ray(a,{x:b.x,y:a.y+dy*l},{col:c,w:THIN,dash:dd});P.ray(a,{x:a.x+dx*l,y:b.y},{col:c,w:THIN,dash:dd});
  if(o.lab){P.text(fmtl(l),b.x+4,a.y+dy*l+3,c);P.text(fmtl(l),a.x+dx*l-6,b.y+(dy>=0?12:-4),c)}});
 P.ray(a,b,{col:'#787b86',w:THIN})}});
reg('fibcircles',{n:2,draw(P,d,q){const[a,b]=q,cx=(a.x+b.x)/2,cy=(a.y+b.y)/2,r0=Math.hypot(b.x-a.x,b.y-a.y)/2;
 P.line(a.x,a.y,b.x,b.y,{col:'#787b86',dash:[4,4],w:THIN});
 const o=OPT('fibcircles',d),CL=LVN('fibcircles',CIRL,d);
 CL.forEach(l=>P.circle(cx,cy,r0*l,{col:lc(l),w:THIN,fill:o.bg?lc(l):undefined,fa:.03,dash:ld(l)}));
 if(o.lab)CL.forEach(l=>P.text(fmtl(l),cx+r0*l+3,cy-3,lc(l)))}});
reg('fibspiral',{n:2,draw(P,d,q){const[a,b]=q,r0=Math.hypot(b.x-a.x,b.y-a.y);if(r0<2)return;const th0=Math.atan2(b.y-a.y,b.x-a.x),pts=[];
 for(let th=th0-5*Math.PI;th<=th0+1.5*Math.PI;th+=.06){const r=r0*Math.pow(PHI,(th-th0)*2/Math.PI);if(r>6000)break;pts.push({x:a.x+r*Math.cos(th),y:a.y+r*Math.sin(th)})}
 P.poly(pts,{});P.line(a.x,a.y,b.x,b.y,{col:'#787b86',dash:[4,4],w:THIN})}});
reg('fibarcs',{n:2,draw(P,d,q){const[a,b]=q,r0=Math.hypot(b.x-a.x,b.y-a.y),th=Math.atan2(a.y-b.y,a.x-b.x);
 P.line(a.x,a.y,b.x,b.y,{col:'#787b86',dash:[4,4],w:THIN});
 [.236,.382,.5,.618,.786,1,1.382,1.618,2].forEach(l=>{P.arc(b.x,b.y,r0*l,th-Math.PI/2,th+Math.PI/2,{col:lc(l),w:THIN});P.text(fmtl(l),b.x+r0*l*Math.cos(th)-4,b.y+r0*l*Math.sin(th)-4,lc(l))})}});
reg('fibwedge',{n:3,draw(P,d,q){const[a,b,c]=q,r0=Math.hypot(b.x-a.x,b.y-a.y),t1=Math.atan2(b.y-a.y,b.x-a.x);let dt=Math.atan2(c.y-a.y,c.x-a.x)-t1;dt=((dt+3*Math.PI)%(2*Math.PI))-Math.PI;const t2=t1+dt,rm=r0*2.618;
 P.line(a.x,a.y,a.x+rm*Math.cos(t1),a.y+rm*Math.sin(t1),{col:'#787b86',w:THIN});P.line(a.x,a.y,a.x+rm*Math.cos(t2),a.y+rm*Math.sin(t2),{col:'#787b86',w:THIN});
 [.236,.382,.5,.618,.786,1,1.618,2.618].forEach(l=>{P.arc(a.x,a.y,r0*l,Math.min(t1,t2),Math.max(t1,t2),{col:lc(l),w:THIN});P.text(fmtl(l),a.x+r0*l*Math.cos(t1)+3,a.y+r0*l*Math.sin(t1)-3,lc(l))})}});
reg('pitchfan',{n:3,draw(P,d,q){const[a,b,c]=q,L=[0,.236,.382,.5,.618,.786,1],far=l=>{const p={x:b.x+(c.x-b.x)*l,y:b.y+(c.y-b.y)*l},dx=p.x-a.x,dy=p.y-a.y,m=Math.hypot(dx,dy)||1;return{x:a.x+dx*3000/m,y:a.y+dy*3000/m}};
 P.line(b.x,b.y,c.x,c.y,{col:'#787b86',dash:[4,4],w:THIN});
 for(let i=1;i<L.length;i++)P.poly([a,far(L[i-1]),far(L[i])],{fill:lc(L[i]),fa:.05,nostroke:true});
 L.forEach(l=>{const e=far(l);P.line(a.x,a.y,e.x,e.y,{col:lc(l),w:THIN});const p={x:b.x+(c.x-b.x)*l,y:b.y+(c.y-b.y)*l};P.text(fmtl(l),p.x+4,p.y-3,lc(l))})}});

/* ---- Gann tools ---- */
const GL0=[0,.25,.382,.5,.618,.75,1];
const D_=window.__lvdef=window.__lvdef||{};[['fibext',FEXT],['fibchannel',FCHAN],['fibfan',FANL],['fibcircles',CIRL],['gannbox',GL0]].forEach(([k,L])=>D_[k]=L.map(l=>[l,lc(l)]));
reg('gannbox',{n:2,draw(P,d,q){const o=OPT('gannbox',d),GL=LVN('gannbox',GL0,d),[a,b]=q,x1=a.x,y1=a.y,x2=b.x,y2=b.y,X_=l=>x1+(x2-x1)*l,Y_=l=>y1+(y2-y1)*l;
 if(o.bg)for(let i=1;i<GL.length;i++)P.poly([{x:X_(GL[i-1]),y:y1},{x:X_(GL[i]),y:y1},{x:X_(GL[i]),y:y2},{x:X_(GL[i-1]),y:y2}],{fill:lc(GL[i]),fa:i%2?.07:.03,nostroke:true});
 GL.forEach(l=>{P.line(x1,Y_(l),x2,Y_(l),{col:lc(l),w:THIN,dash:ld(l)});P.line(X_(l),y1,X_(l),y2,{col:lc(l),w:THIN,dash:ld(l)});
  if(o.lab){P.text(fmtl(l),x1-4,Y_(l)+3,lc(l),'right');P.text(fmtl(l),X_(l)-6,y1-4,lc(l))}});
 if(o.diag)[.25,.5,.75].forEach(l=>{P.line(x1,y1,x2,Y_(l),{col:'#9c27b0',a:.7,w:THIN});P.line(x1,y1,X_(l),y2,{col:'#9c27b0',a:.7,w:THIN});P.line(x2,y2,x1,Y_(1-l),{col:'#00bcd4',a:.7,w:THIN});P.line(x2,y2,X_(1-l),y1,{col:'#00bcd4',a:.7,w:THIN})});
 P.line(x1,y1,x2,y2,{col:'#ff9800',w:2});P.line(x1,y2,x2,y1,{col:'#ff9800',w:2})}});
reg('gannsq',{n:2,draw(P,d,q){const o=OPT('gannsq',d),[a,b]=q,x1=a.x,y1=a.y,x2=b.x,y2=b.y,N=Math.max(2,Math.min(24,Math.round(o.n)||8)),X_=l=>x1+(x2-x1)*l,Y_=l=>y1+(y2-y1)*l;
 if(o.grid)for(let i=0;i<=N;i++){const l=i/N,mj=i%2===0,gc=mj?o.cmaj:o.cmin;P.line(x1,Y_(l),x2,Y_(l),{col:gc,w:THIN,a:mj?1:.5});P.line(X_(l),y1,X_(l),y2,{col:gc,w:THIN,a:mj?1:.5})}
 P.poly([a,{x:x2,y:y1},b,{x:x1,y:y2}],{col:d.color||'#2962ff',w:2,close:true,fill:o.bg?(d.color||'#2962ff'):undefined,fa:.04});
 if(o.diag){P.line(x1,y1,x2,y2,{col:o.cdia,w:2});P.line(x1,y2,x2,y1,{col:o.cdia,w:2})}
 const cx=(x1+x2)/2,cy=(y1+y2)/2,rx=Math.abs(x2-x1)/2,ry=Math.abs(y2-y1)/2;
 if(rx>1&&ry>1){const pts=[];for(let t=0;t<=6.3;t+=.1)pts.push({x:cx+rx*Math.cos(t),y:cy+ry*Math.sin(t)});if(o.circ)P.poly(pts,{col:o.ccir,w:THIN})}
 if(o.cross){P.line(x1,cy,x2,cy,{col:'#f23645',w:THIN});P.line(cx,y1,cx,y2,{col:'#f23645',w:THIN})}}});
reg('gannsqfix',{n:2,draw(P,d,q){const o=OPT('gannsqfix',d),[a,b]=q,s=Math.max(Math.abs(b.x-a.x),Math.abs(b.y-a.y)),sx=b.x>=a.x?1:-1,sy=b.y>=a.y?1:-1,x1=a.x,y1=a.y,x2=a.x+sx*s,y2=a.y+sy*s,N=Math.max(2,Math.min(24,Math.round(o.n)||8)),X_=l=>x1+(x2-x1)*l,Y_=l=>y1+(y2-y1)*l;
 if(o.grid)for(let i=0;i<=N;i++){const l=i/N,mj=i%2===0,gc=mj?o.cmaj:o.cmin;P.line(x1,Y_(l),x2,Y_(l),{col:gc,w:THIN,a:mj?1:.5});P.line(X_(l),y1,X_(l),y2,{col:gc,w:THIN,a:mj?1:.5})}
 P.poly([{x:x1,y:y1},{x:x2,y:y1},{x:x2,y:y2},{x:x1,y:y2}],{col:d.color||'#2962ff',w:2,close:true,fill:o.bg?(d.color||'#2962ff'):undefined,fa:.04});
 if(o.diag){P.line(x1,y1,x2,y2,{col:o.cdia,w:2});P.line(x1,y2,x2,y1,{col:o.cdia,w:2})}
 if(o.circ)P.circle((x1+x2)/2,(y1+y2)/2,s/2,{col:o.ccir,w:THIN})}});
const GFAN=[[8,1,'#f23645'],[4,1,'#ff9800'],[3,1,'#ffeb3b'],[2,1,'#4caf50'],[1,1,'#2962ff'],[1,2,'#00bcd4'],[1,3,'#9c27b0'],[1,4,'#e91e63'],[1,8,'#787b86']];
D_.gannfan=GFAN;
const inkOn=c=>{const m=/^#([0-9a-f]{6})$/i.exec(c||'');if(!m)return '#fff';const n=parseInt(m[1],16);return (0.299*(n>>16)+0.587*((n>>8)&255)+0.114*(n&255))>150?'#000':'#fff'};
reg('gannfan',{n:2,draw(P,d,q){const[a,b]=q,dx=b.x-a.x,dy=b.y-a.y;if(Math.abs(dx)<1e-6)return;const dir=dx>0?1:-1,base=dy/dx,labs=[],ln=[],o=OPT('gannfan',d),far=5000;
 (window.LVS?LVS('gannfan',GFAN,d):GFAN).forEach(([u,v,col,ls])=>{const sl=base*u/v;ln.push({sl,col});P.line(a.x,a.y,a.x+dir*far,a.y+dir*far*sl,{col,w:u===1&&v===1?2:THIN,dash:DASH[ls]});
  if(!o.lab&&!o.pr)return;
  const txt=`${fmtl(u)}x${fmtl(v)}`,w0=(o.lab?txt.length*7:0)+(o.pr?78:0)+12,ex=dir>0?W()-6:6;let lx=ex,ly=a.y+(ex-a.x)*sl;
  const lo=14,hi=H()-14;if(ly<lo||ly>hi){ly=Math.max(lo,Math.min(hi,ly));lx=Math.abs(sl)>1e-6?a.x+(ly-a.y)/sl:ex}
  labs.push({txt,col,x:Math.max(4,Math.min(W()-w0-4,dir>0?lx-w0:lx)),y:ly})});
 if(o.bg){ln.sort((m,n)=>m.sl-n.sl);for(let i=1;i<ln.length;i++)P.poly([a,{x:a.x+dir*far,y:a.y+dir*far*ln[i-1].sl},{x:a.x+dir*far,y:a.y+dir*far*ln[i].sl}],{fill:ln[i].col,fa:.06,nostroke:true})}
 labs.sort((m,n)=>m.y-n.y);for(let i=1;i<labs.length;i++)if(labs[i].y-labs[i-1].y<21)labs[i].y=labs[i-1].y+21;
 labs.forEach(l=>{const pr=o.pr?toP(l.y):null,s=(o.lab?l.txt:'')+(pr==null?'':(o.lab?'  ':'')+f(pr));if(s)P.label(s,l.x,l.y,l.col,inkOn(l.col))})}});


/* ---- batch 2: lines, channels, pitchforks ---- */
ONE.push('crossline');
reg('crossline',{n:1,draw(P,d,q){P.line(0,q[0].y,W(),q[0].y);P.line(q[0].x,0,q[0].x,H())}});
reg('infoline',{n:2,draw(P,d,q,p){const[a,b]=q;P.line(a.x,a.y,b.x,b.y);
 const dp=p[1].p-p[0].p,pc=dp/p[0].p*100,bars=Math.round(t2l(p[1].t)-t2l(p[0].t)),ang=-Math.atan2(b.y-a.y,b.x-a.x)*180/Math.PI;
 P.label(`${dp>=0?'+':''}${f(dp)} (${pc>=0?'+':''}${pc.toFixed(2)}%)  ${bars} bars  ${ang.toFixed(0)}\u00B0`,(a.x+b.x)/2+8,(a.y+b.y)/2-14,'#363a45')}});
reg('trendangle',{n:2,draw(P,d,q){const[a,b]=q,ang=-Math.atan2(b.y-a.y,b.x-a.x),r=Math.min(60,Math.hypot(b.x-a.x,b.y-a.y)/2);
 P.line(a.x,a.y,b.x,b.y);P.line(a.x,a.y,a.x+Math.max(80,Math.abs(b.x-a.x)),a.y,{col:'#787b86',dash:[4,4],w:THIN});
 if(r>8)P.arc(a.x,a.y,r,Math.min(0,-ang),Math.max(0,-ang),{col:'#787b86',w:THIN});
 P.text((ang*180/Math.PI).toFixed(1)+'\u00B0',a.x+r+6,a.y-6,'#d1d4dc')}});
reg('regtrend',{n:2,draw(P,d,q,p){let l0=Math.round(t2l(p[0].t)),l1=Math.round(t2l(p[1].t));if(l0>l1)[l0,l1]=[l1,l0];l0=Math.max(0,l0);l1=Math.min(S.bars.length-1,l1);
 if(l1-l0<1){P.line(q[0].x,q[0].y,q[1].x,q[1].y);return}
 let sx=0,sy=0,sxx=0,sxy=0,n=l1-l0+1;for(let i=l0;i<=l1;i++){const x=i-l0,y=S.bars[i].close;sx+=x;sy+=y;sxx+=x*x;sxy+=x*y}
 const m=(n*sxy-sx*sy)/(n*sxx-sx*sx||1),b0=(sy-m*sx)/n;let ss=0;for(let i=l0;i<=l1;i++){const e=S.bars[i].close-(b0+m*(i-l0));ss+=e*e}const sd=Math.sqrt(ss/n);
 const at=(l,k)=>({x:xL(l),y:Y(b0+m*(l-l0)+sd*k)}),A=k=>at(l0,k),B=k=>at(l1,k);
 P.poly([A(2),B(2),B(-2),A(-2)],{fill:d.color||'#2962ff',fa:.07,nostroke:true,close:true});
 P.line(A(0).x,A(0).y,B(0).x,B(0).y,{dash:[5,4]});P.line(A(2).x,A(2).y,B(2).x,B(2).y);P.line(A(-2).x,A(-2).y,B(-2).x,B(-2).y);
 P.line(A(1).x,A(1).y,B(1).x,B(1).y,{w:THIN,a:.5});P.line(A(-1).x,A(-1).y,B(-1).x,B(-1).y,{w:THIN,a:.5})}});
reg('flatchannel',{n:3,draw(P,d,q){const[a,b,c]=q;P.line(a.x,a.y,b.x,b.y);P.line(a.x,c.y,b.x,c.y);
 P.poly([a,b,{x:b.x,y:c.y},{x:a.x,y:c.y}],{fill:d.color||'#2962ff',fa:.1,nostroke:true,close:true})}});
reg('disjoint',{n:4,draw(P,d,q){const[a,b,c,e]=q;P.line(a.x,a.y,b.x,b.y);P.line(c.x,c.y,e.x,e.y);
 P.poly([a,b,e,c],{fill:d.color||'#2962ff',fa:.1,nostroke:true,close:true})}});
function fork(P,d,q,mode){const[a,b,c]=q;let o=a;if(mode==='schiff')o={x:a.x,y:(a.y+b.y)/2};if(mode==='mod')o={x:(a.x+b.x)/2,y:(a.y+b.y)/2};
 const m={x:(b.x+c.x)/2,y:(b.y+c.y)/2},dir={x:m.x-o.x,y:m.y-o.y},L=Math.hypot(dir.x,dir.y);if(L<1e-6)return;
 const far=p=>({x:p.x+dir.x*4000/L,y:p.y+dir.y*4000/L});
 P.line(b.x,b.y,c.x,c.y,{col:'#787b86',dash:[4,4],w:THIN});if(mode!=='orig')P.line(a.x,a.y,b.x,b.y,{col:'#787b86',dash:[2,4],w:THIN});
 P.poly([b,far(b),far(c),c],{fill:d.color||'#2962ff',fa:.06,nostroke:true,close:true});
 P.line(o.x,o.y,far(o).x,far(o).y);
 P.line(b.x,b.y,far(b).x,far(b).y);P.line(c.x,c.y,far(c).x,far(c).y);
 [.5].forEach(k=>{[b,c].forEach(e=>{const p={x:m.x+(e.x-m.x)*k,y:m.y+(e.y-m.y)*k};P.line(p.x,p.y,far(p).x,far(p).y,{col:'#787b86',w:THIN,dash:[5,4]})})})}
reg('pitchfork',{n:3,draw(P,d,q){fork(P,d,q,'orig')}});
reg('schiff',{n:3,draw(P,d,q){fork(P,d,q,'schiff')}});
reg('modschiff',{n:3,draw(P,d,q){fork(P,d,q,'mod')}});


/* ---- batch 3: patterns, forecasting, measure, shapes, annotations ---- */
XD.textTypes=['note','comment','signpost'];
['note','comment','signpost','arrowup','arrowdown','flag','pin','pricelabel'].forEach(t=>ONE.push(t));
/* harmonic ratios of an XABCD, measured the way TradingView's tool measures them: B = AB/XA,
   C = BC/AB, D = CD/BC, and the A-to-D swing against XA (the ratio that names the pattern).
   Screen y is linear in price, so |dy| ratios are price ratios. */
function harmRat(q){const dy=(a,b)=>Math.abs(q[b].y-q[a].y),xa=dy(0,1),ab=dy(1,2),bc=dy(2,3),cd=dy(3,4),ad=dy(1,4);
 return (xa>1e-9&&ab>1e-9&&bc>1e-9)?{b:ab/xa,c:bc/ab,d:cd/bc,dxa:ad/xa}:null}
function harmName(r){if(!r)return'';const near=(v,a,t)=>Math.abs(v-a)<=t;
 if(near(r.b,.618,.05)&&r.c>=.382&&r.c<=.886&&near(r.dxa,.786,.06))return'Gartley';
 if(r.b>=.382&&r.b<=.5&&r.c>=.382&&r.c<=.886&&near(r.dxa,.886,.06))return'Bat';
 if(near(r.b,.786,.05)&&r.c>=.382&&r.c<=.886&&(near(r.dxa,1.272,.08)||near(r.dxa,1.618,.1)))return'Butterfly';
 if(r.b>=.382&&r.b<=.618&&r.c>=.382&&r.c<=.886&&(near(r.dxa,1.618,.1)||near(r.dxa,2.618,.2)))return'Crab';
 if(r.b>=1.13&&r.b<=1.618&&r.c>=1.618&&r.c<=2.24&&r.dxa>=.886&&r.dxa<=1.13)return'Shark';
 return''}
function pattern(P,d,q,letters,fills,dashes){const col=d.color||'#2962ff';
 fills.forEach(t=>P.poly(t.map(i=>q[i]),{fill:col,fa:.12,nostroke:true,close:true}));
 dashes.forEach(([i,j])=>P.line(q[i].x,q[i].y,q[j].x,q[j].y,{dash:[4,4],w:THIN}));
 P.poly(q,{});
 const r=letters.length===5&&letters[0]==='X'?harmRat(q):null,rt=r?[null,null,r.b,r.c,r.d]:null;
 const cy=(q[0].y+q[2].y+q[4].y)/3;
 letters.forEach((l,i)=>{if(!l)return;const s=rt&&rt[i]!=null?l+' '+fmtl(rt[i]):l,y=q[i].y+(q[i].y<cy?-16:16);
  if(r)P.label(s,q[i].x+9,y,col,'#fff');else P.text(s,q[i].x+6,q[i].y-6,'#d1d4dc')});
 if(r){P.label(fmtl(r.dxa),(q[0].x+q[4].x)/2+8,(q[0].y+q[4].y)/2,col,'#fff');
  const nm=harmName(r);if(nm)P.text(nm,q[0].x,q[0].y+(q[0].y<cy?-30:40),'#d1d4dc')}}
reg('xabcd',{n:5,draw(P,d,q){pattern(P,d,q,['X','A','B','C','D'],[[0,1,2],[2,3,4]],[[0,2],[1,3],[2,4],[0,4]])}});
reg('cypher',{n:5,draw(P,d,q){pattern(P,d,q,['X','A','B','C','D'],[[0,1,2],[2,3,4]],[[0,2],[1,3],[2,4],[0,4]])}});
reg('abcd',{n:4,draw(P,d,q){pattern(P,d,q,['A','B','C','D'],[],[[0,2],[1,3]])}});
reg('threedrives',{n:7,draw(P,d,q){pattern(P,d,q,['0','1','2','3','4','5','6'],[],[[1,3],[3,5],[2,4],[4,6]])}});
reg('trianglepattern',{n:4,draw(P,d,q){const[a,b,c,e]=q;P.poly(q,{});P.ray(a,c,{dash:[5,4],w:THIN});P.ray(b,e,{dash:[5,4],w:THIN});['A','B','C','D'].forEach((l,i)=>P.text(l,q[i].x+6,q[i].y-6,'#d1d4dc'))}});
reg('headshoulders',{n:7,draw(P,d,q){const col=d.color||'#2962ff';
 P.poly([q[2],q[3],q[4]],{fill:col,fa:.1,nostroke:true,close:true});P.poly(q,{});
 P.ray(q[2],q[4],{dash:[5,4],w:THIN});P.ray(q[4],q[2],{dash:[5,4],w:THIN});
 P.text('LS',q[1].x-6,q[1].y-8,'#d1d4dc');P.text('Head',q[3].x-10,q[3].y-8,'#d1d4dc');P.text('RS',q[5].x-6,q[5].y-8,'#d1d4dc')}});
const pct=(a,b)=>((b-a)/a*100);
function posBox(P,d,q,p,long){const[a,b]=q,x1=Math.min(a.x,b.x),x2=Math.max(Math.max(a.x,b.x),x1+60),ep=p[0].p,tp=p[1].p,sp=d.stop!=null?d.stop:ep-(tp-ep)/2,ys=Y(sp),rr=Math.abs(ep-sp)>1e-12?Math.abs(tp-ep)/Math.abs(ep-sp):0;
 if(ys==null)return;const ye=a.y,yt=b.y;
 P.poly([{x:x1,y:ye},{x:x2,y:ye},{x:x2,y:yt},{x:x1,y:yt}],{fill:'#26a69a',fa:.22,close:true,col:'#26a69a',w:THIN});
 P.poly([{x:x1,y:ye},{x:x2,y:ye},{x:x2,y:ys},{x:x1,y:ys}],{fill:'#ef5350',fa:.22,close:true,col:'#ef5350',w:THIN});
 P.line(x1,ye,x2,ye,{col:'#d1d4dc',w:THIN});
 P.tbox(`${long?'Long':'Short'} | Target ${f(tp)} (${pct(ep,tp)>=0?'+':''}${pct(ep,tp).toFixed(2)}%)`,x1,yt+(yt<ye?-8:22),'#26a69a');
 P.tbox(`Stop ${f(sp)} (${pct(ep,sp)>=0?'+':''}${pct(ep,sp).toFixed(2)}%)  R/R ${rr.toFixed(1)}`,x1,ys+(ys>ye?22:-8),'#ef5350')}
reg('longpos',{n:2,draw(P,d,q,p){posBox(P,d,q,p,true)}});
reg('shortpos',{n:2,draw(P,d,q,p){posBox(P,d,q,p,false)}});
reg('forecast',{n:2,draw(P,d,q,p){const[a,b]=q,dp=p[1].p-p[0].p,bars=Math.round(t2l(p[1].t)-t2l(p[0].t));
 P.line(a.x,a.y,b.x,b.y,{dash:[6,4]});P.circle(a.x,a.y,4,{fill:d.color||'#2962ff',fa:1});
 P.tbox(`${dp>=0?'+':''}${f(dp)} (${pct(p[0].p,p[1].p).toFixed(2)}%)  ${bars} bars`,b.x+6,b.y+(dp>=0?-4:22),dp>=0?'#26a69a':'#ef5350')}});
function arrowH(P,x,y,ang,sz,col){P.poly([{x,y},{x:x-sz*Math.cos(ang-.45),y:y-sz*Math.sin(ang-.45)},{x:x-sz*Math.cos(ang+.45),y:y-sz*Math.sin(ang+.45)}],{fill:col,fa:1,col,close:true,w:1})}
reg('pricerange',{n:2,draw(P,d,q,p){const[a,b]=q,x1=Math.min(a.x,b.x),x2=Math.max(a.x,b.x)+1,mx=(x1+x2)/2,dp=p[1].p-p[0].p,col=dp>=0?'#2962ff':'#ef5350';
 P.poly([{x:x1,y:a.y},{x:x2,y:a.y},{x:x2,y:b.y},{x:x1,y:b.y}],{fill:col,fa:.1,nostroke:true,close:true});
 P.line(x1,a.y,x2,a.y,{col,w:THIN});P.line(x1,b.y,x2,b.y,{col,w:THIN});P.line(mx,a.y,mx,b.y,{col,w:1.5});arrowH(P,mx,b.y,Math.atan2(b.y-a.y,0),8,col);
 P.tbox(`${dp>=0?'+':''}${f(dp)} (${pct(p[0].p,p[1].p).toFixed(2)}%)`,mx+6,(a.y+b.y)/2+4,col)}});
reg('daterange',{n:2,draw(P,d,q,p){const[a,b]=q,y=(a.y+b.y)/2,bars=Math.round(t2l(p[1].t)-t2l(p[0].t)),col=bars>=0?'#2962ff':'#ef5350',days=Math.abs(p[1].t-p[0].t)/86400;
 P.poly([{x:a.x,y:0},{x:b.x,y:0},{x:b.x,y:H()},{x:a.x,y:H()}],{fill:col,fa:.08,nostroke:true,close:true});
 P.line(a.x,0,a.x,H(),{col,w:THIN});P.line(b.x,0,b.x,H(),{col,w:THIN});P.line(a.x,y,b.x,y,{col,w:1.5});arrowH(P,b.x,y,Math.atan2(0,b.x-a.x),8,col);
 P.tbox(`${bars} bars, ${days<3?(days*24).toFixed(1)+'h':Math.round(days)+'d'}`,(a.x+b.x)/2-40,y-8,col)}});
reg('datepricerange',{n:2,draw(P,d,q,p){const[a,b]=q,dp=p[1].p-p[0].p,bars=Math.round(t2l(p[1].t)-t2l(p[0].t)),col=dp>=0?'#2962ff':'#ef5350',mx=(a.x+b.x)/2,my=(a.y+b.y)/2;
 P.poly([a,{x:b.x,y:a.y},b,{x:a.x,y:b.y}],{fill:col,fa:.12,close:true,col,w:THIN});
 P.line(mx,a.y,mx,b.y,{col,w:1.5});arrowH(P,mx,b.y,Math.atan2(b.y-a.y,0),8,col);P.line(a.x,my,b.x,my,{col,w:1.5});arrowH(P,b.x,my,Math.atan2(0,b.x-a.x),8,col);
 P.tbox(`${dp>=0?'+':''}${f(dp)} (${pct(p[0].p,p[1].p).toFixed(2)}%)  ${bars} bars`,Math.min(a.x,b.x),Math.min(a.y,b.y)-8,col)}});
reg('circle',{n:2,draw(P,d,q){const[a,b]=q;P.circle(a.x,a.y,Math.hypot(b.x-a.x,b.y-a.y),{fill:d.color||'#2962ff',fa:.12})}});
reg('rotrect',{n:3,draw(P,d,q){const[a,b,c]=q,dx=b.x-a.x,dy=b.y-a.y,l=Math.hypot(dx,dy)||1,nx=-dy/l,ny=dx/l,w=(c.x-a.x)*nx+(c.y-a.y)*ny;
 P.poly([a,b,{x:b.x+nx*w,y:b.y+ny*w},{x:a.x+nx*w,y:a.y+ny*w}],{close:true,fill:d.color||'#2962ff',fa:.15})}});
reg('curve',{n:3,draw(P,d,q){const[a,c,b]=q,pts=[];for(let i=0;i<=40;i++){const t=i/40,u=1-t;pts.push({x:u*u*a.x+2*u*t*c.x+t*t*b.x,y:u*u*a.y+2*u*t*c.y+t*t*b.y})}
 P.line(a.x,a.y,c.x,c.y,{col:'#787b86',dash:[3,4],w:THIN,a:.6});P.line(c.x,c.y,b.x,b.y,{col:'#787b86',dash:[3,4],w:THIN,a:.6});P.poly(pts,{})}});
reg('arc',{n:3,draw(P,d,q){const[a,b,c]=q,D2=2*(a.x*(b.y-c.y)+b.x*(c.y-a.y)+c.x*(a.y-b.y));
 if(Math.abs(D2)<1e-6){P.line(a.x,a.y,b.x,b.y);return}
 const ux=((a.x*a.x+a.y*a.y)*(b.y-c.y)+(b.x*b.x+b.y*b.y)*(c.y-a.y)+(c.x*c.x+c.y*c.y)*(a.y-b.y))/D2,uy=((a.x*a.x+a.y*a.y)*(c.x-b.x)+(b.x*b.x+b.y*b.y)*(a.x-c.x)+(c.x*c.x+c.y*c.y)*(b.x-a.x))/D2,r=Math.hypot(a.x-ux,a.y-uy);
 const ta=Math.atan2(a.y-uy,a.x-ux),tc=Math.atan2(c.y-uy,c.x-ux),tb=Math.atan2(b.y-uy,b.x-ux),nm=x=>((x%(2*Math.PI))+2*Math.PI)%(2*Math.PI);
 const dc=nm(tc-ta),db=nm(tb-ta),ccw=dc<=db,span=ccw?db:-(2*Math.PI-db),pts=[];
 for(let i=0;i<=60;i++){const t=ta+span*i/60;pts.push({x:ux+r*Math.cos(t),y:uy+r*Math.sin(t)})}P.poly(pts,{})}});
reg('note',{n:1,draw(P,d,q){const[a]=q;P.line(a.x,a.y,a.x+10,a.y-18,{col:'#f0b90b',w:1.5});P.tbox(d.text||'',a.x+10,a.y-20,'#f0b90b','#131722')}});
reg('comment',{n:1,draw(P,d,q){const[a]=q;P.poly([{x:a.x,y:a.y},{x:a.x+6,y:a.y-14},{x:a.x+16,y:a.y-14}],{fill:d.color||'#2962ff',fa:1,nostroke:true,close:true});P.tbox(d.text||'',a.x+6,a.y-18,d.color||'#2962ff')}});
reg('signpost',{n:1,draw(P,d,q){const[a]=q;P.line(a.x,a.y,a.x,a.y-44,{w:2});P.circle(a.x,a.y,3,{fill:d.color||'#2962ff',fa:1});P.tbox(d.text||'',a.x,a.y-30,d.color||'#2962ff')}});
reg('pricelabel',{n:1,draw(P,d,q,p){const[a]=q;P.line(a.x,a.y,a.x+10,a.y,{w:1.5});P.tbox(f(p[0].p),a.x+10,a.y+4,d.color||'#2962ff')}});
reg('arrowup',{n:1,draw(P,d,q){const[a]=q,col='#26a69a';P.poly([{x:a.x,y:a.y+4},{x:a.x-9,y:a.y+18},{x:a.x-4,y:a.y+18},{x:a.x-4,y:a.y+30},{x:a.x+4,y:a.y+30},{x:a.x+4,y:a.y+18},{x:a.x+9,y:a.y+18}],{fill:col,fa:1,col,close:true,w:1})}});
reg('arrowdown',{n:1,draw(P,d,q){const[a]=q,col='#ef5350';P.poly([{x:a.x,y:a.y-4},{x:a.x-9,y:a.y-18},{x:a.x-4,y:a.y-18},{x:a.x-4,y:a.y-30},{x:a.x+4,y:a.y-30},{x:a.x+4,y:a.y-18},{x:a.x+9,y:a.y-18}],{fill:col,fa:1,col,close:true,w:1})}});
reg('flag',{n:1,draw(P,d,q){const[a]=q;P.line(a.x,a.y,a.x,a.y-30,{w:2});P.poly([{x:a.x,y:a.y-30},{x:a.x+20,y:a.y-24},{x:a.x,y:a.y-16}],{fill:d.color||'#2962ff',fa:1,close:true,w:1})}});
reg('pin',{n:1,draw(P,d,q){const[a]=q,col=d.color||'#2962ff';P.line(a.x,a.y,a.x,a.y-14,{w:1.5});P.circle(a.x,a.y-22,8,{fill:col,fa:1,w:1.5});P.circle(a.x,a.y-22,3,{fill:'#fff',fa:1,col:'#fff',w:1})}});

/* ---- 144-day Gann time cycle: 8 intervals of 18 CALENDAR days from the picked date ----
   Marks at 0/18/36/54/72/90/108/126/144; 0/36/72/108/144 are majors. Because the cycle is in
   calendar dates it lands on the same dates whatever timeframe is open; a mark that falls on a
   non-trading day sits on the next trading bar instead of vanishing. */
const CYCN=[0,18,36,54,72,90,108,126,144],CYCM={0:1,36:1,72:1,108:1,144:1};
const CYCOFF=2*3600; /* Cairo is UTC+2/+3; an hour either way never moves an EGX or crypto bar to another date */
const cycISO=t=>new Date((t+CYCOFF)*1000).toISOString().slice(0,10);
const cycAdd=(iso,n)=>{const y=+iso.slice(0,4),m=+iso.slice(5,7)-1,d=+iso.slice(8,10);return new Date(Date.UTC(y,m,d+n)).toISOString().slice(0,10)};
const cycEpoch=iso=>Date.UTC(+iso.slice(0,4),+iso.slice(5,7)-1,+iso.slice(8,10))/1000-CYCOFF;
const cycWd=iso=>new Date(Date.UTC(+iso.slice(0,4),+iso.slice(5,7)-1,+iso.slice(8,10))).getUTCDay();
function cycIdx(iso){
 const B=(typeof S!=='undefined'&&S.bars)||[];if(!B.length)return null;
 const t0=cycEpoch(iso);let lo=0,hi=B.length-1,ans=-1;
 while(lo<=hi){const mid=(lo+hi)>>1;if(B[mid].time>=t0){ans=mid;hi=mid-1}else lo=mid+1}
 if(ans>=0)return ans;
 let d=cycISO(B[B.length-1].time),n=0; /* بعد آخر شمعة: نعد أيام التداول (الجمعة والسبت أجازة) ونمشي على المحور */
 while(d<iso&&n<400){d=cycAdd(d,1);const w=cycWd(d);if(w!==5&&w!==6)n++}
 return B.length-1+n;
}
window.__cyc={iso:cycISO,add:cycAdd,idx:cycIdx,n:CYCN};
reg('cyc144',{n:1,draw(P,d,q){
 const pt=d.pts&&d.pts[0];if(!pt)return;
 const start=cycISO(pt.t),h=H(),col=d.color||'#2962ff',items=[];
 CYCN.forEach(n=>{const i=cycIdx(cycAdd(start,n));if(i==null)return;const x=xL(i);if(x==null||!isFinite(x))return;items.push({n,x,maj:!!CYCM[n]})});
 if(!items.length)return;
 /* minors first so a major that lands on the same bar stays the stronger line */
 items.slice().sort((a,b)=>a.maj-b.maj).forEach(it=>P.line(it.x,0,it.x,h,{col,w:it.maj?2:1,dash:it.maj?[]:[3,4],a:it.maj?.95:.55}));
 /* labels: marks that share a bar stack in rows instead of printing on top of each other */
 const rows={};
 items.slice().sort((a,b)=>a.x-b.x||a.n-b.n).forEach(it=>{const k=Math.round(it.x);const r=rows[k]=(rows[k]==null?0:rows[k]+1);
  P.label(String(it.n),it.x+2,13+r*17,it.maj?col:'#2a2e39',it.maj?'#fff':'#d1d4dc')});
}});
/* ---- toolbar data ---- */
const ICON={xabcd:'<path d="M3 18l5-12 5 8 4-10 4 14"/>',cypher:'<path d="M3 18l5-12 6 9 3-9 4 12"/>',abcd:'<path d="M3 18l6-11 6 9 6-12"/>',headshoulders:'<path d="M2 17l4-5 3 3 3-9 3 9 3-3 4 5"/>',trianglepattern:'<path d="M3 6l18 4M3 19l18-6M3 6l5 13 6-9 5 3"/>',threedrives:'<path d="M2 19l3-6 2 3 3-8 2 5 3-8 2 6 3-7"/>',longpos:'<rect x="4" y="4" width="16" height="8" opacity=".5"/><rect x="4" y="12" width="16" height="6"/>',shortpos:'<rect x="4" y="12" width="16" height="8" opacity=".5"/><rect x="4" y="6" width="16" height="6"/>',forecast:'<path d="M4 18l8-6 3 2 5-7M20 7h-4M20 7v4"/>',pricerange:'<path d="M5 5h14M5 19h14M12 5v14M9 16l3 3 3-3"/>',daterange:'<path d="M5 5v14M19 5v14M5 12h14M16 9l3 3-3 3"/>',datepricerange:'<rect x="4" y="5" width="16" height="14"/><path d="M12 5v14M4 12h16"/>',circle:'<circle cx="12" cy="12" r="8"/>',rotrect:'<path d="M5 14l9-9 6 6-9 9z"/>',curve:'<path d="M4 19Q12 -2 20 19"/>',arc:'<path d="M4 18a10 10 0 0116 0"/>',note:'<path d="M5 4h14v12H10l-5 4z"/>',comment:'<path d="M4 5h16v11H11l-5 4v-4H4z"/>',signpost:'<path d="M7 21V3M7 5h12l-3 3 3 3H7"/>',pricelabel:'<path d="M3 12l5-5h13v10H8z"/>',arrowup:'<path d="M12 4l7 8h-4v8H9v-8H5z"/>',arrowdown:'<path d="M12 20l7-8h-4V4H9v8H5z"/>',flag:'<path d="M6 21V3M6 4h13l-3 4 3 4H6"/>',pin:'<circle cx="12" cy="9" r="5"/><path d="M12 14v8"/>',
 crossline:'<path d="M3 12h18M12 3v18"/>',path:'<path d="M3 19L9 8l5 6 7-9M21 5h-5M21 5v5"/>',elliott5:'<path d="M2 19L6 9l3 6 3-9 3 9 3-6 4 8"/>',elliott3:'<path d="M3 7l6 11 5-7 7 8"/>',elliotttri:'<path d="M4 5L20 12 4 19z"/><path d="M4 5l9 7-9 7"/>',elliottdbl:'<path d="M2 15L6 7l4 7 4-6 6 9"/>',elliotttpl:'<path d="M2 16L5 8l3 6 3-7 3 8 3-6 5 9"/>',polyline:'<path d="M3 19L9 8l5 6 7-9"/><circle cx="3" cy="19" r="1.3"/><circle cx="9" cy="8" r="1.3"/><circle cx="14" cy="14" r="1.3"/><circle cx="21" cy="5" r="1.3"/>',infoline:'<path d="M4 19L20 5"/><rect x="9" y="4" width="11" height="6" rx="1"/>',trendangle:'<path d="M4 19L19 7M4 19h16"/><path d="M11 19a7 7 0 00-2-5"/>',regtrend:'<path d="M4 17L20 8"/><path d="M4 12L20 3M4 22L20 13" opacity=".6"/>',flatchannel:'<path d="M4 18L16 6M4 21h16"/>',disjoint:'<path d="M3 16L12 6M12 20l9-8"/>',pitchfork:'<path d="M3 18L21 12M9 5l12 7M9 21l12-9"/>',schiff:'<path d="M3 15L21 12M9 5l12 7M9 21l12-9"/><circle cx="3" cy="15" r="1.3"/>',modschiff:'<path d="M6 14L21 12M9 5l12 7M9 21l12-9"/><circle cx="6" cy="14" r="1.3"/>',
 fibext:'<path d="M4 19l5-9 5 5"/><path d="M12 6h8M12 10h8M12 14h8M12 18h8"/>',
 fibchannel:'<path d="M3 18L13 8M6 21L16 11"/><path d="M12 5l9-1M14 9l7 0" opacity=".6"/>',
 fibtime:'<path d="M4 4v16M8 4v16M12 4v16M20 4v16"/>',
 fibtimeext:'<path d="M3 17l5-8 5 5"/><path d="M15 5v14M18 5v14M21 5v14"/>',
 fibfan:'<path d="M4 19L20 5M4 19L20 9M4 19L20 13M4 19L20 17"/>',
 fibcircles:'<circle cx="12" cy="12" r="3"/><circle cx="12" cy="12" r="6"/><circle cx="12" cy="12" r="9"/>',
 fibspiral:'<path d="M12 12c0-1 1-1.5 1.5-1s0 2-1.5 2.5c-2 .5-3.5-1-3-3.5.7-3 5-4 7-1.5 2.5 3-.5 8-5.5 8.5"/>',
 fibarcs:'<path d="M5 20a15 15 0 0115-15M5 20a10 10 0 0110-10M5 20a5 5 0 015-5"/>',
 fibwedge:'<path d="M4 19L20 7M4 19L19 15"/><path d="M12 14a9 9 0 013-6M17 15a14 14 0 00-.5-5"/>',
 pitchfan:'<path d="M4 19L20 4M4 19L20 10M4 19L20 16"/><path d="M20 4v12" stroke-dasharray="2 2"/>',
 gannbox:'<rect x="4" y="4" width="16" height="16"/><path d="M4 4l16 16M4 20L20 4M12 4v16M4 12h16"/>',
 gannsq:'<rect x="4" y="4" width="16" height="16"/><path d="M4 8h16M4 12h16M4 16h16M8 4v16M12 4v16M16 4v16"/>',
 gannsqfix:'<rect x="4" y="4" width="16" height="16"/><path d="M4 4l16 16M4 20L20 4"/><circle cx="12" cy="12" r="8"/>',
 gannfan:'<path d="M4 20L20 4M4 20L20 8M4 20L20 12M4 20L20 16M4 20L16 4M4 20L12 4"/>',
 sq9:'<rect x="4" y="4" width="16" height="16"/><path d="M4 8h16M4 12h16M4 16h16"/><circle cx="4" cy="12" r="1.6"/>',cyc144:'<path d="M4 4v16M8 4v16M12 4v16M16 4v16M20 4v16"/><path d="M4 12h16" opacity=".45"/>'};
const EN={xabcd:'XABCD Pattern',cypher:'Cypher Pattern',abcd:'ABCD Pattern',headshoulders:'Head and Shoulders',trianglepattern:'Triangle Pattern',threedrives:'Three Drives Pattern',longpos:'Long Position',shortpos:'Short Position',forecast:'Forecast',pricerange:'Price Range',daterange:'Date Range',datepricerange:'Date and Price Range',circle:'Circle',rotrect:'Rotated Rectangle',curve:'Curve',arc:'Arc',note:'Note',comment:'Comment',signpost:'Signpost',pricelabel:'Price Label',arrowup:'Arrow Mark Up',arrowdown:'Arrow Mark Down',flag:'Flag Mark',pin:'Pin',crossline:'Cross Line',path:'Path',polyline:'Polyline',elliott5:'Elliott Impulse Wave (12345)',elliott3:'Elliott Correction Wave (ABC)',elliotttri:'Elliott Triangle (ABCDE)',elliottdbl:'Elliott Double Combo (WXY)',elliotttpl:'Elliott Triple Combo (WXYXZ)',infoline:'Info Line',trendangle:'Trend Angle',regtrend:'Regression Trend',flatchannel:'Flat Top/Bottom',disjoint:'Disjoint Channel',pitchfork:'Pitchfork',schiff:'Schiff Pitchfork',modschiff:'Modified Schiff Pitchfork',cursor:'Cursor',trend:'Trend Line',ray:'Ray',extended:'Extended Line',hline:'Horizontal Line',hray:'Horizontal Ray',vline:'Vertical Line',arrow:'Arrow',channel:'Parallel Channel',
 fib:'Fib Retracement',fibext:'Trend-Based Fib Extension',fibchannel:'Fib Channel',fibtime:'Fib Time Zone',fibfan:'Fib Speed Resistance Fan',fibtimeext:'Trend-Based Fib Time',fibcircles:'Fib Circles',fibspiral:'Fib Spiral',fibarcs:'Fib Speed Resistance Arcs',fibwedge:'Fib Wedge',pitchfan:'Pitchfan',
 gannbox:'Gann Box',gannsq:'Gann Square',gannsqfix:'Gann Square Fixed',gannfan:'Gann Fan',sq9:'Gann Square of 9 Angles',cyc144:'144-Day Time Cycle',brush:'Brush',rect:'Rectangle',ellipse:'Ellipse',triangle:'Triangle',text:'Text',emoji:'Emoji',measure:'Measure',zoom:'Zoom In'};
const AR={xabcd:'نموذج XABCD',cypher:'نموذج سايفر',abcd:'نموذج ABCD',headshoulders:'رأس وكتفين',trianglepattern:'نموذج المثلث',threedrives:'نموذج الدفعات الثلاث',longpos:'صفقة شراء',shortpos:'صفقة بيع',forecast:'توقع',pricerange:'نطاق السعر',daterange:'نطاق التاريخ',datepricerange:'نطاق التاريخ والسعر',circle:'دائرة',rotrect:'مستطيل مائل',curve:'منحنى',arc:'قوس',note:'ملاحظة',comment:'تعليق',signpost:'لافتة',pricelabel:'علامة سعر',arrowup:'سهم لأعلى',arrowdown:'سهم لأسفل',flag:'علم',pin:'دبوس',crossline:'خط متقاطع',path:'المسار',polyline:'بولي لاين (خط متعدد)',elliott5:'موجة إليوت دافعة (0-5)',elliott3:'موجة إليوت تصحيحية (ABC)',elliotttri:'مثلث إليوت (ABCDE)',elliottdbl:'إليوت مزدوج (WXY)',elliotttpl:'إليوت ثلاثي (WXYXZ)',infoline:'خط معلومات',trendangle:'زاوية الاتجاه',regtrend:'اتجاه الانحدار',flatchannel:'قناة علوية/سفلية مسطحة',disjoint:'قناة منفصلة',pitchfork:'شوكة أندروز',schiff:'شوكة شيف',modschiff:'شوكة شيف المعدلة',fibext:'امتداد فيبوناتشي (3 نقاط)',fibchannel:'قناة فيبوناتشي',fibtime:'مناطق فيبوناتشي الزمنية',fibtimeext:'زمن فيبوناتشي حسب الاتجاه',fibfan:'مروحة مقاومة السرعة',fibcircles:'دوائر فيبوناتشي',fibspiral:'حلزون فيبوناتشي',fibarcs:'أقواس مقاومة السرعة',fibwedge:'إسفين فيبوناتشي',pitchfan:'مروحة بيتش',gannbox:'صندوق غان',gannsq:'مربع غان',gannsqfix:'مربع غان ثابت',gannfan:'مروحة غان',cyc144:'دورة 144 يوم زمنية'};
const TL={};TOOLS.forEach(t=>{if(t[0]!=='-')TL[t[0]]={name:EN[t[0]]||t[1],ar:t[1],icon:t[2]}});
Object.keys(ICON).forEach(k=>TL[k]={name:EN[k],ar:AR[k],icon:ICON[k]});
TL.fib.name='Fib Retracement';TL.fib.ar='فيبوناتشي ارتداد';
const GROUPS=[
 {id:'cur',tip:'Cursor',secs:[['',['cursor']]]},
 {id:'lines',tip:'Trend Line Tools',secs:[['LINES',['trend','ray','infoline','extended','trendangle','path','polyline','hline','hray','vline','crossline']],['CHANNELS',['channel','regtrend','flatchannel','disjoint']],['PITCHFORKS',['pitchfork','schiff','modschiff']]]},
 {id:'fib',tip:'Gann and Fibonacci Tools',secs:[['FIBONACCI',['fib','fibext','fibchannel','fibtime','fibfan','fibtimeext','fibcircles','fibspiral','fibarcs','fibwedge','pitchfan']],['GANN',['gannbox','gannsq','gannsqfix','gannfan','sq9','cyc144']]]},
 {id:'pat',tip:'Patterns',secs:[['PATTERNS',['xabcd','cypher','headshoulders','abcd','trianglepattern','threedrives']],['ELLIOTT WAVE',['elliott5','elliott3','elliotttri','elliottdbl','elliotttpl']]]},
 {id:'ell',tip:'Elliott Wave — أسماء فقط بدون خطوط','icon':'elliott5',secs:[['ELLIOTT WAVE',['elliott5','elliott3','elliotttri','elliottdbl']]]},
 {id:'proj',tip:'Forecasting and Measurement Tools',secs:[['PROJECTION',['longpos','shortpos','forecast']],['MEASURER',['measure','pricerange','daterange','datepricerange','zoom']]]},
 {id:'shapes',tip:'Brushes and Shapes',secs:[['BRUSHES',['brush']],['SHAPES',['rect','rotrect','circle','ellipse','triangle','arc','curve']]]},
 {id:'text',tip:'Annotation Tools',secs:[['ANNOTATION',['text','note','comment','signpost','pricelabel']],['ICONS',['arrow','arrowup','arrowdown','flag','pin','emoji']]]}];
GROUPS.forEach(g=>{g.tools=[].concat(...g.secs.map(s=>s[1]))});
const UTIL=['undo','redo','magnet','lock','eye','stay','alerts','trash','savefile','loadfile','zoomreset'];
D.stay=LS('egx_stay',true)!==false;
const svg=i=>`<svg viewBox="0 0 24 24">${i}</svg>`;
const GRP=LS('egx_grp',{});
let FAV=LS('egx_favs',['trend','hline','fib','rect','text']);
let FAVSHOW=LS('egx_favshow',true);
const saveFav=()=>{SV('egx_favs',FAV);SV('egx_favshow',FAVSHOW)};
const cur=g=>(GRP[g.id]&&g.tools.includes(GRP[g.id]))?GRP[g.id]:g.tools[0];

/* ---- styles ---- */
const css=document.createElement('style');css.textContent=`
#left{width:54px;min-width:54px}
#left button.grp{width:46px;position:relative;justify-content:flex-start;padding-left:6px}
#left button.grp::after{content:"";position:absolute;right:3px;bottom:5px;border:3px solid transparent;border-bottom-color:currentColor;border-right-color:currentColor;opacity:.6}
#left button.grp .arz{position:absolute;right:0;top:0;width:14px;height:100%}
#flyout{position:fixed;z-index:60;background:#1e222d;border:1px solid #2a2e39;border-radius:8px;padding:6px 0;min-width:270px;max-height:calc(100vh - 16px);overflow-y:auto;box-shadow:0 6px 24px #000b;direction:ltr;display:none}
#flyout .sec{padding:8px 14px 4px;font-size:11px;color:#787b86;font-weight:700;letter-spacing:.6px}
#flyout .it{display:flex;align-items:center;gap:10px;padding:7px 12px;cursor:pointer;color:#d1d4dc}
#flyout .it:hover{background:#2a2e39}
#flyout .it.on{background:#1b2a4d;color:#7fa4ff}
#flyout .it svg{width:22px;height:22px;flex:none;stroke:currentColor;fill:none;stroke-width:1.5;stroke-linecap:round;stroke-linejoin:round}
#flyout .it .nm{flex:1;font-size:13px}#flyout .it .nm small{display:block;color:#787b86;font-size:11px;direction:rtl;text-align:left}
#flyout .it .st{width:26px;height:26px;display:flex;align-items:center;justify-content:center;color:#787b86;font-size:16px;border-radius:5px}
#flyout .it .st:hover{background:#363a45;color:#f0b90b}#flyout .it .st.f{color:#f0b90b}
#favbar{flex:none;z-index:8;display:flex;align-items:center;gap:1px;background:#1e222d;border-top:1px solid #2a2e39;padding:3px 6px;direction:ltr;overflow-x:auto;overflow-y:hidden;max-width:100%;box-sizing:border-box}
#favbar button{flex:none}
#favbar button{width:32px;height:30px;display:flex;align-items:center;justify-content:center;color:#b2b5be;border-radius:5px}
#favbar button:hover{background:#2a2e39;color:#fff}#favbar button.on{background:#1b2a4d;color:#2962ff}
#favbar svg{width:20px;height:20px;stroke:currentColor;fill:none;stroke-width:1.5;stroke-linecap:round;stroke-linejoin:round}
#favbar .x{width:22px;color:#787b86}`;document.head.appendChild(css);

/* ---- toolbar ---- */
const left=$('left');
left.innerHTML=GROUPS.map(g=>{const t=cur(g),multi=g.tools.length>1;
 return `<button class="${multi?'grp':''}" data-g="${g.id}" title="${g.tip}">${svg(TL[t].icon)}${multi?'<span class="arz"></span>':''}</button>`}).join('')
 +'<hr>'+UTIL.map(u=>{const t=TOOLS.find(x=>x[0]===u);return `<button data-u="${u}" title="${t[1]}">${svg(t[2])}</button>`}).join('')
 +'<hr><button data-u="favs" title="Favorites toolbar (إظهار/إخفاء المفضلة)">'+svg('<path d="M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z"/>')+'</button>';
const fly=document.createElement('div');fly.id='flyout';document.body.appendChild(fly);
function pick(t){if(typeof endPath==='function')endPath();D.creating=null;D.tool=t;showEmo(t==='emoji');if(t!=='cursor'){D.sel=null;selUI();if(D.hidden)D.hidden=false}
 const g=GROUPS.find(x=>x.tools.includes(t));if(g){GRP[g.id]=t;SV('egx_grp',GRP);const b=left.querySelector(`[data-g="${g.id}"]`);if(b){b.innerHTML=svg(TL[t].icon)+(g.tools.length>1?'<span class="arz"></span>':'');}}
 toolUI();buildFav();dirty=true}
function openFly(g,btn){const r=btn.getBoundingClientRect();
 let h='';g.secs.forEach(([nm,ids])=>{if(nm)h+=`<div class="sec">${nm}</div>`;
  ids.forEach(id=>{const T=TL[id];h+=`<div class="it${D.tool===id?' on':''}" data-t="${id}">${svg(T.icon)}<div class="nm">${T.name}${T.ar?`<small>${T.ar}</small>`:''}</div><span class="st${FAV.includes(id)?' f':''}" data-s="${id}" title="Add to favorites">${FAV.includes(id)?'★':'☆'}</span></div>`})});
 fly.innerHTML=h;fly.style.display='block';fly.style.left=(r.right+6)+'px';
 const mh=fly.offsetHeight;fly.style.top=Math.max(8,Math.min(r.top,innerHeight-mh-8))+'px';fly.dataset.g=g.id}
const closeFly=()=>{fly.style.display='none'};
fly.addEventListener('click',e=>{const s=e.target.closest('.st');
 if(s){const id=s.dataset.s;FAV=FAV.includes(id)?FAV.filter(x=>x!==id):FAV.concat(id);FAVSHOW=true;saveFav();s.classList.toggle('f',FAV.includes(id));s.textContent=FAV.includes(id)?'★':'☆';buildFav();e.stopPropagation();return}
 const it=e.target.closest('.it');if(it){pick(it.dataset.t);closeFly()}});
document.addEventListener('click',e=>{if(!fly.contains(e.target)&&!e.target.closest('#left'))closeFly()});
let lp=null;
left.addEventListener('pointerdown',e=>{const b=e.target.closest('button[data-g]');if(!b)return;clearTimeout(lp);lp=setTimeout(()=>{lp='fired';openFly(GROUPS.find(x=>x.id===b.dataset.g),b)},480)});
['pointerup','pointercancel','pointerleave'].forEach(ev=>left.addEventListener(ev,()=>{if(lp!=='fired')clearTimeout(lp)}));
left.addEventListener('contextmenu',e=>{const b=e.target.closest('button[data-g]');if(b){e.preventDefault();openFly(GROUPS.find(x=>x.id===b.dataset.g),b)}});
left.addEventListener('click',e=>{const b=e.target.closest('button');if(!b)return;
 if(lp==='fired'){lp=null;return}
 if(b.dataset.g){const g=GROUPS.find(x=>x.id===b.dataset.g),r=b.getBoundingClientRect();
  if(g.tools.length>1&&(e.clientX>r.right-15||fly.style.display==='block'&&fly.dataset.g===g.id)){fly.style.display==='block'&&fly.dataset.g===g.id?closeFly():openFly(g,b);return}
  closeFly();pick(cur(g));return}
 const u=b.dataset.u;if(!u)return;
 if(u==='undo'){undoDr();return}
 else if(u==='redo'){redoDr();return}
 else if(u==='magnet'){D.magnet=!D.magnet;SV('egx_magnet',D.magnet)}
 else if(u==='zoomreset')resetZoom();
 else if(u==='lock')D.locked=!D.locked;
 else if(u==='eye')D.hidden=!D.hidden;
 else if(u==='stay'){D.stay=!D.stay;SV('egx_stay',D.stay);if(typeof toast==='function')toast(D.stay?'🔁 هتفضل في وضع الرسم بعد كل رسمة (Esc للخروج)':'☝️ بعد كل رسمة هترجع للمؤشر')}
 else if(u==='alerts'){ALERTS=!ALERTS;SV('egx_linealerts',ALERTS);if(typeof toast==='function')toast(ALERTS?'🔔 تنبيهات خطوط الرسم: شغالة':'🔕 تنبيهات خطوط الرسم: مقفولة')}
 else if(u==='trash'){if(D.list.length&&confirm('حذف كل الرسومات على هذا السهم؟')){D.list=[];D.sel=null;saveDr();selUI()}}
 else if(u==='savefile'){if(window.EGXBackup)EGXBackup.saveNow();else exportDr()}
 else if(u==='loadfile'){if(window.EGXBackup)EGXBackup.dialog();else $('drfile').click()}
 else if(u==='favs'){FAVSHOW=!FAVSHOW;if(FAVSHOW&&!FAV.length)FAV=['trend','hline','fib','rect','text'];saveFav();buildFav()}
 toolUI();dirty=true});
toolUI=function(){const uo=typeof UNDO!=='undefined'&&UNDO.length>0,re=typeof REDO!=='undefined'&&REDO.length>0;
 [['undobtn',uo],['redobtn',re]].forEach(x=>{const e=document.getElementById(x[0]);if(e)e.disabled=!x[1]});
 left.querySelectorAll('button').forEach(b=>{
  if(b.dataset.u==='undo'){b.disabled=!uo;return}
  if(b.dataset.u==='redo'){b.disabled=!re;return}
  if(b.dataset.g){const g=GROUPS.find(x=>x.id===b.dataset.g);b.classList.toggle('on',g.tools.includes(D.tool)&&!(g.id==='cur'&&D.tool!=='cursor'))}
  else{const u=b.dataset.u;b.classList.toggle('on',(u==='magnet'&&(D.magnet||ctrlDown))||(u==='lock'&&D.locked)||(u==='eye'&&D.hidden)||(u==='stay'&&D.stay)||(u==='favs'&&FAVSHOW)||(u==='alerts'&&typeof ALERTS!=='undefined'&&ALERTS))}});
 $('chartwrap').style.cursor=D.tool==='cursor'?'':'crosshair';
 document.querySelectorAll('#favbar button[data-t]').forEach(b=>b.classList.toggle('on',b.dataset.t===D.tool))};

/* ---- favorites bar ---- */
const fb=document.createElement('div');fb.id='favbar';$('mid').appendChild(fb);
function placeFav(){if(typeof fit==='function')fit()}
function buildFav(){const list=FAV.filter(t=>TL[t]);
 if(!FAVSHOW||!list.length){fb.style.display='none';placeFav();toolUI();return}
 fb.style.display='flex';
 fb.innerHTML=list.map(t=>`<button data-t="${t}" title="${TL[t].name}">${svg(TL[t].icon)}</button>`).join('')+'<button class="x" data-x="1" title="إخفاء">✕</button>';
 placeFav();toolUI()}
fb.addEventListener('click',e=>{const b=e.target.closest('button');if(!b)return;if(b.dataset.x){FAVSHOW=false;saveFav();buildFav();return}pick(b.dataset.t)});
fb.addEventListener('pointerdown',e=>{e.stopPropagation()});
buildFav();toolUI();
window.__tools={TL,GROUPS,pick,XD,get fav(){return FAV}};
})();

;(function(){const s=saveDr,l=loadDr;saveDr=function(){const r=s.apply(this,arguments);toolUI();return r};loadDr=function(){const r=l.apply(this,arguments);toolUI();return r};
 const u=document.getElementById('undobtn'),r=document.getElementById('redobtn');if(u)u.onclick=()=>undoDr();if(r)r.onclick=()=>redoDr();toolUI()})();
