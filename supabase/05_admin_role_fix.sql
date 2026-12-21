-- 통영시볼링협회 관리자 등급 복구 (05)
-- 증상: 관리자 계정으로 로그인해도 일반회원으로 표시됨
-- 원인 후보: profiles/cms_user_permissions 읽기 권한(GRANT) 누락,
--            cms_user_permissions 기본값 'member' 행이 기존 관리자/임원을 강등
-- 기존 데이터 삭제·초기화 없음. 여러 번 실행해도 안전하다.
-- 실제 행 접근은 각 표의 RLS 정책이 최종 결정한다.

-- 1. 로그인한 사용자가 자기 프로필과 CMS 등급을 읽을 수 있게 권한 부여
grant select on public.profiles to authenticated;
grant select, insert, update, delete on public.cms_user_permissions to authenticated;
grant select, insert, update, delete on public.cms_roles to authenticated;
grant select, insert, update, delete on public.cms_menus to authenticated;
grant select, insert, update, delete on public.cms_boards to authenticated;
grant select, insert, update, delete on public.cms_posts to authenticated;
grant select, insert, update, delete on public.cms_comments to authenticated;
grant select, insert, update, delete on public.cms_site_settings to authenticated;
grant select, insert, update, delete on public.cms_home_blocks to authenticated;
grant select, insert, update, delete on public.cms_tournaments to authenticated;
grant select, insert on public.cms_audit_logs to authenticated;

-- 2. 기존 관리자/임원은 CMS 등급도 그에 맞게 채운다.
--    이미 의도적으로 지정한 등급은 건드리지 않고, 기본값 member인 경우만 고친다.
insert into public.cms_user_permissions (user_id, cms_role, overrides)
select p.id,
       case when lower(trim(p.role)) = 'admin' then 'super_admin' else 'assoc_officer' end,
       '{}'::jsonb
from public.profiles p
where lower(trim(p.role)) in ('admin', 'officer')
on conflict (user_id) do update
  set cms_role = excluded.cms_role, updated_at = now()
  where public.cms_user_permissions.cms_role = 'member';

-- 3. 서버 판정도 화면과 같게: 기존 관리자/임원은 member 행으로 강등되지 않는다
create or replace function public.cms_role_key()
returns text language sql stable security definer as $$
  select coalesce(
    (select case
       when lower(trim(p.role)) = 'admin' then 'super_admin'
       when lower(trim(p.role)) = 'officer'
            and coalesce(up.cms_role, 'member') in ('member', 'captain', 'guest') then 'assoc_officer'
       else coalesce(up.cms_role,
             case lower(trim(p.role))
               when 'officer' then 'assoc_officer'
               when 'captain' then 'captain'
               else 'member' end)
     end
     from public.profiles p
     left join public.cms_user_permissions up on up.user_id = p.id
     where p.id = auth.uid()),
    'guest');
$$;

create or replace function public.cms_has_perm(p_key text)
returns boolean
language sql
stable
security definer
as $$
  with me as (
    select
      public.cms_role_key() as rkey,
      coalesce((select up.overrides from public.cms_user_permissions up
                where up.user_id = auth.uid()), '{}'::jsonb) as overrides
  )
  select coalesce(
    (select (me.overrides ->> p_key)::boolean from me where me.overrides ? p_key),
    (select (r.permissions ->> p_key)::boolean from me join public.cms_roles r on r.key = me.rkey),
    false
  );
$$;

-- 4. 확인용: 관리자/임원 계정의 등급이 맞게 나오는지 (결과만 표시, 데이터 변경 없음)
select p.display_name, p.role as 기존등급, up.cms_role as 협회등급
from public.profiles p
left join public.cms_user_permissions up on up.user_id = p.id
where lower(trim(p.role)) in ('admin', 'officer');
