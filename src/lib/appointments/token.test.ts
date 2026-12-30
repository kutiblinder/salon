import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hashManageToken, isWellFormedToken, manageToken } from './token';

test('token se izvodi iz ID-a termina i tajnog kljuca', () => {
  const previous = process.env.BETTER_AUTH_SECRET;
  try {
    process.env.BETTER_AUTH_SECRET = 'kljuc-a';
    const token = manageToken('1');
    assert.ok(isWellFormedToken(token));
    assert.equal(manageToken('1'), token);
    assert.notEqual(manageToken('2'), token);
    assert.match(hashManageToken(token), /^[0-9a-f]{64}$/);
    process.env.BETTER_AUTH_SECRET = 'kljuc-b';
    assert.notEqual(manageToken('1'), token);
    delete process.env.BETTER_AUTH_SECRET;
    assert.throws(() => manageToken('1'), /BETTER_AUTH_SECRET/);
  } finally {
    if (previous === undefined) delete process.env.BETTER_AUTH_SECRET;
    else process.env.BETTER_AUTH_SECRET = previous;
  }
});

test('isWellFormedToken odbija sve sto nije 43 base64url znaka', () => {
  assert.equal(isWellFormedToken(''), false);
  assert.equal(isWellFormedToken('a'.repeat(42)), false);
  assert.equal(isWellFormedToken('a'.repeat(44)), false);
  assert.equal(isWellFormedToken(`${'a'.repeat(42)}/`), false);
  assert.equal(isWellFormedToken('a'.repeat(43)), true);
});
