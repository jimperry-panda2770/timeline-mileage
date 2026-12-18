'use strict';
const $=s=>document.querySelector(s);
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const uid=p=>p+Date.now().toString(36)+Math.random().toString(36).slice(2,6);
const today=()=>new Date(Date.now()-new Date().getTimezoneOffset()*6e4).toISOString().slice(0,10);
const fd=d=>d?new Date(d+'T12:00').toLocaleDateString(undefined,{month:'short',day:'numeric',year:'numeric'}):'';
const t12=s=>{const[h,m]=s.split(':').map(Number);return((h+11)%12+1)+':'+String(m).padStart(2,'0')+(h<12?'a':'p')};
const mi=n=>n==null||isNaN(n)?'—':(+n).toFixed(1);
const usd=n=>n==null?'—':'$'+(+n).toFixed(2);
const rnd=(n,k)=>Math.round(n*10**k)/10**k;
const NAMES=['imports','dests','exc','trips','reports','audit','meta'];
const DB={
 open(){return new Promise((ok,no)=>{const q=indexedDB.open('timeline-mileage-db',2);
  q.onupgradeneeded=()=>{const db=q.result;[...db.objectStoreNames].forEach(n=>db.deleteObjectStore(n));NAMES.forEach(n=>db.createObjectStore(n,{keyPath:'id'}))};
  q.onsuccess=()=>{this.db=q.result;ok()};q.onerror=()=>no(q.error)})},
 run(n,m,f){return new Promise((ok,no)=>{const t=this.db.transaction(n,m),r=f(t.objectStore(n));t.oncomplete=()=>ok(r&&r.result);t.onerror=()=>no(t.error)})},
 all(n){return this.run(n,'readonly',s=>s.getAll())},put(n,v){return this.run(n,'readwrite',s=>s.put(v))},
 putMany(n,a){return this.run(n,'readwrite',s=>{a.forEach(v=>s.put(v));return null})},clear(n){return this.run(n,'readwrite',s=>s.clear())}};
const ST={imports:[],dests:[],exc:[],trips:[],reports:[],meta:null};
const UI={view:'home',filter:'todo',q:'',lim:40,from:'',to:'',fmt:'xlsx',cols:null,tpl:'Standard Reimbursement',cl:25};
const COLS=[['dest','Destination',1],['date','Visit date',1],['miles','Distance (reported miles)',1],['dir','Travel direction'],['arrive','Arrival time'],['depart','Departure time'],['purpose','Business purpose'],['rate','Rate per mile'],['amt','Estimated reimbursement'],['map','Google Maps link'],['actual','Actual miles'],['src','Mileage source'],['short','Shortest recorded miles'],['detour','Detour miles'],['dwhy','Detour reason'],['comment','Comments'],['pass','Passenger confirmed'],['conf','Match confidence']];
const TPL={'Standard Reimbursement':['dest','date','dir','purpose','miles','rate','amt','comment'],'Detailed Reimbursement':['dest','date','dir','arrive','depart','purpose','miles','rate','amt','map','actual','src','short','detour','dwhy','comment'],'Audit Report':COLS.map(c=>c[0]),'Personal Review':['dest','date','dir','miles','actual','src','short','detour','dwhy','conf','comment']};
const DW=['Construction','Road closure','Traffic restrictions','Weather','Employer-directed route','Other business reason','Other'];
const STL={suggested:'Suggested',review:'Requires review',confirmed:'Confirmed',excluded:'Excluded',reported:'Reported'};
const DEF=()=>({id:'settings',home:null,homeOk:false,basis:'actual',rateType:'IRS',dec:1,detourPct:15,anomalyPct:20,clusterM:500,matchM:150,email:'',cc:'',lastBackup:null,templates:{},
 rates:[['2024-01-01',.67,'IRS Notice 2024-08'],['2025-01-01',.70,'IRS IR-2024-312'],['2026-01-01',.725,'IRS Notice 2026-10'],['2026-07-01',.76,'IRS IR-2026-29, mid-year increase']].map(r=>({from:r[0],rate:r[1],type:'IRS',note:r[2]}))});
async function load(){await DB.open();for(const n of['imports','dests','exc','trips','reports'])ST[n]=await DB.all(n);const m=await DB.all('meta');ST.meta=m[0]||DEF();if(!m[0])await DB.put('meta',ST.meta);
 if(navigator.storage&&navigator.storage.persist)navigator.storage.persist()}
const saveMeta=()=>DB.put('meta',ST.meta);
const audit=(action,ref,desc,before,after)=>DB.put('audit',{id:uid('a'),ts:new Date().toISOString(),action,ref,desc,before,after});
async function edit(o,store,f,v,desc){const b=o[f];if(b===v)return;o[f]=v;await DB.put(store,o);await audit('edit:'+f,o.id,desc||f,b,v)}
const D=id=>ST.dests.find(d=>d.id===id)||{name:'',placeIds:[],lat:0,lng:0};
const T=id=>ST.trips.find(t=>t.id===id);
const rateFor=(d,ty)=>{ty=ty||ST.meta.rateType;const r=ST.meta.rates.filter(x=>x.type===ty&&x.from<=d).sort((a,b)=>a.from<b.from?-1:1);return r.length?r[r.length-1].rate:null};
const mapUrl=(la,ln,p)=>'https://www.google.com/maps/search/?api=1&query='+la+','+ln+(p&&/^ChIJ/.test(p)&&!/^ChIJAAAAAAAAAAAR/.test(p)?'&query_place_id='+encodeURIComponent(p):'');
const srcLbl=t=>t.est?'Calculated estimate':t.manualMi!=null?'Manually verified':t.actualMi!=null?'Timeline recorded':'Missing';

/* ---- destinations ---- */
function matchDest(s){for(const d of ST.dests){if(d.status==='merged')continue;if((s.pid&&d.placeIds.includes(s.pid))||hav([d.lat,d.lng],s.pos)<=ST.meta.matchM)return d}return null}
function cands(){const by={};
 for(const x of ST.exc)for(const s of x.stops)if(!matchDest(s)){const k=s.pid||'c'+s.pos.map(v=>v.toFixed(3));(by[k]=by[k]||[]).push(s)}
 const cl=Object.values(by).map(a=>({pids:a[0].pid?[a[0].pid]:[],pos:a[0].pos,n:a.length,last:a.map(s=>s.date).sort().pop()})).sort((a,b)=>b.n-a.n),out=[];
 for(const c of cl){const m=out.find(o=>hav(o.pos,c.pos)<=ST.meta.clusterM);if(m){m.n+=c.n;m.pids.push(...c.pids);if(c.last>m.last)m.last=c.last}else out.push(c)}
 return out.map((c,i)=>({...c,i}))}

