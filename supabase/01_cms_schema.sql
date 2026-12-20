-- 통영시볼링협회 통합 CMS 스키마 (기존 Gosshek 테이블과 100% 분리)
-- 기존 profiles, roster_data, score_entries, notices, audit_logs는 건드리지 않습니다.

-- 1. 회원 등급 및 세부 권한 정의
create table if not exists public.cms_roles (
  key text primary key,
  name text not null,
  rank_order int not null default 100,
  is_system boolean not null default false,
  permissions jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

insert into public.cms_roles (key, name, rank_order, is_system, permissions) values
('super_admin', '최고 관리자', 1, true, '{"menu_access":true,"board_read":true,"post_write":true,"post_edit":true,"post_delete":true,"member_manage":true,"tournament_manage":true,"roster_manage":true,"score_input":true,"notice_manage":true,"site_edit":true}'::jsonb),
('assoc_admin', '협회 관리자', 2, true, '{"menu_access":true,"board_read":true,"post_write":true,"post_edit":true,"post_delete":true,"member_manage":true,"tournament_manage":true,"roster_manage":true,"score_input":true,"notice_manage":true,"site_edit":true}'::jsonb),
('assoc_officer', '협회 임원', 3, true, '{"menu_access":true,"board_read":true,"post_write":true,"post_edit":true,"post_delete":false,"member_manage":false,"tournament_manage":true,"roster_manage":true,"score_input":true,"notice_manage":true,"site_edit":false}'::jsonb),
('captain', '클럽장', 4, true, '{"menu_access":true,"board_read":true,"post_write":true,"post_edit":false,"post_delete":false,"member_manage":false,"tournament_manage":false,"roster_manage":true,"score_input":false,"notice_manage":false,"site_edit":false}'::jsonb),
('member', '일반 회원', 5, true, '{"menu_access":true,"board_read":true,"post_write":true,"post_edit":false,"post_delete":false,"member_manage":false,"tournament_manage":false,"roster_manage":false,"score_input":false,"notice_manage":false,"site_edit":false}'::jsonb),
('guest', '비회원', 6, true, '{"menu_access":true,"board_read":true,"post_write":false,"post_edit":false,"post_delete":false,"member_manage":false,"tournament_manage":false,"roster_manage":false,"score_input":false,"notice_manage":false,"site_edit":false}'::jsonb)
on conflict (key) do nothing;

-- 2. 회원별 개별 권한 (등급 + 개별 오버라이드)
create table if not exists public.cms_user_permissions (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  cms_role text not null default 'member' references public.cms_roles(key),
  overrides jsonb not null default '{}'::jsonb,
  updated_by uuid,
  updated_at timestamptz not null default now()
);

-- 서버 단 권한 검증 함수
create or replace function public.cms_has_perm(p_key text)
returns boolean
language sql
stable
security definer
as $$
  with me as (
    select
      p.role as legacy_role,
      up.cms_role,
      coalesce(up.overrides, '{}'::jsonb) as overrides
    from public.profiles p
    left join public.cms_user_permissions up on up.user_id = p.id
    where p.id = auth.uid()
  ),
  resolved_role as (
    select
      case
        when cms_role is not null then cms_role
        when legacy_role = 'admin' then 'super_admin'
        when legacy_role = 'officer' then 'assoc_officer'
        when legacy_role = 'captain' then 'captain'
        else 'member'
      end as rkey,
      overrides
    from me
  )
  select coalesce(
    (select (rr.overrides ->> p_key)::boolean from resolved_role rr where rr.overrides ? p_key),
    (select (r.permissions ->> p_key)::boolean from resolved_role rr join public.cms_roles r on r.key = rr.rkey),
    false
  );
$$;

-- 3. 동적 메뉴
create table if not exists public.cms_menus (
  id uuid primary key default gen_random_uuid(),
  parent_id uuid references public.cms_menus(id) on delete cascade,
  title text not null,
  icon text not null default '📌',
  sort_order int not null default 0,
  device_scope text not null default 'all', -- all | mobile | pc
  link_type text not null default 'board', -- home | board | tournament | page | url
  target_id text,
  access_mode text not null default 'public', -- public | member | roles
  allowed_roles text[] not null default '{}',
  is_visible boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 4. 통합 게시판 / 게시글 / 댓글
create table if not exists public.cms_boards (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  description text not null default '',
  board_type text not null default 'general', -- general | notice | gallery | archive
  categories text[] not null default '{}',
  is_public boolean not null default true,
  allow_comment boolean not null default true,
  allow_attachment boolean not null default true,
  read_roles text[] not null default '{}',
  write_roles text[] not null default '{}',
  allowed_user_ids uuid[] not null default '{}',
  sort_order int not null default 0,
  created_at timestamptz not null default now()
);

create table if not exists public.cms_posts (
  id uuid primary key default gen_random_uuid(),
  board_id uuid not null references public.cms_boards(id) on delete cascade,
  author_id uuid references public.profiles(id) on delete set null,
  author_name text not null default '',
  category text not null default '',
  title text not null,
  content text not null default '',
  attachments jsonb not null default '[]'::jsonb,
  is_pinned boolean not null default false,
  is_hidden boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.cms_comments (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references public.cms_posts(id) on delete cascade,
  author_id uuid references public.profiles(id) on delete set null,
  author_name text not null default '',
  content text not null,
  created_at timestamptz not null default now()
);

-- 5. 홈페이지 설정 및 메인 블록
create table if not exists public.cms_site_settings (
  id text primary key default 'main',
  site_title text not null default '통영시볼링협회',
  site_subtitle text not null default '협회 대회 접수 · 명단 · 실시간 순위',
  logo_url text not null default '',
  banner_url text not null default '',
  show_notice boolean not null default true,
  shortcuts jsonb not null default '[]'::jsonb,
  updated_at timestamptz not null default now()
);

create table if not exists public.cms_home_blocks (
  id uuid primary key default gen_random_uuid(),
  block_type text not null, -- event_card | notice | progress | shortcuts | live_rank | board_feed
  title text not null default '',
  config jsonb not null default '{}'::jsonb,
  sort_order int not null default 0,
  is_visible boolean not null default true
);

-- 6. 대회 관리 메타
create table if not exists public.cms_tournaments (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  season text not null default '',
  event_date text not null default '',
  venue text not null default '',
  status text not null default 'open', -- draft | open | closed | finished
  config_ref text not null default '',
  config jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
alter table public.cms_tournaments add column if not exists config jsonb not null default '{}'::jsonb;

-- 7. 관리자 활동 로그
create table if not exists public.cms_audit_logs (
  id bigint generated always as identity primary key,
  actor_id uuid,
  actor_name text not null default '',
  action text not null,
  target_type text not null default '',
  target_id text not null default '',
  detail jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

-- 8. RLS 활성화 및 정책 (읽기는 공개/권한, 쓰기/수정은 cms_has_perm 검증)
alter table public.cms_roles enable row level security;
alter table public.cms_user_permissions enable row level security;
alter table public.cms_menus enable row level security;
alter table public.cms_boards enable row level security;
alter table public.cms_posts enable row level security;
alter table public.cms_comments enable row level security;
alter table public.cms_site_settings enable row level security;
alter table public.cms_home_blocks enable row level security;
alter table public.cms_tournaments enable row level security;
alter table public.cms_audit_logs enable row level security;

drop policy if exists "cms_roles_read" on public.cms_roles;
create policy "cms_roles_read" on public.cms_roles for select using (true);
drop policy if exists "cms_roles_write" on public.cms_roles;
create policy "cms_roles_write" on public.cms_roles for all using (public.cms_has_perm('member_manage')) with check (public.cms_has_perm('member_manage'));

drop policy if exists "cms_user_perms_read" on public.cms_user_permissions;
create policy "cms_user_perms_read" on public.cms_user_permissions for select using (auth.uid() = user_id or public.cms_has_perm('member_manage'));
drop policy if exists "cms_user_perms_write" on public.cms_user_permissions;
create policy "cms_user_perms_write" on public.cms_user_permissions for all using (public.cms_has_perm('member_manage')) with check (public.cms_has_perm('member_manage'));

drop policy if exists "cms_menus_read" on public.cms_menus;
create policy "cms_menus_read" on public.cms_menus for select using (true);
drop policy if exists "cms_menus_write" on public.cms_menus;
create policy "cms_menus_write" on public.cms_menus for all using (public.cms_has_perm('site_edit')) with check (public.cms_has_perm('site_edit'));

drop policy if exists "cms_boards_read" on public.cms_boards;
create policy "cms_boards_read" on public.cms_boards for select using (true);
drop policy if exists "cms_boards_write" on public.cms_boards;
create policy "cms_boards_write" on public.cms_boards for all using (public.cms_has_perm('site_edit')) with check (public.cms_has_perm('site_edit'));

drop policy if exists "cms_posts_read" on public.cms_posts;
create policy "cms_posts_read" on public.cms_posts for select using (true);
drop policy if exists "cms_posts_insert" on public.cms_posts;
create policy "cms_posts_insert" on public.cms_posts for insert with check (public.cms_has_perm('post_write'));
drop policy if exists "cms_posts_update" on public.cms_posts;
create policy "cms_posts_update" on public.cms_posts for update using (auth.uid() = author_id or public.cms_has_perm('post_edit'));
drop policy if exists "cms_posts_delete" on public.cms_posts;
create policy "cms_posts_delete" on public.cms_posts for delete using (auth.uid() = author_id or public.cms_has_perm('post_delete'));

drop policy if exists "cms_comments_read" on public.cms_comments;
create policy "cms_comments_read" on public.cms_comments for select using (true);
drop policy if exists "cms_comments_insert" on public.cms_comments;
create policy "cms_comments_insert" on public.cms_comments for insert with check (public.cms_has_perm('post_write'));
drop policy if exists "cms_comments_delete" on public.cms_comments;
create policy "cms_comments_delete" on public.cms_comments for delete using (auth.uid() = author_id or public.cms_has_perm('post_delete'));

drop policy if exists "cms_site_read" on public.cms_site_settings;
create policy "cms_site_read" on public.cms_site_settings for select using (true);
drop policy if exists "cms_site_write" on public.cms_site_settings;
create policy "cms_site_write" on public.cms_site_settings for all using (public.cms_has_perm('site_edit')) with check (public.cms_has_perm('site_edit'));

drop policy if exists "cms_blocks_read" on public.cms_home_blocks;
create policy "cms_blocks_read" on public.cms_home_blocks for select using (true);
drop policy if exists "cms_blocks_write" on public.cms_home_blocks;
create policy "cms_blocks_write" on public.cms_home_blocks for all using (public.cms_has_perm('site_edit')) with check (public.cms_has_perm('site_edit'));

drop policy if exists "cms_tourn_read" on public.cms_tournaments;
create policy "cms_tourn_read" on public.cms_tournaments for select using (true);
drop policy if exists "cms_tourn_write" on public.cms_tournaments;
create policy "cms_tourn_write" on public.cms_tournaments for all using (public.cms_has_perm('tournament_manage')) with check (public.cms_has_perm('tournament_manage'));

drop policy if exists "cms_logs_read" on public.cms_audit_logs;
create policy "cms_logs_read" on public.cms_audit_logs for select using (public.cms_has_perm('member_manage') or public.cms_has_perm('site_edit'));
drop policy if exists "cms_logs_insert" on public.cms_audit_logs;
create policy "cms_logs_insert" on public.cms_audit_logs for insert with check (auth.uid() is not null);

-- 9. 기본 데이터 (여러 번 실행해도 중복 안 됨)
insert into public.cms_boards (id,title,description,board_type,categories,sort_order) values
('11111111-1111-1111-1111-111111111111','공지사항','협회 공지와 대회 안내를 확인하세요','notice',array['공지','대회'],1),
('22222222-2222-2222-2222-222222222222','협회 게시판','협회 회원 누구나 글을 남길 수 있어요','general',array['자유','질문'],2),
('33333333-3333-3333-3333-333333333333','사진첩','대회·행사 사진을 모아 둡니다','gallery',array['대회','행사'],3),
('44444444-4444-4444-4444-444444444444','자료실','대회 요강·양식 등 자료를 내려받으세요','archive',array['양식','요강'],4)
on conflict (id) do nothing;

insert into public.cms_menus (id,title,icon,sort_order,link_type,target_id) values
('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1','홈','🏠',1,'home',null),
('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa2','대회','🏆',2,'tournament',null),
('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa3','상주대회','🎳',3,'sangju',null),
('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa4','공지사항','📢',4,'board','11111111-1111-1111-1111-111111111111'),
('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa5','협회 게시판','💬',5,'board','22222222-2222-2222-2222-222222222222')
on conflict (id) do nothing;

insert into public.cms_site_settings (id) values ('main') on conflict (id) do nothing;

insert into public.cms_tournaments (id,title,season,venue,status,config) values
('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbb1','2027 1분기 상주연합대회','2027-1','진우볼링장','draft',
 '{"season":"2027 1분기","title":"2027 1분기 상주연합대회","date":"","venue":"진우볼링장","status":"준비중","guide":"일시·장소·계좌는 관리자 설정에서 입력","clubs":[],"periods":{"trio12":"","trio3":"","scotch":"","mixed":""}}'::jsonb)
on conflict (id) do nothing;

-- 10. 첨부파일 버킷
insert into storage.buckets (id,name,public) values ('cms-files','cms-files',true)
on conflict (id) do nothing;
