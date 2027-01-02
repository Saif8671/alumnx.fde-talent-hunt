import type { RawJobListing } from '@/lib/mcp/jobs';
import type { ParsedResume } from '@/lib/resume/parser';

export interface ScoredJob extends RawJobListing {
  fitScore: number;
  matchedSkills: string[];
  missingSkills: string[];
  reason?: string;
}

const COMMON_TECH_SKILLS = [
  'python',
  'typescript',
  'javascript',
  'react',
  'next.js',
  'node.js',
  'sql',
  'postgres',
  'postgresql',
  'docker',
  'kubernetes',
  'aws',
  'gcp',
  'azure',
  'langchain',
  'langgraph',
  'rag',
  'llm',
  'genai',
  'gemini',
  'openai',
  'fastapi',
  'pytorch',
  'tensorflow',
  'machine learning',
  'deep learning',
  'nlp',
  'git',
  'ci/cd',
  'redis',
  'graphql',
  'rest api',
  'pgvector',
  'mcp',
  'agentic ai',
  'prompt engineering',
  'java',
  'pandas',
  'scikit-learn',
];

function inferRoleSkills(title: string): string[] {
  const t = title.toLowerCase();
  if (/data\s*science|ml|machine\s*learning/.test(t)) {
    return ['Python', 'SQL', 'Machine Learning', 'PyTorch', 'Pandas'];
  }
  if (/ai|fde|forward\s*deployed|agent|llm/.test(t)) {
    return ['Python', 'RAG', 'LangGraph', 'Docker', 'SQL'];
  }
  if (/full\s*stack|frontend|react|next/.test(t)) {
    return ['TypeScript', 'React', 'Next.js', 'SQL', 'Docker'];
  }
  return ['Python', 'TypeScript', 'SQL', 'Docker', 'REST API'];
}

function normalizeSkill(s: string): string {
  return s.trim().toLowerCase();
}

const SKILL_ALIASES: Record<string, string> = {
  js: 'javascript',
  ts: 'typescript',
  postgres: 'postgresql',
  node: 'node.js',
  nodejs: 'node.js',
  next: 'next.js',
  nextjs: 'next.js',
  react: 'react',
  reactjs: 'react',
  'react.js': 'react',
  llm: 'llm',
  llms: 'llm',
  'rest apis': 'rest api',
};

function canonicalizeSkill(s: string): string {
  const norm = normalizeSkill(s);
  return SKILL_ALIASES[norm] ?? norm;
}

function skillsMatch(candidateSkill: string, jobSkill: string): boolean {
  const c = canonicalizeSkill(candidateSkill);
  const j = canonicalizeSkill(jobSkill);
  if (c === j) return true;

  // Avoid false positives from 1-2 char skills (e.g. "c" matching "docker", "ai" matching "langchain")
  const shorter = c.length <= j.length ? c : j;
  const longer = c.length <= j.length ? j : c;
  if (shorter.length < 3) return false;

  const escaped = shorter.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(^|[^a-z0-9])${escaped}([^a-z0-9]|$)`).test(longer);
}

function extractSkillsFromJob(job: RawJobListing): string[] {
  const found = new Map<string, string>();
  for (const s of job.skills) {
    const k = normalizeSkill(s);
    if (k) found.set(k, s.trim());
  }

  const text = `${job.title} ${job.description}`.toLowerCase();
  for (const tech of COMMON_TECH_SKILLS) {
    if (text.includes(tech) && !found.has(tech)) {
      found.set(tech, tech);
    }
  }

  return Array.from(found.values());
}

export function deduplicateJobs(jobs: RawJobListing[]): RawJobListing[] {
  const seen = new Set<string>();
  const out: RawJobListing[] = [];

  for (const job of jobs) {
    const key =
      job.url && job.url !== '#'
        ? job.url.toLowerCase()
        : `${job.company.toLowerCase()}::${job.title.toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(job);
  }

  return out;
}

export function scoreAndRankJobs(
  jobs: RawJobListing[],
  parsed: ParsedResume,
  selfReportedSkills: string[] = [],
  limit = 5
): ScoredJob[] {
  const deduped = deduplicateJobs(jobs);
  const candidateSkills = new Set(
    [...parsed.skills, ...selfReportedSkills].map(normalizeSkill)
  );
  const candidateRoles = parsed.roles.map((r) => r.toLowerCase());

  const scored: ScoredJob[] = deduped.map((job) => {
    const rawJobSkills = extractSkillsFromJob(job);
    const jobSkills =
      rawJobSkills.length > 0 ? rawJobSkills : inferRoleSkills(job.title);

    const matchedSkills: string[] = [];
    const missingSkills: string[] = [];

    for (const js of jobSkills) {
      if (
        Array.from(candidateSkills).some((cs) => skillsMatch(cs, js))
      ) {
        matchedSkills.push(js);
      } else {
        missingSkills.push(js);
      }
    }

    // 1. Skill overlap score (up to 60 pts)
    const skillScore = Math.round((matchedSkills.length / jobSkills.length) * 60);

    // 2. Title match score (25 exact, 18 partial word, 10 none)
    const jobTitleLower = job.title.toLowerCase();
    let titleScore = 10;
    if (candidateRoles.length > 0) {
      const hasExact = candidateRoles.some((role) =>
        jobTitleLower.includes(role)
      );
      const hasPartial = candidateRoles.some((role) => {
        const words = role.split(/\s+/).filter((w) => w.length > 2);
        return words.some((w) => jobTitleLower.includes(w));
      });
      if (hasExact) titleScore = 25;
      else if (hasPartial) titleScore = 18;
    }

    // 3. Seniority fit (up to 15 pts; missing info counts as unknown = 10/15, not weakness)
    let seniorityScore = 10;
    if (
      parsed.years_of_experience !== null &&
      typeof job.experienceYears === 'number'
    ) {
      const diff = parsed.years_of_experience - job.experienceYears;
      if (diff >= 0) {
        seniorityScore = 15;
      } else if (diff >= -1.5) {
        seniorityScore = 11;
      } else {
        seniorityScore = 5;
      }
    }

    const fitScore = Math.max(
      1,
      Math.min(100, skillScore + titleScore + seniorityScore)
    );

    return {
      ...job,
      fitScore,
      matchedSkills,
      missingSkills,
    };
  });

  return scored.sort((a, b) => b.fitScore - a.fitScore).slice(0, limit);
}

/**
 * Pick the highest-priority missing skill across ranked jobs, skipping any
 * skills already excluded (e.g. rejected or self-reported).
 */
export function pickNextGapSkill(
  jobs: ScoredJob[],
  excludedSkills: string[] = []
): string | null {
  const excluded = new Set(excludedSkills.map(normalizeSkill));
  for (const job of jobs) {
    for (const skill of job.missingSkills) {
      if (!excluded.has(normalizeSkill(skill))) {
        return skill;
      }
    }
  }
  return null;
}

/**
 * Deterministic fallback reasons when the LLM explanation call fails.
 */
export function buildFallbackJobReasons(
  jobs: ScoredJob[]
): Record<string, string> {
  const reasons: Record<string, string> = {};
  for (const j of jobs) {
    reasons[j.id] =
      j.missingSkills.length > 0
        ? `Matches ${j.matchedSkills.slice(0, 3).join(', ') || 'your profile'}; missing ${j.missingSkills.slice(0, 2).join(', ')}.`
        : `Strong match with your ${j.matchedSkills.slice(0, 3).join(', ') || 'background'}.`;
  }
  return reasons;
}
