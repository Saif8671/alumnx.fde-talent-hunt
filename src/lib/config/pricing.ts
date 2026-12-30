export interface ModelPricing {
  inputPerMillionUsd: number;
  outputPerMillionUsd: number;
}

/**
 * Single source of truth for all model names, retrieval thresholds, and pricing.
 */
export const GENERATION_MODEL = 'gemini-3.1-flash-lite';
export const FALLBACK_GENERATION_MODEL = 'gemini-3.5-flash-lite';
export const EMBEDDING_MODEL = 'gemini-embedding-001';
export const EMBEDDING_DIMENSIONS = 768;

export const KB_TOP_K = 5;
export const KB_SIMILARITY_THRESHOLD = 0.55;

export const CHAT_MODEL = GENERATION_MODEL;
export const CLASSIFIER_MODEL = GENERATION_MODEL;
export const RESUME_MODEL = GENERATION_MODEL;
export const SENTIMENT_MODEL = GENERATION_MODEL;

/**
 * Pricing per 1,000,000 tokens in USD.
 * Update this single table when model pricing changes.
 */
export const MODEL_PRICING: Record<string, ModelPricing> = {
  'gemini-3.1-flash-lite': {
    inputPerMillionUsd: 0.10,
    outputPerMillionUsd: 0.40,
  },
  'gemini-3.5-flash-lite': {
    inputPerMillionUsd: 0.10,
    outputPerMillionUsd: 0.40,
  },
  'gemini-2.5-flash': {
    inputPerMillionUsd: 0.30,
    outputPerMillionUsd: 2.50,
  },
  'gemini-embedding-001': {
    inputPerMillionUsd: 0.15,
    outputPerMillionUsd: 0,
  },
};

export function calculateCostUsd(
  model: string,
  inputTokens: number,
  outputTokens: number
): number {
  const pricing =
    MODEL_PRICING[model] ?? MODEL_PRICING[FALLBACK_GENERATION_MODEL];
  const inputCost =
    (Math.max(0, inputTokens) / 1_000_000) * pricing.inputPerMillionUsd;
  const outputCost =
    (Math.max(0, outputTokens) / 1_000_000) * pricing.outputPerMillionUsd;
  return Number((inputCost + outputCost).toFixed(8));
}
