-- Alumnx AI Assistant - Migration 002: pgvector Knowledge Base chunks
-- Run this migration in your Supabase SQL editor after 001_initial_schema.sql.

create extension if not exists vector;

create table if not exists kb_chunks (
  id uuid primary key default gen_random_uuid(),
  section text not null,
  page integer,
  chunk_index integer not null,
  content text not null,
  embedding vector(768) not null,
  created_at timestamptz not null default now()
);

create index if not exists idx_kb_chunks_embedding_hnsw
  on kb_chunks using hnsw (embedding vector_cosine_ops);

create or replace function match_kb_chunks(
  query_embedding vector(768),
  match_count integer default 5,
  min_similarity float default 0.55
)
returns table (
  id uuid,
  section text,
  page integer,
  chunk_index integer,
  content text,
  similarity float
)
language sql
stable
as $$
  select
    k.id,
    k.section,
    k.page,
    k.chunk_index,
    k.content,
    1 - (k.embedding <=> query_embedding) as similarity
  from kb_chunks k
  where 1 - (k.embedding <=> query_embedding) >= min_similarity
  order by k.embedding <=> query_embedding
  limit match_count;
$$;
