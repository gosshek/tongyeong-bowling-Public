# 통영시볼링협회 통합 홈페이지 · CMS

통영시볼링협회 모바일 홈페이지입니다. 진우볼링 상주대회(`gosshek/Gosshek`)와 **별도 저장소·별도 화면**으로 운영하며, 관리자가 개발자 없이 메뉴·게시판·회원·권한·홈 화면을 직접 관리하는 통합 CMS입니다.

- 디자인: 토스 스타일 모바일 우선 카드 UI (파란 그라데이션 헤더, 라운드 카드, 큰 글씨, 하단 메뉴)
- 데이터: 같은 Supabase 프로젝트의 **`cms_*` 테이블만** 사용 (기존 `profiles`·`roster_data`·`score_entries`·`notices` 등은 읽기만, 구조·데이터 변경 없음)
- 권한: 화면 숨김 + DB 함수 `public.cms_has_perm()` / RLS 이중 검증

## 파일 구조

```
index.html                 앱 셸 (헤더 · 하단 메뉴 · 관리자 탭 · 시트 컨테이너)
css/app.css                토스 스타일 전체 스타일 (모바일/PC, 표, 시트, 폼)
js/supabase-client.js      Supabase Auth·REST 연결, 미리보기(localStorage) 폴백,
                           공통 유틸·토스트·바텀시트·감사로그·Storage 업로드
js/cms-menus.js            동적 메뉴 관리 (추가/수정/삭제, 드래그·화살표 순서,
                           상·하위 메뉴, 모바일/PC, 공개/회원/등급, 아이콘)
js/cms-boards.js           통합 게시판·게시글·댓글 (일반/공지/사진/자료실,
                           분류·검색·고정·숨김·첨부·댓글, 게시판별 회원 지정)
js/cms-perms.js            회원·등급·11종 세부 권한 (기본 6등급 + 커스텀 등급,
                           등급별 권한 표, 회원별 등급·개별 허용/차단)
js/cms-home.js             홈 화면 편집(제목·로고·배너·바로가기·메인 블록),
                           대회 관리(cms_tournaments), 활동 로그·전체 백업
js/app.js                  해시 라우터, 헤더·내비게이션, 관리자 대시보드, 로그인
docs/cms-architecture.md   설계안 (기존 구조 분석 · 테이블 설계 · 개발 단계)
supabase/01_cms_schema.sql CMS 전용 테이블 + RLS + cms_has_perm() 함수
supabase/02_cms_clubs_and_board_rls.sql 클럽 표 + 게시판별 읽기/쓰기·숨김 글·메뉴 접근 서버 검증 + 첨부 버킷 정책
```

## 지금 바로 보는 방법

정적 파일이라 별도 빌드가 필요 없습니다.

```bash
cd tongyeong-bowling-repo
python3 -m http.server 8080
# 브라우저에서 http://localhost:8080
```

GitHub Pages에 올리면 `https://gosshek.github.io/tongyeong-bowling/` 로 열립니다.

## 두 가지 동작 모드

| 모드 | 조건 | 동작 |
|---|---|---|
| **테스트 미리보기** | Supabase에 `cms_*` 테이블이 없음(404/PGRST205) 또는 오프라인 | 모든 관리 화면이 `localStorage`에 저장되며 그대로 동작. 상단에 「테스트 미리보기 모드 · SQL 적용 대기」 배지 표시. 「로그인 → 테스트 관리자로 시작」으로 11종 권한 전체를 시험 |
| **연결(live)** | `cms_*` 테이블 존재 | 로그인한 Supabase Auth 계정 기준으로 `cms_*` 테이블 읽기/쓰기, RLS가 서버에서 재검증 |

미리보기 데이터는 브라우저마다 따로 저장되고 실제 DB에는 아무것도 쓰지 않습니다. 관리자 → 로그 화면에서 초기화할 수 있습니다.

## 실제 DB에 연결하는 순서

1. **Supabase SQL Editor**에서 `supabase/01_cms_schema.sql` 실행
   - `cms_roles`, `cms_user_permissions`, `cms_menus`, `cms_boards`, `cms_posts`, `cms_comments`, `cms_site_settings`, `cms_home_blocks`, `cms_tournaments`, `cms_audit_logs` 생성
   - 기존 테이블은 `alter`/`drop` 하지 않음. `cms_has_perm()` 함수와 RLS 정책만 추가
2. **Storage**에 `cms-files` 버킷 생성 (Public 권장, 없으면 첨부는 이름만 저장되고 화면은 계속 동작)
3. 홈페이지에서 협회 관리자 계정으로 로그인 (기존 `profiles.role`이 `admin`이면 자동으로 최고 관리자 권한)
4. 관리자 → 대시보드의 **「기본 데이터 생성」** 을 한 번 누르면 기본 메뉴 6개·게시판 4개·홈 블록·대회 1건이 생성됩니다.

