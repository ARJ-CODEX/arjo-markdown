
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'src/index.html'), 'utf8');
const main = fs.readFileSync(path.join(root, 'main.js'), 'utf8');
const renderer = fs.readFileSync(path.join(root, 'src/renderer.js'), 'utf8');
test('CSP blocks network and inline script', () => {
  assert.match(html, /connect-src 'none'/);
  assert.match(html, /script-src 'self'/);
  assert.doesNotMatch(html, /<script(?![^>]*src=)/);
});
test('A.R.J links in menu and footer, copyright without year, no By line', () => {
  assert.equal((html.match(/class="arj-links"/g) || []).length, 2);
  assert.equal((html.match(/arj-copy">© A\.R\.J</g) || []).length, 2);
  assert.doesNotMatch(html + renderer + main, /By A\.R\.J/);
  for (const url of ['https://github.com/ARJ-CODEX', 'https://arj-apps.pages.dev', 'https://arj-donate.pages.dev']) {
    assert.equal(html.split(url).length - 1, 2, url);
  }
});
test('only allowed external URLs anywhere in the UI', () => {
  const urls = html.match(/https:\/\/[^\s"'<]+/g) || [];
  for (const u of urls) {
    assert.ok(['https://github.com/ARJ-CODEX', 'https://arj-apps.pages.dev', 'https://arj-donate.pages.dev'].includes(u), u);
  }
});
test('electron hardening flags present', () => {
  assert.match(main, /contextIsolation: true/);
  assert.match(main, /nodeIntegration: false/);
  assert.match(main, /sandbox: true/);
  assert.match(main, /setWindowOpenHandler/);
  assert.match(main, /will-navigate/);
});
test('icons exist at all sizes and are PNG', () => {
  for (const s of [512, 256, 128, 64, 48]) {
    const buf = fs.readFileSync(path.join(root, 'assets', 'icon-' + s + '.png'));
    assert.equal(buf.subarray(1, 4).toString(), 'PNG');
    assert.equal(buf.readUInt32BE(16), s);
    assert.equal(buf.readUInt32BE(20), s);
  }
});
test('guide present in app and repo, proprietary license', () => {
  assert.match(html, /id="view-guide"/);
  assert.ok(fs.existsSync(path.join(root, 'GUIDE.md')));
  assert.match(fs.readFileSync(path.join(root, 'LICENSE'), 'utf8'), /A\.R\.J Proprietary License/);
});
test('no competitor or placeholder text', () => {
  const all = html + renderer + main;
  assert.doesNotMatch(all, /TODO|FIXME|lorem ipsum|placeholder feature/i);
});
test('offline CSP, free license, deb permission packaging (regression)', () => {
  assert.doesNotMatch(html, /img-src[^;]*https:/);
  const lic = fs.readFileSync(path.join(root, 'LICENSE'), 'utf8');
  assert.doesNotMatch(lic, /Purchasing or activating/);
  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  assert.equal(pkg.build.afterPack, 'scripts/after-pack.js');
  assert.match(pkg.scripts['dist:linux'], /umask 022/);
  assert.ok(pkg.build.deb.depends.some((d) => d.includes('libasound2t64')));
  assert.ok(fs.existsSync(path.join(root, 'scripts/after-pack.js')));
});
test('caret 0 insert, export dirty rules, close flush, startup dirty (regression)', () => {
  /* Caret at position 0 must insert at 0, not at the end. */
  assert.match(renderer, /typeof ta\.selectionStart === 'number'/);
  assert.doesNotMatch(renderer, /selectionStart \|\|/);
  /* Only saving the Markdown itself may clear dirty. */
  assert.match(renderer, /kind === 'md' && content === \$\('#mdText'\)\.value/);
  assert.doesNotMatch(renderer, /toast\('Saved to ' \+ res\.path\); setDirty\(false\)/);
  /* Debounced draft save is flushed on close via a main/renderer handshake. */
  assert.match(renderer, /async function flushSave\(\)/);
  assert.match(renderer, /onFlushRequest/);
  assert.match(main, /app:flush-request/);
  assert.match(main, /app:flush-done/);
  assert.match(main, /await requestFlush\(\)/);
  const preload = fs.readFileSync(path.join(root, 'preload.js'), 'utf8');
  assert.match(preload, /onFlushRequest/);
  assert.match(preload, /flushDone/);
  /* Restored non-empty draft arms the close warning at startup. */
  assert.match(renderer, /setDirty\(state\.text\.length > 0\)/);
  /* Guide limit matches the aligned 8 MB cap. */
  assert.match(fs.readFileSync(path.join(root, 'GUIDE.md'), 'utf8'), /Documents up to 8 MB/);
});
