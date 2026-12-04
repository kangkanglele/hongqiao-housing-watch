import assert from 'node:assert/strict';
import { randomInt } from 'node:crypto';
import handler from '../netlify/functions/hq-api.mjs';
process.env.HQ_GOOGLE_URL='https://script.google.com/macros/s/TESTDEPLOY/exec';
process.env.HQ_GOOGLE_TOKEN='unit-test-secret-NOT-PRODUCTION';
const testPin=String(randomInt(1000,10000));
const wrongPin=String((Number(testPin)+1)%9000+1000);
process.env.HQ_PIN=testPin;
process.env.HQ_SESSION_SECRET='unit-test-session-secret-with-plenty-of-entropy-123';
let version=8, staging=[];
let state={houses:[],scopes:[{id:'S6',name:'水木天成碧杉园',env:'B'}],quarantine:[],listingCandidates:[],linkLedger:[],marketScans:[{id:'A'}],saleLeads:[{id:'B'}],pageConfig:{colorPrimary:'#167a63'},visitSessions:[{id:'VISIT-OLD',entries:[]}]};
const oldFetch=globalThis.fetch;
let snapshotPostCalls=0;
globalThis.fetch=async (url,opts)=>{
 const u=new URL(url);assert.equal(u.hostname,'script.google.com');
 if(opts?.method==='POST'){
  const body=JSON.parse(opts.body);assert.equal(body.action,'snapshotCommit');assert.equal(body.token,process.env.HQ_GOOGLE_TOKEN);
  snapshotPostCalls++;
  let result;
  if(Number(body.expectedVersion)!==version)result={ok:false,conflict:true,version,error:'版本已变化'};
  else{state=structuredClone(body.state);version++;result={ok:true,version,updatedAt:'2026-11-19T09:00:01Z',houses:state.houses.length,scopes:state.scopes.length,normalizedUpdated:true,snapshotId:body.uploadId};}
  return new Response(JSON.stringify(result),{status:200,headers:{'content-type':'application/json'}});
 }
 assert.equal(u.searchParams.get('token'),process.env.HQ_GOOGLE_TOKEN);
 const q=Object.fromEntries(u.searchParams);let r;
 if(q.action==='load')r={ok:true,state:structuredClone(state),version,updatedAt:'2026-11-19T09:00:00Z'};
 else if(q.action==='ping')r={ok:true,version};
 else if(q.action==='mediaRead')r={ok:true,driveFileId:q.driveFileId,mimeType:'image/jpeg',size:3,offset:Number(q.offset),next:3,done:true,base64:'AQID'};
 else if(q.action==='begin')r=Number(q.expectedVersion)===version?{ok:true,uploadId:q.uploadId}:{ok:false,conflict:true,error:'版本已变化'};
 else if(q.action==='chunk'){staging[Number(q.index)]=q.data;r={ok:true}}
 else if(q.action==='commit'){state=JSON.parse(staging.join(''));version+=1;staging=[];r={ok:true,version,updatedAt:'2026-11-19T09:00:01Z'};}
 else if(q.action==='config')r={ok:true,config:state.pageConfig,hash:'hash'};
 else r={ok:false,error:'bad action'};
 return new Response('hq_service_cb('+JSON.stringify(r)+');',{status:200,headers:{'content-type':'text/javascript'}});
};
const root='https://hongqiao-housing-watch.netlify.app/.netlify/functions/hq-api';
async function call(action,data={},session=''){
 const req=new Request(root,{method:'POST',headers:{'content-type':'application/json','origin':'https://hongqiao-housing-watch.netlify.app',...(session?{authorization:'Bearer '+session}:{})},body:JSON.stringify({action,...data})});
 const res=await handler(req);return {status:res.status,body:await res.json()};
}
const bad=await call('login',{pin:wrongPin});assert.equal(bad.status,401);
const login=await call('login',{pin:testPin});assert.equal(login.status,200);const session=login.body.session;
assert.ok(session);const noAuth=await call('load');assert.equal(noAuth.status,200,'public read-only load should not require PIN');assert.equal(noAuth.body.version,8);
const publicPing=await call('ping');assert.equal(publicPing.status,200);
const previewHealth=await handler(new Request(root,{method:'POST',headers:{origin:'https://deploy-preview-8--hongqiao-housing-watch.netlify.app','content-type':'application/json'},body:JSON.stringify({action:'health'})}));
assert.equal(previewHealth.status,200,'approved Netlify PR preview alias may call health');
assert.equal((await previewHealth.json()).configured,true);
const hashedPreview=await handler(new Request(root,{method:'POST',headers:{origin:'https://6affb154e51ace2e467538f7--hongqiao-housing-watch.netlify.app','content-type':'application/json'},body:JSON.stringify({action:'health'})}));
assert.equal(hashedPreview.status,200,'Netlify deploy permalink origin must be allowed');
const untrustedPreview=await handler(new Request(root,{method:'POST',headers:{origin:'https://deploy-preview-8--another-site.netlify.app','content-type':'application/json'},body:JSON.stringify({action:'health'})}));
assert.equal(untrustedPreview.status,403,'other Netlify sites must remain blocked');

