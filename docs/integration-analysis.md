# 전체 시스템 통합 분석·설계 (2026-12-21)

## 1단계: 전체 구조
- 협회 `tongyeong-bowling-Public`: GitHub Pages 정적, index + css + JS 모듈, 해시 라우팅, 같은 Supabase.
- 운영 `Gosshek` v123: 단일 index.html(약 22,600줄) + Supabase. 4분기 기록 동결.
- DB: profiles(계정/role/perms), roster_data(JSON 행: club:*, scotch, mixed, mixed_groups, site_config),
  score_entries(team_key, players JSON), notices/guestbook/audit_logs, cms_*(메뉴/게시판/권한/홈/대회).

## 2단계: 왜 따로 움직였나 (원인)
1. 참가자 고유 ID가 없었다. 명단은 종목별 JSON 안에 이름 문자열로 복사돼 있었다.
2. 점수표도 players JSON에 이름·핸디를 복사 저장했고, 화면은 명단 이름보다 저장된 점수 이름을 먼저 썼다.
   그래서 점수표에서 이름을 바꿔도 접수 화면이 그대로였다. 이름 연동 코드는 나중에 붙인
   문자열 치환(기본 클럽 일치 조건)이라 클럽이 비거나 다르면 빠졌다.
3. 팀 키가 이름/클럽/번호 기반이었다: trio:조:클럽, scotch:번호, mixed:에버:이름:클럽.
   이름을 바꾸면 키가 바뀌어 점수와 끊길 수 있었다.
4. CMS 설정은 cms_tournaments.config에, 운영 설정은 roster_data.site_config에 따로 있었다.
   게임 수처럼 양쪽이 각자 읽는 값은 한쪽만 바꾸면 전광판에 반영 안 됐다.
5. 레인 배정 표가 없어 점수 입력 순서가 순위/명단 순서에 묶였다.

## 3단계: 통합 설계
- 영구 선수 `cms_players.id` 하나가 기준. 동명이인은 ID로 구분.
- 대회 엔트리 `cms_tournament_entries`: player_id + event + team_key(고정 키) + 이번 대회 표시이름/클럽/핸디.
  영구 수정과 이번 대회 수정 분리.
- 점수 `cms_scores(entry_id, game_no, raw_score)`: 이름 복사본 없음.
- 레인 `cms_lane_assignments(tournament,event,game,team_key)`: 점수와 분리.
- 설정은 `cms_tournaments.config` 하나: games/clubMinus/tieRule/boardPublic/lanes.
  점수 입력·전광판·결과가 같은 값을 읽고 같은 calcTeam으로 계산.
- 기존 표 삭제·초기화 없음. 새 표만 추가(SQL 03). 기존 계정 그대로.

## 4~5단계: 구현 (js/cms-tournament.js)
- #/t/entries 참가 접수, #/t/lanes 레인, #/t/scores 점수, #/t/board 전광판,
  #/t/results 결과, #/t/settings 대회 설정. 화면 독립, 데이터 하나.
- 접수 확정 → 엔트리 생성 → 점수/레인/전광판에 자동 등장.
- 이름 수정: 영구/이번 대회 선택, 전 화면 자동 반영(복사본이 없으므로).
- 점수 입력: 레인 순서 고정, 엔터 다음 선수, 저장 상태, 핸디 이름 옆 작게, 실제/핸디 구분 표시.
- 검색 통일: 명단 바로 위 큰 검색창, 적자마자 자동, 공백 무시+초성, 입력칸 재생성 없음.
- 메인 핵심 메뉴 주입: 참가 신청 크게, 일정/전광판/결과/공지. CMS는 분리.

## 6~7단계: 테스트
- 계산 단위 테스트: +15 핸디 1게임 200→215(마이너스 미적용), 2게임 400+30-30=400 통과.
- 검색 초성/공백 통과. JS 문법 통과.
- 실제 DB 저장·권한·모바일/PC 실기기는 SQL 03 실행 후 확인 필요. 실행 전에는 화면에
  "저장 안 됨"이 뜨고 가짜 저장을 하지 않는다.

## 남은 것
- SQL 02(클럽/게시판 RLS, PR #1)와 SQL 03 실행 → PR 합병 → 실기기 테스트.
- 기존 4분기 roster_data/score_entries를 새 엔트리로 옮기는 이관은 하지 않았다(기록 동결).
  내년 대회부터 새 구조로 접수한다. 필요하면 이관 스크립트를 별도로 만든다.
