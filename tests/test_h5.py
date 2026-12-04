from playwright.sync_api import sync_playwright
from pathlib import Path
import json
import secrets

ROOT = Path(__file__).resolve().parents[1]
html = (ROOT / 'site' / 'index.html').read_text()
merge_js = (ROOT / 'site' / 'sync-merge.js').read_text()
market_monitor_js = (ROOT / 'site' / 'market-monitor.js').read_text()
layout_css = (ROOT / 'site' / 'buyhouse-v08.css').read_text()
test_pin = str(1000 + secrets.randbelow(9000))

def basic_route(route):
    request = route.request
    if request.resource_type == 'document':
        route.fulfill(status=200, content_type='text/html; charset=utf-8', body=html)
        return
    if request.url.split('?')[0].endswith('/buyhouse-v08.css'):
        route.fulfill(status=200, content_type='text/css; charset=utf-8', body=layout_css)
        return
    if request.url.endswith('/sync-merge.js'):
        route.fulfill(status=200, content_type='text/javascript; charset=utf-8', body=merge_js)
        return
    if request.url.split('?')[0].endswith('/market-monitor.js'):
        route.fulfill(status=200, content_type='text/javascript; charset=utf-8', body=market_monitor_js)
        return
    if '/.netlify/functions/hq-api' in request.url:
        data = request.post_data_json or {}
        if data.get('action') == 'login':
            answer = {'ok': True, 'session': 'test-signed-session'}
        elif data.get('action') == 'load':
            answer = {'ok': True, 'version': 8, 'updatedAt': '2026-11-19', 'state': {
                'version': 4, 'houses': [
                    {'id':'TJ-HQ-1001','community':'水木天成翠杨园','title':'南向一居','price':49.5,'area':54,'rooms':'1室1厅','floor':4,'total':7,'stage':'重点关注','defects':[], 'sources':[{'channel':'贝壳','url':'https://m.ke.com/tj/ershoufang/101126703003.html'}],'media':[{'driveFileId':'drive-image-1234567890','mimeType':'image/jpeg','name':'客厅.jpg','previewData':'data:image/jpeg;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/nYQAAAAASUVORK5CYII='}],'sourceImages':[],'events':[]},
                    {'id':'TJ-HQ-1002','community':'民畅园','title':'顶层二居','price':55,'area':65,'rooms':'2室1厅','stage':'观察中','defects':['top'], 'sources':[{'channel':'我爱我家','url':'https://m.5i5j.com/tj/ershoufang/819644244.html'}], 'events':[]},
                    {'id':'TJ-HQ-1003','community':'河怡花园','title':'历史档案','price':60,'deletedAt':'2026-11-19','defects':[], 'sources':[{'channel':'贝壳','url':'https://m.ke.com/tj/ershoufang/22222222222.html'}], 'events':[]}
                 ], 'benchmarks': [],
                'scopes': [{'id': 'S1', 'name': '水木天成翠杨园', 'group': '水木天成', 'env': 'B', 'priority': '核心内圈'}],
                'quarantine': [], 'marketScans': [{'id': 'test', 'date': '2026-11-19', 'community': '民畅园'}],
                'saleLeads': [], 'listingCandidates': [
                    {'candidateId':'PENDING-TEST-1','platform':'贝壳','platformListingId':'11111111111','originalUrl':'https://m.ke.com/tj/ershoufang/11111111111.html','community':'水木天成翠杨园','price':56,'area':70},
                    {'candidateId':'OUTSIDE-TEST-1','platform':'我爱我家','platformListingId':'819741515','originalUrl':'https://m.5i5j.com/tj/ershoufang/819741515.html','community':'涟源里','title':'急卖，南北通透大两居室','price':65,'area':71.32,'rooms':'2室1厅','candidateStatus':'outside_scope','sourceImages':['https://3dvr-cdn.5i5j.com/wateracturalSurvey/1755520460186.jpg']}
                 ], 'linkLedger': [], 'visitSessions': []
            }}
        elif data.get('action') == 'ping':
            answer = {'ok': True, 'version': 8}
        elif data.get('action') == 'config':
            answer = {'ok': True, 'config': {}, 'hash': 'test-config'}
        else:
            answer = {'ok': True, 'version': 8}
        route.fulfill(status=200, content_type='application/json', body=json.dumps(answer, ensure_ascii=False))
        return
    route.fulfill(status=204, body='')

