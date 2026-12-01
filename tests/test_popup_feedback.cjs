'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const path=require('node:path');
const elements=new Map();
function element(selector){
 if(!elements.has(selector)){
  const listeners={};
  elements.set(selector,{
   selector,listeners,dataset:{},style:{},hidden:false,disabled:false,
   textContent:'',value:'',href:'#',
   addEventListener(type,fn){listeners[type]=fn;},
   setAttribute(name,value){this[name]=value;}
  });
 }
 return elements.get(selector);
}
let status={pageIsListing:true,pageCapture:null,authed:true,queued:0,mediaQueued:0};
let resolveCapture,captureCalls=0;
const capturePending=new Promise(resolve=>{resolveCapture=resolve;});
const chrome={
 storage:{
  local:{get:async()=>({imageCount:1})},
  onChanged:{addListener(){}}
 },
 runtime:{
  sendMessage:async message=>{
   if(message.type==='STATUS')return status;
   if(message.type==='CAPTURE_ACTIVE'){captureCalls++;return capturePending;}
   throw Error('Unexpected message '+message.type);
  }
 }
};
const context={document:{querySelector:element},chrome,Date,Promise,Error,String,Number,console};
vm.runInNewContext(fs.readFileSync(path.resolve(__dirname,'../extension/popup.js'),'utf8'),context);
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
(async()=>{
 await sleep(0);
 const button=element('#recapture'),card=element('#statusCard');
 assert.equal(button.disabled,false,'a recognized listing page should enable the capture button');
 const first=button.listeners.click();
 assert.equal(button.disabled,true,'the button must disable immediately after click');
 assert.equal(button.textContent,'正在识别…','the button label must immediately acknowledge the click');
 assert.equal(button.dataset.busy,'true');
 assert.equal(button['aria-busy'],'true');
 assert.equal(card.dataset.phase,'extracting','the status card must immediately enter extraction state');
 assert.equal(element('#statusTitle').textContent,'正在识别房源');
 assert.equal(element('#statusMessage').textContent,'已收到点击，正在读取当前房源页面…');
 const second=button.listeners.click();
 await second;
 assert.equal(captureCalls,1,'repeated clicks must not start duplicate capture requests');
 status={...status,pageCapture:{phase:'synced',message:'房源信息与照片均已保存'}};
 resolveCapture({ok:true});
 await first;
 assert.equal(button.disabled,false,'the button should be enabled again after completion');
 assert.equal(button.textContent,'采集并加入房源');
 assert.equal(button.dataset.busy,'false');
 assert.equal(card.dataset.phase,'synced');
 assert.equal(element('#statusTitle').textContent,'采集成功');
 assert.equal(element('#statusIcon').textContent,'✓');
 console.log('PASS popup: immediate click acknowledgement, spinner state, duplicate-click guard and completion state');
})().catch(error=>{console.error(error);process.exit(1)});
