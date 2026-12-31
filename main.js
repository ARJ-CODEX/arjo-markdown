'use strict';
const { app, BrowserWindow, clipboard, ipcMain, dialog, shell, Menu } = require('electron');
const fs = require('fs');
const path = require('path');
const core = require('./src/core.js');
const storage = require('./src/storage.js');
const SMOKE = process.env.ARJO_MARKDOWN_SMOKE === '1';
const ALLOWED_EXTERNAL = new Set([
  'https://github.com/ARJ-CODEX',
  'https://arj-apps.pages.dev', 'https://arj-apps.pages.dev/',
  'https://arj-donate.pages.dev', 'https://arj-donate.pages.dev/',
]);
const SAVE_KINDS = {"md": {"ext": "md", "name": "Markdown file"}, "html": {"ext": "html", "name": "HTML file"}, "txt": {"ext": "txt", "name": "Text file"}};
const OPEN_EXTS = ["md", "markdown", "txt"];
const MAX_FILE_BYTES = 8 * 1024 * 1024;
const MAX_EXPORT_CHARS = 8 * 1024 * 1024;
let win = null;
let state = core.emptyState();
let dataFile = null;
let saveChain = Promise.resolve();
let rendererDirty = false;
let closeConfirmed = false;
let closeInProgress = false;
let flushWaiter = null;
/* Ask the renderer to flush any debounced draft save before closing, so
   edits typed just before closing are kept in the draft. Times out so a
   hung renderer can never trap the window open. */
