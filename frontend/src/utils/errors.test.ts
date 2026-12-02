import test from 'node:test';
import assert from 'node:assert/strict';
import { isChunkLoadError } from './errors';

test('recognises failed page downloads from Chrome, Firefox and Safari', () => {
  assert.equal(isChunkLoadError(new TypeError('Failed to fetch dynamically imported module: https://x/assets/A-1.js')), true);
  assert.equal(isChunkLoadError(new TypeError('error loading dynamically imported module: https://x/assets/A-1.js')), true);
  assert.equal(isChunkLoadError(new TypeError('Importing a module script failed.')), true);
  assert.equal(isChunkLoadError(new Error('Unable to preload CSS for /assets/A.css')), true);
});

test('does not mistake ordinary render errors for download failures', () => {
  assert.equal(isChunkLoadError(new TypeError("Cannot read properties of undefined (reading 'map')")), false);
  assert.equal(isChunkLoadError(new Error('Boom')), false);
  assert.equal(isChunkLoadError(undefined), false);
  assert.equal(isChunkLoadError(null), false);
});
