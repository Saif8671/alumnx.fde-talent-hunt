import test from 'node:test';
import assert from 'node:assert/strict';
import { sanitizeQuestionText } from '../src/lib/privacy.ts';

test('sanitizeQuestionText redacts emails and phone numbers', () => {
  const input = 'Contact me at alice.dev@example.com or +91 98765-43210 for details.';
  const out = sanitizeQuestionText(input);
  assert.equal(out, 'Contact me at [email] or [phone] for details.');
});

test('sanitizeQuestionText normalizes whitespace and truncates long text', () => {
  const longText = 'Hello   world   ' + 'x'.repeat(250);
  const out = sanitizeQuestionText(longText, 50);
  assert.equal(out.length, 50);
  assert.ok(out.endsWith('...'));
});
