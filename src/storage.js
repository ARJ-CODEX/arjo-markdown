'use strict';
/* Atomic JSON state storage: temp file in same dir, fsync, rename, read-back.
   Corrupt files are quarantined (renamed .corrupt-<ts>), never deleted. */
const fs = require('fs');
const path = require('path');
const core = require('./core.js');
function loadStateFile(file) {
  let text;
  try { text = fs.readFileSync(file, 'utf8'); } catch (_) { return core.emptyState(); }
  try { return core.normalizeState(JSON.parse(text)); }
  catch (_) {
    try { fs.renameSync(file, file + '.corrupt-' + Date.now()); } catch (_) { /* keep original */ }
    return core.emptyState();
  }
}
async function saveStateFile(file, state) {
  const payload = JSON.stringify(core.normalizeState(state));
  const tmp = file + '.tmp-' + process.pid + '-' + Date.now() + '-' + Math.random().toString(36).slice(2);
  try {
    await fs.promises.mkdir(path.dirname(file), { recursive: true });
    const handle = await fs.promises.open(tmp, 'w', 0o600);
    try { await handle.writeFile(payload); await handle.sync(); }
    finally { await handle.close(); }
    await fs.promises.rename(tmp, file);
    const written = await fs.promises.readFile(file, 'utf8');
    return written === payload;
  } catch (_) {
    try { await fs.promises.unlink(tmp); } catch (_) { /* already gone */ }
    return false;
  }
}
module.exports = { loadStateFile, saveStateFile };