function requestFlush() {
  return new Promise((resolve) => {
    if (!win || win.isDestroyed()) { resolve(); return; }
    const timer = setTimeout(() => { flushWaiter = null; resolve(); }, 3000);
    flushWaiter = () => { clearTimeout(timer); resolve(); };
    win.webContents.send('app:flush-request');
  });
}
function loadState() {
  dataFile = path.join(app.getPath('userData'), 'arjo-markdown.json');
  state = storage.loadStateFile(dataFile);
}
function saveState() {
  const snapshot = state;
  saveChain = saveChain.then(
    () => storage.saveStateFile(dataFile, snapshot),
    () => storage.saveStateFile(dataFile, snapshot));
  return saveChain;
}
function createWindow() {
  win = new BrowserWindow({
    width: 1180, height: 820, minWidth: 480, minHeight: 560,
    title: 'ARJO Markdown',
    icon: path.join(__dirname, 'assets', 'icon-256.png'),
    backgroundColor: '#171009',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true, nodeIntegration: false, sandbox: true,
    },
  });
  Menu.setApplicationMenu(null);
  win.loadFile(path.join(__dirname, 'src', 'index.html'));
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (ALLOWED_EXTERNAL.has(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  const indexUrl = require('url').pathToFileURL(path.join(__dirname, 'src', 'index.html')).href;
  win.webContents.on('will-navigate', (event, url) => {
    if (url !== indexUrl && !url.startsWith(indexUrl + '#') && !url.startsWith(indexUrl + '?')) {
      event.preventDefault();
    }
  });
  win.on('close', (event) => {
    if (closeConfirmed || SMOKE) return;
    event.preventDefault();
    if (closeInProgress) return;
    closeInProgress = true;
    const finishClose = async () => {
      await requestFlush();
      closeConfirmed = true;
      if (win && !win.isDestroyed()) win.close();
    };
    if (!rendererDirty) { finishClose(); return; }
    dialog.showMessageBox(win, {
      type: 'warning',
      buttons: ['Keep editing', 'Discard and close'],
      defaultId: 0, cancelId: 0,
      title: 'Unsaved changes',
      message: 'You have changes that were not saved to a file yet. Close anyway? Your draft is kept in the app.',
    }).then(({ response }) => {
      if (response === 1) finishClose();
      else closeInProgress = false;
    }).catch(() => { closeInProgress = false; /* dialog failed; stay open */ });
  });
  win.on('closed', () => { win = null; });
  return win;
}
function registerIpc() {
  const fromMainWindow = (e) => !!win && !win.isDestroyed() && e.sender === win.webContents;
  ipcMain.handle('app:get-state', (e) => (fromMainWindow(e) ? state : core.emptyState()));
  ipcMain.handle('app:save-state', async (e, incoming) => {
    if (!fromMainWindow(e)) return { ok: false, error: 'Rejected.' };
    state = core.normalizeState(incoming);
    const ok = await saveState();
    return { ok, error: ok ? '' : 'Could not save the draft to disk. Your work is still on screen.' };
  });
  ipcMain.handle('app:set-dirty', (e, dirty) => {
    if (!fromMainWindow(e)) return { ok: false };
    rendererDirty = dirty === true;
    return { ok: true };
  });
  ipcMain.handle('app:flush-done', (e) => {
    if (!fromMainWindow(e)) return { ok: false };
    if (flushWaiter) { const waiter = flushWaiter; flushWaiter = null; waiter(); }
    return { ok: true };
  });
  ipcMain.handle('app:copy-text', (e, text) => {
    if (!fromMainWindow(e) || typeof text !== 'string' || !text || text.length > MAX_EXPORT_CHARS) {
      return { ok: false, error: 'Nothing to copy.' };
    }
    clipboard.writeText(text);
    return { ok: true };
  });
  /* Export: kind allowlisted, size capped, destination picked by the user in
     the native dialog, success reported only after read-back matches. */
  ipcMain.handle('app:save-file', async (e, payload) => {
    if (!fromMainWindow(e)) return { ok: false, error: 'Rejected.' };
    if (!payload || typeof payload !== 'object') return { ok: false, error: 'Invalid export.' };
    const kind = SAVE_KINDS[payload.kind];
    if (!kind) return { ok: false, error: 'Unsupported export type.' };
    if (typeof payload.content !== 'string' || !payload.content || payload.content.length > MAX_EXPORT_CHARS) {
      return { ok: false, error: 'Export is empty or too large.' };
    }
    const base = typeof payload.suggestedName === 'string'
      ? payload.suggestedName.replace(/[^A-Za-z0-9._-]+/g, '-').slice(0, 80) : '';
    const result = await dialog.showSaveDialog(win, {
      title: 'Save ' + kind.name,
      defaultPath: base || ('export.' + kind.ext),
      filters: [{ name: kind.name, extensions: [kind.ext] }],
    });
    if (result.canceled || !result.filePath) return { ok: false, canceled: true };
    try {
      await fs.promises.writeFile(result.filePath, payload.content, 'utf8');
      const written = await fs.promises.readFile(result.filePath, 'utf8');
      if (written !== payload.content) return { ok: false, error: 'Saved file did not read back correctly.' };
      return { ok: true, path: result.filePath };
    } catch (err) {
      return { ok: false, error: 'Save failed: ' + err.message };
    }
  });
  ipcMain.handle('app:open-text', async (e) => {
    if (!fromMainWindow(e)) return { ok: false, error: 'Rejected.' };
    const result = await dialog.showOpenDialog(win, {
      title: 'Open file',
      properties: ['openFile'],
      filters: [{ name: 'Supported files', extensions: OPEN_EXTS }, { name: 'All files', extensions: ['*'] }],
    });
    if (result.canceled || !result.filePaths[0]) return { ok: false, canceled: true };
    try {
      const stat = await fs.promises.stat(result.filePaths[0]);
      if (!stat.isFile()) return { ok: false, error: 'That is not a file.' };
      if (stat.size > MAX_FILE_BYTES) return { ok: false, error: 'File is larger than 8 MB.' };
      const text = await fs.promises.readFile(result.filePaths[0], 'utf8');
      if (text.indexOf('\u0000') !== -1) return { ok: false, error: 'That file looks binary, not text.' };
      return { ok: true, text, name: path.basename(result.filePaths[0]) };
    } catch (err) {
      return { ok: false, error: 'Open failed: ' + err.message };
    }
  });
  ipcMain.handle('app:open-external', (e, url) => {
    if (!fromMainWindow(e)) return { ok: false, error: 'Rejected.' };
    if (ALLOWED_EXTERNAL.has(url)) { shell.openExternal(url); return { ok: true }; }
    return { ok: false, error: 'Link not allowed.' };
  });
}
async function runSmoke() {
  const out = { ok: false, checks: [] };
  try {
    await new Promise((resolve, reject) => {
      const t = setTimeout(() => reject(new Error('load timeout')), 15000);
      win.webContents.once('did-finish-load', () => { clearTimeout(t); resolve(); });
    });
    await new Promise((r) => setTimeout(r, 700));
    out.work = await win.webContents.executeJavaScript("(async () => {\n      const core = window.MarkdownCore;\n      const results = {};\n      results.xss = !core.renderMarkdown('<script>alert(1)</script>').html.includes('<script>');\n      results.unsafeLink = !core.renderMarkdown('[x](javascript:alert(1))').html.includes('javascript:');\n      results.table = core.renderMarkdown('| A |\\n|---|\\n| 1 |').html.includes('<table>');\n      const ta = document.querySelector('#mdText');\n      ta.value = '# Title\\n\\nHello **world**\\n\\n- [x] done\\n';\n      ta.dispatchEvent(new Event('input', { bubbles: true }));\n      await new Promise((r) => setTimeout(r, 300));\n      results.preview = document.querySelector('#preview').innerHTML.includes('<strong>world</strong>');\n      results.stats = document.querySelector('#mdStats').textContent.includes('Words');\n      document.querySelector('[data-view=\"outline\"]').click();\n      await new Promise((r) => setTimeout(r, 150));\n      results.outline = document.querySelector('#outlineOut').textContent.includes('Title');\n      document.querySelector('[data-view=\"editor\"]').click();\n      results.hrefEmphasis = core.renderMarkdown('[x](https://ex.com/_a_/b)').html.includes('href=\"https://ex.com/_a_/b\"');\n      results.hrPara = core.renderMarkdown('text\\n---\\nmore').html === '<p>text</p>\\n<hr>\\n<p>more</p>';\n      results.emptyPlain = core.toPlainText('') === '' && core.standaloneHtml('', 'T') === '';\n      ta.focus(); ta.setSelectionRange(0, 0);\n      const snip = document.querySelector('#snippetSel');\n      snip.value = '1'; snip.dispatchEvent(new Event('change', { bubbles: true }));\n      results.snippetAtStart = ta.value.startsWith('**bold**');\n      results.hrefs = Array.from(document.querySelectorAll('.arj-links a')).map((a) => a.href);\n      results.bridge = typeof window.appApi;\n      results.pass = results.xss && results.unsafeLink && results.table && results.preview &&\n        results.stats && results.outline && results.hrefEmphasis && results.hrPara &&\n        results.emptyPlain && results.snippetAtStart &&\n        results.hrefs.includes('https://arj-apps.pages.dev/') && results.bridge === 'object';\n      return results;\n    })()");
    const drawer = await win.webContents.executeJavaScript(`(() => {
      document.querySelector('#menuBtn').click();
      const d = document.querySelector('#drawer');
      const foot = document.querySelector('.arj-menu-foot');
      const r = foot.getBoundingClientRect();
      return { open: d.classList.contains('is-open'),
               footInView: r.bottom <= window.innerHeight + 1 && r.top >= 0,
               menuLinks: d.querySelectorAll('.arj-links a').length };
    })()`);
    out.drawer = drawer;
    await new Promise((r) => setTimeout(r, 350));
    await win.webContents.executeJavaScript(`document.querySelector('#drawerClose').click()`);
    if (process.env.ARJO_MARKDOWN_SHOT) {
      const image = await win.webContents.capturePage();
      fs.writeFileSync(process.env.ARJO_MARKDOWN_SHOT, image.toPNG());
    }
    const sizes = [[1180, 820], [860, 640], [560, 720], [480, 560]];
    const views = ["editor", "outline", "export", "guide"];
    for (const [w, h] of sizes) {
      win.setSize(w, h);
      await new Promise((r) => setTimeout(r, 300));
      for (const view of views) {
        const report = await win.webContents.executeJavaScript(`(async () => {
          document.querySelector('[data-view="' + ${JSON.stringify(view)} + '"]').click();
          await new Promise((r) => setTimeout(r, 180));
          const de = document.documentElement;
          const footer = document.querySelector('.arj-footer');
          const main = document.querySelector('main');
          const fr = footer.getBoundingClientRect();
          const mr = main.getBoundingClientRect();
          let worst = 0, worstEl = '';
          document.querySelectorAll('main *').forEach((el) => {
            const r = el.getBoundingClientRect();
            if (r.width && r.right > window.innerWidth + 1 && getComputedStyle(el).overflowX !== 'auto') {
              if (r.right - window.innerWidth > worst) { worst = r.right - window.innerWidth; worstEl = el.tagName + '.' + el.className; }
            }
          });
          return {
            view: ${JSON.stringify(view)},
            hOverflow: de.scrollWidth > de.clientWidth + 1,
            footerOverlapsMain: fr.top < mr.bottom - 1,
            links: document.querySelectorAll('.arj-links a').length,
            copyText: (document.querySelector('.arj-footer .arj-copy') || {}).textContent || '',
            worst: Math.round(worst), worstEl,
          };
        })()`);
        out.checks.push({ size: w + 'x' + h, ...report });
      }
    }
    out.ok = drawer.open && drawer.footInView && drawer.menuLinks === 3 &&
      out.work && out.work.pass === true &&
      out.checks.every((c) => !c.hOverflow && !c.footerOverlapsMain && c.links === 6 &&
        c.copyText.trim() === '© A.R.J' && c.worst <= 1);
  } catch (err) { out.error = err.message; }
  console.log('ARJO_MARKDOWN_SMOKE ' + JSON.stringify(out));
  app.exit(out.ok ? 0 : 1);
}
const gotLock = app.requestSingleInstanceLock();
if (!gotLock && !SMOKE) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (win) { if (win.isMinimized()) win.restore(); win.focus(); }
  });
  app.whenReady().then(() => {
    loadState();
    registerIpc();
    createWindow();
    if (SMOKE) runSmoke();
    app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
  });
  app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
}
