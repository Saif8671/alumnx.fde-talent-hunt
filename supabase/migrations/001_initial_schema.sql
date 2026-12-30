-- Alumnx AI Assistant - Initial Schema
-- Run this migration in your Supabase SQL editor or via psql.

create extension if not exists "pgcrypto";

create table if not exists conversations (
  id uuid primary key default gen_random_uuid(),
  device_id text not null,
  title text not null default 'New chat',
  is_seeded boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_conversations_device_id on conversations (device_id, updated_at desc);

create table if not exists messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references conversations(id) on delete cascade,
  role text not null check (role in ('user', 'assistant')),
  content text not null,
  kind text not null default 'text' check (kind in ('text', 'resume', 'jobs')),
  metadata jsonb not null default '{}'::jsonb,
  is_seeded boolean not null default false,
  created_at timestamptz not null default now()
);

create index if not exists idx_messages_conversation_id on messages (conversation_id, created_at asc);

create table if not exists usage_events (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references conversations(id) on delete cascade,
  message_id uuid references messages(id) on delete set null,
  stage text not null,
  model text not null,
  input_tokens integer not null default 0,
  output_tokens integer not null default 0,
  cost_usd numeric(12, 8) not null default 0,
  latency_ms integer not null default 0,
  is_seeded boolean not null default false,
  created_at timestamptz not null default now()
);

create index if not exists idx_usage_events_conversation_id on usage_events (conversation_id, created_at asc);
create index if not exists idx_usage_events_created_at on usage_events (created_at desc);

create table if not exists feedback (
  id uuid primary key default gen_random_uuid(),
  message_id uuid not null unique references messages(id) on delete cascade,
  conversation_id uuid not null references conversations(id) on delete cascade,
  rating text not null check (rating in ('happy', 'neutral', 'not_happy')),
  is_seeded boolean not null default false,
  created_at timestamptz not null default now()
);

create index if not exists idx_feedback_conversation_id on feedback (conversation_id, created_at desc);

create table if not exists sentiment_evals (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references conversations(id) on delete cascade,
  sentiment text not null check (sentiment in ('happy', 'neutral', 'not_happy')),
  confidence numeric(4, 3) not null check (confidence >= 0 and confidence <= 1),
  is_seeded boolean not null default false,
  created_at timestamptz not null default now()
);

create index if not exists idx_sentiment_evals_conversation_id on sentiment_evals (conversation_id, created_at desc);

create table if not exists question_logs (
  id uuid primary key default gen_random_uuid(),
  message_id uuid not null references messages(id) on delete cascade,
  conversation_id uuid not null references conversations(id) on delete cascade,
  category text not null check (
    category in (
      'Programs and Courses',
      'Job Opportunities',
      'Admission and Cohorts',
      'Career Guidance',
      'Talent Hunt',
      'Others'
    )
  ),
  answered_from_kb boolean not null default false,
  is_seeded boolean not null default false,
  created_at timestamptz not null default now()
);

create index if not exists idx_question_logs_created_at on question_logs (created_at desc);
create index if not exists idx_question_logs_answered_from_kb on question_logs (answered_from_kb);

create table if not exists resume_profiles (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references conversations(id) on delete cascade,
  skills jsonb not null default '[]'::jsonb,
  self_reported_skills jsonb not null default '[]'::jsonb,
  summary text not null default '',
  is_seeded boolean not null default false,
  created_at timestamptz not null default now()
);

create index if not exists idx_resume_profiles_conversation_id on resume_profiles (conversation_id, created_at desc);
