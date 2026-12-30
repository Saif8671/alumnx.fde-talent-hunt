import assert from 'node:assert/strict';
import test from 'node:test';

// Inline mirror of matchGapSkillReply regexes for zero-transpile node:test execution
const AFFIRMATIVE_PATTERNS = [
  /^(yes|yeah|yep|yup|ya|sure|definitely|absolutely|of course|indeed|correct|true)$/i,
  /^(yes|yeah|yep|yup|sure),?\s+(i\s+(have|did|do)|used\s+it|a\s+little|some(\s+experience)?|i('ve|'d)?\s+used(\s+it)?)$/i,
  /^(i\s+have(\s+used(\s+it)?)?|i\s+did|i\s+do|i('ve)?\s+used(\s+it)?|used\s+it|a\s+little|some\s+experience|have\s+used\s+it)$/i,
];

const NEGATIVE_PATTERNS = [
  /^(no|nope|nah|never|not\s+yet|not\s+really|none)$/i,
  /^(no|nope|nah),?\s+(i\s+(haven't|have\s+not|didn't|did\s+not|don't|do\s+not)|not\s+yet|never)$/i,
  /^(i\s+(haven't|have\s+not|didn't|did\s+not|don't|do\s+not)(\s+used(\s+it)?)?|haven't\s+used(\s+it)?|have\s+not\s+used(\s+it)?)$/i,
];

function matchGapSkillReply(message) {
  const normalized = message.trim().replace(/[.!]+$/, '').replace(/\s+/g, ' ');
  if (!normalized || normalized.length > 48 || normalized.includes('?')) {
    return null;
  }
  for (const re of AFFIRMATIVE_PATTERNS) {
    if (re.test(normalized)) return 'yes';
  }
  for (const re of NEGATIVE_PATTERNS) {
    if (re.test(normalized)) return 'no';
  }
  return null;
}

const CASES = [
  // Affirmatives
  ['yes', 'yes'],
  ['Yes!', 'yes'],
  ['yeah', 'yes'],
  ['yep', 'yes'],
  ['yup', 'yes'],
  ['sure', 'yes'],
  ['I have', 'yes'],
  ['I did', 'yes'],
  ['I do', 'yes'],
  ['used it', 'yes'],
  ['a little', 'yes'],
  ['some experience', 'yes'],
  ['Yes, I have', 'yes'],
  ['Yeah, used it', 'yes'],
  // Negatives
  ['no', 'no'],
  ['nope', 'no'],
  ['not yet', 'no'],
  ['never', 'no'],
  ['I have not', 'no'],
  ["I haven't", 'no'],
  ['No, not yet', 'no'],
  // Tricky / KB questions that MUST return null
  ['Yes, how much does the course cost?', null],
  ['No, when does the next cohort start?', null],
  ['Yes I have used it and also tell me about Hyderabad campus', null],
  ['What is the AI FDE Accelerator?', null],
  ['', null],
];

test('matchGapSkillReply handles 26 affirmative, negative, and tricky phrases', () => {
  for (const [input, expected] of CASES) {
    assert.equal(
      matchGapSkillReply(input),
      expected,
      `Failed for input: "${input}"`
    );
  }
});
