const STYLE_ID = 'sc-viewer-markdown-style';

function ensureStyles() {
  if (document.getElementById(STYLE_ID)) return;
  const style = document.createElement('style');
  style.id = STYLE_ID;
  style.textContent = `
    .sc-md-viewer {
      padding: 20px 28px;
      background: #181818;
      color: #d4d4d4;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "PingFang SC", "Microsoft YaHei", sans-serif;
      font-size: 14.5px;
      line-height: 1.72;
      max-width: 100%;
      box-sizing: border-box;
      overflow-x: hidden;
      word-break: break-word;
      overflow-wrap: anywhere;
    }
    .sc-md-viewer h1, .sc-md-viewer h2, .sc-md-viewer h3,
    .sc-md-viewer h4, .sc-md-viewer h5, .sc-md-viewer h6 {
      margin: 1.2em 0 0.55em;
      font-weight: 600;
      color: #f0f0f0;
      line-height: 1.35;
      scroll-margin-top: 16px;
    }
    .sc-md-viewer > :first-child { margin-top: 0; }
    .sc-md-viewer h1 { font-size: 1.75em; padding-bottom: 0.3em; border-bottom: 1px solid #2e2e2e; }
    .sc-md-viewer h2 { font-size: 1.4em; padding-bottom: 0.25em; border-bottom: 1px solid #2b2b2b; }
    .sc-md-viewer h3 { font-size: 1.18em; }
    .sc-md-viewer p { margin: 0.65em 0; }
    .sc-md-viewer a { color: #58a6ff; text-decoration: none; }
    .sc-md-viewer a:hover { text-decoration: underline; }
    .sc-md-viewer hr { border: 0; border-top: 1px solid #303030; margin: 1.4em 0; }
    .sc-md-viewer blockquote {
      margin: 0.8em 0;
      padding: 6px 14px;
      border-left: 3px solid var(--sc-accent, #0e639c);
      background: rgba(255, 255, 255, 0.03);
      color: #b5b5b5;
    }
    .sc-md-viewer blockquote > :first-child { margin-top: 0; }
    .sc-md-viewer blockquote > :last-child { margin-bottom: 0; }
    .sc-md-viewer ul, .sc-md-viewer ol { margin: 0.6em 0; padding-left: 1.6em; }
    .sc-md-viewer li { margin: 0.25em 0; }
    .sc-md-viewer code {
      font-family: Consolas, "Courier New", monospace;
      font-size: 0.9em;
      padding: 1px 5px;
      border-radius: 4px;
      background: #252526;
      color: #e6c07b;
      overflow-wrap: anywhere;
      word-break: break-word;
    }
    .sc-md-viewer pre {
      margin: 0.85em 0;
      padding: 12px 14px;
      border-radius: 6px;
      background: #121212;
      border: 1px solid #2b2b2b;
      max-width: 100%;
      box-sizing: border-box;
      overflow-x: auto;
    }
    .sc-md-viewer pre code {
      padding: 0;
      background: transparent;
      color: #d4d4d4;
      font-size: 13px;
      line-height: 1.55;
      overflow-wrap: normal;
      word-break: normal;
    }
    .sc-md-table-wrap {
      width: 100%;
      max-width: 100%;
      overflow-x: auto;
      margin: 0.9em 0;
    }
    .sc-md-viewer table {
      width: 100%;
      border-collapse: collapse;
      margin: 0;
      font-size: 13.5px;
    }
    .sc-md-viewer th, .sc-md-viewer td {
      border: 1px solid #303030;
      padding: 7px 10px;
      vertical-align: top;
    }
    .sc-md-viewer th {
      background: #222222;
      color: #ececec;
      font-weight: 600;
    }
    .sc-md-viewer img {
      max-width: 100%;
      height: auto;
      border-radius: 4px;
      border: 1px solid #2e2e2e;
      vertical-align: middle;
    }
    .sc-md-viewer td img {
      max-height: 360px;
      object-fit: contain;
    }
    .sc-md-raw-source {
      position: absolute;
      width: 1px;
      height: 1px;
      padding: 0;
      margin: -1px;
      overflow: hidden;
      clip: rect(0, 0, 0, 0);
      clip-path: inset(50%);
      white-space: pre;
      border: 0;
      opacity: 0;
      pointer-events: none;
      user-select: none;
    }
  `;
  document.head.appendChild(style);
}

