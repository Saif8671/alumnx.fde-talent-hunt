import assert from 'node:assert/strict';
import test from 'node:test';
import { matchGapSkillReply } from '../src/lib/resume/gap-reply.ts';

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

test('matchGapSkillReply matches replies naming the pending gap skill', () => {
  assert.equal(matchGapSkillReply('Yes, I have used Docker', 'Docker'), 'yes');
  assert.equal(matchGapSkillReply('I have used Next.js', 'Next.js'), 'yes');
  assert.equal(matchGapSkillReply("No, I haven't used Docker", 'Docker'), 'no');
  assert.equal(matchGapSkillReply('Yes, I have used Python', 'Docker'), null);
});
