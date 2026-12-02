'use strict';
/* Offline draft checks. Never calls Google, Netlify or listing sites. */
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const path=require('node:path');
const ROOT=path.resolve(__dirname,'..');
const read=p=>fs.readFileSync(path.join(ROOT,p),'utf8');
const run=(p,ctx)=>vm.runInNewContext(read(p),ctx,{filename:p});
function page(host){
 const image={naturalWidth:900,naturalHeight:700,
  getAttribute:k=>k==='src'?'https://image1.ljcdn.com/real-estate/room.jpg':null,
  closest:()=>null};
 const doc={
  title:'水木天成翠杨园 二室一厅',
  body:{innerText:'水木天成翠杨园 挂牌价：58万 建筑面积52㎡ 2室1厅'},
  querySelector:s=>s==='h1'?{innerText:'水木天成翠杨园'}:null,
  querySelectorAll:s=>s.includes('img')&&s.includes('gallery')?[image]:[]
 };
 const ctx={document:doc,location:{href:'https://'+host+'/ershoufang/12345678.html'},URL};
 return run('extension/extract.js',ctx);
}
for(const [host,expected] of [
 ['tj.ke.com','贝壳'],['tj.lianjia.com','链家'],['tj.5i5j.com','我爱我家']]){
 const out=page(host);
 assert.equal(out.platform,expected);
 assert.equal(out.community,'水木天成翠杨园');
 assert.equal(out.price,58);
 assert.deepEqual(Array.from(out.images),['https://image1.ljcdn.com/real-estate/room.jpg']);
}
const html=read('site/index.html');
const inline=html.slice(html.lastIndexOf('<script>')+8,html.lastIndexOf('</script>'));
new vm.Script(inline,{filename:'site inline'});
// The listing resolver must read the current photo schema as well as legacy fields.
const imageStart=inline.indexOf('function firstImage(h){');
const imageEnd=inline.indexOf('function nextHouseId',imageStart);
assert.ok(imageStart>=0&&imageEnd>imageStart,'listing photo resolver must exist in the main page');
const imageContext={esc:value=>String(value),metricIcon:()=>'<svg></svg>'};
vm.runInNewContext(inline.slice(imageStart,imageEnd)+';this.firstImage=firstImage;this.photoMarkup=photoMarkup;',imageContext,{filename:'listing-photo-resolver'});
const drivePreview='data:image/jpeg;base64,dGVzdA==';
const sourcePhoto='https://img.ljcdn.com/test-listing-photo.jpg';
assert.equal(imageContext.firstImage({media:[{mimeType:'image/jpeg',previewData:drivePreview}]}),drivePreview,'Drive archived thumbnail must be used by the listing resolver');
assert.ok(imageContext.photoMarkup({media:[{mimeType:'image/jpeg',previewData:drivePreview}]},'thumb').includes('src="'+drivePreview+'"'),'Drive preview must render as a real listing img');
assert.equal(imageContext.firstImage({sourceImages:[sourcePhoto]}),sourcePhoto,'Chrome-captured sourceImages must be a fallback cover');
assert.ok(imageContext.photoMarkup({sourceImages:[sourcePhoto]},'thumb').includes('src="'+sourcePhoto+'"'),'sourceImages fallback must render in the listing card');
assert.equal(imageContext.firstImage({media:[{mimeType:'image/webp',sourceUrl:'https://img.ke.com/listing.webp'}]}),'https://img.ke.com/listing.webp','archived media source URL is a fallback when no compact preview exists');
assert.equal(imageContext.firstImage({photoData:'https://example.com/manual.jpg',media:[{mimeType:'image/jpeg',previewData:drivePreview}]}),'https://example.com/manual.jpg','legacy user-selected cover retains priority');
assert.equal(imageContext.firstImage({media:[{mimeType:'video/mp4',previewData:drivePreview}]}),'','video preview must never be used as a listing photo');
assert.equal(imageContext.firstImage({}), '','records without a usable photo keep the placeholder');
for(const p of ['site/media-client.js','extension/media-upload.js','extension/background.js','extension/popup.js']){
 new vm.Script(read(p),{filename:p});
}
const generated=[];
let h5FirstPartFailure=true;
const context={
 Blob,Uint8Array,Buffer,Math,Date,Promise,URL,setTimeout,clearTimeout,
 btoa:s=>Buffer.from(s,'binary').toString('base64'),
 window:{},fetch:async(_url,options)=>{
   const data=JSON.parse(options.body);
   generated.push(data);
   if(data.action==='mediaPart'&&data.uploadId==='expired-session')
    return {ok:false,status:400,json:async()=>({ok:false,error:'上传会话已过期，请重新选择文件'})};
   if(data.action==='mediaPart'&&h5FirstPartFailure){h5FirstPartFailure=false;throw Error('simulated lost response after first chunk');}
   let result={ok:true};
   if(data.action==='mediaStart')result={ok:true,uploadId:'test-media-upload',chunkSize:2*1024*1024};
   if(data.action==='mediaPart')result={ok:true,next:data.offset+Buffer.from(data.base64,'base64').length};
   if(data.action==='mediaFinish')result={ok:true,file:{
    driveFileId:'draft-file-id-123456',name:'livingroom.jpg',mimeType:'image/jpeg',size:600000
   }};
   return {ok:true,status:200,json:async()=>result};
 }
};
run('site/media-client.js',context);
(async()=>{
 // The H5 media client must accept metadata for a file larger than the former 120 MiB app cap.
 assert.doesNotThrow(()=>context.window.HQMedia.validate({type:'video/mp4',size:130*1024*1024}));
 const appScript=read('apps-script/Code.gs.example');
 assert.ok(!appScript.includes('MEDIA_LIMIT_BYTES_')&&!appScript.includes('120MB'),'Apps Script must not enforce an app-level media cap');
 const h5Source=read('site/index.html');
 assert.ok(!h5Source.includes('12*1024*1024'),'legacy image thumbnail inputs must not retain a per-file cap');
 const file=new Blob([Buffer.alloc(600000,3)],{type:'image/jpeg'});
 file.name='livingroom.jpg';
 const saved=await context.window.HQMedia.upload('fake-session',file,'house:TJ-HQ-0001');
 assert.equal(saved.driveFileId,'draft-file-id-123456');
 assert.equal(generated.filter(x=>x.action==='mediaPart').length,2,'H5 should retry a transient lost response without restarting the file');
 assert.ok(generated.every(x=>x.action!=='mediaPart'||x.base64.length<3000000));
 // Reopening the page and selecting the same file resumes the persisted Drive session.
 const resumeFile=new Blob([Buffer.alloc(23,5)],{type:'video/mp4'});resumeFile.name='resume.mov';
 const beforeResume=generated.length,checkpoints=[];
 const resumed=await context.window.HQMedia.upload('fake-session',resumeFile,'house:TJ-HQ-0001',()=>{},{
  uploadId:'existing-resumable-session',offset:0,chunkSize:2*1024*1024,
  onSession:session=>checkpoints.push({kind:'session',...session}),
  onCheckpoint:checkpoint=>checkpoints.push({kind:'checkpoint',...checkpoint})
 });
 assert.equal(resumed.driveFileId,'draft-file-id-123456');
 const resumeCalls=generated.slice(beforeResume);
 assert.equal(resumeCalls.filter(x=>x.action==='mediaStart').length,0,'resuming must reuse the existing upload session');
 assert.equal(resumeCalls.find(x=>x.action==='mediaPart').uploadId,'existing-resumable-session');
 assert.equal(checkpoints.at(-1).offset,23,'each acknowledged chunk must checkpoint its byte offset');
 // Expired sessions are transparently restarted from byte zero.
 const expiredCalls=generated.length;
 await context.window.HQMedia.upload('fake-session',resumeFile,'house:TJ-HQ-0001',()=>{},{
  uploadId:'expired-session',offset:0,chunkSize:2*1024*1024
 });
 assert.ok(generated.slice(expiredCalls).some(x=>x.action==='mediaStart'),'expired session should create a fresh Drive session');

 // Chrome listing-photo archiver: verify a single source image larger than the old 8 MiB cap is chunked.
 const extensionParts=[];
 let extensionFirstPartFailure=true;
 const largeImage=new Blob([Buffer.alloc(8*1024*1024+1,7)],{type:'image/jpeg'});
 const legacyImage=new Blob([Buffer.alloc(2048,4)],{type:'image/jpeg'});
 const extensionContext={
  self:{},URL,Blob,Uint8Array,Buffer,Promise,Math,String,Number,Error,setTimeout,clearTimeout,
  btoa:s=>Buffer.from(s,'binary').toString('base64'),
  fetch:async(url,options={})=>{
   if(String(url).startsWith('https://image2a.5i5j.com/'))throw Error('simulated legacy CDN TLS endpoint unavailable');
   if(String(url).startsWith('http://image2a.5i5j.com/'))return {ok:true,status:200,headers:{get:()=> 'image/jpeg'},blob:async()=>legacyImage};
   if(String(url).startsWith('https://image1.ljcdn.com/')){
    return {ok:true,status:200,headers:{get:()=> 'image/jpeg'},blob:async()=>largeImage};
   }
   const payload=JSON.parse(options.body);extensionParts.push(payload);
   if(payload.action==='mediaPart'&&payload.uploadId==='extension-large-image'&&extensionFirstPartFailure){extensionFirstPartFailure=false;throw Error('simulated lost extension response');}
   let result={ok:true};
   if(payload.action==='mediaStart')result={ok:true,uploadId:payload.name.includes('819644244')?'legacy-image-upload':'extension-large-image',chunkSize:512*1024};
   if(payload.action==='mediaPart')result={ok:true,next:payload.offset+Buffer.from(payload.base64,'base64').length};
   if(payload.action==='mediaFinish')result={ok:true,file:{driveFileId:'large-image-drive-id',name:'listing-12345678-1.jpg',mimeType:'image/jpeg',size:largeImage.size}};
   return {ok:true,status:200,json:async()=>result};
  }
 };
 run('extension/media-upload.js',extensionContext);
 const mediaApi=extensionContext.self.HQMediaExtension;
 assert.equal(mediaApi.validUrl('http://image2a.5i5j.com/scm/HOUSE_CUSTOMER/room.jpg'),'http://image2a.5i5j.com/scm/HOUSE_CUSTOMER/room.jpg','only the exact legacy 5i5j image CDN path may use HTTP');
 assert.throws(()=>mediaApi.validUrl('http://evil.example/scm/HOUSE_CUSTOMER/room.jpg'),/图片不属于允许的官方网站 CDN/);
 assert.throws(()=>mediaApi.validUrl('http://image2a.5i5j.com/other/path.jpg'),/图片不属于允许的官方网站 CDN/);
 const legacyArchived=await mediaApi.upload(
  {imageUrl:'http://image2a.5i5j.com/scm/HOUSE_CUSTOMER/legacy.jpg',platformId:'819644244',index:0,listingKey:'5i5j:819644244'},
  'fake-extension-session'
 );
 assert.equal(legacyArchived.sourceUrl,'http://image2a.5i5j.com/scm/HOUSE_CUSTOMER/legacy.jpg','fallback to the exact legacy HTTP image URL when HTTPS is unavailable');
 const archived=await extensionContext.self.HQMediaExtension.upload(
  {imageUrl:'https://image1.ljcdn.com/real-estate/large.jpg',platformId:'12345678',index:0,listingKey:'ke:12345678'},
  'fake-extension-session'
 );
 assert.equal(archived.driveFileId,'large-image-drive-id');
 assert.equal(archived.size,8*1024*1024+1);
 assert.equal(extensionParts.filter(x=>x.action==='mediaPart'&&x.uploadId==='legacy-image-upload').length,1,'legacy 5i5j image should upload in one chunk after the HTTPS fallback');
 assert.equal(extensionParts.filter(x=>x.action==='mediaPart'&&x.uploadId==='extension-large-image').length,18,'large listing image should retry one transient failure and still upload 17 chunks');
 assert.ok(!read('extension/media-upload.js').includes('8MB'));
 const attachStart=extensionParts.length;
 await extensionContext.self.HQMediaExtension.attach(
  {houseId:'',candidateId:'PENDING-5I5J-819741515'},
  'fake-extension-session',
  {driveFileId:'candidate-drive-image-123456',mimeType:'image/jpeg',name:'listing.jpg',size:1234,sourceUrl:'https://3dvr-cdn.5i5j.com/wateracturalSurvey/listing.jpg',previewData:'data:image/jpeg;base64,dGVzdA=='}
 );
 const candidateAttach=extensionParts.slice(attachStart).find(x=>x.action==='mediaAttach');
 assert.equal(candidateAttach.candidateId,'PENDING-5I5J-819741515','Chrome should attach Drive media to a pending candidate when there is no houseId');
 assert.equal(candidateAttach.houseId,'');

 console.log('Media draft offline checks: PASS (H5 and Chrome retry transient failures; candidate photo attach)');

})().catch(e=>{console.error(e);process.exitCode=1});
