-- 통영시볼링협회 CMS 권한 부여 (04)
-- SQL 02/03 표는 생겼으나 anon/authenticated 권한(GRANT)이 없어
-- 앱에서 permission denied (42501)가 나는 것을 고친다.
-- 기존 데이터 삭제·초기화 없음. 여러 번 실행해도 안전하다.
-- 실제 쓰기 가능 여부는 각 표의 RLS 정책이 최종 결정한다.

grant select on public.cms_clubs to anon, authenticated;
grant insert, update, delete on public.cms_clubs to authenticated;

grant select on public.cms_players to anon, authenticated;
grant insert, update, delete on public.cms_players to authenticated;

grant select on public.cms_tournament_entries to anon, authenticated;
grant insert, update, delete on public.cms_tournament_entries to authenticated;

grant select on public.cms_lane_assignments to anon, authenticated;
grant insert, update, delete on public.cms_lane_assignments to authenticated;

grant select on public.cms_scores to anon, authenticated;
grant insert, update, delete on public.cms_scores to authenticated;
