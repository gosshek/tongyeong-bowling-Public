#!/usr/bin/env python3
"""정적 검사: JS 문법 · HTML 참조 · 모듈 배선 확인

사용법:
    python3 scripts/check_static.py

- esprima 가 있으면 JS 전체를 파싱해 문법 오류를 잡는다(없으면 건너뜀).
- index.html 이 참조하는 css/js 파일과 필수 DOM id 가 있는지 확인한다.
- 각 모듈이 등록하는 화면(CMS.views) 목록을 출력한다.
"""
import os
import re
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
os.chdir(ROOT)

REQUIRED_IDS = [
    'app', 'modeStrip', 'modeStripText', 'siteHeader', 'brandLogo', 'siteTitle',
    'siteSubtitle', 'authBtn', 'backBtn', 'pcNav', 'adminTabs', 'main',
    'bottomNav', 'toast', 'sheetRoot',
]
MODULES = ['js/supabase-client.js', 'js/cms-menus.js', 'js/cms-perms.js',
           'js/cms-boards.js', 'js/cms-home.js', 'js/cms-sangju.js', 'js/cms-clubs.js', 'js/cms-tournament.js', 'js/app.js']
EXPECTED_VIEWS = {'home', 'board', 'post', 'tournament', 'sangju', 'adminMenus', 'adminBoards',
                  'adminPosts', 'adminRoles', 'adminClubs', 'adminSite', 'adminTournaments', 'adminAudit'}

fail = 0


def check(name, ok, detail=''):
    global fail
    print(('PASS' if ok else 'FAIL'), '-', name, detail)
    if not ok:
        fail += 1


def main():
    html = open('index.html', encoding='utf-8').read()

    check('index.html 존재', bool(html.strip()))
    for path in ['css/app.css'] + MODULES:
        check('참조 파일 ' + path, os.path.exists(path) and (path in html))
    for dom_id in REQUIRED_IDS:
        check('DOM id #' + dom_id, ('id="' + dom_id + '"') in html)

    try:
        import esprima
    except ImportError:
        print('SKIP - esprima 미설치: JS 문법 검사 건너뜀 (pip install esprima)')
        esprima = None
    total_lines = 0
    for path in MODULES:
        src = open(path, encoding='utf-8').read()
        total_lines += len(src.splitlines())
        if esprima:
            try:
                esprima.parseScript(src)
                check('JS 문법 ' + path, True, '%d줄' % len(src.splitlines()))
            except Exception as exc:  # noqa: BLE001
                check('JS 문법 ' + path, False, str(exc))

    joined = '\n'.join(open(p, encoding='utf-8').read() for p in MODULES)
    for view in sorted(EXPECTED_VIEWS):
        check('화면 등록 CMS.views.' + view, re.search(r'C\.views\.' + view + r'\s*=', joined) is not None)
    check('Supabase URL 설정', 'xcfeppwchecuoemxngkv.supabase.co' in joined)
    check('cms_ 테이블만 쓰도록 cms 접두사 사용', joined.count("'cms_") > 50,
          '%d곳' % joined.count("'cms_"))
    check('기존 테이블 접근 없음(roster_data/score_entries)',
          "'roster_data'" not in joined and "'score_entries'" not in joined)

    print('\n총 JS %d줄 · 모듈 %d개' % (total_lines, len(MODULES)))
    print('결과:', '정상' if fail == 0 else ('실패 %d건' % fail))
    return 0 if fail == 0 else 1


if __name__ == '__main__':
    sys.exit(main())
