# 통영시볼링협회 통합 홈페이지 CMS 및 관리자 시스템 설계안

## 1. 기존 홈페이지 · Supabase 구조 분석 및 보호 원칙
현재 운영 중인 진우볼링 상주대회(`gosshek/Gosshek`)는 같은 Supabase 프로젝트(`xcfeppwchecuoemxngkv`)의 아래 테이블을 사용 중입니다.
- `profiles` (회원 계정, `role`: `admin`/`officer`/`captain`/`member`, `perms` JSONB)
- `roster_data` (`site_config`, `trio12`, `trio3`, `scotch`, `mixed`, `custom_*`)
- `score_entries` (실시간 점수 기록)
- `extra_applications` (추가접수)
- `notices`, `guestbook`, `audit_logs`

**안전 원칙**
- 위 기존 테이블과 데이터는 **삭제·초기화·구조 파괴 없이 그대로 유지**합니다.
- 새 CMS 전용 테이블은 모두 `cms_` 접두사로 분리해 12/20 진우볼링 대회 운영에 영향이 전혀 없도록 합니다.
- 기존 `profiles` 회원 계정은 그대로 유지·연동되어 영구 회원으로 사용합니다.

---

## 2. 데이터베이스 구조 (`cms_*` 테이블)

### (1) 동적 메뉴 (`cms_menus`)
- `id`, `parent_id`(상위/하위 메뉴), `title`, `icon`, `sort_order`(드래그 순서)
- `device_scope`: `'all'` | `'mobile'` | `'pc'` (모바일/PC 별도 메뉴 관리)
- `link_type`: `'home'` | `'board'` | `'tournament'` | `'page'` | `'url'`
- `target_id`: 연결된 게시판/대회/페이지 ID
- `access_mode`: `'public'` | `'member'` | `'roles'`
- `allowed_roles`: 접근 허용 등급 배열, `is_visible`: 공개 여부

### (2) 통합 게시판 (`cms_boards`, `cms_posts`, `cms_comments`)
- `cms_boards`: `title`, `description`, `board_type`(`general`/`notice`/`gallery`/`archive`), `is_public`, `allow_comment`, `allow_attachment`, `categories`(분류 목록), `read_roles`, `write_roles`, `edit_policy`, `delete_policy`, `allowed_user_ids`
- `cms_posts`: `board_id`, `author_id`, `category`, `title`, `content`, `attachments`(Storage 경로 배열), `is_pinned`(상단 고정), `is_hidden`
- `cms_comments`: `post_id`, `author_id`, `content`

### (3) 등급 및 11종 세부 권한 (`cms_roles`, `cms_user_permissions`)
- 기본 6등급: `super_admin`(최고 관리자), `assoc_admin`(협회 관리자), `assoc_officer`(협회 임원), `captain`(클럽장), `member`(일반 회원), `guest`(비회원) + 관리자 커스텀 등급 추가 가능
- 11가지 세부 권한 키:
  `menu_access`, `board_read`, `post_write`, `post_edit`, `post_delete`, `member_manage`, `tournament_manage`, `roster_manage`, `score_input`, `notice_manage`, `site_edit`
- 등급별 기본 권한(`cms_roles.permissions`) + 회원별 개별 허용/제한(`cms_user_permissions.overrides`)
- **서버(PostgreSQL RLS) 검증**: `public.cms_has_perm(perm_key)` 함수로 DB 레벨에서 직접 쓰기/수정/삭제 차단

### (4) 홈페이지 메인 편집 (`cms_site_settings`, `cms_home_blocks`)
- `cms_site_settings`: 홈페이지 제목, 소개, 로고 URL, 메인 배너 URL, 공지 노출 설정, 바로가기 목록
- `cms_home_blocks`: 메인 화면 영역별(`banner`, `notice`, `progress`, `shortcuts`, `live_rank`, `board_feed`) 순서·공개여부·표시할 게시판 ID

### (5) 대회 관리 연동 (`cms_tournaments`)
- 분기별/협회별 대회 생성(`title`, `event_date`, `venue`, `status`, `config_key` 등)
- 영구 회원(`profiles`)과 대회 데이터 분리 유지

### (6) 관리자 활동 로그 (`cms_audit_logs`)
- `actor_id`, `actor_name`, `action`(`login`, `menu_change`, `post_change`, `perm_change`, `tournament_change`, `score_change`, `backup_restore`), `target_type`, `target_id`, `detail`(JSONB), `created_at`

---

## 3. 모듈별 개발 단계
1. **기존 구조 분석** (완료)
2. **CMS DB 스키마 & RLS 설계** (`supabase/01_cms_schema.sql` 작성 완료)
3. **새 저장소 & 테스트 환경 연결** (`gosshek/tongyeong-bowling` + Supabase SQL 적용)
4. **동적 메뉴 · 홈 화면 편집기 연동**
5. **통합 게시판 (공지/일반/사진/자료실 + 첨부/댓글)**
6. **회원 · 등급 · 11종 세부 권한 관리 화면**
7. **대회 관리 모듈 연동 + PDF/엑셀 출력**
8. **활동 로그 & 전체 백업/복원**
9. **권한별 통합 테스트 및 검증**
