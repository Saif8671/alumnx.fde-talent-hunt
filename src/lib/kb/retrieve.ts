import { getSupabaseAdmin } from '@/lib/supabase/server';
import {
  EMBEDDING_DIMENSIONS,
  EMBEDDING_MODEL,
  KB_NEAR_MISS_THRESHOLD,
  KB_SIMILARITY_THRESHOLD,
  KB_TOP_K,
  calculateCostUsd,
} from '@/lib/config/pricing';
import {
  generateContentWithFallback,
  getGeminiClient,
  type ChatHistoryItem,
  type ModelCallMetrics,
} from '@/lib/gemini/client';

export interface RetrievedChunk {
  id: string;
  section: string;
  page: number | null;
  chunk_index: number;
  content: string;
  similarity: number;
}

export function isShortFollowUp(
  message: string,
  history: ChatHistoryItem[]
): boolean {
  if (history.length === 0) return false;
  const trimmed = message.trim();
  if (
    /\b(it|its|that|this|they|them|those|their|he|she|his|her|there)\b/i.test(
      trimmed
    ) ||
    /^(and|what about|how about)\b/i.test(trimmed)
  ) {
    return true;
  }
  if (
    trimmed.length <= 28 &&
    !/\b(alumnx|fde|accelerator|talent\s*hunt)\b/i.test(trimmed)
  ) {
    return true;
  }
  return false;
}

export async function rewriteFollowUpQuestion(
  message: string,
  history: ChatHistoryItem[]
): Promise<{ standaloneQuestion: string; metrics: ModelCallMetrics }> {
  const recent = history
    .slice(-6)
    .map((m) => `${m.role.toUpperCase()}: ${m.content.slice(0, 300)}`)
    .join('\n');

  const prompt = [
    'Rewrite the follow-up user question into a clear, standalone search question using the conversation history.',
    'Do not answer the question. Return ONLY the rewritten standalone question.',
    '',
    'Conversation history:',
    recent,
    '',
    `Follow-up question: ${message}`,
  ].join('\n');

  const { response, model, latencyMs } = await generateContentWithFallback({
    contents: prompt,
    temperature: 0,
  });

  const inputTokens = response.usageMetadata?.promptTokenCount ?? 0;
  const outputTokens = response.usageMetadata?.candidatesTokenCount ?? 0;
  const standaloneQuestion = response.text?.trim() || message;

  return {
    standaloneQuestion,
    metrics: {
      model,
      inputTokens,
      outputTokens,
      costUsd: calculateCostUsd(model, inputTokens, outputTokens),
      latencyMs,
    },
  };
}

export async function embedText(text: string): Promise<{
  embedding: number[];
  metrics: ModelCallMetrics;
}> {
  const ai = getGeminiClient();
  const startedAt = Date.now();

  const res = await ai.models.embedContent({
    model: EMBEDDING_MODEL,
    contents: text,
    config: { outputDimensionality: EMBEDDING_DIMENSIONS },
  });

  const latencyMs = Date.now() - startedAt;
  const embedding = res.embeddings?.[0]?.values ?? [];
  const apiTokenCount =
    (res as { usageMetadata?: { promptTokenCount?: number; totalTokenCount?: number } })
      .usageMetadata?.promptTokenCount ??
    (res as { usageMetadata?: { promptTokenCount?: number; totalTokenCount?: number } })
      .usageMetadata?.totalTokenCount ??
    (res.embeddings?.[0] as { statistics?: { tokenCount?: number } } | undefined)
      ?.statistics?.tokenCount;

  const hasApiCount =
    typeof apiTokenCount === 'number' && Number.isFinite(apiTokenCount) && apiTokenCount > 0;
  const inputTokens = hasApiCount
    ? apiTokenCount
    : Math.max(1, Math.ceil(text.length / 4));

  return {
    embedding,
    metrics: {
      model: EMBEDDING_MODEL,
      inputTokens,
      outputTokens: 0,
      costUsd: calculateCostUsd(EMBEDDING_MODEL, inputTokens, 0),
      latencyMs,
      estimated: !hasApiCount,
    },
  };
}

export async function retrieveKbChunks(
  queryText: string,
  minSimilarity = KB_SIMILARITY_THRESHOLD,
  matchCount = KB_TOP_K
): Promise<{
  chunks: RetrievedChunk[];
  nearMissSections: string[];
  bestSimilarity: number;
  passedThreshold: boolean;
  isNearMiss: boolean;
  embedMetrics: ModelCallMetrics;
}> {
  const { embedding, metrics: embedMetrics } = await embedText(queryText);

  if (embedding.length === 0) {
    return {
      chunks: [],
      nearMissSections: [],
      bestSimilarity: 0,
      passedThreshold: false,
      isNearMiss: false,
      embedMetrics,
    };
  }

  const supabase = getSupabaseAdmin();
  const { data, error } = await supabase.rpc('match_kb_chunks', {
    query_embedding: embedding,
    match_count: matchCount,
    min_similarity: 0.0,
  });

  if (error) {
    throw error;
  }

  const allChunks = (data ?? []) as RetrievedChunk[];
  const bestSimilarity =
    allChunks.length > 0
      ? Number(Math.max(...allChunks.map((c) => Number(c.similarity ?? 0))).toFixed(4))
      : 0;

  const passedThreshold = bestSimilarity >= minSimilarity;
  const isNearMiss =
    !passedThreshold && bestSimilarity >= KB_NEAR_MISS_THRESHOLD;
  const filteredChunks = allChunks.filter(
    (c) => Number(c.similarity ?? 0) >= minSimilarity
  );
  const nearMissSections = isNearMiss
    ? Array.from(
        new Set(
          allChunks
            .filter((c) => Number(c.similarity ?? 0) >= KB_NEAR_MISS_THRESHOLD)
            .map((c) => c.section)
        )
      ).slice(0, 3)
    : [];

  return {
    chunks: passedThreshold ? filteredChunks : [],
    nearMissSections,
    bestSimilarity,
    passedThreshold,
    isNearMiss,
    embedMetrics,
  };
}

/**
 * Filter retrieved KB chunks for display: at most 3 unique section chips,
 * keeping chunks with similarity >= 0.60 or within 0.08 of the best chunk
 * (whichever gives fewer), always keeping at least the best chunk.
 */
export function selectSourceSections(chunks: RetrievedChunk[]): string[] {
  if (chunks.length === 0) return [];
  const sorted = [...chunks].sort(
    (a, b) => Number(b.similarity ?? 0) - Number(a.similarity ?? 0)
  );
  const bestSim = Number(sorted[0].similarity ?? 0);
  const aboveFloor = sorted.filter((c) => Number(c.similarity ?? 0) >= 0.6);
  const withinWindow = sorted.filter(
    (c) => Number(c.similarity ?? 0) >= bestSim - 0.08
  );

  let chosen =
    aboveFloor.length <= withinWindow.length ? aboveFloor : withinWindow;
  if (chosen.length === 0) {
    chosen = [sorted[0]];
  }

  return Array.from(new Set(chosen.map((c) => c.section))).slice(0, 3);
}
