'use strict';
const $ = (s) => document.querySelector(s);
const $$ = (s) => Array.from(document.querySelectorAll(s));
const api = window.appApi || null;
let saveTimer = null;
let undoSnapshot = null;
function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
let toastTimer = null;
function toast(msg, withUndo) {
  const t = $('#toast');
  $('#toastText').textContent = msg;
  $('#toastUndo').hidden = !withUndo;
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, withUndo ? 9000 : 4200);
}
let capWarned = false;
function warnCap(len, cap, label) {
  if (len > cap && !capWarned) {
    capWarned = true;
    toast(label + ' exceeds the draft limit: the saved draft will be truncated. Save to a file to keep everything.');
  } else if (len <= cap) capWarned = false;
}
function pushUndo(snapshot, restore) {
  undoSnapshot = { snapshot, restore };
}
$('#toastUndo').addEventListener('click', () => {
  if (undoSnapshot) { undoSnapshot.restore(undoSnapshot.snapshot); undoSnapshot = null; }
  $('#toast').hidden = true;
  scheduleSave();
});
let modalResolve = null;
function confirmModal(title, body, confirmLabel) {
  return new Promise((resolve) => {
    modalResolve = resolve;
    $('#modalTitle').textContent = title;
    $('#modalBody').textContent = body;
    $('#modalConfirm').textContent = confirmLabel || 'Confirm';
    $('#modalBackdrop').hidden = false;
    $('#modalCancel').focus();
  });
}
function closeModal(value) {
  $('#modalBackdrop').hidden = true;
  if (modalResolve) { modalResolve(value); modalResolve = null; }
}
$('#modalCancel').addEventListener('click', () => closeModal(false));
$('#modalConfirm').addEventListener('click', () => closeModal(true));
$('#modalBackdrop').addEventListener('click', (e) => {
  if (e.target === $('#modalBackdrop')) closeModal(false);
});
function setDirty(dirty) {
  if (api) api.setDirty(dirty === true).catch(() => {});
}
let savePending = false;
async function performSave() {
  savePending = false;
  if (!api) { $('#saveState').textContent = ''; return; }
  try {
    const res = await api.saveState(collectState());
    $('#saveState').textContent = res && res.ok ? 'Draft saved' : 'Draft save failed';
    if (!(res && res.ok)) toast((res && res.error) || 'Could not save the draft.');
  } catch (_) {
    $('#saveState').textContent = 'Draft save failed';
  }
}
function scheduleSave() {
  $('#saveState').textContent = 'Saving draft…';
  savePending = true;
  clearTimeout(saveTimer);
  saveTimer = setTimeout(performSave, 450);
}
/* Flush a debounced draft save immediately (used on window close so the
   last edits are kept in the draft even when closing right after typing). */
