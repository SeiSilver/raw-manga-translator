import test from 'node:test';
import assert from 'node:assert/strict';
import { keyInfo, limitRows } from '../extension/lib/router.js';

const key = { free_model_daily_requests: { used: 6, limit: 50, remaining: 44 }, limit: null, limit_remaining: null, limit_reset: null, effective_budget: null, usage_daily: 0, usage_monthly: 0.0042 };
const row = (more, name = 'Spending limit') => limitRows({ ...key, ...more }, '07:00').find((r) => r.name === name);
test('free requests today', () => {
  assert.deepEqual(row({}, 'Free requests today'), { name: 'Free requests today', text: '6 of 50 used, 44 left. Starts again at 07:00.', brief: '44 of 50 left', used: 6, max: 50, state: '' });
  const out = row({ free_model_daily_requests: { used: 1004, limit: 1000, remaining: -4 } }, 'Free requests today');
  assert.match(out.text, /1,004 of 1,000 used, 0 left/); assert.equal(out.state, 'out');
});
test('tells a missing spending limit from one that is set or used up', () => {
  assert.match(row({}).text, /^Not set\./); assert.equal(row({}).state, 'warn');
  assert.deepEqual(row({ limit: 5, limit_remaining: 3.5, limit_reset: 'monthly' }), { name: 'Spending limit', text: '$1.50 of $5.00 used. Starts again monthly.', brief: '$3.50 of $5.00 left', used: 1.5, max: 5, state: '' });
  assert.equal(row({ limit: 5, limit_remaining: 0 }).state, 'out');
  assert.match(row({ limit: 0, limit_remaining: 0 }).text, /\$0\.00 of \$0\.00/, 'a limit of 0 is a limit');
  assert.match(row({ effective_budget: { limit_usd: 10, spend_usd: 2, remaining_usd: 8 } }).text, /workspace allows \$10\.00/);
  assert.equal(row({}, 'Spent with this key').text, '$0.00 today, $0.0042 this month');
});
test('a rejected key and a lost connection are told apart', async () => {
  globalThis.fetch = async () => new Response('{}', { status: 401 });
  await assert.rejects(keyInfo('x'), /does not accept this key/);
  globalThis.fetch = async () => { throw new TypeError('Failed to fetch'); };
  await assert.rejects(keyInfo('x'), /Could not reach/);
});