function esc(s) {
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function resolveRelativeFile(baseFile, rawHref) {
  const href = String(rawHref || '').trim();
  if (!href || /^(?:https?:|data:|mailto:|tel:|javascript:|#)/i.test(href)) return null;
  let decoded = href;
  try {
    decoded = decodeURIComponent(href);
  } catch (e) {}
  const baseParts = String(baseFile || '').split('/').slice(0, -1);
  const relParts = decoded.replace(/\\/g, '/').split('/');
  const stack = decoded.startsWith('/') ? [] : [...baseParts];
  for (const seg of relParts) {
    if (!seg || seg === '.') continue;
    if (seg === '..') stack.pop();
    else stack.push(seg);
  }
  return stack.join('/');
}

function resolveLocalImageUrl(baseFile, rawHref) {
  const href = String(rawHref || '').trim();
  if (!href) return '';
  if (/^https?:\/\//i.test(href)) return href;
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(href) || href.startsWith('#')) return '';
  const rel = resolveRelativeFile(baseFile, href);
  return rel ? '/api/raw?path=' + encodeURIComponent(rel) : '';
}

export function slugifyHeading(rawText) {
  const plain = String(rawText || '')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/!\[([^\]]*)\]\([^)]+\)/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/[*_~]/g, '')
    .trim()
    .toLowerCase();
  return plain
    .replace(/[^\p{L}\p{N}\s-]/gu, '')
    .trim()
    .replace(/\s+/g, '-');
}

function formatEmphasis(escapedText) {
  let s = escapedText;
  s = s.replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>');
  s = s.replace(/__([^_\n]+)__/g, '<strong>$1</strong>');
  s = s.replace(/~~([^~\n]+)~~/g, '<del>$1</del>');
  s = s.replace(/(^|[^*])\*([^*\n]+)\*(?!\*)/g, '$1<em>$2</em>');
  return s;
}

function parseHtmlAttrs(raw) {
  const attrs = {};
  const re = /([a-zA-Z_:][-a-zA-Z0-9_:.]*)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/g;
  let m;
  while ((m = re.exec(String(raw || ''))) !== null) {
    attrs[m[1].toLowerCase()] = m[2] ?? m[3] ?? m[4] ?? '';
  }
  return attrs;
}

function extractSafeAlignStyle(attrText) {
  const attrs = parseHtmlAttrs(attrText);
  const align = String(attrs.align || '').trim().toLowerCase();
  if (align === 'left' || align === 'center' || align === 'right') {
    return ` style="text-align:${align}"`;
  }
  return '';
}

function renderSafeLinkHtml(labelHtml, url, baseFile) {
  const trimmedUrl = String(url || '').trim();
  if (/^https?:\/\//i.test(trimmedUrl)) {
    return `<a href="${esc(trimmedUrl)}" target="_blank" rel="noopener">${labelHtml}</a>`;
  }
  if (/^mailto:/i.test(trimmedUrl)) {
    return `<a href="${esc(trimmedUrl)}">${labelHtml}</a>`;
  }
  if (trimmedUrl.startsWith('#')) {
    return `<a href="${esc(trimmedUrl)}" data-md-hash="${esc(trimmedUrl.slice(1))}">${labelHtml}</a>`;
  }
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmedUrl)) {
    return labelHtml;
  }
  const hashIdx = trimmedUrl.indexOf('#');
  const rawPath = hashIdx >= 0 ? trimmedUrl.slice(0, hashIdx) : trimmedUrl;
  const rawHash = hashIdx >= 0 ? trimmedUrl.slice(hashIdx + 1) : '';
  const resolved = resolveRelativeFile(baseFile, rawPath);
  if (resolved) {
    return `<a href="${esc(trimmedUrl)}" data-md-file="${esc(resolved)}" data-md-hash="${esc(rawHash)}">${labelHtml}</a>`;
  }
  return labelHtml;
}

