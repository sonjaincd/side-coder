const STYLE_ID = 'sc-viewer-html-style';

function ensureStyles() {
  if (document.getElementById(STYLE_ID)) return;
  const style = document.createElement('style');
  style.id = STYLE_ID;
  style.textContent = `
    .sc-html-viewer {
      display: flex;
      flex-direction: column;
      height: calc(100vh - 150px);
      min-height: 460px;
      background: #141414;
    }
    .sc-html-toolbar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      padding: 6px 12px;
      background: #1f1f1f;
      border-bottom: 1px solid #2e2e2e;
      font-size: 12px;
      color: #a0a0a0;
      flex-shrink: 0;
    }
    .sc-html-url {
      font-family: Consolas, "Courier New", monospace;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      opacity: 0.85;
    }
    .sc-html-actions {
      display: flex;
      align-items: center;
      gap: 6px;
      flex-shrink: 0;
    }
    .sc-html-btn {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      padding: 3px 10px;
      font-size: 12px;
      border-radius: 4px;
      border: 1px solid #3c3c3c;
      background: #2b2b2b;
      color: #e0e0e0;
      cursor: pointer;
      text-decoration: none;
    }
    .sc-html-btn:hover {
      background: #383838;
      color: #ffffff;
    }
    .sc-html-frame {
      flex: 1;
      width: 100%;
      border: 0;
      background: #ffffff;
    }
    .sc-html-raw-source {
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

function buildPreviewUrl(relPath) {
  const encoded = String(relPath || '')
    .replace(/\\/g, '/')
    .replace(/^\/+/, '')
    .split('/')
    .map(seg => encodeURIComponent(seg))
    .join('/');
  return '/preview/' + encoded;
}

export function render(container, ctx) {
  ensureStyles();
  container.innerHTML = '';
  container.style.position = 'relative';

  const isEn = typeof window.getLang === 'function' && window.getLang() === 'en';
  const previewUrl = buildPreviewUrl(ctx.path || '');

  const root = document.createElement('div');
  root.className = 'sc-html-viewer';

  const toolbar = document.createElement('div');
  toolbar.className = 'sc-html-toolbar';

  const urlSpan = document.createElement('span');
  urlSpan.className = 'sc-html-url';
  urlSpan.textContent = previewUrl;
  urlSpan.title = previewUrl;

  const actions = document.createElement('div');
  actions.className = 'sc-html-actions';

  const reloadBtn = document.createElement('button');
  reloadBtn.type = 'button';
  reloadBtn.className = 'sc-html-btn';
  reloadBtn.textContent = isEn ? 'Reload' : '刷新预览';

  const openLink = document.createElement('a');
  openLink.className = 'sc-html-btn';
  openLink.href = previewUrl;
  openLink.target = '_blank';
  openLink.rel = 'noopener';
  openLink.textContent = isEn ? 'Open in New Tab ↗' : '新标签页打开 ↗';

  actions.appendChild(reloadBtn);
  actions.appendChild(openLink);
  toolbar.appendChild(urlSpan);
  toolbar.appendChild(actions);

  const iframe = document.createElement('iframe');
  iframe.className = 'sc-html-frame';
  iframe.src = previewUrl;
  iframe.setAttribute('sandbox', 'allow-scripts allow-forms');

  reloadBtn.onclick = () => {
    iframe.src = previewUrl + '?t=' + Date.now();
  };

  root.appendChild(toolbar);
  root.appendChild(iframe);
  container.appendChild(root);

  const rawPre = document.createElement('pre');
  rawPre.className = 'sc-html-raw-source';
  rawPre.textContent = `<!-- RAW HTML SOURCE (${ctx.path || ''}) -->\n${ctx.content || ''}\n<!-- END RAW HTML SOURCE -->`;
  container.appendChild(rawPre);
}