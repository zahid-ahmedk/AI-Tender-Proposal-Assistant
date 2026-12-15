import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { clearToken, getToken, notifyUnauthorized, onUnauthorized, setToken } from './session';

const g = globalThis as { sessionStorage?: unknown };

function fakeStorage() {
  const data = new Map<string, string>();
  return {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
    removeItem: (k: string) => void data.delete(k),
  };
}

afterEach(() => {
  delete g.sessionStorage;
});

test('the token is stored for the tab and can be cleared', () => {
  g.sessionStorage = fakeStorage();
  assert.equal(getToken(), null);
  setToken('abc');
  assert.equal(getToken(), 'abc');
  clearToken();
  assert.equal(getToken(), null);
});

test('storage that is missing or throws never crashes the app', () => {
  assert.equal(getToken(), null); // no sessionStorage at all
  g.sessionStorage = {
    getItem: () => { throw new Error('blocked'); },
    setItem: () => { throw new Error('blocked'); },
    removeItem: () => { throw new Error('blocked'); },
  };
  assert.equal(getToken(), null);
  assert.doesNotThrow(() => setToken('x'));
  assert.doesNotThrow(() => clearToken());
});

test('a rejected session clears the token and tells every listener once; stopped listeners are not called', () => {
  g.sessionStorage = fakeStorage();
  setToken('abc');
  let heard = 0;
  let stoppedHeard = 0;
  const stopA = onUnauthorized(() => heard++);
  const stopB = onUnauthorized(() => stoppedHeard++);
  stopB();
  notifyUnauthorized();
  assert.equal(getToken(), null);
  assert.deepEqual([heard, stoppedHeard], [1, 0]);
  stopA();
  notifyUnauthorized();
  assert.equal(heard, 1);
});