def conflict_route_factory():
    begin_versions = []
    commits = []
    actions = []
    remote_version = 8
    remote_state = {
        'version': 4,
        'houses': [
            {'id': 'REMOTE-1', 'community': '民畅园', 'title': '云端新增房源', 'sources': [{'channel': '贝壳', 'url': 'https://m.ke.com/tj/ershoufang/22222222222.html'}], 'events': []},
            {'id': 'SHARED-1', 'community': '民畅园', 'title': '云端标题', 'note': '云端备注', 'price': 70, 'sources': [{'channel': '贝壳', 'url': 'https://m.ke.com/tj/ershoufang/101126703003.html'}], 'events': [{'id': 'E-REMOTE', 'title': '云端事件'}]}
        ],
        'scopes': [{'id': 'S-REMOTE', 'name': '云端小区'}],
        'benchmarks': [], 'marketScans': [{'id': 'SCAN-REMOTE', 'community': '云端扫描'}],
        'saleLeads': [], 'quarantine': [], 'listingCandidates': [], 'linkLedger': [],
        'visitSessions': [{'id': 'VISIT-1', 'date': '2026-11-19', 'entries': [{'id': 'ENTRY-REMOTE', 'houseId': 'REMOTE-1'}]}],
        'pageConfig': {'colorBackground': '#ffffff'}
    }

    def route(route):
        request = route.request
        if request.resource_type == 'document':
            route.fulfill(status=200, content_type='text/html; charset=utf-8', body=html)
            return
        if request.url.split('?')[0].endswith('/buyhouse-v08.css'):
            route.fulfill(status=200, content_type='text/css; charset=utf-8', body=layout_css)
            return
        if request.url.endswith('/sync-merge.js'):
            route.fulfill(status=200, content_type='text/javascript; charset=utf-8', body=merge_js)
            return
        if request.url.split('?')[0].endswith('/market-monitor.js'):
            route.fulfill(status=200, content_type='text/javascript; charset=utf-8', body=market_monitor_js)
            return
        if '/.netlify/functions/hq-api' not in request.url:
            route.fulfill(status=204, body='')
            return
        data = request.post_data_json or {}
        action = data.get('action')
        nonlocal remote_version
        actions.append(action)
        if action == 'ping':
            answer = {'ok': True, 'version': remote_version}
            route.fulfill(status=200, content_type='application/json', body=json.dumps(answer))
        elif action == 'load':
            answer = {'ok': True, 'version': remote_version, 'updatedAt': '2026-11-19T10:00:00Z', 'state': remote_state}
            route.fulfill(status=200, content_type='application/json', body=json.dumps(answer, ensure_ascii=False))
        elif action == 'snapshotCommit':
            expected = int(data.get('expectedVersion', 0))
            begin_versions.append(expected)
            if len(begin_versions) == 1:
                route.fulfill(status=409, content_type='application/json', body=json.dumps({
                    'ok': False, 'conflict': True, 'version': remote_version,
                    'error': '云端数据已被其他设备更新，请自动合并后重试'
                }, ensure_ascii=False))
                return
            if expected != remote_version:
                route.fulfill(status=409, content_type='application/json', body=json.dumps({
                    'ok': False, 'conflict': True, 'version': remote_version,
                    'error': '模拟云端版本不一致'
                }, ensure_ascii=False))
                return
            committed = data['state']
            commits.append(committed)
            remote_state.clear()
            remote_state.update(committed)
            remote_version += 1
            route.fulfill(status=200, content_type='application/json', body=json.dumps({
                'ok': True, 'version': remote_version,
                'updatedAt': '2026-11-19T10:01:00Z'
            }))
        elif action == 'config':
            route.fulfill(status=200, content_type='application/json', body=json.dumps({'ok': True, 'config': remote_state.get('pageConfig', {}), 'hash': 'test-config'}))
        else:
            route.fulfill(status=200, content_type='application/json', body=json.dumps({'ok': True}))
    return route, begin_versions, commits, actions, remote_state

