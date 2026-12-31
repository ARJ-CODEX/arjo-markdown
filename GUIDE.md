# ARJO Markdown — Guide

Write Markdown with a live, safe preview; export standalone HTML or plain
text. Fully offline.

## Editor

- The preview updates as you type. Raw HTML in the document is always
  escaped, and links/images keep only `http:`, `https:`, `mailto:`, in-page
  `#anchors` and data-URI images — `javascript:` and similar are removed.
  Remote `https:` images are not fetched in the offline preview (alt text
  shows); they still appear in exported standalone HTML.
- **Insert snippet** adds headings, links, tables, task lists and more at the
  cursor. **Template** loads a README, meeting-notes or blog-post starter
  (replacing the document asks first, Undo is offered).
- Word/character/line counts, heading count and reading time are shown live.

## Supported Markdown

Headings (`#`–`######`, with anchor ids), paragraphs, **bold**, *italic*,
~~strikethrough~~, `inline code`, fenced code blocks with language class,
links, images, unordered/ordered/task lists, tables with column alignment,
blockquotes and horizontal rules.

## Outline

Heading outline plus a copyable/insertable table of contents with anchor
links. Duplicate headings get unique anchors.

## Export

- **Save Markdown…** — the source document.
- **Save standalone HTML…** — one self-contained file with its own styling,
  no network needed.
- **Save plain text…** — markup stripped.
- Copy Markdown / HTML fragment / plain text / table of contents.

## Limits

Documents up to 8 MB. Drafts are kept locally; closing with changes not yet
saved to a file asks first.

## Keyboard

Ctrl+1…Ctrl+4 switch views. Esc closes the menu or a dialog.
