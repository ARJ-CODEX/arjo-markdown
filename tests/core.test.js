
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const core = require('../src/core.js');
test('headings with ids and outline', () => {
  const r = core.renderMarkdown('# Title\n\n## Sub Section\n\nText');
  assert.match(r.html, /<h1 id="title">Title<\/h1>/);
  assert.match(r.html, /<h2 id="sub-section">/);
  assert.equal(r.headings.length, 2);
});
test('duplicate headings get unique ids', () => {
  const r = core.renderMarkdown('# A\n\n# A\n\n# A');
  assert.deepEqual(r.headings.map((h) => h.id), ['a', 'a-2', 'a-3']);
});
test('raw HTML is escaped (XSS)', () => {
  const r = core.renderMarkdown('<script>alert(1)</script>\n\n<img src=x onerror=alert(1)>');
  assert.doesNotMatch(r.html, /<script>/);
  assert.doesNotMatch(r.html, /<img src=x/);
  assert.match(r.html, /&lt;script&gt;/);
});
test('unsafe link schemes stripped, safe kept', () => {
  const r = core.renderMarkdown('[x](javascript:alert(1)) [y](https://example.com) [z](#frag) [m](mailto:a@b.c)');
  assert.doesNotMatch(r.html, /javascript:/);
  assert.match(r.html, /href="https:\/\/example\.com"/);
  assert.match(r.html, /href="#frag"/);
  assert.match(r.html, /href="mailto:a@b\.c"/);
});
test('inline formatting and code spans stay literal', () => {
  const r = core.renderMarkdown('**bold** *it* ~~gone~~ `**not bold** <b>`');
  assert.match(r.html, /<strong>bold<\/strong>/);
  assert.match(r.html, /<em>it<\/em>/);
  assert.match(r.html, /<del>gone<\/del>/);
  assert.match(r.html, /<code>\*\*not bold\*\* &lt;b&gt;<\/code>/);
});
test('code fence escapes content', () => {
  const r = core.renderMarkdown('```js\nif (a < b) { go(); }\n```');
  assert.match(r.html, /language-js/);
  assert.match(r.html, /a &lt; b/);
});
test('unclosed fence still renders', () => {
  const r = core.renderMarkdown('```\ncode without end');
  assert.match(r.html, /code without end/);
});
test('lists, task lists, ordered lists', () => {
  const r = core.renderMarkdown('- one\n- [x] done\n- [ ] todo\n\n1. first\n2. second');
  assert.match(r.html, /<li>one<\/li>/);
  assert.match(r.html, /type="checkbox" disabled checked/);
  assert.match(r.html, /<ol><li>first<\/li>/);
});
test('table with alignment', () => {
  const r = core.renderMarkdown('| A | B |\n|:--|--:|\n| 1 | 2 |');
  assert.match(r.html, /<th class="align-left">A<\/th>/);
  assert.match(r.html, /<td class="align-right">2<\/td>/);
});
test('blockquote and hr', () => {
  const r = core.renderMarkdown('> quoted **text**\n\n---\n\nafter');
  assert.match(r.html, /<blockquote><p>quoted <strong>text<\/strong><\/p><\/blockquote>/);
  assert.match(r.html, /<hr>/);
});
test('images with safe and unsafe urls', () => {
  const r = core.renderMarkdown('![alt](https://example.com/i.png) ![x](javascript:evil)');
  assert.match(r.html, /<img src="https:\/\/example\.com\/i\.png" alt="alt">/);
  assert.doesNotMatch(r.html, /javascript:/);
});
test('toc generation', () => {
  const { headings } = core.renderMarkdown('# A\n\n## B');
  assert.equal(core.tableOfContents(headings), '- [A](#a)\n  - [B](#b)');
});
test('stats', () => {
  const s = core.stats('# Title\n\none two three');
  assert.equal(s.headings, 1);
  assert.ok(s.words >= 5);
  assert.equal(core.stats('').words, 0);
});
test('plain text export strips markup', () => {
  const t = core.toPlainText('# Title\n\n**bold** [link](https://x.example) `code`');
  assert.match(t, /Title/);
  assert.match(t, /bold link code/);
  assert.doesNotMatch(t, /\*\*/);
});
test('standalone html is self-contained and escaped title', () => {
  const h = core.standaloneHtml('# Hi', '<b>Title</b>');
  assert.match(h, /<!DOCTYPE html>/);
  assert.match(h, /&lt;b&gt;Title&lt;\/b&gt;/);
  assert.doesNotMatch(h, /<script/);
});
test('templates and snippets render', () => {
  for (const t of core.TEMPLATES) {
    assert.ok(core.renderMarkdown(t.text).headings.length >= 1, t.name);
  }
  for (const s of core.SNIPPETS) core.renderMarkdown(s.text);
});
test('normalizeState caps', () => {
  assert.equal(core.normalizeState({ title: '' }).title, 'Untitled');
  assert.deepEqual(core.normalizeState(null), core.emptyState());
});
test('placeholder control chars cannot forge code spans (regression)', () => {
  const html = core.renderMarkdown('x \u00010\u0002 y `code`').html;
  assert.equal((html.match(/<code>/g) || []).length, 1);
});
test('link URL with balanced parentheses (regression)', () => {
  assert.match(core.renderMarkdown('[w](https://example.com/a_(b))').html,
    /href="https:\/\/example\.com\/a_\(b\)"/);
});
test('table escaped pipe, extra cell kept, align class not inline style (regression)', () => {
  const html = core.renderMarkdown('| a | b |\n|---|---:|\n| x \\| y | z | extra |').html;
  assert.match(html, /x \| y/); assert.match(html, /extra/);
  assert.match(html, /class="align-right"/); assert.doesNotMatch(html, /style=/);
});
test('deep blockquote nesting does not overflow the stack (regression)', () => {
  assert.ok(core.renderMarkdown('>'.repeat(5000) + ' hi').html.length > 0);
});
test('ordered list start and snake_case preserved (regression)', () => {
  assert.match(core.renderMarkdown('3. three').html, /<ol start="3">/);
  assert.match(core.toPlainText('use snake_case_name now'), /snake_case_name/);
  assert.equal(core.renderMarkdown('# سلام دنیا').headings[0].id, 'سلام-دنیا');
});
test('emphasis never substitutes inside link/image attributes (regression)', () => {
  assert.equal(core.renderMarkdown('[x](https://ex.com/_a_/b)').html,
    '<p><a href="https://ex.com/_a_/b">x</a></p>');
  assert.equal(core.renderMarkdown('![_alt_](https://ex.com/_a_/b.png)').html,
    '<p><img src="https://ex.com/_a_/b.png" alt="_alt_"></p>');
  assert.match(core.renderMarkdown('[x](https://ex.com/**a**/b)').html,
    /href="https:\/\/ex\.com\/\*\*a\*\*\/b"/);
  assert.match(core.renderMarkdown('[x](https://ex.com/~~a~~/b)').html,
    /href="https:\/\/ex\.com\/~~a~~\/b"/);
  /* Emphasis in the label itself still applies. */
  assert.match(core.renderMarkdown('[_a_ and **b**](https://ex.com/c)').html,
    /<a href="https:\/\/ex\.com\/c"><em>a<\/em> and <strong>b<\/strong><\/a>/);
  /* Placeholder control chars in user text cannot forge protected tags. */
  const forged = core.renderMarkdown('x \u00030\u0004 [y](https://ex.com/_a_)').html;
  assert.match(forged, /href="https:\/\/ex\.com\/_a_"/);
  assert.doesNotMatch(forged, /[\u0003\u0004]/);
});
test('empty document plain-text/HTML export is empty so save/copy refuse (regression)', () => {
  assert.equal(core.toPlainText(''), '');
  assert.equal(core.toPlainText('  \n\n '), '');
  assert.equal(core.standaloneHtml('', 'T'), '');
  assert.equal(core.standaloneHtml(' \n ', 'T'), '');
  assert.equal(core.toPlainText('hi'), 'hi\n');
});
test('horizontal rule between paragraphs is not swallowed (regression)', () => {
  assert.equal(core.renderMarkdown('text\n---\nmore').html,
    '<p>text</p>\n<hr>\n<p>more</p>');
  assert.equal(core.renderMarkdown('text\n***\nmore').html,
    '<p>text</p>\n<hr>\n<p>more</p>');
  assert.equal(core.renderMarkdown('text\n___\nmore').html,
    '<p>text</p>\n<hr>\n<p>more</p>');
  /* A plain multi-line paragraph still joins. */
  assert.equal(core.renderMarkdown('one\ntwo').html, '<p>one two</p>');
});
test('draft cap preserves a full opened 8 MiB file, no silent truncation (regression)', () => {
  assert.equal(core.LIMITS.maxText, 8 * 1024 * 1024);
  const twoMb = 'x'.repeat(2 * 1024 * 1024);
  assert.equal(core.normalizeState({ text: twoMb }).text, twoMb);
  const full = 'y'.repeat(core.LIMITS.maxText);
  assert.equal(core.normalizeState({ text: full }).text.length, core.LIMITS.maxText);
});