## 관리자 화면

- **대시보드** `#/admin` : 메뉴·게시판·회원·대회 수, 현재 등급/권한, 관리 메뉴
- **메뉴** `#/admin/menus` : ⠿ 드래그 또는 ▲▼ 순서, 상위 메뉴 선택으로 하위 메뉴, 모바일/PC 노출, 공개/회원/등급 접근, 아이콘 선택
- **게시판** `#/admin/boards` : 게시판 생성·수정·삭제, 종류(일반/공지/사진/자료실), 분류, 읽기/쓰기 등급, 특정 회원 지정, 댓글·첨부, 생성 시 메뉴 자동 등록
- **글 관리** `#/admin/posts` : 게시판별 글 목록, 상단 고정, 숨김, 열기
- **클럽** `#/admin/clubs` : 클럽 추가·수정·숨김·삭제 (기존 회원·명단 기록 보존)
- **회원·권한** `#/admin/roles` : 등급별 11종 권한 표, 커스텀 등급 추가/삭제, 회원별 등급 지정, 개별 허용/차단
- **홈 편집** `#/admin/site` : 제목·소개·로고·배너, 공지 노출, 바로가기 편집, 메인 블록 순서·공개·게시판 선택
- **대회** `#/admin/tournaments` : 대회 생성·수정·삭제, 상태(준비/접수중/마감/종료), 운영 화면 주소 연결
- **로그** `#/admin/audit` : 작업 기록 검색, 전체 데이터 JSON 백업

## 공개 화면 라우트

`#/home` · `#/menus`(전체 메뉴·내 계정) · `#/board/{id}` · `#/post/{id}` · `#/tournament` · `#/page/{id}`

## 권한 모델

- 기본 등급: `super_admin` 최고 관리자 · `assoc_admin` 협회 관리자 · `assoc_officer` 협회 임원 · `captain` 클럽장 · `member` 일반 회원 · `guest` 비회원
- 11종 세부 권한: `menu_access`, `board_read`, `post_write`, `post_edit`, `post_delete`, `member_manage`, `tournament_manage`, `roster_manage`, `score_input`, `notice_manage`, `site_edit`
- 회원별 예외는 `cms_user_permissions.overrides`에 `{권한키: true|false}`로 저장(값이 없으면 등급 기본값)
- 기존 `profiles.role`(admin/officer/captain/member)은 새 등급으로 자동 매핑되어 기존 회원 계정을 그대로 사용

## 검증한 것

정적 검사와 브라우저 스모크 테스트를 저장소에 넣어 두었습니다.

```bash
python3 scripts/check_static.py   # JS 문법 · DOM 배선 · 모듈 등록 확인
python3 scripts/smoke_test.py     # 390px 브라우저로 관리자 전체 흐름 확인 (playwright 필요)
```

- 390px 모바일 / 1280px PC에서 홈·게시판·게시글·댓글·대회·더보기·관리자 전 화면 렌더링
- 메뉴 추가→수정→삭제, 드래그 순서 변경 시 하단 메뉴 즉시 반영
- 게시판 생성(메뉴 자동 등록)→글쓰기→댓글→고정/숨김→게시판 삭제(글·메뉴 정리)
- 등급별 권한 토글 저장, 커스텀 등급 생성/삭제, 회원 등급 변경, 개별 권한 저장
- 사이트 제목 저장 → 헤더 즉시 반영, 메인 블록 순서/공개 저장
- 대회 생성·수정·삭제, 활동 로그 기록
- `cms_*` 테이블이 없을 때 미리보기 모드 진입(실제 Supabase 404 확인), live 응답을 모킹한 연결 모드 렌더링·기본 데이터 생성 요청
- 위 흐름 전체에서 JS 콘솔 오류 0건

## 남은 연결 작업

- `cms-files` Storage 버킷 생성 후 실제 파일 업로드 확인 (현재는 버킷이 없어도 이름만 저장하고 안내)
- `cms_*` SQL 적용 후 RLS 정책(특히 `cms_posts` 수정/삭제, `cms_audit_logs` insert) 실제 계정으로 검증
- 숨김 글·게시판별 읽기/쓰기·메뉴 접근 서버 검증은 `supabase/02_cms_clubs_and_board_rls.sql` 적용 후 강제됩니다. 적용 전에는 화면에서만 가려집니다.
- 홈 「접수 현황 / 실시간 순위」 블록은 대회 모듈 데이터 연동 전까지 샘플 값 표시 — 연동 시 `cms_home_blocks.config`만 갱신하면 됨
- 12/20 진우볼링 상주대회 운영 화면은 `cms_tournaments.config_ref` 링크로 연결(현재 `https://gosshek.github.io/Gosshek/`)
