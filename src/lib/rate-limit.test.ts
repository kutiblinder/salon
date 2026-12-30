import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rateLimit } from './rate-limit';

test('rateLimit propušta do limita, zatim odbija u istom prozoru', () => {
  const key = `t-${Date.now()}-${Math.random()}`;
  assert.equal(rateLimit(key, 2, 60_000), true);
  assert.equal(rateLimit(key, 2, 60_000), true);
  assert.equal(rateLimit(key, 2, 60_000), false);
});

test('odbijen zahtev ne produzava zabranu', async () => {
  const key = `t-${Date.now()}-${Math.random()}`;
  assert.equal(rateLimit(key, 1, 40), true);
  assert.equal(rateLimit(key, 1, 40), false);
  await new Promise((resolve) => setTimeout(resolve, 60));
  assert.equal(rateLimit(key, 1, 40), true);
});
