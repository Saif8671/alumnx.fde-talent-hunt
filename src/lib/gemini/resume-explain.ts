import { getGeminiClient, type ModelCallMetrics } from '@/lib/gemini/client';
import { RESUME_MODEL, calculateCostUsd } from '@/lib/config/pricing';
import type { ScoredJob } from '@/lib/jobs/scoring';
import type { ParsedResume } from '@/lib/resume/parser';

export interface JobExplainResult {
  reasonsByJobId: Record<string, string>;
  programSuggestion: string | null;
  metrics: ModelCallMetrics;
}

export async function explainJobsAndSuggestPrograms(
  jobs: ScoredJob[],
  parsed: ParsedResume,
  selfReportedSkills: string[],
  kbText: string
): Promise<JobExplainResult> {
  if (jobs.length === 0) {
    return {
      reasonsByJobId: {},
      programSuggestion: null,
      metrics: {
        model: RESUME_MODEL,
        inputTokens: 0,
        outputTokens: 0,
        costUsd: 0,
        latencyMs: 0,
      },
    };
  }

  const ai = getGeminiClient();
  const startedAt = Date.now();

  const allMissing = Array.from(
    new Set(jobs.flatMap((j) => j.missingSkills))
  ).slice(0, 12);

  const prompt = [
    'You are helping a candidate understand their top job matches.',
    'Task 1: For each job below, write ONE concise sentence explaining why it fits the candidate and which key skills are not shown on the resume.',
    'Task 2: Check the KNOWLEDGE BASE below. If any of the candidate missing skills are explicitly covered by a specific Alumnx program week in the Knowledge Base, write a 1-2 sentence suggestion naming that program week. If NOTHING in the Knowledge Base covers those missing skills, set "program_suggestion" to null.',
    'Return valid JSON: { "reasons": { "<job_id>": "<one line>" }, "program_suggestion": string | null }',
    '',
    `Candidate skills (resume): ${parsed.skills.join(', ')}`,
    `Candidate skills (self-reported): ${selfReportedSkills.join(', ') || 'None'}`,
    `Missing skills across top jobs: ${allMissing.join(', ') || 'None'}`,
    '',
    'Top jobs:',
    JSON.stringify(
      jobs.map((j) => ({
        id: j.id,
        title: j.title,
        company: j.company,
        fitScore: j.fitScore,
        matchedSkills: j.matchedSkills,
        missingSkills: j.missingSkills,
      }))
    ),
    '',
    '--- KNOWLEDGE BASE START ---',
    kbText,
    '--- KNOWLEDGE BASE END ---',
  ].join('\n');

  const response = await ai.models.generateContent({
    model: RESUME_MODEL,
    contents: prompt,
    config: {
      responseMimeType: 'application/json',
      temperature: 0.2,
    },
  });

  const latencyMs = Date.now() - startedAt;
  const inputTokens = response.usageMetadata?.promptTokenCount ?? 0;
  const outputTokens = response.usageMetadata?.candidatesTokenCount ?? 0;

  let reasonsByJobId: Record<string, string> = {};
  let programSuggestion: string | null = null;

  try {
    const parsedJson = JSON.parse(response.text ?? '{}') as {
      reasons?: Record<string, string>;
      program_suggestion?: string | null;
    };
    if (parsedJson.reasons && typeof parsedJson.reasons === 'object') {
      reasonsByJobId = parsedJson.reasons;
    }
    if (
      typeof parsedJson.program_suggestion === 'string' &&
      parsedJson.program_suggestion.trim().length > 0
    ) {
      programSuggestion = parsedJson.program_suggestion.trim();
    }
  } catch {
    // Fallback below
  }

  for (const j of jobs) {
    if (!reasonsByJobId[j.id]) {
      reasonsByJobId[j.id] =
        j.missingSkills.length > 0
          ? `Matches ${j.matchedSkills.slice(0, 3).join(', ') || 'your profile'}; missing ${j.missingSkills.slice(0, 2).join(', ')}.`
          : `Strong match with your ${j.matchedSkills.slice(0, 3).join(', ') || 'background'}.`;
    }
  }

  return {
    reasonsByJobId,
    programSuggestion,
    metrics: {
      model: RESUME_MODEL,
      inputTokens,
      outputTokens,
      costUsd: calculateCostUsd(RESUME_MODEL, inputTokens, outputTokens),
      latencyMs,
    },
  };
}
