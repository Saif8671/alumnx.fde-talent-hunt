import { NextRequest, NextResponse } from 'next/server';
import { getSupabaseAdmin } from '@/lib/supabase/server';
import { getKnowledgeBase } from '@/lib/kb/loader';
import { scoreAndRankJobs } from '@/lib/jobs/scoring';
import { explainJobsAndSuggestPrograms } from '@/lib/gemini/resume-explain';
import type { RawJobListing } from '@/lib/mcp/jobs';
import type { ParsedResume } from '@/lib/resume/parser';
import {
  checkRateLimit,
  isValidDeviceId,
  isValidUuid,
} from '@/lib/rate-limit';

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      deviceId?: string;
      conversationId?: string;
      skill?: string;
      confirmed?: boolean;
    };

    if (!isValidDeviceId(body.deviceId) || !isValidUuid(body.conversationId)) {
      return NextResponse.json(
        { error: 'Valid deviceId and conversationId are required.' },
        { status: 400 }
      );
    }

    const rate = checkRateLimit(body.deviceId);
    if (!rate.allowed) {
      return NextResponse.json(
        {
          error: `Too many requests. Please wait ${rate.retryAfterSec}s and try again.`,
        },
        { status: 429 }
      );
    }

    const skill = typeof body.skill === 'string' ? body.skill.trim() : '';
    if (!skill) {
      return NextResponse.json(
        { error: 'Skill name is required.' },
        { status: 400 }
      );
    }

    const supabase = getSupabaseAdmin();

    const { data: conv, error: convErr } = await supabase
      .from('conversations')
      .select('id, device_id')
      .eq('id', body.conversationId)
      .single();

    if (convErr || !conv) {
      return NextResponse.json(
        { error: 'Conversation not found.' },
        { status: 404 }
      );
    }

    if (conv.device_id !== body.deviceId) {
      return NextResponse.json(
        { error: 'Forbidden: conversation belongs to another device.' },
        { status: 403 }
      );
    }

    // Load latest resume profile and latest jobs message
    const [profileRes, jobsMsgRes] = await Promise.all([
      supabase
        .from('resume_profiles')
        .select('id, skills, self_reported_skills, summary')
        .eq('conversation_id', body.conversationId)
        .order('created_at', { ascending: false })
        .limit(1),
      supabase
        .from('messages')
        .select('id, metadata')
        .eq('conversation_id', body.conversationId)
        .eq('kind', 'jobs')
        .order('created_at', { ascending: false })
        .limit(1),
    ]);

    const profile = profileRes.data?.[0];
    const jobsMsg = jobsMsgRes.data?.[0];
    if (!profile || !jobsMsg) {
      return NextResponse.json(
        { error: 'No resume profile or job recommendations found for this chat.' },
        { status: 404 }
      );
    }

    const meta = (jobsMsg.metadata ?? {}) as {
      rawCandidates?: RawJobListing[];
      parsedProfile?: ParsedResume;
      programSuggestion?: string | null;
    };

    const userText = body.confirmed
      ? `Yes, I have used ${skill}.`
      : `No, I haven't used ${skill}.`;

    const { data: userMsgRow, error: userMsgErr } = await supabase
      .from('messages')
      .insert({
        conversation_id: body.conversationId,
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
      body.confirmed &&
      !existingSelfReported.some(
        (s) => s.toLowerCase() === skill.toLowerCase()
      )
    ) {
      updatedSelfReported = [...existingSelfReported, skill];
      await supabase
        .from('resume_profiles')
        .update({ self_reported_skills: updatedSelfReported })
        .eq('id', profile.id);
    }

    if (!body.confirmed) {
      const replyText = meta.programSuggestion
        ? `Got it — we will keep ${skill} marked as a skill gap. ${meta.programSuggestion}`
        : `Got it — we will keep ${skill} marked as a skill gap for now.`;

      const { data: assistantMsgRow, error: assistantErr } = await supabase
        .from('messages')
        .insert({
          conversation_id: body.conversationId,
          role: 'assistant',
          content: replyText,
          kind: 'text',
        })
        .select('id, role, content, kind, metadata, created_at')
        .single();

      if (assistantErr) throw assistantErr;

      return NextResponse.json({
        userMessage: userMsgRow,
        assistantMessage: assistantMsgRow,
        resumeProfile: {
          ...profile,
          self_reported_skills: updatedSelfReported,
        },
      });
    }

    // Re-score jobs with self-reported skill added
    const rawCandidates = meta.rawCandidates ?? [];
    const parsedProfile: ParsedResume = meta.parsedProfile ?? {
      skills: (profile.skills as string[]) ?? [],
      years_of_experience: null,
      education: [],
      domains: [],
      roles: [],
      summary: profile.summary ?? '',
    };

    const reRanked = scoreAndRankJobs(
      rawCandidates,
      parsedProfile,
      updatedSelfReported
    );

    const kbText = getKnowledgeBase();
    const explanation = await explainJobsAndSuggestPrograms(
      reRanked,
      parsedProfile,
      updatedSelfReported,
      kbText
    );

    const enrichedJobs = reRanked.map((j) => ({
      ...j,
      reason: explanation.reasonsByJobId[j.id] ?? '',
    }));

    const nextGapSkill = enrichedJobs[0]?.missingSkills[0] ?? null;

    const lines = [
      `Added "${skill}" as a self-reported skill and updated your job ranking:`,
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
        conversation_id: body.conversationId,
        role: 'assistant',
        content: lines.join('\n'),
        kind: 'jobs',
        metadata: {
          jobs: enrichedJobs,
          gapSkill: nextGapSkill,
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

    if (
      explanation.metrics.inputTokens > 0 ||
      explanation.metrics.outputTokens > 0
    ) {
      await supabase.from('usage_events').insert({
        conversation_id: body.conversationId,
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
      .eq('id', body.conversationId);

    const { data: allUsage } = await supabase
      .from('usage_events')
      .select('input_tokens, output_tokens, cost_usd')
      .eq('conversation_id', body.conversationId);

    const conversationTotals = (allUsage ?? []).reduce(
      (acc, ev) => ({
        inputTokens: acc.inputTokens + (ev.input_tokens ?? 0),
        outputTokens: acc.outputTokens + (ev.output_tokens ?? 0),
        costUsd: Number((acc.costUsd + Number(ev.cost_usd ?? 0)).toFixed(8)),
      }),
      { inputTokens: 0, outputTokens: 0, costUsd: 0 }
    );

    return NextResponse.json({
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
    });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'Failed to update skill.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
