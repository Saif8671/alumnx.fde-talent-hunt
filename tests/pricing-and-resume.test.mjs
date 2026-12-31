import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateCostUsd,
  getUsdToInrRate,
  usdToInr,
} from '../src/lib/config/pricing.ts';

test('getUsdToInrRate defaults to 85 and respects valid env override', () => {
  const prev = process.env.USD_TO_INR_RATE;
  try {
    delete process.env.USD_TO_INR_RATE;
    assert.equal(getUsdToInrRate(), 85);

    process.env.USD_TO_INR_RATE = '87.5';
    assert.equal(getUsdToInrRate(), 87.5);
    assert.equal(usdToInr(2), 175);

    process.env.USD_TO_INR_RATE = 'invalid';
    assert.equal(getUsdToInrRate(), 85);
  } finally {
    if (prev === undefined) delete process.env.USD_TO_INR_RATE;
    else process.env.USD_TO_INR_RATE = prev;
  }
});

test('calculateCostUsd computes gemini-3.1-flash-lite and embedding costs accurately', () => {
  const chatCost = calculateCostUsd('gemini-3.1-flash-lite', 1_000_000, 1_000_000);
  assert.equal(chatCost, 0.5);

  const embedCost = calculateCostUsd('gemini-embedding-001', 1_000_000, 0);
  assert.equal(embedCost, 0.15);
});
