/* Timeline import worker. Streams the file (no full parse), keeps only visits and vehicle
   activities, and groups them into outings that start and end at home. */
function ll(s){const m=String(s).match(/-?\d+(?:\.\d+)?/g);return m&&m.length>=2?[+m[0],+m[1]]:null}
function hav(a,b){const r=Math.PI/180,x=Math.sin((b[0]-a[0])*r/2)**2+Math.cos(a[0]*r)*Math.cos(b[0]*r)*Math.sin((b[1]-a[1])*r/2)**2;return 12742000*Math.asin(Math.sqrt(x))}
async function fingerprint(f){const n=Math.min(2097152,f.size),h=await f.slice(0,n).arrayBuffer(),t=await f.slice(Math.max(0,f.size-n)).arrayBuffer();
  const d=await crypto.subtle.digest('SHA-256',await new Blob([h,t,String(f.size)]).arrayBuffer());return[...new Uint8Array(d)].map(b=>b.toString(16).padStart(2,'0')).join('')}
async function scan(file,prog){
  const segs=[],keys=new Set();let profile=null,depth=0,inStr=false,esc=false,key='',kb='',cap=false,capD=0,capT='',acc='',read=0,lastP=0;
  const fin=txt=>{if(capT==='prof'){try{profile=JSON.parse(txt)}catch(e){}}else if(!txt.includes('"timelinePath"')){try{const s=JSON.parse(txt);if(s.visit||s.activity)segs.push(s)}catch(e){}}};
  const rd=file.stream().getReader(),dec=new TextDecoder();
  for(;;){const{done,value}=await rd.read();if(done)break;
    const c=dec.decode(value,{stream:true});read+=value.length;let st=cap?0:-1;
    for(let i=0;i<c.length;i++){const ch=c.charCodeAt(i);
      if(inStr){if(esc)esc=false;else if(ch===92)esc=true;else if(ch===34){inStr=false;if(depth===1){key=kb;keys.add(key)}}else if(depth===1)kb+=c[i];continue}
      if(ch===34){inStr=true;if(depth===1)kb='';continue}
      if(ch===123||ch===91){depth++;if(ch===123&&!cap){if(depth===3&&key==='semanticSegments'){cap=true;capD=3;capT='seg';st=i}else if(depth===2&&key==='userLocationProfile'){cap=true;capD=2;capT='prof';st=i}}}
      else if(ch===125||ch===93){if(cap&&ch===125&&depth===capD){acc+=c.slice(st,i+1);fin(acc);acc='';cap=false;st=-1}depth--}}
    if(cap)acc+=c.slice(st<0?0:st);
    if(prog&&read-lastP>1048576){lastP=read;prog(read/file.size)}}
  return{segs,keys,profile,depth};
}
function build(segs,home0,prof){
  const fp=((prof||{}).frequentPlaces||[]).find(p=>p.label==='HOME');
  let home=home0||(fp&&ll(fp.placeLocation))||null;
  const pr=s=>((s.visit||{}).topCandidate||{}).probability||0,items=[];
  for(const s of segs.sort((a,b)=>Date.parse(a.startTime)-Date.parse(b.startTime))){
    const p=items[items.length-1];
    if(s.visit&&p&&p.visit&&p.startTime===s.startTime){if(pr(s)>pr(p))items[items.length-1]=s}else items.push(s)}
  if(!items.length)return{error:'The file is valid but contains no visits or trips.'};
  if(!home){const h=items.find(s=>s.visit&&(s.visit.topCandidate||{}).semanticType==='INFERRED_HOME');home=h&&ll(h.visit.topCandidate.placeLocation.latLng)}
  const exc=[];let cur=null,visits=0;
  const open=(t,d)=>({hd:t,hdd:d,ha:null,stops:[],acts:[]});
  const close=h=>{if(cur&&cur.stops.length){cur.ha=h;cur.id='x'+Math.round((cur.hd??cur.stops[0].t0)/1000);exc.push(cur)}};
  for(const s of items){
    if(s.activity){const a=s.activity;
      if((a.topCandidate||{}).type==='IN_PASSENGER_VEHICLE'&&a.distanceMeters>0&&a.start&&a.end){if(!cur)cur=open(null,null);
        cur.acts.push({t0:Date.parse(s.startTime),t1:Date.parse(s.endTime),d1:s.endTime.slice(0,10),s:ll(a.start.latLng),e:ll(a.end.latLng),m:a.distanceMeters})}continue}
    const tc=s.visit.topCandidate||{},pos=tc.placeLocation&&ll(tc.placeLocation.latLng);if(!pos)continue;visits++;
    const isHome=tc.semanticType==='INFERRED_HOME'||(home&&hav(pos,home)<150);
    if(isHome){close({t:Date.parse(s.startTime),date:s.startTime.slice(0,10)});cur=open(Date.parse(s.endTime),s.endTime.slice(0,10))}
    else{if(!cur)cur=open(null,null);
      cur.stops.push({t0:Date.parse(s.startTime),t1:Date.parse(s.endTime),date:s.startTime.slice(0,10),arrive:s.startTime.slice(11,16),depart:s.endTime.slice(11,16),pos,pid:tc.placeId||'',prob:tc.probability||0})}}
  close(null);
  const e=items[items.length-1];
  return{exc,visits,home,range:[items[0].startTime.slice(0,10),(e.endTime||e.startTime).slice(0,10)]};
}
if(typeof importScripts==='function'){
  self.onmessage=async ev=>{try{
    const{file,home}=ev.data,hash=await fingerprint(file),r=await scan(file,p=>self.postMessage({progress:p}));
    if(!r.keys.size||r.depth!==0)return self.postMessage({error:'That file is not complete, valid JSON. Re-export it from Google Maps.'});
    if(!r.keys.has('semanticSegments'))return self.postMessage({error:r.keys.has('timelineObjects')?'This is the older Timeline format, which is not supported. Export Timeline from the Google Maps app on your phone.':'Unrecognized file: no "semanticSegments" found. Export Timeline from the Google Maps app on your phone.'});
    const o=build(r.segs,home,r.profile);o.hash=hash;self.postMessage({done:o});
  }catch(x){self.postMessage({error:'Could not read file: '+x.message})}};
}else if(typeof module!=='undefined')module.exports={scan,build,hav,ll,fingerprint};
