import { NextResponse } from 'next/server';
import { getSupabaseAdmin } from '@/lib/supabase/server';
import { generateContentWithFallback } from '@/lib/gemini/client';
import { embedText } from '@/lib/kb/retrieve';
import { EMBEDDING_MODEL, GENERATION_MODEL } from '@/lib/config/pricing';
import pkg from '../../../../package.json';

interface HealthPayload {
  status: 'ok' | 'degraded';
  version: string;
  cachedAt: string;
  env: {
    GEMINI_API_KEY: boolean;
    ALUMNX_MCP_URL: boolean;
    SUPABASE_URL: boolean;
    SUPABASE_SERVICE_ROLE_KEY: boolean;
  };
  supabase: { ok: boolean; error?: string };
  kbChunksCount: number | null;
  models: {
    embedding: {
      ok: boolean;
      model: string;
      skipped?: boolean;
      reason?: string;
    };
    generation: {
      ok: boolean;
      model: string;
      skipped?: boolean;
      reason?: string;
    };
  };
}

const CACHE_TTL_MS = 30_000;
let cachedHealth: { payload: HealthPayload; expiresAt: number } | null = null;

export async function GET() {
  const now = Date.now();
  if (cachedHealth && now < cachedHealth.expiresAt) {
    return NextResponse.json(cachedHealth.payload, {
      headers: { 'X-Health-Cache': 'HIT' },
    });
  }

  const env = {
    GEMINI_API_KEY: Boolean(process.env.GEMINI_API_KEY),
    ALUMNX_MCP_URL: Boolean(process.env.ALUMNX_MCP_URL),
    SUPABASE_URL: Boolean(process.env.SUPABASE_URL),
    SUPABASE_SERVICE_ROLE_KEY: Boolean(process.env.SUPABASE_SERVICE_ROLE_KEY),
  };

  let supabaseStatus: { ok: boolean; error?: string } = { ok: false };
  let kbChunksCount: number | null = null;

  if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY) {
    supabaseStatus = {
      ok: false,
      error: 'SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY not set',
    };
  } else {
    try {
      const supabase = getSupabaseAdmin();
      const { count, error } = await supabase
        .from('kb_chunks')
        .select('id', { count: 'exact', head: true });
      if (error) {
        supabaseStatus = { ok: false, error: error.message };
      } else {
        supabaseStatus = { ok: true };
        kbChunksCount = count ?? 0;
      }
    } catch (err) {
      supabaseStatus = {
        ok: false,
        error: err instanceof Error ? err.message : 'Supabase check failed',
      };
    }
  }

  let embeddingStatus: HealthPayload['models']['embedding'];
  let generationStatus: HealthPayload['models']['generation'];

  if (!env.GEMINI_API_KEY) {
    embeddingStatus = {
      ok: false,
      model: EMBEDDING_MODEL,
      skipped: true,
      reason: 'GEMINI_API_KEY not set',
    };
    generationStatus = {
      ok: false,
      model: GENERATION_MODEL,
      skipped: true,
      reason: 'GEMINI_API_KEY not set',
    };
  } else {
    try {
      const emb = await embedText('ping');
      embeddingStatus = {
        ok: emb.embedding.length > 0,
        model: EMBEDDING_MODEL,
      };
    } catch (err) {
      embeddingStatus = {
        ok: false,
        model: EMBEDDING_MODEL,
        reason: err instanceof Error ? err.message : 'Embedding check failed',
      };
    }

    try {
      const gen = await generateContentWithFallback({
        contents: 'Reply with OK.',
        temperature: 0,
      });
      generationStatus = {
        ok: Boolean(gen.response.text),
        model: gen.model,
      };
    } catch (err) {
      generationStatus = {
        ok: false,
        model: GENERATION_MODEL,
        reason: err instanceof Error ? err.message : 'Generation check failed',
      };
    }
  }

  const allOk =
    Object.values(env).every(Boolean) &&
    supabaseStatus.ok &&
    embeddingStatus.ok &&
    generationStatus.ok;

  const payload: HealthPayload = {
    status: allOk ? 'ok' : 'degraded',
    version: pkg.version,
    cachedAt: new Date(now).toISOString(),
    env,
    supabase: supabaseStatus,
    kbChunksCount,
    models: {
      embedding: embeddingStatus,
      generation: generationStatus,
    },
  };

  cachedHealth = { payload, expiresAt: now + CACHE_TTL_MS };

  return NextResponse.json(payload, {
    headers: { 'X-Health-Cache': 'MISS' },
  });
}
