
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const afterPack = require('../scripts/after-pack.js').default;
function mode(p) { return fs.statSync(p).mode & 0o7777; }
test('after-pack keeps chrome-sandbox setuid 4755, others 755/644, dirs 755 (regression)', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'arjo-pack-'));
  const sub = path.join(root, 'resources');
  fs.mkdirSync(sub);
  const sandbox = path.join(root, 'chrome-sandbox');
  const exec = path.join(root, 'arjo-markdown');
  const data = path.join(sub, 'app.asar');
  fs.writeFileSync(sandbox, 'sandbox');
  fs.writeFileSync(exec, 'binary');
  fs.writeFileSync(data, 'data');
  /* Restrictive-umask starting modes, sandbox already setuid. */
  fs.chmodSync(root, 0o700);
  fs.chmodSync(sub, 0o770);
  fs.chmodSync(sandbox, 0o4755);
  fs.chmodSync(exec, 0o700);
  fs.chmodSync(data, 0o600);
  await afterPack({ appOutDir: root });
  assert.equal(mode(sandbox), 0o4755, 'chrome-sandbox must keep setuid');
  assert.equal(mode(exec), 0o755);
  assert.equal(mode(data), 0o644);
  assert.equal(mode(root), 0o755);
  assert.equal(mode(sub), 0o755);
  /* Even if the sandbox helper arrives without setuid, it is restored. */
  fs.chmodSync(sandbox, 0o755);
  await afterPack({ appOutDir: root });
  assert.equal(mode(sandbox), 0o4755);
  fs.rmSync(root, { recursive: true, force: true });
});
