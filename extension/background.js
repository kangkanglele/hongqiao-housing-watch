'use strict';
importScripts('media-upload.js');
const API='https://deploy-preview-14--hongqiao-housing-watch.netlify.app/.netlify/functions/hq-api';
const ALARM='hq_failed_sync_retry';
let busy=false,mediaBusy=false;
const capturingTabs=new Set();
const queueKey=item=>String(item.platform||'')+':'+String(item.platformId||'');

function listingPageIdentity(rawUrl){
 try{
  const url=new URL(String(rawUrl||''));
  const host=url.hostname.toLowerCase();
  const platform=host==='ke.com'||host.endsWith('.ke.com')?'贝壳':
   host==='lianjia.com'||host.endsWith('.lianjia.com')?'链家':
   host==='5i5j.com'||host.endsWith('.5i5j.com')?'我爱我家':'';
  const match=url.pathname.match(/^\/(?:[a-z]{2}\/)?ershoufang\/(\d{8,})(?:\.html)?$/i);
  return platform&&match?platform+':'+match[1]:'';
 }catch(_){return '';}
}
async function getState(){
 return chrome.storage.local.get(['queue','mediaQueue','mediaDone','imageCount','session','syncStatus','syncPhase','lastSyncedAt','lastCapture','lastResult','activeTabId','pageCaptureStates','tabEpochs','mediaProgress']);
}
async function reportBadge(tabId,url,pageState){
 if(!tabId)return;
 const key=listingPageIdentity(url);
 const state=key&&pageState?.key===key?pageState:null;
 const text=!state?'':state.phase==='extracting'||state.phase==='syncing'?'...':state.phase==='synced'?'✓':state.phase==='error'?'×':'';
 const color=state?.phase==='error'?'#B42318':state?.phase==='synced'?'#171717':'#666666';
 const title=text==='✓'?'当前房源采集成功':text==='×'?'当前房源采集失败':text==='...'?'正在采集当前房源':'红桥房源采集助手';
 try{
  await chrome.action.setBadgeText({tabId,text});
  await chrome.action.setBadgeBackgroundColor({tabId,color});
  await chrome.action.setTitle({tabId,title});
 }catch(_){}
}
async function notifyTab(tabId,payload){
 if(!tabId)return;
 try{await chrome.tabs.sendMessage(tabId,{type:'HQ_SYNC_PROGRESS',...payload});}
 catch(_){
  try{
   await chrome.scripting.executeScript({target:{tabId},files:['status-overlay.js']});
   await chrome.tabs.sendMessage(tabId,{type:'HQ_SYNC_PROGRESS',...payload});
  }catch(__){}
 }
}
async function currentTabEpoch(tabId){
 const state=await getState();
 return Number((state.tabEpochs||{})[String(tabId)]||0);
}
function cleanPageRecord(record){
 if(!record)return null;
 const copy={...record};
 delete copy._captureTabId;delete copy._captureUrl;delete copy._captureEpoch;
 delete copy.queueId;delete copy.queuedAt;
 return copy;
}
async function setPageCaptureState(tabId,pageUrl,phase,message,record=null,epoch){
 const key=listingPageIdentity(pageUrl);
 if(!tabId||!key)return false;
 const state=await getState();
 const epochs=state.tabEpochs||{};
 const currentEpoch=Number(epochs[String(tabId)]||0);
 const expectedEpoch=epoch===undefined?currentEpoch:Number(epoch);
 if(expectedEpoch!==currentEpoch)return false;
 let tab;
 try{tab=await chrome.tabs.get(tabId);}catch(_){return false;}
 if(listingPageIdentity(tab.url)!==key)return false;
 const states=state.pageCaptureStates||{};
 const previous=states[String(tabId)];
 const next={
  key,url:tab.url,phase,message:String(message||''),updatedAt:new Date().toISOString(),
  epoch:currentEpoch,record:cleanPageRecord(record)||((previous?.key===key)?previous.record:null)||null
 };
 states[String(tabId)]=next;
 await chrome.storage.local.set({pageCaptureStates:states});
 await reportBadge(tabId,tab.url,next);
 await notifyTab(tabId,{phase,message:next.message,record:next.record});
 return true;
}
async function clearTabCaptureState(tabId){
 const state=await getState();
 const states={...(state.pageCaptureStates||{})};
 const epochs={...(state.tabEpochs||{})};
 delete states[String(tabId)];
 epochs[String(tabId)]=Number(epochs[String(tabId)]||0)+1;
 await chrome.storage.local.set({pageCaptureStates:states,tabEpochs:epochs});
 try{
  await chrome.action.setBadgeText({tabId,text:''});
  await chrome.action.setTitle({tabId,title:'红桥房源采集助手'});
 }catch(_){}
}
async function refreshTabBadge(tabId){
 try{
  const tab=await chrome.tabs.get(tabId);
  const state=await getState();
  const pageState=(state.pageCaptureStates||{})[String(tabId)];
  const epoch=Number((state.tabEpochs||{})[String(tabId)]||0);
  if(!listingPageIdentity(tab.url)||pageState?.epoch!==epoch||pageState?.key!==listingPageIdentity(tab.url)){
   await reportBadge(tabId,tab.url,null);
   return;
  }
  await reportBadge(tabId,tab.url,pageState);
 }catch(_){
  try{await chrome.action.setBadgeText({tabId,text:''});}catch(__){}
 }
}
async function activePageStatus(){
 const [tab]=await chrome.tabs.query({active:true,currentWindow:true});
 const key=listingPageIdentity(tab?.url);
 if(!tab?.id||!key)return {pageIsListing:false,pageCapture:null};
 const state=await getState();
 const pageState=(state.pageCaptureStates||{})[String(tab.id)];
 const epoch=Number((state.tabEpochs||{})[String(tab.id)]||0);
 if(pageState?.key===key&&pageState?.epoch===epoch)return {pageIsListing:true,pageCapture:pageState};
 // The popup can be opened while the page overlay is already showing progress.
 // Recover the matching pending job if its badge state was cleared by a tab reload.
 const textItem=(state.queue||[]).find(x=>Number(x._captureTabId)===Number(tab.id)&&listingPageIdentity(x._captureUrl)===key&&(x._captureEpoch===undefined||Number(x._captureEpoch)===epoch));
 const mediaItems=(state.mediaQueue||[]).filter(x=>Number(x.captureTabId)===Number(tab.id)&&x.capturePageKey===key&&(x.captureEpoch===undefined||Number(x.captureEpoch)===epoch));
 if(!textItem&&!mediaItems.length)return {pageIsListing:true,pageCapture:null};
 const failed=(textItem&&textItem.lastError)||mediaItems.find(x=>x.lastError);
 const item=textItem||mediaItems[0];
 const record=cleanPageRecord(item._captureRecord||item.captureRecord||item);
 const message=failed
  ?'房源信息已保存，但照片同步失败：'+(failed.lastError||'请点击重新同步')
  :textItem
   ?'房源信息正在同步到云端…'
   :'房源信息已保存，正在归档照片（'+mediaItems.length+'张待处理）…';
 return {pageIsListing:true,pageCapture:{key,url:tab.url,phase:failed?'error':'syncing',message,updatedAt:new Date().toISOString(),epoch,record}};
}
async function setStatus(phase,message,tabId,extra={}){
 const current=await getState();
 const queue=Array.isArray(current.queue)?current.queue:[];
 const payload={phase,message,queued:queue.length,at:new Date().toISOString(),...extra};
 await chrome.storage.local.set({syncPhase:phase,syncStatus:message,statusUpdatedAt:payload.at,...extra});
}
async function scheduleRetry(count){
 if(count>0)await chrome.alarms.create(ALARM,{delayInMinutes:2,periodInMinutes:5});
 else await chrome.alarms.clear(ALARM);
}
async function login(pin){
 if(!/^\d{4}$/.test(String(pin||'')))throw Error('请输入四位数字 PIN');
 const response=await fetch(API,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({action:'login',pin})});
 const body=await response.json().catch(()=>({ok:false,error:'无法解析服务器响应'}));
 if(!response.ok||!body.ok)throw Error(body.error||'PIN 验证失败');
 await chrome.storage.local.set({session:body.session});
 await setStatus('syncing','PIN 验证成功，正在同步本机待上传记录…');
 const result=await flush();
 return {ok:true,...result};
}

