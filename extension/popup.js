'use strict';
const $=selector=>document.querySelector(selector);
let captureInFlight=false,refreshSequence=0;
function render(state){
 const pageIsListing=state.pageIsListing===true,page=state.pageCapture||null;
 const pagePhase=page?.phase||'idle';
 const phase=captureInFlight&&!['error','synced'].includes(pagePhase)
  ?pagePhase==='syncing'?'syncing':'extracting':pagePhase;
 const working=captureInFlight||phase==='extracting'||phase==='syncing';
 let symbol='';
 if(pageIsListing){
  if(working)symbol='...';
  else if(phase==='synced')symbol='✓';
  else if(phase==='error')symbol='×';
 }
 $('#statusCard').dataset.phase=phase;
 $('#statusIcon').textContent=symbol;
 $('#statusIcon').hidden=!symbol;
 $('#statusIcon').dataset.working=String(working);
 $('#statusTitle').textContent=!pageIsListing?'等待房源详情页':
  phase==='synced'?'采集成功':phase==='error'?'采集失败':
  phase==='extracting'?'正在识别房源':phase==='syncing'?'正在同步房源':'尚未开始采集';
 $('#statusMessage').textContent=captureInFlight&&pagePhase==='idle'
  ?'已收到点击，正在读取当前房源页面…'
  :page?.message||
   (pageIsListing?'当前房源尚未采集，点击「采集并加入房源」开始':'请先打开贝壳、链家或我爱我家的单套房源详情页');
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
 button.textContent=working?(phase==='syncing'?'正在同步…':'正在识别…'):'采集并加入房源';
 button.dataset.busy=String(working);
 button.setAttribute('aria-busy',String(working));
 $('#auth').hidden=!!state.authed;
 $('#queueCount').textContent=(state.queued||0)+' 条房源、'+(state.mediaQueued||0)+' 张图片待同步';
 $('#lastSynced').textContent=state.lastSyncedAt?'上次成功：'+new Date(state.lastSyncedAt).toLocaleString('zh-CN'):'尚未同步';
 $('#retry').disabled=!(state.queued||state.mediaQueued);
 $('#retry').style.opacity=(state.queued||state.mediaQueued)?1:.5;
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
 if(captureInFlight)return;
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
   $('#statusCard').dataset.phase='error';
   $('#statusIcon').hidden=false;
   $('#statusIcon').textContent='×';
   $('#statusIcon').dataset.working='false';
   $('#statusTitle').textContent='采集失败';
   $('#statusMessage').textContent=requestError;
   button.disabled=false;
   button.dataset.busy='false';
   button.setAttribute('aria-busy','false');
   button.textContent='重新采集';
  }
 }
});
$('#retry').addEventListener('click',async()=>{
 $('#statusMessage').textContent='正在重试本机待同步队列…';
 await chrome.runtime.sendMessage({type:'WAKE_SYNC'});
 await chrome.runtime.sendMessage({type:'RETRY_IMAGES'});
 await refresh();
});
chrome.storage.onChanged.addListener((_changes,area)=>{if(area==='local')refresh()});
init();
