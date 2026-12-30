import { getGeminiClient, type ModelCallMetrics } from '@/lib/gemini/client';
import { SENTIMENT_MODEL, calculateCostUsd } from '@/lib/config/pricing';

export type SentimentLabel = 'happy' | 'neutral' | 'not_happy';

export interface SentimentEvalResult {
  sentiment: SentimentLabel;
  confidence: number;
  metrics: ModelCallMetrics;
}

export async function evaluateConversationSentiment(
  messages: Array<{ role: string; content: string }>
): Promise<SentimentEvalResult> {
  const ai = getGeminiClient();
  const startedAt = Date.now();

  const transcript = messages
    .slice(-12)
    .map((m) => `${m.role.toUpperCase()}: ${m.content.slice(0, 400)}`)
    .join('\n');

  const prompt = [
    'Evaluate the overall user satisfaction/sentiment in this support conversation.',
    'Return valid JSON with:',
    '- "sentiment": one of "happy", "neutral", "not_happy"',
    '- "confidence": number between 0.0 and 1.0',
    '',
    transcript,
  ].join('\n');

  const response = await ai.models.generateContent({
    model: SENTIMENT_MODEL,
    contents: prompt,
    config: {
      responseMimeType: 'application/json',
      temperature: 0,
    },
  });

  const latencyMs = Date.now() - startedAt;
  const inputTokens = response.usageMetadata?.promptTokenCount ?? 0;
  const outputTokens = response.usageMetadata?.candidatesTokenCount ?? 0;

  let sentiment: SentimentLabel = 'neutral';
  let confidence = 0.7;

  try {
    const parsed = JSON.parse(response.text ?? '{}') as {
      sentiment?: string;
      confidence?: number;
    };
    if (
      parsed.sentiment === 'happy' ||
      parsed.sentiment === 'neutral' ||
      parsed.sentiment === 'not_happy'
    ) {
      sentiment = parsed.sentiment;
    }
    if (
      typeof parsed.confidence === 'number' &&
      Number.isFinite(parsed.confidence)
    ) {
      confidence = Math.max(0, Math.min(1, Number(parsed.confidence.toFixed(3))));
    }
  } catch {
    // Keep defaults
  }

  return {
    sentiment,
    confidence,
    metrics: {
      model: SENTIMENT_MODEL,
      inputTokens,
      outputTokens,
      costUsd: calculateCostUsd(SENTIMENT_MODEL, inputTokens, outputTokens),
      latencyMs,
    },
  };
}