/* ---- leg building ---- */
async function rebuild(){const M=ST.meta;if(!M.home)return 0;const hp=[M.home.lat,M.home.lng],idx=new Map(ST.trips.map(t=>[t.x+'|'+t.dest+'|'+t.dir,t])),ch=[];let made=0;
 for(const x of ST.exc){
  const hits=x.stops.map(s=>({s,d:matchDest(s)})).filter(h=>h.d&&h.d.status==='approved');
  hits.forEach((h,k)=>{const{s,d}=h,multi=hits.length>1,last=k===hits.length-1,pT=k?hits[k-1].s.t1:-Infinity,nT=last?Infinity:hits[k+1].s.t0;
   for(const dir of last?['out','ret']:['out']){
    const acts=dir==='out'?x.acts.filter(a=>a.t0>=pT-12e4&&a.t1<=s.t0+12e4):x.acts.filter(a=>a.t0>=s.t1-12e4&&a.t1<=nT+12e4);
    const nS=dir==='out'?x.stops.filter(o=>o!==s&&o.t1<=s.t0&&o.t0>=pT).length:x.stops.filter(o=>o!==s&&o.t0>=s.t1&&o.t1<=nT).length;
    let tent=false,why='',conf='low',m=null;
    if(!acts.length){tent=true;why='No matching Timeline vehicle activity was found for this leg.'}
    else if(dir==='ret'&&acts[acts.length-1].d1!==s.date){tent=true;why='The Timeline shows the drive home ending on a different calendar day.'}
    if(tent)why+=' The customer may have traveled with another driver, or the Timeline may not have captured it.';
    else{m=acts.reduce((a,b)=>a+b.m,0)/1609.344;const f=acts[0],l=acts[acts.length-1],o=dir==='out',
     sd=hav(f.s,o?hp:s.pos),ed=hav(l.e,o?s.pos:hp),gap=Math.round(o?(s.t0-l.t1)/6e4:(f.t0-s.t1)/6e4);
     conf=multi||s.prob<.3||sd>3000||ed>3000||Math.abs(gap)>90?'low':acts.length===1&&sd<1000&&ed<1000&&Math.abs(gap)<=30&&!nS?'high':'medium';
     why=acts.length+' vehicle '+(acts.length>1?'activities':'activity')+'; starts '+mi(sd/1609.344)+' mi from '+(o?'home':'the destination')+', ends '+mi(ed/1609.344)+' mi from '+(o?'the destination':'home')+', '+Math.abs(gap)+' min from the visit.'+(nS?' '+nS+' intermediate stop(s) ignored.':'')+(multi?' Several approved destinations in one outing: review.':'')}
    const key=x.id+'|'+d.id+'|'+dir,t=idx.get(key);
    if(!t){const n={id:uid('L'),x:x.id,dest:d.id,dir,date:s.date,arrive:s.arrive,depart:s.depart,t0:s.t0,imp:x.imp,actualMi:m,tentative:tent,occurred:!tent,conf,why,status:tent||conf==='low'?'review':'suggested',pass:false,manualMi:null,est:false,adjMi:null,purpose:d.purpose||'',comment:'',dwhy:''};
     ST.trips.push(n);idx.set(key,n);ch.push(n);made++;if(tent)audit('tentative-created',n.id,d.name+' '+dir+' '+s.date+': '+why)}
    else if(t.status!=='reported'){const b=JSON.stringify(t);
     if(!tent){if(t.tentative){t.tentative=false;t.occurred=true;audit('tentative-resolved',t.id,'Matched Timeline evidence from a later import',null,m)}Object.assign(t,{actualMi:m,conf,why})}else if(t.tentative)t.why=why;
     if(b!==JSON.stringify(t))ch.push(t)}}});}
 if(ch.length)await DB.putMany('trips',ch);return made}

/* ---- mileage engine ---- */
function stats(){const g={};for(const t of ST.trips){if(!['confirmed','reported'].includes(t.status)||t.est)continue;const m=t.manualMi??t.actualMi;if(!(m>0))continue;(g[t.dest+'|'+t.dir]=g[t.dest+'|'+t.dir]||[]).push(m)}
 const o={};for(const k in g){const a=g[k].sort((x,y)=>x-y),n=a.length;o[k]={min:a[0],avg:a.reduce((p,c)=>p+c)/n,med:n%2?a[(n-1)/2]:(a[n/2-1]+a[n/2])/2,n}}return o}
function calc(t,S){const M=ST.meta,st=S[t.dest+'|'+t.dir],act=t.manualMi??t.actualMi,sh=act!=null?(st?Math.min(st.min,act):act):(st?st.min:null),
 detour=act!=null&&sh!=null?act-sh:null,rep=t.adjMi??(M.basis==='shortest'&&sh!=null?sh:act),miles=rep==null?null:rnd(rep,M.dec),rate=rateFor(t.date),f=[];
 if(act==null)f.push('Mileage needed');if(t.est)f.push('Estimated mileage, not recorded');
 if(t.tentative&&!t.occurred)f.push('Unconfirmed leg, possible alternate driver');
 if(detour!=null&&sh>0&&detour/sh*100>M.detourPct&&!t.dwhy)f.push('Detour +'+Math.round(detour/sh*100)+'%: add a reason');
 if(act!=null&&st&&st.n>2&&Math.abs(act-st.avg)/st.avg*100>M.anomalyPct)f.push('Differs from average');
 if(t.adjMi!=null&&act!=null&&Math.abs(t.adjMi-act)>.005)f.push('Reported miles differ from actual');
 if(rate==null)f.push('No '+M.rateType+' rate for this date');
 return{act,sh,detour,avg:st&&st.avg,med:st&&st.med,n:st?st.n:0,miles,rate,amt:miles==null||rate==null?null:rnd(miles*rate,2),flags:f}}
const rinfo=r=>!r.submitted?'Awaiting submission':!r.paid?'Awaiting payment':'Paid';

/* ---- import ---- */
function toast(t,bad){const m=$('#toast');if(!m)return;m.textContent=t;m.className=t?(bad?'bad show':'show'):'';clearTimeout(toast.t);if(t&&!t.endsWith('%'))toast.t=setTimeout(()=>m.className='',9000)}
function msg(t,bad){toast(t,bad);render()}
/* Google re-segments Timeline on every export, so the same outing gets different timestamps in overlapping files. Match outings by time overlap, not by ID. */
const span=x=>[Math.min(...[x.hd,...x.acts.map(a=>a.t0),...x.stops.map(s=>s.t0)].filter(v=>v!=null)),Math.max(...x.acts.map(a=>a.t1),...x.stops.map(s=>s.t1))];
function mergeExc(list,impId){const add=[];for(const x of list){const a=span(x),old=ST.exc.find(y=>{const b=span(y);return a[0]<b[1]&&b[0]<a[1]});
 if(old&&(old.ha||!x.ha))continue;x.imp=impId;if(old){x.id=old.id;ST.exc[ST.exc.indexOf(old)]=x}else ST.exc.push(x);add.push(x)}return add}
async function doImport(file){
 toast('Reading '+file.name+'…');const M=ST.meta,w=new Worker('parser.js');
 const r=await new Promise(ok=>{w.onmessage=e=>e.data.progress!=null?toast('Reading '+file.name+': '+Math.round(e.data.progress*100)+'%'):ok(e.data);w.onerror=e=>ok({error:'Import failed: '+(e.message||'worker error')});w.postMessage({file,home:M.home?[M.home.lat,M.home.lng]:null})});
 w.terminate();if(r.error)return msg(r.error,1);const o=r.done;if(o.error)return msg(o.error,1);
 const prev=ST.imports.find(i=>i.hash===o.hash&&i.status==='complete');
 if(prev&&!confirm('This file looks identical to one imported on '+prev.at.slice(0,10)+'. Process it again? (Nothing is duplicated.)'))return msg('');
 if(navigator.storage&&navigator.storage.estimate){const e=await navigator.storage.estimate();if(e.quota&&e.usage/e.quota>.8)toast('Storage is over 80% full. Download a backup.',1)}
 const imp={id:uid('i'),name:file.name,at:new Date().toISOString(),hash:o.hash,range:o.range,visits:o.visits,status:'processing',outings:o.exc.length};
 await DB.put('imports',imp);
 if(!M.home&&o.home){M.home={name:'Home',lat:o.home[0],lng:o.home[1]};M.homeOk=false;await saveMeta()}
 const add=mergeExc(o.exc,imp.id);
 for(let i=0;i<add.length;i+=200)await DB.putMany('exc',add.slice(i,i+200));
 const made=await rebuild(),mine=ST.trips.filter(t=>t.imp===imp.id);
 Object.assign(imp,{status:'complete',cand:cands().length,legs:made,tent:mine.filter(t=>t.tentative).length,review:mine.filter(t=>t.status==='review').length});
 await DB.put('imports',imp);await audit('import',imp.id,imp.name+': '+o.exc.length+' outings, '+made+' new legs',null,{hash:o.hash,range:o.range});
 UI.view=cands().length&&!ST.dests.some(d=>d.status==='approved')?'dest':'home';
 msg('Imported '+o.visits+' visits from '+o.range[0]+' to '+o.range[1]+'. '+cands().length+' places await your decision. Back up after reviewing.')}