const noAuthWrite=await call('begin',{uploadId:'upload0001',expectedVersion:8});assert.equal(noAuthWrite.status,401,'mutations must still require a PIN session');
const old=await call('load',{},session);assert.equal(old.body.version,8);
const mediaReadNoSession=await call('mediaRead',{driveFileId:'drive-image-1234567890',offset:0,length:512*1024});
assert.equal(mediaReadNoSession.status,401,'private Drive image reads must require a PIN session');
const mediaReadOk=await call('mediaRead',{driveFileId:'drive-image-1234567890',offset:0,length:512*1024},session);
assert.equal(mediaReadOk.status,200,'authenticated image proxy should return a private image chunk');
assert.equal(mediaReadOk.body.base64,'AQID');
assert.equal(mediaReadOk.body.mimeType,'image/jpeg');

const item={platform:'贝壳',platformId:'101126703003',url:'https://m.ke.com/tj/ershoufang/101126703003.html?shareSource=beike_app',community:'水木天成碧杉园',title:'碧杉园南向一居',area:71.31,price:56,rooms:'1居',floorBand:'高楼层/7层',totalFloors:7,orientation:'南'};
const first=await call('capture',{record:item},session);assert.equal(first.body.status,'created');assert.equal(state.houses.length,1);assert.equal(state.houses[0].price,56);assert.equal(state.marketScans.length,1);assert.equal(state.saleLeads.length,1);assert.equal(state.visitSessions.length,1);assert.equal(snapshotPostCalls,1,'one capture must use one Apps Script POST');
const repeat=await call('capture',{record:item},session);assert.equal(repeat.body.status,'unchanged');assert.equal(state.houses.length,1);assert.equal(snapshotPostCalls,1,'unchanged capture must not write a snapshot');

