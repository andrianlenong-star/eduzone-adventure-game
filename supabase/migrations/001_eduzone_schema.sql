-- EduZone Quiz Arena — Complete PostgreSQL / Supabase Migration Schema
-- Covers authentication profiles, classrooms, question bank, quizzes, 3D maps, live rooms, attempts, and settings.

create extension if not exists "pgcrypto";

create table if not exists public.users (
  id text primary key,
  email text unique not null,
  name text not null,
  role text not null default 'teacher' check (role in ('teacher', 'admin')),
  school_name text default '',
  bio text default '',
  created_at timestamptz not null default now()
);

create table if not exists public.subjects (
  id text primary key,
  teacher_id text references public.users(id) on delete cascade,
  name text not null,
  is_default boolean not null default false
);

create table if not exists public.classrooms (
  id text primary key,
  teacher_id text not null references public.users(id) on delete cascade,
  name text not null,
  grade integer not null check (grade between 1 and 6),
  academic_year text not null,
  created_at timestamptz not null default now()
);

create table if not exists public.classroom_students (
  id text primary key,
  classroom_id text not null references public.classrooms(id) on delete cascade,
  name text not null,
  nis text default '',
  grade integer not null default 4 check (grade between 1 and 6),
  avatar_id text not null default 'av_harimau',
  total_points integer not null default 0,
  created_at timestamptz not null default now()
);

create table if not exists public.questions (
  id text primary key,
  teacher_id text not null references public.users(id) on delete cascade,
  type text not null,
  prompt_html text not null,
  passage_html text default '',
  media_url text default '',
  media_type text,
  options_json jsonb not null default '[]'::jsonb,
  correct_answer_json jsonb not null default '""'::jsonb,
  accepted_variations_json jsonb not null default '[]'::jsonb,
  numeric_tolerance double precision default 0,
  matching_pairs_json jsonb not null default '[]'::jsonb,
  ordering_items_json jsonb not null default '[]'::jsonb,
  explanation_html text default '',
  points integer not null default 100,
  duration_sec integer not null default 30,
  difficulty text not null default 'sedang',
  subject text not null,
  grade integer not null default 4,
  semester integer not null default 1,
  topic text default '',
  curriculum text not null default 'Kurikulum Merdeka',
  tags_json jsonb not null default '[]'::jsonb,
  is_favorite boolean not null default false,
  status text not null default 'verified',
  source text not null default 'manual',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.quizzes (
  id text primary key,
  teacher_id text not null references public.users(id) on delete cascade,
  title text not null,
  description text default '',
  subject text not null,
  grade integer not null default 4,
  question_ids_json jsonb not null default '[]'::jsonb,
  status text not null default 'published',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.game_maps (
  id text primary key,
  teacher_id text not null references public.users(id) on delete cascade,
  name text not null,
  description text default '',
  category text default 'Umum',
  theme text not null,
  tile_count integer not null default 28,
  track_shape text not null default 'curved',
  primary_color text not null default '#2563EB',
  accent_color text not null default '#F59E0B',
  decor_density text not null default 'normal',
  special_tiles_json jsonb not null default '[]'::jsonb,
  environment_image_url text default '',
  environment_type text default 'builtin',
  environment_settings jsonb not null default '{}'::jsonb,
  terrain_settings jsonb not null default '{}'::jsonb,
  lighting_settings jsonb not null default '{}'::jsonb,
  camera_settings jsonb not null default '{}'::jsonb,
  path_settings jsonb not null default '{}'::jsonb,
  tile_settings jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create table if not exists public.environment_images (
  id text primary key,
  teacher_id text not null references public.users(id) on delete cascade,
  name text not null,
  url text not null,
  mime_type text not null,
  size_bytes integer not null default 0,
  theme_hint text default '',
  created_at timestamptz not null default now()
);

create table if not exists public.game_rooms (
  id text primary key,
  code text unique not null,
  teacher_id text not null references public.users(id) on delete cascade,
  quiz_id text not null references public.quizzes(id),
  map_id text not null references public.game_maps(id),
  status text not null default 'lobby',
  settings_json jsonb not null default '{}'::jsonb,
  players_json jsonb not null default '[]'::jsonb,
  host_question_index integer not null default 0,
  active_turn_player_index integer not null default 0,
  started_at timestamptz,
  ended_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists public.answer_attempts (
  id text primary key,
  room_code text not null references public.game_rooms(code) on delete cascade,
  player_id text not null,
  player_name text not null,
  question_id text not null,
  question_type text not null,
  submitted_answer_json jsonb not null default '""'::jsonb,
  is_correct boolean not null default false,
  needs_manual_grading boolean not null default false,
  points_awarded integer not null default 0,
  elapsed_sec double precision not null default 0,
  idempotency_key text unique,
  created_at timestamptz not null default now()
);

create table if not exists public.user_settings (
  user_id text primary key references public.users(id) on delete cascade,
  dark_mode boolean not null default false,
  prefer_3d boolean not null default true,
  sound_enabled boolean not null default true,
  school_name text default ''
);

-- Enable Row Level Security (RLS)
alter table public.users enable row level security;
alter table public.subjects enable row level security;
alter table public.classrooms enable row level security;
alter table public.classroom_students enable row level security;
alter table public.questions enable row level security;
alter table public.quizzes enable row level security;
alter table public.game_maps enable row level security;
alter table public.game_rooms enable row level security;
alter table public.answer_attempts enable row level security;
alter table public.user_settings enable row level security;

-- Teacher-scoped RLS policies (compatible with Supabase Auth uid() = id::text)
create policy "teachers_manage_own_profile" on public.users
  for all using (auth.uid()::text = id);

create policy "teachers_manage_own_classrooms" on public.classrooms
  for all using (auth.uid()::text = teacher_id);

create policy "teachers_manage_own_questions" on public.questions
  for all using (auth.uid()::text = teacher_id or teacher_id = 'seed');

create policy "teachers_manage_own_quizzes" on public.quizzes
  for all using (auth.uid()::text = teacher_id or teacher_id = 'seed');

create policy "teachers_manage_own_maps" on public.game_maps
  for all using (auth.uid()::text = teacher_id or teacher_id = 'seed');

create policy "teachers_manage_own_rooms" on public.game_rooms
  for all using (auth.uid()::text = teacher_id or teacher_id = 'seed');

create policy "teachers_manage_own_settings" on public.user_settings
  for all using (auth.uid()::text = user_id);
