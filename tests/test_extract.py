from playwright.sync_api import sync_playwright
from pathlib import Path
src=(Path(__file__).resolve().parents[1] / 'extension' / 'extract.js').read_text()
page_html='''<!doctype html><html><head><title>水木天成碧杉园 一室 朝南</title></head><body><h1>水木天成碧杉园 南向一室</h1><div class="totalPrice"><span>56</span> 万</div><p>建筑面积：71.31㎡</p><p>1室0厅</p><p>高楼层/7层</p><p>朝向：南</p></body></html>'''
with sync_playwright() as pw:
 b=pw.chromium.launch(headless=True,args=['--no-sandbox'])
 for u in ['https://m.ke.com/tj/ershoufang/101126703003.html?shareSource=beike_app','https://m.5i5j.com/tj/ershoufang/819644244.html?said=TEST']:
  page=b.new_page();page.set_content(page_html)
  import json
  o=page.evaluate(src.replace('const loc=location.href;', 'const loc='+json.dumps(u)+';'))
  assert not o.get('error'),o
  assert o['platformId'] in u
  assert o['community']=='水木天成碧杉园',o
  assert o['area']==71.31,o
  assert o['price']==56,o
  assert o['floor'] is None,o
  print('PASS extract:',o['platform'],o['platformId'],'area',o['area'],'price',o['price'])
  page.close()
 # Community may be listed in a labelled fact row rather than the title.
 label_html='''<!doctype html><html><head><title>南向一室</title></head><body><h1>南向一室</h1><p>'''+('普通说明文字'*100)+'''</p><p>小区：</p><p>水木天成碧杉园</p><p>建筑面积：71.31㎡</p><p>56万</p></body></html>'''
 page=b.new_page();page.set_content(label_html)
 o=page.evaluate(src.replace('const loc=location.href;', 'const loc='+json.dumps('https://m.ke.com/tj/ershoufang/101126703003.html')+';'))
 assert o['community']=='水木天成碧杉园',o
 print('PASS extract: community from explicit 小区 fact label')
 page.close()

 # 5i5j mobile listing: price is shown before its label, community is a linked
 # xiaoqu entry, and gallery originals live in anchor hrefs on 3dvr-cdn.
 five_html='''<!doctype html><html><head><title>涟源里二手房_急卖，南北通透大两居室</title></head><body>
 <h1>急卖，南北通透大两居室 不到顶 有车位 随时看房</h1>
 <p>65万</p><p>售价</p><p>2室1厅1卫</p><p>71.32㎡</p>
 <p>楼层高楼层/6层</p><p>朝向南北</p><p>装修简装</p>
 <a href="https://m.5i5j.com/tj/xiaoqu/310723.html">小区涟源里</a>
 <div class="gallery">
  <a href="https://3dvr-cdn.5i5j.com/zhongqu_outputfiles/tj_test/wateracturalSurvey/floorPlan.jpg?time=1"><img src="floorPlan.jpg" width="500" height="300"></a>
  <a href="https://3dvr-cdn.5i5j.com/zhongqu_outputfiles/tj_test/wateracturalSurvey/1755520460186.jpg?time=1"><img src="1755520460186.jpg" width="800" height="600"></a>
  <a href="https://3dvr-cdn.5i5j.com/zhongqu_outputfiles/tj_test/wateracturalSurvey/1755520469855.jpg?time=1"><img src="1755520469855.jpg" width="800" height="600"></a>
 </div></body></html>'''
 page=b.new_page();page.set_content(five_html)
 five=page.evaluate(src.replace('const loc=location.href;', 'const loc='+json.dumps('https://m.5i5j.com/tj/ershoufang/819741515.html')+';'))
 assert five['platform']=='我爱我家' and five['platformId']=='819741515',five
 assert five['community']=='涟源里',five
 assert five['price']==65,five
 assert five['area']==71.32 and five['rooms']=='2室1厅',five
 assert five['floorBand']=='高楼层/6层' and five['orientation']=='南北' and five['decoration']=='简装',five
 assert len(five['images'])>=2 and '1755520460186.jpg' in five['images'][0],five
 assert all('floorPlan' not in image for image in five['images']),five
 print('PASS extract: 5i5j mobile community, price-before-label and linked gallery originals')
 page.close()
 b.close()
