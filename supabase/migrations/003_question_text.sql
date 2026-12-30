-- Alumnx AI Assistant - Migration 003: Store sanitized question_text on question_logs

alter table question_logs
  add column if not exists question_text text;
