import assert from 'node:assert/strict';
import test from 'node:test';
import { sumUsageEvents } from '../src/lib/usage/totals.ts';

test('header total equals sum of per-answer and stage usage_events for a conversation', () => {
  const usageEvents = [
    { message_id: 'msg-1', stage: 'kb_rewrite', input_tokens: 180, output_tokens: 20, cost_usd: 0.000026 },
    { message_id: 'msg-1', stage: 'kb_embed', input_tokens: 15, output_tokens: 0, cost_usd: 0.00000225 },
    { message_id: 'msg-1', stage: 'kb_answer', input_tokens: 1800, output_tokens: 80, cost_usd: 0.000212 },
    { message_id: 'msg-1', stage: 'classify', input_tokens: 150, output_tokens: 20, cost_usd: 0.000023 },
    { message_id: 'msg-1', stage: 'sentiment', input_tokens: 300, output_tokens: 20, cost_usd: 0.000038 },
    { message_id: 'msg-2', stage: 'resume_parse', input_tokens: 1200, output_tokens: 150, cost_usd: 0.00018 },
    { message_id: 'msg-2', stage: 'job_explain', input_tokens: 900, output_tokens: 120, cost_usd: 0.000138 },
  ];

  const headerTotals = sumUsageEvents(usageEvents);

  const byMsg = new Map();
  for (const ev of usageEvents) {
    const prev = byMsg.get(ev.message_id) ?? [];
    prev.push(ev);
    byMsg.set(ev.message_id, prev);
  }

  let perAnswerInputSum = 0;
  let perAnswerOutputSum = 0;
  let perAnswerCostSum = 0;
  for (const evs of byMsg.values()) {
    const msgSum = sumUsageEvents(evs);
    perAnswerInputSum += msgSum.inputTokens;
    perAnswerOutputSum += msgSum.outputTokens;
    perAnswerCostSum = Number((perAnswerCostSum + msgSum.costUsd).toFixed(8));
  }

  assert.equal(headerTotals.inputTokens, perAnswerInputSum);
  assert.equal(headerTotals.outputTokens, perAnswerOutputSum);
  assert.equal(headerTotals.costUsd, perAnswerCostSum);
  assert.equal(headerTotals.inputTokens + headerTotals.outputTokens, 4955);
});
