const STYLE_ID = 'sc-viewer-image-style';

function ensureStyles() {
  if (document.getElementById(STYLE_ID)) return;
  const style = document.createElement('style');
  style.id = STYLE_ID;
  style.textContent = `
    .sc-img-viewer {
      display: flex;
      flex-direction: column;
      background: #181818;
    }
    .sc-img-toolbar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      padding: 6px 12px;
      border-bottom: 1px solid #2b2b2b;
      background: #202020;
      font-size: 12px;
      color: #aaaaaa;
      flex-wrap: wrap;
    }
    .sc-img-meta {
      display: flex;
      align-items: center;
      gap: 10px;
      font-family: Consolas, monospace;
    }
    .sc-img-actions {
      display: flex;
      align-items: center;
      gap: 6px;
    }
    .sc-img-actions button,
    .sc-img-actions a {
      padding: 2px 8px;
      font-size: 12px;
      border-radius: 4px;
      border: 1px solid #3c3c3c;
      background: #2a2d2e;
      color: #d4d4d4;
      cursor: pointer;
      text-decoration: none;
      line-height: 1.5;
    }
    .sc-img-actions button:hover,
    .sc-img-actions a:hover {
      background: #37373d;
      color: #ffffff;
    }
    .sc-img-actions button.active {
      border-color: var(--sc-accent, #0e639c);
      color: #ffffff;
    }
    .sc-img-stage {
      padding: 16px;
      display: flex;
      justify-content: center;
      align-items: center;
      overflow: auto;
      min-height: 160px;
      max-height: 72vh;
      background-image:
        linear-gradient(45deg, #252526 25%, transparent 25%),
        linear-gradient(-45deg, #252526 25%, transparent 25%),
        linear-gradient(45deg, transparent 75%, #252526 75%),
        linear-gradient(-45deg, transparent 75%, #252526 75%);
      background-size: 16px 16px;
      background-position: 0 0, 0 8px, 8px -8px, -8px 0;
      background-color: #1e1e1e;
    }
    .sc-img-stage.bg-dark {
      background-image: none;
      background-color: #111111;
    }
    .sc-img-stage.bg-light {
      background-image: none;
      background-color: #f3f3f3;
    }
    .sc-img-stage img {
      display: block;
      max-width: 100%;
      max-height: 66vh;
      width: auto;
      height: auto;
      object-fit: contain;
      cursor: zoom-in;
      border-radius: 2px;
      box-shadow: 0 4px 18px rgba(0, 0, 0, 0.35);
    }
    .sc-img-stage.actual-size {
      justify-content: flex-start;
      align-items: flex-start;
    }
    .sc-img-stage.actual-size img {
      max-width: none;
      max-height: none;
      cursor: zoom-out;
    }
    .sc-img-err {
      padding: 20px;
      color: #f48771;
      font-size: 13px;
    }
  `;
  document.head.appendChild(style);
}

function tr(key, fallback) {
  return typeof window.t === 'function' ? window.t(key) : fallback;
}

export function render(container, ctx) {
  ensureStyles();
  const rawUrl = ctx.rawUrl || '';
  const sizeLabel = ctx.sizeLabel || '';

  container.innerHTML = '';
  const root = document.createElement('div');
  root.className = 'sc-img-viewer';

  const toolbar = document.createElement('div');
  toolbar.className = 'sc-img-toolbar';

  const meta = document.createElement('div');
  meta.className = 'sc-img-meta';
  const dimSpan = document.createElement('span');
  dimSpan.textContent = '...';
  meta.appendChild(dimSpan);
  if (sizeLabel) {
    const sizeSpan = document.createElement('span');
    sizeSpan.textContent = sizeLabel;
    meta.appendChild(sizeSpan);
  }

  const actions = document.createElement('div');
  actions.className = 'sc-img-actions';

  const bgModes = [
    { cls: '', label: tr('imgBgChecker', 'BG: Checker') },
    { cls: 'bg-dark', label: tr('imgBgDark', 'BG: Dark') },
    { cls: 'bg-light', label: tr('imgBgLight', 'BG: Light') },
  ];

  const zoomBtn = document.createElement('button');
  zoomBtn.type = 'button';
  zoomBtn.textContent = '1:1';

  const bgBtn = document.createElement('button');
  bgBtn.type = 'button';
  bgBtn.textContent = bgModes[0].label;

  const openLink = document.createElement('a');
  openLink.href = rawUrl;
  openLink.target = '_blank';
  openLink.rel = 'noopener';
  openLink.textContent = tr('imgOpen', 'Open ↗');

  actions.appendChild(zoomBtn);
  actions.appendChild(bgBtn);
  actions.appendChild(openLink);

  toolbar.appendChild(meta);
  toolbar.appendChild(actions);

  const stage = document.createElement('div');
  stage.className = 'sc-img-stage';

  const img = document.createElement('img');
  img.alt = ctx.path || 'image';
  img.src = rawUrl;

  const toggleZoom = () => {
    const isActual = stage.classList.toggle('actual-size');
    zoomBtn.classList.toggle('active', isActual);
    zoomBtn.textContent = isActual ? tr('imgFit', 'Fit') : '1:1';
  };
  zoomBtn.onclick = toggleZoom;
  img.onclick = toggleZoom;

  let bgIdx = 0;
  bgBtn.onclick = () => {
    stage.classList.remove('bg-dark', 'bg-light');
    bgIdx = (bgIdx + 1) % bgModes.length;
    if (bgModes[bgIdx].cls) stage.classList.add(bgModes[bgIdx].cls);
    bgBtn.textContent = bgModes[bgIdx].label;
  };

  img.onload = () => {
    dimSpan.textContent = `${img.naturalWidth} × ${img.naturalHeight} px`;
  };
  img.onerror = () => {
    stage.innerHTML = '';
    const errDiv = document.createElement('div');
    errDiv.className = 'sc-img-err';
    errDiv.textContent = tr('imgLoadFail', 'Failed to load image preview.');
    stage.appendChild(errDiv);
  };

  stage.appendChild(img);
  root.appendChild(toolbar);
  root.appendChild(stage);
  container.appendChild(root);
}