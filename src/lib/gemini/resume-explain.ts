import {
  generateContentWithFallback,
  type ModelCallMetrics,
} from '@/lib/gemini/client';
import {
  GENERATION_MODEL,
  KB_SIMILARITY_THRESHOLD,
  calculateCostUsd,
} from '@/lib/config/pricing';
import { retrieveKbChunks } from '@/lib/kb/retrieve';
import type { ScoredJob } from '@/lib/jobs/scoring';
import type { ParsedResume } from '@/lib/resume/parser';

export interface JobExplainResult {
  reasonsByJobId: Record<string, string>;
  programSuggestion: string | null;
  metrics: ModelCallMetrics;
  embedMetrics?: ModelCallMetrics;
}

export async function explainJobsAndSuggestPrograms(
  jobs: ScoredJob[],
  parsed: ParsedResume,
  selfReportedSkills: string[]
): Promise<JobExplainResult> {
  if (jobs.length === 0) {
    return {
      reasonsByJobId: {},
      programSuggestion: null,
      metrics: {
        model: GENERATION_MODEL,
        inputTokens: 0,
        outputTokens: 0,
        costUsd: 0,
        latencyMs: 0,
      },
    };
  }

  const allMissing = Array.from(
    new Set(jobs.flatMap((j) => j.missingSkills))
  ).slice(0, 10);

  // Search kb_chunks for missing skills
  let programPassages: string[] = [];
  let embedMetrics: ModelCallMetrics | undefined;

  if (allMissing.length > 0) {
    try {
      const retrieval = await retrieveKbChunks(
        `Alumnx program curriculum week covering ${allMissing.join(', ')}`,
        KB_SIMILARITY_THRESHOLD,
        3
      );
      embedMetrics = retrieval.embedMetrics;
      if (retrieval.passedThreshold) {
        programPassages = retrieval.chunks.map((c) => c.content);
      }
    } catch {
      // If kb_chunks not populated yet, skip program suggestion safely
    }
  }

  const promptParts = [
    'You are helping a candidate understand their top job matches.',
    'Task 1: For each job below, write ONE concise sentence explaining why it fits the candidate and which key skills are not shown on the resume.',
    programPassages.length > 0
      ? 'Task 2: Check the KNOWLEDGE BASE PASSAGES below. If any of the candidate missing skills are explicitly covered by a specific Alumnx program or curriculum week in those passages, write a 1-2 sentence suggestion naming that program week. Otherwise set "program_suggestion" to null.'
      : 'Task 2: Set "program_suggestion" to null.',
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
  ];

  if (programPassages.length > 0) {
    promptParts.push(
      '',
      '--- KNOWLEDGE BASE PASSAGES START ---',
      programPassages.join('\n\n---\n\n'),
      '--- KNOWLEDGE BASE PASSAGES END ---'
    );
  }

  const { response, model, latencyMs } = await generateContentWithFallback({
    contents: promptParts.join('\n'),
    responseMimeType: 'application/json',
    temperature: 0.2,
  });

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
      programPassages.length > 0 &&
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
      model,
      inputTokens,
      outputTokens,
      costUsd: calculateCostUsd(model, inputTokens, outputTokens),
      latencyMs,
    },
    embedMetrics,
  };
}
