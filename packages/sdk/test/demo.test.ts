import assert from 'node:assert/strict';
import { test } from 'node:test';
import { sidesWithoutSlot } from '../src/demo.ts';
import { assertPolicy, type Quote } from '../src/hedge.ts';
import type { Slot } from '../src/types.ts';

const slot = (optionType: 'CALL' | 'PUT', otmPercent: number, status: Slot['status'] = 'AVAILABLE') =>
  ({ optionType, otmPercent, status }) as Slot;

test('a side needs a slot when none is open within 5% of spot', () => {
  assert.deepEqual(sidesWithoutSlot([slot('CALL', 0.3), slot('PUT', 3.4)]), []);
  assert.deepEqual(sidesWithoutSlot([slot('CALL', 0.3), slot('PUT', 6)]), ['PUT']);
  assert.deepEqual(sidesWithoutSlot([slot('CALL', 0.3, 'LOCKED'), slot('PUT', 1, 'CLOSED')]), ['CALL', 'PUT']);
});

test('the ENS policy fails closed when a named buyer cannot be resolved', () => {
  const quote = (ensError: string | null) =>
    ({ ensCompliance: { buyerEns: 'macro-01.agents.vise.eth', ensError, withinSpendingCap: null, ensip28Wallets: [] } }) as unknown as Quote;
  assert.throws(() => assertPolicy(quote('timeout'), null), { code: 'ENS_UNAVAILABLE' });
  assert.doesNotThrow(() => assertPolicy(quote(null), null));
});
