'use strict';
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const assert=require('node:assert/strict');
const moduleText=fs.readFileSync(path.join(__dirname,'../site/market-monitor.js'),'utf8');
const indexText=fs.readFileSync(path.join(__dirname,'../site/index.html'),'utf8');
const context={window:{}};
vm.runInNewContext(moduleText,context);
const api=context.window.HQMarketMonitor;
assert.ok(api,'market monitor module must expose its API');
const data=api.defaultData();
assert.equal(data.updatedAt,'2026-11-24');
assert.equal(data.scenarios.reduce((sum,item)=>sum+item.probability,0),100,'scenario weights must total 100');
const html=api.renderDashboard(data,false);
assert.ok(html.includes('天津二手房仍处于调整期'));
assert.ok(html.includes('-0.5'));
assert.ok(html.includes('-5.3'));
assert.ok(html.includes('11,292'));
assert.ok(html.includes('未来底部情景概率'));
assert.ok(html.includes('什么情况下才算真正反弹？'));
assert.ok(html.includes('国家统计局'));
assert.ok(!html.includes('marketOpenObservation'),'read-only dashboard must not expose edit action');
const editable=api.renderDashboard(data,true);
assert.ok(editable.includes('data-action="marketOpenObservation"'),'unlocked dashboard must expose observation entry');
data.observations.push({id:'M1',period:'2026-11',label:'测试指标',value:'12',unit:'套',source:'测试来源',url:'https://example.com/source',note:'<script>alert(1)</script>'});
const withObservation=api.renderDashboard(data,true);
assert.ok(withObservation.includes('测试指标'));
assert.ok(withObservation.includes('&lt;script&gt;'));
assert.ok(!withObservation.includes('<script>alert(1)</script>'));
const normalized=api.normalize({observations:[{id:'M2',period:'2026-12',label:'保留记录'}]});
assert.equal(normalized.observations[0].id,'M2','normalization must preserve user observations');
assert.equal(api.renderTabs('records').includes('aria-selected="true"'),true);
const soldTabs=api.renderTabs('sold');
assert.ok(soldTabs.includes('data-market-view="sold"'));
assert.ok(soldTabs.includes('已售样本'));
assert.equal((soldTabs.match(/aria-selected="true"/g)||[]).length,1,'only the selected market tab should be active');
const soldHtml=api.renderSoldSamples([{
 id:'TJ-HQ-9001',community:'水木天成碧杉园',title:'南向一居',area:54,price:49.5,rooms:'1室1厅',
 floorBand:'中楼层/7层',elevator:'无',firstSeen:'2026-11-01',
 sources:[{url:'https://m.ke.com/tj/ershoufang/101140468747.html'}],
 saleRecord:{status:'sold',observedDate:'2026-11-20',lastListingPrice:49.5,salePrice:47.8,
  featureSnapshot:{community:'水木天成碧杉园',title:'南向一居',area:54,rooms:'1室1厅',floorBand:'中楼层/7层',elevator:'无'}}
}]);
assert.ok(soldHtml.includes('已售样本观察'));
assert.ok(soldHtml.includes('49.5万'),'last asking price must be shown separately');
assert.ok(soldHtml.includes('47.8万'),'actual transaction price must be shown separately');
assert.ok(soldHtml.includes('-3.4%'),'discount against last asking price must include negative values');
assert.ok(soldHtml.includes('本助手跟踪 19 天'));
assert.ok(soldHtml.includes('1室1厅'));
assert.ok(soldHtml.includes('data-open="TJ-HQ-9001"'),'sold sample should link back to the original detail');
const soldUnknown=api.renderSoldSamples([{
 id:'TJ-HQ-9002',community:'龙禧园',area:60,firstSeen:'2026-11-01',
 saleRecord:{status:'sold',observedDate:'2026-11-20',lastListingPrice:55,salePrice:null,featureSnapshot:{community:'龙禧园',area:60}}
}]);
assert.ok(soldUnknown.includes('实际成交总价中位数'));
assert.ok(soldUnknown.includes('待补'),'unknown transaction prices must not be replaced by asking prices');

assert.ok(indexText.includes('<script src="/market-monitor.js"></script>'),'market module must load before the app');
assert.ok(indexText.includes('state.marketMonitor'),'market data must be part of persisted app state');
assert.ok(indexText.includes('marketSaveObservation'),'manual observations must be saved through the app');
assert.ok(indexText.includes('function renderListingChanges(){'),'existing listing event log must remain available');
console.log('PASS market monitor: source-backed indicators, bottom scenarios, responsive view hooks and persisted observations');
