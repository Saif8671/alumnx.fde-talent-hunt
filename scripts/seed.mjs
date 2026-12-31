/**
 * Seed script for Alumnx AI Assistant Analytics Dashboard.
 * Marks all inserted rows with is_seeded = true so they can be cleanly deleted.
 *
 * Usage:
 *   node --env-file=.env scripts/seed.mjs
 *   node --env-file=.env scripts/seed.mjs --clean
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

  // 13 realistic conversations: 10 answered/resume + 3 genuinely out-of-KB (23.1% unanswered, 0% alerts)
  const samples = [
    {
      daysAgo: 5,
      deviceId: 'demo-device-01',
      title: 'AI FDE Accelerator dates',
      question: 'When does the AI FDE Accelerator run?',
      answer: 'The AI FDE Accelerator runs from 18 Jan to 26 Feb 2027 (6-week live program).',
      category: 'Admission and Cohorts',
      answeredFromKb: true,
      bestSimilarity: 0.7275,
      humanRating: 'happy',
      aiSentiment: null,
      stages: [
        { stage: 'kb_embed', model: 'gemini-embedding-001', inTok: 11, outTok: 0, cost: 0.00000165 },
        { stage: 'kb_answer', model: 'gemini-3.1-flash-lite', inTok: 1750, outTok: 52, cost: 0.0001958 },
        { stage: 'classify', model: 'gemini-3.1-flash-lite', inTok: 184, outTok: 22, cost: 0.0000272 },
      ],
    },
    {
      daysAgo: 5,
      deviceId: 'demo-device-01',
      title: 'Program fees & plans',
      question: 'What are the program fees and plans?',
      answer: 'Standard Plan is ₹20,060 (incl. GST) and With Placement Support is ₹25,000 (incl. GST).',
      category: 'Programs and Courses',
      answeredFromKb: true,
      bestSimilarity: 0.6802,
      humanRating: 'happy',
      aiSentiment: null,
      stages: [
        { stage: 'kb_rewrite', model: 'gemini-3.1-flash-lite', inTok: 165, outTok: 18, cost: 0.0000237 },
        { stage: 'kb_embed', model: 'gemini-embedding-001', inTok: 12, outTok: 0, cost: 0.0000018 },
        { stage: 'kb_answer', model: 'gemini-3.1-flash-lite', inTok: 1820, outTok: 78, cost: 0.0002132 },
        { stage: 'classify', model: 'gemini-3.1-flash-lite', inTok: 180, outTok: 21, cost: 0.0000264 },
      ],
    },
    {
      daysAgo: 4,
      deviceId: 'demo-device-02',
      title: 'Hyderabad office location',
      question: 'Where is Alumnx AI Labs located?',
      answer: '5th Floor, CS Coworking Spaces, Whitefields, Kondapur, Hyderabad, Telangana 500084.',
      category: 'Others',
      answeredFromKb: true,
      bestSimilarity: 0.7519,
      humanRating: null,
      aiSentiment: 'happy',
      aiConfidence: 0.92,
      stages: [
        { stage: 'kb_embed', model: 'gemini-embedding-001', inTok: 10, outTok: 0, cost: 0.0000015 },
        { stage: 'kb_answer', model: 'gemini-3.1-flash-lite', inTok: 1640, outTok: 45, cost: 0.000182 },
        { stage: 'classify', model: 'gemini-3.1-flash-lite', inTok: 175, outTok: 20, cost: 0.0000255 },
        { stage: 'sentiment', model: 'gemini-3.1-flash-lite', inTok: 166, outTok: 21, cost: 0.000025 },
      ],
    },
    {
      daysAgo: 4,
      deviceId: 'demo-device-03',
      title: 'Founder background',
      question: 'Who founded Alumnx AI Labs and what is his background?',
      answer: 'Vijender Pochampally (B.Tech IIT Guwahati, MBA Symbiosis Pune, 20+ years in technology).',
      category: 'Career Guidance',
      answeredFromKb: true,
      bestSimilarity: 0.7566,
      humanRating: 'happy',
      aiSentiment: null,
      stages: [
        { stage: 'kb_embed', model: 'gemini-embedding-001', inTok: 14, outTok: 0, cost: 0.0000021 },
        { stage: 'kb_answer', model: 'gemini-3.1-flash-lite', inTok: 1790, outTok: 65, cost: 0.000205 },
        { stage: 'classify', model: 'gemini-3.1-flash-lite', inTok: 185, outTok: 22, cost: 0.0000273 },
      ],
    },
    {
      daysAgo: 3,
      deviceId: 'demo-device-04',
      title: 'FDE Talent Hunt details',
      question: 'What is the Alumnx AI FDE Talent Hunt?',
      answer: 'A free, solo, one-week challenge to build an AI agent; top performers win a paid internship or personal referral.',
      category: 'Talent Hunt',
      answeredFromKb: true,
      bestSimilarity: 0.7805,
      humanRating: null,
      aiSentiment: 'happy',
      aiConfidence: 0.89,
      stages: [
        { stage: 'kb_embed', model: 'gemini-embedding-001', inTok: 11, outTok: 0, cost: 0.00000165 },
        { stage: 'kb_answer', model: 'gemini-3.1-flash-lite', inTok: 1880, outTok: 84, cost: 0.0002216 },
        { stage: 'classify', model: 'gemini-3.1-flash-lite', inTok: 182, outTok: 21, cost: 0.0000266 },
        { stage: 'sentiment', model: 'gemini-3.1-flash-lite', inTok: 168, outTok: 20, cost: 0.0000248 },
      ],
    },
    {
      daysAgo: 3,
      deviceId: 'demo-device-05',
      title: 'March 2027 cohort inquiry',
      question: 'Can I join an AI FDE Accelerator cohort in March 2027?',
      answer: 'I could not find that in the Alumnx Knowledge Base.',
      category: 'Admission and Cohorts',
      answeredFromKb: false,
      bestSimilarity: 0.7289,
      humanRating: 'neutral',
      aiSentiment: null,
      stages: [
        { stage: 'kb_embed', model: 'gemini-embedding-001', inTok: 13, outTok: 0, cost: 0.00000195 },
        { stage: 'kb_answer', model: 'gemini-3.1-flash-lite', inTok: 1720, outTok: 22, cost: 0.0001808 },
        { stage: 'classify', model: 'gemini-3.1-flash-lite', inTok: 190, outTok: 22, cost: 0.0000278 },
      ],
    },
    {
      daysAgo: 2,
      deviceId: 'demo-device-02',
      title: 'Week 1 curriculum topics',
      question: 'What topics are covered in Week 1?',
      answer: 'Week 1 covers the AI FDE role, Generative AI & LLM foundations, prompting, and evaluation.',
      category: 'Programs and Courses',
      answeredFromKb: true,
      bestSimilarity: 0.6288,
      humanRating: null,
      aiSentiment: 'happy',
      aiConfidence: 0.88,
      stages: [
        { stage: 'kb_embed', model: 'gemini-embedding-001', inTok: 10, outTok: 0, cost: 0.0000015 },
        { stage: 'kb_answer', model: 'gemini-3.1-flash-lite', inTok: 1690, outTok: 70, cost: 0.000197 },
        { stage: 'classify', model: 'gemini-3.1-flash-lite', inTok: 178, outTok: 21, cost: 0.0000262 },
        { stage: 'sentiment', model: 'gemini-3.1-flash-lite', inTok: 160, outTok: 21, cost: 0.0000244 },
      ],
    },
    {
      daysAgo: 2,
      deviceId: 'demo-device-06',
      title: 'PhD in Robotics inquiry',
      question: 'Does Alumnx offer a PhD program in Robotics?',
      answer: 'I could not find that in the Alumnx Knowledge Base.',
      category: 'Programs and Courses',
      answeredFromKb: false,
      bestSimilarity: 0.6719,
      humanRating: null,
      aiSentiment: 'neutral',
      aiConfidence: 0.84,
      stages: [
        { stage: 'kb_embed', model: 'gemini-embedding-001', inTok: 11, outTok: 0, cost: 0.00000165 },
        { stage: 'kb_answer', model: 'gemini-3.1-flash-lite', inTok: 1680, outTok: 20, cost: 0.000176 },
        { stage: 'classify', model: 'gemini-3.1-flash-lite', inTok: 184, outTok: 22, cost: 0.0000272 },
        { stage: 'sentiment', model: 'gemini-3.1-flash-lite', inTok: 165, outTok: 20, cost: 0.0000245 },
      ],
    },
    {
      daysAgo: 2,
      deviceId: 'demo-device-07',
      title: 'Resume: aarav_ai_engineer.pdf',
      question: 'Uploaded resume: aarav_ai_engineer.pdf',
      answer: 'I analyzed your resume and found 5 top matching roles. I do not see LangGraph on your resume. Have you used it?',
      category: 'Job Opportunities',
      answeredFromKb: true,
      bestSimilarity: 0.71,
      humanRating: 'happy',
      aiSentiment: null,
      missingSkills: ['LangGraph', 'Kubernetes', 'AWS'],
      selfReportedSkills: ['LangGraph'],
      jobClick: true,
      stages: [
        { stage: 'resume_parse', model: 'gemini-3.1-flash-lite', inTok: 698, outTok: 193, cost: 0.000147 },
        { stage: 'job_explain', model: 'gemini-3.1-flash-lite', inTok: 1731, outTok: 302, cost: 0.0002939 },
        { stage: 'job_rerank', model: 'gemini-3.1-flash-lite', inTok: 1690, outTok: 260, cost: 0.000273 },
      ],
    },
    {
      daysAgo: 1,
      deviceId: 'demo-device-08',
      title: 'US student visa sponsorship',
      question: 'Does Alumnx provide student visa sponsorship for the US?',
      answer: 'I could not find that in the Alumnx Knowledge Base.',
      category: 'Admission and Cohorts',
      answeredFromKb: false,
      bestSimilarity: 0.6637,
      humanRating: 'not_happy',
      aiSentiment: null,
      stages: [
        { stage: 'kb_embed', model: 'gemini-embedding-001', inTok: 12, outTok: 0, cost: 0.0000018 },
        { stage: 'kb_answer', model: 'gemini-3.1-flash-lite', inTok: 1710, outTok: 22, cost: 0.0001798 },
        { stage: 'classify', model: 'gemini-3.1-flash-lite', inTok: 186, outTok: 22, cost: 0.0000274 },
      ],
    },
    {
      daysAgo: 1,
      deviceId: 'demo-device-09',
      title: 'Registration steps',
      question: 'How do students apply or register?',
      answer: 'Fill out the registration form with your name, phone, email, LinkedIn, and previous project details.',
      category: 'Admission and Cohorts',
      answeredFromKb: true,
      bestSimilarity: 0.64,
      humanRating: null,
      aiSentiment: 'happy',
      aiConfidence: 0.9,
      stages: [
        { stage: 'kb_embed', model: 'gemini-embedding-001', inTok: 10, outTok: 0, cost: 0.0000015 },
        { stage: 'kb_answer', model: 'gemini-3.1-flash-lite', inTok: 1660, outTok: 58, cost: 0.0001892 },
        { stage: 'classify', model: 'gemini-3.1-flash-lite', inTok: 180, outTok: 21, cost: 0.0000264 },
        { stage: 'sentiment', model: 'gemini-3.1-flash-lite', inTok: 162, outTok: 21, cost: 0.0000246 },
      ],
    },
    {
      daysAgo: 1,
      deviceId: 'demo-device-10',
      title: 'Resume: priya_fullstack.pdf',
      question: 'Uploaded resume: priya_fullstack.pdf',
      answer: 'I analyzed your resume and found 5 top matching roles. I do not see Docker on your resume. Have you used it?',
      category: 'Job Opportunities',
      answeredFromKb: true,
      bestSimilarity: 0.69,
      humanRating: null,
      aiSentiment: 'happy',
      aiConfidence: 0.87,
      missingSkills: ['Docker', 'FastAPI', 'LangChain'],
      selfReportedSkills: [],
      jobClick: true,
      stages: [
        { stage: 'resume_parse', model: 'gemini-3.1-flash-lite', inTok: 720, outTok: 185, cost: 0.000146 },
        { stage: 'job_explain', model: 'gemini-3.1-flash-lite', inTok: 1710, outTok: 295, cost: 0.000289 },
      ],
    },
    {
      daysAgo: 0,
      deviceId: 'demo-device-11',
      title: 'Target audience for Accelerator',
      question: 'Who is the AI FDE Accelerator designed for?',
      answer: 'Engineers with 1 to 8 years of experience looking to move into AI and Forward Deployed Engineer roles.',
      category: 'Career Guidance',
      answeredFromKb: true,
      bestSimilarity: 0.7223,
      humanRating: 'happy',
      aiSentiment: null,
      stages: [
        { stage: 'kb_embed', model: 'gemini-embedding-001', inTok: 11, outTok: 0, cost: 0.00000165 },
        { stage: 'kb_answer', model: 'gemini-3.1-flash-lite', inTok: 1740, outTok: 56, cost: 0.0001964 },
        { stage: 'classify', model: 'gemini-3.1-flash-lite', inTok: 182, outTok: 22, cost: 0.000027 },
      ],
    },
  ];

  for (const s of samples) {
    const ts = new Date(now - s.daysAgo * dayMs).toISOString();
    const { data: conv, error: convErr } = await supabase
      .from('conversations')
      .insert({
        device_id: s.deviceId,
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
                  id: `demo-job-${conv.id.slice(0, 6)}`,
                  title: 'AI Automation Engineer',
                  company: 'Alumnx Partner',
                  location: 'Hyderabad / Remote',
                  url: 'https://alumnx.com/jobs',
                  fitScore: 88,
                  missingSkills: s.missingSkills,
                },
              ],
            }
          : { bestSimilarity: s.bestSimilarity },
        is_seeded: true,
        created_at: ts,
      })
      .select('id')
      .single();

    for (const st of s.stages) {
      await supabase.from('usage_events').insert({
        conversation_id: conv.id,
        message_id: assistantMsg?.id ?? null,
        stage: st.stage,
        model: st.model,
        input_tokens: st.inTok,
        output_tokens: st.outTok,
        cost_usd: st.cost,
        latency_ms: st.stage === 'kb_embed' ? 120 : 680,
        estimated: false,
        is_seeded: true,
        created_at: ts,
      });
    }

    await supabase.from('question_logs').insert({
      message_id: assistantMsg?.id,
      conversation_id: conv.id,
      category: s.category,
      answered_from_kb: s.answeredFromKb,
      question_text: s.question,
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
        confidence: s.aiConfidence ?? 0.88,
        is_seeded: true,
        created_at: ts,
      });
    }

    if (s.missingSkills) {
      await supabase.from('resume_profiles').insert({
        conversation_id: conv.id,
        skills: ['Python', 'TypeScript', 'SQL', 'FastAPI'],
        self_reported_skills: s.selfReportedSkills ?? [],
        summary: 'Software engineer with production AI and web experience.',
        is_seeded: true,
        created_at: ts,
      });
    }

    if (s.jobClick) {
      await supabase.from('conversion_events').insert({
        conversation_id: conv.id,
        event_type: 'job_click',
        metadata: { jobTitle: 'AI Automation Engineer' },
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
