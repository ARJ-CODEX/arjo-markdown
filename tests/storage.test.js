
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const core = require('../src/core.js');
const storage = require('../src/storage.js');
function tmpFile() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'arjo-test-'));
  return path.join(dir, 'state.json');
}
test('missing file loads empty state', () => {
  assert.deepEqual(storage.loadStateFile(tmpFile()), core.emptyState());
});
test('save then load round-trips normalized state', async () => {
  const file = tmpFile();
  const state = core.normalizeState({ __proto__: { polluted: true }, junk: [1, 2] });
  assert.equal(await storage.saveStateFile(file, state), true);
  assert.deepEqual(storage.loadStateFile(file), state);
  assert.equal({}.polluted, undefined);
});
test('corrupt file is quarantined, not deleted, and loads empty', () => {
  const file = tmpFile();
  fs.writeFileSync(file, '{not json');
  assert.deepEqual(storage.loadStateFile(file), core.emptyState());
  const siblings = fs.readdirSync(path.dirname(file));
  assert.ok(siblings.some((s) => s.includes('.corrupt-')), siblings.join(','));
});
test('save creates parent directories and leaves no temp file', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'arjo-test-'));
  const file = path.join(dir, 'a', 'b', 'state.json');
  assert.equal(await storage.saveStateFile(file, core.emptyState()), true);
  assert.deepEqual(fs.readdirSync(path.dirname(file)), ['state.json']);
});
test('large opened document round-trips in full through the draft (regression)', async () => {
  const file = tmpFile();
  const text = '# Big\n\n' + 'word '.repeat(400000); /* ~2 MB, over the old 1 MB cap */
  assert.equal(await storage.saveStateFile(file, { text, title: 'Big' }), true);
  assert.equal(storage.loadStateFile(file).text, text);
});
