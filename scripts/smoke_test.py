#!/usr/bin/env python3
"""브라우저 스모크 테스트 (미리보기 모드)

사용법:
    pip install playwright esprima
    playwright install chromium
    python3 scripts/smoke_test.py

Supabase는 건드리지 않습니다. cms_* 테이블이 없으므로 앱이 자동으로
localStorage 미리보기 모드로 뜨고, 그 상태에서 관리자 전체 흐름을 검사합니다.
"""
import functools
import http.server
import os
import socketserver
import sys
import threading

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
os.chdir(ROOT)
PORT = 8901
BASE = 'http://127.0.0.1:%d/index.html' % PORT

failures = []


def check(name, cond, detail=''):
    print(('PASS' if cond else 'FAIL'), '-', name, detail)
    if not cond:
        failures.append(name)


def main():
    from playwright.sync_api import sync_playwright

    handler = functools.partial(http.server.SimpleHTTPRequestHandler, directory='.')
    socketserver.TCPServer.allow_reuse_address = True
    srv = socketserver.TCPServer(('127.0.0.1', PORT), handler)
    threading.Thread(target=srv.serve_forever, daemon=True).start()

    errors = []
    try:
        with sync_playwright() as p:
            browser = p.chromium.launch()
            page = browser.new_page(viewport={'width': 390, 'height': 844})
            page.on('pageerror', lambda e: errors.append(str(e)))
            page.on('console', lambda m: errors.append(m.text) if m.type == 'error' and '404' not in m.text else None)

            page.goto(BASE, wait_until='networkidle')
            page.wait_for_timeout(700)
            check('홈 렌더링', page.inner_text('#siteTitle') == '통영시볼링협회' and len(page.inner_text('#main')) > 50)
            check('미리보기 배지', '미리보기' in page.inner_text('#modeStripText'))
            check('하단 메뉴 5개', page.locator('#bottomNav button').count() == 5)

            # 로그인 → 관리자
            page.click('#authBtn')
            page.wait_for_timeout(300)
            page.click('#pvLogin')
            page.wait_for_timeout(500)
            check('테스트 관리자 로그인', page.evaluate('CMS.perms.roleKey()') == 'super_admin')
            page.evaluate("location.hash='#/admin'")
            page.wait_for_timeout(800)
            check('관리자 대시보드', '관리자 대시보드' in page.inner_text('#main'))
            check('관리자 탭 8개', page.locator('#adminTabs button').count() == 8)

            # 메뉴 추가/수정/삭제
            page.evaluate("location.hash='#/admin/menus'")
            page.wait_for_timeout(700)
            before = page.locator('.menu-row').count()
            page.click('#menuAdd')
            page.wait_for_timeout(300)
            page.fill('#mnTitle', '테스트 메뉴')
            page.click('#mnSave')
            page.wait_for_timeout(800)
            check('메뉴 추가', page.locator('.menu-row').count() == before + 1)
            row = page.locator('.menu-row', has_text='테스트 메뉴').first
            row.locator('[data-del]').click()
            page.wait_for_timeout(300)
            page.click('[data-ok]')
            page.wait_for_timeout(800)
            check('메뉴 삭제', page.locator('.menu-row').count() == before)

            # 게시판 생성 → 메뉴 자동 → 삭제
            page.evaluate("location.hash='#/admin/boards'")
            page.wait_for_timeout(700)
            page.click('#boardAdd')
            page.wait_for_timeout(300)
            page.fill('#bsTitle', '테스트 게시판')
            page.click('#bsSave')
            page.wait_for_timeout(1000)
            bid = page.evaluate("CMS.state.boards.filter(b=>b.title==='테스트 게시판').map(b=>b.id)[0]")
            check('게시판 생성', bool(bid))
            check('게시판 메뉴 자동 등록',
                  page.evaluate("CMS.state.menus.some(m=>m.title==='테스트 게시판')"))
            page.evaluate("location.hash='#/board/%s'" % bid)
            page.wait_for_timeout(600)
            page.click('#bdWrite')
            page.wait_for_timeout(300)
            page.fill('#psTitle', '테스트 글')
            page.fill('#psContent', '본문')
            page.click('#psSave')
            page.wait_for_timeout(800)
            check('글쓰기', page.locator('text=테스트 글').count() > 0)
            page.click('#bdSettings')
            page.wait_for_timeout(400)
            page.click('#bsDel')
            page.wait_for_timeout(300)
            page.click('[data-ok]')
            page.wait_for_timeout(900)
            check('게시판 삭제', page.evaluate("CMS.state.boards.every(b=>b.title!=='테스트 게시판')"))

            # 권한 토글
            page.evaluate("location.hash='#/admin/roles'")
            page.wait_for_timeout(800)
            cb = page.locator('[data-role-perm="captain"][data-key="post_write"]')
            before_perm = cb.is_checked()
            cb.click()
            page.wait_for_timeout(700)
            check('등급 권한 저장', cb.is_checked() != before_perm and
                  page.evaluate("CMS.db.select('cms_roles',{eq:{key:'captain'}}).then(r=>r[0].permissions.post_write)") == (not before_perm))
            cb.click()
            page.wait_for_timeout(500)

            # 홈 설정 저장
            page.evaluate("location.hash='#/admin/site'")
            page.wait_for_timeout(700)
            page.fill('#stTitle', '테스트 협회')
            page.click('#stSave')
            page.wait_for_timeout(800)
            check('사이트 제목 반영', page.inner_text('#siteTitle') == '테스트 협회')
            page.fill('#stTitle', '통영시볼링협회')
            page.click('#stSave')
            page.wait_for_timeout(700)

            # 대회 생성/삭제
            page.evaluate("location.hash='#/admin/tournaments'")
            page.wait_for_timeout(700)
            page.click('#tourAdd')
            page.wait_for_timeout(300)
            page.fill('#trTitle', '테스트 대회')
            page.click('#trSave')
            page.wait_for_timeout(800)
            check('대회 생성', page.evaluate("CMS.state.tournaments.some(t=>t.title==='테스트 대회')"))
            page.locator('[data-tour-edit]').first.click()
            page.wait_for_timeout(400)
            page.click('#trDel')
            page.wait_for_timeout(300)
            page.click('[data-ok]')
            page.wait_for_timeout(800)

            # 로그
            page.evaluate("location.hash='#/admin/audit'")
            page.wait_for_timeout(800)
            check('활동 로그 기록', page.locator('#logList .menu-row').count() > 3)

            check('콘솔/페이지 오류 없음', len(errors) == 0, ' / '.join(errors[:3]))
            browser.close()
    finally:
        srv.shutdown()

    print('\n결과:', '전체 통과' if not failures else '실패 %d건: %s' % (len(failures), ', '.join(failures)))
    return 0 if not failures else 1


if __name__ == '__main__':
    sys.exit(main())
