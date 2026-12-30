/**
 * Seed script for Alumnx AI Assistant Analytics Dashboard.
 * Marks all inserted rows with is_seeded = true so they can be cleanly deleted.
 *
 * Usage:
 *   node --env-file=.env.local scripts/seed.mjs
 *   node --env-file=.env.local scripts/seed.mjs --clean
 */

import { createClient } from '@supabase/supabase-js';

const url = process.env.SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!url || !key) {
  console.error(
    'Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY in environment.'
  );
  process.exit(1);
}

const supabase = createClient(url, key, {
  auth: { persistSession: false, autoRefreshToken: false },
});

async function cleanSeeded() {
  console.log('Removing seeded rows...');
  await supabase.from('conversations').delete().eq('is_seeded', true);
  console.log('Seeded rows deleted.');
}

async function seed() {
  await cleanSeeded();

  const now = Date.now();
  const dayMs = 24 * 60 * 60 * 1000;

  const samples = [
    {
      daysAgo: 3,
      title: 'AI FDE Accelerator schedule',
      question: 'When does the AI FDE Accelerator run?',
      answer: 'The AI FDE Accelerator runs from 18 Jan to 26 Feb 2027.',
      category: 'Admission and Cohorts',
      answeredFromKb: true,
      humanRating: 'happy',
      aiSentiment: null,
      inTok: 4200,
      outTok: 45,
      cost: 0.00137,
    },
    {
      daysAgo: 2,
      title: 'March 2027 cohort inquiry',
      question: 'Is there an AI FDE cohort starting in March 2027?',
      answer: 'I could not find that in the Alumnx Knowledge Base.',
      category: 'Admission and Cohorts',
      answeredFromKb: false,
      humanRating: 'neutral',
      aiSentiment: null,
      inTok: 4180,
      outTok: 20,
      cost: 0.0013,
    },
    {
      daysAgo: 1,
      title: 'Hyderabad campus & programs',
      question: 'What programs does Alumnx AI Labs offer in Hyderabad?',
      answer:
        'Alumnx AI Labs is an AI training company in Hyderabad offering the AI FDE Accelerator (18 Jan to 26 Feb 2027).',
      category: 'Programs and Courses',
      answeredFromKb: true,
      humanRating: null,
      aiSentiment: 'happy',
      aiConfidence: 0.91,
      inTok: 4250,
      outTok: 62,
      cost: 0.00143,
    },
    {
      daysAgo: 0,
      title: 'Resume: candidate_demo.pdf',
      question: 'Uploaded resume: candidate_demo.pdf',
      answer:
        'I analyzed your resume and found 5 matching roles. I do not see Docker on your resume. Have you used it?',
      category: 'Job Opportunities',
      answeredFromKb: true,
      humanRating: null,
      aiSentiment: 'happy',
      aiConfidence: 0.87,
      inTok: 2800,
      outTok: 390,
      cost: 0.00181,
      missingSkills: ['Docker', 'Kubernetes', 'LangGraph'],
    },
  ];

  for (const s of samples) {
    const ts = new Date(now - s.daysAgo * dayMs).toISOString();
    const { data: conv, error: convErr } = await supabase
      .from('conversations')
      .insert({
        device_id: 'seeded-demo-device',
        title: s.title,
        is_seeded: true,
        created_at: ts,
        updated_at: ts,
      })
      .select('id')
      .single();

    if (convErr || !conv) throw convErr;

    await supabase.from('messages').insert({
      conversation_id: conv.id,
      role: 'user',
      content: s.question,
      kind: s.missingSkills ? 'resume' : 'text',
      is_seeded: true,
      created_at: ts,
    });

    const { data: assistantMsg } = await supabase
      .from('messages')
      .insert({
        conversation_id: conv.id,
        role: 'assistant',
        content: s.answer,
        kind: s.missingSkills ? 'jobs' : 'text',
        metadata: s.missingSkills
          ? {
              jobs: [
                {
                  id: 'demo-job-1',
                  title: 'Forward Deployed AI Engineer',
                  company: 'Alumnx Partner Tech',
                  location: 'Hyderabad',
                  url: 'https://alumnx.com',
                  fitScore: 84,
                  missingSkills: s.missingSkills,
                },
              ],
            }
          : {},
        is_seeded: true,
        created_at: ts,
      })
      .select('id')
      .single();

    await supabase.from('usage_events').insert({
      conversation_id: conv.id,
      message_id: assistantMsg?.id ?? null,
      stage: s.missingSkills ? 'resume_parse' : 'chat',
      model: 'gemini-2.5-flash',
      input_tokens: s.inTok,
      output_tokens: s.outTok,
      cost_usd: s.cost,
      latency_ms: 820,
      is_seeded: true,
      created_at: ts,
    });

    await supabase.from('question_logs').insert({
      message_id: assistantMsg?.id,
      conversation_id: conv.id,
      category: s.category,
      answered_from_kb: s.answeredFromKb,
      is_seeded: true,
      created_at: ts,
    });

    if (s.humanRating && assistantMsg) {
      await supabase.from('feedback').insert({
        message_id: assistantMsg.id,
        conversation_id: conv.id,
        rating: s.humanRating,
        is_seeded: true,
        created_at: ts,
      });
    }

    if (s.aiSentiment) {
      await supabase.from('sentiment_evals').insert({
        conversation_id: conv.id,
        sentiment: s.aiSentiment,
        confidence: s.aiConfidence ?? 0.85,
        is_seeded: true,
        created_at: ts,
      });
    }

    if (s.missingSkills) {
      await supabase.from('resume_profiles').insert({
        conversation_id: conv.id,
        skills: ['Python', 'TypeScript', 'React', 'Next.js'],
        self_reported_skills: [],
        summary: 'Full-stack engineer with AI project experience.',
        is_seeded: true,
        created_at: ts,
      });
    }
  }

  console.log(`Seeded ${samples.length} demo conversations successfully.`);
}

if (process.argv.includes('--clean')) {
  cleanSeeded().catch((err) => {
    console.error(err);
    process.exit(1);
  });
} else {
  seed().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