async function flushSave() {
  clearTimeout(saveTimer);
  while (savePending) await performSave();
}
if (api && typeof api.onFlushRequest === 'function') {
  api.onFlushRequest(async () => {
    try { await flushSave(); } catch (_) { /* main times out and closes */ }
    if (typeof api.flushDone === 'function') api.flushDone().catch(() => {});
  });
}
async function copyText(text, label) {
  if (!text) { toast('Nothing to copy.'); return; }
  if (api) {
    const res = await api.copyText(text);
    toast(res && res.ok ? (label || 'Copied.') : ((res && res.error) || 'Copy failed.'));
  } else {
    try { await navigator.clipboard.writeText(text); toast(label || 'Copied.'); }
    catch (_) { toast('Copy failed.'); }
  }
}
async function saveExport(kind, content, suggestedName) {
  if (!content) { toast('Nothing to save yet.'); return false; }
  if (!api) { toast('Saving needs the desktop app.'); return false; }
  const res = await api.saveFile({ kind, content, suggestedName });
  if (res && res.ok) {
    toast('Saved to ' + res.path);
    /* Only saving the Markdown itself (unchanged since the save started)
       clears the unsaved-changes flag; HTML/text exports do not. */
    if (kind === 'md' && content === $('#mdText').value) setDirty(false);
    return true;
  }
  if (res && res.canceled) { toast('Save cancelled. Nothing was written.'); return false; }
  toast((res && res.error) || 'Save failed. Nothing was written.');
  return false;
}
async function openTextFile() {
  if (!api) { toast('Opening files needs the desktop app.'); return null; }
  const res = await api.openText();
  if (res && res.ok) return res;
  if (res && res.canceled) return null;
  toast((res && res.error) || 'Open failed.');
  return null;
}
/* Navigation, drawer, links */
function showView(view) {
  $$('.view').forEach((v) => v.classList.toggle('is-active', v.id === 'view-' + view));
  $$('.nav-item').forEach((n) => n.classList.toggle('is-active', n.dataset.view === view));
  closeDrawer();
  const main = $('#main'); if (main) main.scrollTop = 0;
}
function openDrawer() {
  $('#drawer').classList.add('is-open');
  $('#backdrop').hidden = false;
  $('#menuBtn').setAttribute('aria-expanded', 'true');
}
function closeDrawer() {
  $('#drawer').classList.remove('is-open');
  $('#backdrop').hidden = true;
  $('#menuBtn').setAttribute('aria-expanded', 'false');
}
$('#menuBtn').addEventListener('click', openDrawer);
$('#drawerClose').addEventListener('click', closeDrawer);
$('#backdrop').addEventListener('click', closeDrawer);
$$('.nav-item').forEach((n) => n.addEventListener('click', () => showView(n.dataset.view)));
$$('.arj-links a').forEach((a) => a.addEventListener('click', (e) => {
  e.preventDefault();
  if (api) api.openExternal(a.href).catch(() => {});
}));
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    if (!$('#modalBackdrop').hidden) closeModal(false);
    else closeDrawer();
  }
  if ((e.ctrlKey || e.metaKey) && /^[1-9]$/.test(e.key)) {
    const items = $$('.nav-item');
    const item = items[Number(e.key) - 1];
    if (item) { e.preventDefault(); showView(item.dataset.view); }
  }
});
window.addEventListener('DOMContentLoaded', async () => {
  let initial = null;
  if (api) { try { initial = await api.getState(); } catch (_) { initial = null; } }
  applyState(initial || {});
  /* A restored non-empty draft has not been saved to a file yet, so the
     close warning must be armed from startup. */
  setDirty(state.text.length > 0);
  initApp();
});

