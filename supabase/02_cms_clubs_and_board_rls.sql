-- 통영시볼링협회 CMS 보강 02: 클럽 관리 + 게시판별 권한 서버 검증
-- 전제: 01_cms_schema.sql 적용 완료. 기존 profiles/roster_data/score_entries 등 운영 테이블은 건드리지 않음.
-- 여러 번 실행해도 안전(idempotent).

-- 1. 클럽 목록 (기존 회원·명단의 클럽명 문자열은 그대로 보존)
create table if not exists public.cms_clubs (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  sort_order int not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
insert into public.cms_clubs (name, sort_order) values
('임팩트',1),('온누리',2),('유니크',3),('예스',4),('핀플로우',5),('나포리',6),
('브루클린',7),('조이',8),('허리케인',9),('볼매',10),('피닉스',11)
on conflict (name) do nothing;
alter table public.cms_clubs enable row level security;
drop policy if exists "cms_clubs_read" on public.cms_clubs;
create policy "cms_clubs_read" on public.cms_clubs for select using (true);
drop policy if exists "cms_clubs_write" on public.cms_clubs;
create policy "cms_clubs_write" on public.cms_clubs for all
  using (public.cms_has_perm('member_manage') or public.cms_has_perm('site_edit'))
  with check (public.cms_has_perm('member_manage') or public.cms_has_perm('site_edit'));

-- 2. 현재 사용자 등급 키 (비로그인=guest, 기존 profiles.role 자동 매핑)
create or replace function public.cms_role_key()
returns text language sql stable security definer as $$
  select coalesce(
    (select up.cms_role from public.cms_user_permissions up where up.user_id = auth.uid()),
    (select case p.role when 'admin' then 'super_admin' when 'officer' then 'assoc_officer'
             when 'captain' then 'captain' else 'member' end
       from public.profiles p where p.id = auth.uid()),
    'guest');
$$;

-- 3. 게시판별 읽기/쓰기 판정 (화면과 같은 규칙을 서버에서도 강제)
create or replace function public.cms_can_read_board(p_board uuid)
returns boolean language sql stable security definer as $$
  select exists (
    select 1 from public.cms_boards b where b.id = p_board and (
      public.cms_has_perm('site_edit') or public.cms_has_perm('member_manage')
      or auth.uid() = any (b.allowed_user_ids)
      or (b.is_public and (coalesce(array_length(b.read_roles,1),0) = 0
                           or public.cms_role_key() = any (b.read_roles)))
    ));
$$;
create or replace function public.cms_can_write_board(p_board uuid)
returns boolean language sql stable security definer as $$
  select exists (
    select 1 from public.cms_boards b where b.id = p_board and (
      public.cms_has_perm('site_edit')
      or (public.cms_has_perm('post_write') and (
            auth.uid() = any (b.allowed_user_ids)
            or coalesce(array_length(b.write_roles,1),0) = 0
            or public.cms_role_key() = any (b.write_roles)))
    ));
$$;

-- 게시판 목록: 읽을 수 있는 게시판만 (관리자 전체)
drop policy if exists "cms_boards_read" on public.cms_boards;
create policy "cms_boards_read" on public.cms_boards for select
  using (public.cms_can_read_board(id));
-- 글: 숨김 글은 관리자/작성자만, 나머지는 게시판 읽기 권한 필요
drop policy if exists "cms_posts_read" on public.cms_posts;
create policy "cms_posts_read" on public.cms_posts for select using (
  public.cms_can_read_board(board_id)
  and (is_hidden = false or auth.uid() = author_id
       or public.cms_has_perm('post_edit') or public.cms_has_perm('site_edit')));
drop policy if exists "cms_posts_insert" on public.cms_posts;
create policy "cms_posts_insert" on public.cms_posts for insert
  with check (auth.uid() = author_id and public.cms_can_write_board(board_id));
drop policy if exists "cms_posts_update" on public.cms_posts;
create policy "cms_posts_update" on public.cms_posts for update
  using (auth.uid() = author_id or public.cms_has_perm('post_edit') or public.cms_has_perm('site_edit'))
  with check (auth.uid() = author_id or public.cms_has_perm('post_edit') or public.cms_has_perm('site_edit'));
-- 댓글: 부모 글 게시판 읽기 권한 + 댓글 허용 게시판만 작성
drop policy if exists "cms_comments_read" on public.cms_comments;
create policy "cms_comments_read" on public.cms_comments for select using (
  exists (select 1 from public.cms_posts p where p.id = post_id
          and public.cms_can_read_board(p.board_id)
          and (p.is_hidden = false or public.cms_has_perm('post_edit') or public.cms_has_perm('site_edit'))));
drop policy if exists "cms_comments_insert" on public.cms_comments;
create policy "cms_comments_insert" on public.cms_comments for insert with check (
  auth.uid() = author_id and public.cms_has_perm('post_write')
  and exists (select 1 from public.cms_posts p join public.cms_boards b on b.id = p.board_id
              where p.id = post_id and b.allow_comment and public.cms_can_read_board(b.id)));

-- 메뉴: 숨김/회원전용/등급전용 메뉴는 서버에서도 가림 (관리자 전체)
drop policy if exists "cms_menus_read" on public.cms_menus;
create policy "cms_menus_read" on public.cms_menus for select using (
  public.cms_has_perm('site_edit')
  or (is_visible and (
        access_mode = 'public'
        or (access_mode = 'member' and auth.uid() is not null)
        or (access_mode = 'roles' and public.cms_role_key() = any (allowed_roles)))));

-- 4. 첨부파일 버킷 정책 (읽기 공개, 업로드는 글쓰기 권한, 삭제는 관리자)
insert into storage.buckets (id,name,public) values ('cms-files','cms-files',true)
on conflict (id) do nothing;
drop policy if exists "cms_files_read" on storage.objects;
create policy "cms_files_read" on storage.objects for select using (bucket_id = 'cms-files');
drop policy if exists "cms_files_insert" on storage.objects;
create policy "cms_files_insert" on storage.objects for insert
  with check (bucket_id = 'cms-files' and public.cms_has_perm('post_write'));
drop policy if exists "cms_files_delete" on storage.objects;
create policy "cms_files_delete" on storage.objects for delete
  using (bucket_id = 'cms-files' and (public.cms_has_perm('post_delete') or public.cms_has_perm('site_edit')));