// Metadata-only capture changes must be committed, not misclassified as unchanged.
state.listingCandidates.push({candidateId:'PENDING-DUP-KE-101126703003',platform:'贝壳',platformListingId:'101126703003',listingKey:'ke:101126703003',community:'水木天成碧杉园',originalUrl:item.url});
state.houses[0].area=null;state.houses[0].floor=null;state.houses[0].total=null;
state.houses[0].floorBand='';state.houses[0].rooms='待核实';state.houses[0].orient='待核实';
const metadataOnly=await call('capture',{record:{...item,price:56,area:71.31,rooms:'1室1厅',floor:2,totalFloors:7,floorBand:'中楼层/7层',orientation:'南'}},session);
assert.equal(metadataOnly.body.status,'updated','newly extracted property fields must trigger a cloud snapshot');
assert.equal(state.houses[0].area,71.31);
assert.equal(state.houses[0].floor,2);
assert.equal(state.houses[0].floorBand,'中楼层/7层');
assert.equal(state.houses[0].rooms,'1室1厅');
assert.equal(state.listingCandidates.length,0,'a candidate duplicated by an existing house must be removed');
assert.equal(state.linkLedger.find(x=>x.key==='ke:101126703003').houseId,state.houses[0].id);
assert.equal(snapshotPostCalls,2,'metadata-only update and candidate cleanup must commit once');
state.houses[0].defects=['duplex'];state.houses[0].note='现场测试重要备注';
const changed=await call('capture',{record:{...item,price:54}},session);assert.equal(changed.body.status,'updated');assert.equal(state.houses.length,1);assert.equal(state.houses[0].price,54);assert.ok(state.houses[0].defects.includes('duplex'));assert.equal(state.houses[0].note,'现场测试重要备注');assert.equal(state.houses[0].events.filter(x=>x.kind==='price').length,1);assert.equal(snapshotPostCalls,3,'price update must use one snapshot POST');
const unknown=await call('capture',{record:{...item,platform:'我爱我家',url:'https://m.5i5j.com/tj/ershoufang/819644244.html',platformId:'819644244',community:''}},session);
assert.equal(unknown.body.status,'pending_community');assert.equal(state.houses.length,1);assert.equal(state.listingCandidates.length,1);assert.equal(snapshotPostCalls,4,'pending candidate must use one snapshot POST');
// If the candidate already has a confirmed monitored community, use it when
// the current page DOM does not expose the community name and promote it to a house.
state.listingCandidates[0].community='水木天成碧杉园';
const promoted=await call('capture',{record:{...item,platform:'我爱我家',url:'https://m.5i5j.com/tj/ershoufang/819644244.html',platformId:'819644244',community:'',price:55,area:70.2}},session);
assert.equal(promoted.body.status,'created','a known candidate community should allow automatic promotion');
assert.equal(state.houses.length,2);
assert.equal(state.houses[1].community,'水木天成碧杉园');
assert.equal(state.houses[1].price,55);
assert.equal(state.houses[1].area,70.2);
assert.equal(state.listingCandidates.length,0,'promoted candidate must leave the pending list');
assert.equal(state.linkLedger.find(x=>x.key==='5i5j:819644244').houseId,state.houses[1].id);
assert.equal(snapshotPostCalls,5,'candidate promotion must commit one snapshot');

// A complete listing outside the configured community watchlist is not an
// incomplete candidate and must not be silently promoted into the house list.
const outsideItem={...item,platform:'我爱我家',platformId:'819741515',
 url:'https://m.5i5j.com/tj/ershoufang/819741515.html',community:'涟源里',
 title:'急卖，南北通透大两居室 不到顶 有车位 随时看房',
 price:65,area:71.32,rooms:'2室1厅',floorBand:'高楼层/6层',orientation:'南北',
 images:['https://3dvr-cdn.5i5j.com/wateracturalSurvey/1755520460186.jpg','https://3dvr-cdn.5i5j.com/wateracturalSurvey/1755520469855.jpg']};
const outside=await call('capture',{record:outsideItem},session);
assert.equal(outside.body.status,'outside_scope_created');
assert.equal(state.houses.length,2,'out-of-scope listing must not enter the monitored house list');
assert.equal(state.listingCandidates.length,1);
assert.equal(state.listingCandidates[0].community,'涟源里');
assert.equal(state.listingCandidates[0].candidateStatus,'outside_scope');
assert.equal(state.listingCandidates[0].sourceImages.length,2,'captured gallery URLs must be retained on the candidate');
assert.equal(state.linkLedger.find(x=>x.key==='5i5j:819741515').status,'outside_scope');
const beforeOutsideRepeat=snapshotPostCalls;
const outsideRepeat=await call('capture',{record:outsideItem},session);
assert.equal(outsideRepeat.body.status,'outside_scope_unchanged');
assert.equal(snapshotPostCalls,beforeOutsideRepeat,'unchanged out-of-scope recapture must not write a new snapshot');
const thirdParty=await call('capture',{record:{...item,url:'https://anjuke.com/tj/ershoufang/101126703003.html'}},session);assert.equal(thirdParty.status,502);assert.equal(state.houses.length,2);
const opts=await handler(new Request(root,{method:'OPTIONS',headers:{origin:'chrome-extension://abcdefgh'}}));assert.equal(opts.status,204);
assert.equal(snapshotPostCalls,6,'each successful mutation must be one Apps Script POST');
// V2: a new capture defaults to 未看; an explicit edit moves it into the timeless pending list.
assert.equal(state.houses[0].visitStatus,'未看');
const visitPending=await call('capture',{record:{...item,price:54,visitStatus:'看房',visitStatusExplicit:true}},session);
assert.equal(visitPending.body.status,'updated');
assert.equal(state.houses[0].visitStatus,'看房');
const beforeNoOp=snapshotPostCalls;
const recapture=await call('capture',{record:{...item,price:54,visitStatus:'未看',visitStatusExplicit:false}},session);
assert.equal(recapture.body.status,'unchanged','recapture without touching visit selector must preserve earlier intent');
assert.equal(state.houses[0].visitStatus,'看房');
assert.equal(snapshotPostCalls,beforeNoOp);
const visitSeen=await call('capture',{record:{...item,price:54,visitStatus:'看过',visitStatusExplicit:true}},session);
assert.equal(visitSeen.body.status,'updated');
assert.equal(state.houses[0].visitStatus,'看过');
assert.ok(Number.isFinite(Date.parse(state.houses[0].visitSeenAt)),'marking seen should keep a timestamp');
assert.ok(Number.isFinite(Date.parse(state.houses[0].visitSeenAt)),'marking seen should keep a timestamp');

