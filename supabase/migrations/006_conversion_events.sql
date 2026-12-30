-- Alumnx AI Assistant - Migration 006: Outcome conversion events (job clicks, program interest)

create table if not exists conversion_events (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references conversations(id) on delete cascade,
  event_type text not null check (event_type in ('job_click', 'program_interest')),
  metadata jsonb not null default '{}'::jsonb,
  is_seeded boolean not null default false,
  created_at timestamptz not null default now()
);

create index if not exists idx_conversion_events_type on conversion_events (event_type, created_at desc);
