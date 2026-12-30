export interface ModelPricing {
  inputPerMillionUsd: number;
  outputPerMillionUsd: number;
}

export const CHAT_MODEL = 'gemini-2.5-flash';
export const CLASSIFIER_MODEL = 'gemini-2.5-flash-lite';
export const RESUME_MODEL = 'gemini-2.5-flash';
export const SENTIMENT_MODEL = 'gemini-2.5-flash-lite';

/**
 * Pricing per 1,000,000 tokens in USD.
 * Update this single table when model pricing changes.
 */
export const MODEL_PRICING: Record<string, ModelPricing> = {
  'gemini-2.5-flash': {
    inputPerMillionUsd: 0.30,
    outputPerMillionUsd: 2.50,
  },
  'gemini-2.5-flash-lite': {
    inputPerMillionUsd: 0.10,
    outputPerMillionUsd: 0.40,
  },
  'gemini-2.0-flash': {
    inputPerMillionUsd: 0.10,
    outputPerMillionUsd: 0.40,
  },
  'gemini-2.5-pro': {
    inputPerMillionUsd: 1.25,
    outputPerMillionUsd: 10.00,
  },
};

export function calculateCostUsd(
  model: string,
  inputTokens: number,
  outputTokens: number
): number {
  const pricing = MODEL_PRICING[model] ?? MODEL_PRICING[CHAT_MODEL];
  const inputCost = (Math.max(0, inputTokens) / 1_000_000) * pricing.inputPerMillionUsd;
  const outputCost = (Math.max(0, outputTokens) / 1_000_000) * pricing.outputPerMillionUsd;
  return Number((inputCost + outputCost).toFixed(8));
}
