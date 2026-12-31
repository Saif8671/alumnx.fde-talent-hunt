import assert from 'node:assert/strict';
import test from 'node:test';
import { scoreAndRankJobs } from '../src/lib/jobs/scoring.ts';

test('scoreAndRankJobs differentiates roles and populates missingSkills when job.skills is empty', () => {
  const parsed = {
    skills: ['Python', 'FastAPI', 'RAG', 'SQL', 'Docker'],
    years_of_experience: 4,
    education: ['B.Tech CS'],
    domains: ['AI'],
    roles: ['Forward Deployed Engineer', 'AI Engineer'],
    summary: 'AI engineer with Python and RAG.',
  };

  const jobs = [
    {
      id: 'j1',
      title: 'Forward Deployed Engineer - AI',
      company: 'Alumnx Partner',
      location: 'Hyderabad',
      url: 'https://alumnx.com/jobs/1',
      description: 'Build agentic systems.',
      skills: [],
      experienceYears: 2,
    },
    {
      id: 'j2',
      title: 'Founding Engineer',
      company: 'Alumnx Partner',
      location: 'Remote',
      url: 'https://alumnx.com/jobs/2',
      description: 'Build web apps.',
      skills: [],
      experienceYears: 2,
    },
  ];

  const ranked = scoreAndRankJobs(jobs, parsed, []);
  assert.equal(ranked[0].id, 'j1');
  assert.ok(ranked[0].fitScore > ranked[1].fitScore, 'Exact role + AI skills should outscore generic Founding Engineer');
  assert.ok(ranked[0].missingSkills.includes('LangGraph'), 'Should identify LangGraph as a missing skill');

  // Confirming LangGraph as self-reported should raise j1 score
  const reranked = scoreAndRankJobs(jobs, parsed, ['LangGraph']);
  assert.ok(reranked[0].fitScore > ranked[0].fitScore, 'Self-reported LangGraph should increase fitScore');
});
