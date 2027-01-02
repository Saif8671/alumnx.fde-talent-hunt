import { getSupabaseAdmin } from '@/lib/supabase/server';
import {
  buildFallbackJobReasons,
  pickNextGapSkill,
  scoreAndRankJobs,
} from '@/lib/jobs/scoring';
import { explainJobsAndSuggestPrograms } from '@/lib/gemini/resume-explain';
import { retrieveKbChunks } from '@/lib/kb/retrieve';
import {
  GENERATION_MODEL,
  KB_SIMILARITY_THRESHOLD,
} from '@/lib/config/pricing';
import type { RawJobListing } from '@/lib/mcp/jobs';
import type { ParsedResume } from '@/lib/resume/parser';
import { sumUsageEvents } from '@/lib/usage/totals';

export interface ConfirmSkillInput {
  deviceId: string;
  conversationId: string;
  skill: string;
  confirmed: boolean;
  userTextOverride?: string;
}

export async function processSkillConfirmation(input: ConfirmSkillInput) {
  const supabase = getSupabaseAdmin();

  const { data: conv, error: convErr } = await supabase
    .from('conversations')
    .select('id, device_id')
    .eq('id', input.conversationId)
    .single();

  if (convErr || !conv) {
    return { status: 404 as const, error: 'Conversation not found.' };
  }

  if (conv.device_id !== input.deviceId) {
    return {
      status: 403 as const,
      error: 'Forbidden: conversation belongs to another device.',
    };
  }

  const [profileRes, jobsMsgRes] = await Promise.all([
    supabase
      .from('resume_profiles')
      .select('id, skills, self_reported_skills, summary')
      .eq('conversation_id', input.conversationId)
      .order('created_at', { ascending: false })
      .limit(1),
    supabase
      .from('messages')
      .select('id, metadata')
      .eq('conversation_id', input.conversationId)
      .eq('kind', 'jobs')
      .order('created_at', { ascending: false })
      .limit(1),
  ]);

  const profile = profileRes.data?.[0];
  const jobsMsg = jobsMsgRes.data?.[0];
  if (!profile || !jobsMsg) {
    return {
      status: 404 as const,
      error: 'No resume profile or job recommendations found for this chat.',
    };
  }

  const meta = (jobsMsg.metadata ?? {}) as {
    rawCandidates?: RawJobListing[];
    parsedProfile?: ParsedResume;
    rejectedSkills?: string[];
  };

  const userText =
    input.userTextOverride ??
    (input.confirmed
      ? `Yes, I have used ${input.skill}.`
      : `No, I haven't used ${input.skill}.`);

  const { data: userMsgRow, error: userMsgErr } = await supabase
    .from('messages')
    .insert({
      conversation_id: input.conversationId,
      role: 'user',
      content: userText,
      kind: 'text',
    })
    .select('id, role, content, kind, metadata, created_at')
    .single();

  if (userMsgErr || !userMsgRow) {
    throw userMsgErr ?? new Error('Failed to save user response.');
  }

  const existingSelfReported = Array.isArray(profile.self_reported_skills)
    ? (profile.self_reported_skills as string[])
    : [];

  let updatedSelfReported = existingSelfReported;
  if (
    input.confirmed &&
    !existingSelfReported.some(
      (s) => s.toLowerCase() === input.skill.toLowerCase()
    )
  ) {
    updatedSelfReported = [...existingSelfReported, input.skill];
    await supabase
      .from('resume_profiles')
      .update({ self_reported_skills: updatedSelfReported })
      .eq('id', profile.id);
  }

  const rawCandidates = meta.rawCandidates ?? [];
  const parsedProfile: ParsedResume = meta.parsedProfile ?? {
    skills: (profile.skills as string[]) ?? [],
    years_of_experience: null,
    education: [],
    domains: [],
    roles: [],
    summary: profile.summary ?? '',
  };

  const rejectedSkills = Array.isArray(meta.rejectedSkills)
    ? [...meta.rejectedSkills]
    : [];

  if (!input.confirmed) {
    if (
      !rejectedSkills.some(
        (s) => s.toLowerCase() === input.skill.toLowerCase()
      )
    ) {
      rejectedSkills.push(input.skill);
    }

    // Search kb_chunks for a program/curriculum week covering this real gap
    let programLine: string | null = null;
    try {
      const retrieval = await retrieveKbChunks(
        `Alumnx program curriculum week covering ${input.skill}`,
        KB_SIMILARITY_THRESHOLD,
        3
      );
      if (retrieval.passedThreshold && retrieval.chunks.length > 0) {
        const sections = Array.from(
          new Set(retrieval.chunks.map((c) => c.section))
        );
        programLine = `You can build ${input.skill} skills in Alumnx (${sections.join(', ')}).`;
      }
    } catch {
      // Skip program suggestion if kb_chunks unavailable
    }

    const currentRanked = scoreAndRankJobs(
      rawCandidates,
      parsedProfile,
      updatedSelfReported,
      25
    );
    const nextGapSkill = pickNextGapSkill(currentRanked, rejectedSkills);

    const lines = [
      `Got it — we will keep ${input.skill} marked as a skill gap.`,
    ];
    if (programLine) lines.push('', programLine);
    if (nextGapSkill) {
      lines.push(
        '',
        `I do not see ${nextGapSkill} on your resume either. Have you used it?`
      );
    }

    const { data: assistantMsgRow, error: assistantErr } = await supabase
      .from('messages')
      .insert({
        conversation_id: input.conversationId,
        role: 'assistant',
        content: lines.join('\n'),
        kind: nextGapSkill ? 'jobs' : 'text',
        metadata: nextGapSkill
          ? {
              jobs: [],
              gapSkill: nextGapSkill,
              rejectedSkills,
              parsedProfile,
              rawCandidates,
            }
          : { rejectedSkills },
      })
      .select('id, role, content, kind, metadata, created_at')
      .single();

    if (assistantErr) throw assistantErr;

    await supabase
      .from('conversations')
      .update({ updated_at: new Date().toISOString() })
      .eq('id', input.conversationId);

    const { data: noBranchUsage } = await supabase
      .from('usage_events')
      .select('input_tokens, output_tokens, cost_usd')
      .eq('conversation_id', input.conversationId);

    return {
      status: 200 as const,
      data: {
        conversationId: input.conversationId,
        userMessage: userMsgRow,
        assistantMessage: assistantMsgRow,
        resumeProfile: {
          ...profile,
          self_reported_skills: updatedSelfReported,
        },
        conversationTotals: sumUsageEvents(noBranchUsage),
      },
    };
  }

  // Confirmed: re-score jobs with self-reported skill added
  const allReRanked = scoreAndRankJobs(
    rawCandidates,
    parsedProfile,
    updatedSelfReported,
    25
  );
  const reRanked = allReRanked.slice(0, 5);

  let explanation: Awaited<ReturnType<typeof explainJobsAndSuggestPrograms>>;
  try {
    explanation = await explainJobsAndSuggestPrograms(
      reRanked,
      parsedProfile,
      updatedSelfReported
    );
  } catch {
    explanation = {
      reasonsByJobId: buildFallbackJobReasons(reRanked),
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

  const enrichedJobs = reRanked.map((j) => ({
    ...j,
    reason: explanation.reasonsByJobId[j.id] ?? '',
  }));

  const nextGapSkill = pickNextGapSkill(allReRanked, rejectedSkills);

  const lines = [
    `Added "${input.skill}" as a self-reported skill and updated your job ranking:`,
  ];
  if (explanation.programSuggestion) {
    lines.push('', `Program tip: ${explanation.programSuggestion}`);
  }
  if (nextGapSkill) {
    lines.push(
      '',
      `I do not see ${nextGapSkill} on your resume either. Have you used it?`
    );
  }

  const { data: assistantMsgRow, error: assistantMsgErr } = await supabase
    .from('messages')
    .insert({
      conversation_id: input.conversationId,
      role: 'assistant',
      content: lines.join('\n'),
      kind: 'jobs',
      metadata: {
        jobs: enrichedJobs,
        gapSkill: nextGapSkill,
        rejectedSkills,
        programSuggestion: explanation.programSuggestion,
        parsedProfile,
        rawCandidates,
      },
    })
    .select('id, role, content, kind, metadata, created_at')
    .single();

  if (assistantMsgErr || !assistantMsgRow) {
    throw assistantMsgErr ?? new Error('Failed to save updated jobs message.');
  }

  if (explanation.embedMetrics && explanation.embedMetrics.inputTokens > 0) {
    await supabase.from('usage_events').insert({
      conversation_id: input.conversationId,
      message_id: assistantMsgRow.id,
      stage: 'kb_embed',
      model: explanation.embedMetrics.model,
      input_tokens: explanation.embedMetrics.inputTokens,
      output_tokens: 0,
      cost_usd: explanation.embedMetrics.costUsd,
      latency_ms: explanation.embedMetrics.latencyMs,
      estimated: Boolean(explanation.embedMetrics.estimated),
    });
  }

  if (
    explanation.metrics.inputTokens > 0 ||
    explanation.metrics.outputTokens > 0
  ) {
    await supabase.from('usage_events').insert({
      conversation_id: input.conversationId,
      message_id: assistantMsgRow.id,
      stage: 'job_rerank',
      model: explanation.metrics.model,
      input_tokens: explanation.metrics.inputTokens,
      output_tokens: explanation.metrics.outputTokens,
      cost_usd: explanation.metrics.costUsd,
      latency_ms: explanation.metrics.latencyMs,
    });
  }

  await supabase
    .from('conversations')
    .update({ updated_at: new Date().toISOString() })
    .eq('id', input.conversationId);

  const { data: allUsage } = await supabase
    .from('usage_events')
    .select('input_tokens, output_tokens, cost_usd')
    .eq('conversation_id', input.conversationId);

  const conversationTotals = sumUsageEvents(allUsage);

  return {
    status: 200 as const,
    data: {
      conversationId: input.conversationId,
      userMessage: userMsgRow,
      assistantMessage: assistantMsgRow,
      resumeProfile: {
        ...profile,
        self_reported_skills: updatedSelfReported,
      },
      messageUsage: {
        inputTokens: explanation.metrics.inputTokens,
        outputTokens: explanation.metrics.outputTokens,
        costUsd: explanation.metrics.costUsd,
        model: explanation.metrics.model,
        latencyMs: explanation.metrics.latencyMs,
      },
      conversationTotals,
    },
  };
}
