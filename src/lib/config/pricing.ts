export interface ModelPricing {
  inputPerMillionUsd: number;
  outputPerMillionUsd: number;
}

/**
 * Single source of truth for all pinned model names, retrieval thresholds, and pricing.
 * Pinned models verified live against Gemini API on 2026-12-30:
 * - GENERATION_MODEL: gemini-3.1-flash-lite (primary for all generation/classification/sentiment)
 * - FALLBACK_GENERATION_MODEL: gemini-3.5-flash-lite (used only if primary returns 404)
 * - EMBEDDING_MODEL: gemini-embedding-001 (768-d Matryoshka output for pgvector HNSW)
 */
export const GENERATION_MODEL = 'gemini-3.1-flash-lite';
export const FALLBACK_GENERATION_MODEL = 'gemini-3.5-flash-lite';
export const EMBEDDING_MODEL = 'gemini-embedding-001';
export const EMBEDDING_DIMENSIONS = 768;

export const KB_TOP_K = 5;
// Observed in TESTS.md: out-of-KB queries scored 0.4762-0.5401; in-KB queries scored 0.6198-0.7805.
export const KB_SIMILARITY_THRESHOLD = 0.55;
// Scores in [0.45, 0.55) trigger a graceful near-miss fallback instead of a hard refusal.
export const KB_NEAR_MISS_THRESHOLD = 0.45;

export const CHAT_MODEL = GENERATION_MODEL;
export const CLASSIFIER_MODEL = GENERATION_MODEL;
export const RESUME_MODEL = GENERATION_MODEL;
export const SENTIMENT_MODEL = GENERATION_MODEL;

/**
 * Approximate INR per 1 USD exchange rate.
 * Configurable via USD_TO_INR_RATE env var; defaults to 85.
 */
export function getUsdToInrRate(): number {
  const raw = Number(process.env.USD_TO_INR_RATE);
  return Number.isFinite(raw) && raw > 0 ? raw : 85;
}

export const USD_TO_INR_RATE = getUsdToInrRate();

/**
 * Customer Gemini credit budget in INR (Rs 50 initial, Rs 50 post-evaluation).
 */
export const DEFAULT_CREDIT_INR = 50;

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

export function usdToInr(costUsd: number): number {
  return Math.max(0, costUsd) * getUsdToInrRate();
}

export function formatInr(costUsd: number): string {
  const inr = usdToInr(costUsd);
  if (inr <= 0) return 'Rs 0.00';
  if (inr < 0.01) return `Rs ${inr.toFixed(4)}`;
  return `Rs ${inr.toFixed(2)}`;
}

export function formatUsdSmall(costUsd: number): string {
  if (costUsd <= 0) return '$0.0000';
  if (costUsd < 0.001) return `$${costUsd.toFixed(6)}`;
  if (costUsd < 0.01) return `$${costUsd.toFixed(5)}`;
  return `$${costUsd.toFixed(4)}`;
}

export function formatCostInrUsd(costUsd: number): string {
  return `${formatInr(costUsd)} (${formatUsdSmall(costUsd)})`;
}