with sync_playwright() as pw:
    browser = pw.chromium.launch(headless=True, args=['--no-sandbox'])

    # Public read-only and PIN unlock.
    page = browser.new_page(viewport={'width': 900, 'height': 800})
    errors = []
    page.on('pageerror', lambda error: errors.append(str(error)))
    page.route('**/*', basic_route)
    page.goto('https://hongqiao-housing-watch.netlify.app/', wait_until='domcontentloaded')
    page.wait_for_timeout(300)
    root_text = page.locator('#root').inner_text()
    assert page.locator('.bh-overview-head h1').inner_text() == '房源概览', f'new dynamic overview missing; errors={errors}; root={root_text[:500]}'
    assert page.locator('.bh-metric').count() == 5, 'overview metrics must separate incomplete and out-of-scope candidates'
    assert page.locator('#nav [data-tab="config"]').count() == 0, 'page configuration must not appear in navigation'
    page.wait_for_function("document.querySelectorAll('.bh-metric-value').length === 5 && document.querySelector('.bh-metric-value').textContent.includes('2')", timeout=6000)
    assert [x.replace('套','').replace('条','').strip() for x in page.locator('.bh-metric-value').all_inner_texts()] == ['2','0','1','1','1'], 'total, visit-pending, focus, incomplete and out-of-scope counts must remain separate'
    assert page.locator('.bh-sync-line').count() == 0, 'redundant homepage refresh strip removed'
    assert page.locator('.bh-pending-details').count() == 0, 'old pending-link strip should be removed'
    page.locator('[data-ui="pendingLinks"]').click()
    assert page.locator('.hq-pending-modal-list .quarantine-item').count() == 1
    assert page.locator('.hq-pending-modal-list [data-ui="goSettings"]').count() == 1, 'locked candidate action must offer PIN unlock instead of a blocked edit'
    assert page.locator('.hq-pending-modal-list a[href*="11111111111"]').count() == 1
    page.locator('#overlay button[data-close]').click()
    page.locator('[data-ui="outOfScopeLinks"]').click()
    assert '监控外房源 · 1 条' in page.locator('#overlay').inner_text()
    assert page.locator('.hq-candidate-thumb img').get_attribute('src') == 'https://3dvr-cdn.5i5j.com/wateracturalSurvey/1755520460186.jpg'
    assert '涟源里' in page.locator('#overlay').inner_text()
    page.locator('#overlay button[data-close]').click()
    assert page.locator('.bh-filter-accordion .filters').is_visible(), 'filters visible by default'
    assert page.locator('.bh-filter-accordion .chip').count() == 10, 'sold sample is a separate listing filter'
    assert page.get_by_role('button', name='待看房源').count() == 1, 'pending visit filter is distinct from focus'
    assert page.locator('.bh-listing').count() == 1, 'default list excludes hard defects and deleted records'
    assert 'class="photo-placeholder"' in html and "metricIcon('house')" in html, 'listing still has the overview house placeholder fallback'
    assert page.locator('.property-photo.thumb img').count() >= 1, 'captured house photo should render in the listing card'
    assert '暂无房屋照片' not in page.locator('.bh-listing').first.inner_text()
    assert '照片可选' not in page.locator('.bh-listing').first.inner_text()
    assert '水木天成翠杨园' in page.locator('.bh-listing-name').inner_text()
    # Market opens on the macro dashboard; the original individual listing log remains a subview.
    page.locator('#bottomNav [data-tab="changes"]').click()
    assert page.locator('.market-status-card').is_visible(), f'macro market dashboard missing; errors={errors}'
    assert '天津二手房仍处于调整期' in page.locator('.market-status-card').inner_text()
    assert page.locator('.market-metric').count() >= 10, 'official and third-party market indicators should render'
    assert page.locator('[data-action="marketOpenObservation"]').count() == 0, 'public read-only view must not expose market edits'
    page.locator('[data-market-view="records"]').click()
    assert '单套房源变动流水' in page.locator('#root').inner_text(), 'original listing event log must remain available'
    page.locator('[data-market-view="macro"]').click()
    page.locator('#bottomNav [data-tab="houses"]').click()
    # Header: no white slab or redundant cloud/help block; upload slot is reserved at the right.
    header_style = page.locator('.topbar-shell').evaluate("""el => ({background:getComputedStyle(el).backgroundColor,border:getComputedStyle(el).borderBottomWidth})""")
    assert header_style['background'] == 'rgb(255, 255, 255)' and header_style['border'] == '0px', f'header should blend into page background: {header_style}'
    assert page.locator('.bh-mini-status').count() == 0 and page.locator('[data-ui="help"]').count() == 0, 'remove compact cloud status and help block from header'
    assert page.locator('#topbarUploadSlot[hidden]').count() == 1, 'empty upload slot must stay hidden'
    toolbar_order = page.locator('.bh-browse-toolbar').evaluate("""el => [...el.children].map(x=>x.classList.contains('bh-search-toggle')?'search':x.classList.contains('bh-select-wrap')?'community':'view').join(',')""")
    assert toolbar_order == 'search,community,view', f'search, community and view controls must follow requested order: {toolbar_order}'
    search_width = page.locator('.bh-search-toggle').evaluate('(el)=>el.getBoundingClientRect().width')
    assert search_width >= 108, f'search target should be widened: {search_width}'
    fab_style = page.locator('#fabNew').evaluate("""el => ({position:getComputedStyle(el).position,top:getComputedStyle(el).top,right:getComputedStyle(el).right,bottom:getComputedStyle(el).bottom})""")
    assert fab_style['position'] == 'fixed' and float(fab_style['top'].replace('px','')) < 100 and 0 < float(fab_style['right'].replace('px','')) < 60, f'new listing button should float at upper right: {fab_style}'
    # Read-only preview must explain why upload controls are unavailable and offer a safe route to PIN unlock.
    page.locator('.bh-listing-main').first.click()
    assert page.locator('.detail-supplemental').count() == 1, 'rental yield, screening, sources and visit history should be grouped in the final detail section'
    assert page.locator('.detail-supplemental').evaluate("(el)=>!!el.previousElementSibling?.querySelector('[data-action=removeHouse]')"), 'supplemental modules should follow the primary detail and management controls'
    assert page.locator('.hq-media-image').count() == 1, 'archived property images should be available in the inline gallery'
    page.locator('.hq-media-image').first.click()
    assert page.locator('#hqMediaViewer').is_visible(), 'image thumbnail should open a full-screen viewer'
    assert page.locator('#hqMediaViewer img').get_attribute('src').startswith('data:image/'), 'locked preview should use its local preview without redirecting to Google Drive'
    assert page.locator('#hqMediaViewer a[href*="drive.google.com"]').count() == 0, 'image viewing should not send the user to a Google login page'
    assert 'PIN 解锁' in page.locator('#hqMediaViewer').inner_text(), 'private Drive original should explain the app PIN unlock path'
    page.locator('[data-media-viewer-action="close"]').click()
    assert page.locator('.hq-media-locked').is_visible(), 'locked preview must explain upload is disabled until PIN unlock'
    page.locator('[data-ui="goSettings"]').click()
    assert page.locator('#adminPin').count() == 1, 'locked media prompt must navigate to PIN unlock'
    page.locator('#bottomNav [data-tab="houses"]').click()
    # The current published UI uses the fixed bottom navigation; the old
    # navToggle drawer trigger is no longer part of the page.
    assert page.locator('#bottomNav').is_visible()
    assert page.locator('#bottomNav [data-tab="houses"]').count() == 1
    page.locator('[data-view="table"]').click()
    assert page.locator('.bh-listings.compact').count() == 1
    page.locator('[data-view="cards"]').click()
    page.locator('[data-ui="searchToggle"]').click()
    assert page.locator('#search').is_visible()
    page.locator('#search').fill('不存在的小区')
    assert page.locator('.bh-listing').count() == 0
    page.locator('[data-ui="searchClose"]').click()
    assert page.locator('.bh-listing').count() == 1
    page.set_viewport_size({'width':390,'height':844})
    assert page.evaluate('document.documentElement.scrollWidth <= window.innerWidth + 2'), '390px layout must not scroll horizontally'
    toolbar_x = page.locator('.bh-search-toggle').bounding_box()['x']
    card_x = page.locator('.bh-listing').first.bounding_box()['x']
    assert abs(toolbar_x-card_x) <= 2, f'mobile search must share the listing cards left edge: {toolbar_x} vs {card_x}'
    assert min(page.locator('.bh-filter-accordion .chip').evaluate_all('(els)=>els.map(x=>x.getBoundingClientRect().height)')) >= 39.9, 'mobile filter chips must have 40pt logical tap height'
    dock_align = page.evaluate("""() => {
       const slot=document.getElementById('topbarUploadSlot');
       const oldDock=document.getElementById('hqUploadDock');
       const dock=oldDock||document.createElement('div');
       if(!oldDock){dock.id='hqUploadDock';slot.appendChild(dock);}
       slot.hidden=false;dock.hidden=false;
       dock.innerHTML='<div class="hq-upload-mini" style="width:160px">上传任务</div>';
       const delta=Math.abs(dock.querySelector('.hq-upload-mini').getBoundingClientRect().right-slot.getBoundingClientRect().right);
       slot.hidden=true;dock.hidden=true;dock.innerHTML='';
       if(!oldDock)dock.remove();
       return delta;
    }""")
    assert dock_align <= 2, f'upload queue must be right-aligned inside the header margin: {dock_align}'
    page.set_viewport_size({'width':320,'height':740})
    assert page.evaluate('document.documentElement.scrollWidth <= window.innerWidth + 2'), '320px layout must not scroll horizontally'
    assert page.locator('.bh-header-create').is_visible(), 'published header create button replaces the old floating FAB'
    assert page.locator('#fabNew').is_hidden(), 'obsolete floating FAB should remain hidden'
    # Opening a property modal must shade the sticky top bar too.
    page.locator('.bh-listing-main').first.click()
    assert page.locator('#overlay .detail-shade').count() == 1
    layers = page.evaluate("""() => ({
      header:Number(getComputedStyle(document.querySelector('.topbar-shell')).zIndex),
      shade:Number(getComputedStyle(document.querySelector('#overlay .shade')).zIndex)
    })""")
    assert layers['header'] < layers['shade'], f'modal shade must cover top navigation: {layers}'
    assert page.evaluate('document.documentElement.scrollWidth <= window.innerWidth + 2'), '320px detail modal must not create page-level horizontal scrolling'
    page.locator('.detail-sheet [aria-label="关闭"]').click()
    assert page.locator('#bottomNav').is_visible(), 'mobile bottom navigation should remain available'

    assert page.locator('#adminPin').count() == 0
    page.locator('#bottomNav [data-tab="settings"]').click()
    assert page.locator('#adminPin').count() == 1
    assert page.locator('#cloudToken').count() == 0
    page.locator('#adminPin').fill(test_pin)
    page.locator('[data-action="saveCloudConfig"]').click()
    page.wait_for_timeout(500)
    assert page.locator('#adminPin').count() == 0
    page.locator('#bottomNav [data-tab="settings"]').click()
    assert '已解锁' in page.locator('#root').inner_text()
    # Detail editing controls stay at the sticky top; floor input is reduced to 1-7 + other.
    page.locator('#bottomNav [data-tab="houses"]').click()
    page.locator('.bh-listing-main').first.click()
    detail_header = page.locator('.detail-sheet .modal-header')
    assert detail_header.locator('[data-action="editInfo"]').count() == 1, 'edit action should stay in the detail sheet header'
    assert detail_header.locator('[data-action="saveHouse"]').count() == 1, 'save action should stay in the detail sheet header'
    assert page.locator('.detail-sheet .minihead [data-action="saveHouse"]').count() == 0, 'remove the old mid-form save button'
    assert page.locator('#editFloor option').all_text_contents() == ['1','2','3','4','5','6','7','其他']
    page.locator('#editFloor').select_option('4')
    detail_header.locator('[data-action="saveHouse"]').click()
    assert page.locator('#editFloor').input_value() == '4', 'top save should persist the selected floor'
    page.locator('.detail-sheet .modal-header [data-action="editInfo"]').click()
    assert page.locator('.house-edit-modal').count() == 1, 'base editor should use the compact edit modal'
    assert page.locator('#newFloor option').all_text_contents() == ['1','2','3','4','5','6','7','其他']
    assert page.locator('#newTotal').count() == 0 and page.locator('#newFloorBand').count() == 0, 'remove redundant total-floor and platform-floor inputs'
    action_style = page.locator('.house-edit-actions').evaluate("el => getComputedStyle(el).position")
    assert action_style == 'sticky', 'save/cancel actions should stay pinned to the top of the edit modal'
    assert page.locator('.house-edit-actions [data-action="commitHouse"]').is_visible()
    page.locator('.house-edit-actions [data-close]').click()
    # Marking a property sold is an explicit detail-page action; asking and actual prices stay separate.
    page.locator('#bottomNav [data-tab="houses"]').click()
    page.locator('.bh-listing-main').first.click()
    assert page.locator('[data-action="saleOpen"]').count() == 1, 'unlocked detail should expose mark-sold action'
    page.locator('[data-action="saleOpen"]').click()
    assert page.locator('#saleObservedDate').count() == 1
    assert page.locator('#saleLastListingPrice').input_value() == '49.5', 'last asking price should be prefilled from the listing'
    assert page.locator('#salePrice').input_value() == '', 'actual transaction price must remain blank when unknown'
    page.locator('#saleNote').fill('用户确认房源已售，实际成交价暂不清楚')
    page.locator('[data-action="saleSave"]').click()
    assert '已售样本' in page.locator('.detail-sheet').inner_text()
    assert page.locator('[data-action="saleEdit"]').count() == 1
    sold_state = page.evaluate("JSON.parse(localStorage.getItem('hongqiao_watch_v1_20261118'))")
    sold_house = next(h for h in sold_state['houses'] if h['id'] == 'TJ-HQ-1001')
    assert sold_house['saleRecord']['status'] == 'sold'
    assert sold_house['saleRecord']['lastListingPrice'] == 49.5
    assert sold_house['saleRecord']['salePrice'] is None, 'unknown sale price must not inherit asking price'
    assert sold_house['saleRecord']['featureSnapshot']['community'] == '水木天成翠杨园'
    page.locator('.detail-sheet [aria-label="关闭"]').click()
    page.locator('[data-filter="sold"]').click()
    assert page.locator('.bh-listing').count() == 1
    assert '已售样本' in page.locator('.bh-listing').first.inner_text()
    page.locator('#bottomNav [data-tab="changes"]').click()
    page.locator('[data-market-view="sold"]').click()
    assert '已售样本观察' in page.locator('#root').inner_text()
    assert '水木天成翠杨园' in page.locator('.market-sold-table').inner_text()
    assert '49.5万' in page.locator('.market-sold-table').inner_text()
    assert '待补' in page.locator('.market-sold-table').inner_text(), 'actual transaction price remains unknown in the sample view'
    page.locator('#bottomNav [data-tab="settings"]').click()
    page.locator('[data-action="lockCloud"]').click()
    assert page.locator('#adminPin').count() == 1
    assert not errors, errors
    page.close()

    # Simulate two devices writing at once: stale local v7 must merge remote v8 and retry automatically.
    local_state = {
        'version': 4,
        'houses': [
            {'id': 'LOCAL-1', 'community': '民畅园', 'title': '本地新增房源', 'sources': [{'channel': '我爱我家', 'url': 'https://m.5i5j.com/tj/ershoufang/11111111111.html'}], 'events': []},
            {'id': 'SHARED-1', 'community': '民畅园', 'title': '本地标题', 'note': '本地备注', 'sources': [{'channel': '贝壳', 'url': 'https://m.ke.com/tj/ershoufang/101126703003.html'}], 'events': [{'id': 'E-LOCAL', 'title': '本地事件'}]}
        ],
        'scopes': [{'id': 'S-LOCAL', 'name': '本地小区'}],
        'benchmarks': [], 'marketScans': [{'id': 'SCAN-LOCAL', 'community': '本地扫描'}],
        'saleLeads': [], 'quarantine': [], 'listingCandidates': [], 'linkLedger': [],
        'visitSessions': [{'id': 'VISIT-1', 'date': '2026-11-19', 'entries': [{'id': 'ENTRY-LOCAL', 'houseId': 'LOCAL-1'}]}],
        'pageConfig': {'colorPrimary': '#123456'}
    }
    conflict_page = browser.new_page(viewport={'width': 900, 'height': 800})
    conflict_errors = []
    conflict_page.on('pageerror', lambda error: conflict_errors.append(str(error)))
    conflict_route, begin_versions, commits, actions, remote_state = conflict_route_factory()
    conflict_page.route('**/*', conflict_route)
    conflict_page.add_init_script("""
      localStorage.setItem('hongqiao_watch_v1_20261118', %s);
      localStorage.setItem('HQ_LOCAL_UNSYNCED_V31', '1');
      localStorage.setItem('HQ_CLOUD_VERSION', '7');
      localStorage.setItem('HQ_V35_SESSION', 'test-signed-session');
    """ % json.dumps(json.dumps(local_state, ensure_ascii=False)))
    conflict_page.goto('https://hongqiao-housing-watch.netlify.app/', wait_until='domcontentloaded')
    conflict_page.wait_for_function("document.getElementById('cloudSidebarStatus')?.textContent.includes('已同步 · v9')", timeout=8000)
    assert begin_versions[:2] == [7, 8], f'expected stale v7 then automatic retry at v8; got {begin_versions}'
    assert len(commits) == 1, f'expected one merged atomic POST; got {len(commits)}'
    committed = commits[0]
    assert len(committed['houses']) == 3, [house['id'] for house in committed['houses']]
    assert {house['id'] for house in committed['houses']} == {'LOCAL-1', 'REMOTE-1', 'SHARED-1'}
    shared = next(house for house in committed['houses'] if house['id'] == 'SHARED-1')
    assert shared['title'] == '本地标题'
    assert shared['price'] == 70
    assert {event['id'] for event in shared['events']} == {'E-LOCAL', 'E-REMOTE'}
    assert len(committed['marketScans']) == 2
    assert {entry['id'] for entry in committed['visitSessions'][0]['entries']} == {'ENTRY-LOCAL', 'ENTRY-REMOTE'}
    assert committed['pageConfig']['colorPrimary'] == '#123456'
    assert committed['pageConfig'].get('colorBackground') == '#ffffff', f"remote pageConfig was not preserved: {committed.get('pageConfig')}"
    assert committed['syncConflicts'], 'same-field differences must be archived for later review'
    assert not conflict_errors, conflict_errors
    # Idle tabs must not poll at any interval; startup only loads once.
    finished_actions = list(actions)
    conflict_page.wait_for_timeout(2000)
    assert actions == finished_actions, f'background request detected without user activity: {actions[len(finished_actions):]}'
    # Switching a H5 view is an explicit event; it may check the version once.
    conflict_page.locator('#bottomNav [data-tab="scopes"]').click()
    conflict_page.wait_for_function("document.getElementById('cloudSidebarStatus')?.textContent.includes('已同步')", timeout=6000)
    conflict_page.wait_for_timeout(400)
    assert actions.count('ping') >= 1, f'expected on-navigation version check, got {actions}'
    # A real edit still uploads after the 1.4-second debounce; no page refresh is required.
    conflict_page.locator('[data-scope="S-LOCAL"]').select_option('C')
    conflict_page.wait_for_function("document.getElementById('cloudSidebarStatus')?.textContent.includes('云端同步成功 · v10')", timeout=8000)
    assert len(commits) == 2, f'expected a second atomic POST for the edited scope, got {len(commits)}'
    assert next(scope for scope in remote_state['scopes'] if scope['id']=='S-LOCAL')['env']=='C'
    assert conflict_page.evaluate("localStorage.getItem('HQ_LOCAL_UNSYNCED_V31')") is None
    finished_actions = list(actions)
    conflict_page.wait_for_timeout(1800)
    assert actions == finished_actions, 'idle H5 made an unrequested background call'
    print('PASS H5: PIN access, one-POST conflict merge, edit auto-upload, explicit navigation check, no idle polling')
    browser.close()