function renderSafeHtmlImg(attrText, baseFile) {
  const attrs = parseHtmlAttrs(attrText);
  const src = resolveLocalImageUrl(baseFile, attrs.src || '');
  const alt = attrs.alt || '';
  if (!src) return esc(alt);
  const parts = [`src="${esc(src)}"`, `alt="${esc(alt)}"`, 'loading="lazy"'];
  if (attrs.width && /^\d+(?:px|%)?$/i.test(attrs.width.trim())) {
    parts.push(`width="${esc(attrs.width.trim())}"`);
  }
  if (attrs.height && /^\d+(?:px|%)?$/i.test(attrs.height.trim())) {
    parts.push(`height="${esc(attrs.height.trim())}"`);
  }
  if (attrs.title) {
    parts.push(`title="${esc(attrs.title)}"`);
  }
  return `<img ${parts.join(' ')}>`;
}

function renderInline(text, baseFile) {
  const slots = [];
  const pushSlot = (html) => {
    const idx = slots.length;
    slots.push(html);
    return `\u0000SLOT${idx}\u0000`;
  };
  const restoreSlots = (str) =>
    str.replace(/\u0000SLOT(\d+)\u0000/g, (_, i) => slots[Number(i)] || '');

  // 1. Inline code
  let s = String(text).replace(/`([^`\n]+)`/g, (_, code) =>
    pushSlot(`<code>${esc(code)}</code>`)
  );

  // 2. Images: ![alt](url)
  s = s.replace(/!\[([^\]]*)\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g, (_, alt, url) => {
    const src = resolveLocalImageUrl(baseFile, url);
    if (!src) return pushSlot(esc(alt));
    return pushSlot(`<img src="${esc(src)}" alt="${esc(alt)}" loading="lazy">`);
  });

  // 3. Links: [text](url) with protocol allowlist
  s = s.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_, label, url) => {
    const labelHtml = restoreSlots(formatEmphasis(esc(label)));
    return pushSlot(renderSafeLinkHtml(labelHtml, url, baseFile));
  });

  // 3.5 Safe inline HTML allowlist (br, img, a, basic formatting)
  s = s.replace(/<br\s*\/?>/gi, () => pushSlot('<br>'));
  s = s.replace(/<img\s+([^>]*?)\/?>/gi, (_, attrText) =>
    pushSlot(renderSafeHtmlImg(attrText, baseFile))
  );
  s = s.replace(/<a\s+([^>]*?)>([\s\S]*?)<\/a>/gi, (_, attrText, inner) => {
    const attrs = parseHtmlAttrs(attrText);
    const innerHtml = renderInline(restoreSlots(inner), baseFile);
    return pushSlot(renderSafeLinkHtml(innerHtml, attrs.href || '', baseFile));
  });
  s = s.replace(/<(strong|b|em|i|del|s|code|kbd|sub|sup)>([\s\S]*?)<\/\1>/gi, (_, tag, inner) => {
    const t = tag.toLowerCase();
    const innerHtml = t === 'code'
      ? esc(restoreSlots(inner))
      : renderInline(restoreSlots(inner), baseFile);
    return pushSlot(`<${t}>${innerHtml}</${t}>`);
  });

  // 4. Escape remaining plain text and apply inline emphasis
  s = formatEmphasis(esc(s));
  return restoreSlots(s);
}

function parseTableRow(line) {
  let s = line.trim();
  if (s.startsWith('|')) s = s.slice(1);
  if (s.endsWith('|') && !s.endsWith('\\|')) s = s.slice(0, -1);

  const cells = [];
  let cur = '';
  let inCode = false;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (ch === '\\' && i + 1 < s.length && s[i + 1] === '|') {
      cur += '|';
      i++;
      continue;
    }
    if (ch === '`') {
      inCode = !inCode;
      cur += ch;
      continue;
    }
    if (ch === '|' && !inCode) {
      cells.push(cur.trim());
      cur = '';
      continue;
    }
    cur += ch;
  }
  cells.push(cur.trim());
  return cells;
}

function isTableSep(line) {
  const cells = parseTableRow(line);
  return cells.length > 0 && cells.every(c => /^:?-{3,}:?$/.test(c));
}

function parseAligns(line) {
  return parseTableRow(line).map(c => {
    if (c.startsWith(':') && c.endsWith(':')) return 'center';
    if (c.endsWith(':')) return 'right';
    if (c.startsWith(':')) return 'left';
    return '';
  });
}

