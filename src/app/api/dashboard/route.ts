import { NextRequest, NextResponse } from 'next/server';
import { getSupabaseAdmin } from '@/lib/supabase/server';
import { sanitizeQuestionText } from '@/lib/privacy';
import { isDashboardAuthorized } from '@/lib/auth/dashboard';

export async function GET(req: NextRequest) {
  try {
    if (!isDashboardAuthorized(req)) {
      return NextResponse.json(
        { error: 'Dashboard passcode required.' },
        { status: 401 }
      );
    }
    const fromParam = req.nextUrl.searchParams.get('from');
    const toParam = req.nextUrl.searchParams.get('to');
    const hideSeeded = req.nextUrl.searchParams.get('hideSeeded') === 'true';

    const fromIso = fromParam
      ? new Date(`${fromParam}T00:00:00.000Z`).toISOString()
      : null;
    const toIso = toParam
      ? new Date(`${toParam}T23:59:59.999Z`).toISOString()
      : null;

    const supabase = getSupabaseAdmin();

    interface FilterChain {
      gte: (column: string, value: string) => FilterChain;
      lte: (column: string, value: string) => FilterChain;
      eq: (column: string, value: boolean) => FilterChain;
    }

    const applyRange = <T>(query: T): T => {
      let q = query as unknown as FilterChain;
      if (fromIso) q = q.gte('created_at', fromIso);
      if (toIso) q = q.lte('created_at', toIso);
      if (hideSeeded) q = q.eq('is_seeded', false);
      return q as unknown as T;
    };

    const [
      convRes,
      usageRes,
      qLogsRes,
      feedbackRes,
      sentimentRes,
      jobsMsgRes,
      userMsgRes,
      kbChunksCountRes,
      assistantTextMsgsRes,
      resumeProfilesRes,
      conversionEventsRes,
    ] = await Promise.all([
      applyRange(
        supabase
          .from('conversations')
          .select('id, device_id, title, is_seeded, created_at, updated_at')
          .order('created_at', { ascending: false })
      ),
      applyRange(
        supabase
          .from('usage_events')
          .select(
            'conversation_id, stage, model, input_tokens, output_tokens, cost_usd, estimated, created_at'
          )
      ),
      applyRange(
        supabase
          .from('question_logs')
          .select(
            'id, message_id, conversation_id, category, answered_from_kb, question_text, created_at'
          )
          .order('created_at', { ascending: false })
      ),
      applyRange(
        supabase
          .from('feedback')
          .select('conversation_id, message_id, rating, created_at')
      ),
      applyRange(
        supabase
          .from('sentiment_evals')
          .select('conversation_id, sentiment, confidence, created_at')
          .order('created_at', { ascending: false })
      ),
      applyRange(
        supabase
          .from('messages')
          .select('conversation_id, metadata')
          .eq('kind', 'jobs')
      ),
      applyRange(
        supabase
          .from('messages')
          .select('id, conversation_id, content, created_at')
          .eq('role', 'user')
          .order('created_at', { ascending: true })
      ),
      supabase
        .from('kb_chunks')
        .select('id', { count: 'exact', head: true }),
      applyRange(
        supabase
          .from('messages')
          .select('id, conversation_id, metadata, created_at')
          .eq('role', 'assistant')
          .eq('kind', 'text')
          .order('created_at', { ascending: false })
          .limit(200)
      ),
      applyRange(
        supabase
          .from('resume_profiles')
          .select('id, self_reported_skills')
      ),
      applyRange(
        supabase
          .from('conversion_events')
          .select('id, event_type')
      ),
    ]);

    if (convRes.error) throw convRes.error;
    if (usageRes.error) throw usageRes.error;
    if (qLogsRes.error) throw qLogsRes.error;
    if (feedbackRes.error) throw feedbackRes.error;
    if (sentimentRes.error) throw sentimentRes.error;
    if (jobsMsgRes.error) throw jobsMsgRes.error;
    if (userMsgRes.error) throw userMsgRes.error;

    const conversations = convRes.data ?? [];
    const usageEvents = usageRes.data ?? [];
    const questionLogs = qLogsRes.data ?? [];
    const feedbacks = feedbackRes.data ?? [];
    const sentimentEvals = sentimentRes.data ?? [];
    const jobsMsgs = jobsMsgRes.data ?? [];
    const userMsgs = userMsgRes.data ?? [];
    const kbChunksCount = kbChunksCountRes.error ? 0 : (kbChunksCountRes.count ?? 0);
    const assistantTextMsgs = assistantTextMsgsRes.data ?? [];
    const resumeProfiles = resumeProfilesRes.error ? [] : (resumeProfilesRes.data ?? []);
    const conversionEvents = conversionEventsRes.error ? [] : (conversionEventsRes.data ?? []);

    // KPI Totals
    let totalInputTokens = 0;
    let totalOutputTokens = 0;
    let estimatedCostUsd = 0;
    let hasEstimatedUsage = false;

    const dailyMap = new Map<
      string,
      { date: string; tokens: number; costUsd: number }
    >();
    const stageMap = new Map<
      string,
      { stage: string; tokens: number; costUsd: number }
    >();
    const usageByConv = new Map<
      string,
      { inputTokens: number; outputTokens: number; costUsd: number }
    >();

    for (const ev of usageEvents) {
      const inp = ev.input_tokens ?? 0;
      const out = ev.output_tokens ?? 0;
      const cost = Number(ev.cost_usd ?? 0);
      if (ev.estimated) hasEstimatedUsage = true;

      totalInputTokens += inp;
      totalOutputTokens += out;
      estimatedCostUsd += cost;

      const day = String(ev.created_at).slice(0, 10);
      const dayEntry = dailyMap.get(day) ?? { date: day, tokens: 0, costUsd: 0 };
      dayEntry.tokens += inp + out;
      dayEntry.costUsd = Number((dayEntry.costUsd + cost).toFixed(6));
      dailyMap.set(day, dayEntry);

      const stageKey = ev.stage || 'other';
      const stageEntry = stageMap.get(stageKey) ?? {
        stage: stageKey,
        tokens: 0,
        costUsd: 0,
      };
      stageEntry.tokens += inp + out;
      stageEntry.costUsd = Number((stageEntry.costUsd + cost).toFixed(6));
      stageMap.set(stageKey, stageEntry);

      const convEntry = usageByConv.get(ev.conversation_id) ?? {
        inputTokens: 0,
        outputTokens: 0,
        costUsd: 0,
      };
      convEntry.inputTokens += inp;
      convEntry.outputTokens += out;
      convEntry.costUsd = Number((convEntry.costUsd + cost).toFixed(6));
      usageByConv.set(ev.conversation_id, convEntry);
    }

    // Question types
    const categoryCounts = new Map<string, number>();
    for (const q of questionLogs) {
      categoryCounts.set(q.category, (categoryCounts.get(q.category) ?? 0) + 1);
    }
    const questionTypes = Array.from(categoryCounts.entries()).map(
      ([category, count]) => ({ category, count })
    );

    // Human Feedback vs AI Sentiment (kept strictly separate!)
    const humanCounts = { happy: 0, neutral: 0, not_happy: 0 };
    const humanLatestByConv = new Map<string, string>();
    for (const fb of feedbacks) {
      if (fb.rating in humanCounts) {
        humanCounts[fb.rating as keyof typeof humanCounts] += 1;
      }
      humanLatestByConv.set(fb.conversation_id, fb.rating);
    }

    const aiCounts = { happy: 0, neutral: 0, not_happy: 0 };
    const aiLatestByConv = new Map<string, { sentiment: string; confidence: number }>();
    for (const se of sentimentEvals) {
      if (se.sentiment in aiCounts) {
        aiCounts[se.sentiment as keyof typeof aiCounts] += 1;
      }
      if (!aiLatestByConv.has(se.conversation_id)) {
        aiLatestByConv.set(se.conversation_id, {
          sentiment: se.sentiment,
          confidence: Number(se.confidence ?? 0),
        });
      }
    }

    const sentimentDistribution = [
      {
        name: 'Happy',
        value: humanCounts.happy + aiCounts.happy,
        key: 'happy',
      },
      {
        name: 'Neutral',
        value: humanCounts.neutral + aiCounts.neutral,
        key: 'neutral',
      },
      {
        name: 'Not happy',
        value: humanCounts.not_happy + aiCounts.not_happy,
        key: 'not_happy',
      },
    ];

    // User messages grouped by conversation (for fallback on old question_logs rows)
    const firstQuestionByConv = new Map<string, string>();
    const userMsgsByConv = new Map<
      string,
      Array<{ content: string; created_at: string }>
    >();
    for (const um of userMsgs) {
      if (!firstQuestionByConv.has(um.conversation_id)) {
        firstQuestionByConv.set(um.conversation_id, um.content);
      }
      const list = userMsgsByConv.get(um.conversation_id) ?? [];
      list.push({ content: um.content, created_at: um.created_at });
      userMsgsByConv.set(um.conversation_id, list);
    }

    // Recent conversations table
    const recentConversations = conversations.slice(0, 20).map((c) => {
      const human = humanLatestByConv.get(c.id);
      const ai = aiLatestByConv.get(c.id);
      const usage = usageByConv.get(c.id) ?? {
        inputTokens: 0,
        outputTokens: 0,
        costUsd: 0,
      };
      return {
        id: c.id,
        title: c.title,
        sampleQuestion: firstQuestionByConv.get(c.id) ?? c.title,
        humanFeedback: human ?? null,
        aiSentiment: ai?.sentiment ?? null,
        aiConfidence: ai?.confidence ?? null,
        sentimentSource: human
          ? 'Human Provided'
          : ai
            ? 'AI Evaluated'
            : 'None',
        inputTokens: usage.inputTokens,
        outputTokens: usage.outputTokens,
        costUsd: usage.costUsd,
        createdAt: c.created_at,
      };
    });

    // Unanswered questions (answered_from_kb = false)
    const unansweredLogs = questionLogs.filter((q) => !q.answered_from_kb);
    const unansweredQuestions = unansweredLogs.slice(0, 15).map((q) => {
      let rawText = q.question_text as string | null | undefined;
      if (!rawText) {
        const convUserMsgs = userMsgsByConv.get(q.conversation_id) ?? [];
        const preceding = [...convUserMsgs]
          .reverse()
          .find((m) => m.created_at <= q.created_at);
        rawText =
          preceding?.content ??
          firstQuestionByConv.get(q.conversation_id) ??
          'Question not captured';
      }
      return {
        id: q.id,
        conversationId: q.conversation_id,
        category: q.category,
        sampleQuestion: sanitizeQuestionText(rawText, 200),
        createdAt: q.created_at,
      };
    });

    // Common missing skills from resumes
    const missingSkillCounts = new Map<string, number>();
    for (const jm of jobsMsgs) {
      const jobs = (jm.metadata as { jobs?: Array<{ missingSkills?: string[] }> })
        ?.jobs;
      if (!Array.isArray(jobs)) continue;
      for (const job of jobs.slice(0, 3)) {
        for (const sk of job.missingSkills ?? []) {
          const norm = sk.trim();
          if (!norm) continue;
          missingSkillCounts.set(norm, (missingSkillCounts.get(norm) ?? 0) + 1);
        }
      }
    }
    const commonMissingSkills = Array.from(missingSkillCounts.entries())
      .map(([skill, count]) => ({ skill, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 10);

    // KB Health: similarity histogram & near-miss questions (0.45 - 0.55)
    const simBuckets: Record<string, number> = {
      '< 0.45': 0,
      '0.45 - 0.55': 0,
      '0.55 - 0.70': 0,
      '0.70 - 0.85': 0,
      '0.85+': 0,
    };
    const nearMissQuestions: Array<{
      id: string;
      sampleQuestion: string;
      similarity: number;
      createdAt: string;
    }> = [];

    for (const am of assistantTextMsgs) {
      const sim = (am.metadata as { bestSimilarity?: unknown } | null)
        ?.bestSimilarity;
      if (typeof sim !== 'number' || !Number.isFinite(sim)) continue;

      if (sim < 0.45) simBuckets['< 0.45'] += 1;
      else if (sim < 0.55) simBuckets['0.45 - 0.55'] += 1;
      else if (sim < 0.7) simBuckets['0.55 - 0.70'] += 1;
      else if (sim < 0.85) simBuckets['0.70 - 0.85'] += 1;
      else simBuckets['0.85+'] += 1;

      if (sim >= 0.45 && sim < 0.55 && nearMissQuestions.length < 10) {
        const convUserMsgs = userMsgsByConv.get(am.conversation_id) ?? [];
        const preceding = [...convUserMsgs]
          .reverse()
          .find((m) => m.created_at <= am.created_at);
        const qText =
          preceding?.content ??
          firstQuestionByConv.get(am.conversation_id) ??
          'Question not captured';
        nearMissQuestions.push({
          id: am.id,
          sampleQuestion: sanitizeQuestionText(qText, 200),
          similarity: Number(sim.toFixed(3)),
          createdAt: am.created_at,
        });
      }
    }

    const similarityHistogram = Object.entries(simBuckets).map(
      ([range, count]) => ({ range, count })
    );

    const scoredQueriesCount = Object.values(simBuckets).reduce((a, b) => a + b, 0);
    const nearMissCount = simBuckets['0.45 - 0.55'];
    const nearMissRatePct =
      scoredQueriesCount > 0
        ? Number(((nearMissCount / scoredQueriesCount) * 100).toFixed(1))
        : 0;
    const unansweredRatePct =
      questionLogs.length > 0
        ? Number(((unansweredLogs.length / questionLogs.length) * 100).toFixed(1))
        : 0;

    // Outcome Metrics: Returning devices + Resume -> Gap Confirmed -> Job Click funnel
    const convsByDevice = new Map<string, number>();
    for (const c of conversations) {
      const dev = (c as { device_id?: string }).device_id;
      if (!dev) continue;
      convsByDevice.set(dev, (convsByDevice.get(dev) ?? 0) + 1);
    }
    const uniqueDevices = convsByDevice.size;
    const returningDevices = Array.from(convsByDevice.values()).filter((n) => n > 1).length;
    const returningDeviceRatePct =
      uniqueDevices > 0
        ? Number(((returningDevices / uniqueDevices) * 100).toFixed(1))
        : 0;

    const resumesAnalyzed = resumeProfiles.length;
    const gapsConfirmed = resumeProfiles.filter(
      (p) =>
        Array.isArray(p.self_reported_skills) &&
        p.self_reported_skills.length > 0
    ).length;
    const gapConfirmationRatePct =
      resumesAnalyzed > 0
        ? Number(((gapsConfirmed / resumesAnalyzed) * 100).toFixed(1))
        : 0;
    const jobClicks = conversionEvents.filter(
      (e) => e.event_type === 'job_click'
    ).length;

    // Automated Dashboard Alerts
    const alerts: Array<{ level: 'warning' | 'info'; message: string }> = [];
    if (kbChunksCount < 20) {
      alerts.push({
        level: 'warning',
        message: `KB coverage is thin (${kbChunksCount} chunks). Consider expanding knowledge-base.md.`,
      });
    }
    if (questionLogs.length >= 5 && unansweredRatePct > 30) {
      alerts.push({
        level: 'warning',
        message: `High unanswered rate (${unansweredRatePct}%). Review Unanswered Questions to expand the KB.`,
      });
    }
    if (scoredQueriesCount >= 5 && nearMissRatePct > 20) {
      alerts.push({
        level: 'warning',
        message: `High near-miss rate (${nearMissRatePct}% in 0.45–0.55). Consider tuning KB_SIMILARITY_THRESHOLD or adding missing topic chunks.`,
      });
    }

    const seededCount = conversations.filter((c) => Boolean(c.is_seeded)).length;

    return NextResponse.json({
      kpis: {
        totalConversations: conversations.length,
        totalQueries: questionLogs.length,
        totalTokens: totalInputTokens + totalOutputTokens,
        totalInputTokens,
        totalOutputTokens,
        estimatedCostUsd: Number(estimatedCostUsd.toFixed(6)),
        hasEstimatedUsage,
        seededCount,
      },
      outcomes: {
        uniqueDevices,
        returningDevices,
        returningDeviceRatePct,
        resumesAnalyzed,
        gapsConfirmed,
        gapConfirmationRatePct,
        jobClicks,
      },
      alerts,
      questionTypes,
      sentimentDistribution,
      feedbackSourceSplit: {
        humanProvidedCount: feedbacks.length,
        aiEvaluatedCount: sentimentEvals.length,
        humanCounts,
        aiCounts,
      },
      dailyTrend: Array.from(dailyMap.values()).sort((a, b) =>
        a.date.localeCompare(b.date)
      ),
      costByStage: Array.from(stageMap.values()).sort(
        (a, b) => b.costUsd - a.costUsd
      ),
      recentConversations,
      unansweredQuestions,
      commonMissingSkills,
      kbHealth: {
        chunksCount: kbChunksCount,
        nearMissRatePct,
        unansweredRatePct,
        similarityHistogram,
        nearMissQuestions,
      },
    });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'Failed to load dashboard metrics.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
