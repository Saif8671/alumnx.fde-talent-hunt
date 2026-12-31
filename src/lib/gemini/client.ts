import { GoogleGenAI } from '@google/genai';
import {
  FALLBACK_GENERATION_MODEL,
  GENERATION_MODEL,
  calculateCostUsd,
} from '@/lib/config/pricing';
import {
  buildChunkedKbSystemPrompt,
  MISSING_KB_RESPONSE,
} from '@/lib/kb/loader';

const FDE_PROXY_BASE_URL = 'https://fde-talent-hunt-geminikeys.onrender.com';

let cachedAi: GoogleGenAI | null = null;
let cachedFallbackAi: GoogleGenAI | null = null;
let resolvedGenerationModel: string | null = null;

function createGeminiClient(apiKey: string, explicitBaseUrl?: string): GoogleGenAI {
  const baseUrl =
    explicitBaseUrl?.trim() ||
    (apiKey.startsWith('sk-') ? FDE_PROXY_BASE_URL : undefined);
  return baseUrl
    ? new GoogleGenAI({ apiKey, httpOptions: { baseUrl } })
    : new GoogleGenAI({ apiKey });
}

export function getGeminiClient(): GoogleGenAI {
  if (cachedAi) return cachedAi;

  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new Error(
      'AI service is not configured. Please set GEMINI_API_KEY.'
    );
  }

  cachedAi = createGeminiClient(apiKey, process.env.GEMINI_BASE_URL);
  return cachedAi;
}

export function getFallbackGeminiClient(): GoogleGenAI | null {
  if (cachedFallbackAi) return cachedFallbackAi;

  const fallbackKey = process.env.GEMINI_FALLBACK_API_KEY?.trim();
  if (!fallbackKey) return null;

  cachedFallbackAi = createGeminiClient(
    fallbackKey,
    process.env.GEMINI_FALLBACK_BASE_URL
  );
  return cachedFallbackAi;
}

function shouldFallbackToSecondaryKey(err: unknown): boolean {
  const msg = (err instanceof Error ? err.message : String(err)).toLowerCase();
  return (
    isRateLimitOrQuotaError(err) ||
    msg.includes('401') ||
    msg.includes('403') ||
    msg.includes('500') ||
    msg.includes('502') ||
    msg.includes('503') ||
    msg.includes('api key not valid') ||
    msg.includes('unauthenticated') ||
    msg.includes('budget') ||
    msg.includes('unsupported') ||
    msg.includes('fetch failed')
  );
}

