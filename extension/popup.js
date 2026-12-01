'use strict';
const $=selector=>document.querySelector(selector);
function render(state){
 const pageIsListing=state.pageIsListing===true,page=state.pageCapture||null;
 const phase=page?.phase||'idle';
 const working=phase==='extracting'||phase==='syncing';
 let symbol='';
 if(pageIsListing){
  if(working)symbol='...';
  else if(phase==='synced')symbol='✓';
  else if(phase==='error')symbol='×';
 }
 $('#statusCard').dataset.phase=phase;
 $('#statusIcon').textContent=symbol;
 $('#statusIcon').hidden=!symbol;
 $('#statusTitle').textContent=!pageIsListing?'等待房源详情页':
  phase==='synced'?'采集成功':phase==='error'?'采集失败':
  working?'正在采集':'尚未开始采集';
 $('#statusMessage').textContent=page?.message||
  (pageIsListing?'当前房源尚未采集，点击「采集并加入房源」开始':'请先打开贝壳、链家或我爱我家的单套房源详情页');
 $('#connection').textContent=state.authed?'云端已连接':'未连接';
 const record=page?.record;
 if(pageIsListing&&record){
  $('#listing').hidden=false;
  $('#listingTitle').textContent=record.title||record.community||'已识别房源';
  $('#listingMeta').textContent=[record.platform,record.community,record.area?record.area+'㎡':'',record.price?record.price+'万':''].filter(Boolean).join(' · ');
  $('#listingLink').href=/^https:\/\//.test(record.url||'')?record.url:'#';
 }else $('#listing').hidden=true;
 $('#recapture').disabled=!pageIsListing||working;
 $('#auth').hidden=!!state.authed;
 $('#queueCount').textContent=(state.queued||0)+' 条房源、'+(state.mediaQueued||0)+' 张图片待同步';
 $('#lastSynced').textContent=state.lastSyncedAt?'上次成功：'+new Date(state.lastSyncedAt).toLocaleString('zh-CN'):'尚未同步';
 $('#retry').disabled=!(state.queued||state.mediaQueued);
 $('#retry').style.opacity=(state.queued||state.mediaQueued)?1:.5;
}
async function refresh(){
 try{const state=await chrome.runtime.sendMessage({type:'STATUS'});render(state||{});}
 catch(error){$('#statusMessage').textContent=error.message||String(error);}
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
 const button=$('#recapture');button.disabled=true;
 $('#statusMessage').textContent='正在采集房源数据与看房属性…';
 try{
  const result=await chrome.runtime.sendMessage({type:'CAPTURE_ACTIVE',visitStatus:$('#visitStatus').value,visitStatusExplicit});
  if(!result?.ok)throw Error(result?.error||'采集失败');
  visitStatusExplicit=false;
 }catch(error){$('#statusMessage').textContent=error.message||String(error);}
 finally{button.disabled=false;}
 await refresh();
});
$('#retry').addEventListener('click',async()=>{
 $('#statusMessage').textContent='正在重试本机待同步队列…';
 await chrome.runtime.sendMessage({type:'WAKE_SYNC'});
 await chrome.runtime.sendMessage({type:'RETRY_IMAGES'});
 await refresh();
});
chrome.storage.onChanged.addListener((_changes,area)=>{if(area==='local')refresh()});
init();
