/**
 * 红桥房源观察站 0.5 — 服务端数据中转
 * 机密只放 Netlify Functions 环境变量；严禁放在 HTML/Chrome 扩展。
 * 此接口对现有 Google Apps Script V3.4 向后兼容，不需要再次发布 Apps Script。
 */
import { createHmac, timingSafeEqual } from 'node:crypto';

const AUTH_TTL_MS = 7 * 86400000;
const norm = s => String(s ?? '').trim();
const b64 = x => Buffer.from(x).toString('base64url');
const unb64 = x => Buffer.from(x,'base64url').toString();
const env = k => (globalThis.Netlify?.env?.get?.(k) ?? process.env[k] ?? '');
const response = (body,status=200,origin='') => new Response(JSON.stringify(body),{status,headers:{'content-type':'application/json; charset=utf-8','cache-control':'no-store','access-control-allow-origin':origin||'https://hongqiao-housing-watch.netlify.app','vary':'Origin','access-control-allow-headers':'Content-Type, Authorization','access-control-allow-methods':'POST, OPTIONS','x-content-type-options':'nosniff'}});
const isNetlifyPreviewOrigin = o => /^https:\/\/(?:deploy-preview-\d+|[a-f0-9]{24})--hongqiao-housing-watch\.netlify\.app$/.test(o);
const validOrigin = o => !o || o === 'https://hongqiao-housing-watch.netlify.app' || isNetlifyPreviewOrigin(o) || o.startsWith('chrome-extension://') || (env('HQ_ALLOW_LOCAL')==='true' && /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(o));
function equal(a,b){const x=Buffer.from(String(a)),y=Buffer.from(String(b));return x.length===y.length&&timingSafeEqual(x,y)}
function signature(payload){return createHmac('sha256',env('HQ_SESSION_SECRET')).update(payload).digest('base64url')}
function makeSession(){const payload=b64(JSON.stringify({purpose:'hq-sync',exp:Date.now()+AUTH_TTL_MS}));return payload+'.'+signature(payload)}
function validSession(raw){if(!env('HQ_SESSION_SECRET')||!raw)return false;const [payload,mac,...extra]=String(raw).split('.');if(!payload||!mac||extra.length||!equal(mac,signature(payload)))return false;try{const x=JSON.parse(unb64(payload));return x.purpose==='hq-sync'&&Number(x.exp)>Date.now()&&Number(x.exp)<Date.now()+AUTH_TTL_MS+60000}catch{return false}}
const headerSession = req => (req.headers.get('authorization')||'').replace(/^Bearer\s+/i,'');
function safeHost(url){const u=new URL(url);const h=u.hostname.toLowerCase();return {u,h}}
function identity(record){const {u,h}=safeHost(record.url);if(u.protocol!=='https:')throw Error('只接受 https 官方房源网址');const channel=h==='ke.com'||h.endsWith('.ke.com')?'贝壳':h==='lianjia.com'||h.endsWith('.lianjia.com')?'链家':h==='5i5j.com'||h.endsWith('.5i5j.com')?'我爱我家':null;if(!channel)throw Error('仅支持贝壳、链家与我爱我家官方域名');const m=u.pathname.match(/^\/(?:tj\/)?ershoufang\/(\d{8,})(?:\.html)?\/?$/i);if(!m)throw Error('需要官方单套详情页，不能是小区/列表网址');u.search='';u.hash='';return {channel,id:m[1],key:(channel==='我爱我家'?'5i5j:':'ke:')+m[1],canonical:u.toString()}}
const num=x => Number.isFinite(Number(x))&&Number(x)>0&&Number(x)<100000?Number(x):null;
const str=(s,n=200)=>norm(s).slice(0,n);
const today=()=>new Date().toISOString().slice(0,10);
async function google(action,params={}){
 const scriptUrl=env('HQ_GOOGLE_URL'),token=env('HQ_GOOGLE_TOKEN');if(!scriptUrl||!token)throw Error('云端服务端凭证尚未配置');
 const u=new URL(scriptUrl);if(u.protocol!=='https:'||u.hostname!=='script.google.com'||!/^\/macros\/s\/[^/]+\/exec$/.test(u.pathname))throw Error('云端部署地址配置不正确');
 const cb='hq_service_cb';for(const [k,v] of Object.entries({...params,action,token,callback:cb})){if(v!==undefined&&v!==null)u.searchParams.set(k,String(v))}
 const ctrl=new AbortController();const timer=setTimeout(()=>ctrl.abort(),23000);let r,txt;
 try{r=await fetch(u,{redirect:'follow',signal:ctrl.signal,headers:{'accept':'application/javascript'}});txt=await r.text();}finally{clearTimeout(timer)}
 if(!r.ok)throw Error('Google 云端请求失败（HTTP '+r.status+'）');
 const start=cb+'(';if(!txt.startsWith(start)||!txt.trimEnd().endsWith(');'))throw Error('Google 返回格式异常，请检查 Apps Script 当前部署');
 let value;try{value=JSON.parse(txt.slice(start.length,txt.lastIndexOf(');')))}catch{throw Error('Google 返回数据不可解析')}
 if(!value?.ok){const e=Error(str(value?.error||'Google 操作失败',300));if(value?.conflict)e.conflict=true;throw e}
 return value;
}
async function googlePost(action,params={}) {
 const scriptUrl=env('HQ_GOOGLE_URL'),token=env('HQ_GOOGLE_TOKEN');if(!scriptUrl||!token)throw Error('云端服务端凭证尚未配置');
 const u=new URL(scriptUrl);if(u.protocol!=='https:'||u.hostname!=='script.google.com'||!/^\/macros\/s\/[^/]+\/exec$/.test(u.pathname))throw Error('云端部署地址配置不正确');
 const body=JSON.stringify({...params,action,token});
 if(new TextEncoder().encode(body).length>5*1024*1024)throw Error('云端快照超过单次上传限制，请先缩减照片体积');
 const ctrl=new AbortController();const timer=setTimeout(()=>ctrl.abort(),23000);let r,txt;
 try{r=await fetch(u,{method:'POST',redirect:'follow',signal:ctrl.signal,headers:{'content-type':'application/json','accept':'application/json'},body});txt=await r.text();}finally{clearTimeout(timer)}
 if(!r.ok)throw Error('Google 云端写入失败（HTTP '+r.status+'）');
 let value;try{value=JSON.parse(txt)}catch{throw Error('Google POST 返回格式异常；请确认 Apps Script 已部署 0.5 版单次写入接口')}
 if(!value?.ok){const e=Error(str(value?.error||'Google 写入失败',300));if(value?.conflict)e.conflict=true;throw e}
 return value;
}
function mergeRecord(state,input){
 const id=identity(input);
 if(input.platform&&input.platform!==id.channel)throw Error('渠道与房源链接域名不一致');
 if(input.platformId&&String(input.platformId)!==id.id)throw Error('房源编号与链接不一致');
 const all=Array.isArray(state.houses)?state.houses:(state.houses=[]);
 state.listingCandidates=Array.isArray(state.listingCandidates)?state.listingCandidates:[];
 state.linkLedger=Array.isArray(state.linkLedger)?state.linkLedger:[];
 const matchesCandidate=c=>c.listingKey===id.key||(String(c.platformListingId||'')===id.id&&c.platform===id.channel);
 const candidate=state.listingCandidates.find(matchesCandidate)||null;
 // 当前云端小区目录是唯一有效范围；用户以后新增小区时，无需再改写服务端白名单。
 const isValidCommunity=name=>!!name&&(state.scopes||[]).some(s=>s.name===name);
 const inputCommunity=str(input.community,60);
 const candidateCommunity=str(candidate?.community,60);
 // A previously saved, verified community is the fallback when the listing page
 // does not expose its community in the DOM on this capture.
 const community=isValidCommunity(inputCommunity)?inputCommunity:
   isValidCommunity(candidateCommunity)?candidateCommunity:(inputCommunity||candidateCommunity);
 const validCommunity=isValidCommunity(community);
 const price=num(input.price),area=num(input.area),floor=num(input.floor),total=num(input.totalFloors);
 const url=str(input.url,1000),now=today(),stamp=new Date().toISOString();
 const visitStatus=['未看','看房','看过'].includes(input.visitStatus)?input.visitStatus:'未看';
 const hasVisitChoice=input.visitStatusExplicit===true;
 const incomingTitle=str(input.title,180);
 const effectiveTitle=incomingTitle||str(candidate?.title,180);
 const effectivePrice=price??num(candidate?.price);
 const effectiveArea=area??num(candidate?.area);
 const effectiveRooms=str(input.rooms,50)||str(candidate?.rooms,50);
 const namedCommunity=!!community&&!['待匹配小区','待核实','未知'].includes(community);
 // 资料齐全但小区不在用户监控目录时，归入监控外线索，而不是“待补全”。
 const outsideScope=namedCommunity&&!validCommunity&&effectivePrice!==null&&effectiveArea!==null&&!!effectiveRooms&&!!effectiveTitle;
 const images=Array.isArray(input.images)?input.images.filter(x=>typeof x==='string'&&/^https:\/\//i.test(x)).slice(0,12).map(x=>x.slice(0,1000)):[];
 const src={channel:id.channel,platformId:id.id,url:id.canonical,rawUrl:url,originalUrl:url,urlType:'官方单套详情',relation:'Chrome用户主动打开的页面（DOM提取）',checked:now};
 let out,mutation=false;
 const missing=v=>v===null||v===undefined||v===''||v==='待核实';
 const addMissing=(target,key,value)=>{
  if(missing(target[key])&&value!==null&&value!==undefined&&value!==''){
   target[key]=value;mutation=true;
  }
 };
 const addImages=(target)=>{
  const old=Array.isArray(target.sourceImages)?target.sourceImages:[];
  const next=[...new Set([...old,...images])].slice(0,25);
  if(next.length!==old.length){target.sourceImages=next;mutation=true;}
 };
 const found=all.find(h=>(h.sources||[]).some(s=>{
  try{return identity({url:s.url||s.originalUrl}).key===id.key}catch{return false}
 }));
 if(found){
  if(found.deletedAt||found.archived)return {status:'already_hidden',houseId:found.id};
  found.sources=Array.isArray(found.sources)?found.sources:[];
  const oldSource=found.sources.find(s=>{try{return identity({url:s.url||s.originalUrl}).key===id.key}catch{return false}});
  if(!oldSource){found.sources.push(src);mutation=true;}
  else{
   if(oldSource.checked!==now){oldSource.checked=now;mutation=true;}
   if((oldSource.originalUrl||oldSource.url)!==url){oldSource.originalUrl=url;oldSource.rawUrl=url;mutation=true;}
  }
  const oldPrice=num(found.price);
  if(price!==null&&oldPrice!==price){
   found.events=Array.isArray(found.events)?found.events:[];
   found.events.unshift({id:'CAP-'+Date.now().toString(36),date:stamp,kind:'price',title:'插件观测到报价变化',desc:`${oldPrice??'未知'}万 → ${price}万；来自用户当时浏览的官网页面`,prevPrice:oldPrice,newPrice:price,sourceUrl:url});
   found.price=price;mutation=true;
  }
  if((!found.title||/待补|待核实/.test(String(found.title)))&&incomingTitle){found.title=incomingTitle;mutation=true;}
  if(missing(found.community)&&validCommunity){found.community=community;mutation=true;}
  for(const [k,v] of [
   ['area',area],['floor',floor],['total',total],['rooms',str(input.rooms,50)],
   ['floorBand',str(input.floorBand,60)],['orient',str(input.orientation,30)],['decoration',str(input.decoration,50)]
  ])addMissing(found,k,v);
  if((!found.elevator||found.elevator==='未知')&&['有','无'].includes(input.elevator)){found.elevator=input.elevator;mutation=true;}
  addImages(found);
  // If an earlier capture archived photos while this listing was still a candidate,
  // preserve both the source URLs and Drive previews when it is matched to a house.
  if(candidate){
   const candidateImages=Array.isArray(candidate.sourceImages)?candidate.sourceImages:[];
   const oldFoundImages=Array.isArray(found.sourceImages)?found.sourceImages:[];
   const mergedImages=[...new Set([...oldFoundImages,...candidateImages])].slice(0,25);
   if(mergedImages.length!==oldFoundImages.length){found.sourceImages=mergedImages;mutation=true;}
   const candidateMedia=Array.isArray(candidate.media)?candidate.media:[];
   found.media=Array.isArray(found.media)?found.media:[];
   const mediaKeys=new Set(found.media.flatMap(m=>[m.driveFileId?'id:'+m.driveFileId:'',m.sourceUrl?'url:'+m.sourceUrl:'']).filter(Boolean));
   for(const media of candidateMedia){
    const keys=[media.driveFileId?'id:'+media.driveFileId:'',media.sourceUrl?'url:'+media.sourceUrl:''].filter(Boolean);
    if(keys.some(key=>mediaKeys.has(key)))continue;
    found.media.push(media);keys.forEach(key=>mediaKeys.add(key));mutation=true;
   }
  }
  if(hasVisitChoice&&found.visitStatus!==visitStatus){
   const previous=['未看','看房','看过'].includes(found.visitStatus)?found.visitStatus:'未看';
   found.visitStatus=visitStatus;
   found.visitStatusChangedAt=stamp;
   if(visitStatus==='看过'&&previous!=='看过')found.visitSeenAt=stamp;
   found.visitStatusHistory=Array.isArray(found.visitStatusHistory)?found.visitStatusHistory:[];
   found.visitStatusHistory.push({id:'capture-'+Date.now().toString(36),from:previous,to:visitStatus,changedAt:stamp});
   mutation=true;
  }
  if(found.lastSeen!==now){found.lastSeen=now;mutation=true;}
  const candidateCount=state.listingCandidates.length;
  state.listingCandidates=state.listingCandidates.filter(c=>!matchesCandidate(c));
  if(state.listingCandidates.length!==candidateCount)mutation=true;
  out={status:'unchanged',houseId:found.id};
 }else if(validCommunity){
  const nums=all.map(h=>Number(/TJ-HQ-(\d+)/.exec(h.id||'')?.[1]||0));
  const next='TJ-HQ-'+String(Math.max(0,...nums)+1).padStart(4,'0');
  const candidateVisit=['未看','看房','看过'].includes(candidate?.visitStatus)?candidate.visitStatus:'未看';
  const chosenVisit=hasVisitChoice?visitStatus:candidateVisit;
  const candidateDefects=Array.isArray(candidate?.defects)?candidate.defects:[];
  const defects=[...new Set(candidateDefects)];
  const floorValue=floor??num(candidate?.floor);
  const totalValue=total??num(candidate?.totalFloors??candidate?.total);
  const top=!!(floorValue&&totalValue&&floorValue===totalValue)||candidate?.top===true||defects.includes('top');
  if(top&&!defects.includes('top'))defects.push('top');
  const h={
   id:next,origin:'Chrome人工采集',community,
   title:incomingTitle||str(candidate?.title,180)||community+' · 待补',
   area:area??num(candidate?.area),price:price??num(candidate?.price),
   rooms:str(input.rooms,50)||str(candidate?.rooms,50)||'待核实',
   floor:floorValue,total:totalValue,
   floorBand:str(input.floorBand,60)||str(candidate?.floorBand,60),
   elevator:['有','无'].includes(input.elevator)?input.elevator:(['有','无'].includes(candidate?.elevator)?candidate.elevator:'未知'),
   env:(state.scopes||[]).find(s=>s.name===community)?.env||'待评',
   noise:candidate?.noise||'未知',legal:candidate?.legal||'待核实',
   decoration:str(input.decoration,50)||str(candidate?.decoration,50)||'待核实',
   orient:str(input.orientation,30)||str(candidate?.orient,30)||'待核实',
   defects,drawbacks:Array.isArray(candidate?.drawbacks)?candidate.drawbacks:[],
   suitability:candidate?.suitability||'待判断',
   stage:candidate?.stage||'观察中',top,duplex:!!candidate?.duplex,
   firstSeen:candidate?.firstSeen||now,lastSeen:now,
   note:candidate?.note||'Chrome 插件采集：用户主动打开官网页面；字段待现场核验。',
   sources:[src],
   events:[...(Array.isArray(candidate?.events)?candidate.events:[]),{id:'CAP-'+Date.now().toString(36),date:stamp,kind:'manual',title:candidate?'待补全房源自动建档':'首次采集',desc:candidate?'Chrome 插件补齐页面信息，并沿用已确认的小区归属':'Chrome 插件一键同步官方房源详情页'}],
   sourceImages:[...new Set([...(Array.isArray(candidate?.sourceImages)?candidate.sourceImages:[]),...images])].slice(0,25),
   media:Array.isArray(candidate?.media)?candidate.media:[],
   visitStatus:chosenVisit,
   visitStatusChangedAt:hasVisitChoice?stamp:(candidate?.visitStatusChangedAt||stamp)
  };
  if(chosenVisit==='看过')h.visitSeenAt=candidate?.visitSeenAt||stamp;
  if(top){if(!h.defects.includes('top'))h.defects.push('top');if(!h.suitability||h.suitability==='待判断')h.suitability='不合适';if(!h.stage||h.stage==='观察中')h.stage='硬伤排除';h.excludedReason='顶层';}
  all.push(h);
  state.listingCandidates=state.listingCandidates.filter(c=>!matchesCandidate(c));
  mutation=true;
  out={status:'created',houseId:next};
 }else{
  if(candidate){
   const oldImages=Array.isArray(candidate.sourceImages)?candidate.sourceImages:[];
   const nextImages=[...new Set([...oldImages,...images])].slice(0,25);
   if(nextImages.length!==oldImages.length){candidate.sourceImages=nextImages;mutation=true;}
   if(incomingTitle&&candidate.title!==incomingTitle){candidate.title=incomingTitle;mutation=true;}
   for(const [k,v] of [['area',area],['price',price],['floor',floor],['totalFloors',total],['rooms',str(input.rooms,50)],['floorBand',str(input.floorBand,60)],['orient',str(input.orientation,30)],['elevator',str(input.elevator,10)]]){
    if(v!==null&&v!==undefined&&v!==''&&candidate[k]!==v){candidate[k]=v;mutation=true;}
   }
   if(isValidCommunity(inputCommunity)&&candidate.community!==inputCommunity){candidate.community=inputCommunity;mutation=true;}
   if((!candidate.community||candidate.community==='待匹配小区'||candidate.community==='待核实')&&inputCommunity&&candidate.community!==inputCommunity){candidate.community=inputCommunity;mutation=true;}
   if(candidate.originalUrl!==url){candidate.originalUrl=url;mutation=true;}
   if(candidate.canonicalUrl!==id.canonical){candidate.canonicalUrl=id.canonical;mutation=true;}
   if(candidate.lastSeen!==now){candidate.lastSeen=now;mutation=true;}
   if(hasVisitChoice&&candidate.visitStatus!==visitStatus){candidate.visitStatus=visitStatus;candidate.visitStatusChangedAt=stamp;if(visitStatus==='看过')candidate.visitSeenAt=stamp;mutation=true;}
   const nextCandidateStatus=outsideScope?'outside_scope':'incomplete';
   const nextRecordStatus=outsideScope?'小区不在当前监控目录':'核心资料待补全';
   const nextReviewReason=outsideScope?'小区不在当前监控目录':'核心资料尚未齐全';
   if(candidate.candidateStatus!==nextCandidateStatus){candidate.candidateStatus=nextCandidateStatus;mutation=true;}
   if(candidate.recordStatus!==nextRecordStatus){candidate.recordStatus=nextRecordStatus;mutation=true;}
   if(candidate.reviewReason!==nextReviewReason){candidate.reviewReason=nextReviewReason;mutation=true;}
   out={status:outsideScope?(mutation?'outside_scope_updated':'outside_scope_unchanged'):'pending_unchanged',candidateId:candidate.candidateId};
  }else{
   const c={
    candidateId:'PENDING-'+(id.channel==='我爱我家'?'5I5J-':'KE-')+id.id,
    platform:id.channel,platformListingId:id.id,listingKey:id.key,
    originalUrl:url,canonicalUrl:id.canonical,community:community||'待匹配小区',
    title:incomingTitle||id.channel+' · '+id.id,area,price,
    rooms:str(input.rooms,50),floor,totalFloors:total,floorBand:str(input.floorBand,60),
    orient:str(input.orientation,30),elevator:str(input.elevator,10)||'未知',
    firstSeen:now,lastSeen:now,
    recordStatus:outsideScope?'小区不在当前监控目录':'核心资料待补全',
    candidateStatus:outsideScope?'outside_scope':'incomplete',
    reviewReason:outsideScope?'小区不在当前监控目录':'核心资料尚未齐全',
    sourceCheck:'用户当前浏览器页面 DOM',providedBy:'Chrome 插件',
    urlVerifiedStructure:true,detailsVerifiedByPlatform:false,sourceImages:images,
    visitStatus,visitStatusChangedAt:stamp,visitSeenAt:visitStatus==='看过'?stamp:null
   };
   state.listingCandidates.push(c);mutation=true;
   out={status:outsideScope?'outside_scope_created':'pending_community',candidateId:c.candidateId};
  }
 }
 const pending=String(out.status).startsWith('pending_');
 const outside=String(out.status).startsWith('outside_scope');
 const linkedId=out.houseId||out.candidateId||found?.id||'';
 const nextLedgerStatus=out.status==='already_hidden'?'archived':outside?'outside_scope':pending?'pending_verification':'active';
 const old=state.linkLedger.find(x=>x.key===id.key);
 if(old){
  if(old.lastSeen!==now){old.lastSeen=now;mutation=true;}
  if(old.originalUrl!==url){old.originalUrl=url;mutation=true;}
  if(linkedId&&old.houseId!==linkedId){old.houseId=linkedId;mutation=true;}
  if(old.status!==nextLedgerStatus){old.status=nextLedgerStatus;mutation=true;}
 }else{
  state.linkLedger.push({key:id.key,houseId:linkedId,channel:id.channel,platformId:id.id,originalUrl:url,canonicalUrl:id.canonical,status:nextLedgerStatus,firstSeen:now,lastSeen:now,note:'Chrome 插件直接同步'});
  mutation=true;
 }
 if(out.status==='unchanged'&&mutation)out.status='updated';
 if(out.status==='pending_unchanged'&&mutation)out.status='pending_updated';
 return out;
}
async function commitWholeState(state,version){
 const uploadId='hq'+Date.now().toString(36)+Math.random().toString(36).slice(2,12);
 return googlePost('snapshotCommit',{uploadId,expectedVersion:version,state});
}
async function ingest(record){
 // 幂等：同一平台+编号只保留一条；新版价格不同才生成事件。
 const identityInfo=identity(record);
 for(let attempt=0;attempt<3;attempt++){
  const latest=await google('load');if(!latest.state?.houses||!Array.isArray(latest.state.scopes))throw Error('云端数据未初始化；拒绝写入，防止覆盖');
  const st=latest.state;const result=mergeRecord(st,record);
  if(['unchanged','pending_unchanged','outside_scope_unchanged','already_hidden'].includes(result.status))return {...result,version:latest.version,platformKey:identityInfo.key};
  try{const end=await commitWholeState(st,Number(latest.version||0));return {...result,version:end.version,platformKey:identityInfo.key}}
  catch(e){if(!e.conflict&&!/版本已变化|版本冲突/.test(e.message))throw e;if(attempt===2)throw Error('云端有并发写入冲突，已留在本地重试队列');await new Promise(r=>setTimeout(r,350*(attempt+1)))}
 }
}

/* Media records are references only; actual bytes are privately owned by Drive.
 * Never accept a client-provided URL as a Drive file identity.
 * Existing houses are never deleted; photo/gallery updates are additive.
 */
async function attachMedia(data){
 const houseId=str(data.houseId,90),candidateId=str(data.candidateId,90);
 const isHouse=/^TJ-HQ-\d+$/.test(houseId);
 const isCandidate=/^PENDING-(?:5I5J-|KE-)\d{8,}$/.test(candidateId);
 const item=data.media||{};
 const driveFileId=str(item.driveFileId,140),mimeType=str(item.mimeType,60),sourceUrl=str(item.sourceUrl,1000);
 if(isHouse===isCandidate||!/^[A-Za-z0-9_-]{10,120}$/.test(driveFileId)||
   !/^(image\/(jpeg|png|webp)|video\/(mp4|quicktime|webm))$/.test(mimeType))throw Error('媒体记录字段无效');
 for(let attempt=0;attempt<3;attempt++){
  const latest=await google('load');
  if(!latest.state?.houses)throw Error('云端数据不存在，拒绝覆盖');
  const target=isHouse?latest.state.houses.find(h=>h.id===houseId):latest.state.listingCandidates.find(c=>c.candidateId===candidateId);
  if(!target||target.deletedAt)throw Error('对应房源或待补全线索不存在，媒体尚未关联，请检查');
  target.media=Array.isArray(target.media)?target.media:[];
  if(target.media.some(x=>x.driveFileId===driveFileId||(sourceUrl&&x.sourceUrl===sourceUrl)))return {status:'unchanged',houseId:isHouse?houseId:'',candidateId:isCandidate?candidateId:'',version:latest.version};
  const media={driveFileId,mimeType,name:str(item.name,160),size:Number(item.size)||0,
    source:str(item.source,60)||'手动上传',sourceUrl,
    previewData:/^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(String(item.previewData||''))&&String(item.previewData).length<=7000?String(item.previewData):'',
    createdAt:new Date().toISOString(),
    driveUrl:'https://drive.google.com/file/d/'+encodeURIComponent(driveFileId)+'/view'};
  target.media.push(media);
  try{const out=await commitWholeState(latest.state,Number(latest.version||0));return {status:'added',houseId:isHouse?houseId:'',candidateId:isCandidate?candidateId:'',version:out.version,media}}
  catch(e){if(!e.conflict&&!/版本已变化|版本冲突/.test(e.message))throw e;if(attempt===2)throw e;}
 }
}


async function attachMediaBatch(data){
 const raw=Array.isArray(data.items)?data.items:[];
 if(!raw.length)return {status:'unchanged',added:0,unchanged:0,version:null};
 if(raw.length>12)throw Error('单次最多登记12张照片');
 const items=raw.map(entry=>{
  const houseId=str(entry?.houseId,90),candidateId=str(entry?.candidateId,90);
  const isHouse=/^TJ-HQ-\d+$/.test(houseId),isCandidate=/^PENDING-(?:5I5J-|KE-)\d{8,}$/.test(candidateId);
  const media=entry?.media||{},driveFileId=str(media.driveFileId,140),mimeType=str(media.mimeType,60);
  if(isHouse===isCandidate||!/^[A-Za-z0-9_-]{10,120}$/.test(driveFileId)||
   !/^(image\/(jpeg|png|webp)|video\/(mp4|quicktime|webm))$/.test(mimeType))throw Error('媒体记录字段无效');
  return {houseId,candidateId,isHouse,isCandidate,driveFileId,mimeType,sourceUrl:str(media.sourceUrl,1000),media};
 });
 for(let attempt=0;attempt<3;attempt++){
  const latest=await google('load');
  if(!latest.state?.houses||!Array.isArray(latest.state.listingCandidates))throw Error('云端数据不存在，拒绝覆盖');
  let added=0,unchanged=0;
  const now=new Date().toISOString();
  for(const item of items){
   const target=item.isHouse
    ?latest.state.houses.find(h=>h.id===item.houseId)
    :latest.state.listingCandidates.find(c=>c.candidateId===item.candidateId);
   if(!target||target.deletedAt)throw Error('对应房源或待补全线索不存在，媒体尚未关联，请检查');
   target.media=Array.isArray(target.media)?target.media:[];
   if(target.media.some(x=>x.driveFileId===item.driveFileId||(item.sourceUrl&&x.sourceUrl===item.sourceUrl))){unchanged++;continue;}
   target.media.push({
    driveFileId:item.driveFileId,mimeType:item.mimeType,
    name:str(item.media.name,160),size:Number(item.media.size)||0,
    source:str(item.media.source,60)||'手动上传',sourceUrl:item.sourceUrl,
    previewData:/^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(String(item.media.previewData||''))&&String(item.media.previewData).length<=7000?String(item.media.previewData):'',
    createdAt:now,
    driveUrl:'https://drive.google.com/file/d/'+encodeURIComponent(item.driveFileId)+'/view'
   });
   added++;
  }
  if(!added)return {status:'unchanged',added:0,unchanged,version:latest.version};
  try{
   const out=await commitWholeState(latest.state,Number(latest.version||0));
   return {status:'added',added,unchanged,version:out.version};
  }catch(e){
   if(!e.conflict&&!/版本已变化|版本冲突/.test(e.message))throw e;
   if(attempt===2)throw e;
  }
 }
}

export default async function handler(request){
 const origin=request.headers.get('origin')||'';if(!validOrigin(origin))return response({ok:false,error:'未允许的调用来源'},403,'https://hongqiao-housing-watch.netlify.app');
 if(request.method==='OPTIONS'){const h=response({},200,origin).headers;return new Response(null,{status:204,headers:h})}
 if(request.method!=='POST')return response({ok:false,error:'仅接受 POST'},405,origin);
 let data;try{data=await request.json()}catch{return response({ok:false,error:'请求格式错误'},400,origin)}
 const action=norm(data?.action);
 if(action==='login'){
  if(!env('HQ_PIN')||!env('HQ_SESSION_SECRET'))return response({ok:false,error:'云端安全配置尚未设置'},503,origin);
  // PIN is a simple everyday access barrier; no brute-force lockout is applied.
  if(!/^\d{4}$/.test(String(data.pin||''))||!equal(data.pin,env('HQ_PIN')))return response({ok:false,error:'PIN 不正确'},401,origin);
  return response({ok:true,session:makeSession(),expiresIn:AUTH_TTL_MS},200,origin);
 }
 if(action==='health')return response({ok:true,configured:!!(env('HQ_GOOGLE_URL')&&env('HQ_GOOGLE_TOKEN')&&env('HQ_PIN')&&env('HQ_SESSION_SECRET'))},200,origin);
 // Public read-only mode: anyone may view the housing data; all mutations remain PIN-session protected.
 if(action==='load'||action==='ping'){
  try{const result=await google(action);return response(result,200,origin)}
  catch(e){const status=e.conflict?409:/令牌|尚未配置/.test(e.message)?503:502;return response({ok:false,error:e.message,conflict:!!e.conflict},status,origin)}
 }
 if(!validSession(headerSession(request)))return response({ok:false,error:'登录已过期，请输入四位 PIN'},401,origin);
 try{
  if(action==='capture'){
   if(!data.record||typeof data.record!=='object')return response({ok:false,error:'缺少房源数据'},400,origin);
   const result=await ingest(data.record);return response({ok:true,...result},200,origin);
  }
  // H5 edits use the same atomic Apps Script snapshotCommit API as the Chrome extension.
  // This replaces hundreds of 380-character GET chunks with one authenticated POST.
  if(action==='mediaAttachBatch'){
   const result=await attachMediaBatch(data);return response({ok:true,...result},200,origin);
  }
  if(action==='mediaAttach'){
   const result=await attachMedia(data);return response({ok:true,...result},200,origin);
  }
  if(action==='mediaRead'){
   const driveFileId=str(data.driveFileId,140),offset=Number(data.offset??0),length=Number(data.length??512*1024);
   if(!/^[A-Za-z0-9_-]{10,120}$/.test(driveFileId)||!Number.isSafeInteger(offset)||offset<0||
      !Number.isSafeInteger(length)||length<1||length>512*1024)return response({ok:false,error:'图片读取参数无效'},400,origin);
   const result=await google('mediaRead',{driveFileId,offset,length});
   return response(result,200,origin);
  }
  if(['mediaStart','mediaPart','mediaFinish'].includes(action)){
   // Only an authenticated Netlify session can proxy file operations.
   const params={...data};delete params.action;delete params.token;delete params.session;delete params.pin;
   const result=await googlePost(action,params);return response(result,200,origin);
  }
  if(action==='snapshotCommit'){
   const expectedVersion=Number(data.expectedVersion),state=data.state;
   if(!Number.isInteger(expectedVersion)||expectedVersion<0||!state||typeof state!=='object'||Array.isArray(state)||!Array.isArray(state.houses)||!Array.isArray(state.scopes)){
    return response({ok:false,error:'快照或版本格式不正确'},400,origin);
   }
   const uploadId='hq'+Date.now().toString(36)+Math.random().toString(36).slice(2,12);
   const result=await googlePost('snapshotCommit',{uploadId,expectedVersion,state});
   return response({ok:true,version:Number(result.version),updatedAt:result.updatedAt||'',snapshotId:result.snapshotId||uploadId},200,origin);
  }
  if(!['ping','load','config','configSave','begin','chunk','commit'].includes(action))return response({ok:false,error:'操作不被允许'},400,origin);
  const params={...data};delete params.action;delete params.token;delete params.callback;delete params.session;const res=await google(action,params);
  return response(res,200,origin);
 }catch(e){const status=e.conflict?409:/令牌|尚未配置/.test(e.message)?503:502;return response({ok:false,error:e.message,conflict:!!e.conflict},status,origin)}
}
