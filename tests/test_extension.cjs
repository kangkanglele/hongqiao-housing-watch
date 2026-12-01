const fs=require('node:fs');
const vm=require('node:vm');
const path=require('node:path');
const assert=require('node:assert/strict');
let data={},listeners={},alarms=new Map(),apiCalls=[],overlayMessages=[],remoteOnline=true,nextCaptureStatus='created',activeUrl='https://m.ke.com/tj/ershoufang/101126703003.html',badges=new Map(),holdExtract=false,resolveExtract=null,extractFails=false,mediaAttachBatches=[],activeUploads=0,maxActiveUploads=0;
const event=()=>({addListener(fn){this.fn=fn}});
const chrome={
 storage:{
  local:{
   async get(keys){return Object.fromEntries(keys.map(key=>[key,data[key]]))},
   async set(values){
    const old={...data};Object.assign(data,values);
    if(listeners.changed){const changes={};for(const key of Object.keys(values))changes[key]={oldValue:old[key],newValue:data[key]};listeners.changed(changes,'local')}
   },
   async remove(key){delete data[key]}
  },
  onChanged:{addListener(fn){listeners.changed=fn}}
 },
 alarms:{create:async(name,options)=>alarms.set(name,options),clear:async name=>alarms.delete(name),onAlarm:event()},
 action:{
  setBadgeText:async value=>{badges.set(value.tabId||'global',value.text)},
  setBadgeBackgroundColor:async()=>{},
  setTitle:async()=>{}
 },
 scripting:{
  executeScript:async options=>{
   if(options.files?.includes('extract.js')){
    if(holdExtract)return await new Promise(resolve=>{resolveExtract=()=>resolve([{result:{platform:'贝壳',platformId:'101126703003',url:activeUrl,community:'水木天成碧杉园',area:71.31,price:56,title:'南向一居',images:['https://image1.ljcdn.com/real-estate/room.jpg']}}])});
    if(extractFails)return [{result:{error:'页面字段读取失败'}}];
    return [{result:{platform:'贝壳',platformId:'101126703003',url:activeUrl,community:'水木天成碧杉园',area:71.31,price:56,title:'南向一居',images:['https://image1.ljcdn.com/real-estate/room.jpg']}}];
   }
   return [];
  }
 },
 tabs:{
  query:async()=>[{id:44,url:activeUrl}],
  get:async tabId=>({id:tabId,url:activeUrl}),
  onUpdated:event(),onActivated:event(),onRemoved:event(),
  sendMessage:async(tabId,message)=>{overlayMessages.push({tabId,message});return true}
 },
 runtime:{onMessage:event(),onStartup:event(),onInstalled:event()}
};
const fetch=async(url,options)=>{
 const body=JSON.parse(options.body);apiCalls.push(body);
 if(!remoteOnline)throw Error('离线');
 if(body.action==='login')return {ok:true,status:200,json:async()=>({ok:true,session:'testsession'})};
 if(body.action==='capture'){const status=nextCaptureStatus;nextCaptureStatus='created';return {ok:true,status:200,json:async()=>({ok:true,platformKey:'ke:101126703003',status,houseId:'TJ-HQ-0001',candidateId:status.startsWith('pending_')?'PENDING-KE-101126703003':undefined})};}
 throw Error('unexpected action '+body.action);
};
const context={chrome,fetch,Date,Set,Array,Promise,console,Error,JSON,Math,String,Number,URL};
context.self=context;
context.importScripts=(...files)=>{for(const file of files)vm.runInNewContext(fs.readFileSync(path.resolve(__dirname,'../extension',file),'utf8'),context)};
vm.runInNewContext(fs.readFileSync(path.resolve(__dirname,'../extension/background.js'),'utf8'),context);
context.self.HQMediaExtension={
 upload:async(item,session,onProgress)=>{
  activeUploads++;maxActiveUploads=Math.max(maxActiveUploads,activeUploads);
  onProgress?.(100);
  await sleep(10);
  activeUploads--;
  return {driveFileId:'mock-drive-file-'+String(item.queueId).replace(/[^a-z0-9]/gi,'').slice(-16).padStart(16,'0'),name:'mock.jpg',mimeType:'image/jpeg',size:123,sourceUrl:item.imageUrl};
 },
 attach:async()=>({ok:true,status:'added'}),
 attachBatch:async items=>{mediaAttachBatches.push(items);return {ok:true,status:'added',added:items.length};}
};
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function send(type,rest={}){return new Promise(resolve=>chrome.runtime.onMessage.fn({type,...rest},{},resolve))}
(async()=>{
 const initialStatus=await send('STATUS');
 assert.equal(initialStatus.pageIsListing,true);
 assert.equal(initialStatus.pageCapture,null,'opening a listing page alone must not show a success or failure mark');
 assert.equal(badges.get(44)||'','');

 holdExtract=true;
 const pendingCapture=send('CAPTURE_ACTIVE');
 await sleep(10);
 assert.equal(badges.get(44),'...','manual capture in progress must show three dots');
 holdExtract=false;resolveExtract();
 const captured=await pendingCapture;
 assert.equal(captured.ok,true);
 assert.equal((data.queue||[]).length,1);
 assert.equal(data.queue[0].visitStatus,'未看');
 assert.equal(data.queue[0].visitStatusExplicit,false);
 assert.equal(data.syncPhase,'auth_required');
 assert.equal(data.pageCaptureStates['44'].phase,'error','capture without cloud authorization must not be marked as successful');
 assert.equal(badges.get(44),'×','incomplete cloud capture must show a failure mark');
 assert.equal(apiCalls.length,0,'without PIN the listing must remain local');
 assert.ok(overlayMessages.some(x=>x.message.type==='HQ_SYNC_PROGRESS'),'page floating status should be updated');

 const auth=await send('AUTH',{pin:'1234'});
 assert.equal(auth.ok,true);
 await sleep(20);
 assert.equal((data.queue||[]).length,0);
 assert.ok(data.lastSyncedAt);
 assert.equal(data.syncPhase,'synced');
 assert.equal(data.pageCaptureStates['44'].phase,'synced');
 assert.equal(badges.get(44),'✓','the current manually captured listing should show success only after cloud save');
 assert.equal(apiCalls.filter(x=>x.action==='capture').length,1);
 assert.equal((data.mediaQueue||[]).length,0,'the first photo should be removed after batch registration');
 assert.equal(mediaAttachBatches.length,1,'one listing photo should be registered in one batch');
 assert.equal(mediaAttachBatches[0].length,1);
 assert.ok(!alarms.size);

 remoteOnline=false;
 await send('CAPTURE_ACTIVE',{visitStatus:'看房',visitStatusExplicit:true});
 await sleep(20);
 assert.equal(data.queue[0].visitStatus,'看房');
 assert.equal(data.queue[0].visitStatusExplicit,true);
 assert.equal((data.queue||[]).length,1);
 assert.equal(data.syncPhase,'offline');
 assert.equal(badges.get(44),'×','a failed capture/sync attempt on the current listing must show x');
 assert.ok(alarms.has('hq_failed_sync_retry'));

 remoteOnline=true;
 nextCaptureStatus='pending_updated';
 await send('WAKE_SYNC');
 await sleep(20);
 assert.equal((data.queue||[]).length,0);
 assert.equal(data.syncPhase,'synced');
 assert.equal(data.lastResult.status,'pending_updated','a persisted pending-candidate update should still clear the local upload queue');
 assert.equal(alarms.size,0);
 assert.ok(apiCalls.some(x=>x.action==='capture'&&x.record.visitStatus==='看房'&&x.record.visitStatusExplicit));

 assert.ok(data.syncStatus.includes('待补全'),'a successful cloud write that remains incomplete must not be reported as fully completed');
 nextCaptureStatus='outside_scope_updated';
 await send('CAPTURE_ACTIVE');
 await sleep(20);
 assert.equal((data.queue||[]).length,0);
 assert.ok(data.syncStatus.includes('监控外房源'),'a complete listing outside the watchlist must be reported separately');
 assert.equal(badges.get(44),'✓','a later successful retry should restore the success mark on the same page');

 // Recover the popup's current listing state from the pending queue even if its page badge state is stale.
 data.pageCaptureStates['44']={key:'stale:listing',phase:'idle',epoch:0};
 data.mediaQueue=Array.from({length:5},(_,i)=>({
  queueId:'batch-photo-'+i,listingKey:'ke:101126703003',platformId:'101126703003',
  imageUrl:'https://image1.ljcdn.com/real-estate/room-'+i+'.jpg',
  houseId:'TJ-HQ-0001',candidateId:'',captureTabId:44,
  pageUrl:activeUrl,capturePageKey:'贝壳:101126703003',captureEpoch:0,
  captureRecord:{platform:'贝壳',platformId:'101126703003',url:activeUrl,title:'南向一居'},
  attempts:i===0?3:0
 }));
 const recovered=await send('STATUS');
 assert.equal(recovered.pageCapture.phase,'syncing','popup should recover active progress from the pending media queue');
 assert.ok(recovered.pageCapture.message.includes('归档照片'));
 const batchCountBefore=mediaAttachBatches.length;
 const batchResult=await send('WAKE_SYNC');
 assert.equal(batchResult.ok,true,'manual sync should retry even items that reached the automatic retry limit');
 assert.equal(batchResult.completed,5);
 assert.equal((data.mediaQueue||[]).length,0);
 assert.equal(mediaAttachBatches.length,batchCountBefore+1,'all photos for the listing should be registered in one cloud write');
 assert.equal(mediaAttachBatches.at(-1).length,5);
 assert.equal(maxActiveUploads,2,'photo uploads should run with a bounded concurrency of two');
 assert.equal(data.mediaDone.filter(x=>x.startsWith('batch-photo-')).length,5);
 assert.equal(data.mediaProgress.phase,'done');
 assert.ok(data.syncStatus.includes('归档 5 张照片'));
 
 activeUrl='https://example.com/';
 await chrome.tabs.onUpdated.fn(44,{status:'loading',url:activeUrl},{id:44,url:activeUrl});
 await sleep(5);
 assert.equal(badges.get(44),'','navigating away from a listing must clear its badge');
 const away=await send('STATUS');
 assert.equal(away.pageIsListing,false);
 assert.equal(away.pageCapture,null);

 activeUrl='https://m.ke.com/tj/ershoufang/101126703003.html';
 await chrome.tabs.onUpdated.fn(44,{status:'loading',url:activeUrl},{id:44,url:activeUrl});
 await chrome.tabs.onUpdated.fn(44,{status:'complete'},{id:44,url:activeUrl});
 const revisited=await send('STATUS');
 assert.equal(revisited.pageIsListing,true);
 assert.equal(revisited.pageCapture,null,'revisiting a listing without clicking capture must not display a mark');
 assert.equal(badges.get(44)||'','');

 extractFails=true;
 const failed=await send('CAPTURE_ACTIVE');
 assert.equal(failed.ok,false);
 assert.equal(badges.get(44),'×','an extraction failure on a listing page must show x');
 extractFails=false;

 const manifest=JSON.parse(fs.readFileSync(path.resolve(__dirname,'../extension/manifest.json'),'utf8'));
 assert.equal(manifest.action.default_popup,'popup.html','toolbar click must open a visible popup');
 assert.equal(manifest.version,'0.9.6');
 assert.equal(manifest.action.default_icon['16'],'icons/icon16.png');
 for(const size of [16,32,48,128]){
  const icon=fs.readFileSync(path.resolve(__dirname,'../extension/icons/icon'+size+'.png'));
  assert.equal(icon.subarray(0,8).toString('hex'),'89504e470d0a1a0a','generated Chrome toolbar icons must be valid PNG files');
 }
 const popup=fs.readFileSync(path.resolve(__dirname,'../extension/popup.html'),'utf8');
 assert.ok(popup.includes('id="statusCard"')&&popup.includes('id="pin"')&&popup.includes('id="retry"'));
 assert.ok(popup.includes('src="brand-logo.svg"'),'popup must use the current website logo');
 assert.ok(popup.includes('id="visitStatus"')&&popup.includes('采集并加入房源'),'popup must allow selecting the visit status before capture');
 assert.ok(popup.includes('id="syncProgress"'),'popup should expose photo sync progress');
 const popupJs=fs.readFileSync(path.resolve(__dirname,'../extension/popup.js'),'utf8');
 assert.ok(popupJs.includes('retryInFlight'),'manual sync should have an explicit busy state');
 assert.ok(popupJs.includes("type:'WAKE_SYNC'"));
 assert.ok(!popupJs.includes("type:'RETRY_IMAGES'"),'manual sync must not run a second redundant image retry step');
 const logo=fs.readFileSync(path.resolve(__dirname,'../extension/brand-logo.svg'),'utf8');
 assert.ok(logo.includes('filter="url(#remove-white-background)"'),'popup logo should remove its opaque white canvas');
 assert.ok(logo.includes('<feColorMatrix'),'logo white-background transparency filter should be present');
 const mediaSource=fs.readFileSync(path.resolve(__dirname,'../extension/media-upload.js'),'utf8');
 assert.ok(mediaSource.includes('const CHUNK=2*1024*1024;'),'client should use the server-supported 2 MiB upload chunk');
 assert.ok(mediaSource.includes('async function attachBatch'),'photos should be registered in one batch');
 const overlay=fs.readFileSync(path.resolve(__dirname,'../extension/status-overlay.js'),'utf8');
 assert.ok(overlay.includes('HQ_SYNC_PROGRESS')&&overlay.includes('position:fixed'));
 assert.ok(overlay.includes("?'...':phase==='synced'?'✓':phase==='error'?'×'"),'page overlay must use ... / check / x marks');
 console.log('PASS extension: popup UI, click-to-capture, PIN login, floating page status, local queue, offline retry and cloud sync');
})().catch(error=>{console.error(error);process.exit(1)});
