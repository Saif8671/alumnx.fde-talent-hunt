-- Alumnx AI Assistant - Migration 005: Mark estimated token counts on usage_events

alter table usage_events
  add column if not exists estimated boolean not null default false;