const imageQueueKey=(item)=>String(item.listingKey||'')+'|'+String(item.imageUrl||'');
function capturePageContext(item){
 if(!item)return null;
 const tabId=item._captureTabId||item.captureTabId||null;
 const url=item._captureUrl||item.pageUrl||'';
 const epoch=item._captureEpoch??item.captureEpoch;
 return tabId&&url?{tabId,url,epoch,record:item._captureRecord||item.captureRecord||null}:null;
}
async function completePageCaptureIfReady(context,message){
 if(!context?.tabId||!context.url)return false;
 const state=await getState(),key=listingPageIdentity(context.url);
 const textPending=(state.queue||[]).some(x=>x._captureTabId===context.tabId&&listingPageIdentity(x._captureUrl)===key);
 const mediaPending=(state.mediaQueue||[]).some(x=>x.captureTabId===context.tabId&&x.capturePageKey===key);
 if(textPending||mediaPending)return false;
 return setPageCaptureState(context.tabId,context.url,'synced',message||'采集成功，房源信息与照片均已保存',context.record,context.epoch);
}
async function enqueueListingMedia(record,houseId,candidateId,context={}){
 const validHouse=/^TJ-HQ-\d+$/.test(String(houseId||''));
 const validCandidate=/^PENDING-(?:5I5J-|KE-)\d{8,}$/.test(String(candidateId||''));
 if(!validHouse&&!validCandidate)return;
 const state=await getState(),count=Number(state.imageCount)===8?8:1;
 const urls=Array.isArray(record.images)?record.images.slice(0,count):[];
 const pending=Array.isArray(state.mediaQueue)?state.mediaQueue:[],
       done=new Set(Array.isArray(state.mediaDone)?state.mediaDone:[]);
 const listingKey=(record.platform==='我爱我家'?'5i5j:':'ke:')+record.platformId;
 const pageUrl=context.url||record._captureUrl||record.url||'';
 const pageKey=listingPageIdentity(pageUrl);
 const tabId=context.tabId||record._captureTabId||null;
 const epoch=context.epoch??record._captureEpoch;
 for(let i=0;i<urls.length;i++){
  const item={
   imageUrl:urls[i],index:i,houseId:validHouse?houseId:'',candidateId:validCandidate?candidateId:'',
   listingKey,platformId:record.platformId,captureTabId:tabId,pageUrl,capturePageKey:pageKey,captureEpoch:epoch,
   captureRecord:{platform:record.platform,platformId:record.platformId,url:pageUrl,title:record.title||'',community:record.community||'',area:record.area||null,price:record.price||null}
  };
  item.queueId=imageQueueKey(item);item.attempts=0;
  if(!done.has(item.queueId)&&!pending.some(x=>x.queueId===item.queueId))pending.push(item);
 }
 await chrome.storage.local.set({mediaQueue:pending});
 await scheduleRetry(pending.length+(state.queue||[]).length);
}
async function flushMediaQueue(tabId,manual=false){
 if(mediaBusy)return {ok:true,busy:true};
 mediaBusy=true;
 try{
  const state=await getState(),session=state.session;
  let queue=Array.isArray(state.mediaQueue)?state.mediaQueue:[];
  if(!queue.length)return {ok:true,queued:0,retryable:0,completed:0};
  if(!session){
   for(const item of queue){
    const context=capturePageContext(item);
    if(context)await setPageCaptureState(context.tabId,context.url,'error','照片已留在本机待传队列，当前需要重新连接云端',context.record,context.epoch);
   }
   await setStatus('auth_required','有 '+queue.length+' 张照片留在本机待同步，请重新连接云端',tabId);
   return {ok:false,queued:queue.length,authRequired:true};
  }
  const work=queue.filter(x=>manual||(x.attempts||0)<3);
  if(!work.length){
   await setStatus('error','有 '+queue.length+' 张照片已达到自动重试上限，请点击「重新同步」手动重试',tabId);
   return {ok:false,queued:queue.length,retryable:0,completed:0};
  }
  const workIds=new Set(work.map(x=>x.queueId));
  const progressById=new Map(work.map(x=>[x.queueId,x.uploadedFile?100:0]));
  let uploadedCount=work.filter(x=>!!x.uploadedFile).length;
  let cursor=0,stopWorkers=false,writeChain=Promise.resolve(),progressChain=Promise.resolve(),lastReportedPercent=-1;
  async function patchItem(queueId,patch){
   writeChain=writeChain.then(async()=>{
    const current=await getState(),items=Array.isArray(current.mediaQueue)?current.mediaQueue:[];
    const index=items.findIndex(x=>x.queueId===queueId);
    if(index<0)return;
    items[index]={...items[index],...patch};
    await chrome.storage.local.set({mediaQueue:items});
   });
   await writeChain;
  }
  function overallPercent(){
   let total=0;for(const value of progressById.values())total+=Number(value)||0;
   return work.length?Math.round(total/work.length):100;
  }
  function progressMessage(){
   const complete=Array.from(progressById.values()).filter(x=>x>=100).length;
   return '正在归档官网照片：'+complete+'/'+work.length+' 张完成 · 总进度 '+overallPercent()+'%';
  }
  function reportProgress(context,message){
   const percent=overallPercent();
   const payload={phase:'uploading',total:work.length,uploaded:Array.from(progressById.values()).filter(x=>x>=100).length,attached:0,percent,message,updatedAt:new Date().toISOString()};
   progressChain=progressChain.then(async()=>{
    await setStatus('syncing',message,tabId,{mediaProgress:payload});
    if(context?.url)await setPageCaptureState(context.tabId,context.url,'syncing',message,context.record,context.epoch);
   });
   return progressChain;
  }
  await reportProgress(null,'准备上传 '+work.length+' 张网站照片…');
  async function worker(){
   while(!stopWorkers){
    const index=cursor++;
    if(index>=work.length)return;
    const queued=work[index];
    const live=await getState();
    const current=(live.mediaQueue||[]).find(x=>x.queueId===queued.queueId);
    if(!current)continue;
    const context=capturePageContext(current);
    if(current.uploadedFile){progressById.set(current.queueId,100);continue;}
    try{
     const uploaded=await self.HQMediaExtension.upload(current,session,pct=>{
      progressById.set(current.queueId,Math.max(0,Math.min(100,Number(pct)||0)));
      const percent=overallPercent();
      if(pct===100||percent>=lastReportedPercent+10){
       lastReportedPercent=percent;
       reportProgress(context,progressMessage()).catch(()=>{});
      }
     });
     await patchItem(current.queueId,{uploadedFile:uploaded,lastError:''});
     progressById.set(current.queueId,100);
     uploadedCount++;
     await reportProgress(context,progressMessage());
    }catch(error){
     const message=error.message||String(error);
     await patchItem(current.queueId,{attempts:(current.attempts||0)+1,lastError:message});
     if(/PIN 会话/.test(message)){
      stopWorkers=true;
      await chrome.storage.local.remove('session');
     }
     await reportProgress(context,'照片上传失败：'+message+'；其余照片继续处理…');
    }
   }
  }
  await Promise.all(Array.from({length:Math.min(2,work.length)},()=>worker()));
  await writeChain;
  await progressChain;
  let latest=await getState();
  const ready=(latest.mediaQueue||[]).filter(x=>workIds.has(x.queueId)&&x.uploadedFile);
  let completed=0;
  if(ready.length){
   for(let offset=0;offset<ready.length;offset+=12){
    const batch=ready.slice(offset,offset+12);
    const context=capturePageContext(batch[0]);
    const message='照片上传完成 '+ready.length+'/'+work.length+' 张，正在一次性登记到房源档案…';
    const payload={phase:'attaching',total:work.length,uploaded:ready.length,attached:completed,percent:100,message,updatedAt:new Date().toISOString()};
    await setStatus('syncing',message,tabId,{mediaProgress:payload});
    if(context?.url)await setPageCaptureState(context.tabId,context.url,'syncing',message,context.record,context.epoch);
    try{
     const items=batch.map(x=>({houseId:x.houseId||'',candidateId:x.candidateId||'',media:x.uploadedFile}));
     if(typeof self.HQMediaExtension.attachBatch==='function')await self.HQMediaExtension.attachBatch(items,session);
     else for(const item of items)await self.HQMediaExtension.attach({houseId:item.houseId,candidateId:item.candidateId},session,item.media);
     latest=await getState();
     const ids=new Set(batch.map(x=>x.queueId));
     const remainingItems=(latest.mediaQueue||[]).filter(x=>!ids.has(x.queueId));
     const done=Array.isArray(latest.mediaDone)?latest.mediaDone:[];
     for(const id of ids)if(!done.includes(id))done.push(id);
     await chrome.storage.local.set({mediaQueue:remainingItems,mediaDone:done.slice(-1000)});
     completed+=batch.length;
     const contexts=new Map();
     for(const item of batch){
      const ctx=capturePageContext(item);
      if(ctx?.url)contexts.set(String(ctx.tabId)+'|'+listingPageIdentity(ctx.url),ctx);
     }
     for(const ctx of contexts.values())await completePageCaptureIfReady(ctx,'采集成功，房源信息与照片均已保存');
    }catch(error){
     const message=error.message||String(error);
     for(const item of batch){
      await patchItem(item.queueId,{attempts:(item.attempts||0)+1,lastError:message});
      const ctx=capturePageContext(item);
      if(ctx?.url)await setPageCaptureState(ctx.tabId,ctx.url,'error','照片已上传 Drive，但批量登记失败；点击重新同步即可重试：'+message,ctx.record,ctx.epoch);
     }
     if(/PIN 会话/.test(message))await chrome.storage.local.remove('session');
     break;
    }
   }
  }
  const end=await getState(),remaining=(end.mediaQueue||[]).length;
  const retryable=(end.mediaQueue||[]).filter(x=>(x.attempts||0)<3).length;
  await scheduleRetry(retryable+(end.queue||[]).length);
  const finalMessage=remaining
   ?'已归档 '+completed+' 张照片，仍有 '+remaining+' 张待同步；可点击重新同步'
   :'已成功归档 '+completed+' 张照片到 Drive，房源图片已一次性登记';
  const finalProgress={phase:remaining?'error':'done',total:work.length,uploaded:uploadedCount,attached:completed,percent:remaining?overallPercent():100,message:finalMessage,updatedAt:new Date().toISOString()};
  await setStatus(remaining?'error':'synced',finalMessage,tabId,{mediaProgress:finalProgress});
  if(remaining){
   for(const item of end.mediaQueue||[]){
    if(!item.lastError)continue;
    const context=capturePageContext(item);
    if(context?.url)await setPageCaptureState(context.tabId,context.url,'error','房源信息已保存，但照片归档失败：'+item.lastError,context.record,context.epoch);
   }
  }
  return {ok:remaining===0,queued:remaining,retryable,completed};
 }finally{mediaBusy=false;}
}
async function capture(record,tabId,pageUrl,epoch){
 if(!record||!['贝壳','链家','我爱我家'].includes(record.platform)||!/^\d{8,}$/.test(String(record.platformId||'')))throw Error('仅接收贝壳、链家或我爱我家官网单套详情页');
 const sourceUrl=pageUrl||record.url||'';
 const pageKey=listingPageIdentity(sourceUrl);
 const captureEpoch=epoch===undefined&&tabId?await currentTabEpoch(tabId):epoch;
 const publicRecord={...record};
 delete publicRecord._captureTabId;delete publicRecord._captureUrl;delete publicRecord._captureEpoch;
 const current=await getState(),queue=Array.isArray(current.queue)?current.queue:[];
 const item={...publicRecord,queueId:queueKey(record),queuedAt:new Date().toISOString(),
  _captureTabId:pageKey?tabId||null:null,_captureUrl:pageKey?sourceUrl:'',_captureEpoch:captureEpoch};
 const index=queue.findIndex(x=>x.queueId===item.queueId);
 if(index>=0)queue[index]=item;else queue.push(item);
 await chrome.storage.local.set({queue,lastCapture:{...publicRecord,capturedAt:item.queuedAt},activeTabId:tabId||current.activeTabId||null});
 await scheduleRetry(queue.length);
 const latest=await getState();
 if(!latest.session){
  await setStatus('auth_required','房源已保存在本机，请输入 PIN 连接云端',tabId);
  if(pageKey)await setPageCaptureState(tabId,sourceUrl,'error','房源已暂存在本机，但尚未完成云端采集；请先连接云端',publicRecord,captureEpoch);
  return {ok:true,queued:queue.length,authed:false};
 }
 if(pageKey)await setPageCaptureState(tabId,sourceUrl,'syncing','已识别当前房源，正在保存云端…',publicRecord,captureEpoch);
 await setStatus('queued','房源已安全暂存，正在同步云端…',tabId);
 const result=await flush(tabId);
 // 房源文字写入成功但相册一张也没识别到时，不能误报为完整采集成功。
 if(pageKey&&(!Array.isArray(record.images)||record.images.length===0)&&result.ok){
  await setPageCaptureState(tabId,sourceUrl,'error','房源信息已同步，但未识别到相册图片；请检查官网图片提取',publicRecord,captureEpoch);
 }
 return {ok:true,queued:(await getState()).queue?.length||0,authed:true,...result};
}
function captureOutcomeMessage(result){
 const status=String(result?.status||'saved');
 if(status.startsWith('pending_'))return '已保存到云端，但核心资料仍待补全；请检查页面字段后重新采集';
 if(status.startsWith('outside_scope'))return '房源资料已采集完整，但小区不在当前监控目录；已转入「监控外房源」';
 return '同步成功！房源已写入云端';
}
async function flush(tabId,manual=false){
 if(busy)return {ok:true,busy:true};
 busy=true;
 try{
  let current=await getState();
  let queue=Array.isArray(current.queue)?current.queue:[];
  if(!queue.length){
   const m=await flushMediaQueue(tabId,manual);
   await scheduleRetry(m.retryable||0);
   if(m.busy){const afterBusy=await getState();return {ok:true,busy:true,queued:0,mediaQueued:(afterBusy.mediaQueue||[]).length};}
   if(!m.queued){
    const after=await getState(),message=captureOutcomeMessage(after.lastResult);
    await setStatus('synced',m.completed?message+'；另已归档 '+m.completed+' 张图片到 Drive':message,tabId);
   }
   return {ok:!m.queued,queued:0,mediaQueued:m.queued||0,completed:m.completed||0,retryable:m.retryable||0};
  }
  if(!current.session){
   for(const item of queue){
    const context=capturePageContext(item);
    if(context)await setPageCaptureState(context.tabId,context.url,'error','房源已暂存在本机，但尚未完成云端采集；请先连接云端',item,context.epoch);
   }
   await setStatus('auth_required','有 '+queue.length+' 条房源已保存在本机，输入 PIN 后自动同步',tabId);
   await scheduleRetry(queue.length);
   return {ok:false,queued:queue.length,authRequired:true};
  }
  const total=queue.length,successfulItems=[];
  await setStatus('syncing','正在同步 0/'+total+' 条房源…',tabId);
  for(const item of [...queue]){
   let response,body;
   const context=capturePageContext(item);
   try{
    response=await fetch(API,{
     method:'POST',
     headers:{'content-type':'application/json','authorization':'Bearer '+current.session},
     body:JSON.stringify({action:'capture',record:(()=>{
      const safe={...item};delete safe._captureTabId;delete safe._captureUrl;delete safe._captureEpoch;return safe;
     })()})
    });
    body=await response.json().catch(()=>({ok:false,error:'服务器返回无法识别的数据'}));
   }catch(error){
    current=await getState();queue=Array.isArray(current.queue)?current.queue:[];
    await setStatus('offline','网络连接失败；'+queue.length+' 条已留在本机，稍后自动重试',tabId,{lastError:error.message||'网络错误'});
    if(context)await setPageCaptureState(context.tabId,context.url,'error','采集未完成：网络连接失败，房源已留在本机待重试',item,context.epoch);
    await scheduleRetry(queue.length);
    return {ok:false,queued:queue.length};
   }
   if(response.status===401){
    await chrome.storage.local.remove('session');
    current=await getState();queue=Array.isArray(current.queue)?current.queue:[];
    await setStatus('auth_required','登录已过期；'+queue.length+' 条仍保存在本机，请重新输入 PIN',tabId);
    if(context)await setPageCaptureState(context.tabId,context.url,'error','采集未完成：云端登录已过期，请重新连接后重试',item,context.epoch);
    await scheduleRetry(queue.length);
    return {ok:false,queued:queue.length,authRequired:true};
   }
   if(!response.ok||!body?.ok){
    current=await getState();queue=Array.isArray(current.queue)?current.queue:[];
    await setStatus('error','同步失败：'+(body?.error||'服务器错误')+'；'+queue.length+' 条仍保存在本机',tabId,{lastError:body?.error||'服务器错误'});
    if(context)await setPageCaptureState(context.tabId,context.url,'error','采集失败：'+(body?.error||'云端保存失败'),item,context.epoch);
    await scheduleRetry(queue.length);
    return {ok:false,queued:queue.length,error:body?.error||'服务器错误'};
   }
   await enqueueListingMedia(item,body.houseId,body.candidateId,{tabId:item._captureTabId,url:item._captureUrl,epoch:item._captureEpoch});
   const latest=await getState(),remaining=(Array.isArray(latest.queue)?latest.queue:[]).filter(x=>!(x.queueId===item.queueId&&x.queuedAt===item.queuedAt));
   await chrome.storage.local.set({
    queue:remaining,
    lastSyncedAt:new Date().toISOString(),
    lastResult:{platformKey:body.platformKey||item.queueId,status:body.status||'saved',houseId:body.houseId||'',candidateId:body.candidateId||'',community:item.community||'',title:item.title||'',price:item.price||null,area:item.area||null}
   });
   successfulItems.push({item,body});
   if(context)await setPageCaptureState(context.tabId,context.url,'syncing','房源信息已保存，正在归档照片…',item,context.epoch);
   current=await getState();queue=Array.isArray(current.queue)?current.queue:[];
   const captureMessage=captureOutcomeMessage(body);
   await setStatus(queue.length?'syncing':'synced',queue.length?'已同步 '+(total-queue.length)+'/'+total+' 条，剩余 '+queue.length+' 条':captureMessage,tabId);
  }
  current=await getState();queue=Array.isArray(current.queue)?current.queue:[];
  const media=queue.length?{queued:(await getState()).mediaQueue?.length||0}:await flushMediaQueue(tabId,manual);
  if(media.busy){const afterBusy=await getState();return {ok:true,busy:true,queued:queue.length,mediaQueued:(afterBusy.mediaQueue||[]).length};}
  await scheduleRetry(queue.length+(media.retryable||0));
  for(const saved of successfulItems){
   const context=capturePageContext(saved.item);
   if(!context)continue;
   const after=await getState(),key=listingPageIdentity(context.url);
   const textPending=(after.queue||[]).some(x=>x._captureTabId===context.tabId&&listingPageIdentity(x._captureUrl)===key);
   const mediaPending=(after.mediaQueue||[]).filter(x=>x.captureTabId===context.tabId&&x.capturePageKey===key);
   if(!textPending&&!mediaPending.length){
    await setPageCaptureState(context.tabId,context.url,'synced',captureOutcomeMessage(saved.body)+'；房源及照片已完成采集',saved.item,context.epoch);
   }else if(mediaPending.some(x=>x.lastError)){
    await setPageCaptureState(context.tabId,context.url,'error','房源信息已保存，但照片归档失败；可点击重新同步',saved.item,context.epoch);
   }else{
    await setPageCaptureState(context.tabId,context.url,'syncing','房源信息已保存，照片仍在归档…',saved.item,context.epoch);
   }
  }
  if(!queue.length&&!(media.queued||0)){
   const after=await getState(),message=captureOutcomeMessage(after.lastResult);
   await setStatus('synced',media.completed?message+'；另已归档 '+media.completed+' 张图片到 Drive':message,tabId);
  }
  return {ok:queue.length===0&&!(media.queued||0),queued:queue.length,mediaQueued:media.queued||0};
 }finally{busy=false;}
}
async function captureActiveTab(visitStatus='未看',visitStatusExplicit=false){
 const [tab]=await chrome.tabs.query({active:true,currentWindow:true});
 if(!tab?.id)throw Error('没有找到当前浏览器标签页');
 const tabId=tab.id,pageUrl=tab.url||'';
 const key=listingPageIdentity(pageUrl);
 if(!key){
  await chrome.action.setBadgeText({tabId,text:''});
  await chrome.action.setTitle({tabId,title:'红桥房源采集助手'});
  throw Error('当前页面不是贝壳、链家或我爱我家的单套房源详情页');
 }
 if(capturingTabs.has(tabId))return {ok:true,busy:true};
 capturingTabs.add(tabId);
 const epoch=await currentTabEpoch(tabId);
 let record=null;
 try{
  await chrome.storage.local.set({activeTabId:tabId});
  await setPageCaptureState(tabId,pageUrl,'extracting','正在读取当前房源页面…',null,epoch);
  const result=await chrome.scripting.executeScript({target:{tabId},files:['extract.js']});
  record=result?.[0]?.result;
  if(!record||record.error)throw Error(record?.error||'未能读取房源信息');
  record.visitStatus=['未看','看房','看过'].includes(visitStatus)?visitStatus:'未看';
  record.visitStatusExplicit=visitStatusExplicit===true;
  await setStatus('queued','已识别房源，正在本机留存…',tabId,{lastCapture:record});
  return await capture(record,tabId,pageUrl,epoch);
 }catch(error){
  await setStatus('error','采集失败：'+(error.message||String(error)),tabId,{lastError:error.message||String(error)});
  await setPageCaptureState(tabId,pageUrl,'error','采集失败：'+(error.message||String(error)),record,epoch);
  throw error;
 }finally{capturingTabs.delete(tabId);}
}
chrome.runtime.onMessage.addListener((message,sender,reply)=>{
 (async()=>{
  if(message?.type==='CAPTURE_ACTIVE')return captureActiveTab(message.visitStatus,message.visitStatusExplicit);
  if(message?.type==='CAPTURE')return capture(message.record,message.tabId||sender.tab?.id);
  if(message?.type==='AUTH')return login(String(message.pin||''));
  if(message?.type==='STATUS'){
   const current=await getState(),page=await activePageStatus();
   return {ok:true,queued:(current.queue||[]).length,mediaQueued:(current.mediaQueue||[]).length,authed:!!current.session,status:current.syncStatus||'',phase:current.syncPhase||'idle',lastSyncedAt:current.lastSyncedAt||'',lastCapture:current.lastCapture||null,lastResult:current.lastResult||null,lastError:current.lastError||'',mediaProgress:current.mediaProgress||null,...page};
  }
  if(message?.type==='WAKE_SYNC')return flush(message.tabId||sender.tab?.id,true);
  if(message?.type==='SET_IMAGE_COUNT'){
   const imageCount=Number(message.value)===8?8:1;
   await chrome.storage.local.set({imageCount});return {ok:true,imageCount};
  }
  if(message?.type==='RETRY_IMAGES')return flushMediaQueue(message.tabId||sender.tab?.id,true);
  throw Error('未知操作');
 })().then(reply).catch(error=>reply({ok:false,error:error.message||String(error)}));
 return true;
});
chrome.alarms.onAlarm.addListener(alarm=>{if(alarm.name===ALARM)flush()});
async function resetPageBadges(){
 const tabs=await chrome.tabs.query({});
 const state=await getState(),states={...(state.pageCaptureStates||{})},epochs={...(state.tabEpochs||{})};
 for(const tab of tabs||[]){
  if(!tab?.id)continue;
  delete states[String(tab.id)];
  epochs[String(tab.id)]=Number(epochs[String(tab.id)]||0)+1;
  try{await chrome.action.setBadgeText({tabId:tab.id,text:''});}catch(_){}
 }
 await chrome.storage.local.set({pageCaptureStates:states,tabEpochs:epochs});
 try{await chrome.action.setBadgeText({text:''});}catch(_){}
}
chrome.runtime.onStartup.addListener(async()=>{await resetPageBadges();await flush()});
chrome.runtime.onInstalled.addListener(async()=>{await resetPageBadges();await flush()});
chrome.tabs.onUpdated.addListener((tabId,changeInfo)=>{
 if(changeInfo.status==='loading'||changeInfo.url)clearTabCaptureState(tabId);
 else if(changeInfo.status==='complete')refreshTabBadge(tabId);
});
chrome.tabs.onActivated.addListener(({tabId})=>refreshTabBadge(tabId));
chrome.tabs.onRemoved.addListener(async tabId=>{
 const state=await getState(),states={...(state.pageCaptureStates||{})},epochs={...(state.tabEpochs||{})};
 delete states[String(tabId)];delete epochs[String(tabId)];
 await chrome.storage.local.set({pageCaptureStates:states,tabEpochs:epochs});
});