/* ---- trip review ---- */
async function approve(t){const c=calc(t,stats());
 if(t.tentative&&!t.occurred)return msg('Confirm that this leg actually happened first.',1);
 if(c.act==null)return msg('Enter verified mileage first.',1);
 if(!t.pass){if(!confirm('Was the eligible Springbrook customer a passenger on this '+(t.dir==='out'?'outbound':'return')+' leg?'))return;await edit(t,'trips','pass',true,'passenger confirmed')}
 if((t.conf==='low'||c.flags.length)&&!confirm('Review before approving: '+(c.flags.join('; ')||'low-confidence match')+'. Approve anyway?'))return;
 await edit(t,'trips','status','confirmed','approved')}
const FL={todo:t=>['suggested','review'].includes(t.status),tentative:t=>t.tentative&&!t.occurred&&['suggested','review'].includes(t.status),passenger:t=>!t.pass&&['suggested','review'].includes(t.status),confirmed:t=>t.status==='confirmed',excluded:t=>t.status==='excluded',reported:t=>t.status==='reported',manual:t=>t.manualMi!=null,all:()=>true};
const num=(l,v)=>`<div><small>${l}</small><b>${mi(v)}</b></div>`;
function legCard(t,S){const d=D(t.dest),c=calc(t,S),L=t.status==='reported',dis=L?'disabled':'',o=t.dir==='out',b=(s,l,k)=>`<button data-act=st data-s=${s} data-id="${t.id}" ${k?'class='+k:''}>${l}</button>`;
 const acts=L?'<small>In a finalized report. Corrections need a new report.</small>':['suggested','review'].includes(t.status)?b('confirmed','Approve','pri')+b('excluded','Exclude'):b('review','Reopen');
 return `<article class=card data-c="${t.conf}"><div class=row><b>${fd(t.date)}</b><span class=pill>${o?'Outbound':'Return'}</span><span class=dim>at destination ${t12(t.arrive)}–${t12(t.depart)}</span><span class="pill c-${t.conf}">${t.conf}</span><span class="pill s-${t.status}">${STL[t.status]}</span></div>
 <div class=row><b>${esc(d.name)}</b><a href="${esc(mapUrl(d.lat,d.lng,d.placeIds[0]))}" target=_blank rel=noopener>Verify on Google Maps</a></div>
 ${t.tentative?`<div class=banner><b>Tentative: possible alternate driver or missing Timeline leg.</b> ${esc(t.why)}${t.occurred?' You confirmed this leg occurred.':''}</div>`:`<small>${esc(t.why)}</small>`}
 <div class=nums>${num('Actual',c.act)}${num('Shortest',c.sh)}${num('Average',c.avg)}${num('Median',c.med)}${num('Detour',c.detour)}</div>
 <small>Source: ${srcLbl(t)}. Baseline from ${c.n} confirmed ${c.n===1?'trip (preliminary)':'trips'}.</small>
 ${c.flags.map(f=>`<span class=flag>${esc(f)}</span>`).join('')}
 ${t.tentative&&!t.occurred&&!L?`<label class=chk><input type=checkbox data-f=occ data-id="${t.id}"> I confirm this leg actually happened</label>`:''}
 <label class=chk><input type=checkbox data-f=pass data-id="${t.id}" ${t.pass?'checked':''} ${dis}> The eligible Springbrook customer was a passenger</label>
 <div class=row><label>Verified miles<input type=number step=.01 min=0 data-f=tmi data-id="${t.id}" value="${t.manualMi??''}" placeholder="${mi(t.actualMi)}" ${dis}></label><label>Reported miles (adjust)<input type=number step=.1 min=0 data-f=tadj data-id="${t.id}" value="${t.adjMi??''}" placeholder="${mi(c.act)}" ${dis}></label>${!o&&!L?`<button data-act=est data-id="${t.id}">Estimate: use outbound miles</button>`:''}</div>
 ${c.detour>.05?`<label>Detour reason<select data-f=dwhy data-id="${t.id}" ${dis}><option value="">Select</option>${DW.map(x=>`<option ${t.dwhy===x?'selected':''}>${x}</option>`).join('')}</select></label>`:''}
 <input data-f=tpurpose data-id="${t.id}" placeholder="Business purpose" value="${esc(t.purpose)}" ${dis}><input data-f=tcomment data-id="${t.id}" placeholder="Comments: tolls, parking, food, circumstances" value="${esc(t.comment)}" ${dis}>
 <div class=tot>${c.miles==null?'—':c.miles+' mi × '+(c.rate==null?'?':(c.rate*100).toFixed(1)+'¢')+' = '+usd(c.amt)} <small>estimate</small></div><div class=row>${acts}</div></article>`}
function vTrips(){const S=stats(),q=UI.q.toLowerCase(),all=ST.trips.slice().sort((a,b)=>b.t0-a.t0||(a.dir<b.dir?-1:1)),F=UI.filter,f=FL[F];
 const list=all.filter(t=>f(t)&&(!q||(D(t.dest).name+t.date).toLowerCase().includes(q)));
 const tabs=Object.keys(FL).map(k=>`<button data-act=filt data-id=${k} class="${F===k?'on':''}">${{todo:'To review',tentative:'Missing leg',passenger:'Need passenger',manual:'Manually verified'}[k]||k} ${all.filter(FL[k]).length}</button>`).join('');
 return `<h2>Trip review</h2><div class=tabs>${tabs}</div><input type=search data-f=q placeholder="Search destination or date" value="${esc(UI.q)}">
 ${list.length?`<div class=row><button data-act=bpur>Set purpose on ${list.length} shown</button><button data-act=bexc>Exclude shown</button><button data-act=bapp>Approve eligible shown</button></div>`:''}
 ${list.slice(0,UI.lim).map(t=>legCard(t,S)).join('')||'<p class=dim>Nothing here. Import a Timeline file and approve destinations first.</p>'}${list.length>UI.lim?`<button data-act=more>Show more (${list.length-UI.lim})</button>`:''}`}
function shown(){const q=UI.q.toLowerCase();return ST.trips.filter(t=>FL[UI.filter](t)&&(!q||(D(t.dest).name+t.date).toLowerCase().includes(q)))}
async function bulk(kind){const L=shown().filter(t=>t.status!=='reported'),S=stats();
 if(kind==='pur'){const p=prompt('Business purpose for '+L.length+' shown legs:');if(!p)return;for(const t of L)await edit(t,'trips','purpose',p,'bulk purpose');return msg('Purpose set on '+L.length+' legs.')}
 if(kind==='exc'){if(!confirm('Exclude '+L.length+' shown legs from reimbursement?'))return;for(const t of L)await edit(t,'trips','status','excluded','bulk exclude');return msg(L.length+' legs excluded.')}
 const E=L.filter(t=>['suggested','review'].includes(t.status)&&t.conf==='high'&&t.pass&&!t.tentative&&calc(t,S).act!=null);
 if(!E.length)return msg('No shown legs are eligible: bulk approval needs high confidence, confirmed passenger and verified mileage.',1);
 if(!confirm('Approve '+E.length+' high-confidence legs with passenger confirmed? Tentative and low-confidence legs are never bulk approved.'))return;
 for(const t of E)await edit(t,'trips','status','confirmed','bulk approve');msg(E.length+' legs approved.')}