// Drive media: an uploaded image/video is attached to the matching cloud house.
// A retry with the same Drive file ID must not create duplicate media or snapshots.
const beforeMediaAttach=snapshotPostCalls;
const imageMedia={driveFileId:'drive-image-test-123456',mimeType:'image/jpeg',name:'livingroom.jpg',size:12345,source:'网站照片',sourceUrl:'https://image1.ljcdn.com/real-estate/room.jpg',previewData:'data:image/jpeg;base64,AA=='};
const imageAttach=await call('mediaAttach',{houseId:state.houses[0].id,media:imageMedia},session);
assert.equal(imageAttach.status,200);
assert.equal(imageAttach.body.status,'added');
assert.equal(state.houses[0].media.length,1);
assert.equal(state.houses[0].media[0].driveFileId,imageMedia.driveFileId);
assert.equal(snapshotPostCalls,beforeMediaAttach+1,'first media association must save one atomic snapshot');
const duplicateImage=await call('mediaAttach',{houseId:state.houses[0].id,media:imageMedia},session);
assert.equal(duplicateImage.status,200);
assert.equal(duplicateImage.body.status,'unchanged');
assert.equal(state.houses[0].media.length,1,'retry must not duplicate the image');
assert.equal(snapshotPostCalls,beforeMediaAttach+1,'duplicate media association must not create another snapshot');
const videoAttach=await call('mediaAttach',{houseId:state.houses[0].id,media:{driveFileId:'drive-video-test-123456',mimeType:'video/mp4',name:'onsite.mp4',size:987654,source:'现场上传'}},session);
assert.equal(videoAttach.status,200);
assert.equal(videoAttach.body.status,'added');
assert.equal(state.houses[0].media.length,2);
assert.equal(state.houses[0].media[1].mimeType,'video/mp4');
assert.equal(snapshotPostCalls,beforeMediaAttach+2,'video association must also save one atomic snapshot');