function markdownToHtml(md, baseFile, slugCounts = new Map()) {
  const lines = String(md || '').replace(/\r\n/g, '\n').split('\n');
  const out = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    if (!trimmed) {
      i++;
      continue;
    }

    // Fenced code block
    const fence = trimmed.match(/^```([\w-]*)/);
    if (fence) {
      const lang = fence[1] || '';
      const buf = [];
      i++;
      while (i < lines.length && !lines[i].trim().startsWith('```')) {
        buf.push(lines[i]);
        i++;
      }
      if (i < lines.length) i++;
      out.push(`<pre><code class="lang-${esc(lang)}">${esc(buf.join('\n'))}</code></pre>`);
      continue;
    }

    // Safe block HTML allowlist (p, div, h1-h6 with optional align)
    const htmlBlock = trimmed.match(/^<(p|div|h[1-6])(\s+[^>]*)?>([\s\S]*)$/i);
    if (htmlBlock) {
      const tag = htmlBlock[1].toLowerCase();
      const alignStyle = extractSafeAlignStyle(htmlBlock[2] || '');
      const closeRe = new RegExp(`</${tag}>`, 'i');
      let inner = '';
      if (closeRe.test(htmlBlock[3])) {
        inner = htmlBlock[3].replace(closeRe, '').trim();
        i++;
      } else {
        const buf = [];
        if (htmlBlock[3].trim()) buf.push(htmlBlock[3].trim());
        i++;
        while (i < lines.length && !closeRe.test(lines[i])) {
          buf.push(lines[i]);
          i++;
        }
        if (i < lines.length) {
          const tail = lines[i].replace(closeRe, '').trim();
          if (tail) buf.push(tail);
          i++;
        }
        inner = buf.join('\n').trim();
      }
      if (/^h[1-6]$/.test(tag)) {
        const baseSlug = slugifyHeading(inner.replace(/<[^>]+>/g, ''));
        let anchorAttr = '';
        if (baseSlug) {
          const count = slugCounts.get(baseSlug) || 0;
          slugCounts.set(baseSlug, count + 1);
          const slug = count === 0 ? baseSlug : `${baseSlug}-${count}`;
          anchorAttr = ` data-md-anchor="${esc(slug)}"`;
        }
        out.push(`<${tag}${anchorAttr}${alignStyle}>${renderInline(inner, baseFile)}</${tag}>`);
      } else if (tag === 'div') {
        out.push(`<div${alignStyle}>${markdownToHtml(inner, baseFile, slugCounts)}</div>`);
      } else {
        out.push(`<p${alignStyle}>${renderInline(inner, baseFile)}</p>`);
      }
      continue;
    }

    // Heading
    const h = trimmed.match(/^(#{1,6})\s+(.+)$/);
    if (h) {
      const lvl = h[1].length;
      const rawTitle = h[2].trim();
      const baseSlug = slugifyHeading(rawTitle);
      let anchorAttr = '';
      if (baseSlug) {
        const count = slugCounts.get(baseSlug) || 0;
        slugCounts.set(baseSlug, count + 1);
        const slug = count === 0 ? baseSlug : `${baseSlug}-${count}`;
        anchorAttr = ` data-md-anchor="${esc(slug)}"`;
      }
      out.push(`<h${lvl}${anchorAttr}>${renderInline(rawTitle, baseFile)}</h${lvl}>`);
      i++;
      continue;
    }

    // Horizontal rule
    if (/^(?:---+|\*\*\*+|___+)$/.test(trimmed)) {
      out.push('<hr>');
      i++;
      continue;
    }

    // Table
    if (line.includes('|') && i + 1 < lines.length && isTableSep(lines[i + 1])) {
      const headers = parseTableRow(line);
      const aligns = parseAligns(lines[i + 1]);
      i += 2;
      const rows = [];
      while (i < lines.length && lines[i].trim() && lines[i].includes('|')) {
        rows.push(parseTableRow(lines[i]));
        i++;
      }
      const thHtml = headers
        .map((c, idx) => `<th${aligns[idx] ? ` style="text-align:${aligns[idx]}"` : ''}>${renderInline(c, baseFile)}</th>`)
        .join('');
      const tbHtml = rows
        .map(r => '<tr>' + headers.map((_, idx) => {
          const val = r[idx] || '';
          return `<td${aligns[idx] ? ` style="text-align:${aligns[idx]}"` : ''}>${renderInline(val, baseFile)}</td>`;
        }).join('') + '</tr>')
        .join('');
      out.push(`<div class="sc-md-table-wrap"><table><thead><tr>${thHtml}</tr></thead><tbody>${tbHtml}</tbody></table></div>`);
      continue;
    }

    // Blockquote
    if (trimmed.startsWith('>')) {
      const buf = [];
      while (i < lines.length && lines[i].trim().startsWith('>')) {
        buf.push(lines[i].trim().replace(/^>\s?/, ''));
        i++;
      }
      out.push(`<blockquote>${markdownToHtml(buf.join('\n'), baseFile, slugCounts)}</blockquote>`);
      continue;
    }

    // Unordered list
    if (/^[-*+]\s+/.test(trimmed)) {
      const items = [];
      while (i < lines.length && /^[-*+]\s+/.test(lines[i].trim())) {
        items.push(`<li>${renderInline(lines[i].trim().replace(/^[-*+]\s+/, ''), baseFile)}</li>`);
        i++;
      }
      out.push(`<ul>${items.join('')}</ul>`);
      continue;
    }

    // Ordered list
    if (/^\d+\.\s+/.test(trimmed)) {
      const items = [];
      while (i < lines.length && /^\d+\.\s+/.test(lines[i].trim())) {
        items.push(`<li>${renderInline(lines[i].trim().replace(/^\d+\.\s+/, ''), baseFile)}</li>`);
        i++;
      }
      out.push(`<ol>${items.join('')}</ol>`);
      continue;
    }

    // Paragraph
    const pBuf = [];
    while (
      i < lines.length &&
      lines[i].trim() &&
      !/^```/.test(lines[i].trim()) &&
      !/^#{1,6}\s+/.test(lines[i].trim()) &&
      !/^(?:---+|\*\*\*+|___+)$/.test(lines[i].trim()) &&
      !lines[i].trim().startsWith('>') &&
      !/^<(?:p|div|h[1-6])(?:\s|>)/i.test(lines[i].trim()) &&
      !/^[-*+]\s+/.test(lines[i].trim()) &&
      !/^\d+\.\s+/.test(lines[i].trim()) &&
      !(lines[i].includes('|') && i + 1 < lines.length && isTableSep(lines[i + 1]))
    ) {
      pBuf.push(lines[i].trim());
      i++;
    }
    out.push(`<p>${renderInline(pBuf.join(' '), baseFile)}</p>`);
  }

  return out.join('\n');
}

export function scrollToAnchor(container, rawHash) {
  if (!container || !rawHash) return false;
  let target = String(rawHash).replace(/^#/, '');
  try {
    target = decodeURIComponent(target);
  } catch (e) {}
  const normalized = slugifyHeading(target) || target.toLowerCase();
  const headings = container.querySelectorAll('[data-md-anchor]');
  for (const el of headings) {
    const val = el.getAttribute('data-md-anchor') || '';
    if (val === target || val === normalized || val.toLowerCase() === target.toLowerCase()) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      return true;
    }
  }
  return false;
}

export function render(container, ctx) {
  ensureStyles();
  container.innerHTML = '';
  const root = document.createElement('div');
  root.className = 'sc-md-viewer';
  root.innerHTML = markdownToHtml(ctx.content || '', ctx.path || '');

  root.addEventListener('click', (e) => {
    const a = e.target.closest('a');
    if (!a || !root.contains(a)) return;
    const localFile = a.dataset.mdFile;
    const hash = a.dataset.mdHash || '';
    if (localFile) {
      e.preventDefault();
      if (typeof ctx.onNavigate === 'function') {
        ctx.onNavigate(localFile, hash);
      }
      return;
    }
    if (hash) {
      e.preventDefault();
      scrollToAnchor(root, hash);
    }
  });

  container.style.position = 'relative';
  container.appendChild(root);

  const rawPre = document.createElement('pre');
  rawPre.className = 'sc-md-raw-source';
  rawPre.textContent = `<!-- RAW MARKDOWN SOURCE (${ctx.path || ''}) -->\n${ctx.content || ''}\n<!-- END RAW MARKDOWN SOURCE -->`;
  container.appendChild(rawPre);

  if (ctx.initialHash) {
    scrollToAnchor(root, ctx.initialHash);
  }
}