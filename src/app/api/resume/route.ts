import { NextRequest, NextResponse } from 'next/server';
import { getSupabaseAdmin } from '@/lib/supabase/server';
import { getKnowledgeBase } from '@/lib/kb/loader';
import { parseResumeFile } from '@/lib/resume/parser';
import { searchJobsViaMcp } from '@/lib/mcp/jobs';
import { deduplicateJobs, scoreAndRankJobs } from '@/lib/jobs/scoring';
import { explainJobsAndSuggestPrograms } from '@/lib/gemini/resume-explain';
import {
  checkRateLimit,
  isValidDeviceId,
  isValidUuid,
} from '@/lib/rate-limit';

const MAX_FILE_SIZE_BYTES = 5 * 1024 * 1024; // 5 MB

const ALLOWED_MIME_TYPES = new Set([
  'application/pdf',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
]);

function resolveMimeType(file: File): string | null {
  if (ALLOWED_MIME_TYPES.has(file.type)) {
    return file.type;
  }
  const lower = file.name.toLowerCase();
  if (lower.endsWith('.pdf')) return 'application/pdf';
  if (lower.endsWith('.docx')) {
    return 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
  }
  return null;
}

export async function POST(req: NextRequest) {
  try {
    const formData = await req.formData();
    const deviceId = formData.get('deviceId');
    const conversationIdRaw = formData.get('conversationId');
    const file = formData.get('file');

    if (!isValidDeviceId(deviceId)) {
      return NextResponse.json(
        { error: 'Valid deviceId is required.' },
        { status: 400 }
      );
    }

    const rate = checkRateLimit(deviceId);
    if (!rate.allowed) {
      return NextResponse.json(
        {
          error: `Too many requests. Please wait ${rate.retryAfterSec}s and try again.`,
        },
        { status: 429 }
      );
    }

    if (!(file instanceof File)) {
      return NextResponse.json(
        { error: 'Please attach a PDF or Word (.docx) resume file.' },
        { status: 400 }
      );
    }

    const mimeType = resolveMimeType(file);
    if (!mimeType) {
      return NextResponse.json(
        { error: 'Unsupported file type. Only PDF and .docx files are allowed.' },
        { status: 400 }
      );
    }

    if (file.size <= 0 || file.size > MAX_FILE_SIZE_BYTES) {
      return NextResponse.json(
        { error: 'File size must be between 1 byte and 5 MB.' },
        { status: 400 }
      );
    }

    const supabase = getSupabaseAdmin();
    let conversationId =
      typeof conversationIdRaw === 'string' && conversationIdRaw.trim()
        ? conversationIdRaw.trim()
        : undefined;

    if (conversationId) {
      if (!isValidUuid(conversationId)) {
        return NextResponse.json(
          { error: 'Invalid conversationId.' },
          { status: 400 }
        );
      }
      const { data: conv, error: convErr } = await supabase
        .from('conversations')
        .select('id, device_id')
        .eq('id', conversationId)
        .single();

      if (convErr || !conv) {
        return NextResponse.json(
          { error: 'Conversation not found.' },
          { status: 404 }
        );
      }
      if (conv.device_id !== deviceId) {
        return NextResponse.json(
          { error: 'Forbidden: conversation belongs to another device.' },
          { status: 403 }
        );
      }
    } else {
      const { data: created, error: createErr } = await supabase
        .from('conversations')
        .insert({
          device_id: deviceId,
          title: `Resume: ${file.name.slice(0, 36)}`,
        })
        .select('id')
        .single();

      if (createErr || !created) {
        throw createErr ?? new Error('Failed to create conversation.');
      }
      conversationId = created.id;
    }

    const arrayBuffer = await file.arrayBuffer();
    const buffer = Buffer.from(arrayBuffer);

    // Step 1: Parse resume (never store raw file or raw text)
    const { parsed, metrics: parseMetrics } = await parseResumeFile(
      buffer,
      mimeType
    );

    // Save resume profile
    const { data: profileRow, error: profileErr } = await supabase
      .from('resume_profiles')
      .insert({
        conversation_id: conversationId,
        skills: parsed.skills,
        self_reported_skills: [],
        summary: parsed.summary,
      })
      .select('id, skills, self_reported_skills, summary, created_at')
      .single();

    if (profileErr) throw profileErr;

    // Save user resume upload message (filename + parsed summary only)
    const safeFilename = file.name.slice(0, 120);
    const { data: userMsgRow, error: userMsgErr } = await supabase
      .from('messages')
      .insert({
        conversation_id: conversationId,
        role: 'user',
        content: `Uploaded resume: ${safeFilename}`,
        kind: 'resume',
        metadata: {
          filename: safeFilename,
          skills: parsed.skills,
          roles: parsed.roles,
          years_of_experience: parsed.years_of_experience,
          education: parsed.education,
          domains: parsed.domains,
          summary: parsed.summary,
        },
      })
      .select('id, role, content, kind, metadata, created_at')
      .single();

    if (userMsgErr || !userMsgRow) {
      throw userMsgErr ?? new Error('Failed to save resume message.');
    }

    // Step 2: Search jobs via MCP
    let mcpJobs: Awaited<ReturnType<typeof searchJobsViaMcp>>['jobs'] = [];
    let mcpError: string | null = null;
    try {
      const mcpResult = await searchJobsViaMcp(parsed);
      mcpJobs = mcpResult.jobs;
    } catch (err) {
      mcpError =
        err instanceof Error
          ? err.message
          : 'Could not reach the Alumnx Jobs MCP server.';
    }

    // Step 3: Merge, deduplicate, and score in code
    const deduped = deduplicateJobs(mcpJobs);
    const topJobs = scoreAndRankJobs(deduped, parsed, []);

    // Step 4 & 6: Explain + check KB for program week
    const kbText = getKnowledgeBase();
    const explanation = await explainJobsAndSuggestPrograms(
      topJobs,
      parsed,
      [],
      kbText
    );

    const enrichedJobs = topJobs.map((j) => ({
      ...j,
      reason: explanation.reasonsByJobId[j.id] ?? '',
    }));

    // Step 5: Pick most important missing skill from top job
    const gapSkill = enrichedJobs[0]?.missingSkills[0] ?? null;

    let assistantContent = '';
    if (mcpError) {
      assistantContent = `I parsed your resume (${parsed.skills.length} skills found), but could not fetch live jobs right now: ${mcpError}`;
    } else if (enrichedJobs.length === 0) {
      assistantContent =
        'I parsed your resume, but no matching jobs were returned by the Alumnx Jobs portal at the moment.';
    } else {
      const lines = [
        `I analyzed your resume and found ${enrichedJobs.length} top matching roles:`,
      ];
      if (explanation.programSuggestion) {
        lines.push('', `Program tip: ${explanation.programSuggestion}`);
      }
      if (gapSkill) {
        lines.push(
          '',
          `I do not see ${gapSkill} on your resume. Have you used it?`
        );
      }
      assistantContent = lines.join('\n');
    }

    const { data: assistantMsgRow, error: assistantMsgErr } = await supabase
      .from('messages')
      .insert({
        conversation_id: conversationId,
        role: 'assistant',
        content: assistantContent,
        kind: 'jobs',
        metadata: {
          jobs: enrichedJobs,
          gapSkill,
          programSuggestion: explanation.programSuggestion,
          parsedProfile: parsed,
          rawCandidates: deduped.slice(0, 25),
        },
      })
      .select('id, role, content, kind, metadata, created_at')
      .single();

    if (assistantMsgErr || !assistantMsgRow) {
      throw assistantMsgErr ?? new Error('Failed to save jobs message.');
    }

    // Log usage events
    await Promise.all([
      supabase.from('usage_events').insert({
        conversation_id: conversationId,
        message_id: assistantMsgRow.id,
        stage: 'resume_parse',
        model: parseMetrics.model,
        input_tokens: parseMetrics.inputTokens,
        output_tokens: parseMetrics.outputTokens,
        cost_usd: parseMetrics.costUsd,
        latency_ms: parseMetrics.latencyMs,
      }),
      ...(explanation.metrics.inputTokens > 0 || explanation.metrics.outputTokens > 0
        ? [
            supabase.from('usage_events').insert({
              conversation_id: conversationId,
              message_id: assistantMsgRow.id,
              stage: 'job_explain',
              model: explanation.metrics.model,
              input_tokens: explanation.metrics.inputTokens,
              output_tokens: explanation.metrics.outputTokens,
              cost_usd: explanation.metrics.costUsd,
              latency_ms: explanation.metrics.latencyMs,
            }),
          ]
        : []),
      supabase
        .from('conversations')
        .update({ updated_at: new Date().toISOString() })
        .eq('id', conversationId),
    ]);

    const { data: allUsage } = await supabase
      .from('usage_events')
      .select('input_tokens, output_tokens, cost_usd')
      .eq('conversation_id', conversationId);

    const conversationTotals = (allUsage ?? []).reduce(
      (acc, ev) => ({
        inputTokens: acc.inputTokens + (ev.input_tokens ?? 0),
        outputTokens: acc.outputTokens + (ev.output_tokens ?? 0),
        costUsd: Number((acc.costUsd + Number(ev.cost_usd ?? 0)).toFixed(8)),
      }),
      { inputTokens: 0, outputTokens: 0, costUsd: 0 }
    );

    const messageUsage = {
      inputTokens: parseMetrics.inputTokens + explanation.metrics.inputTokens,
      outputTokens:
        parseMetrics.outputTokens + explanation.metrics.outputTokens,
      costUsd: Number(
        (parseMetrics.costUsd + explanation.metrics.costUsd).toFixed(8)
      ),
      model: parseMetrics.model,
      latencyMs: parseMetrics.latencyMs + explanation.metrics.latencyMs,
    };

    return NextResponse.json({
      conversationId,
      userMessage: userMsgRow,
      assistantMessage: assistantMsgRow,
      resumeProfile: profileRow,
      messageUsage,
      conversationTotals,
    });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'Failed to process resume.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
