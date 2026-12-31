export type GapReplyMatch = 'yes' | 'no' | null;

const AFFIRMATIVE_PATTERNS: RegExp[] = [
  /^(yes|yeah|yep|yup|ya|sure|definitely|absolutely|of course|indeed|correct|true)$/i,
  /^(yes|yeah|yep|yup|sure),?\s+(i\s+(have|did|do)|used\s+it|a\s+little|some(\s+experience)?|i('ve|'d)?\s+used(\s+it)?)$/i,
  /^(i\s+have(\s+used(\s+it)?)?|i\s+did|i\s+do|i('ve)?\s+used(\s+it)?|used\s+it|a\s+little|some\s+experience|have\s+used\s+it)$/i,
];

const NEGATIVE_PATTERNS: RegExp[] = [
  /^(no|nope|nah|never|not\s+yet|not\s+really|none)$/i,
  /^(no|nope|nah),?\s+(i\s+(haven't|have\s+not|didn't|did\s+not|don't|do\s+not)|not\s+yet|never)$/i,
  /^(i\s+(haven't|have\s+not|didn't|did\s+not|don't|do\s+not)(\s+used(\s+it)?)?|haven't\s+used(\s+it)?|have\s+not\s+used(\s+it)?)$/i,
];

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Match short, unambiguous affirmative or negative replies to a gap-skill question.
 * Returns null for anything longer or containing a question/unrelated clause.
 */
export function matchGapSkillReply(
  message: string,
  expectedSkill?: string
): GapReplyMatch {
  const normalized = message
    .trim()
    .replace(/[.!]+$/, '')
    .replace(/\s+/g, ' ');

  if (!normalized || normalized.length > 64 || normalized.includes('?')) {
    return null;
  }

  for (const re of AFFIRMATIVE_PATTERNS) {
    if (re.test(normalized)) return 'yes';
  }

  for (const re of NEGATIVE_PATTERNS) {
    if (re.test(normalized)) return 'no';
  }

  if (expectedSkill && expectedSkill.trim()) {
    const skillPattern = escapeRegExp(expectedSkill.trim());
    const skillYes = new RegExp(
      `^(?:(?:yes|yeah|yep|yup|sure),?\\s+)?(?:i(?:'ve|'d|\\s+have)\\s+)?used\\s+${skillPattern}$`,
      'i'
    );
    if (skillYes.test(normalized)) return 'yes';

    const skillNo = new RegExp(
      `^(?:(?:no|nope|nah),?\\s+)?(?:i\\s+(?:haven't|have\\s+not|didn't|did\\s+not)\\s+used)\\s+${skillPattern}$`,
      'i'
    );
    if (skillNo.test(normalized)) return 'no';
  }

  return null;
}