// Website photos can be archived while a listing is still outside the monitored
// community directory; if it is later added to the scope, those Drive previews
// must carry forward into the formal house record.
let outCandidate=state.listingCandidates.find(x=>x.listingKey==='5i5j:819741515');
assert.ok(outCandidate,'out-of-scope candidate should remain available for review');
const candidateMedia={driveFileId:'drive-candidate-image-123456',mimeType:'image/jpeg',name:'livingroom.jpg',size:23456,source:'网站照片',sourceUrl:outsideItem.images[0],previewData:'data:image/jpeg;base64,dGVzdA=='};
const beforeCandidateMedia=snapshotPostCalls;
const candidateAttach=await call('mediaAttach',{candidateId:outCandidate.candidateId,media:candidateMedia},session);
assert.equal(candidateAttach.status,200);
assert.equal(candidateAttach.body.status,'added');
outCandidate=state.listingCandidates.find(x=>x.listingKey==='5i5j:819741515');
assert.equal(outCandidate.media.length,1);
assert.equal(outCandidate.media[0].previewData,candidateMedia.previewData);
assert.equal(snapshotPostCalls,beforeCandidateMedia+1,'candidate media attachment must commit one snapshot');
const batchHouseMedia={driveFileId:'drive-batch-house-123456',mimeType:'image/jpeg',name:'room-batch.jpg',size:34567,source:'网站照片',sourceUrl:'https://image1.ljcdn.com/real-estate/batch-house.jpg',previewData:'data:image/jpeg;base64,aG91c2U='};
const batchCandidateMedia={driveFileId:'drive-batch-candidate-123456',mimeType:'image/jpeg',name:'room-batch.jpg',size:45678,source:'网站照片',sourceUrl:'https://3dvr-cdn.5i5j.com/wateracturalSurvey/batch-candidate.jpg',previewData:'data:image/jpeg;base64,Y2FuZA=='};
const beforeBatch=snapshotPostCalls;
const batchAttach=await call('mediaAttachBatch',{items:[
 {houseId:state.houses[0].id,media:batchHouseMedia},
 {candidateId:outCandidate.candidateId,media:batchCandidateMedia}
]},session);
assert.equal(batchAttach.status,200);
assert.equal(batchAttach.body.status,'added');
assert.equal(batchAttach.body.added,2);
assert.equal(state.houses[0].media.length,3);
outCandidate=state.listingCandidates.find(x=>x.listingKey==='5i5j:819741515');
assert.equal(outCandidate.media.length,2);
assert.equal(snapshotPostCalls,beforeBatch+1,'multiple photo references should be committed in one cloud snapshot');
const duplicateBatch=await call('mediaAttachBatch',{items:[
 {houseId:state.houses[0].id,media:batchHouseMedia},
 {candidateId:outCandidate.candidateId,media:batchCandidateMedia}
]},session);
assert.equal(duplicateBatch.status,200);
assert.equal(duplicateBatch.body.status,'unchanged');
assert.equal(duplicateBatch.body.unchanged,2);
assert.equal(snapshotPostCalls,beforeBatch+1,'a repeated batch must not create another snapshot');
const candidateDuplicate=await call('mediaAttach',{candidateId:outCandidate.candidateId,media:candidateMedia},session);
assert.equal(candidateDuplicate.body.status,'unchanged');
outCandidate=state.listingCandidates.find(x=>x.listingKey==='5i5j:819741515');
assert.equal(outCandidate.media.length,2,'candidate photo retries must not duplicate media or remove the other batched photo');
state.scopes.push({id:'S7',name:'涟源里',env:'B'});
const nowInScope=await call('capture',{record:outsideItem},session);
assert.equal(nowInScope.body.status,'created','adding the community to the monitored scope should promote the candidate on recapture');
assert.equal(state.listingCandidates.length,0);
assert.equal(state.houses[2].community,'涟源里');
assert.equal(state.houses[2].media[0].driveFileId,candidateMedia.driveFileId,'archived candidate photos must carry into the formal house');
assert.ok(state.houses[2].media.some(x=>x.driveFileId===batchCandidateMedia.driveFileId),'all batched candidate photos must carry into the formal house');
assert.equal(state.houses[2].sourceImages.length,2,'source gallery URLs must carry into the formal house');

// H5 now uses the exact same one-request Apps Script POST as the extension.
const snapshotInvalid=await call('snapshotCommit',{expectedVersion:version,state:{houses:'invalid',scopes:[]} },session);
assert.equal(snapshotInvalid.status,400,'H5 snapshots must include valid houses and scopes');
const snapshotAuth=await call('snapshotCommit',{expectedVersion:version,state},'');
assert.equal(snapshotAuth.status,401,'H5 snapshot commits must require a PIN session');
const staleSnapshot=await call('snapshotCommit',{expectedVersion:version-1,state},session);
assert.equal(staleSnapshot.status,409,'H5 stale-version commits must be rejected, not overwrite cloud state');
const beforeH5Writes=snapshotPostCalls;
const nextState=structuredClone(state);nextState.scopes[0].env='A';
const h5Snapshot=await call('snapshotCommit',{expectedVersion:version,state:nextState},session);
assert.equal(h5Snapshot.status,200);
assert.equal(h5Snapshot.body.ok,true);
assert.equal(snapshotPostCalls,beforeH5Writes+1,'one H5 save must become one Apps Script POST');
assert.equal(state.scopes[0].env,'A');
console.log('PASS H5 gateway atomic snapshot: PIN write gate, strict version check, one POST, remote readback');
console.log('PASS gateway 0.5: login, auth, one-request snapshot commit, dedup, price history, manual notes, unknown community, host whitelist, OPTIONS; snapshot v'+version);
globalThis.fetch=oldFetch;