const Core = window.MarkdownCore;
let state = Core.emptyState();
function collectState() {
  warnCap($('#mdText').value.length, Core.LIMITS.maxText, 'The document');
  state = Core.normalizeState({ text: $('#mdText').value, title: $('#titleInput').value });
  return state;
}
function applyState(s) {
  state = Core.normalizeState(s);
  $('#mdText').value = state.text;
  $('#titleInput').value = state.title;
}
function refresh() {
  const text = $('#mdText').value;
  const rendered = Core.renderMarkdown(text);
  $('#preview').innerHTML = rendered.html || '<p class="hint">Nothing to preview yet.</p>';
  const s = Core.stats(text);
  $('#mdStats').innerHTML =
    '<span class="stat">Words <b>' + s.words + '</b></span>' +
    '<span class="stat">Characters <b>' + s.characters + '</b></span>' +
    '<span class="stat">Lines <b>' + s.lines + '</b></span>' +
    '<span class="stat">Headings <b>' + s.headings + '</b></span>' +
    '<span class="stat">Reading time <b>' + s.readingMinutes + ' min</b></span>';
  $('#outlineOut').textContent = rendered.headings.length
    ? rendered.headings.map((h) => '  '.repeat(h.level - 1) + h.text).join('\n')
    : 'No headings yet. Add a line starting with #.';
  $('#htmlOut').value = rendered.html;
  return rendered;
}
function edited() { setDirty(true); refresh(); scheduleSave(); }
function insertAtCursor(snippet) {
  const ta = $('#mdText');
  const start = typeof ta.selectionStart === 'number' ? ta.selectionStart : ta.value.length;
  const end = typeof ta.selectionEnd === 'number' ? ta.selectionEnd : start;
  pushUndo(ta.value, (v) => { ta.value = v; edited(); });
  ta.value = ta.value.slice(0, start) + snippet + ta.value.slice(end);
  ta.focus();
  ta.selectionStart = ta.selectionEnd = start + snippet.length;
  edited();
}
function fileBase() {
  const t = ($('#titleInput').value || 'document').trim().toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  return t || 'document';
}
function initApp() {
  refresh();
  const snip = $('#snippetSel');
  Core.SNIPPETS.forEach((s, i) => {
    const o = document.createElement('option');
    o.value = String(i); o.textContent = s.name; snip.appendChild(o);
  });
  snip.addEventListener('change', () => {
    if (snip.value === '') return;
    insertAtCursor(Core.SNIPPETS[Number(snip.value)].text);
    snip.value = '';
  });
  const tpl = $('#templateSel');
  Core.TEMPLATES.forEach((t, i) => {
    const o = document.createElement('option');
    o.value = String(i); o.textContent = t.name; tpl.appendChild(o);
  });
  tpl.addEventListener('change', async () => {
    if (tpl.value === '') return;
    const t = Core.TEMPLATES[Number(tpl.value)];
    tpl.value = '';
    if ($('#mdText').value &&
        !await confirmModal('Load template?', 'The ' + t.name + ' template replaces the current document.', 'Load template')) return;
    pushUndo($('#mdText').value, (v) => { $('#mdText').value = v; edited(); });
    $('#mdText').value = t.text;
    edited(); toast('Template loaded: ' + t.name + '.', true);
  });
  $('#mdText').addEventListener('input', edited);
  $('#titleInput').addEventListener('input', () => { setDirty(true); scheduleSave(); });
  $('#openBtn').addEventListener('click', async () => {
    const res = await openTextFile();
    if (!res) return;
    if ($('#mdText').value && $('#mdText').value !== res.text &&
        !await confirmModal('Replace document?', 'Opening ' + res.name + ' replaces the current document.', 'Replace')) return;
    pushUndo($('#mdText').value, (v) => { $('#mdText').value = v; edited(); });
    $('#mdText').value = res.text;
    $('#titleInput').value = res.name.replace(/\.[^.]+$/, '');
    edited(); toast('Opened ' + res.name + '.', true);
  });
  $('#saveMdBtn').addEventListener('click', () =>
    saveExport('md', $('#mdText').value, fileBase() + '.md'));
  $('#copyMdBtn').addEventListener('click', () => copyText($('#mdText').value, 'Markdown copied.'));
  $('#copyTocBtn').addEventListener('click', () => {
    const { headings } = Core.renderMarkdown($('#mdText').value);
    copyText(Core.tableOfContents(headings), 'Table of contents copied.');
  });
  $('#insertTocBtn').addEventListener('click', () => {
    const { headings } = Core.renderMarkdown($('#mdText').value);
    if (!headings.length) { toast('Add headings first.'); return; }
    pushUndo($('#mdText').value, (v) => { $('#mdText').value = v; edited(); });
    $('#mdText').value = '## Contents\n\n' + Core.tableOfContents(headings) + '\n\n' + $('#mdText').value;
    edited(); showView('editor'); toast('Table of contents inserted.', true);
  });
  $('#exportHtmlBtn').addEventListener('click', () =>
    saveExport('html', Core.standaloneHtml($('#mdText').value, $('#titleInput').value), fileBase() + '.html'));
  $('#copyHtmlBtn').addEventListener('click', () => copyText($('#htmlOut').value, 'HTML copied.'));
  $('#exportTextBtn').addEventListener('click', () =>
    saveExport('txt', Core.toPlainText($('#mdText').value), fileBase() + '.txt'));
  $('#copyTextBtn').addEventListener('click', () =>
    copyText(Core.toPlainText($('#mdText').value), 'Plain text copied.'));
  /* Preview links never navigate the app window. */
  $('#preview').addEventListener('click', (e) => {
    const a = e.target.closest('a');
    if (!a) return;
    e.preventDefault();
    const href = a.getAttribute('href') || '';
    if (href.startsWith('#')) {
      const target = document.getElementById(href.slice(1));
      if (target) target.scrollIntoView({ behavior: 'smooth' });
    } else if (api) {
      api.openExternal(href).catch(() => {});
      if (!['https://github.com/ARJ-CODEX', 'https://arj-apps.pages.dev/',
            'https://arj-donate.pages.dev/'].includes(href)) {
        toast('External links open only for A.R.J pages inside the app; the exported HTML keeps your links.');
      }
    }
  });
}
