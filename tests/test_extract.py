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
 b.close()
