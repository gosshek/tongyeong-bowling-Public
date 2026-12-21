-- 통영시볼링협회 통합 대회 데이터 (03)
-- 원칙: 기존 profiles/roster_data/score_entries/notices/guestbook/audit_logs 삭제·초기화·구조변경 없음.
-- 새 표만 추가한다. 여러 번 실행해도 안전하다.
-- 핵심: 참가자는 cms_players.id(고유 ID) 하나로 연결한다. 이름/순위/행번호는 연결 기준이 아니다.

create extension if not exists pgcrypto;

-- 클럽 (SQL 02의 cms_clubs와 같은 정의; 02를 안 돌렸어도 여기서 생긴다)
create table if not exists public.cms_clubs (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  sort_order int not null default 0,
  is_visible boolean not null default true,
  created_at timestamptz not null default now()
);
insert into public.cms_clubs (name, sort_order) values
('임팩트',1),('온누리',2),('유니크',3),('예스',4),('핀플로우',5),('나포리',6),
('브루클린',7),('조이',8),('허리케인',9),('볼매',10),('피닉스',11)
on conflict (name) do nothing;

-- 영구 선수/회원 정보. 대회 참가 정보와 분리한다.
create table if not exists public.cms_players (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid references public.profiles(id) on delete set null,
  name text not null,
  club_id uuid references public.cms_clubs(id) on delete set null,
  avg_score int,
  default_handicap int not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists cms_players_name_idx on public.cms_players (name);
create index if not exists cms_players_club_idx on public.cms_players (club_id);

-- 대회 참가 엔트리. 화면 이름/클럽/핸디는 여기서 정하되, 비워두면 영구 선수 값을 따른다.
-- display_name/club_id가 있으면 "이번 대회만" 다르게 표시되고 영구 정보는 안 바뀐다.
create table if not exists public.cms_tournament_entries (
  id uuid primary key default gen_random_uuid(),
  tournament_id uuid not null references public.cms_tournaments(id) on delete cascade,
  player_id uuid not null references public.cms_players(id) on delete restrict,
  event_key text not null default 'trio12', -- trio12|trio3|scotch|mixed|custom
  group_no int not null default 1,
  team_key text not null,                  -- 팀 고유 키(생성 시 고정, 이름 아님)
  slot int not null default 1,             -- 팀 안 자리
  display_name text,                       -- 이번 대회 표시 이름(선택)
  club_id uuid references public.cms_clubs(id) on delete set null, -- 이번 대회 클럽(선택)
  handicap int not null default 0,         -- 이번 대회 핸디(게임당, 마이너스는 마지막 게임 1회)
  status text not null default 'confirmed',-- applied|confirmed|cancelled
  sort_order int not null default 0,       -- 점수 입력 순서 고정용(순위와 무관)
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tournament_id, event_key, player_id)
);
create index if not exists cms_entries_tourn_idx on public.cms_tournament_entries (tournament_id, event_key, group_no, sort_order);
create index if not exists cms_entries_team_idx on public.cms_tournament_entries (tournament_id, team_key);

-- 게임별 레인 배정. 점수와 분리돼 있어 레인을 바꿔도 점수는 안 움직인다.
create table if not exists public.cms_lane_assignments (
  id uuid primary key default gen_random_uuid(),
  tournament_id uuid not null references public.cms_tournaments(id) on delete cascade,
  event_key text not null default 'trio12',
  game_no int not null default 1,
  team_key text not null,
  lane_no int not null,
  created_at timestamptz not null default now(),
  unique (tournament_id, event_key, game_no, team_key)
);

-- 점수: 엔트리 ID + 게임 번호가 기준. 이름 복사본을 저장하지 않는다.
create table if not exists public.cms_scores (
  id uuid primary key default gen_random_uuid(),
  entry_id uuid not null references public.cms_tournament_entries(id) on delete cascade,
  game_no int not null,
  raw_score int,
  parts jsonb, -- 혼성 ①+② 같은 칸별 값(선택)
  updated_by uuid,
  updated_at timestamptz not null default now(),
  unique (entry_id, game_no)
);
create index if not exists cms_scores_entry_idx on public.cms_scores (entry_id);

-- 대회 설정은 cms_tournaments.config(jsonb) 하나를 모든 화면이 읽는다.
-- 예: {"games":{"trio12":2,"trio3":3,"scotch":3,"mixed":2},
--      "clubMinus":{"예스":{"value":-30,"events":["trio12","trio3"]}},
--      "tieRule":"handicap","boardPublic":true,"lanes":24}

alter table public.cms_clubs enable row level security;
alter table public.cms_players enable row level security;
alter table public.cms_tournament_entries enable row level security;
alter table public.cms_lane_assignments enable row level security;
alter table public.cms_scores enable row level security;

drop policy if exists "cms_clubs_read" on public.cms_clubs;
create policy "cms_clubs_read" on public.cms_clubs for select using (true);
drop policy if exists "cms_clubs_write" on public.cms_clubs;
create policy "cms_clubs_write" on public.cms_clubs for all
  using (public.cms_has_perm('member_manage') or public.cms_has_perm('tournament_manage'))
  with check (public.cms_has_perm('member_manage') or public.cms_has_perm('tournament_manage'));

drop policy if exists "cms_players_read" on public.cms_players;
create policy "cms_players_read" on public.cms_players for select using (true);
drop policy if exists "cms_players_write" on public.cms_players;
create policy "cms_players_write" on public.cms_players for all
  using (public.cms_has_perm('roster_manage') or public.cms_has_perm('member_manage'))
  with check (public.cms_has_perm('roster_manage') or public.cms_has_perm('member_manage'));

drop policy if exists "cms_entries_read" on public.cms_tournament_entries;
create policy "cms_entries_read" on public.cms_tournament_entries for select using (true);
drop policy if exists "cms_entries_write" on public.cms_tournament_entries;
create policy "cms_entries_write" on public.cms_tournament_entries for all
  using (public.cms_has_perm('roster_manage') or public.cms_has_perm('tournament_manage'))
  with check (public.cms_has_perm('roster_manage') or public.cms_has_perm('tournament_manage'));

drop policy if exists "cms_lanes_read" on public.cms_lane_assignments;
create policy "cms_lanes_read" on public.cms_lane_assignments for select using (true);
drop policy if exists "cms_lanes_write" on public.cms_lane_assignments;
create policy "cms_lanes_write" on public.cms_lane_assignments for all
  using (public.cms_has_perm('tournament_manage') or public.cms_has_perm('score_input'))
  with check (public.cms_has_perm('tournament_manage') or public.cms_has_perm('score_input'));

drop policy if exists "cms_scores_read" on public.cms_scores;
create policy "cms_scores_read" on public.cms_scores for select using (true);
drop policy if exists "cms_scores_write" on public.cms_scores;
create policy "cms_scores_write" on public.cms_scores for all
  using (public.cms_has_perm('score_input') or public.cms_has_perm('tournament_manage'))
  with check (public.cms_has_perm('score_input') or public.cms_has_perm('tournament_manage'));
