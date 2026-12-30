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
];

function normalizeSkill(s: string): string {
  return s.trim().toLowerCase();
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
  selfReportedSkills: string[] = []
): ScoredJob[] {
  const deduped = deduplicateJobs(jobs);
  const candidateSkills = new Set(
    [...parsed.skills, ...selfReportedSkills].map(normalizeSkill)
  );
  const candidateRoles = parsed.roles.map((r) => r.toLowerCase());

  const scored: ScoredJob[] = deduped.map((job) => {
    const jobSkills = extractSkillsFromJob(job);
    const jobText = `${job.title} ${job.description}`.toLowerCase();

    const matchedSkills: string[] = [];
    const missingSkills: string[] = [];

    if (jobSkills.length > 0) {
      for (const js of jobSkills) {
        const norm = normalizeSkill(js);
        if (
          candidateSkills.has(norm) ||
          Array.from(candidateSkills).some(
            (cs) => cs.includes(norm) || norm.includes(cs)
          )
        ) {
          matchedSkills.push(js);
        } else {
          missingSkills.push(js);
        }
      }
    } else {
      // Fallback: check which candidate skills appear in job text
      for (const cs of [...parsed.skills, ...selfReportedSkills]) {
        if (jobText.includes(normalizeSkill(cs))) {
          matchedSkills.push(cs);
        }
      }
    }

    // 1. Skill overlap score (up to 60 pts; if job lists no skills, treat as neutral 35/60)
    let skillScore = 35;
    if (jobSkills.length > 0) {
      skillScore = Math.round((matchedSkills.length / jobSkills.length) * 60);
    } else if (matchedSkills.length > 0) {
      skillScore = Math.min(60, 30 + matchedSkills.length * 6);
    }

    // 2. Title match score (up to 25 pts)
    const jobTitleLower = job.title.toLowerCase();
    let titleScore = 10;
    if (candidateRoles.length > 0) {
      const hasExactOrPartial = candidateRoles.some((role) => {
        const words = role.split(/\s+/).filter((w) => w.length > 2);
        return (
          jobTitleLower.includes(role) ||
          words.some((w) => jobTitleLower.includes(w))
        );
      });
      if (hasExactOrPartial) titleScore = 25;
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

  return scored.sort((a, b) => b.fitScore - a.fitScore).slice(0, 5);
}