/* ---- destinations ---- */
function vDest(){const S=stats(),C=cands(),vis={};for(const x of ST.exc)for(const s of x.stops){const d=matchDest(s);if(d)(vis[d.id]=vis[d.id]||[]).push(s.date)}
 const ap=ST.dests.filter(d=>d.status==='approved').sort((a,b)=>b.fav-a.fav||(vis[b.id]||[]).length-(vis[a.id]||[]).length);
 return `<h2>Destinations</h2><p class=dim>Only approved destinations produce reimbursement legs. Timeline exports places by coordinates, so use the verify link to read the name from Google Maps, then type it here.</p>
 <h3>Approved (${ap.length})</h3>${ap.map(d=>{const o=S[d.id+'|out'],r=S[d.id+'|ret'],v=vis[d.id]||[];
  return `<article class=card><div class=row><input data-f=dname data-id="${d.id}" value="${esc(d.name)}"><button data-act=fav data-id="${d.id}" title=Favorite>${d.fav?'★':'☆'}</button></div>
  <input data-f=daddr data-id="${d.id}" placeholder="Address (optional)" value="${esc(d.address||'')}"><input data-f=dpurpose data-id="${d.id}" placeholder="Default business purpose" value="${esc(d.purpose)}"><input data-f=dnote data-id="${d.id}" placeholder="Notes or customer reference" value="${esc(d.note||'')}">
  <div class=nums>${num('Shortest out',o&&o.min)}${num('Shortest return',r&&r.min)}${num('Average out',o&&o.avg)}${num('Median out',o&&o.med)}<div><small>Visits</small><b>${v.length}</b></div><div><small>Qualifying</small><b>${(o?o.n:0)}/${(r?r.n:0)}</b></div></div>
  <small>Last visit ${fd(v.slice().sort().pop())}. ${(o&&o.n<2)||(r&&r.n<2)?'Some baselines are preliminary until two trips qualify.':''}</small>
  <div class=row><a href="${esc(mapUrl(d.lat,d.lng,d.placeIds[0]))}" target=_blank rel=noopener>Verify on Google Maps</a><select data-f=dmerge data-id="${d.id}"><option value="">Merge into…</option>${ap.filter(o=>o.id!==d.id).map(o=>`<option value="${o.id}">${esc(o.name)}</option>`).join('')}</select><button data-act=dexcl data-id="${d.id}">Remove approval</button></div></article>`}).join('')||'<p class=dim>None yet. Approve places from the queue below.</p>'}
 <h3>Places found in your Timeline (${C.length})</h3>${C.slice(0,UI.cl).map(c=>`<article class=card data-i="${c.i}"><div class=row><b>${c.n} visit${c.n>1?'s':''}</b><small>last ${fd(c.last)}</small><a href="${esc(mapUrl(c.pos[0],c.pos[1],c.pids[0]))}" target=_blank rel=noopener>Verify on Google Maps</a></div>
  <input data-r=name placeholder="Name this place"><input data-r=purpose placeholder="Default business purpose"><div class=row><button class=pri data-act=dapp data-id="${c.i}">Approve destination</button><button data-act=dnot data-id="${c.i}">Not a destination</button></div></article>`).join('')||'<p class=dim>No unreviewed places. Import a Timeline file to find more.</p>'}${C.length>UI.cl?`<button data-act=morec>Show more places</button>`:''}`}
async function dapp(b){const c=cands()[+b.dataset.id],card=b.closest('.card'),name=card.querySelector('[data-r=name]').value.trim();
 if(!name)return msg('Name the destination first. Use the verify link to read it from Google Maps.',1);
 const d={id:uid('d'),name,address:'',lat:c.pos[0],lng:c.pos[1],placeIds:c.pids.slice(),status:'approved',approvedAt:new Date().toISOString(),purpose:card.querySelector('[data-r=purpose]').value.trim(),note:'',fav:false};
 ST.dests.push(d);await DB.put('dests',d);await audit('dest-approve',d.id,name);const n=await rebuild();msg('Approved. '+n+' trip legs created for review.')}
async function dnot(b){const c=cands()[+b.dataset.id],d={id:uid('d'),name:'(not a destination)',lat:c.pos[0],lng:c.pos[1],placeIds:c.pids.slice(),status:'excluded',purpose:'',fav:false};ST.dests.push(d);await DB.put('dests',d);await audit('dest-exclude',d.id,'excluded cluster');render()}
async function dmerge(id,to){const s=D(id),t=D(to);if(!to||!confirm('Merge "'+s.name+'" into "'+t.name+'"? Trips move to the merged destination.'))return render();
 t.placeIds=[...new Set([...t.placeIds,...s.placeIds])];s.status='merged';s.mergedInto=to;await DB.putMany('dests',[s,t]);
 const dupKey=new Set(ST.trips.filter(x=>x.dest===to).map(x=>x.x+'|'+x.dir));
 for(const x of ST.trips.filter(x=>x.dest===id)){if(dupKey.has(x.x+'|'+x.dir)&&x.status!=='reported'){x.status='excluded';x.comment+=' (duplicate after merge)'}x.dest=to;await DB.put('trips',x)}
 await audit('dest-merge',id,s.name+' into '+t.name);await rebuild();msg('Merged.')}

/* ---- reports ---- */
const colOf=r=>r.cols||TPL['Standard Reimbursement'];
function rowOf(t,c){const d=D(t.dest);return{tripId:t.id,dest:d.name,date:t.date,dir:t.dir==='out'?'Outbound':'Return',arrive:t12(t.arrive),depart:t12(t.depart),purpose:t.purpose,rate:c.rate,amt:c.amt,map:mapUrl(d.lat,d.lng,d.placeIds[0]),actual:c.act==null?null:rnd(c.act,2),src:srcLbl(t),short:c.sh==null?null:rnd(c.sh,2),detour:c.detour==null?null:rnd(c.detour,2),dwhy:t.dwhy,comment:t.comment,pass:t.pass?'Yes':'No',conf:t.conf,miles:c.miles,dr:t.dir}}
const lab=k=>COLS.find(c=>c[0]===k)[1];
const cols=()=>{const s=new Set(UI.cols||TPL[UI.tpl]||TPL['Standard Reimbursement']);return COLS.filter(c=>c[2]||s.has(c[0])).map(c=>c[0])};
function eligible(){const f=UI.from,t=UI.to,inR=x=>(!f||x.date>=f)&&(!t||x.date<=t);
 return{ok:ST.trips.filter(x=>x.status==='confirmed'&&x.pass&&inR(x)).sort((a,b)=>a.t0-b.t0||(a.dir<b.dir?-1:1)),pend:ST.trips.filter(x=>['suggested','review'].includes(x.status)&&inR(x)).length,done:ST.trips.filter(x=>x.status==='reported'&&inR(x)).length,
  over:ST.reports.filter(r=>(!t||r.from<=t)&&(!f||r.to>=f))}}
