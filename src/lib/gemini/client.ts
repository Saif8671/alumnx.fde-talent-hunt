import { GoogleGenAI } from '@google/genai';
import {
  CHAT_MODEL,
  CLASSIFIER_MODEL,
  calculateCostUsd,
} from '@/lib/config/pricing';
import {
  buildKnowledgeBaseSystemPrompt,
  MISSING_KB_RESPONSE,
} from '@/lib/kb/loader';

let cachedAi: GoogleGenAI | null = null;

export function getGeminiClient(): GoogleGenAI {
  if (cachedAi) return cachedAi;

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error(
      'AI service is not configured. Please set GEMINI_API_KEY.'
    );
  }

  cachedAi = new GoogleGenAI({ apiKey });
  return cachedAi;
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
}

export interface ChatReplyResult {
  text: string;
  metrics: ModelCallMetrics;
}

export async function generateKbChatReply(
  history: ChatHistoryItem[],
  userMessage: string,
  kbText: string
): Promise<ChatReplyResult> {
  const ai = getGeminiClient();
  const startedAt = Date.now();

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

  const response = await ai.models.generateContent({
    model: CHAT_MODEL,
    contents,
    config: {
      systemInstruction: buildKnowledgeBaseSystemPrompt(kbText),
      temperature: 0.2,
    },
  });

  const latencyMs = Date.now() - startedAt;
  const inputTokens = response.usageMetadata?.promptTokenCount ?? 0;
  const outputTokens = response.usageMetadata?.candidatesTokenCount ?? 0;
  const text =
    response.text?.trim() || MISSING_KB_RESPONSE;

  return {
    text,
    metrics: {
      model: CHAT_MODEL,
      inputTokens,
      outputTokens,
      costUsd: calculateCostUsd(CHAT_MODEL, inputTokens, outputTokens),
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
  const ai = getGeminiClient();
  const startedAt = Date.now();

  const prompt = [
    'Classify the user question into exactly one category and determine whether the assistant answered it from the Knowledge Base.',
    `Allowed categories: ${QUESTION_CATEGORIES.join(', ')}.`,
    'If the assistant said it could not find the answer in the Alumnx Knowledge Base or declined to answer due to missing info, set answered_from_kb to false.',
    'Return valid JSON with keys: "category" (string) and "answered_from_kb" (boolean).',
    '',
    `User question: ${question}`,
    `Assistant answer: ${answer}`,
  ].join('\n');

  const response = await ai.models.generateContent({
    model: CLASSIFIER_MODEL,
    contents: prompt,
    config: {
      responseMimeType: 'application/json',
      temperature: 0,
    },
  });

  const latencyMs = Date.now() - startedAt;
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
      model: CLASSIFIER_MODEL,
      inputTokens,
      outputTokens,
      costUsd: calculateCostUsd(CLASSIFIER_MODEL, inputTokens, outputTokens),
      latencyMs,
    },
  };
}
