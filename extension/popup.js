'use strict';
const $=selector=>document.querySelector(selector);
let captureInFlight=false,retryInFlight=false,refreshSequence=0,retryMessage='',retryMessagePhase='';
function render(state){
 const pageIsListing=state.pageIsListing===true,page=state.pageCapture||null;
 const pagePhase=page?.phase||'idle';
 const phase=retryInFlight?'syncing':captureInFlight&&!['error','synced'].includes(pagePhase)
  ?pagePhase==='syncing'?'syncing':'extracting':retryMessagePhase||pagePhase;
 const working=captureInFlight||retryInFlight||phase==='extracting'||phase==='syncing';
 let symbol='';
 if(working)symbol='...';
 else if(pageIsListing||retryMessagePhase){
  if(phase==='synced')symbol='✓';
  else if(phase==='error')symbol='×';
 }
 $('#statusCard').dataset.phase=phase;
 $('#statusIcon').textContent=symbol;
 $('#statusIcon').hidden=!symbol;
 $('#statusIcon').dataset.working=String(working);
 $('#statusTitle').textContent=retryInFlight?'正在重新同步':
  retryMessagePhase==='synced'?'同步完成':retryMessagePhase==='error'?'同步未完成':
  !pageIsListing?'等待房源详情页':
  phase==='synced'?'采集成功':phase==='error'?'采集失败':
  phase==='extracting'?'正在识别房源':phase==='syncing'?'正在同步房源':'尚未开始采集';
 $('#statusMessage').textContent=retryInFlight
  ?state.status||'正在检查本机待同步房源和图片…'
  :retryMessage||(
   captureInFlight&&pagePhase==='idle'
    ?'已收到点击，正在读取当前房源页面…'
    :page?.message||(pageIsListing?'当前房源尚未采集，点击「采集并加入房源」开始':'请先打开贝壳、链家或我爱我家的单套房源详情页')
  );
 $('#connection').textContent=state.authed?'云端已连接':'未连接';
 const record=page?.record;
 if(pageIsListing&&record){
  $('#listing').hidden=false;
  $('#listingTitle').textContent=record.title||record.community||'已识别房源';
  $('#listingMeta').textContent=[record.platform,record.community,record.area?record.area+'㎡':'',record.price?record.price+'万':''].filter(Boolean).join(' · ');
  $('#listingLink').href=/^https:\/\//.test(record.url||'')?record.url:'#';
 }else $('#listing').hidden=true;
 const button=$('#recapture');
 button.disabled=!pageIsListing||working;
 button.textContent=working?(retryInFlight?'正在同步…':phase==='syncing'?'正在同步…':'正在识别…'):'采集并加入房源';
 button.dataset.busy=String(working);
 button.setAttribute('aria-busy',String(working));
 $('#auth').hidden=!!state.authed;
 $('#queueCount').textContent=(state.queued||0)+' 条房源、'+(state.mediaQueued||0)+' 张图片待同步';
 $('#lastSynced').textContent=state.lastSyncedAt?'上次成功：'+new Date(state.lastSyncedAt).toLocaleString('zh-CN'):'尚未同步';
 const progress=state.mediaProgress||{};
 const showProgress=working&&['uploading','attaching'].includes(progress.phase);
 $('#syncProgress').hidden=!showProgress;
 $('#syncProgressFill').style.width=Math.max(0,Math.min(100,Number(progress.percent)||0))+'%';
 $('#syncProgressText').textContent=progress.message||'正在同步照片…';
 const pending=!!((state.queued||0)+(state.mediaQueued||0));
 $('#retry').disabled=retryInFlight||!pending;
 $('#retry').textContent=retryInFlight?'正在同步…':'重新同步';
 $('#retry').dataset.busy=String(retryInFlight);
}
async function refresh(){
 const sequence=++refreshSequence;
 try{
  const state=await chrome.runtime.sendMessage({type:'STATUS'});
  if(sequence===refreshSequence)render(state||{});
 }catch(error){
  if(sequence===refreshSequence)$('#statusMessage').textContent=error.message||String(error);
 }
}
let visitStatusExplicit=false;
async function init(){
 const config=await chrome.storage.local.get('imageCount');
 $('#imageCount').value=Number(config.imageCount)===8?'8':'1';
 $('#visitStatus').value='未看';
 await refresh();
}
$('#login').addEventListener('click',async()=>{
 const pin=$('#pin').value.trim();
 if(!/^\d{4}$/.test(pin)){$('#authMessage').textContent='请输入四位数字 PIN';return;}
 $('#login').disabled=true;$('#authMessage').textContent='正在验证 PIN 并同步…';
 try{
  const result=await chrome.runtime.sendMessage({type:'AUTH',pin});
  if(!result?.ok)throw Error(result.error||'连接失败');
  $('#pin').value='';$('#authMessage').textContent='';
  await refresh();
 }catch(error){$('#authMessage').textContent=error.message||String(error);}
 finally{$('#login').disabled=false;}
});
$('#imageCount').addEventListener('change',async e=>{
 await chrome.runtime.sendMessage({type:'SET_IMAGE_COUNT',value:Number(e.target.value)});
});
$('#visitStatus').addEventListener('change',()=>{visitStatusExplicit=true;});
$('#recapture').addEventListener('click',async()=>{
 if(captureInFlight||retryInFlight)return;
 retryMessage='';retryMessagePhase='';
 captureInFlight=true;
 const button=$('#recapture');
 button.disabled=true;
 button.textContent='正在识别…';
 button.dataset.busy='true';
 button.setAttribute('aria-busy','true');
 $('#statusCard').dataset.phase='extracting';
 $('#statusIcon').hidden=false;
 $('#statusIcon').textContent='...';
 $('#statusIcon').dataset.working='true';
 $('#statusTitle').textContent='正在识别房源';
 $('#statusMessage').textContent='已收到点击，正在读取当前房源页面…';
 let requestError='';
 try{
  const result=await chrome.runtime.sendMessage({type:'CAPTURE_ACTIVE',visitStatus:$('#visitStatus').value,visitStatusExplicit});
  if(!result?.ok)throw Error(result?.error||'采集失败');
  if(result.busy)$('#statusMessage').textContent='已有采集任务正在进行，请稍候…';
  visitStatusExplicit=false;
 }catch(error){
  requestError=error.message||String(error);
 }finally{
  captureInFlight=false;
  await refresh();
  if(requestError){
   retryMessage=requestError;retryMessagePhase='error';
   render(await chrome.runtime.sendMessage({type:'STATUS'}).catch(()=>({})));
  }
 }
});
$('#retry').addEventListener('click',async()=>{
 if(retryInFlight)return;
 retryInFlight=true;retryMessage='';retryMessagePhase='';
 $('#statusCard').dataset.phase='syncing';
 $('#statusIcon').hidden=false;
 $('#statusIcon').textContent='...';
 $('#statusIcon').dataset.working='true';
 $('#statusTitle').textContent='正在重新同步';
 $('#statusMessage').textContent='正在检查本机待同步房源和图片…';
 $('#retry').disabled=true;
 $('#retry').textContent='正在同步…';
 $('#retry').dataset.busy='true';
 try{
  const before=await chrome.runtime.sendMessage({type:'STATUS'});
  if(!((before?.queued||0)+(before?.mediaQueued||0))){
   retryMessage='当前没有待同步的房源或图片。';
   retryMessagePhase='synced';
  }else{
   const result=await chrome.runtime.sendMessage({type:'WAKE_SYNC'});
   const after=await chrome.runtime.sendMessage({type:'STATUS'});
   if(result?.busy){
    retryMessage='已有同步任务正在运行，请稍候；当前队列不会重复提交。';
    retryMessagePhase='syncing';
   }else if(!result?.ok){
    retryMessage=result?.error||after?.status||'同步未完成，待同步内容仍保留在本机。';
    retryMessagePhase='error';
   }else if((after?.queued||0)+(after?.mediaQueued||0)){
    retryMessage='仍有 '+(after.queued||0)+' 条房源、'+(after.mediaQueued||0)+' 张图片待同步；失败内容已保留，可稍后重试。';
    retryMessagePhase='error';
   }else{
    retryMessage=after?.status||'同步完成，待同步队列已清空。';
    retryMessagePhase='synced';
   }
  }
 }catch(error){
  retryMessage=error.message||String(error);
  retryMessagePhase='error';
 }finally{
  retryInFlight=false;
  await refresh();
  const state=await chrome.runtime.sendMessage({type:'STATUS'}).catch(()=>({}));
  render(state||{});
 }
});
chrome.storage.onChanged.addListener((_changes,area)=>{if(area==='local')refresh()});
init();