function period(p){const n=new Date(),y=n.getFullYear(),m=n.getMonth(),q=Math.floor(m/3),iso=d=>new Date(d-d.getTimezoneOffset()*6e4).toISOString().slice(0,10),P={tm:[new Date(y,m,1),new Date(y,m+1,0)],lm:[new Date(y,m-1,1),new Date(y,m,0)],tq:[new Date(y,q*3,1),new Date(y,q*3+3,0)],lq:[new Date(y,q*3-3,1),new Date(y,q*3,0)],ty:[new Date(y,0,1),new Date(y,11,31)]}[p];if(P){UI.from=iso(P[0]);UI.to=iso(P[1])}}
function vReports(){const ap=ST.trips.filter(t=>t.status==='confirmed').map(t=>t.date).sort();if(!UI.from&&ap.length){UI.from=ap[0];UI.to=ap[ap.length-1]}
 const E=eligible(),S=stats(),cs=E.ok.map(t=>rowOf(t,calc(t,S))),C=cols(),sum=d=>rnd(cs.filter(r=>!d||r.dr===d).reduce((a,r)=>a+(r.miles||0),0),2),tot=rnd(cs.reduce((a,r)=>a+(r.amt||0),0),2);
 const hist=ST.reports.slice().sort((a,b)=>b.created<a.created?-1:1).map(r=>`<article class=card><div class=row><b>${esc(r.name)}</b><span class="pill s-${r.paid?'paid':r.submitted?'confirmed':'review'}">${rinfo(r)}</span></div>
  <div class=nums><div><small>Legs</small><b>${r.rows.length}</b></div>${num('Out mi',r.out)}${num('Return mi',r.ret)}${num('Total mi',r.miles)}<div><small>Estimate</small><b>${usd(r.total)}</b></div></div><small>Generated ${r.created.slice(0,10)}. Template: ${esc(r.tpl)}.${r.cert?' Certified.':''}</small>
  <div class=row><label class=chk><input type=checkbox data-f=rsub data-id="${r.id}" ${r.submitted?'checked':''}> Submitted</label><label class=chk><input type=checkbox data-f=rpaid data-id="${r.id}" ${r.paid?'checked':''}> Paid</label></div>
  <div class=row><button data-act=rx data-fmt=xlsx data-id="${r.id}">Excel</button><button data-act=rx data-fmt=pdf data-id="${r.id}">PDF</button><button data-act=rx data-fmt=csv data-id="${r.id}">CSV</button><button data-act=rmail data-id="${r.id}">Draft email</button></div></article>`).join('');
 return `<h2>Create report</h2><div class=row><select data-f=preset><option value="">Period preset…</option><option value=tm>This month</option><option value=lm>Last month</option><option value=tq>This quarter</option><option value=lq>Last quarter</option><option value=ty>This year</option></select><label>From<input type=date data-f=from value="${UI.from}"></label><label>To<input type=date data-f=to value="${UI.to}"></label></div>
 <div class=card><div class=nums><div><small>Approved legs</small><b>${cs.length}</b></div>${num('Outbound mi',sum('out'))}${num('Return mi',sum('ret'))}<div><small>Estimate</small><b>${usd(tot)}</b></div></div>
 <small>${E.pend} legs in this period still need review and ${E.done} were already reported (excluded). Only approved legs with passenger confirmation appear.</small>
 ${E.over.length?`<span class=flag>Overlaps earlier report: ${E.over.map(r=>esc(r.name)).join(', ')}</span>`:''}
 <div class=row><label>Template<select data-f=tpl>${Object.keys({...TPL,...ST.meta.templates}).map(k=>`<option ${UI.tpl===k?'selected':''}>${esc(k)}</option>`).join('')}</select></label><label>Format<select data-f=fmt><option value=xlsx ${UI.fmt==='xlsx'?'selected':''}>Excel</option><option value=pdf ${UI.fmt==='pdf'?'selected':''}>PDF</option><option value=csv ${UI.fmt==='csv'?'selected':''}>CSV</option></select></label></div>
 <details><summary>Columns (${C.length})</summary><div class=cols>${COLS.map(c=>`<label class=chk><input type=checkbox data-f=col data-id="${c[0]}" ${C.includes(c[0])?'checked':''} ${c[2]?'disabled':''}> ${c[1]}</label>`).join('')}</div><button data-act=tsave>Save as template</button></details>
 <div style="overflow-x:auto"><table><tr>${C.map(k=>`<th>${lab(k)}</th>`).join('')}</tr>${cs.slice(0,60).map(r=>`<tr>${C.map(k=>`<td>${k==='map'?'link':esc(r[k]??'')}</td>`).join('')}</tr>`).join('')}</table></div>${cs.length>60?`<small>Showing 60 of ${cs.length}.</small>`:''}
 <label class=chk><input type=checkbox id=cert> I certify that the business trips included in this report are accurate, were undertaken for eligible business purposes, and have not been submitted for reimbursement previously.</label>
 <button class=pri data-act=rmake ${cs.length?'':'disabled'}>Finalize report and download</button><small>The amount is an estimate for report preparation. Springbrook decides what it reimburses.</small></div><h2>Report history</h2>${hist||'<p class=dim>No reports yet.</p>'}`}
async function mkReport(){const E=eligible(),S=stats(),M=ST.meta;if(!E.ok.length)return;
 const rows=E.ok.map(t=>rowOf(t,calc(t,S))),r={id:uid('r'),name:'Mileage '+UI.from+' to '+UI.to,from:UI.from,to:UI.to,created:new Date().toISOString(),tpl:UI.tpl,cols:cols(),rows,
  out:rnd(rows.filter(x=>x.dr==='out').reduce((a,x)=>a+x.miles,0),2),ret:rnd(rows.filter(x=>x.dr==='ret').reduce((a,x)=>a+x.miles,0),2),total:rnd(rows.reduce((a,x)=>a+(x.amt||0),0),2),
  rates:M.rates.slice(),rateType:M.rateType,basis:M.basis,cert:$('#cert')&&$('#cert').checked?{text:'Certification v1',at:new Date().toISOString()}:null,submitted:false,paid:false};
 r.miles=rnd(r.out+r.ret,2);ST.reports.push(r);await DB.put('reports',r);
 for(const t of E.ok){const b=t.status;t.status='reported';t.reportId=r.id;await DB.put('trips',t);await audit('report-include',t.id,'Included in '+r.name,b,'reported')}
 await audit('report-create',r.id,r.name+' estimate '+usd(r.total),null,{legs:rows.length});await exportReport(r,UI.fmt);msg('Report finalized and downloaded. Exporting does not mark it submitted. Back up your data now.')}
