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

 # Beike mobile app-share detail pages expose the hero photo as a relative
 # pc0_ filename, while the real CDN URL is visible in loaded image resources.
 beike_gallery_html='''<!doctype html><html><head><title>水木天成碧杉园 标准跃层</title></head><body>
 <div class="top-gallery">
  <img src="pc0_E3ywOCF51.jpg" width="390" height="260">
  <img src="animation.adf8edc87db17dce32e3.png" width="390" height="260">
  <img src="pc0_E3ywOCF51.jpg" width="390" height="260">
 </div>
 <h1>水木碧杉园 标准跃层 装修还不错 楼下带客厅 正式厨</h1>
 <p>56万 售价</p><p>71.31m² 建筑面积</p>
 <a href="https://m.ke.com/tj/xiaoqu/1211046113451/">小区：水木天成碧杉园</a>
 <div class="recommend"><img src="https://image1.ljcdn.com/house/pc1_recommend.jpg!m_fill,w_210,h_164,f_jpg" width="210" height="164"></div>
 </body></html>'''
 page=b.new_page();page.set_content(beike_gallery_html)
 page.evaluate("""() => {
  const entries=[
   {name:'https://image1.ljcdn.com/house/pc0_E3ywOCF51.jpg',initiatorType:'img'},
   {name:'https://image1.ljcdn.com/house/pc0_second-photo.jpg',initiatorType:'img'},
   {name:'https://image1.ljcdn.com/house/pc1_recommend.jpg!m_fill,w_210,h_164,f_jpg',initiatorType:'img'}
  ];
  performance.getEntriesByType=type=>type==='resource'?entries:[];
 }""")
 beike=page.evaluate(src.replace('const loc=location.href;', 'const loc='+json.dumps('https://m.ke.com/tj/ershoufang/101126703003.html?shareSource=beike_app')+';'))
 assert beike['platform']=='贝壳' and beike['platformId']=='101126703003',beike
 assert beike['community']=='水木天成碧杉园',beike
 assert len(beike['images'])==2,beike
 assert any('pc0_E3ywOCF51.jpg' in image for image in beike['images']),beike
 assert any('pc0_second-photo.jpg' in image for image in beike['images']),beike
 assert all('pc1_' not in image for image in beike['images']),beike
 assert all('m.ke.com/tj/ershoufang/pc0_' not in image for image in beike['images']),beike
 print('PASS extract: Beike mobile share gallery resolves pc0_ image resources and excludes pc1 recommendations')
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

 # 819644244 uses the legacy image2a.5i5j.com/scm/HOUSE_CUSTOMER gallery,
 # not the newer 3dvr-cdn/wateracturalSurvey URL shape. Its anchor hrefs are HTTP.
 title='西沽街·水木天成翠杨园·3室·2卫，园中园超大跃层'
 photo_names=[
  '450bf787c7ac4c268d8440afdbc8bd2f.jpg',
  '1d6cda66af9d4d2e94519d17bc9558aa.jpg',
  '6104d71bf810449ab9db4808e0c0ebfb.jpg',
  '619b23ed5f8647a79af79090d01cd7de.jpg',
  '0038cbe054f84f53b8fa5d636648b9ff.jpg',
  '06353e5f555b40d7a70edc87a9f2affd.jpg',
  '55f05df0ec06466eabb20b9d1f1e33b4.jpg',
  '46ab3f6e3e2d484fa7aa5d6f3587f3e0.jpg',
  'eff60093dfed40c3a3d8beab79da9222.jpg',
  'a873e35de4e34be4ae49f77eb0987a5f.jpg'
 ]
 gallery=''.join(
  f'<a href="http://image2a.5i5j.com/scm/HOUSE_CUSTOMER/{name}"><img alt="{title}二手房" src="{name}"></a>'
  for name in photo_names
 )
 gallery+=f'<a href="http://image2a.5i5j.com/bdir/layout/187cafe5d0ad4bf0b4b15e3e0d8d5ea1.jpg"><img alt="{title}二手房" src="187cafe5d0ad4bf0b4b15e3e0d8d5ea1.jpg"></a>'
 gallery+='<a href="http://evil.example/scm/HOUSE_CUSTOMER/not-ours.jpg"><img alt="推荐房源" src="not-ours.jpg"></a>'
 actual_html=f'''<!doctype html><html><head><title>水木天成翠杨园二手房</title></head><body>
 <h1>{title}</h1><div class="gallery">{gallery}</div>
 <p>122万</p><p>售价</p><p>3室2厅2卫</p><p>114.46㎡</p>
 <p>楼层高楼层/5层</p><p>朝向南北</p><p>装修精装</p>
 <a href="https://m.5i5j.com/tj/xiaoqu/360442.html">小区水木天成翠杨园</a>
 </body></html>'''
 page=b.new_page();page.set_content(actual_html)
 actual=page.evaluate(src.replace('const loc=location.href;', 'const loc='+json.dumps('https://m.5i5j.com/tj/ershoufang/819644244.html?said=TEST')+';'))
 assert actual['platform']=='我爱我家' and actual['platformId']=='819644244',actual
 assert actual['community']=='水木天成翠杨园',actual
 assert actual['price']==122 and actual['area']==114.46 and actual['rooms']=='3室2厅',actual
 assert len(actual['images'])==11,actual
 assert all(x.startswith('http://image2a.5i5j.com/') for x in actual['images']),actual
 assert all('evil.example' not in x for x in actual['images']),actual
 print('PASS extract: 819644244 legacy image2a gallery extracts 11 official image links')
 page.close()
 b.close()