async function resolveFlashLiteModel(ai: GoogleGenAI): Promise<string> {
  if (resolvedGenerationModel) return resolvedGenerationModel;
  try {
    const pager = await ai.models.list();
    const names: string[] = [];
    for await (const m of pager) {
      if (m.name) names.push(m.name.replace(/^models\//, ''));
    }
    if (names.includes(GENERATION_MODEL)) {
      resolvedGenerationModel = GENERATION_MODEL;
    } else {
      const flashLite = names.find((n) => n.includes('flash-lite'));
      resolvedGenerationModel = flashLite ?? FALLBACK_GENERATION_MODEL;
      console.info(
        `[Gemini] ${GENERATION_MODEL} not listed; selected ${resolvedGenerationModel}`
      );
    }
  } catch {
    resolvedGenerationModel = FALLBACK_GENERATION_MODEL;
  }
  return resolvedGenerationModel;
}

async function runGenerateWithModelFallback(
  ai: GoogleGenAI,
  params: {
    contents: Parameters<GoogleGenAI['models']['generateContent']>[0]['contents'];
    systemInstruction?: string;
    responseMimeType?: string;
    temperature?: number;
  }
) {
  const primaryModel = resolvedGenerationModel ?? GENERATION_MODEL;
  const startedAt = Date.now();

  try {
    const response = await ai.models.generateContent({
      model: primaryModel,
      contents: params.contents,
      config: {
        systemInstruction: params.systemInstruction,
        responseMimeType: params.responseMimeType,
        temperature: params.temperature ?? 0.2,
      },
    });
    return {
      response,
      model: primaryModel,
      latencyMs: Date.now() - startedAt,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (
      msg.includes('404') ||
      msg.toLowerCase().includes('not found') ||
      msg.toLowerCase().includes('not supported')
    ) {
      const fallbackModel = await resolveFlashLiteModel(ai);
      console.warn(
        `[Gemini] Fallback model used: ${fallbackModel} (primary ${primaryModel} failed: ${msg.slice(0, 120)})`
      );
      const retryStart = Date.now();
      const response = await ai.models.generateContent({
        model: fallbackModel,
        contents: params.contents,
        config: {
          systemInstruction: params.systemInstruction,
          responseMimeType: params.responseMimeType,
          temperature: params.temperature ?? 0.2,
        },
      });
      return {
        response,
        model: fallbackModel,
        latencyMs: Date.now() - retryStart,
      };
    }
    throw err;
  }
}

export async function generateContentWithFallback(params: {
  contents: Parameters<GoogleGenAI['models']['generateContent']>[0]['contents'];
  systemInstruction?: string;
  responseMimeType?: string;
  temperature?: number;
}) {
  const ai = getGeminiClient();
  try {
    return await runGenerateWithModelFallback(ai, params);
  } catch (err) {
    const fallbackAi = getFallbackGeminiClient();
    if (fallbackAi && shouldFallbackToSecondaryKey(err)) {
      console.warn('[Gemini] Primary key failed; retrying with GEMINI_FALLBACK_API_KEY');
      return await runGenerateWithModelFallback(fallbackAi, params);
    }
    throw err;
  }
}

export async function embedContentWithFallback(
  params: Parameters<GoogleGenAI['models']['embedContent']>[0]
) {
  const ai = getGeminiClient();
  try {
    return await ai.models.embedContent(params);
  } catch (err) {
    const fallbackAi = getFallbackGeminiClient();
    if (fallbackAi && shouldFallbackToSecondaryKey(err)) {
      console.warn('[Gemini] Primary embedding key failed; retrying with GEMINI_FALLBACK_API_KEY');
      return await fallbackAi.models.embedContent(params);
    }
    throw err;
  }
}

export function isRateLimitOrQuotaError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return (
    msg.includes('429') ||
    msg.includes('RESOURCE_EXHAUSTED') ||
    msg.toLowerCase().includes('quota') ||
    msg.toLowerCase().includes('rate limit')
  );
}

export interface ChatHistoryItem {
  role: 'user' | 'assistant';
  content: string;
}

export interface ModelCallMetrics {
  model: string;
  inputTokens: number;
  outputTokens: number;
  costUsd: number;
  latencyMs: number;
  estimated?: boolean;
}

export interface ChatReplyResult {
  text: string;
  metrics: ModelCallMetrics;
}

export async function generateKbChatReply(
  history: ChatHistoryItem[],
  userMessage: string,
  passages: string[]
): Promise<ChatReplyResult> {
  const contents = [
    ...history.map((m) => ({
      role: m.role === 'assistant' ? ('model' as const) : ('user' as const),
      parts: [{ text: m.content }],
    })),
    {
      role: 'user' as const,
      parts: [{ text: userMessage }],
    },
  ];

  const { response, model, latencyMs } = await generateContentWithFallback({
    contents,
    systemInstruction: buildChunkedKbSystemPrompt(passages),
    temperature: 0.2,
  });

  const inputTokens = response.usageMetadata?.promptTokenCount ?? 0;
  const outputTokens = response.usageMetadata?.candidatesTokenCount ?? 0;
  const text = response.text?.trim() || MISSING_KB_RESPONSE;

  return {
    text,
    metrics: {
      model,
      inputTokens,
      outputTokens,
      costUsd: calculateCostUsd(model, inputTokens, outputTokens),
      latencyMs,
    },
  };
}

export const QUESTION_CATEGORIES = [
  'Programs and Courses',
  'Job Opportunities',
  'Admission and Cohorts',
  'Career Guidance',
  'Talent Hunt',
  'Others',
] as const;

export type QuestionCategory = (typeof QUESTION_CATEGORIES)[number];

export interface ClassificationResult {
  category: QuestionCategory;
  answeredFromKb: boolean;
  metrics: ModelCallMetrics;
}

export async function classifyQuestion(
  question: string,
  answer: string
): Promise<ClassificationResult> {
  const prompt = [
    'Classify the user question into exactly one category and determine whether the assistant answered it from the Knowledge Base.',
    `Allowed categories: ${QUESTION_CATEGORIES.join(', ')}.`,
    'If the assistant said it could not find the answer in the Alumnx Knowledge Base or declined to answer due to missing info, set answered_from_kb to false.',
    'Return valid JSON with keys: "category" (string) and "answered_from_kb" (boolean).',
    '',
    `User question: ${question}`,
    `Assistant answer: ${answer}`,
  ].join('\n');

  const { response, model, latencyMs } = await generateContentWithFallback({
    contents: prompt,
    responseMimeType: 'application/json',
    temperature: 0,
  });

  const inputTokens = response.usageMetadata?.promptTokenCount ?? 0;
  const outputTokens = response.usageMetadata?.candidatesTokenCount ?? 0;

  let category: QuestionCategory = 'Others';
  let answeredFromKb = !answer
    .toLowerCase()
    .includes('could not find that in the alumnx knowledge base');

  try {
    const parsed = JSON.parse(response.text ?? '{}') as {
      category?: string;
      answered_from_kb?: boolean;
    };
    if (
      parsed.category &&
      (QUESTION_CATEGORIES as readonly string[]).includes(parsed.category)
    ) {
      category = parsed.category as QuestionCategory;
    }
    if (typeof parsed.answered_from_kb === 'boolean') {
      answeredFromKb = answeredFromKb && parsed.answered_from_kb;
    }
  } catch {
    // Keep safe defaults
  }

  return {
    category,
    answeredFromKb,
    metrics: {
      model,
      inputTokens,
      outputTokens,
      costUsd: calculateCostUsd(model, inputTokens, outputTokens),
      latencyMs,
    },
  };
}