const x_=s=>String(s??'').replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const cv=(r,k)=>k==='rate'&&r.rate!=null?(r.rate*100).toFixed(1)+'¢':k==='amt'?usd(r.amt):r[k];
async function exportReport(r,fmt){const C=colOf(r),base='mileage-report-'+r.from+'-to-'+r.to;
 if(fmt==='csv'){const cell=v=>{v=String(v??'');if(/^[=+\-@\t\r]/.test(v)&&isNaN(v))v="'"+v;return /[",\n]/.test(v)?'"'+v.replace(/"/g,'""')+'"':v};
  return dl(base+'.csv',[C.map(lab),...r.rows.map(x=>C.map(k=>x[k]))].map(a=>a.map(cell).join(',')).join('\r\n'),'text/csv')}
 if(fmt==='pdf'){const w=window.open('','_blank');if(!w)return msg('Allow pop-ups to print.',1);
  w.document.write(`<title>${x_(r.name)}</title><style>body{font:12px system-ui;margin:20px}table{border-collapse:collapse;width:100%}td,th{border:1px solid #999;padding:3px 5px;text-align:left}</style><h2>${x_(r.name)}</h2><p>Template: ${x_(r.tpl)}. Estimate for report preparation; Springbrook determines reimbursement.</p><table><tr>${C.map(k=>`<th>${lab(k)}</th>`).join('')}</tr>${r.rows.map(x=>`<tr>${C.map(k=>`<td>${k==='map'?`<a href="${x_(x.map)}">Map</a>`:x_(cv(x,k))}</td>`).join('')}</tr>`).join('')}</table><h3>Outbound ${r.out} mi, return ${r.ret} mi, total ${r.miles} mi, estimate ${usd(r.total)}</h3>${r.cert?'<p>Certified '+r.cert.at.slice(0,10)+'</p>':''}`);w.document.close();w.focus();w.print();return}
 const by={};r.rows.forEach(x=>{const b=by[x.dest]=by[x.dest]||{o:0,r:0,om:0,rm:0,a:0};b[x.dr==='out'?'o':'r']++;b[x.dr==='out'?'om':'rm']+=x.miles;b.a+=x.amt||0});
 const sheets=[['Detailed Trips',[C.map(lab),...r.rows.map(x=>C.map(k=>k==='map'?{url:x.map,text:'Map'}:k==='rate'||k==='amt'||typeof x[k]==='number'?x[k]:x[k]))]],
  ['Destination Summary',[['Destination','Outbound legs','Return legs','Outbound miles','Return miles','Total miles','Estimated amount'],...Object.entries(by).map(([k,b])=>[k,b.o,b.r,rnd(b.om,2),rnd(b.rm,2),rnd(b.om+b.rm,2),rnd(b.a,2)])]],
  ['Reimbursement Summary',[['Item','Value'],['Report',r.name],['Period',r.from+' to '+r.to],['Generated',r.created.slice(0,10)],['Template',r.tpl],['Outbound miles',r.out],['Return miles',r.ret],['Total reported miles',r.miles],['Estimated reimbursement',r.total],['Rate schedule used',r.rateType],['Submitted',r.submitted?'Yes':'No'],['Paid',r.paid?'Yes':'No'],['Certification',r.cert?r.cert.text+' '+r.cert.at:'Not certified'],['Note','Estimate for report preparation. Springbrook determines what it reimburses.']]],
  ['Mileage Rate History',[['Effective from','Rate per mile','Type','Source'],...r.rates.map(a=>[a.from,a.rate,a.type,a.note])]],
  ['Methodology and Notes',[['Methodology and notes'],['Actual mileage comes from Google Maps Timeline vehicle activity distances, or is manually verified or estimated where labeled in the Mileage source column.'],['Shortest recorded mileage is the shortest confirmed mileage previously recorded for the same destination and direction. It is not a Google Maps route calculation.'],['Each leg was individually reviewed, and the user confirmed the eligible customer was a passenger.'],['Reimbursement = reported miles x the rate effective on the travel date.']]]];
 dl(base+'.xlsx',xlsx(sheets))}
/* minimal XLSX writer: stored zip + inline strings */
const crcT=(()=>{const t=[];for(let n=0;n<256;n++){let c=n;for(let k=0;k<8;k++)c=c&1?0xEDB88320^(c>>>1):c>>>1;t[n]=c>>>0}return t})();
const crc=b=>{let c=-1;for(const x of b)c=crcT[(c^x)&255]^(c>>>8);return(c^-1)>>>0};
function zip(files){const en=new TextEncoder(),parts=[],cd=[];let off=0;
 for(const[name,txt]of files){const n=en.encode(name),d=en.encode(txt),c=crc(d),h=new DataView(new ArrayBuffer(30)),e=new DataView(new ArrayBuffer(46));
  h.setUint32(0,0x04034b50,true);h.setUint16(4,20,true);h.setUint16(12,33,true);h.setUint32(14,c,true);h.setUint32(18,d.length,true);h.setUint32(22,d.length,true);h.setUint16(26,n.length,true);parts.push(h.buffer,n,d);
  e.setUint32(0,0x02014b50,true);e.setUint16(4,20,true);e.setUint16(6,20,true);e.setUint16(14,33,true);e.setUint32(16,c,true);e.setUint32(20,d.length,true);e.setUint32(24,d.length,true);e.setUint16(28,n.length,true);e.setUint32(42,off,true);cd.push(e.buffer,n);off+=30+n.length+d.length}
 const cs=cd.reduce((a,b)=>a+b.byteLength,0),z=new DataView(new ArrayBuffer(22));z.setUint32(0,0x06054b50,true);z.setUint16(8,files.length,true);z.setUint16(10,files.length,true);z.setUint32(12,cs,true);z.setUint32(16,off,true);
 return new Blob([...parts,...cd,z.buffer],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'})}
function xlsx(sh){const X='<?xml version="1.0" encoding="UTF-8"?>',NS='http://schemas.openxmlformats.org/',L=i=>String.fromCharCode(65+i);
 const sheet=rows=>X+`<worksheet xmlns="${NS}spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" state="frozen" activePane="bottomLeft"/></sheetView></sheetViews><cols><col min="1" max="${Math.max(rows[0].length,1)}" width="22" customWidth="1"/></cols><sheetData>`+rows.map((r,i)=>`<row r="${i+1}">`+r.map((v,j)=>{const a=L(j)+(i+1),s=i?'':' s="1"';
   if(v==null||v==='')return'';if(typeof v==='number')return`<c r="${a}"${s}><v>${v}</v></c>`;if(v.url)return`<c r="${a}" t="str"><f>HYPERLINK("${x_(v.url)}","${x_(v.text)}")</f><v>${x_(v.text)}</v></c>`;
   return`<c r="${a}"${s} t="inlineStr"><is><t xml:space="preserve">${x_(v)}</t></is></c>`}).join('')+'</row>').join('')+'</sheetData></worksheet>';
 const f=[['[Content_Types].xml',X+`<Types xmlns="${NS}package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${sh.map((s,i)=>`<Override PartName="/xl/worksheets/sheet${i+1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}</Types>`],
  ['_rels/.rels',X+`<Relationships xmlns="${NS}package/2006/relationships"><Relationship Id="rId1" Type="${NS}officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`],
  ['xl/workbook.xml',X+`<workbook xmlns="${NS}spreadsheetml/2006/main" xmlns:r="${NS}officeDocument/2006/relationships"><sheets>${sh.map((s,i)=>`<sheet name="${s[0]}" sheetId="${i+1}" r:id="rId${i+1}"/>`).join('')}</sheets></workbook>`],
  ['xl/_rels/workbook.xml.rels',X+`<Relationships xmlns="${NS}package/2006/relationships">${sh.map((s,i)=>`<Relationship Id="rId${i+1}" Type="${NS}officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i+1}.xml"/>`).join('')}<Relationship Id="rId${sh.length+1}" Type="${NS}officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`],
  ['xl/styles.xml',X+`<styleSheet xmlns="${NS}spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`],
  ...sh.map((s,i)=>['xl/worksheets/sheet'+(i+1)+'.xml',sheet(s[1])])];return zip(f)}
function dl(name,c,type){const a=document.createElement('a');a.href=URL.createObjectURL(c instanceof Blob?c:new Blob([c],{type}));a.download=name;document.body.appendChild(a);a.click();setTimeout(()=>{URL.revokeObjectURL(a.href);a.remove()},800)}

/* ---- backup ---- */
const b64=a=>{let s='';const u=new Uint8Array(a);for(let i=0;i<u.length;i+=8192)s+=String.fromCharCode(...u.subarray(i,i+8192));return btoa(s)},ub=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0));
async function ckey(pw,salt){const k=await crypto.subtle.importKey('raw',new TextEncoder().encode(pw),'PBKDF2',false,['deriveKey']);return crypto.subtle.deriveKey({name:'PBKDF2',salt,iterations:250000,hash:'SHA-256'},k,{name:'AES-GCM',length:256},false,['encrypt','decrypt'])}
async function backup(encr){const o={app:'timeline-mileage',v:2,at:new Date().toISOString()};for(const n of NAMES)o[n]=await DB.all(n);let txt=JSON.stringify(o),nm='timeline-mileage-backup-'+today();
 if(encr){const pw=prompt('Password for this backup. A lost password cannot be recovered.');if(!pw)return;const salt=crypto.getRandomValues(new Uint8Array(16)),iv=crypto.getRandomValues(new Uint8Array(12));
  txt=JSON.stringify({app:'timeline-mileage',enc:1,salt:b64(salt),iv:b64(iv),data:b64(await crypto.subtle.encrypt({name:'AES-GCM',iv},await ckey(pw,salt),new TextEncoder().encode(txt)))});nm+='-encrypted'}
 dl(nm+'.json',txt,'application/json');ST.meta.lastBackup=o.at;await saveMeta();await audit('backup','',encr?'encrypted':'plain');msg('Backup downloaded. Keep it somewhere outside this browser.')}
async function restore(file){let o;try{o=JSON.parse(await file.text());
  if(o.enc){const pw=prompt('Backup password');if(!pw)return;o=JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({name:'AES-GCM',iv:ub(o.iv)},await ckey(pw,ub(o.salt)),ub(o.data))))}}catch(e){return msg('Could not read the backup. Check the file and password.',1)}
 if(o.app!=='timeline-mileage'||o.v!==2||!NAMES.every(n=>Array.isArray(o[n])))return msg('This is not a compatible Timeline Mileage backup.',1);
 const dids=new Set(o.dests.map(d=>d.id));if(o.trips.some(t=>!dids.has(t.dest)))return msg('Backup is inconsistent: some trips point to missing destinations.',1);
 if(!confirm('Restore backup from '+o.at.slice(0,10)+'? This REPLACES all current data with '+o.trips.length+' legs, '+o.dests.length+' destinations and '+o.reports.length+' reports. Download a backup of your current data first if unsure.'))return;
 for(const n of NAMES){await DB.clear(n);await DB.putMany(n,o[n])}await load();await audit('restore','',file.name);msg('Backup restored.')}

/* ---- home, settings ---- */
function vHome(){const M=ST.meta,T=ST.trips,act=T.filter(t=>['suggested','review'].includes(t.status)),R=ST.reports;
 const age=M.lastBackup?Math.floor((Date.now()-Date.parse(M.lastBackup))/864e5):null,imp=ST.imports.filter(i=>i.status==='complete').slice(-1)[0],bad=ST.imports.filter(i=>i.status==='processing');
 const al=[[bad.length,'An import did not finish. Import that file again.','home',''],[cands().length,cands().length+' places in your Timeline await a decision','dest',''],[act.length,act.length+' legs awaiting review','trips','todo'],[act.filter(t=>t.conf==='low').length,act.filter(t=>t.conf==='low').length+' low-confidence legs','trips','todo'],[act.filter(t=>t.tentative&&!t.occurred).length,act.filter(t=>t.tentative&&!t.occurred).length+' missing legs, possibly another driver','trips','tentative'],[act.filter(t=>!t.pass).length,act.filter(t=>!t.pass).length+' legs awaiting passenger confirmation','trips','passenger'],[T.filter(t=>t.status==='confirmed').length,T.filter(t=>t.status==='confirmed').length+' approved legs not yet in a report','reports',''],[R.filter(r=>!r.submitted).length,R.filter(r=>!r.submitted).length+' reports awaiting submission','reports',''],[R.filter(r=>r.submitted&&!r.paid).length,R.filter(r=>r.submitted&&!r.paid).length+' reports awaiting payment','reports',''],[age===null||age>30,age===null?'No backup yet':'Last backup '+age+' days ago','settings','']]
  .filter(a=>a[0]).map(a=>`<div class=row><span>${esc(a[1])}</span><button data-act=go data-id=${a[2]} data-x="${a[3]}">Open</button></div>`).join('');
 const hc=M.home&&!M.homeOk?`<div class=card><h3>Confirm your home location</h3><small>Detected from your Timeline. Trips are measured from here, so check it and adjust if needed.</small><a href="${esc(mapUrl(M.home.lat,M.home.lng))}" target=_blank rel=noopener>Open in Google Maps</a><div class=row><label>Latitude<input data-f=hlat value="${M.home.lat}"></label><label>Longitude<input data-f=hlng value="${M.home.lng}"></label></div><button class=pri data-act=hok>Confirm home</button></div>`:'';
 const mm={};for(const t of T)if(['confirmed','reported'].includes(t.status)){const c=calc(t,{}),k=t.date.slice(0,7),m=mm[k]=mm[k]||{o:0,r:0,a:0};m[t.dir==='out'?'o':'r']+=c.miles||0;m.a+=c.amt||0}
 return `<h2>Timeline Mileage</h2>${hc}<div class=card><div class=nums><div><small>Current rate</small><b>${rateFor(today())==null?'—':(rateFor(today())*100).toFixed(1)+'¢'}</b></div><div><small>Destinations</small><b>${ST.dests.filter(d=>d.status==='approved').length}</b></div><div><small>Legs on file</small><b>${T.length}</b></div></div>${imp?`<small>Latest import: ${esc(imp.name)}, ${imp.range[0]} to ${imp.range[1]}, ${imp.visits} visits.</small>`:''}${al||'<small>All caught up.</small>'}</div>
 <div class=card><h3>Import Timeline</h3><small>Export from the Google Maps app (Settings, Location, Timeline, Export timeline data), ideally one quarter at a time. The file is read on this device and not kept; only the visits and drives needed for review are saved.</small><label class="btn pri">Choose Timeline.json<input type=file accept=".json,application/json" data-f=import hidden></label></div>
 ${Object.keys(mm).length?`<h3>Business miles by month</h3><table><tr><th>Month</th><th>Out</th><th>Return</th><th>Estimate</th></tr>${Object.keys(mm).sort().reverse().slice(0,12).map(k=>`<tr><td>${k}</td><td>${mi(mm[k].o)}</td><td>${mi(mm[k].r)}</td><td>${usd(mm[k].a)}</td></tr>`).join('')}</table>`:''}
 <h3>Import history</h3>${ST.imports.slice().reverse().map(i=>`<div class=card><b>${esc(i.name)}</b><small>${i.range[0]} to ${i.range[1]}. Imported ${i.at.slice(0,10)}. Status: ${i.status}. ${i.visits} visits, ${i.outings} outings, ${i.legs??0} new legs, ${i.tent??0} tentative, ${i.review??0} needing review.</small></div>`).join('')||'<small>No imports yet.</small>'}`}
async function vSettings(){const M=ST.meta,est=navigator.storage&&navigator.storage.estimate?await navigator.storage.estimate():null,sel=(f,v,o)=>`<select data-f=${f}>${o.map(([k,l])=>`<option value="${k}" ${v===k?'selected':''}>${l}</option>`).join('')}</select>`;
 return `<h2>Settings</h2><div class=card><h3>Home (starting location)</h3>${M.home?`<input data-f=hname value="${esc(M.home.name)}"><div class=row><label>Latitude<input data-f=hlat value="${M.home.lat}"></label><label>Longitude<input data-f=hlng value="${M.home.lng}"></label></div><button data-act=hok>Save and recalculate legs</button><small>${M.homeOk?'Confirmed.':'Not confirmed yet.'} If you move home, re-import your Timeline files so outings are regrouped.</small>`:'<small>Detected on your first import.</small>'}</div>
 <div class=card><h3>Mileage rates by date</h3>${[...M.rates].sort((a,b)=>a.from<b.from?-1:1).map(r=>`<div class=row><span>${r.from}: ${(r.rate*100).toFixed(1)}¢ ${esc(r.type)}</span><small>${esc(r.note)}</small><button data-act=rdel data-id="${M.rates.indexOf(r)}">Remove</button></div>`).join('')}
 <div class=row><input type=date id=rf><input type=number step=.01 id=rr placeholder="¢ per mile"><select id=rt><option>IRS</option><option>Employer</option></select><input id=rn placeholder="Source or note"><button data-act=radd>Add rate</button></div><small>Each leg uses the rate in effect on its travel date. Finalized reports keep their own copy. The IRS rate is a default, not a requirement: add an Employer schedule and select it below if Springbrook uses a different rate.</small></div>
 <div class=card><h3>Reimbursement policy</h3><label>Rate schedule used ${sel('rateType',M.rateType,[['IRS','IRS standard rate'],['Employer','Employer-specific rate']])}</label><label>Reimbursement mileage basis ${sel('basis',M.basis,[['actual','Actual mileage'],['shortest','Shortest recorded mileage']])}</label>
 <label>Round miles to decimals<input type=number min=0 max=3 data-f=dec value="${M.dec}"></label><label>Warn if detour over (%)<input type=number data-f=detourPct value="${M.detourPct}"></label><label>Warn if different from average by (%)<input type=number data-f=anomalyPct value="${M.anomalyPct}"></label><label>Group nearby places within (meters)<input type=number data-f=clusterM value="${M.clusterM}"></label><label>Match saved destinations within (meters)<input type=number data-f=matchM value="${M.matchM}"></label></div>
 <div class=card><h3>Email draft</h3><label>Recipient<input type=email data-f=email value="${esc(M.email)}"></label><label>Your CC<input type=email data-f=cc value="${esc(M.cc)}"></label><small>Opens your email app with a draft. You attach the report yourself. Sending does not mark anything submitted.</small></div>
 <div class=card><h3>Backup and restore</h3><small>Last backup: ${M.lastBackup?M.lastBackup.slice(0,10):'never'}. Data lives only in this browser on this device; clearing browser data erases it.${est?' Storage used: '+(est.usage/1048576).toFixed(1)+' MB of '+(est.quota/1048576).toFixed(0)+' MB.':''}</small>
 <button class=pri data-act=backup>Download complete backup</button><button data-act=backupe>Download encrypted backup</button><small>An encrypted backup needs its password to restore; a lost password cannot be recovered. The app itself has no lock, and browser storage is not encrypted.</small><label class=btn>Restore backup<input type=file accept=".json" data-f=restore hidden></label><button data-act=aexp>Export audit history</button></div>
 <div class=card><h3>Install</h3><small>iPhone: Share, then Add to Home Screen. Android/Chrome: menu, then Install app. Desktop Chrome/Edge: install icon in the address bar.</small></div>`}

/* ---- shell ---- */
async function render(){const y=scrollY;let h;try{h=UI.view==='home'?vHome():UI.view==='trips'?vTrips():UI.view==='dest'?vDest():UI.view==='reports'?vReports():await vSettings()}catch(e){h='<p class="msg bad">Display error: '+esc(e.message)+'</p>'}
 $('#main').innerHTML=h;document.querySelectorAll('nav button').forEach(b=>b.classList.toggle('on',b.dataset.id===UI.view));scrollTo(0,y)}
const go=(v,f)=>{UI.view=v;if(f)UI.filter=f;UI.lim=40;render();scrollTo(0,0)};
const A={go:b=>go(b.dataset.id,b.dataset.x),filt:b=>{UI.filter=b.dataset.id;UI.lim=40;render()},more:()=>{UI.lim+=40;render()},morec:()=>{UI.cl+=25;render()},
 st:async b=>{const t=T(b.dataset.id),s=b.dataset.s;if(s==='confirmed')await approve(t);else await edit(t,'trips','status',s,'status');render()},
 est:async b=>{const t=T(b.dataset.id),o=ST.trips.find(x=>x.x===t.x&&x.dest===t.dest&&x.dir==='out'),m=o&&(o.manualMi??o.actualMi);if(m==null)return msg('No outbound mileage to base an estimate on.',1);
  await edit(t,'trips','manualMi',rnd(m,2),'return estimated from outbound');await edit(t,'trips','est',true,'estimate flag');render()},
 bpur:()=>bulk('pur'),bexc:()=>bulk('exc'),bapp:()=>bulk('app'),dapp,dnot,
 fav:async b=>{const d=D(b.dataset.id);await edit(d,'dests','fav',!d.fav);render()},
 dexcl:async b=>{const d=D(b.dataset.id);if(!confirm('Remove approval for "'+d.name+'"? Its unreported legs are excluded.'))return;await edit(d,'dests','status','excluded','approval removed');for(const t of ST.trips.filter(t=>t.dest===d.id&&t.status!=='reported'))await edit(t,'trips','status','excluded','destination unapproved');render()},
 hok:async()=>{const M=ST.meta;if(isNaN(M.home.lat)||isNaN(M.home.lng))return msg('Enter valid coordinates.',1);M.homeOk=true;await saveMeta();await audit('home','settings','Home confirmed '+M.home.lat+','+M.home.lng);const n=await rebuild();msg('Home saved. '+n+' new legs created.')},
 rmake:mkReport,rx:b=>exportReport(ST.reports.find(r=>r.id===b.dataset.id),b.dataset.fmt),
 rmail:b=>{const r=ST.reports.find(x=>x.id===b.dataset.id),M=ST.meta;location.href='mailto:'+encodeURIComponent(M.email)+'?'+(M.cc?'cc='+encodeURIComponent(M.cc)+'&':'')+'subject='+encodeURIComponent('Mileage reimbursement '+r.from+' to '+r.to)+'&body='+encodeURIComponent('Mileage report for '+r.from+' to '+r.to+': '+r.miles+' miles, estimated '+usd(r.total)+'. Report attached.\n\n(Attach the downloaded report. Mark it Submitted in the app after you send it.)')},
 tsave:async()=>{const n=prompt('Template name');if(!n)return;ST.meta.templates[n]=cols();await saveMeta();UI.tpl=n;UI.cols=null;render()},
 radd:async()=>{const f=$('#rf').value,c=parseFloat($('#rr').value);if(!f||isNaN(c))return msg('Enter a start date and a rate in cents.',1);ST.meta.rates.push({from:f,rate:c/100,type:$('#rt').value,note:$('#rn').value});await saveMeta();await audit('rate-add','settings',f+' '+c+'¢ '+$('#rt').value);render()},
 rdel:async b=>{const M=ST.meta,r=M.rates[+b.dataset.id];if(!confirm('Remove this rate? Finalized reports keep their own rates, but unreported legs are recalculated.'))return;M.rates.splice(+b.dataset.id,1);await saveMeta();await audit('rate-del','settings',r.from+' '+r.rate);render()},
 backup:()=>backup(),backupe:()=>backup(1),aexp:async()=>dl('audit-history-'+today()+'.json',JSON.stringify(await DB.all('audit'),null,1),'application/json')};
const TF=(f,k,d)=>async e=>{await edit(T(e.dataset.id),'trips',f,k(e),d);render()};
const num_=e=>e.value===''?null:+e.value;
const H={import:e=>e.files[0]&&doImport(e.files[0]),restore:e=>e.files[0]&&restore(e.files[0]),
 dname:async e=>{await edit(D(e.dataset.id),'dests','name',e.value.trim(),'destination name');render()},daddr:e=>edit(D(e.dataset.id),'dests','address',e.value.trim(),'address'),dpurpose:e=>edit(D(e.dataset.id),'dests','purpose',e.value.trim(),'default purpose'),dnote:e=>edit(D(e.dataset.id),'dests','note',e.value.trim(),'notes'),dmerge:e=>dmerge(e.dataset.id,e.value),
 pass:TF('pass',e=>e.checked,'passenger confirmation'),occ:async e=>{const t=T(e.dataset.id);await edit(t,'trips','occurred',e.checked,'leg occurrence confirmed');await edit(t,'trips','status','review','tentative review');render()},
 tmi:async e=>{const t=T(e.dataset.id);await edit(t,'trips','manualMi',num_(e),'verified miles');await edit(t,'trips','est',false,'estimate flag');render()},tadj:TF('adjMi',num_,'reported miles'),dwhy:TF('dwhy',e=>e.value,'detour reason'),
 tpurpose:e=>edit(T(e.dataset.id),'trips','purpose',e.value.trim(),'trip purpose'),tcomment:e=>edit(T(e.dataset.id),'trips','comment',e.value.trim(),'comment'),
 q:e=>{UI.q=e.value;UI.lim=40;render()},from:e=>{UI.from=e.value;render()},to:e=>{UI.to=e.value;render()},preset:e=>{period(e.value);render()},tpl:e=>{UI.tpl=e.value;UI.cols=null;if(ST.meta.templates[e.value])UI.cols=ST.meta.templates[e.value];render()},fmt:e=>{UI.fmt=e.value},
 col:e=>{const s=new Set(cols());e.checked?s.add(e.dataset.id):s.delete(e.dataset.id);UI.cols=[...s];render()},
 rsub:async e=>{const r=ST.reports.find(x=>x.id===e.dataset.id);if(e.checked&&!confirm('Record this report as submitted to Springbrook?')){e.checked=false;return}await edit(r,'reports','submitted',e.checked,'submitted status');render()},
 rpaid:async e=>{const r=ST.reports.find(x=>x.id===e.dataset.id);if(e.checked&&!r.submitted){e.checked=false;return msg('Mark it submitted first.',1)}await edit(r,'reports','paid',e.checked,'paid status');render()},
 hname:async e=>{ST.meta.home.name=e.value;await saveMeta()},hlat:e=>{ST.meta.home.lat=parseFloat(e.value)},hlng:e=>{ST.meta.home.lng=parseFloat(e.value)},
 email:async e=>{ST.meta.email=e.value.trim();await saveMeta()},cc:async e=>{ST.meta.cc=e.value.trim();await saveMeta()}};
for(const k of['basis','rateType'])H[k]=async e=>{const b=ST.meta[k];ST.meta[k]=e.value;await saveMeta();await audit('setting',k,k,b,e.value);render()};
for(const k of['dec','detourPct','anomalyPct','clusterM','matchM'])H[k]=async e=>{ST.meta[k]=+e.value;await saveMeta()};
document.addEventListener('click',e=>{const b=e.target.closest('[data-act]');if(b&&A[b.dataset.act]&&!b.disabled)A[b.dataset.act](b)});
document.addEventListener('change',e=>{const f=e.target.dataset&&e.target.dataset.f;if(f&&H[f])H[f](e.target)});
if(typeof document!=='undefined'&&document.getElementById)(async()=>{try{await load();render();if('serviceWorker'in navigator)navigator.serviceWorker.register('sw.js')}catch(e){$('#main').innerHTML='<p class="msg bad">Storage is unavailable in this browser ('+esc(e.message)+'). Private browsing blocks it.</p>'}})();
