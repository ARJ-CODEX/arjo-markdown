
'use strict';
/* ARJO Markdown core: safe Markdown -> HTML (raw HTML is always escaped,
   link/image URLs allowlisted), table of contents, statistics, plain-text
   export, standalone HTML export. Pure, offline, no deps. */
(function (global) {
  /* Aligned with main.js MAX_FILE_BYTES / MAX_EXPORT_CHARS (8 MiB) so a file
     that opens successfully is preserved in full in the draft: an opened
     file's character count never exceeds its byte count. */
  const LIMITS = { maxText: 8 * 1024 * 1024 };
  function emptyState() { return { text: '', title: 'Untitled' }; }
  function normalizeState(input) {
    const s = emptyState();
    if (!input || typeof input !== 'object' || Array.isArray(input)) return s;
    if (typeof input.text === 'string') s.text = input.text.slice(0, LIMITS.maxText);
    if (typeof input.title === 'string' && input.title.trim()) {
      s.title = input.title.slice(0, 120);
    }
    return s;
  }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => (
      { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }
  function safeUrl(url) {
    const u = String(url == null ? '' : url).trim();
    if (/^(https?:|mailto:)/i.test(u)) return u;
    if (u.startsWith('#')) return u;
    if (/^data:image\/(png|jpeg|gif|webp);base64,/i.test(u)) return u;
    return null;
  }
  function slugify(text, seen) {
    let slug = String(text).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-')
      .replace(/^-+|-+$/g, '') || 'section';
    if (seen) {
      if (seen.has(slug)) {
        let n = 2;
        while (seen.has(slug + '-' + n)) n++;
        slug = slug + '-' + n;
      }
      seen.add(slug);
    }
    return slug;
  }
  function inline(text) {
    /* Code spans are extracted first so their contents stay literal. */
    const codeSpans = [];
    /* Strip placeholder control chars from user text so they cannot
       collide with extracted code spans. */
    let s = String(text).replace(/[\u0001-\u0004]/g, '\uFFFD').replace(/`([^`]+)`/g, (m, code) => {
      codeSpans.push('<code>' + esc(code) + '</code>');
      return '\u0001' + (codeSpans.length - 1) + '\u0002';
    });
    s = esc(s);
    /* Generated link/image tags are held as placeholders while emphasis
       runs, so emphasis markers inside href/src/alt attributes (e.g.
       https://ex.com/_a_/b) are never substituted inside the attribute.
       Link labels stay inline so emphasis in a label still applies. */
    const protectedTags = [];
    const protect = (tag) => {
      protectedTags.push(tag);
      return '\u0003' + (protectedTags.length - 1) + '\u0004';
    };
    /* Images then links; URL must pass the allowlist or only text remains. */
    s = s.replace(/!\[([^\]]*)\]\(([^()\s]+(?:\([^()\s]*\)[^()\s]*)*)(?:\s+&quot;[^&]*&quot;)?\)/g, (m, alt, url) => {
      const safe = safeUrl(url.replace(/&amp;/g, '&'));
      return safe ? protect('<img src="' + esc(safe) + '" alt="' + alt + '">') : alt;
    });
    s = s.replace(/\[([^\]]+)\]\(([^()\s]+(?:\([^()\s]*\)[^()\s]*)*)(?:\s+&quot;[^&]*&quot;)?\)/g, (m, label, url) => {
      const safe = safeUrl(url.replace(/&amp;/g, '&'));
      return safe ? protect('<a href="' + esc(safe) + '">') + label + protect('</a>') : label;
    });
    s = s.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
    s = s.replace(/(^|[^\w])__([^_]+)__(?![\w])/g, '$1<strong>$2</strong>');
    s = s.replace(/(^|[^*])\*([^*\n]+)\*/g, '$1<em>$2</em>');
    s = s.replace(/(^|[^\w])_([^_\n]+)_(?![\w])/g, '$1<em>$2</em>');
    s = s.replace(/~~([^~]+)~~/g, '<del>$1</del>');
    s = s.replace(/\u0003(\d+)\u0004/g, (m, n) => protectedTags[Number(n)] || '');
    s = s.replace(/\u0001(\d+)\u0002/g, (m, n) => codeSpans[Number(n)] || '');
    return s;
  }
  function splitTableRow(line) {
    let t = line.trim();
    if (t.startsWith('|')) t = t.slice(1);
    if (t.endsWith('|') && !t.endsWith('\\|')) t = t.slice(0, -1);
    const cells = [];
    let cur = '', inCode = false;
    for (let i = 0; i < t.length; i++) {
      if (t[i] === '\\' && t[i + 1] === '|') { cur += '|'; i++; continue; }
      if (t[i] === '`') inCode = !inCode;
      if (t[i] === '|' && !inCode) { cells.push(cur.trim()); cur = ''; continue; }
      cur += t[i];
    }
    cells.push(cur.trim());
    return cells;
  }
  function isTableDivider(line) {
    return /^\s*\|?[\s:|-]+\|?\s*$/.test(line) && line.includes('-') &&
      splitTableRow(line).every((c) => /^:?-{1,}:?$/.test(c));
  }
  function alignment(cell) {
    if (cell.startsWith(':') && cell.endsWith(':')) return 'center';
    if (cell.endsWith(':')) return 'right';
    if (cell.startsWith(':')) return 'left';
    return '';
  }
  function renderMarkdown(text, depth) {
    depth = depth || 0;
    const src = String(text == null ? '' : text).replace(/\r\n?/g, '\n');
    const lines = src.split('\n');
    const html = [];
    const headings = [];
    const seenSlugs = new Set();
    let i = 0;
    function isBlank(l) { return l.trim() === ''; }
    while (i < lines.length) {
      const line = lines[i];
      if (isBlank(line)) { i++; continue; }
      const fence = line.match(/^```(\S*)\s*$/);
      if (fence) {
        const buf = [];
        i++;
        while (i < lines.length && !/^```\s*$/.test(lines[i])) buf.push(lines[i++]);
        i++; /* closing fence or EOF */
        html.push('<pre><code' + (fence[1] ? ' class="language-' + esc(fence[1]) + '"' : '') +
          '>' + esc(buf.join('\n')) + '\n</code></pre>');
        continue;
      }
      const heading = line.match(/^(#{1,6})\s+(.+?)\s*#*\s*$/);
      if (heading) {
        const level = heading[1].length;
        const plain = heading[2].replace(/[*`~]/g, '').replace(/\[([^\]]+)\]\([^)]*\)/g, '$1');
        const id = slugify(plain, seenSlugs);
        headings.push({ level, text: plain, id });
        html.push('<h' + level + ' id="' + id + '">' + inline(heading[2]) + '</h' + level + '>');
        i++;
        continue;
      }
      if (/^\s*(-{3,}|\*{3,}|_{3,})\s*$/.test(line)) { html.push('<hr>'); i++; continue; }
      if (i + 1 < lines.length && line.includes('|') && isTableDivider(lines[i + 1])) {
        const head = splitTableRow(line);
        const aligns = splitTableRow(lines[i + 1]).map(alignment);
        i += 2;
        const rows = [];
        while (i < lines.length && lines[i].includes('|') && !isBlank(lines[i])) {
          rows.push(splitTableRow(lines[i++]));
        }
        const width = Math.max(head.length, ...rows.map((r) => r.length));
        while (head.length < width) head.push('');
        let table = '<table><thead><tr>';
        head.forEach((c, idx) => {
          table += '<th' + (aligns[idx] ? ' class="align-' + aligns[idx] + '"' : '') +
            '>' + inline(c) + '</th>';
        });
        table += '</tr></thead><tbody>';
        for (const row of rows) {
          table += '<tr>';
          for (let idx = 0; idx < head.length; idx++) {
            table += '<td' + (aligns[idx] ? ' class="align-' + aligns[idx] + '"' : '') +
              '>' + inline(row[idx] || '') + '</td>';
          }
          table += '</tr>';
        }
        table += '</tbody></table>';
        html.push(table);
        continue;
      }
      if (/^\s*>\s?/.test(line)) {
        const buf = [];
        while (i < lines.length && /^\s*>\s?/.test(lines[i])) {
          buf.push(lines[i].replace(/^\s*>\s?/, ''));
          i++;
        }
        html.push('<blockquote>' + (depth >= 20
          ? '<p>' + esc(buf.join(' ')) + '</p>'
          : renderMarkdown(buf.join('\n'), depth + 1).html) + '</blockquote>');
        continue;
      }
      const ulItem = /^\s*[-*+]\s+(.*)$/;
      const olItem = /^\s*\d+[.)]\s+(.*)$/;
      if (ulItem.test(line) || olItem.test(line)) {
        const ordered = olItem.test(line);
        const startNo = ordered ? Number(line.match(/^\s*(\d+)[.)]/)[1]) : 1;
        const items = [];
        while (i < lines.length) {
          const m = lines[i].match(ordered ? olItem : ulItem);
          if (!m) break;
          items.push(m[1]);
          i++;
        }
        const tag = ordered ? 'ol' : 'ul';
        const openTag = ordered && startNo !== 1 ? '<ol start="' + startNo + '">' : '<' + tag + '>';
        const rendered = items.map((item) => {
          const task = item.match(/^\[( |x|X)\]\s+(.*)$/);
          if (task) {
            const checked = task[1].toLowerCase() === 'x';
            return '<li class="task"><input type="checkbox" disabled' +
              (checked ? ' checked' : '') + '> ' + inline(task[2]) + '</li>';
          }
          return '<li>' + inline(item) + '</li>';
        }).join('');
        html.push(openTag + rendered + '</' + tag + '>');
        continue;
      }
      /* Paragraph: gather until blank or a block starter. */
      const buf = [line.trim()];
      i++;
      while (i < lines.length && !isBlank(lines[i]) &&
             !/^(#{1,6})\s+/.test(lines[i]) && !/^```/.test(lines[i]) &&
             !/^\s*[-*+]\s+/.test(lines[i]) && !/^\s*\d+[.)]\s+/.test(lines[i]) &&
             !/^\s*>/.test(lines[i]) &&
             !/^\s*(-{3,}|\*{3,}|_{3,})\s*$/.test(lines[i]) &&
             !(lines[i].includes('|') && i + 1 < lines.length && isTableDivider(lines[i + 1]))) {
        buf.push(lines[i].trim());
        i++;
      }
      html.push('<p>' + inline(buf.join(' ')) + '</p>');
    }
    return { html: html.join('\n'), headings };
  }
  function tableOfContents(headings) {
    return headings.map((h) => '  '.repeat(h.level - 1) + '- [' + h.text + '](#' + h.id + ')')
      .join('\n');
  }
  function stats(text) {
    const src = String(text == null ? '' : text);
    const words = (src.match(/\S+/g) || []).length;
    const { headings } = renderMarkdown(src);
    return {
      characters: src.length,
      words,
      lines: src === '' ? 0 : src.split('\n').length,
      headings: headings.length,
      readingMinutes: Math.max(0, Math.round(words / 200)),
    };
  }
  function toPlainText(text) {
    const codeBlocks = [];
    const protectedText = String(text == null ? '' : text)
      .replace(/[\u0001\u0002]/g, '\uFFFD')
      .replace(/```[^\n]*\n([\s\S]*?)```/g, (m, code) => {
        codeBlocks.push(code);
        return '\u0001' + (codeBlocks.length - 1) + '\u0002';
      })
      .replace(/`([^`]+)`/g, (m, code) => {
        codeBlocks.push(code);
        return '\u0001' + (codeBlocks.length - 1) + '\u0002';
      });
    const plain = protectedText
      .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
      .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
      .replace(/^#{1,6}\s+/gm, '')
      .replace(/^\s*>\s?/gm, '')
      .replace(/^\s*[-*+]\s+\[( |x|X)\]\s+/gm, '')
      .replace(/^\s*[-*+]\s+/gm, '')
      .replace(/^\s*\d+[.)]\s+/gm, '')
      .replace(/(\*\*|__)(.*?)\1/g, '$2')
      .replace(/(\*)(.*?)\1/g, '$2')
      .replace(/(^|[^\w])_([^_\n]+)_(?![\w])/g, '$1$2')
      .replace(/~~(.*?)~~/g, '$1')
      .replace(/^\s*\|?[\s:|-]+\|?\s*$/gm, '')
      .replace(/\|/g, ' ')
      .replace(/\n{3,}/g, '\n\n')
      .replace(/\u0001(\d+)\u0002/g, (m, n) => codeBlocks[Number(n)] || '')
      .trim();
    /* Empty document: return '' so save/copy refuse honestly instead of
       reporting success for a lone newline. */
    return plain ? plain + '\n' : '';
  }
  function standaloneHtml(text, title) {
    if (!String(text == null ? '' : text).trim()) return '';
    const { html } = renderMarkdown(text);
    const t = esc(title || 'Document');
    return '<!DOCTYPE html>\n<html lang="en">\n<head>\n<meta charset="UTF-8">\n' +
      '<meta name="viewport" content="width=device-width, initial-scale=1.0">\n' +
      '<title>' + t + '</title>\n<style>\n' +
      'body{font-family:system-ui,sans-serif;max-width:760px;margin:2rem auto;padding:0 1rem;line-height:1.6;color:#1c1710;background:#fdf8ee}\n' +
      'pre{background:#241a0e;color:#f7ead2;padding:1rem;border-radius:8px;overflow:auto}\n' +
      'code{background:#efe3c8;padding:0 .3em;border-radius:4px}pre code{background:none;padding:0}\n' +
      'table{border-collapse:collapse}th,td{border:1px solid #c9a86a;padding:.35rem .6rem}' +
      '.align-left{text-align:left}.align-center{text-align:center}.align-right{text-align:right}\n' +
      'blockquote{border-left:3px solid #c4121c;margin-left:0;padding-left:1rem;color:#5a4a30}\n' +
      'a{color:#9c0f18}img{max-width:100%}\n</style>\n</head>\n<body>\n' +
      html + '\n</body>\n</html>\n';
  }
  const SNIPPETS = [
    { name: 'Heading 2', text: '\n## Heading\n\n' },
    { name: 'Bold / italic', text: '**bold** and *italic* ' },
    { name: 'Link', text: '[link text](https://example.com) ' },
    { name: 'Image', text: '![alt text](https://example.com/image.png) ' },
    { name: 'Code block', text: '\n```\ncode here\n```\n\n' },
    { name: 'Table', text: '\n| Column A | Column B |\n|---|---:|\n| value | 42 |\n\n' },
    { name: 'Task list', text: '\n- [ ] First task\n- [x] Done task\n\n' },
    { name: 'Quote', text: '\n> Quoted text\n\n' },
  ];
  const TEMPLATES = [
    { name: 'README', text: '# Project name\n\nShort description of the project.\n\n## Features\n\n- Feature one\n- Feature two\n\n## Install\n\n```\ninstall command\n```\n\n## Usage\n\nHow to use it.\n' },
    { name: 'Meeting notes', text: '# Meeting notes\n\nDate: \nAttendees: \n\n## Agenda\n\n- Topic one\n\n## Decisions\n\n- \n\n## Action items\n\n- [ ] Owner: task\n' },
    { name: 'Blog post', text: '# Post title\n\nOpening paragraph that hooks the reader.\n\n## First section\n\nBody text.\n\n## Conclusion\n\nClosing thoughts.\n' },
  ];
  const api = { LIMITS, emptyState, normalizeState, esc, safeUrl, slugify,
    renderMarkdown, tableOfContents, stats, toPlainText, standaloneHtml,
    SNIPPETS, TEMPLATES };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.MarkdownCore = api;
})(typeof window !== 'undefined' ? window : globalThis);
