let allFiles = [];
let allDirs = [];
let allFileMtimes = {};
let allGitStatus = {};
const FILE_SORT_STORAGE_KEY = 'code_desk_file_sort';
let fileSortMode = 'name';
let selectedFiles = [];
let activeTabFile = '';
let prevSelectedCount = 0;
let collapsedDirs = new Set();
let initialCollapseApplied = false;
let editingFiles = new Set();
let readingModeFiles = new Set();
const editDrafts = new Map();
let pendingChanges = [];
let pendingPatchProject = "";
let pendingPatchSummary = "";
let pendingPatchClipHash = "";
let pendingDeleteChanges = [];
let pendingDeleteProject = "";
let pendingDeleteSummary = "";
let pendingDeleteClipHash = "";
const READING_EXTS = ['.md', '.markdown', '.txt', '.rst', '.adoc'];
const MARKDOWN_EXTS = ['.md', '.markdown'];
const HTML_EXTS = ['.html', '.htm'];
const BINARY_IMAGE_EXTS = ['.png', '.jpg', '.jpeg', '.gif', '.webp', '.bmp', '.ico'];
function isBinaryImageFile(filePath) {
  const lower = String(filePath || '').toLowerCase();
  return BINARY_IMAGE_EXTS.some(ext => lower.endsWith(ext));
}
function isMarkdownFile(filePath) {
  const lower = String(filePath || '').toLowerCase();
  return MARKDOWN_EXTS.some(ext => lower.endsWith(ext));
}
function isHtmlFile(filePath) {
  const lower = String(filePath || '').toLowerCase();
  return HTML_EXTS.some(ext => lower.endsWith(ext));
}

const VIEWER_MODULES = [
  { exts: BINARY_IMAGE_EXTS, loader: () => import('/static/viewers/image.js') },
];

function getViewerModule(filePath) {
  const lower = String(filePath || '').toLowerCase();
  return VIEWER_MODULES.find(v => v.exts.some(ext => lower.endsWith(ext))) || null;
}

const _origFetch = window.fetch.bind(window);
window.fetch = (input, init = {}) => {
  const url = typeof input === 'string' ? input : (input && input.url) || '';
  if (url.startsWith('/api/') && ((init.method || 'GET').toUpperCase() === 'POST' || url.startsWith('/api/clipboard'))) {
    init = {
      ...init,
      headers: {
        ...(init.headers || {}),
        'X-CodeDesk-Token': window.__CODE_DESK_TOKEN__ || '',
      },
    };
  }
  return _origFetch(input, init);
};
let messageHistory = [];
let metaInfo = {
  version: "",
  project: "",
  project_version: "0.1.0",
  root: "",
  readonly: false,
  theme_enabled: true,
  theme: "",
  depth: "light",
  lang: "auto",
  lang_trial_dismissed: false,
  custom_ai_rules_global: "",
  custom_ai_rules_project: "",
  auto_test_enabled: false,
  auto_test_cmd: "",
  dev_server_cmd: "",
  dev_server_url: "",
  dev_server_auto_restart: false,
  dev_server_pin_hub: false,
  dev_server_running: false,
  recent_changes: [],
  dev_ports: null,
};

function applyProjectTheme() {
  if (!window.SideCoderThemes) return;
  const enabled = metaInfo.theme_enabled !== false;
  if (!enabled) {
    document.body.classList.remove('project-themed');
    window.SideCoderThemes.applyFavicon(null, false);
    return;
  }
  const th = window.SideCoderThemes.resolveTheme(metaInfo.theme, metaInfo.project);
  const dp = window.SideCoderThemes.resolveDepth(metaInfo.depth);
  const rootStyle = document.documentElement.style;
  rootStyle.setProperty('--sc-accent', th.accent);
  rootStyle.setProperty('--sc-sidebar-bg', `rgba(${th.rgb}, ${dp.sidebarAlpha})`);
  rootStyle.setProperty('--sc-sidebar-border', `rgba(${th.rgb}, ${dp.sidebarBorderAlpha})`);
  rootStyle.setProperty('--sc-active-bg', `rgba(${th.rgb}, ${dp.activeAlpha})`);
  document.body.classList.add('project-themed');
  window.SideCoderThemes.applyFavicon(th.accent, true);
}

let themeSyncInFlight = false;
async function syncProjectThemeFromMeta() {
  if (themeSyncInFlight) return;
  themeSyncInFlight = true;
  const rcEpoch = recentChangesEpoch;
  try {
    const res = await fetch('/api/meta');
    if (!res.ok) return;
    const latest = await res.json();
    const changed =
      metaInfo.theme_enabled !== latest.theme_enabled ||
      metaInfo.theme !== latest.theme ||
      metaInfo.depth !== latest.depth;
    const prevLang = getLang();
    const prevReadonly = Boolean(metaInfo.readonly);
    const prevGlobalRules = String(metaInfo.custom_ai_rules_global || '');
    const prevProjectRules = String(metaInfo.custom_ai_rules_project || '');
    metaInfo.theme_enabled = latest.theme_enabled;
    metaInfo.theme = latest.theme;
    metaInfo.depth = latest.depth;
    metaInfo.readonly = Boolean(latest.readonly);
    metaInfo.custom_ai_rules_global = String(latest.custom_ai_rules_global || '');
    metaInfo.custom_ai_rules_project = String(latest.custom_ai_rules_project || '');
    if (rcEpoch === recentChangesEpoch && Array.isArray(latest.recent_changes)) {
      metaInfo.recent_changes = latest.recent_changes;
      renderRecentChangesBox();
    }
    if (latest.dev_ports && typeof latest.dev_ports === 'object') {
      metaInfo.dev_ports = latest.dev_ports;
      renderDevPortsBox();
    }
    if (latest.project_version) {
      metaInfo.project_version = latest.project_version;
    }
    if (typeof latest.lang === 'string' && latest.lang.trim()) {
      metaInfo.lang = latest.lang.trim().toLowerCase();
      setLang(metaInfo.lang);
    }
    if (changed) applyProjectTheme();
    updateProjectVersionBadge();
    if (metaInfo.readonly !== prevReadonly) {
      applyReadOnlyUi();
      renderProtocolBox();
      renderFileList();
      renderCodeView();
    } else if (
      metaInfo.custom_ai_rules_global !== prevGlobalRules ||
      metaInfo.custom_ai_rules_project !== prevProjectRules
    ) {
      renderProtocolBox();
      syncSettingsModal(false);
      syncCustomRulesSettingsUi(false);
    }
    if (getLang() !== prevLang) {
      applyI18n();
      updateFileSortBtn();
      updateClipWatchBtn();
      updateProjectVersionBadge();
      applyReadOnlyUi();
      updateAutoTestBtn();
      renderProtocolBox();
      renderDevPortsBox();
      renderFileList();
      renderProjectTree();
      renderCodeView();
    }
  } catch (e) {
    // ignore transient network errors on background tab focus
  } finally {
    themeSyncInFlight = false;
  }
}
let lastRunCommand = "";
let lastRunAction = null;
let lastAiFeedbackText = "";
let autoTestSeq = 0;
let cmdActiveIndex = -1;
let devLogPollTimer = null;
let lastDevStatus = null;

async function init() {
  const res = await fetch('/api/meta');
  metaInfo = await res.json();
  document.title = `${metaInfo.project} - Side Coder`;
  document.getElementById('proj-name').textContent = metaInfo.project;
  document.getElementById('proj-root').textContent = metaInfo.root;
  if (typeof metaInfo.lang === 'string' && metaInfo.lang.trim()) {
    setLang(metaInfo.lang.trim().toLowerCase());
  }
  const activeInitLang = getLang();
  if (activeInitLang && activeInitLang !== 'en') {
    try { localStorage.setItem('code_desk_last_non_en_lang', activeInitLang); } catch (e) {}
  }
  initColorMode();
  initCodeFontSize();
  applyProjectTheme();
  applyI18n();
  initFileSortMode();
  updateProjectVersionBadge();
  applyReadOnlyUi();
  initAsideResizer();
  loadReadingModeFiles();
  updateAutoTestBtn();
  updateDevBtn({
    running: Boolean(metaInfo.dev_server_running),
    command: metaInfo.dev_server_cmd || '',
    exit_code: null,
  });
  renderProtocolBox();
  renderRecentChangesBox();
  renderDevPortsBox();
  renderLangBanner();
  initDuplicateTabGuard();
  await refreshFiles();
  maybeOpenLangTrialModal();
  startClipboardWatcher();
}

function updateProjectVersionBadge() {
  const vEl = document.getElementById('proj-version');
  if (!vEl) return;
  const ver = metaInfo.project_version || '0.1.0';
  vEl.textContent = t('projectVersionBadge', { version: ver });
  vEl.style.display = '';
}

function isReadOnly() {
  return Boolean(metaInfo && metaInfo.readonly);
}

function applyReadOnlyUi() {
  const ro = isReadOnly();
  document.body.classList.toggle('readonly-mode', ro);
  const vEl = document.getElementById('proj-version');
  if (vEl && vEl.parentNode) {
    let badge = document.getElementById('proj-readonly-badge');
    if (ro) {
      if (!badge) {
        badge = document.createElement('span');
        badge.id = 'proj-readonly-badge';
        badge.style.cssText = 'font-size:11px; color:#e3b341; background:rgba(210,153,34,0.18); border:1px solid rgba(210,153,34,0.55); padding:1px 6px; border-radius:4px; font-weight:600; flex-shrink:0;';
        vEl.insertAdjacentElement('afterend', badge);
      }
      badge.textContent = t('readonlyBadge');
      badge.style.display = '';
    } else if (badge) {
      badge.style.display = 'none';
    }
  }
  const selectors = [
    'button[onclick*="undoLastChange"]',
    'button[onclick*="previewFromClipboard"]',
    'button[onclick*="openPasteModal"]',
    'button[onclick*="openGitModal"]',
    'button[onclick*="openDevModal"]',
    'button[onclick*="exportProjectZip"]',
    'button[onclick*="createEntry"]',
  ];
  selectors.forEach(sel => {
    document.querySelectorAll(sel).forEach(el => {
      el.style.display = ro ? 'none' : '';
    });
  });
}

const COLOR_MODE_STORAGE_KEY = 'code_desk_color_mode';
const SUN_ICON_SVG = '<svg class="ui-ico" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2"/><path d="M12 20v2"/><path d="m4.93 4.93 1.41 1.41"/><path d="m17.66 17.66 1.41 1.41"/><path d="M2 12h2"/><path d="M20 12h2"/><path d="m6.34 17.66-1.41 1.41"/><path d="m19.07 4.93-1.41 1.41"/></svg>';
const MOON_ICON_SVG = '<svg class="ui-ico" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></svg>';

function applyColorMode(mode) {
  const isLight = mode === 'light';
  document.body.classList.toggle('theme-light', isLight);
  const btn = document.getElementById('color-mode-btn');
  if (btn) {
    btn.innerHTML = isLight ? SUN_ICON_SVG : MOON_ICON_SVG;
    const isEn = typeof getLang === 'function' && getLang() === 'en';
    btn.title = isLight
      ? (isEn ? 'Switch to Dark Mode' : '切换为暗黑模式')
      : (isEn ? 'Switch to Light Mode' : '切换为白天模式（侧边栏同款）');
  }
}

function initColorMode() {
  let saved = 'dark';
  try {
    saved = localStorage.getItem(COLOR_MODE_STORAGE_KEY) || 'dark';
  } catch (e) {}
  applyColorMode(saved);
}

function toggleColorMode(targetMode = '') {
  const curLight = document.body.classList.contains('theme-light');
  let next = curLight ? 'dark' : 'light';
  if (targetMode === 'light' || targetMode === 'day') next = 'light';
  else if (targetMode === 'dark' || targetMode === 'night') next = 'dark';
  applyColorMode(next);
  try {
    localStorage.setItem(COLOR_MODE_STORAGE_KEY, next);
  } catch (e) {}
  syncSettingsModal();
}

const CODE_FONT_SIZE_KEY = 'code_desk_font_size';

function getCodeFontSize() {
  try {
    const v = parseInt(localStorage.getItem(CODE_FONT_SIZE_KEY) || '13', 10);
    if (!Number.isNaN(v) && v >= 12 && v <= 16) return v;
  } catch (e) {}
  return 13;
}

function applyCodeFontSize(size) {
  const n = Math.min(16, Math.max(12, parseInt(size, 10) || 13));
  document.documentElement.style.setProperty('--sc-code-font-size', n + 'px');
}

function initCodeFontSize() {
  applyCodeFontSize(getCodeFontSize());
}

function setCodeFontSize(size) {
  const n = Math.min(16, Math.max(12, parseInt(size, 10) || 13));
  applyCodeFontSize(n);
  try {
    localStorage.setItem(CODE_FONT_SIZE_KEY, String(n));
  } catch (e) {}
}

function syncSettingsModal(syncCmdInput = false) {
  const modal = document.getElementById('settings-modal');
  if (!modal || !modal.classList.contains('open')) return;
  const isLight = document.body.classList.contains('theme-light');
  const darkBtn = document.getElementById('set-theme-dark');
  const lightBtn = document.getElementById('set-theme-light');
  if (darkBtn) darkBtn.classList.toggle('active', !isLight);
  if (lightBtn) lightBtn.classList.toggle('active', isLight);

  const fontSel = document.getElementById('set-font-size');
  if (fontSel) fontSel.value = String(getCodeFontSize());

  const langSel = document.getElementById('set-lang');
  if (langSel) {
    const state = typeof getI18nState === 'function' ? getI18nState() : { builtinLocales: [], globalLocales: [], source: 'builtin' };
    const builtins = state.builtinLocales && state.builtinLocales.length
      ? state.builtinLocales
      : [{ code: 'en', name: 'English' }, { code: 'zh', name: '中文' }];
    const globals = state.globalLocales || [];
    const opts = ['<option value="auto">' + escapeHtml(t('settingsLangAuto')) + '</option>'];
    builtins.forEach(item => {
      opts.push('<option value="' + escapeHtml(item.code) + '">' + escapeHtml(item.name) + ' (' + escapeHtml(item.code) + ')</option>');
    });
    globals.forEach(item => {
      opts.push('<option value="' + escapeHtml(item.code) + '">' + escapeHtml(item.name) + ' (' + escapeHtml(item.code) + ') *</option>');
    });
    langSel.innerHTML = opts.join('');
    const validVals = new Set(['auto', ...builtins.map(i => i.code), ...globals.map(i => i.code)]);
    const rawLang = metaInfo.lang || state.savedLang || 'auto';
    langSel.value = validVals.has(rawLang) ? rawLang : 'auto';
    const createBtn = document.getElementById('set-lang-create-btn');
    if (createBtn) {
      createBtn.textContent = getLang() === 'zh' ? '+ 自定义语言' : '+ Custom';
    }
  }

  const clipSel = document.getElementById('set-clip-mode');
  if (clipSel) {
    const isEn = getLang() === 'en';
    const ultraOpt = isUltraUnlocked()
      ? '<option value="ultra">' + (isEn
        ? (getUltraScope() === 'docs' ? 'Ultra (Docs Only)' : 'Ultra (All Files)')
        : (getUltraScope() === 'docs' ? 'Ultra 直写（仅文档）' : 'Ultra 直写（全部文件）')) + '</option>'
      : '';
    clipSel.innerHTML =
      ultraOpt +
      '<option value="auto">' + (isEn ? 'Auto' : '自动') + '</option>' +
      '<option value="prompt">' + (isEn ? 'Prompt' : '逐次确认') + '</option>' +
      '<option value="off">' + (isEn ? 'Off' : '关闭') + '</option>';
    clipSel.value = getClipWatchMode();
  }
  const ultraSel = document.getElementById('set-ultra-scope');
  if (ultraSel) {
    const isEn = getLang() === 'en';
    ultraSel.innerHTML =
      '<option value="off">' + (isEn ? 'Off (Hidden)' : '关闭（不显示）') + '</option>' +
      '<option value="docs">' + (isEn ? 'Text Docs Only (.md/.txt)' : '仅文本文档（.md/.txt 等）') + '</option>' +
      '<option value="all">' + (isEn ? 'All Files (incl. Code)' : '全部文件（含代码）') + '</option>';
    ultraSel.value = getUltraScope();
  }


  const rcCb = document.getElementById('set-recent-changes-cb');
  if (rcCb) rcCb.checked = isRecentChangesEnabled();
  const rcClearBtn = document.getElementById('set-recent-clear-btn');
  if (rcClearBtn) {
    const items = Array.isArray(metaInfo.recent_changes) ? metaInfo.recent_changes : [];
    rcClearBtn.disabled = isReadOnly() || items.length === 0;
  }
  const atCb = document.getElementById('set-autotest-cb');
  const atCmd = document.getElementById('set-autotest-cmd');
  if (atCb) atCb.checked = Boolean(metaInfo.auto_test_enabled && metaInfo.auto_test_cmd);
  if (syncCmdInput && atCmd) {
    atCmd.value = metaInfo.auto_test_cmd || '';
  }
  syncCustomRulesSettingsUi('none');
}

const RECENT_CHANGES_ENABLED_KEY = 'code_desk_recent_changes_enabled';

function isRecentChangesEnabled() {
  try {
    return localStorage.getItem(RECENT_CHANGES_ENABLED_KEY) !== '0';
  } catch (e) {
    return true;
  }
}

function setRecentChangesEnabled(enabled) {
  try {
    localStorage.setItem(RECENT_CHANGES_ENABLED_KEY, enabled ? '1' : '0');
  } catch (e) {}
  renderRecentChangesBox();
}

function onSettingsRecentChangesToggle(checked) {
  setRecentChangesEnabled(Boolean(checked));
}

function formatRecentChangeLine(it) {
  const tm = (it && it.time) || '';
  const files = Array.isArray(it && it.files) ? it.files.join(', ') : '';
  const note = ((it && it.summary) || '').trim() || (it && it.source === 'inline' ? 'inline edit' : ((it && it.source) || 'patch'));
  return `- [${tm}] ${files} | ${note}`;
}

function renderRecentChangesBox() {
  const card = document.getElementById('proto-recent-card');
  const bodyEl = document.getElementById('proto-recent-body');
  const statsEl = document.getElementById('proto-recent-stats');
  if (!card || !bodyEl) return;
  const items = Array.isArray(metaInfo.recent_changes) ? metaInfo.recent_changes : [];
  if (!isRecentChangesEnabled() || !items.length) {
    card.style.display = 'none';
    bodyEl.textContent = '';
    if (statsEl) statsEl.textContent = '';
    return;
  }
  const lines = items.map(formatRecentChangeLine);
  bodyEl.textContent = lines.join('\n');
  if (statsEl) statsEl.textContent = `(${items.length})`;
  card.style.display = '';
}

function renderDevPortsBox() {
  const card = document.getElementById('proto-dev-ports-card');
  const bodyEl = document.getElementById('proto-dev-ports-body');
  if (!card || !bodyEl) return;
  const dp = metaInfo.dev_ports;
  if (!dp || typeof dp !== 'object') {
    card.style.display = 'none';
    bodyEl.textContent = '';
    return;
  }
  const isEn = typeof getLang === 'function' && getLang() === 'en';
  const occupied = Array.isArray(dp.occupied) ? dp.occupied : [];
  const occText = occupied.length
    ? occupied.map(it => `${it.port}(${it.project})`).join(', ')
    : (isEn ? 'None' : '无');
  const forbid = dp.forbidden_from ?? 49999;
  const range = Array.isArray(dp.recommended_range) && dp.recommended_range.length === 2
    ? dp.recommended_range
    : [18000, 18999];
  const nextVal = dp.next_recommended;
  const line = isEn
    ? `Occupied: ${occText} · Forbidden: >=${forbid} · Recommended range: ${range[0]}-${range[1]}${nextVal ? ` (next available: ${nextVal})` : ''}`
    : `已占用 ${occText} · 禁用 >=${forbid} · 推荐号段 ${range[0]}-${range[1]}${nextVal ? `（下一个可用如 ${nextVal}）` : ''}`;
  bodyEl.textContent = line;
  card.style.display = '';
}

async function refreshDevPortsSummary() {
  try {
    const res = await fetch('/api/dev/ports');
    if (!res.ok) return;
    const data = await res.json();
    if (data && typeof data === 'object' && !data.error) {
      metaInfo.dev_ports = data;
      renderDevPortsBox();
    }
  } catch (e) {}
}

async function copyRecentChangesAll() {
  const items = Array.isArray(metaInfo.recent_changes) ? metaInfo.recent_changes : [];
  if (!items.length) {
    showToast(t('recentEmpty'), 'info');
    return;
  }
  const text = items.map(formatRecentChangeLine).join('\n');
  try {
    await navigator.clipboard.writeText(text);
    showToast(t('recentCopied', { count: items.length }), 'success');
  } catch (e) {
    showToast(t('copyFailManual'), 'error');
  }
}

async function clearRecentChangesAction() {
  if (isReadOnly()) { showToast(t('readonlyBlockedToast'), 'warn'); return; }
  try {
    const res = await fetch('/api/recent-changes/clear', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{}',
    });
    const data = await res.json();
    if (!res.ok || data.error) {
      showToast(t('opFail', { err: data.error || `HTTP ${res.status}` }), 'error');
      return;
    }
    recentChangesEpoch++;
    metaInfo.recent_changes = [];
    renderRecentChangesBox();
    syncSettingsModal(false);
    if (document.getElementById('msg-modal')?.classList.contains('open')) {
      renderMsgModal();
    }
    const isEn = typeof getLang === 'function' && getLang() === 'en';
    showToast(isEn ? 'Recent changes memory cleared' : '已清空最近修改记忆', 'info');
  } catch (e) {
    showToast(t('reqErr', { err: e.message }), 'error');
  }
}

const MAX_CUSTOM_AI_RULES_CHARS = 4000;

function updateCustomRulesCount(scope) {
  const isGlobal = scope === 'global';
  const input = document.getElementById(isGlobal ? 'set-rules-global-input' : 'set-rules-project-input');
  const countEl = document.getElementById(isGlobal ? 'set-rules-global-count' : 'set-rules-project-count');
  if (!input || !countEl) return;
  const len = Array.from(input.value.trim()).length;
  countEl.textContent = `${len} / ${MAX_CUSTOM_AI_RULES_CHARS}`;
  countEl.style.color = len > MAX_CUSTOM_AI_RULES_CHARS ? '#f48771' : '';
}

function openCustomRulesModal() {
  const modal = document.getElementById('custom-rules-modal');
  if (!modal) return;
  modal.classList.add('open');
  syncCustomRulesSettingsUi('all');
}

function syncCustomRulesSettingsUi(syncMode = 'none') {
  const mode = syncMode === true ? 'all' : (syncMode === false ? 'none' : String(syncMode || 'none'));
  const gText = String(metaInfo.custom_ai_rules_global || '').trim();
  const pText = String(metaInfo.custom_ai_rules_project || '').trim();
  const summaryEl = document.getElementById('set-rules-summary');
  if (summaryEl) {
    const activeParts = [];
    if (gText) activeParts.push(t('settingsRulesTagGlobal'));
    if (pText) activeParts.push(t('settingsRulesTagProject'));
    summaryEl.textContent = activeParts.length
      ? t('settingsRulesSummaryActive', { parts: activeParts.join(' + ') })
      : t('settingsRulesSummaryNone');
  }
  const preview = document.getElementById('set-rules-global-preview');
  if (preview) {
    preview.textContent = gText || t('settingsGlobalRulesEmpty');
  }
  const gInput = document.getElementById('set-rules-global-input');
  const pInput = document.getElementById('set-rules-project-input');
  if (mode === 'all' || mode === 'global') {
    if (gInput) gInput.value = gText;
    const editor = document.getElementById('set-rules-global-editor');
    if (editor) editor.style.display = 'none';
  }
  if (mode === 'all' || mode === 'project') {
    if (pInput) pInput.value = pText;
  }
  updateCustomRulesCount('global');
  updateCustomRulesCount('project');
  const ro = isReadOnly();
  const pSaveBtn = document.getElementById('set-rules-project-save-btn');
  const exBtn = document.getElementById('set-rules-example-btn');
  if (pInput) pInput.disabled = ro;
  if (pSaveBtn) pSaveBtn.disabled = ro;
  if (exBtn) exBtn.disabled = ro;
}

function toggleGlobalRulesEditor(forceOpen = null) {
  const editor = document.getElementById('set-rules-global-editor');
  const gInput = document.getElementById('set-rules-global-input');
  if (!editor) return;
  const shouldOpen = forceOpen === null ? editor.style.display === 'none' : Boolean(forceOpen);
  editor.style.display = shouldOpen ? 'flex' : 'none';
  if (!shouldOpen && forceOpen === false && gInput) {
    gInput.value = String(metaInfo.custom_ai_rules_global || '');
    updateCustomRulesCount('global');
  }
  if (shouldOpen && gInput) {
    updateCustomRulesCount('global');
    gInput.focus();
  }
}

function fillCustomRulesExample(scope = 'project') {
  const el = document.getElementById(scope === 'global' ? 'set-rules-global-input' : 'set-rules-project-input');
  if (!el || el.disabled) return;
  const tpl = t('customRulesExampleTemplate');
  const cur = el.value.trim();
  el.value = cur ? (cur + '\n' + tpl) : tpl;
  updateCustomRulesCount(scope);
  el.focus();
}

async function saveGlobalCustomRules() {
  const gInput = document.getElementById('set-rules-global-input');
  const text = (gInput ? gInput.value : '').trim();
  try {
    const res = await fetch('/api/custom-rules', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ scope: 'global', text, mode: 'replace', clear_project: false }),
    });
    const data = await res.json();
    if (!res.ok || data.error) {
      showToast(t('opFail', { err: data.error || `HTTP ${res.status}` }), 'error');
      return;
    }
    metaInfo.custom_ai_rules_global = String(data.global_rules || '');
    metaInfo.custom_ai_rules_project = String(data.project_rules || '');
    renderProtocolBox();
    syncCustomRulesSettingsUi('global');
    showToast(t('customRulesGlobalSaved'), 'success');
  } catch (e) {
    showToast(t('reqErr', { err: e.message }), 'error');
  }
}

async function saveProjectCustomRules() {
  if (isReadOnly()) { showToast(t('readonlyBlockedToast'), 'warn'); return; }
  const pInput = document.getElementById('set-rules-project-input');
  const text = (pInput ? pInput.value : '').trim();
  try {
    let res = await fetch('/api/custom-rules', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ scope: 'project', text }),
    });
    let data = await res.json();
    if (!res.ok || data.error) {
      showToast(t('opFail', { err: data.error || `HTTP ${res.status}` }), 'error');
      return;
    }
    metaInfo.custom_ai_rules_global = String(data.global_rules || '');
    metaInfo.custom_ai_rules_project = String(data.project_rules || '');
    renderProtocolBox();
    syncCustomRulesSettingsUi('project');

    if (!text) {
      showToast(t('customRulesProjectSaved'), 'success');
      return;
    }

    const existingGlobal = String(metaInfo.custom_ai_rules_global || '').trim();
    let syncMode = '';
    if (!existingGlobal) {
      if (confirm(t('customRulesSyncGlobalEmptyConfirm'))) {
        syncMode = 'replace';
      }
    } else {
      if (confirm(t('customRulesSyncGlobalAppendConfirm'))) {
        syncMode = 'append';
      } else if (confirm(t('customRulesSyncGlobalReplaceConfirm'))) {
        syncMode = 'replace';
      }
    }

    if (syncMode) {
      res = await fetch('/api/custom-rules', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ scope: 'global', text, mode: syncMode, clear_project: true }),
      });
      data = await res.json();
      if (!res.ok || data.error) {
        showToast(t('opFail', { err: data.error || `HTTP ${res.status}` }), 'error');
        return;
      }
      metaInfo.custom_ai_rules_global = String(data.global_rules || '');
      metaInfo.custom_ai_rules_project = String(data.project_rules || '');
      renderProtocolBox();
      syncCustomRulesSettingsUi('all');
      showToast(
        syncMode === 'append' ? t('customRulesGlobalAppended') : t('customRulesGlobalSaved'),
        'success'
      );
    } else {
      showToast(t('customRulesProjectSaved'), 'success');
    }
  } catch (e) {
    showToast(t('reqErr', { err: e.message }), 'error');
  }
}

function openSettingsModal() {
  const modal = document.getElementById('settings-modal');
  if (!modal) return;
  modal.classList.add('open');
  syncSettingsModal(true);
}

function onSettingsThemeChange(mode) {
  toggleColorMode(mode);
}

const LAST_NON_EN_LANG_KEY = 'code_desk_last_non_en_lang';
const LANG_TRIAL_DISMISS_KEY = 'code_desk_lang_trial_dismissed';
const LANG_TRIAL_DISMISS_PROJECT_PREFIX = 'code_desk_lang_trial_dismissed::';
let __LANG_BANNER_CTX__ = null;
let __LANG_TRIAL_MODAL_CTX__ = null;

function getLocaleDisplayName(code) {
  const state = typeof getI18nState === 'function' ? getI18nState() : {};
  const all = [...(state.builtinLocales || []), ...(state.globalLocales || [])];
  const hit = all.find(i => i.code === code);
  if (hit && hit.name) return hit.name;
  if (code === 'zh') return '中文';
  if (code === 'en') return 'English';
  try {
    if (typeof Intl !== 'undefined' && Intl.DisplayNames) {
      const dn = new Intl.DisplayNames([code, 'en'], { type: 'language' });
      const label = dn.of(code);
      if (label) return label;
    }
  } catch (e) {}
  return code;
}

function getPreferredNonEnLang() {
  const state = typeof getI18nState === 'function' ? getI18nState() : {};
  if (state.source === 'project' && state.code && state.code !== 'en') return state.code;
  if (state.source === 'global' && state.code && state.code !== 'en') return state.code;
  try {
    const saved = localStorage.getItem(LAST_NON_EN_LANG_KEY);
    if (saved && saved !== 'en') return saved;
  } catch (e) {}
  const globals = state.globalLocales || [];
  if (globals.length && globals[0].code && globals[0].code !== 'en') return globals[0].code;
  const raw = String((typeof getBrowserRawLang === 'function' ? getBrowserRawLang() : navigator.language) || '').toLowerCase();
  const base = raw.split(/[-_]/)[0];
  const builtins = new Set((state.builtinLocales || []).map(i => i.code));
  if (base && base !== 'en' && builtins.has(base)) return base;
  return 'zh';
}

function getLangTrialProjectDismissKey() {
  return LANG_TRIAL_DISMISS_PROJECT_PREFIX + (metaInfo.project || 'default');
}

function detectUnsupportedBrowserLang() {
  const state = typeof getI18nState === 'function' ? getI18nState() : {};
  if (state.source !== 'builtin') return null;
  if (metaInfo && metaInfo.lang_trial_dismissed) return null;
  try {
    if (localStorage.getItem(LANG_TRIAL_DISMISS_KEY) === '1') return null;
    if (localStorage.getItem(getLangTrialProjectDismissKey()) === '1') return null;
  } catch (e) {}
  const raw = String(state.browserRawLang || navigator.language || '').trim();
  const base = raw.toLowerCase().split(/[-_]/)[0];
  if (!base || base === 'en') return null;
  const known = new Set([
    ...(state.builtinLocales || []).map(i => i.code),
    ...(state.globalLocales || []).map(i => i.code),
  ]);
  if (known.has(raw.toLowerCase()) || known.has(base)) return null;
  return { code: base, name: getLocaleDisplayName(base), raw };
}

function hideLangBanner() {
  const el = document.getElementById('lang-banner');
  if (el) el.style.display = 'none';
}

function renderLangBanner() {
  const el = document.getElementById('lang-banner');
  if (!el) return;
  const state = typeof getI18nState === 'function' ? getI18nState() : {};
  if (state.source === 'project') {
    __LANG_BANNER_CTX__ = { code: state.code, name: state.name || state.code };
    const isZh = getLang() === 'zh';
    const isDraft = !state.code || state.code === 'draft' || state.code === 'custom';
    const label = (state.name || state.code) + ' (' + state.code + ')';
    const text = isDraft
      ? (isZh
        ? '语言包草稿已就绪（.sidecoder-lang.json），请先让 AI 翻译并更新语言代码后再设为全局'
        : 'Language pack draft ready (.sidecoder-lang.json). Ask AI to translate it before setting as global.')
      : (isZh
        ? '项目语言包已生效：' + label + '（.sidecoder-lang.json）'
        : 'Project language pack active: ' + label + ' (.sidecoder-lang.json)');
    const btnPromote = isZh ? '设为全局并清理' : 'Set Global & Clean Up';
    const btnPrompt = isZh ? '复制 AI 翻译指令' : 'Copy AI Translate Prompt';
    el.innerHTML =
      '<span>' + escapeHtml(text) + '</span>' +
      '<div style="display:flex; gap:6px; align-items:center; flex-wrap:wrap;">' +
      '<button type="button" style="padding:3px 10px; font-size:12px;" onclick="promoteProjectLang()">' + escapeHtml(btnPromote) + '</button>' +
      '<button type="button" class="secondary" style="padding:3px 8px; font-size:12px;" onclick="copyActiveLangPrompt()">' + escapeHtml(btnPrompt) + '</button>' +
      '<button type="button" class="secondary" style="padding:2px 7px; font-size:12px;" onclick="hideLangBanner()">x</button>' +
      '</div>';
    el.style.display = 'flex';
    return;
  }
  __LANG_BANNER_CTX__ = null;
  el.style.display = 'none';
}

function maybeOpenLangTrialModal() {
  if (isReadOnly()) return;
  const detected = detectUnsupportedBrowserLang();
  if (!detected) return;
  openLangTrialModal(detected);
}

function openLangTrialModal(detected) {
  const modal = document.getElementById('lang-trial-modal');
  if (!modal || !detected) return;
  __LANG_TRIAL_MODAL_CTX__ = detected;
  const titleEl = document.getElementById('lang-trial-title');
  const descEl = document.getElementById('lang-trial-desc');
  const subEl = document.getElementById('lang-trial-sub');
  const createBtn = document.getElementById('btn-lang-trial-create');
  const stepAsk = document.getElementById('lang-trial-step-ask');
  const stepPrompt = document.getElementById('lang-trial-step-prompt');
  const footAsk = document.getElementById('lang-trial-foot-ask');
  const footPrompt = document.getElementById('lang-trial-foot-prompt');
  if (titleEl) titleEl.textContent = t('langTrialModalTitle');
  if (descEl) descEl.textContent = t('langTrialModalDesc', { name: detected.name, code: detected.code });
  if (subEl) subEl.textContent = t('langTrialModalSub');
  if (createBtn) createBtn.textContent = t('langTrialCreateBtn', { name: detected.name });
  if (stepAsk) stepAsk.style.display = 'flex';
  if (stepPrompt) stepPrompt.style.display = 'none';
  if (footAsk) footAsk.style.display = 'flex';
  if (footPrompt) footPrompt.style.display = 'none';
  modal.classList.add('open');
}

function dismissLangTrialModal(scope) {
  try {
    if (scope === 'all') {
      metaInfo.lang_trial_dismissed = true;
      localStorage.setItem(LANG_TRIAL_DISMISS_KEY, '1');
      fetch('/api/lang/dismiss-trial', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ dismissed: true }),
      }).catch(() => {});
    } else {
      localStorage.setItem(getLangTrialProjectDismissKey(), '1');
    }
  } catch (e) {}
  closeModal('lang-trial-modal');
}

async function acceptLangTrialModal() {
  if (!__LANG_TRIAL_MODAL_CTX__) return;
  const { code, name } = __LANG_TRIAL_MODAL_CTX__;
  const promptText = await startCustomLangTrial(code, name, true);
  if (!promptText) return;
  const stepAsk = document.getElementById('lang-trial-step-ask');
  const stepPrompt = document.getElementById('lang-trial-step-prompt');
  const footAsk = document.getElementById('lang-trial-foot-ask');
  const footPrompt = document.getElementById('lang-trial-foot-prompt');
  const hintEl = document.getElementById('lang-trial-prompt-hint');
  const ta = document.getElementById('lang-trial-prompt-text');
  if (hintEl) hintEl.textContent = t('langTrialPromptHint', { name, code });
  if (ta) ta.value = promptText;
  if (stepAsk) stepAsk.style.display = 'none';
  if (stepPrompt) stepPrompt.style.display = 'flex';
  if (footAsk) footAsk.style.display = 'none';
  if (footPrompt) footPrompt.style.display = 'flex';
  if (ta) {
    ta.focus();
    ta.select();
  }
}

async function copyLangTrialPromptAndClose() {
  const ta = document.getElementById('lang-trial-prompt-text');
  const text = ta ? ta.value : '';
  if (!text) {
    closeModal('lang-trial-modal');
    return;
  }
  try {
    await navigator.clipboard.writeText(text);
    closeModal('lang-trial-modal');
    showToast(t('langTrialPromptCopied'), 'success');
  } catch (e) {
    showToast(t('copyFailManual'), 'error');
  }
}

function copyActiveLangPrompt() {
  if (__LANG_BANNER_CTX__) {
    copyLangTranslatePrompt(__LANG_BANNER_CTX__.code, __LANG_BANNER_CTX__.name);
  }
}

function buildLangTranslatePrompt(code, name) {
  const proj = metaInfo.project || 'project';
  return [
    'Please communicate with me in ' + name + ' (' + code + '), and translate the Side Coder language pack file .sidecoder-lang.json in project "' + proj + '" into ' + name + ' (code: ' + code + ').',
    'Requirements:',
    '1. Keep all JSON keys and all {placeholders} (like {project}, {count}, {err}) strictly unchanged.',
    '2. Update "_meta.code" to the standard 2-letter ISO language code (e.g. "' + code + '") and "_meta.name" to its native name (e.g. "' + name + '").',
    '3. Output the complete updated .sidecoder-lang.json using Side Coder FULL mode patch format and end with === END ===.',
  ].join('\n');
}

async function copyLangTranslatePrompt(code, name) {
  const promptText = buildLangTranslatePrompt(code, name);
  try {
    await navigator.clipboard.writeText(promptText);
    showToast(t('langTrialPromptCopied'), 'success');
  } catch (e) {
    showToast(t('copyFailManual'), 'error');
  }
}

async function startCustomLangTrial(presetCode = '', presetName = '', returnPromptOnly = false) {
  if (isReadOnly()) { showToast(t('readonlyBlockedToast'), 'warn'); return null; }
  if (!confirmDiscardUnsaved(t('actionCreateLang'))) return null;
  let code = String(presetCode || '').trim().toLowerCase();
  let name = String(presetName || '').trim();
  if (!code) {
    const isZh = getLang() === 'zh';
    const raw = prompt(
      isZh
        ? '请输入目标语言代码（如 de、ja、fr、es、ko）：'
        : 'Enter target language code (e.g. de, ja, fr, es, ko):',
      'de'
    );
    if (raw === null) return null;
    code = raw.trim().toLowerCase().replace(/[^a-z0-9_-]/g, '');
    if (!code) return null;
    name = getLocaleDisplayName(code);
  }
  const baseMessages = typeof getBaseLocale === 'function' ? getBaseLocale('en') : {};
  try {
    let res = await fetch('/api/lang/init-project', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ messages: baseMessages, code, name, overwrite: false }),
    });
    let data = await res.json();
    if (data.error) {
      showToast(t('opFail', { err: data.error }), 'error');
      return null;
    }
    const targetFile = data.file || '.sidecoder-lang.json';
    if (data.exists) {
      const existingLabel = (data.name || data.code || 'custom') + ' (' + (data.code || 'custom') + ')';
      const editExisting = confirm(t('langExistsEditConfirm', { file: targetFile, label: existingLabel }));
      if (!editExisting) {
        const doOverwrite = confirm(t('langExistsOverwriteConfirm', { file: targetFile }));
        if (!doOverwrite) return null;
        res = await fetch('/api/lang/init-project', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ messages: baseMessages, code, name, overwrite: true }),
        });
        data = await res.json();
        if (data.error) {
          showToast(t('opFail', { err: data.error }), 'error');
          return null;
        }
        if (data.backup_dir) {
          showToast(t('langBackupDoneToast', { backup: data.backup_dir }), 'info');
        }
      }
    }
    selectedFiles = [targetFile];
    editingFiles.clear();
    editDrafts.clear();
    await refreshFiles();
    const isDraftCode = !data.code || data.code === 'draft' || data.code === 'custom';
    const finalCode = isDraftCode ? (data.target_code || code) : data.code;
    const finalName = isDraftCode ? (data.target_name || name) : (data.name || name);
    const promptText = buildLangTranslatePrompt(finalCode, finalName);
    if (returnPromptOnly) return promptText;
    await copyLangTranslatePrompt(finalCode, finalName);
    return promptText;
  } catch (e) {
    showToast(t('reqErr', { err: e.message }), 'error');
    return null;
  }
}

async function promoteProjectLang() {
  if (isReadOnly()) { showToast(t('readonlyBlockedToast'), 'warn'); return; }
  if (!confirmDiscardUnsaved(t('actionPromoteLang'))) return;
  const state = typeof getI18nState === 'function' ? getI18nState() : {};
  const label = (state.name || state.code) + ' (' + state.code + ')';
  const isZh = getLang() === 'zh';
  const msg = isZh
    ? '将「' + label + '」设为所有项目的全局语言，并删除当前项目的临时文件 .sidecoder-lang.json 吗？'
    : 'Set "' + label + '" as the global language for all projects and delete the temporary .sidecoder-lang.json from this project?';
  if (!confirm(msg)) return;
  try {
    let res = await fetch('/api/lang/promote', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ delete_project_file: true, overwrite: false }),
    });
    let data = await res.json();
    if (data.error) {
      showToast(t('opFail', { err: data.error }), 'error');
      return;
    }
    if (data.exists) {
      const okOverwrite = confirm(t('langGlobalExistsConfirm', { code: data.code || state.code }));
      if (!okOverwrite) return;
      res = await fetch('/api/lang/promote', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ delete_project_file: true, overwrite: true }),
      });
      data = await res.json();
      if (data.error) {
        showToast(t('opFail', { err: data.error }), 'error');
        return;
      }
    }
    try {
      localStorage.setItem('code_desk_lang', data.code);
      if (data.code !== 'en') localStorage.setItem(LAST_NON_EN_LANG_KEY, data.code);
    } catch (e) {}
    location.reload();
  } catch (e) {
    showToast(t('reqErr', { err: e.message }), 'error');
  }
}

async function onSettingsLangChange(target) {
  const saveVal = String(target || 'auto').trim().toLowerCase() || 'auto';
  const prevLang = getLang();
  const state = typeof getI18nState === 'function' ? getI18nState() : {};
  const isGlobalCustom = (state.globalLocales || []).some(i => i.code === saveVal);
  const willReload = isGlobalCustom && !(state.source === 'global' && state.code === saveVal);
  if (willReload && !confirmDiscardUnsaved(t('actionSwitchLang'))) {
    syncSettingsModal(false);
    return;
  }
  metaInfo.lang = saveVal;
  let persisted = false;
  try {
    const res = await fetch('/api/lang', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ lang: saveVal }),
    });
    if (res.ok) {
      const data = await res.json();
      if (data && typeof data === 'object' && !data.error && (data.ok === true || typeof data.lang === 'string')) {
        persisted = true;
      }
    }
  } catch (e) {}
  const next = setLang(saveVal);
  if (next && next !== 'en') {
    try { localStorage.setItem(LAST_NON_EN_LANG_KEY, next); } catch (e) {}
  }
  if (isGlobalCustom && next !== saveVal) {
    try { localStorage.setItem('code_desk_lang', saveVal); } catch (e) {}
    location.reload();
    return;
  }
  if (prevLang !== next || saveVal === 'auto') {
    applyI18n();
    updateFileSortBtn();
    updateClipWatchBtn();
    applyColorMode(document.body.classList.contains('theme-light') ? 'light' : 'dark');
    updateProjectVersionBadge();
    applyReadOnlyUi();
    updateAutoTestBtn();
    renderProtocolBox();
    renderDevPortsBox();
    renderLangBanner();
    renderDupTabBanner();
    renderFileList();
    renderProjectTree();
    await renderCodeView();
    syncSettingsModal();
  }
  const langLabel = getLocaleDisplayName(next);
  showToast(t(persisted ? 'langSwitched' : 'langSaveWarn', { lang: langLabel }), persisted ? 'success' : 'warn');
}









function onSettingsClipChange(mode) {
  setClipWatchMode(mode);
}

function onSettingsUltraScopeChange(scope) {
  setUltraScope(scope);
}

async function onSettingsAutoTestSave(fromToggle) {
  if (autoTestSaving) return;
  const cb = document.getElementById('set-autotest-cb');
  const input = document.getElementById('set-autotest-cmd');
  const cmd = (input ? input.value : '').trim();
  let enabled = Boolean(cb && cb.checked);
  if (enabled && !cmd) {
    if (fromToggle) {
      if (cb) cb.checked = false;
      if (input) input.focus();
      showToast(t('autoTestPrompt'), 'warn');
      return;
    }
    enabled = false;
  }
  const ok = await saveAutoTestConfig(enabled, cmd);
  if (ok) {
    syncSettingsModal(true);
    if (!fromToggle) {
      showToast(enabled ? t('autoTestEnabled', { cmd }) : (cmd ? t('autoTestUpdated', { cmd }) : t('autoTestDisabled')), 'success');
    }
  } else {
    syncSettingsModal(false);
  }
}

function resetUiSettings() {
  toggleColorMode('dark');
  setCodeFontSize(13);
  syncSettingsModal();
  showToast(t('settingsResetDone'), 'info');
}

function initAsideResizer() {
  const aside = document.querySelector('aside');
  const resizer = document.getElementById('aside-resizer');
  if (!aside || !resizer) return;
  const STORAGE_KEY = 'code_desk_aside_width';
  const DEFAULT_W = 280;
  const MIN_W = 180;
  const getMaxW = () => Math.max(DEFAULT_W, window.innerWidth - 220);
  const clamp = (w) => Math.min(Math.max(w, MIN_W), getMaxW());

  try {
    const saved = parseInt(localStorage.getItem(STORAGE_KEY) || '', 10);
    if (!Number.isNaN(saved) && saved >= MIN_W) {
      aside.style.width = clamp(saved) + 'px';
    }
  } catch (e) {}

  let dragging = false;
  resizer.addEventListener('mousedown', (e) => {
    e.preventDefault();
    dragging = true;
    resizer.classList.add('dragging');
    document.body.classList.add('resizing');
  });

  window.addEventListener('mousemove', (e) => {
    if (!dragging) return;
    const w = clamp(e.clientX);
    aside.style.width = w + 'px';
  });

  window.addEventListener('mouseup', () => {
    if (!dragging) return;
    dragging = false;
    resizer.classList.remove('dragging');
    document.body.classList.remove('resizing');
    try {
      localStorage.setItem(STORAGE_KEY, String(parseInt(aside.style.width, 10) || DEFAULT_W));
    } catch (e) {}
  });

  resizer.addEventListener('dblclick', () => {
    aside.style.width = DEFAULT_W + 'px';
    try {
      localStorage.removeItem(STORAGE_KEY);
    } catch (e) {}
  });

  window.addEventListener('resize', () => {
    const cur = parseInt(aside.style.width, 10);
    if (!Number.isNaN(cur)) {
      aside.style.width = clamp(cur) + 'px';
    }
  });
}

function getViewModeStorageKey() {
  return `code_desk_view_mode::${metaInfo.project || 'default'}`;
}

function applyViewMode(mode) {
  const isReading = mode === 'reading';
  document.body.classList.toggle('reading-mode', isReading);
  const btn = document.getElementById('mode-btn');
  if (btn) {
    btn.classList.toggle('active', isReading);
    btn.title = isReading ? t('tipViewModeReading') : t('tipViewModeCode');
  }
}

function initViewMode() {
  let saved = 'code';
  try {
    saved = localStorage.getItem(getViewModeStorageKey()) || 'code';
  } catch (e) {}
  applyViewMode(saved);
}

function toggleViewMode(targetMode = '') {
  const currentIsReading = document.body.classList.contains('reading-mode');
  let next = currentIsReading ? 'code' : 'reading';
  if (targetMode === 'read' || targetMode === 'reading') next = 'reading';
  else if (targetMode === 'code') next = 'code';
  applyViewMode(next);
  try {
    localStorage.setItem(getViewModeStorageKey(), next);
  } catch (e) {}
  showToast(next === 'reading' ? t('modeSwitchedReading') : t('modeSwitchedCode'), 'info');
}

function isReadableTextFile(filePath) {
  const lower = String(filePath || '').toLowerCase();
  return READING_EXTS.some(ext => lower.endsWith(ext));
}

function getReadingFilesStorageKey() {
  return `code_desk_reading_files::${metaInfo.project || 'default'}`;
}

function loadReadingModeFiles() {
  readingModeFiles = new Set();
  try {
    const raw = localStorage.getItem(getReadingFilesStorageKey());
    const arr = raw ? JSON.parse(raw) : [];
    if (Array.isArray(arr)) {
      arr.forEach(f => {
        if (!isHtmlFile(f)) readingModeFiles.add(f);
      });
    }
  } catch (e) {}
}

function saveReadingModeFiles() {
  try {
    const persistable = Array.from(readingModeFiles).filter(f => !isHtmlFile(f));
    localStorage.setItem(getReadingFilesStorageKey(), JSON.stringify(persistable));
  } catch (e) {}
}

function updateAutoTestBtn() {
  const cmd = (metaInfo.auto_test_cmd || '').trim();
  const hasCmd = Boolean(cmd);
  const enabled = Boolean(metaInfo.auto_test_enabled && hasCmd);
  const wrap = document.getElementById('diff-auto-test-wrap');
  if (wrap) wrap.style.display = hasCmd ? 'flex' : 'none';
  const cb = document.getElementById('diff-auto-test-cb');
  if (cb) cb.checked = enabled;
  const cmdEl = document.getElementById('diff-auto-test-cmd');
  if (cmdEl) {
    cmdEl.textContent = hasCmd ? `(${cmd})` : t('noTestCmd');
    cmdEl.title = cmd;
  }
}

async function onDiffAutoTestToggle(checked) {
  if (checked && !metaInfo.auto_test_cmd) {
    await configureAutoTest(true);
    updateAutoTestBtn();
    return;
  }
  const ok = await saveAutoTestConfig(checked, metaInfo.auto_test_cmd || '');
  if (!ok) updateAutoTestBtn();
}

function buildAiTestFeedback(changedFiles, data) {
  const filesStr = (changedFiles && changedFiles.length) ? changedFiles.join('、') : '(files)';
  const cmd = data.command || metaInfo.auto_test_cmd || '';
  if (data.ok) {
    return t('feedbackPass', { files: filesStr, cmd });
  }
  const lines = String(data.output || '').replace(/\r\n/g, '\n').split('\n');
  const tail = lines.slice(-40).join('\n').trim();
  return t('feedbackFail', {
    files: filesStr,
    cmd,
    code: data.returncode ?? 'ERR',
    tail: tail || '(no output)',
  });
}

async function copyAiFeedback() {
  if (!lastAiFeedbackText) return;
  try {
    await navigator.clipboard.writeText(lastAiFeedbackText);
    showToast(t('copiedForAi'), 'success');
  } catch (e) {
    showToast(t('copyFailManual'), 'error');
  }
}

let autoTestSaving = false;

function setAutoTestControlsDisabled(disabled) {
  const cb = document.getElementById('set-autotest-cb');
  const input = document.getElementById('set-autotest-cmd');
  const diffCb = document.getElementById('diff-auto-test-cb');
  if (cb) cb.disabled = disabled;
  if (input) input.disabled = disabled;
  if (diffCb) diffCb.disabled = disabled;
  if (input && input.parentElement) {
    input.parentElement.querySelectorAll('button').forEach(btn => {
      btn.disabled = disabled;
    });
  }
}

async function saveAutoTestConfig(enabled, command) {
  if (isReadOnly()) { showToast(t('readonlyBlockedToast'), 'warn'); return false; }
  if (autoTestSaving) return false;
  autoTestSaving = true;
  setAutoTestControlsDisabled(true);
  try {
    const res = await fetch('/api/auto-test', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ enabled, command }),
    });
    if (!res.ok) {
      const errData = await res.json().catch(() => null);
      const errMsg = (errData && errData.error) ? errData.error : `HTTP ${res.status}`;
      showToast(t('autoTestSaveFail', { err: errMsg }), 'error');
      return false;
    }
    const data = await res.json();
    if (!data || typeof data !== 'object' || data.error || typeof data.auto_test_enabled !== 'boolean' || typeof data.auto_test_cmd !== 'string') {
      showToast(t('autoTestSaveFail', { err: (data && data.error) || 'Invalid server response' }), 'error');
      return false;
    }
    metaInfo.auto_test_enabled = data.auto_test_enabled;
    metaInfo.auto_test_cmd = data.auto_test_cmd;
    updateAutoTestBtn();
    return true;
  } catch (e) {
    showToast(t('autoTestSaveFail', { err: e.message || t('netReqFail') }), 'error');
    return false;
  } finally {
    autoTestSaving = false;
    setAutoTestControlsDisabled(false);
  }
}

async function configureAutoTest(enableAfter = true) {
  const defaultCmd = metaInfo.auto_test_cmd || lastRunCommand || '';
  const input = prompt(t('autoTestPrompt'), defaultCmd);
  if (input === null) return;
  const cmd = input.trim();
  if (!cmd) {
    if (await saveAutoTestConfig(false, '')) {
      showToast(t('autoTestDisabled'), 'info');
    }
    return;
  }
  const nextEnabled = enableAfter ? true : Boolean(metaInfo.auto_test_enabled);
  if (await saveAutoTestConfig(nextEnabled, cmd)) {
    showToast(nextEnabled ? t('autoTestEnabled', { cmd }) : t('autoTestUpdated', { cmd }), 'success');
  }
}

async function toggleAutoTest() {
  if (metaInfo.auto_test_enabled) {
    if (await saveAutoTestConfig(false, metaInfo.auto_test_cmd || '')) {
      showToast(t('autoTestDisabled'), 'info');
    }
    return;
  }
  if (!metaInfo.auto_test_cmd) {
    await configureAutoTest(true);
    return;
  }
  if (await saveAutoTestConfig(true, metaInfo.auto_test_cmd)) {
    showToast(t('autoTestEnabled', { cmd: metaInfo.auto_test_cmd }), 'success');
  }
}

async function triggerAutoTestIfEnabled(changedFiles = [], expectedClipHash = '') {
  const cmd = (metaInfo.auto_test_cmd || '').trim();
  if (!metaInfo.auto_test_enabled || !cmd) return;
  const seq = ++autoTestSeq;
  lastRunCommand = cmd;
  lastRunAction = { type: 'run', value: cmd };
  try {
    const res = await fetch('/api/run', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ command: cmd }),
    });
    const data = await res.json();
    if (seq !== autoTestSeq) return;
    if (data.error) {
      lastAiFeedbackText = buildAiTestFeedback(changedFiles, { ok: false, command: cmd, returncode: 'ERR', output: data.error });
      showToast(t('autoTestExecFail', { err: data.error }), 'error', { label: t('runCopyAiBtn'), onClick: () => copyAiFeedback() }, { rerunCmd: cmd });
      showRunCard({ state: 'fail', badge: 'ERR', title: cmd, meta: t('autoTestErrMeta'), output: data.error, showAiActions: true });
      return;
    }
    const sec = (data.duration_ms / 1000).toFixed(2) + 's';
    const truncTag = data.truncated ? t('tagTruncated') : '';
    lastAiFeedbackText = buildAiTestFeedback(changedFiles, data);
    const autoCopied = await writeClipboardReceipt(lastAiFeedbackText, { force: true, expectedHash: expectedClipHash });
    const copyTag = autoCopied ? t('tagCopied') : '';
    const copyAction = autoCopied ? null : { label: t('runCopyAiBtn'), onClick: () => copyAiFeedback() };
    if (data.ok) {
      const card = document.getElementById('run-card');
      if (card && card.classList.contains('fail')) {
        closeRunCard();
      }
      showToast(t('autoTestPassToast', { sec, copyTag }), 'success', copyAction);
    } else {
      showToast(t('autoTestFailToast', { code: data.returncode, sec, copyTag }), 'error', copyAction, { rerunCmd: cmd });
      showRunCard({
        state: 'fail',
        badge: `EXIT ${data.returncode}`,
        title: data.command,
        meta: t('autoTestFailMeta', { sec, truncTag }),
        output: data.output,
        showAiActions: true,
        showCopyAi: !autoCopied,
      });
    }
  } catch (e) {
    if (seq !== autoTestSeq) return;
    lastAiFeedbackText = buildAiTestFeedback(changedFiles, { ok: false, command: cmd, returncode: 'ERR', output: e.message });
    showToast(t('autoTestReqErr', { err: e.message }), 'error', { label: t('runCopyAiBtn'), onClick: () => copyAiFeedback() }, { rerunCmd: cmd });
    showRunCard({ state: 'fail', badge: 'ERR', title: cmd, meta: t('autoTestErrMeta'), output: e.message, showAiActions: true });
  }
}

function getCustomRulesProtocolBlock() {
  const gText = String(metaInfo.custom_ai_rules_global || '').trim();
  const pText = String(metaInfo.custom_ai_rules_project || '').trim();
  if (!gText && !pText) return '';
  const lines = [t('protocolCustomRulesHeader')];
  if (gText) {
    lines.push(t('protocolCustomRulesGlobalSub'));
    lines.push(gText);
  }
  if (pText) {
    lines.push(t('protocolCustomRulesProjectSub'));
    lines.push(pText);
  }
  return lines.join('\n');
}

function getProtocolText() {
  const proj = metaInfo.project || 'project';
  if (isReadOnly()) {
    return t('protocolReadonlyCore', { project: proj });
  }
  const parts = [
    t('protocolBoundary', { project: proj }),
    t('protocolCore', { project: proj }),
    t('protocolCapabilities', { project: proj }),
    t('protocolMarkdownTip', { project: proj }),
  ];
  return parts.filter(Boolean).join('\n\n');
}

function renderProtocolBox() {
  const bodyEl = document.getElementById('proto-body');
  if (bodyEl) bodyEl.textContent = getProtocolText();
  const pinEl = document.getElementById('proto-rules-pin');
  if (pinEl) {
    const customBlock = getCustomRulesProtocolBlock();
    pinEl.textContent = customBlock;
    pinEl.style.display = customBlock ? 'block' : 'none';
  }
}

function setProtocolCollapsed(collapsed) {
  const el = document.getElementById('proto-body');
  if (el) el.classList.remove('collapsed');
}
function toggleProtoPeek(forceState = null) {
  const mainEl = document.querySelector('main');
  if (!mainEl) return;
  const next = forceState === null ? !mainEl.classList.contains('proto-peek') : Boolean(forceState);
  mainEl.classList.toggle('proto-peek', next);
  if (next && document.activeElement && document.activeElement.matches && document.activeElement.matches('textarea.code-editor')) {
    document.activeElement.blur();
  }
  const closeBtn = document.getElementById('proto-peek-close-btn');
  if (closeBtn) {
    closeBtn.style.display = next ? '' : 'none';
    closeBtn.textContent = getLang() === 'en' ? 'Back to Workspace' : '返回工作区';
  }
}
function renderWelcomeHtml() {
  const isEn = typeof getLang === 'function' && getLang() === 'en';
  const proj = metaInfo.project || 'Side Coder';
  const ro = isReadOnly();
  const sub = t(ro ? 'welcomeAIReadonly' : 'welcomeAI');
  const cards = [
    {
      title: isEn ? 'Collaboration Rules' : '交流设定',
      desc: isEn ? 'Customize AI shortcuts & habits' : '自定义与 AI 的暗语和协作习惯',
      action: 'openCustomRulesModal()',
      ico: '<svg class="ui-ico" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>',
    },
    {
      title: (isEn ? 'Command Palette' : '命令面板') + ' <span class="welcome-kbd">Ctrl+K</span>',
      desc: isEn ? 'Run scripts, logs, trash & snapshots' : '唤起 /run、/log、/trash、/save',
      action: "openCmdPalette('/')",
      ico: '<svg class="ui-ico" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><polyline points="4 17 10 11 4 5"/><line x1="12" y1="19" x2="20" y2="19"/></svg>',
    },
    ro ? {
      title: isEn ? 'Help Docs' : '内置帮助',
      desc: isEn ? 'View workflow & command guides' : '查看工作台使用与命令速查',
      action: "openHelpDoc('')",
      ico: '<svg class="ui-ico" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>',
    } : {
      title: isEn ? 'Dev Server' : '常驻服务',
      desc: isEn ? 'Start, restart & view live logs' : '配置、启动开发服务并查看实时日志',
      action: 'openDevModal()',
      ico: '<svg class="ui-ico" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M3 12h18"/><path d="M12 3a13.5 13.5 0 0 1 0 18"/><path d="M12 3a13.5 13.5 0 0 0 0 18"/></svg>',
    },
    {
      title: isEn ? 'Inspect AI Protocol' : '查看 AI 协议',
      desc: isEn ? 'Peek at the always-on bottom layer' : '临时掀开工作区，查看底层常驻协议',
      action: 'toggleProtoPeek(true)',
      ico: '<svg class="ui-ico" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>',
    },
  ];
  const cardsHtml = cards.map(c => `
    <button type="button" class="welcome-card" onclick="${c.action}">
      <span class="welcome-card-ico">${c.ico}</span>
      <span class="welcome-card-body">
        <span class="welcome-card-title">${c.title}</span>
        <span class="welcome-card-desc">${escapeHtml(c.desc)}</span>
      </span>
    </button>
  `).join('');
  return `
    <div class="welcome-view">
      <div class="welcome-inner">
        <div class="welcome-brand">
          <svg class="welcome-logo" width="44" height="44" viewBox="0 0 128 128" aria-hidden="true">
            <rect x="4" y="4" width="120" height="120" rx="24" fill="#141923" stroke="#253042" stroke-width="2"/>
            <path fill="none" stroke="#00E5FF" stroke-width="10" stroke-linecap="square" stroke-linejoin="miter" d="M46 28H26V100H46"/>
            <path fill="none" stroke="#FFFFFF" stroke-width="10" stroke-linecap="square" stroke-linejoin="miter" d="M64 28L42 52L66 76L46 100"/>
            <path fill="none" stroke="#00E5FF" stroke-width="10" stroke-linecap="square" stroke-linejoin="miter" d="M66 52L90 76L66 100"/>
            <line x1="84" y1="100" x2="104" y2="100" stroke="#FFFFFF" stroke-width="10" stroke-linecap="square"/>
          </svg>
          <div class="welcome-title">${escapeHtml(proj)}</div>
          <div class="welcome-sub">${escapeHtml(sub)}<br>${escapeHtml(t('welcomeShareTab'))}</div>
        </div>
        <div class="welcome-grid">${cardsHtml}</div>
        <div class="welcome-shortcuts">
          <span><span class="welcome-kbd">Ctrl+V</span> ${escapeHtml(ro ? (isEn ? 'Select Files' : '选文件') : (isEn ? 'Apply Patch / Select' : '应用补丁 / 选文件'))}</span>
          <span><span class="welcome-kbd">Ctrl+K</span> ${escapeHtml(isEn ? 'Commands' : '命令面板')}</span>
          ${ro ? '' : `<span><span class="welcome-kbd">Ctrl+S</span> ${escapeHtml(isEn ? 'Save Inline Edit' : '保存行内编辑')}</span>`}
        </div>
        <div class="welcome-sub welcome-clip-hint" id="welcome-clip-hint">${getWelcomeClipHintInnerHtml()}</div>
      </div>
    </div>
  `;
}

function getWelcomeClipHintInnerHtml() {
  const mode = getClipWatchMode();
  if (mode === 'off') {
    return escapeHtml(t('welcomeClipHintOff'));
  }
  if (mode === 'auto') {
    return escapeHtml(t('welcomeClipHintAuto'));
  }
  if (mode === 'ultra') {
    const key = getUltraScope() === 'docs' ? 'welcomeClipHintUltraDocs' : 'welcomeClipHintUltraAll';
    return `<span style="color:#e3b341; font-weight:500;">${escapeHtml(t(key))}</span>`;
  }
  return escapeHtml(t('welcomeClipHintPrompt'));
}

function updateWelcomeClipHint() {
  const el = document.getElementById('welcome-clip-hint');
  if (el) el.innerHTML = getWelcomeClipHintInnerHtml();
}

function toggleProtocol() {
  const el = document.getElementById('proto-body');
  if (!el) return;
  if (selectedFiles.length === 0) {
    setProtocolCollapsed(false);
    return;
  }
  setProtocolCollapsed(!el.classList.contains('collapsed'));
}

function buildAsciiTree(files, dirs) {
  const root = buildFileTree(files, dirs);
  const lines = [`${metaInfo.project || 'project'}/`];

  function walk(node, prefix) {
    const dirNames = Object.keys(node.dirs).sort((a, b) => a.localeCompare(b));
    const fileItems = [...node.files].sort((a, b) => a.name.localeCompare(b.name));
    const entries = [
      ...dirNames.map(name => ({ type: 'dir', name, node: node.dirs[name] })),
      ...fileItems.map(item => ({ type: 'file', name: item.name })),
    ];
    entries.forEach((entry, idx) => {
      const isLast = idx === entries.length - 1;
      const connector = isLast ? '└── ' : '├── ';
      if (entry.type === 'dir') {
        lines.push(`${prefix}${connector}${entry.name}/`);
        walk(entry.node, prefix + (isLast ? '    ' : '│   '));
      } else {
        lines.push(`${prefix}${connector}${entry.name}`);
      }
    });
  }

  walk(root, '');
  return lines.join('\n');
}

function renderProjectTree() {
  const treeText = buildAsciiTree(allFiles, allDirs);
  const statsText = t('treeStats', { files: allFiles.length, dirs: allDirs.length });
  const bodyEl = document.getElementById('project-tree-body');
  const statsEl = document.getElementById('tree-stats');
  if (bodyEl) bodyEl.textContent = treeText;
  if (statsEl) statsEl.textContent = statsText;
  const protoBodyEl = document.getElementById('proto-tree-body');
  const protoStatsEl = document.getElementById('proto-tree-stats');
  if (protoBodyEl) protoBodyEl.textContent = treeText;
  if (protoStatsEl) protoStatsEl.textContent = statsText;
}

function toggleProjectTree() {
  const listEl = document.getElementById('file-list');
  const wrapEl = document.getElementById('aside-tree-wrap');
  const btn = document.getElementById('aside-tree-btn');
  if (!listEl || !wrapEl || !btn) return;
  const showTree = wrapEl.style.display === 'none';
  wrapEl.style.display = showTree ? 'flex' : 'none';
  listEl.style.display = showTree ? 'none' : 'block';
  btn.classList.toggle('active', showTree);
}

async function copyProjectTree() {
  const el = document.getElementById('project-tree-body');
  if (!el) return;
  try {
    await navigator.clipboard.writeText(el.textContent);
    showToast(t('treeCopied'), 'success');
  } catch (e) {
    showToast(t('copyFailManual'), 'error');
  }
}

function initFileSortMode() {
  try {
    const saved = localStorage.getItem(FILE_SORT_STORAGE_KEY);
    if (saved === 'mtime' || saved === 'name') fileSortMode = saved;
  } catch (e) {}
  updateFileSortBtn();
}

const SORT_NAME_ICON_SVG = '<svg class="ui-ico" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 8l4-4 4 4"/><path d="M7 4v16"/><path d="M11 12h4"/><path d="M11 16h7"/><path d="M11 20h10"/></svg>';
const SORT_MTIME_ICON_SVG = '<svg class="ui-ico" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><polyline points="12 7 12 12 15 15"/></svg>';

function updateFileSortBtn() {
  const btn = document.getElementById('aside-sort-btn');
  if (!btn) return;
  const isMtime = fileSortMode === 'mtime';
  btn.innerHTML = isMtime ? SORT_MTIME_ICON_SVG : SORT_NAME_ICON_SVG;
  const isEn = typeof getLang === 'function' && getLang() === 'en';
  btn.title = isMtime
    ? (isEn ? 'Sorting by recently modified (click to sort by name)' : '当前：按最近修改排序（点击切回按名称）')
    : (isEn ? 'Sorting by name A-Z (click to sort by recently modified)' : '当前：按名称排序（点击切换按最近修改）');
}

function toggleFileSortMode() {
  fileSortMode = fileSortMode === 'mtime' ? 'name' : 'mtime';
  try {
    localStorage.setItem(FILE_SORT_STORAGE_KEY, fileSortMode);
  } catch (e) {}
  updateFileSortBtn();
  renderFileList();
  const isEn = typeof getLang === 'function' && getLang() === 'en';
  showToast(
    fileSortMode === 'mtime'
      ? (isEn ? 'File tree sorted by recently modified' : '目录树已切换为：按最近修改排序')
      : (isEn ? 'File tree sorted by name (A-Z)' : '目录树已切换为：按名称排序'),
    'info'
  );
}

async function refreshFiles() {
  syncProjectThemeFromMeta();
  const res = await fetch('/api/files');
  const data = await res.json();
  allFiles = data.files || [];
  allDirs = data.dirs || [];
  allFileMtimes = data.mtimes || {};
  allGitStatus = (data.git_status && typeof data.git_status === 'object') ? data.git_status : {};
  if (!initialCollapseApplied) {
    initialCollapseApplied = true;
    if (allFiles.length > 100) {
      allDirs.forEach(d => collapsedDirs.add(d));
    }
  }
  renderFileList();
  renderProjectTree();
  await renderCodeView();
}

async function createEntry(type, baseDir = '') {
  if (isReadOnly()) { showToast(t('readonlyBlockedToast'), 'warn'); return; }
  const label = type === 'dir' ? t('labelDir') : t('labelBlankFile');
  const hint = baseDir ? t('createPromptIn', { dir: baseDir, label }) : t('createPromptRoot', { label });
  const input = prompt(hint, '');
  if (input === null) return;
  const cleanName = input.trim().replace(/^[/\\]+/, '');
  if (!cleanName) return;
  const fullPath = baseDir ? `${baseDir}/${cleanName}` : cleanName;

  const res = await fetch('/api/create', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ type, path: fullPath })
  });
  const data = await res.json();
  if (data.error) {
    showToast(t('createFail', { err: data.error }), 'error');
    return;
  }
  showToast(t('createOk', { label, path: data.path }), 'success');
  if (baseDir) collapsedDirs.delete(baseDir);
  if (type === 'file' && !selectedFiles.includes(data.path)) {
    selectedFiles.push(data.path);
  }
  await refreshFiles();
}

let activeInlineRenameCancel = null;

async function commitRenameEntry(oldPath, newPath, isDir) {
  const res = await fetch('/api/rename', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ old_path: oldPath, new_path: newPath })
  });
  const data = await res.json();
  if (data.error) {
    showToast(t('renameFail', { err: data.error }), 'error');
    return false;
  }
  showToast(t('renameOk', { oldPath, newPath: data.new_path }), 'success');
  const newPathResolved = data.new_path;
  const remapPath = (p) => {
    if (isDir) {
      const prefix = oldPath + '/';
      return p.startsWith(prefix) ? newPathResolved + '/' + p.slice(prefix.length) : p;
    }
    return p === oldPath ? newPathResolved : p;
  };
  selectedFiles = selectedFiles.map(remapPath);
  if (activeTabFile) {
    activeTabFile = remapPath(activeTabFile);
  }
  editingFiles = new Set(Array.from(editingFiles, remapPath));
  const nextDrafts = new Map();
  for (const [k, v] of editDrafts.entries()) {
    nextDrafts.set(remapPath(k), v);
  }
  editDrafts.clear();
  for (const [k, v] of nextDrafts.entries()) {
    editDrafts.set(k, v);
  }
  let readingChanged = false;
  const nextReading = new Set();
  for (const f of readingModeFiles) {
    const mapped = remapPath(f);
    if (mapped !== f) readingChanged = true;
    nextReading.add(mapped);
  }
  if (readingChanged) {
    readingModeFiles = nextReading;
    saveReadingModeFiles();
  }
  await refreshFiles();
  return true;
}

function startInlineRename(rowEl, oldPath, isDir) {
  if (isReadOnly()) { showToast(t('readonlyBlockedToast'), 'warn'); return; }
  if (typeof activeInlineRenameCancel === 'function') {
    activeInlineRenameCancel();
  }
  const nameSpan = rowEl && rowEl.querySelector(isDir ? '.folder-name' : '.file-name');
  if (!nameSpan) return;

  const slashIdx = oldPath.lastIndexOf('/');
  const parentDir = slashIdx >= 0 ? oldPath.slice(0, slashIdx) : '';
  const baseName = slashIdx >= 0 ? oldPath.slice(slashIdx + 1) : oldPath;

  const wrap = document.createElement('span');
  wrap.className = 'inline-rename-wrap';
  wrap.onclick = (e) => e.stopPropagation();

  const input = document.createElement('input');
  input.type = 'text';
  input.className = 'inline-rename-input';
  input.value = baseName;
  input.spellcheck = false;

  const isEn = typeof getLang === 'function' && getLang() === 'en';
  const okBtn = document.createElement('button');
  okBtn.type = 'button';
  okBtn.className = 'icon-btn inline-rename-btn ok';
  okBtn.textContent = '✓';
  okBtn.title = isEn ? 'Confirm (Enter)' : '确认 (Enter)';

  const cancelBtn = document.createElement('button');
  cancelBtn.type = 'button';
  cancelBtn.className = 'icon-btn inline-rename-btn';
  cancelBtn.textContent = '×';
  cancelBtn.title = isEn ? 'Cancel (Esc)' : '取消 (Esc)';

  wrap.appendChild(input);
  wrap.appendChild(okBtn);
  wrap.appendChild(cancelBtn);

  let closed = false;
  let submitting = false;
  const cancel = () => {
    if (closed) return;
    closed = true;
    if (activeInlineRenameCancel === cancel) activeInlineRenameCancel = null;
    wrap.remove();
    nameSpan.style.display = '';
    rowEl.classList.remove('renaming');
  };
  activeInlineRenameCancel = cancel;

  const submit = async () => {
    if (closed || submitting) return;
    const raw = input.value.trim().replace(/\\/g, '/').replace(/^\/+/, '');
    if (!raw) { cancel(); return; }
    const newPath = raw.includes('/') ? raw : (parentDir ? `${parentDir}/${raw}` : raw);
    if (newPath === oldPath) { cancel(); return; }
    submitting = true;
    input.disabled = true;
    okBtn.disabled = true;
    cancelBtn.disabled = true;
    const ok = await commitRenameEntry(oldPath, newPath, isDir);
    if (ok) {
      closed = true;
      if (activeInlineRenameCancel === cancel) activeInlineRenameCancel = null;
    } else {
      submitting = false;
      input.disabled = false;
      okBtn.disabled = false;
      cancelBtn.disabled = false;
      input.focus();
    }
  };

  okBtn.onclick = (e) => { e.stopPropagation(); submit(); };
  cancelBtn.onclick = (e) => { e.stopPropagation(); cancel(); };
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      e.stopPropagation();
      submit();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      cancel();
    }
  });

  rowEl.classList.add('renaming');
  nameSpan.style.display = 'none';
  nameSpan.insertAdjacentElement('afterend', wrap);
  input.focus();
  if (!isDir) {
    const dotIdx = baseName.lastIndexOf('.');
    if (dotIdx > 0) input.setSelectionRange(0, dotIdx);
    else input.select();
  } else {
    input.select();
  }
}

async function renameEntry(oldPath, isDir) {
  if (isReadOnly()) { showToast(t('readonlyBlockedToast'), 'warn'); return; }
  const label = isDir ? t('labelDir') : t('labelFile');
  const input = prompt(t('renamePrompt', { label }), oldPath);
  if (input === null) return;
  const newPath = input.trim().replace(/^[/\\]+/, '').replace(/\\/g, '/');
  if (!newPath || newPath === oldPath) return;
  await commitRenameEntry(oldPath, newPath, isDir);
}

async function deleteEntry(targetPath, isDir) {
  if (isReadOnly()) { showToast(t('readonlyBlockedToast'), 'warn'); return; }
  const label = isDir ? t('labelDirAll') : t('labelFile');
  if (!confirm(t('deleteConfirm', { label, path: targetPath }))) {
    return;
  }

  const res = await fetch('/api/delete', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ path: targetPath })
  });
  const data = await res.json();
  if (data.error) {
    showToast(t('deleteFail', { err: data.error }), 'error');
    return;
  }
  showToast(t('deleteOk', { path: targetPath }), 'success');

  if (isDir) {
    const prefix = targetPath + '/';
    selectedFiles = selectedFiles.filter(f => f !== targetPath && !f.startsWith(prefix));
  } else {
    selectedFiles = selectedFiles.filter(f => f !== targetPath);
  }
  await refreshFiles();
}

const TREE_ICONS = {
  folder: '<svg class="ui-ico" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/></svg>',
  folderOpen: '<svg class="ui-ico" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 6a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2v1H2z"/><path d="M2 10h20l-2 9a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2z"/></svg>',
  code: '<svg class="ui-ico" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><polyline points="10 13 8 15 10 17"/><polyline points="14 13 16 15 14 17"/></svg>',
  web: '<svg class="ui-ico" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M3 12h18"/><path d="M12 3a13.5 13.5 0 0 1 0 18"/><path d="M12 3a13.5 13.5 0 0 0 0 18"/></svg>',
  style: '<svg class="ui-ico" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 2.69l5.66 5.66a8 8 0 1 1-11.31 0z"/></svg>',
  config: '<svg class="ui-ico" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33h.01a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51h.01a1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82v.01a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>',
  doc: '<svg class="ui-ico" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="8" y1="13" x2="16" y2="13"/><line x1="8" y1="17" x2="13" y2="17"/></svg>',
  file: '<svg class="ui-ico" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/></svg>',
  addFile: '<svg class="ui-ico" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="12" y1="18" x2="12" y2="12"/><line x1="9" y1="15" x2="15" y2="15"/></svg>',
  addDir: '<svg class="ui-ico" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/><line x1="12" y1="11" x2="12" y2="17"/><line x1="9" y1="14" x2="15" y2="14"/></svg>',
  edit: '<svg class="ui-ico" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>',
  trash: '<svg class="ui-ico" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/><path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/></svg>',
  readMode: '<svg class="ui-ico" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z"/><path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z"/></svg>',
  codeMode: '<svg class="ui-ico" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="16 18 22 12 16 6"/><polyline points="8 6 2 12 8 18"/></svg>',
  link: '<svg class="ui-ico" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/></svg>',
  user: '<svg class="ui-ico" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>',
  clipboard: '<svg class="ui-ico" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="8" y="2" width="8" height="4" rx="1"/><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/></svg>',
};

function getFileIcon(filename) {
  const lower = filename.toLowerCase();
  if (lower.endsWith('.py') || lower.endsWith('.js') || lower.endsWith('.ts') || lower.endsWith('.mjs') || lower.endsWith('.cjs')) return TREE_ICONS.code;
  if (lower.endsWith('.html') || lower.endsWith('.htm')) return TREE_ICONS.web;
  if (lower.endsWith('.css')) return TREE_ICONS.style;
  if (lower.endsWith('.json') || lower.endsWith('.yaml') || lower.endsWith('.yml') || lower.endsWith('.toml')) return TREE_ICONS.config;
  if (lower.endsWith('.md') || lower.endsWith('.txt')) return TREE_ICONS.doc;
  return TREE_ICONS.file;
}

function buildFileTree(files, dirs) {
  const root = { dirs: {}, files: [], mtime: 0 };
  for (const d of dirs) {
    const parts = d.split('/');
    let node = root;
    let curPath = '';
    for (const dirName of parts) {
      curPath = curPath ? `${curPath}/${dirName}` : dirName;
      if (!node.dirs[dirName]) {
        node.dirs[dirName] = { dirs: {}, files: [], mtime: Number(allFileMtimes[curPath] || 0) };
      }
      node = node.dirs[dirName];
    }
  }
  for (const f of files) {
    const parts = f.split('/');
    const fm = Number(allFileMtimes[f] || 0);
    let node = root;
    if (fm > node.mtime) node.mtime = fm;
    let curPath = '';
    for (let i = 0; i < parts.length - 1; i++) {
      const dirName = parts[i];
      curPath = curPath ? `${curPath}/${dirName}` : dirName;
      if (!node.dirs[dirName]) {
        node.dirs[dirName] = { dirs: {}, files: [], mtime: Number(allFileMtimes[curPath] || 0) };
      }
      node = node.dirs[dirName];
      if (fm > node.mtime) node.mtime = fm;
    }
    node.files.push({ name: parts[parts.length - 1], path: f, mtime: fm });
  }
  return root;
}

function renderTreeNode(node, container, prefix, depth, forceExpand) {
  const dirNames = Object.keys(node.dirs).sort((a, b) => {
    if (fileSortMode === 'mtime') {
      const diff = (node.dirs[b].mtime || 0) - (node.dirs[a].mtime || 0);
      if (diff !== 0) return diff;
    }
    return a.localeCompare(b);
  });
  for (const dirName of dirNames) {
    const dirPath = prefix ? `${prefix}/${dirName}` : dirName;
    const isCollapsed = !forceExpand && collapsedDirs.has(dirPath);
    const div = document.createElement('div');
    div.className = 'folder-item';
    div.style.paddingLeft = `${depth * 14 + 10}px`;
    div.title = dirPath;

    const arrow = document.createElement('span');
    arrow.className = 'folder-arrow';
    arrow.textContent = isCollapsed ? '▸' : '▾';

    const icon = document.createElement('span');
    icon.className = 'tree-icon';
    icon.innerHTML = isCollapsed ? TREE_ICONS.folder : TREE_ICONS.folderOpen;

    const nameSpan = document.createElement('span');
    nameSpan.className = 'folder-name';
    nameSpan.textContent = dirName;

    const actions = document.createElement('span');
    actions.className = 'folder-actions';

    const addFileBtn = document.createElement('button');
    addFileBtn.className = 'icon-btn';
    addFileBtn.title = t('tipNewFileIn', { dir: dirPath });
    addFileBtn.innerHTML = TREE_ICONS.addFile;
    addFileBtn.onclick = (e) => { e.stopPropagation(); createEntry('file', dirPath); };

    const addDirBtn = document.createElement('button');
    addDirBtn.className = 'icon-btn';
    addDirBtn.title = t('tipNewDirIn', { dir: dirPath });
    addDirBtn.innerHTML = TREE_ICONS.addDir;
    addDirBtn.onclick = (e) => { e.stopPropagation(); createEntry('dir', dirPath); };

    const renDirBtn = document.createElement('button');
    renDirBtn.className = 'icon-btn';
    renDirBtn.title = t('tipRename', { path: dirPath });
    renDirBtn.innerHTML = TREE_ICONS.edit;
    renDirBtn.onclick = (e) => { e.stopPropagation(); startInlineRename(div, dirPath, true); };

    const delDirBtn = document.createElement('button');
    delDirBtn.className = 'icon-btn del-btn';
    delDirBtn.title = t('tipDelete', { path: dirPath });
    delDirBtn.innerHTML = TREE_ICONS.trash;
    delDirBtn.onclick = (e) => { e.stopPropagation(); deleteEntry(dirPath, true); };

    actions.appendChild(addFileBtn);
    actions.appendChild(addDirBtn);
    actions.appendChild(renDirBtn);
    actions.appendChild(delDirBtn);
    div.appendChild(arrow);
    div.appendChild(icon);
    div.appendChild(nameSpan);
    if (!isReadOnly()) div.appendChild(actions);

    div.onclick = () => {
      if (div.classList.contains('renaming')) return;
      if (collapsedDirs.has(dirPath)) collapsedDirs.delete(dirPath);
      else collapsedDirs.add(dirPath);
      renderFileList();
    };
    container.appendChild(div);
    if (!isCollapsed) {
      renderTreeNode(node.dirs[dirName], container, dirPath, depth + 1, forceExpand);
    }
  }

  const sortedFiles = [...node.files].sort((a, b) => {
    if (fileSortMode === 'mtime') {
      const diff = (b.mtime || 0) - (a.mtime || 0);
      if (diff !== 0) return diff;
    }
    return a.name.localeCompare(b.name);
  });
  for (const item of sortedFiles) {
    const isSel = selectedFiles.includes(item.path);
    const div = document.createElement('div');
    div.className = 'file-item' + (isSel ? ' selected' : '');
    div.style.paddingLeft = `${depth * 14 + 10}px`;
    div.title = item.path;

    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.checked = isSel;
    cb.style.pointerEvents = 'none';

    const icon = document.createElement('span');
    icon.className = 'tree-icon';
    icon.innerHTML = getFileIcon(item.name);

    const nameSpan = document.createElement('span');
    nameSpan.className = 'file-name';
    nameSpan.textContent = item.name;

    const actions = document.createElement('span');
    actions.className = 'file-actions';

    const renBtn = document.createElement('button');
    renBtn.className = 'icon-btn';
    renBtn.title = t('tipRename', { path: item.path });
    renBtn.innerHTML = TREE_ICONS.edit;
    renBtn.onclick = (e) => { e.stopPropagation(); startInlineRename(div, item.path, false); };

    const delBtn = document.createElement('button');
    delBtn.className = 'icon-btn del-btn';
    delBtn.title = t('tipDelete', { path: item.path });
    delBtn.innerHTML = TREE_ICONS.trash;
    delBtn.onclick = (e) => { e.stopPropagation(); deleteEntry(item.path, false); };

    actions.appendChild(renBtn);
    actions.appendChild(delBtn);
    div.appendChild(cb);
    div.appendChild(icon);
    div.appendChild(nameSpan);
    const gitSt = Object.hasOwn(allGitStatus, item.path) ? allGitStatus[item.path] : '';
    if (gitSt) {
      const stSpan = document.createElement('span');
      stSpan.className = `git-file-status git-st-${gitSt}`;
      stSpan.textContent = gitSt;
      const isEn = typeof getLang === 'function' && getLang() === 'en';
      const stLabels = isEn
        ? { M: 'Modified', U: 'Untracked', A: 'Added', R: 'Renamed', D: 'Deleted' }
        : { M: '已修改', U: '未跟踪', A: '已新增', R: '已重命名', D: '已删除' };
      const gitTip = `Git: ${stLabels[gitSt] || gitSt}`;
      stSpan.title = gitTip;
      div.title = `${item.path} (${gitTip})`;
      div.appendChild(stSpan);
    }
    if (!isReadOnly()) div.appendChild(actions);

    div.onclick = () => {
      if (div.classList.contains('renaming')) return;
      toggleFile(item.path);
    };
    container.appendChild(div);
  }
}

function renderFileList() {
  const kw = document.getElementById('filter-input').value.trim().toLowerCase();
  const container = document.getElementById('file-list');
  container.innerHTML = '';
  const filteredFiles = kw ? allFiles.filter(f => f.toLowerCase().includes(kw)) : allFiles;
  const filteredDirs = kw ? allDirs.filter(d => d.toLowerCase().includes(kw)) : allDirs;
  if (!filteredFiles.length && !filteredDirs.length) {
    container.innerHTML = `<div class="muted" style="padding:10px 12px;">${escapeHtml(t('noMatchFiles'))}</div>`;
    return;
  }
  const tree = buildFileTree(filteredFiles, filteredDirs);
  renderTreeNode(tree, container, '', 0, Boolean(kw));
}

function getUnsavedFiles() {
  const dirty = new Set();
  for (const [file] of editDrafts.entries()) {
    dirty.add(file);
  }
  document.querySelectorAll('textarea.code-editor').forEach(ta => {
    const f = ta.dataset.file || t('untitledFile');
    if (ta.value !== (ta.dataset.orig ?? ta.defaultValue)) {
      dirty.add(f);
    }
  });
  return Array.from(dirty);
}

function confirmDiscardUnsaved(actionDesc = '') {
  const dirty = getUnsavedFiles();
  if (!dirty.length) return true;
  return confirm(t('discardUnsavedConfirm', {
    list: dirty.join('\n- '),
    action: actionDesc || t('actionSwitchFile'),
  }));
}

function updateClearSelectionBtn() {
  const btn = document.getElementById('aside-clear-btn');
  if (!btn) return;
  const hasSel = selectedFiles.length > 0;
  btn.disabled = !hasSel;
  btn.style.opacity = hasSel ? '' : '0.4';
  btn.style.cursor = hasSel ? '' : 'default';
}

function setActiveTab(filePath) {
  if (!selectedFiles.includes(filePath)) return;
  activeTabFile = filePath;
  const view = document.getElementById('code-view');
  if (!view) return;
  view.querySelectorAll('.editor-tab').forEach(tab => {
    const isAct = tab.dataset.file === filePath;
    tab.classList.toggle('active', isAct);
    tab.setAttribute('aria-selected', isAct ? 'true' : 'false');
    if (isAct) tab.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'nearest' });
  });
  view.querySelectorAll('.code-block.code-pane').forEach(pane => {
    pane.classList.toggle('active-pane', pane.dataset.file === filePath);
  });
}

function updateTabDirtyState(filePath, isDirty) {
  const view = document.getElementById('code-view');
  if (!view) return;
  const tab = view.querySelector(`.editor-tab[data-file="${CSS.escape(filePath)}"]`);
  if (!tab) return;
  let dot = tab.querySelector('.tab-dirty');
  if (isDirty) {
    if (!dot) {
      dot = document.createElement('span');
      dot.className = 'tab-dirty';
      dot.title = 'Unsaved';
      const closeBtn = tab.querySelector('.tab-close');
      if (closeBtn) tab.insertBefore(dot, closeBtn);
      else tab.appendChild(dot);
    }
  } else if (dot) {
    dot.remove();
  }
}

function scrollToCodeBlock(filePath) {
  setActiveTab(filePath);
}

async function toggleFile(f) {
  const isRemoving = selectedFiles.includes(f);
  if (isRemoving && editDrafts.has(f)) {
    if (!confirm(t('discardDraftConfirm', { file: f }))) return;
    editDrafts.delete(f);
  }
  if (isRemoving) {
    const idx = selectedFiles.indexOf(f);
    selectedFiles = selectedFiles.filter(x => x !== f);
    editingFiles.delete(f);
    if (isHtmlFile(f)) readingModeFiles.delete(f);
    if (activeTabFile === f) {
      activeTabFile = selectedFiles[Math.min(idx, selectedFiles.length - 1)] || '';
    }
  } else {
    selectedFiles.push(f);
    activeTabFile = f;
  }
  renderFileList();
  await renderCodeView();
  if (!isRemoving && selectedFiles.includes(f)) {
    setActiveTab(f);
  }
}

async function clearSelection() {
  if (!confirmDiscardUnsaved(t('actionClearSel'))) return;
  selectedFiles = [];
  activeTabFile = '';
  editingFiles.clear();
  editDrafts.clear();
  renderFileList();
  await renderCodeView();
}

let codeViewRenderSeq = 0;
let lastRenderedFileHashes = new Map();

async function renderCodeView(options = {}) {
  const onlyIfChanged = Boolean(options && options.onlyIfChanged);
  const renderSeq = ++codeViewRenderSeq;
  updateClearSelectionBtn();
  const view = document.getElementById('code-view');
  const statsEl = document.getElementById('sel-stats');
  const filesSnapshot = [...selectedFiles];
  const selectedSnapshotSet = new Set(filesSnapshot);
  for (const rf of Array.from(readingModeFiles)) {
    if (isHtmlFile(rf) && !selectedSnapshotSet.has(rf)) {
      readingModeFiles.delete(rf);
    }
  }
  if (filesSnapshot.length === 0) {
    setProtocolCollapsed(false);
  } else if (prevSelectedCount === 0) {
    setProtocolCollapsed(true);
  }
  prevSelectedCount = filesSnapshot.length;
  if (!filesSnapshot.length) {
    lastRenderedFileHashes.clear();
    activeTabFile = '';
    statsEl.textContent = t('statsEmpty');
    statsEl.className = 'stat-pill';
    statsEl.title = '';
    view.innerHTML = renderWelcomeHtml();
    return;
  }

  if (!activeTabFile || !filesSnapshot.includes(activeTabFile)) {
    activeTabFile = filesSnapshot[filesSnapshot.length - 1];
  }

  const basenameCounts = {};
  for (const fp of filesSnapshot) {
    const bn = fp.split('/').pop();
    basenameCounts[bn] = (basenameCounts[bn] || 0) + 1;
  }
  const tabsHtml = filesSnapshot.map(fp => {
    const bn = fp.split('/').pop();
    const parentDir = fp.includes('/') ? fp.slice(0, fp.lastIndexOf('/')) : '';
    const isAct = fp === activeTabFile;
    const isDirty = editDrafts.has(fp);
    const dirTag = (basenameCounts[bn] > 1 && parentDir) ? `<span class="tab-dir">${escapeHtml(parentDir)}</span>` : '';
    const dirtyTag = isDirty ? '<span class="tab-dirty" title="Unsaved"></span>' : '';
    return `<div class="editor-tab${isAct ? ' active' : ''}" role="tab" aria-selected="${isAct ? 'true' : 'false'}" data-file="${escapeHtml(fp)}" title="${escapeHtml(fp)}"><span class="tab-ico">${getFileIcon(bn)}</span><span class="tab-name">${escapeHtml(bn)}</span>${dirTag}${dirtyTag}<button type="button" class="tab-close" data-file="${escapeHtml(fp)}" title="${escapeHtml(t('tipCloseFile'))}">×</button></div>`;
  }).join('');

  const parts = [];
  const viewerMounts = [];
  const nextFileHashes = new Map();
  let totalChars = 0;
  for (const f of filesSnapshot) {
    let data;
    try {
      const res = await fetch('/api/file?path=' + encodeURIComponent(f));
      data = await res.json();
    } catch (e) {
      data = { error: e.message || t('netReqFail') };
    }
    if (renderSeq !== codeViewRenderSeq) return;
    const fileSig = data.error
      ? `ERR:${data.error}`
      : (data.base_hash || `LEN:${(data.content || '').length}:${data.size_bytes || 0}`);
    nextFileHashes.set(f, fileSig);
    const closeBtnHtml = `<button type="button" class="secondary btn-close-file" data-file="${escapeHtml(f)}" title="${escapeHtml(t('tipCloseFile'))}" aria-label="${escapeHtml(t('tipCloseFile'))}">×</button>`;
    const viewer = !data.error ? getViewerModule(f) : null;
    const paneCls = (f === activeTabFile) ? ' code-pane active-pane' : ' code-pane';
    if (viewer) {
      const mountIdx = viewerMounts.length;
      const tag = data.size_label ? `image · ${data.size_label}` : 'image';
      viewerMounts.push({ idx: mountIdx, file: f, viewer, data });
      parts.push(`
        <div class="code-block${paneCls}" data-file="${escapeHtml(f)}">
          <div class="code-header">
            <span>=== PROJECT: ${escapeHtml(metaInfo.project)} | FILE: ${escapeHtml(f)} (${escapeHtml(tag)}) ===</span>
            <div class="code-header-actions">${closeBtnHtml}</div>
          </div>
          <div class="viewer-mount" data-viewer-idx="${mountIdx}">
            <div class="muted" style="padding:14px;">Loading viewer...</div>
          </div>
        </div>
      `);
      continue;
    }
    const content = data.error ? t('readErrTag', { err: data.error }) : data.content;
    if (!data.error) totalChars += content.length;
    const lineCount = content.split('\n').length;
    const gutter = Array.from({ length: lineCount }, (_, i) => i + 1).join('\n');
    const isHtml = isHtmlFile(f);
    const canReadMode = !data.error && (isReadableTextFile(f) || isHtml);
    const isReading = canReadMode && readingModeFiles.has(f);
    const isEnLang = typeof getLang === 'function' && getLang() === 'en';
    const readLabel = isHtml ? (isEnLang ? 'Preview' : '预览') : t('btnReadingMode');
    const readTip = isHtml ? (isEnLang ? 'Preview rendered HTML page' : '预览静态 HTML 页面效果') : t('tipToggleReading');
    const readBtnHtml = canReadMode
      ? `<div class="mode-seg" role="group"><button type="button" class="btn-mode-seg${isReading ? ' active' : ''}" data-file="${escapeHtml(f)}" data-mode="read" title="${escapeHtml(readTip)}">${TREE_ICONS.readMode}<span>${escapeHtml(readLabel)}</span></button><button type="button" class="btn-mode-seg${!isReading ? ' active' : ''}" data-file="${escapeHtml(f)}" data-mode="code" title="${escapeHtml(t('tipToggleCode'))}">${TREE_ICONS.codeMode}<span>${escapeHtml(t('btnCodeMode'))}</span></button></div>`
      : '';
    const blockCls = (isReading ? 'code-block reading-mode' : 'code-block') + paneCls;
    const isBinaryImage = isBinaryImageFile(f);
    const isEditing = !isReadOnly() && !data.error && !isBinaryImage && editingFiles.has(f);
    if (isEditing) {
      const draftObj = editDrafts.get(f);
      const draftVal = draftObj ? draftObj.content : content;
      const draftHash = draftObj ? draftObj.baseHash : (data.base_hash || '');
      const editorRows = Math.min(Math.max(draftVal.split('\n').length + 2, 16), 45);
      parts.push(`
        <div class="${blockCls}" data-file="${escapeHtml(f)}">
          <div class="code-header">
            <span>=== PROJECT: ${escapeHtml(metaInfo.project)} | FILE: ${escapeHtml(f)} (${escapeHtml(t('editingTag'))}${draftObj ? escapeHtml(t('unsavedTag')) : ''}) ===</span>
            <div class="code-header-actions">
              ${readBtnHtml}
              <button class="btn-save-inline" data-file="${escapeHtml(f)}">${escapeHtml(t('btnSaveInline'))}</button>
              <button class="secondary btn-cancel-inline" data-file="${escapeHtml(f)}">${escapeHtml(t('btnCancelInline'))}</button>
              ${closeBtnHtml}
            </div>
          </div>
          <textarea class="code-editor" data-file="${escapeHtml(f)}" data-hash="${escapeHtml(draftHash)}" rows="${editorRows}" spellcheck="false">${escapeHtml(draftVal)}</textarea>
        </div>
      `);
    } else {
      const editBtnHtml = (data.error || isBinaryImage)
        ? '<div class="code-header-actions">' + closeBtnHtml + '</div>'
        : (isReadOnly()
          ? '<div class="code-header-actions">' + readBtnHtml + closeBtnHtml + '</div>'
          : '<div class="code-header-actions">' + readBtnHtml + '<button class="secondary btn-edit-inline" data-file="' + escapeHtml(f) + '" title="' + escapeHtml(t('tipEditInline')) + '">' + escapeHtml(t('btnEdit')) + '</button>' + closeBtnHtml + '</div>');
      if (isReading && (isMarkdownFile(f) || isHtml) && !data.error) {
        const mountIdx = viewerMounts.length;
        viewerMounts.push({
          idx: mountIdx,
          file: f,
          viewer: {
            loader: () => import(isHtml ? '/static/viewers/html.js' : '/static/viewers/markdown.js'),
          },
          data,
          content,
        });
        parts.push(`
          <div class="${blockCls}" data-file="${escapeHtml(f)}">
            <div class="code-header">
              <span>=== PROJECT: ${escapeHtml(metaInfo.project)} | FILE: ${escapeHtml(f)} (${escapeHtml(t('lineCountTag', { count: lineCount }))}) ===</span>
              ${editBtnHtml}
            </div>
            <div class="viewer-mount" data-viewer-idx="${mountIdx}">
              <div class="muted" style="padding:14px;">Loading viewer...</div>
            </div>
          </div>
        `);
      } else {
        const rendered = data.error
          ? escapeHtml(content)
          : highlightCode(f, content);
        parts.push(`
          <div class="${blockCls}" data-file="${escapeHtml(f)}">
            <div class="code-header">
              <span>=== PROJECT: ${escapeHtml(metaInfo.project)} | FILE: ${escapeHtml(f)} (${escapeHtml(t('lineCountTag', { count: lineCount }))}) ===</span>
              ${editBtnHtml}
            </div>
            <div class="code-wrap">
              <pre class="code-gutter">${gutter}</pre>
              <pre class="code-body">${rendered}</pre>
            </div>
          </div>
        `);
      }
    }
  }
  if (renderSeq !== codeViewRenderSeq) return;
  if (onlyIfChanged && lastRenderedFileHashes.size === nextFileHashes.size) {
    let unchanged = true;
    for (const [k, v] of nextFileHashes.entries()) {
      if (lastRenderedFileHashes.get(k) !== v) {
        unchanged = false;
        break;
      }
    }
    if (unchanged) return;
  }
  lastRenderedFileHashes = nextFileHashes;
  const estTokens = Math.round(totalChars / 3.5);
  const tokenLabel = estTokens >= 1000 ? `${(estTokens / 1000).toFixed(1)}k` : String(estTokens);
  statsEl.textContent = t('statsSelected', {
    count: filesSnapshot.length,
    chars: totalChars.toLocaleString(),
    tokens: tokenLabel,
  });
  if (totalChars >= 100000) {
    statsEl.className = 'stat-pill stat-danger';
    statsEl.title = t('statsTipDanger');
  } else if (totalChars >= 50000) {
    statsEl.className = 'stat-pill stat-warn';
    statsEl.title = t('statsTipWarn');
  } else {
    statsEl.className = 'stat-pill';
    statsEl.title = t('statsTipNormal');
  }
  view.innerHTML = `<div class="editor-tabs" role="tablist">${tabsHtml}</div><div class="editor-panes">${parts.join('')}</div>`;
  view.querySelectorAll('.editor-tab').forEach(tab => {
    tab.onclick = () => setActiveTab(tab.dataset.file);
  });
  view.querySelectorAll('.editor-tab .tab-close').forEach(btn => {
    btn.onclick = (e) => {
      e.stopPropagation();
      toggleFile(btn.dataset.file);
    };
  });
  bindInlineEditEvents(view);
  const viewerTasks = [];
  for (const m of viewerMounts) {
    const mountEl = view.querySelector(`.viewer-mount[data-viewer-idx="${m.idx}"]`);
    if (!mountEl) continue;
    viewerTasks.push(
      m.viewer.loader().then(async mod => {
        if (renderSeq !== codeViewRenderSeq) return;
        if (mod && typeof mod.render === 'function') {
          await mod.render(mountEl, {
            path: m.file,
            content: m.content ?? (m.data && m.data.content) ?? '',
            rawUrl: '/api/raw?path=' + encodeURIComponent(m.file),
            sizeLabel: m.data.size_label || '',
            sizeBytes: m.data.size_bytes || 0,
            onNavigate: (targetPath, hash) => openLinkedFile(targetPath, hash),
          });
        }
      }).catch(err => {
        if (renderSeq !== codeViewRenderSeq) return;
        mountEl.innerHTML = `<div class="err-box" style="margin:10px;">${escapeHtml(err.message || 'Viewer load failed')}</div>`;
      })
    );
  }
  if (viewerTasks.length) {
    await Promise.all(viewerTasks);
  }
}

async function openLinkedFile(targetPath, hash = '') {
  const norm = String(targetPath || '').replace(/\\/g, '/').replace(/^\.?\//, '');
  if (!norm) return;
  if (!allFiles.includes(norm)) {
    showToast(t('selectNotFound', { missing: ': ' + norm }), 'warn');
    return;
  }
  const needRender = !selectedFiles.includes(norm);
  if (needRender) {
    selectedFiles.push(norm);
    const segs = norm.split('/');
    for (let i = 1; i < segs.length; i++) {
      collapsedDirs.delete(segs.slice(0, i).join('/'));
    }
    if (isMarkdownFile(norm)) {
      readingModeFiles.add(norm);
      saveReadingModeFiles();
    }
    renderFileList();
    await renderCodeView();
  }
  const view = document.getElementById('code-view');
  const block = view && view.querySelector(`.code-block[data-file="${CSS.escape(norm)}"]`);
  if (!block) return;
  if (hash && isMarkdownFile(norm) && !editingFiles.has(norm)) {
    if (readingModeFiles.has(norm)) {
      setTimeout(async () => {
        try {
          const mod = await import('/static/viewers/markdown.js');
          if (!mod.scrollToAnchor(block, hash)) {
            block.scrollIntoView({ behavior: 'smooth', block: 'start' });
          }
        } catch (e) {
          block.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
      }, 60);
    } else {
      try {
        const mod = await import('/static/viewers/markdown.js');
        const bodyEl = block.querySelector('.code-body');
        if (bodyEl && typeof mod.slugifyHeading === 'function') {
          let target = String(hash).replace(/^#/, '');
          try { target = decodeURIComponent(target); } catch (e) {}
          const normTarget = mod.slugifyHeading(target) || target.toLowerCase();
          const lines = (bodyEl.textContent || '').replace(/\r\n/g, '\n').split('\n');
          const counts = new Map();
          let matchLine = -1;
          for (let i = 0; i < lines.length; i++) {
            const m = lines[i].trim().match(/^#{1,6}\s+(.+)$/);
            if (!m) continue;
            const base = mod.slugifyHeading(m[1].trim());
            if (!base) continue;
            const c = counts.get(base) || 0;
            counts.set(base, c + 1);
            const slug = c === 0 ? base : `${base}-${c}`;
            if (slug === target || slug === normTarget || slug.toLowerCase() === target.toLowerCase()) {
              matchLine = i;
              break;
            }
          }
          if (matchLine >= 0) {
            const lineHeight = parseFloat(getComputedStyle(bodyEl).lineHeight) || 20;
            const mainEl = document.querySelector('main');
            const rect = bodyEl.getBoundingClientRect();
            const mainRect = mainEl ? mainEl.getBoundingClientRect() : { top: 0 };
            if (mainEl) {
              const targetTop = mainEl.scrollTop + (rect.top - mainRect.top) + matchLine * lineHeight - 16;
              mainEl.scrollTo({ top: Math.max(0, targetTop), behavior: 'smooth' });
              return;
            }
          }
        }
      } catch (e) {}
      block.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  } else {
    block.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
}

function bindInlineEditEvents(view) {
  view.querySelectorAll('.btn-mode-seg').forEach(btn => {
    btn.onclick = async () => {
      const f = btn.dataset.file;
      const targetReading = btn.dataset.mode === 'read';
      if (targetReading === readingModeFiles.has(f)) return;
      const block = btn.closest('.code-block');
      if (!block) return;
      if (targetReading) readingModeFiles.add(f);
      else readingModeFiles.delete(f);
      saveReadingModeFiles();
      if (isMarkdownFile(f) || isHtmlFile(f)) {
        await renderCodeView();
        return;
      }
      block.classList.toggle('reading-mode', targetReading);
      const seg = btn.closest('.mode-seg');
      if (seg) {
        seg.querySelectorAll('.btn-mode-seg').forEach(b => {
          b.classList.toggle('active', (b.dataset.mode === 'read') === targetReading);
        });
      }
    };
  });

  view.querySelectorAll('.btn-edit-inline').forEach(btn => {
    btn.onclick = () => enterInlineEdit(btn.dataset.file);
  });

  view.querySelectorAll('.btn-cancel-inline').forEach(btn => {
    btn.onclick = () => cancelInlineEdit(btn.dataset.file);
  });

  view.querySelectorAll('.btn-save-inline').forEach(btn => {
    btn.onclick = () => saveInlineEdit(btn.dataset.file);
  });

  view.querySelectorAll('.btn-close-file').forEach(btn => {
    btn.onclick = () => {
      if (selectedFiles.includes(btn.dataset.file)) {
        toggleFile(btn.dataset.file);
      }
    };
  });

  view.querySelectorAll('textarea.code-editor').forEach(ta => {
    ta.addEventListener('input', () => {
      const prev = editDrafts.get(ta.dataset.file);
      const baseHash = prev ? prev.baseHash : (ta.dataset.hash || '');
      editDrafts.set(ta.dataset.file, { content: ta.value, baseHash });
      updateTabDirtyState(ta.dataset.file, true);
    });
    ta.addEventListener('keydown', (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        if (document.querySelector('main.proto-peek')) return;
        saveInlineEdit(ta.dataset.file);
        return;
      }
      if (e.key === 'Tab') {
        e.preventDefault();
        const indent = ta.dataset.file.toLowerCase().endsWith('.py') ? '    ' : '  ';
        const start = ta.selectionStart;
        const end = ta.selectionEnd;
        ta.value = ta.value.slice(0, start) + indent + ta.value.slice(end);
        ta.selectionStart = ta.selectionEnd = start + indent.length;
        ta.dispatchEvent(new Event('input', { bubbles: true }));
      }
    });
  });
}

async function enterInlineEdit(filePath) {
  if (!filePath || isReadOnly() || isBinaryImageFile(filePath)) return;
  if (document.querySelector('main.proto-peek')) return;
  if (!selectedFiles.includes(filePath)) return;
  editingFiles.add(filePath);
  await renderCodeView();
  const ta = document.querySelector(`textarea.code-editor[data-file="${CSS.escape(filePath)}"]`);
  if (ta) ta.focus();
}

async function cancelInlineEdit(filePath) {
  if (!filePath || !editingFiles.has(filePath)) return;
  if (editDrafts.has(filePath) && !confirm(t('discardCancelEditConfirm', { file: filePath }))) return;
  editDrafts.delete(filePath);
  editingFiles.delete(filePath);
  await renderCodeView();
}

async function saveInlineEdit(filePath) {
  if (isReadOnly()) { showToast(t('readonlyBlockedToast'), 'warn'); return; }
  if (isBinaryImageFile(filePath)) {
    showToast(t('saveFail', { err: 'Binary image files cannot be edited as text.' }), 'error');
    return;
  }
  const ta = document.querySelector(`textarea.code-editor[data-file="${CSS.escape(filePath)}"]`);
  if (!ta) return;
  const res = await fetch('/api/apply', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      changes: [{ file: filePath, new_content: ta.value, base_hash: ta.dataset.hash ?? '' }],
      source: 'inline',
    })
  });
  const data = await res.json();
  if (data.error) {
    showToast(t('saveFail', { err: data.error }), 'error');
    return;
  }
  if (Array.isArray(data.recent_changes)) {
    metaInfo.recent_changes = data.recent_changes;
    renderRecentChangesBox();
  }
  showToast(t('saveOk', { path: filePath }), 'success');
  editDrafts.delete(filePath);
  editingFiles.delete(filePath);
  await refreshFiles();
  triggerAutoRestartIfEnabled();
  triggerAutoTestIfEnabled([filePath]);
}

async function undoLastChange(force = false) {
  if (isReadOnly()) { showToast(t('readonlyBlockedToast'), 'warn'); return; }
  if (!force && !confirm(t('undoConfirm'))) return;
  const res = await fetch('/api/undo', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ force }),
  });
  const data = await res.json();
  if (data.error) {
    if (!force && data.error.includes('Undo conflict')) {
      if (confirm(t('undoConflictConfirm', { err: data.error }))) {
        await undoLastChange(true);
      }
      return;
    }
    showToast(t('undoFail', { err: data.error }), 'error');
    return;
  }
  if (Array.isArray(data.recent_changes)) {
    metaInfo.recent_changes = data.recent_changes;
    renderRecentChangesBox();
  }
  showToast(t('undoOk', { id: data.backup_id, restored: data.restored.length, deleted: data.deleted.length }), 'success');
  await refreshFiles();
}

function openPasteModal() {
  if (isReadOnly()) { showToast(t('readonlyBlockedToast'), 'warn'); return; }
  const ta = document.getElementById('paste-text');
  ta.value = '';
  document.getElementById('paste-modal').classList.add('open');
  ta.focus();
}

function closeModal(id) {
  document.getElementById(id).classList.remove('open');
  if (id === 'dev-modal') stopDevLogPolling();
  if (id === 'cmd-modal') {
    cmdActiveIndex = -1;
    recentChangesEpoch++;
    const out = document.getElementById('cmd-output');
    if (out) out.innerHTML = '';
  }
  if (id === 'msg-modal') {
    const list = document.getElementById('msg-list');
    if (list) list.innerHTML = '';
  }
  if (id === 'diff-modal') {
    pendingChanges = [];
    pendingPatchProject = "";
    pendingPatchSummary = "";
    pendingPatchClipHash = "";
    window.__DIFF_APPLY_BLOCKED__ = true;
  }
  if (id === 'delete-confirm-modal') {
    pendingDeleteChanges = [];
    pendingDeleteProject = "";
    pendingDeleteSummary = "";
    pendingDeleteClipHash = "";
  }
}

function closeOpenModals(exceptIds = []) {
  const skip = new Set(['loading-mask', ...exceptIds]);
  document.querySelectorAll('.modal-mask.open').forEach(m => {
    if (m.id && skip.has(m.id)) return;
    if (m.id) closeModal(m.id);
    else m.classList.remove('open');
  });
}

function showLoading(text) {
  const mask = document.getElementById('loading-mask');
  const label = document.getElementById('loading-text');
  if (label && text) label.textContent = text;
  if (mask) mask.classList.add('open');
}

function hideLoading() {
  const mask = document.getElementById('loading-mask');
  if (mask) mask.classList.remove('open');
}

async function submitPaste() {
  const raw = document.getElementById('paste-text').value;
  if (!raw.trim()) return;
  closeModal('paste-modal');
  if (await tryHandleSelectCommand(raw)) return;
  await previewPatchText(raw);
}

async function previewPatchText(rawText, options = {}) {
  if (isReadOnly()) { showToast(t('readonlyBlockedToast'), 'warn'); return; }
  const source = (options && options.source) || 'manual';
  const clipHash = (options && options.clipHash) || '';
  const pollEpoch = (options && typeof options.pollEpoch === 'number') ? options.pollEpoch : clipPollEpoch;
  showLoading(t('loadingPreview'));
  let data;
  try {
    const res = await fetch('/api/preview', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ raw_text: rawText })
    });
    data = await res.json();
  } catch (e) {
    showToast(t('reqErr', { err: e.message || t('netReqFail') }), 'error');
    return;
  } finally {
    hideLoading();
  }
  closeModal('diff-modal');
  closeModal('delete-confirm-modal');
  const body = document.getElementById('diff-body');
  pendingChanges = [];
  pendingPatchProject = data.declared_project || "";
  pendingPatchSummary = data.summary || "";
  pendingPatchClipHash = clipHash;
  pendingDeleteChanges = [];
  pendingDeleteProject = "";
  pendingDeleteSummary = "";
  pendingDeleteClipHash = "";

  if (data.error) {
    window.__LAST_PATCH_FIX_PROMPT__ = t('patchParseFixPrompt', { err: data.error });
    writeClipboardReceipt(window.__LAST_PATCH_FIX_PROMPT__, { expectedHash: clipHash });
    body.innerHTML = `
      <div class="err-box" style="display:flex; justify-content:space-between; align-items:center; gap:10px;">
        <span>${escapeHtml(t('patchParseFail', { err: data.error }))}</span>
        <button class="secondary" style="white-space:nowrap;" onclick="copyPatchFixPrompt()">${escapeHtml(t('btnCopyFixPrompt'))}</button>
      </div>`;
    document.getElementById('apply-btn').disabled = true;
    closeOpenModals(['diff-modal']);
    document.getElementById('diff-modal').classList.add('open');
    return;
  }

  let html = '';
  let hasError = false;
  let hasSyntaxError = false;
  let hasIntegrityWarn = false;
  let hasActualChange = false;
  const projectMismatch = Boolean(data.project_mismatch || data.project_warning);
  const missingEndMarker = data.has_end_marker === false;
  const failedLines = [];

  const isPureDeletePatch =
    !projectMismatch &&
    !missingEndMarker &&
    Array.isArray(data.items) &&
    data.items.length > 0 &&
    data.items.every(item => item.ok && item.mode === 'DELETE');

  if (isPureDeletePatch) {
    const deleteList = data.items.map(item => ({
      file: item.file,
      mode: 'DELETE',
      new_content: null,
      base_hash: item.base_hash,
    }));
    const deleteProject = data.declared_project || "";
    pendingDeleteChanges = deleteList;
    pendingDeleteProject = deleteProject;
    pendingDeleteSummary = data.summary || "";
    pendingDeleteClipHash = clipHash;
    const descEl = document.getElementById('delete-confirm-desc');
    const listEl = document.getElementById('delete-confirm-list');
    if (descEl) {
      const fallback = getLang() === 'zh'
        ? `AI 试图删除以下 ${pendingDeleteChanges.length} 个文件，确认移入回收站吗？`
        : `AI wants to delete ${pendingDeleteChanges.length} file(s). Move them to Trash?`;
      const translated = t('deleteModalDesc', { count: pendingDeleteChanges.length });
      descEl.textContent = translated === 'deleteModalDesc' ? fallback : translated;
    }
    if (listEl) {
      listEl.innerHTML = pendingDeleteChanges.map(ch =>
        `<div style="padding:6px 10px; border-radius:4px; background:rgba(244,135,113,0.1); border:1px solid rgba(244,135,113,0.35); font-family:Consolas,monospace; font-size:12px; word-break:break-all;">${escapeHtml(ch.file)}</div>`
      ).join('');
    }
    closeOpenModals(['delete-confirm-modal']);
    document.getElementById('delete-confirm-modal').classList.add('open');
    return;
  }
  if (data.project_warning) {
    html += `<div class="err-box">${escapeHtml(data.project_warning)}</div>`;
  }
  if (missingEndMarker) {
    window.__LAST_PATCH_FIX_PROMPT__ = t('patchIncompleteFixPrompt');
    writeClipboardReceipt(window.__LAST_PATCH_FIX_PROMPT__, { expectedHash: clipHash });
    html +=
      '<div class="err-box" style="display:flex; justify-content:space-between; align-items:center; gap:10px;">' +
        '<span>' + escapeHtml(t('patchIncompleteWarn')) + '</span>' +
        '<button class="secondary" style="white-space:nowrap;" onclick="copyPatchFixPrompt()">' + escapeHtml(t('btnCopyFixPrompt')) + '</button>' +
      '</div>';
  }

  const summaryText = (pendingPatchSummary || '').trim();
  if (summaryText) {
    html += `
      <div style="margin-bottom:10px; padding:8px 12px; border-left:3px solid var(--sc-accent, #38bdf8); background:rgba(56,189,248,0.08); border-radius:4px; line-height:1.5;">
        <div style="font-size:13px; font-weight:500;">💡 ${escapeHtml(summaryText)}</div>
        <div class="muted" style="font-size:12px; margin-top:2px;">${escapeHtml(t('diffSummaryFiles', { count: data.items.length }))}</div>
      </div>
    `;
  }
  for (const item of data.items) {
    if (!item.ok) {
      hasError = true;
      failedLines.push(`- ${item.file}：${item.error}`);
      html += `<div class="err-box"><strong>${escapeHtml(item.file)}</strong>：${escapeHtml(item.error)}</div>`;
      continue;
    }
    const itemHasChange = item.has_change !== undefined
      ? Boolean(item.has_change)
      : Boolean((item.diff && item.diff.length > 0) || item.mode === 'DELETE' || item.is_new_file);
    if (itemHasChange) {
      pendingChanges.push({ file: item.file, mode: item.mode, new_content: item.new_content, base_hash: item.base_hash });
      hasActualChange = true;
    }
    const diffHtml = item.diff.length
      ? item.diff.map(line => {
          let cls = 'diff-line';
          if (line.startsWith('+') && !line.startsWith('+++')) cls += ' diff-add';
          else if (line.startsWith('-') && !line.startsWith('---')) cls += ' diff-del';
          else if (line.startsWith('@@')) cls += ' diff-hunk';
          return `<div class="${cls}">${escapeHtml(line)}</div>`;
        }).join('')
      : `<div class="diff-line muted">${escapeHtml(t('diffNoChange'))}</div>`;

    const syntaxErrors = (item.syntax_errors && item.syntax_errors.length)
      ? item.syntax_errors
      : (item.warnings || []).filter(w => /^(Python|JSON) syntax error/i.test(w));
    const otherWarnings = (item.warnings || []).filter(w => !syntaxErrors.includes(w));
    if (otherWarnings.length) {
      hasIntegrityWarn = true;
    }
    if (syntaxErrors.length) {
      hasSyntaxError = true;
      syntaxErrors.forEach(err => failedLines.push(`- ${item.file}：${err}`));
    }
    const syntaxErrHtml = syntaxErrors.length
      ? `<div class="err-box" style="margin:8px; border-radius:4px;">${escapeHtml(t('diffSyntaxError'))}<br>${syntaxErrors.map(w => '- ' + escapeHtml(w)).join('<br>')}</div>`
      : '';
    const warnHtml = otherWarnings.length
      ? `<div class="warn-box" style="margin:8px; border-radius:4px;">${escapeHtml(t('diffIntegrityWarn'))}<br>${otherWarnings.map(w => '- ' + escapeHtml(w)).join('<br>')}</div>`
      : '';
    html += `
      <div class="diff-card">
        <div class="diff-card-head">
          <span>${escapeHtml(item.file)} ${item.mode === 'DELETE' ? escapeHtml(t('diffTagDelete')) : (item.is_new_file ? escapeHtml(t('diffTagNew')) : '')}</span>
          <span class="muted">${item.mode}</span>
        </div>
        ${syntaxErrHtml}
        ${warnHtml}
        <div class="diff-pre">${diffHtml}</div>
      </div>
    `;
  }

  const unselectedExisting = [];
  const selectedSet = new Set(selectedFiles.map(normalizePatchFilePath));
  for (const item of data.items) {
    const norm = normalizePatchFilePath(item.file);
    if (!norm || item.is_new_file || item.mode === 'DELETE') continue;
    if (!selectedSet.has(norm) && !unselectedExisting.includes(norm)) {
      unselectedExisting.push(norm);
    }
  }
  window.__DIFF_UNSELECTED_FILES__ = unselectedExisting;
  if (unselectedExisting.length > 0) {
    const filePillsHtml = unselectedExisting.map(f =>
      '<span style="display:inline-flex; align-items:center; padding:2px 8px; border-radius:4px; background:rgba(0,0,0,0.35); border:1px solid rgba(227,179,65,0.65); color:#fff3c4; font-family:Consolas,monospace; font-size:12px; font-weight:600; word-break:break-all;">' + escapeHtml(f) + '</span>'
    ).join('');
    html =
      '<div id="diff-unselected-warn-box" class="warn-box" style="display:flex; flex-direction:column; gap:8px;">' +
        '<span>' + escapeHtml(t('patchUnselectedWarn', { count: unselectedExisting.length })) + '</span>' +
        '<div style="display:flex; flex-wrap:wrap; gap:6px;">' + filePillsHtml + '</div>' +
        '<div style="display:flex; justify-content:space-between; align-items:center; gap:10px; flex-wrap:wrap;">' +
          '<label style="display:inline-flex; align-items:center; gap:6px; cursor:pointer; font-size:12px;">' +
            '<input type="checkbox" id="diff-force-unselected-cb" onchange="updateApplyBtnState()">' +
            '<span>' + escapeHtml(t('patchUnselectedOverride')) + '</span>' +
          '</label>' +
          '<button type="button" id="diff-select-unselected-btn" class="secondary" style="white-space:nowrap;" disabled onclick="selectUnselectedPatchFiles()">' + escapeHtml(t('patchUnselectedSelectBtn')) + '</button>' +
        '</div>' +
      '</div>' + html;
  }

  const allNoChange = !hasError && !hasSyntaxError && data.items.length > 0 && !hasActualChange;
  if (hasError || hasSyntaxError) {
    window.__LAST_PATCH_FIX_PROMPT__ = t(hasError ? 'patchMatchFixPrompt' : 'patchSyntaxFixPrompt', { list: failedLines.join('\n') });
    writeClipboardReceipt(window.__LAST_PATCH_FIX_PROMPT__, { expectedHash: clipHash });
    const blockMsg = hasError ? t('patchMatchBlocked') : t('patchSyntaxBlocked');
    html = `
      <div class="${hasSyntaxError && !hasError ? 'err-box' : 'warn-box'}" style="display:flex; justify-content:space-between; align-items:center; gap:10px;">
        <span>${escapeHtml(blockMsg)}</span>
        <button class="secondary" style="white-space:nowrap;" onclick="copyPatchFixPrompt()">${escapeHtml(t('btnCopyFixPrompt'))}</button>
      </div>` + html;
  } else if (allNoChange) {
    html = `<div class="warn-box">${escapeHtml(t('patchAllNoChange'))}</div>` + html;
  }
  const hasDeleteItem = pendingChanges.some(ch => ch && ch.mode === 'DELETE');
  const dirtyFiles = new Set(getUnsavedFiles().map(normalizePatchFilePath));
  const touchesDraft = pendingChanges.some(ch => ch && dirtyFiles.has(normalizePatchFilePath(ch.file)));
  const ultraScope = getUltraScope();
  const ultraScopeAllowed =
    ultraScope === 'all' ||
    (ultraScope === 'docs' && pendingChanges.every(ch => ch && isUltraDocFile(ch.file)));
  const ultraStillValid =
    getClipWatchMode() === 'ultra' &&
    ultraScopeAllowed &&
    !document.hidden &&
    pollEpoch === clipPollEpoch &&
    !document.querySelector('.modal-mask.open');
  const canUltraApply =
    source === 'ultra' &&
    ultraStillValid &&
    !projectMismatch &&
    !missingEndMarker &&
    !hasError &&
    !hasSyntaxError &&
    !hasIntegrityWarn &&
    !allNoChange &&
    !hasDeleteItem &&
    !touchesDraft &&
    unselectedExisting.length === 0 &&
    pendingChanges.length > 0;
  if (canUltraApply) {
    const ultraChanges = [...pendingChanges];
    const ultraProject = pendingPatchProject;
    const ultraSummary = pendingPatchSummary;
    pendingChanges = [];
    pendingPatchProject = "";
    pendingPatchSummary = "";
    pendingPatchClipHash = "";
    await applyChanges(ultraChanges, ultraProject, clipHash, ultraSummary);
    return;
  }
  body.innerHTML = html;
  updateAutoTestBtn();
  window.__DIFF_APPLY_BLOCKED__ = projectMismatch || missingEndMarker || hasError || hasSyntaxError || allNoChange || pendingChanges.length === 0;
  window.__DIFF_HAS_UNSELECTED__ = unselectedExisting.length > 0;
  updateApplyBtnState();
  closeOpenModals(['diff-modal']);
  document.getElementById('diff-modal').classList.add('open');
}

function normalizePatchFilePath(p) {
  return String(p || '').trim().replace(/\\/g, '/').replace(/^\.?\//, '');
}

function extractUnselectedExistingFromRaw(rawText) {
  const text = String(rawText || '').replace(/\r\n/g, '\n');
  const re = /^(?:===+\s*)?FILE:\s*(.+?)(?:\s*===+)?\s*$/gm;
  const allSet = new Set(allFiles.map(normalizePatchFilePath));
  const selSet = new Set(selectedFiles.map(normalizePatchFilePath));
  const out = [];
  let m;
  while ((m = re.exec(text)) !== null) {
    const norm = normalizePatchFilePath(m[1]);
    if (norm && allSet.has(norm) && !selSet.has(norm) && !out.includes(norm)) {
      out.push(norm);
    }
  }
  return out;
}

async function selectUnselectedPatchFiles() {
  const forceUnselCb = document.getElementById('diff-force-unselected-cb');
  if (!forceUnselCb || !forceUnselCb.checked) return;
  const targets = Array.isArray(window.__DIFF_UNSELECTED_FILES__) ? window.__DIFF_UNSELECTED_FILES__ : [];
  if (!targets.length) return;
  let added = 0;
  for (const f of targets) {
    if (!selectedFiles.includes(f)) {
      selectedFiles.push(f);
      added += 1;
    }
    const segs = f.split('/');
    for (let i = 1; i < segs.length; i++) {
      collapsedDirs.delete(segs.slice(0, i).join('/'));
    }
  }
  window.__DIFF_UNSELECTED_FILES__ = [];
  window.__DIFF_HAS_UNSELECTED__ = false;
  const warnBox = document.getElementById('diff-unselected-warn-box');
  if (warnBox) warnBox.remove();
  setProtocolCollapsed(true);
  renderFileList();
  await renderCodeView();
  updateApplyBtnState();
  showToast(t('patchUnselectedSelectedToast', { count: added || targets.length }), 'success');
}

function updateApplyBtnState() {
  const btn = document.getElementById('apply-btn');
  if (!btn) return;
  const forceUnselCb = document.getElementById('diff-force-unselected-cb');
  const unselConfirmed = Boolean(forceUnselCb && forceUnselCb.checked);
  const selectBtn = document.getElementById('diff-select-unselected-btn');
  if (selectBtn) selectBtn.disabled = !unselConfirmed;
  const blockedByUnselected = Boolean(window.__DIFF_HAS_UNSELECTED__) && !unselConfirmed;
  btn.disabled = Boolean(window.__DIFF_APPLY_BLOCKED__) || blockedByUnselected;
}

async function copyPatchFixPrompt() {
  const promptText = window.__LAST_PATCH_FIX_PROMPT__ || '';
  if (!promptText) return;
  try {
    await navigator.clipboard.writeText(promptText);
    showToast(t('fixPromptCopied'), 'success');
  } catch (e) {
    showToast(t('copyFailManual'), 'error');
  }
}

async function confirmDeleteChanges() {
  const modal = document.getElementById('delete-confirm-modal');
  if (!modal || !modal.classList.contains('open')) return;
  const changesToDelete = [...pendingDeleteChanges];
  const projectToDelete = pendingDeleteProject;
  const summaryToDelete = pendingDeleteSummary;
  const clipHashToDelete = pendingDeleteClipHash;
  if (!changesToDelete.length || !changesToDelete.every(ch => ch && ch.mode === 'DELETE')) {
    closeModal('delete-confirm-modal');
    return;
  }
  closeModal('delete-confirm-modal');
  await applyChanges(changesToDelete, projectToDelete, clipHashToDelete, summaryToDelete);
}

async function applyChanges(changesOverride = null, projectOverride = null, clipHashOverride = '', summaryOverride = '') {
  const isOverride = Array.isArray(changesOverride);
  if (!isOverride) {
    const diffModal = document.getElementById('diff-modal');
    const applyBtn = document.getElementById('apply-btn');
    if (!diffModal || !diffModal.classList.contains('open')) return;
    if (window.__DIFF_APPLY_BLOCKED__ || (applyBtn && applyBtn.disabled)) return;
  }
  const changesToApply = isOverride ? changesOverride : [...pendingChanges];
  const projectToApply = isOverride ? (projectOverride || '') : pendingPatchProject;
  const summaryToUse = isOverride ? (summaryOverride || '') : pendingPatchSummary;
  const clipHashToUse = isOverride ? (clipHashOverride || '') : pendingPatchClipHash;
  if (!changesToApply.length) return;
  if (autoTestSaving) {
    showToast(t('autoTestSavingWait'), 'warn');
    return;
  }
  showLoading(t('loadingApply'));
  let data;
  try {
    const res = await fetch('/api/apply', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ project: projectToApply, summary: summaryToUse, changes: changesToApply })
    });
    data = await res.json();
  } catch (e) {
    showToast(t('reqErr', { err: e.message || t('netReqFail') }), 'error');
    return;
  } finally {
    hideLoading();
  }
  if (data.error) {
    showToast(t('writeFail', { err: data.error }), 'error');
    return;
  }
  if (Array.isArray(data.recent_changes)) {
    metaInfo.recent_changes = data.recent_changes;
    renderRecentChangesBox();
  }
  const willAutoTest = Boolean(metaInfo.auto_test_enabled && (metaInfo.auto_test_cmd || '').trim());
  const shortCmd = lastRunCommand.length > 26 ? lastRunCommand.slice(0, 26) + '…' : lastRunCommand;
  const runAction = (!willAutoTest && lastRunCommand)
    ? {
        label: t('rerunBtnLabel', { cmd: shortCmd }),
        onClick: () => executeProjectRun(lastRunCommand),
      }
    : null;
  const deletedList = data.deleted || [];
  if (deletedList.length) {
    selectedFiles = selectedFiles.filter(f => !deletedList.some(d => f === d || f.startsWith(d + '/')));
  }
  const existingBeforeSet = new Set(allFiles.map(normalizePatchFilePath));
  const newlyCreatedFiles = (data.written || [])
    .map(normalizePatchFilePath)
    .filter(f => f && !existingBeforeSet.has(f));
  if (newlyCreatedFiles.length) {
    for (const f of newlyCreatedFiles) {
      if (!selectedFiles.includes(f)) {
        selectedFiles.push(f);
      }
      const segs = f.split('/');
      for (let i = 1; i < segs.length; i++) {
        collapsedDirs.delete(segs.slice(0, i).join('/'));
      }
    }
    activeTabFile = newlyCreatedFiles[newlyCreatedFiles.length - 1];
  }
  const summaryParts = [];
  if ((data.written || []).length) summaryParts.push(t('summaryWritten', { count: data.written.length }));
  if (deletedList.length) summaryParts.push(t('summaryDeleted', { count: deletedList.length }));
  const changedFiles = [...(data.written || []), ...deletedList];
  const updatedProjectLang = (data.written || []).some(f => normalizePatchFilePath(f) === '.sidecoder-lang.json');
  let doneMsg = t('applyDoneToast', { summary: summaryParts.join(', ') || t('summaryNoChange'), backup: data.backup_dir });
  const cleanPatchSummary = (summaryToUse || '').trim();
  if (cleanPatchSummary) {
    const nlIdx = doneMsg.indexOf('\n');
    if (nlIdx >= 0) {
      doneMsg = doneMsg.slice(0, nlIdx) + '\n💡 ' + cleanPatchSummary + doneMsg.slice(nlIdx);
    } else {
      doneMsg += '\n💡 ' + cleanPatchSummary;
    }
  }
  showToast(doneMsg, 'success', runAction);
  if (!isOverride) {
    closeModal('diff-modal');
  }
  if (!willAutoTest && ((data.written || []).length || deletedList.length)) {
    const isEn = typeof getLang === 'function' && getLang() === 'en';
    let receipt = '';
    if (deletedList.length && !(data.written || []).length) {
      const tr = t('clipReceiptDeleted', { files: deletedList.join(', ') });
      receipt = tr === 'clipReceiptDeleted'
        ? (isEn ? `Deleted ${deletedList.join(', ')}. Please continue.` : `已删除 ${deletedList.join(', ')}，请继续。`)
        : tr;
    } else {
      const tr = t('clipReceiptApplied');
      receipt = tr === 'clipReceiptApplied'
        ? (isEn ? 'Patch applied. Please continue.' : '补丁已应用，请继续。')
        : tr;
    }
    writeClipboardReceipt(receipt, { expectedHash: clipHashToUse });
  }
  if (updatedProjectLang) {
    if (getUnsavedFiles().length > 0) {
      showToast(
        getLang() === 'zh'
          ? '项目语言包已更新，检测到未保存的编辑草稿，请保存当前编辑后刷新页面以生效。'
          : 'Language pack updated. Please save your unsaved edits and reload the page to apply.',
        'warn'
      );
    } else {
      showToast(
        getLang() === 'zh'
          ? '项目语言包已更新，正在自动刷新页面以生效…'
          : 'Language pack updated. Reloading page to apply…',
        'info'
      );
      setTimeout(() => {
        if (getUnsavedFiles().length > 0) {
          showToast(
            getLang() === 'zh'
              ? '项目语言包已更新，检测到未保存的编辑草稿，请保存当前编辑后刷新页面以生效。'
              : 'Language pack updated. Please save your unsaved edits and reload the page to apply.',
            'warn'
          );
          return;
        }
        location.reload();
      }, 900);
      return;
    }
  }
  await refreshFiles();
  triggerAutoRestartIfEnabled();
  triggerAutoTestIfEnabled(changedFiles, clipHashToUse);
}

function escapeHtml(str) {
  return String(str).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
}

const PY_KEYWORDS = new Set([
  'False','None','True','and','as','assert','async','await','break','class',
  'continue','def','del','elif','else','except','finally','for','from',
  'global','if','import','in','is','lambda','nonlocal','not','or','pass',
  'raise','return','try','while','with','yield'
]);
const PY_BUILTINS = new Set([
  'print','len','range','int','str','float','list','dict','set','tuple',
  'bool','open','enumerate','zip','map','filter','sorted','isinstance',
  'Exception','ValueError','FileNotFoundError','OSError','SystemExit','self'
]);

function highlightPython(code) {
  const tokenRe = /([rRbBuUfF]{0,2}(?:"""[\s\S]*?"""|'''[\s\S]*?'''|"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'))|(#[^\n]*)|(@[A-Za-z_]\w*)|(\b\d+(?:\.\d+)?\b)|(\b[A-Za-z_]\w*\b)|([<>&])/g;
  return code.replace(tokenRe, (m, str, com, dec, num, ident, htmlChar) => {
    if (str) return `<span class="tok-str">${escapeHtml(str)}</span>`;
    if (com) return `<span class="tok-com">${escapeHtml(com)}</span>`;
    if (dec) return `<span class="tok-dec">${escapeHtml(dec)}</span>`;
    if (num) return `<span class="tok-num">${num}</span>`;
    if (ident) {
      if (PY_KEYWORDS.has(ident)) return `<span class="tok-kw">${ident}</span>`;
      if (PY_BUILTINS.has(ident)) return `<span class="tok-bi">${ident}</span>`;
      return ident;
    }
    if (htmlChar) return escapeHtml(htmlChar);
    return m;
  });
}

const JS_KEYWORDS = new Set([
  'async','await','break','case','catch','class','const','continue','debugger',
  'default','delete','do','else','export','extends','false','finally','for',
  'from','function','if','import','in','instanceof','let','new','null','of',
  'return','static','super','switch','this','throw','true','try','typeof',
  'undefined','var','void','while','with','yield'
]);
const JS_BUILTINS = new Set([
  'Array','Boolean','Date','Error','JSON','Map','Math','Number','Object',
  'Promise','RegExp','Set','String','console','document','fetch','window',
  'alert','confirm','prompt','setTimeout','setInterval','encodeURIComponent'
]);

function highlightJS(code) {
  const tokenRe = /(`(?:\\.|[^`\\])*`|"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*')|(\/\/[^\n]*|\/\*[\s\S]*?\*\/)|(\b\d+(?:\.\d+)?\b)|(\b[A-Za-z_$][\w$]*\b)|([<>&])/g;
  return code.replace(tokenRe, (m, str, com, num, ident, htmlChar) => {
    if (str) return `<span class="tok-str">${escapeHtml(str)}</span>`;
    if (com) return `<span class="tok-com">${escapeHtml(com)}</span>`;
    if (num) return `<span class="tok-num">${num}</span>`;
    if (ident) {
      if (JS_KEYWORDS.has(ident)) return `<span class="tok-kw">${ident}</span>`;
      if (JS_BUILTINS.has(ident)) return `<span class="tok-bi">${ident}</span>`;
      return ident;
    }
    if (htmlChar) return escapeHtml(htmlChar);
    return m;
  });
}

function highlightJSON(code) {
  const tokenRe = /("(?:\\.|[^"\\\n])*")(\s*:)|("(?:\\.|[^"\\\n])*")|(\b(?:true|false|null)\b)|(-?\b\d+(?:\.\d+)?(?:[eE][+-]?\d+)?\b)|([<>&])/g;
  return code.replace(tokenRe, (m, key, colon, str, kw, num, htmlChar) => {
    if (key) return `<span class="tok-attr">${escapeHtml(key)}</span>${colon}`;
    if (str) return `<span class="tok-str">${escapeHtml(str)}</span>`;
    if (kw) return `<span class="tok-tag">${kw}</span>`;
    if (num) return `<span class="tok-num">${num}</span>`;
    if (htmlChar) return escapeHtml(htmlChar);
    return m;
  });
}

function highlightCSS(code) {
  const tokenRe = /(\/\*[\s\S]*?\*\/)|("(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*')|(@[A-Za-z-]+)|([A-Za-z-]+)(\s*:)|(#[0-9a-fA-F]{3,8}\b|\b\d+(?:\.\d+)?(?:px|em|rem|%|vh|vw|s|ms|deg)?\b)|([<>&])/g;
  return code.replace(tokenRe, (m, com, str, atRule, prop, colon, num, htmlChar) => {
    if (com) return `<span class="tok-com">${escapeHtml(com)}</span>`;
    if (str) return `<span class="tok-str">${escapeHtml(str)}</span>`;
    if (atRule) return `<span class="tok-kw">${escapeHtml(atRule)}</span>`;
    if (prop) return `<span class="tok-attr">${escapeHtml(prop)}</span>${colon}`;
    if (num) return `<span class="tok-num">${escapeHtml(num)}</span>`;
    if (htmlChar) return escapeHtml(htmlChar);
    return m;
  });
}

function highlightHTML(code) {
  const tokenRe = /(<!--[\s\S]*?-->)|(<!DOCTYPE[^>]*>)|(<\/?[A-Za-z][A-Za-z0-9-]*(?:\s+[^>]*)?\/?>)|([<>&])/gi;
  return code.replace(tokenRe, (m, com, doctype, tag, htmlChar) => {
    if (com) return `<span class="tok-com">${escapeHtml(com)}</span>`;
    if (doctype) return `<span class="tok-dec">${escapeHtml(doctype)}</span>`;
    if (tag) {
      return tag.replace(
        /(<\/?)([A-Za-z][A-Za-z0-9-]*)|(\s+)([A-Za-z_:][\w:.-]*)(=?)("(?:\\.|[^"])*"|'(?:\\.|[^'])*')?|(\/?>)/g,
        (tm, open, name, sp, attr, eq, val, close) => {
          if (open) return `${escapeHtml(open)}<span class="tok-tag">${escapeHtml(name)}</span>`;
          if (attr) {
            const valHtml = val ? `<span class="tok-str">${escapeHtml(val)}</span>` : '';
            return `${sp}<span class="tok-attr">${escapeHtml(attr)}</span>${eq || ''}${valHtml}`;
          }
          if (close) return escapeHtml(close);
          return escapeHtml(tm);
        }
      );
    }
    if (htmlChar) return escapeHtml(htmlChar);
    return m;
  });
}

function highlightCode(filename, code) {
  const lower = filename.toLowerCase();
  if (lower.endsWith('.py')) return highlightPython(code);
  if (lower.endsWith('.js') || lower.endsWith('.ts') || lower.endsWith('.mjs') || lower.endsWith('.cjs')) return highlightJS(code);
  if (lower.endsWith('.json')) return highlightJSON(code);
  if (lower.endsWith('.css')) return highlightCSS(code);
  if (lower.endsWith('.html') || lower.endsWith('.htm')) return highlightHTML(code);
  return escapeHtml(code);
}

async function stopServer() {
  if (!confirm(t('stopConfirm', { project: metaInfo.project }))) return;
  try {
    await fetch('/api/shutdown', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{}'
    });
  } catch (e) {
    // 服务退出瞬间中断连接属正常现象
  }
  document.body.innerHTML = `
    <div style="display:flex; flex-direction:column; align-items:center; justify-content:center; height:100vh; gap:12px; color:#cccccc;">
      <h2 style="margin:0; color:#f48771;">${escapeHtml(t('stoppedTitle'))}</h2>
      <div class="muted">${escapeHtml(t('stoppedDesc', { project: metaInfo.project }))}</div>
    </div>
  `;
}

function showToast(message, type = 'info', action = null, extra = null) {
  const timeStr = new Date().toLocaleTimeString('zh-CN', { hour12: false });
  messageHistory.unshift({
    time: timeStr,
    type,
    message,
    rerunCmd: (extra && extra.rerunCmd) ? extra.rerunCmd : '',
  });
  if (messageHistory.length > 50) messageHistory.pop();
  updateMsgBadge();

  const container = document.getElementById('toast-container');
  if (!container) return;

  const toast = document.createElement('div');
  toast.className = `toast ${type}`;

  const contentWrap = document.createElement('div');
  contentWrap.style.cssText = 'display:flex; flex-direction:column; gap:6px; flex:1; min-width:0;';

  const textSpan = document.createElement('span');
  textSpan.style.wordBreak = 'break-word';
  textSpan.textContent = message;
  contentWrap.appendChild(textSpan);

  if (action && action.label && typeof action.onClick === 'function') {
    const actBtn = document.createElement('button');
    actBtn.className = 'secondary';
    actBtn.style.cssText = 'padding:2px 8px; font-size:12px; align-self:flex-start; max-width:100%; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;';
    actBtn.textContent = action.label;
    actBtn.onclick = () => {
      toast.remove();
      action.onClick();
    };
    contentWrap.appendChild(actBtn);
  }

  toast.appendChild(contentWrap);

  const closeBtn = document.createElement('button');
  closeBtn.className = 'toast-close';
  closeBtn.textContent = '×';
  closeBtn.onclick = () => toast.remove();

  toast.appendChild(closeBtn);
  container.appendChild(toast);

  const duration = action ? 8000 : (type === 'error' ? 6000 : 3500);
  let timer = setTimeout(() => toast.remove(), duration);
  toast.addEventListener('mouseenter', () => clearTimeout(timer));
  toast.addEventListener('mouseleave', () => {
    timer = setTimeout(() => toast.remove(), 2000);
  });
}

const MSG_BELL_SVG = '<svg class="ui-ico" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.73 21a2 2 0 0 1-3.46 0"/></svg>';

function updateMsgBadge() {
  const btn = document.getElementById('msg-btn');
  if (!btn) return;
  btn.innerHTML = messageHistory.length ? `${MSG_BELL_SVG}<span>${messageHistory.length}</span>` : MSG_BELL_SVG;
}

let activeMsgTab = 'session';
let recentChangesEpoch = 0;

async function syncRecentChangesForModal() {
  const epoch = ++recentChangesEpoch;
  try {
    const res = await fetch('/api/recent-changes');
    const data = await res.json().catch(() => ({}));
    if (epoch !== recentChangesEpoch) return;
    if (!res.ok || data.error) return;
    if (Array.isArray(data.items)) {
      metaInfo.recent_changes = data.items;
      renderRecentChangesBox();
      if (document.getElementById('msg-modal')?.classList.contains('open')) {
        renderMsgModal();
      }
    }
  } catch (e) {}
}

function renderMsgModal() {
  const list = document.getElementById('msg-list');
  if (!list) return;
  const recentItems = Array.isArray(metaInfo.recent_changes) ? metaInfo.recent_changes : [];
  const isRecent = activeMsgTab === 'recent';

  const tabSession = document.getElementById('msg-tab-session');
  const tabRecent = document.getElementById('msg-tab-recent');
  if (tabSession) {
    tabSession.classList.toggle('active', !isRecent);
    tabSession.textContent = t('msgTabSession') + (messageHistory.length ? ` (${messageHistory.length})` : '');
  }
  if (tabRecent) {
    tabRecent.classList.toggle('active', isRecent);
    tabRecent.textContent = t('msgTabRecent') + (recentItems.length ? ` (${recentItems.length})` : '');
  }

  const copyBtn = document.getElementById('msg-copy-recent-btn');
  if (copyBtn) {
    copyBtn.style.display = (isRecent && recentItems.length > 0) ? '' : 'none';
  }
  const clearBtn = document.getElementById('msg-clear-btn');
  if (clearBtn) {
    clearBtn.disabled = isRecent ? (isReadOnly() || recentItems.length === 0) : (messageHistory.length === 0);
  }

  if (isRecent) {
    if (!recentItems.length) {
      list.innerHTML = `<div class="muted" style="padding:12px 0;">${escapeHtml(t('recentEmpty'))}</div>`;
      return;
    }
    list.innerHTML = [...recentItems].reverse().map(it => {
      const files = Array.isArray(it.files) ? it.files : [];
      const note = (it.summary || '').trim() || (it.source === 'inline' ? 'inline edit' : (it.source || 'patch'));
      const dotType = it.source === 'undo' ? 'warn' : 'success';
      const fileTags = files.map(f =>
        `<span style="display:inline-block; font-family:Consolas,monospace; font-size:11px; line-height:1.4; padding:1px 6px; border-radius:4px; background:rgba(255,255,255,0.06); border:1px solid rgba(255,255,255,0.08); opacity:0.85;">${escapeHtml(f)}</span>`
      ).join('');
      return `<div class="msg-item" style="white-space:normal; align-items:flex-start; gap:12px; padding:10px 0;">`
        + `<div class="msg-meta" style="flex-shrink:0; padding-top:2px;"><span class="msg-dot ${dotType}"></span><span>${escapeHtml(it.time || '')}</span></div>`
        + `<div style="flex:1; min-width:0; display:flex; flex-direction:column; gap:5px;">`
        + `<div style="font-size:13px; line-height:1.45; word-break:break-word;">💡 ${escapeHtml(note)}</div>`
        + (fileTags ? `<div style="display:flex; flex-wrap:wrap; gap:4px;">${fileTags}</div>` : '')
        + `</div></div>`;
    }).join('');
    return;
  }

  if (!messageHistory.length) {
    list.innerHTML = `<div class="muted" style="padding:12px 0;">${escapeHtml(t('msgEmpty'))}</div>`;
  } else {
    list.innerHTML = messageHistory.map((m, idx) => {
      const shortCmd = m.rerunCmd
        ? (m.rerunCmd.length > 28 ? m.rerunCmd.slice(0, 28) + '…' : m.rerunCmd)
        : '';
      const rerunBtn = m.rerunCmd
        ? `<button class="secondary msg-rerun-btn" data-idx="${idx}" style="margin-left:auto; padding:1px 8px; font-size:12px;">${escapeHtml(t('rerunBtnLabel', { cmd: shortCmd }))}</button>`
        : '';
      return `
      <div class="msg-item">
        <div class="msg-meta"><span class="msg-dot ${m.type}"></span><span>${escapeHtml(m.time)}</span>${rerunBtn}</div>
        <div>${escapeHtml(m.message)}</div>
      </div>`;
    }).join('');
    list.querySelectorAll('.msg-rerun-btn').forEach(btn => {
      btn.onclick = () => {
        const item = messageHistory[Number(btn.dataset.idx)];
        if (!item || !item.rerunCmd) return;
        closeModal('msg-modal');
        executeProjectRun(item.rerunCmd);
      };
    });
  }
}

function switchMsgTab(tab) {
  activeMsgTab = tab === 'recent' ? 'recent' : 'session';
  renderMsgModal();
  if (activeMsgTab === 'recent') {
    syncRecentChangesForModal();
  }
}

function openMsgModal(tab = '') {
  if (tab === 'session' || tab === 'recent') {
    activeMsgTab = tab;
  }
  renderMsgModal();
  document.getElementById('msg-modal').classList.add('open');
  syncRecentChangesForModal();
}

async function clearActiveMsgTab() {
  if (activeMsgTab === 'recent') {
    await clearRecentChangesAction();
    return;
  }
  clearMessages();
}

function clearMessages() {
  messageHistory = [];
  updateMsgBadge();
  renderMsgModal();
}

async function openGitModal() {
  if (isReadOnly()) { showToast(t('readonlyBlockedToast'), 'warn'); return; }
  const modal = document.getElementById('git-modal');
  const metaEl = document.getElementById('git-meta');
  const boxEl = document.getElementById('git-status-box');
  const inputEl = document.getElementById('git-msg-input');
  const commitBtn = document.getElementById('git-commit-btn');
  const pushBtn = document.getElementById('git-push-btn');

  metaEl.textContent = t('gitLoading');
  boxEl.textContent = '';
  inputEl.value = '';
  inputEl.disabled = true;
  commitBtn.disabled = true;
  pushBtn.disabled = true;
  modal.classList.add('open');

  try {
    const res = await fetch('/api/git/status');
    const data = await res.json();
    if (data.error) {
      metaEl.textContent = t('readFail', { err: data.error });
      return;
    }
    if (!data.is_repo) {
      metaEl.textContent = data.message || t('gitNotRepo');
      boxEl.textContent = t('gitNotRepoHint');
      return;
    }

    window.__LAST_GIT_REMOTE_URL__ = data.remote_url || '';
    window.__LAST_GIT_IDENTITY__ = {
      name: data.user_name || '',
      email: data.user_email || '',
    };
    const remoteTag = data.has_remote
      ? `<span class="muted">${escapeHtml(t('gitRemoteLabel', { remotes: data.remotes.join(', ') }))}</span>`
      : `<span class="muted">${escapeHtml(t('gitNoRemote'))}</span>`;
    const remoteBtnLabel = data.has_remote ? t('gitBtnEditRemote') : t('gitBtnBindRemote');
    const detailParts = [];
    if (data.remote_url) detailParts.push('<span style="display:inline-flex; align-items:center; gap:4px;">' + TREE_ICONS.link + '<span>' + escapeHtml(data.remote_url) + '</span></span>');
    const author = [data.user_name, data.user_email ? '<' + data.user_email + '>' : ''].filter(Boolean).join(' ');
    const authorDisplay = author || t('gitIdentityUnset');
    detailParts.push(
      '<span class="git-identity-wrap">' +
      TREE_ICONS.user +
      '<span id="git-identity-text">' + escapeHtml(authorDisplay) + '</span>' +
      '<button type="button" class="git-identity-edit-btn" onclick="configureGitIdentity()" title="' + escapeHtml(t('gitIdentityEditTip')) + '" aria-label="' + escapeHtml(t('gitIdentityEditTip')) + '">' + TREE_ICONS.edit + '</button>' +
      '</span>'
    );
    const detailRow =
      '<div class="muted" style="width:100%; font-family:Consolas,monospace; font-size:12px; word-break:break-all; margin-top:2px; display:flex; align-items:center; gap:10px; flex-wrap:wrap;">' +
      detailParts.join('') +
      '</div>' +
      '<div id="git-identity-editor-slot" style="width:100%;"></div>';
    metaEl.innerHTML =
      '<span class="git-branch">⎇ ' + escapeHtml(data.branch) + '</span>' +
      remoteTag +
      '<button class="secondary" style="padding:2px 8px; font-size:12px; margin-left:auto; display:inline-flex; align-items:center; gap:4px;" onclick="configureGitRemote()">' + TREE_ICONS.link + '<span>' + escapeHtml(remoteBtnLabel) + '</span></button>' +
      detailRow;

    const guardBars = [];
    if (!data.user_name || !data.user_email) {
      guardBars.push(
        `<div class="git-guard-bar" data-git-guard="identity">` +
        `<span>${escapeHtml(t('gitGuardNoIdentity'))}</span>` +
        `<button class="secondary" onclick="configureGitIdentity()">${escapeHtml(t('gitGuardSetIdentityBtn'))}</button>` +
        `</div>`
      );
    }
    const missingRules = data.missing_gitignore || [];
    if (!data.has_gitignore || missingRules.length > 0) {
      const msg = !data.has_gitignore
        ? t('gitGuardNoGitignore')
        : t('gitGuardMissingIgnore', { rules: missingRules.join(', ') });
      const btnText = !data.has_gitignore ? t('gitGuardCreateIgnoreBtn') : t('gitGuardFixIgnoreBtn');
      guardBars.push(
        `<div class="git-guard-bar">` +
        `<span>${escapeHtml(msg)}</span>` +
        `<button class="secondary" onclick="fixGitIgnore()">${escapeHtml(btnText)}</button>` +
        `</div>`
      );
    }

    const items = data.items || [];
    const flaggedCount = items.filter(it => it.is_sensitive || it.is_large).length;
    if (flaggedCount > 0) {
      guardBars.push(
        `<div class="git-guard-bar warn">` +
        `<span>${escapeHtml(t('gitGuardRiskFiles', { count: flaggedCount }))}</span>` +
        `</div>`
      );
    }

    const guardHtml = guardBars.join('');
    if (items.length) {
      const rowsHtml = items.map(it => {
        const displayPath = it.old_path ? `${it.old_path} → ${it.path}` : it.path;
        const isRisk = Boolean(it.is_sensitive || it.is_large);
        const badges = [];
        if (it.is_sensitive) {
          badges.push(`<span class="git-badge-danger">${escapeHtml(t('gitTagSensitive'))}</span>`);
        }
        if (it.is_large) {
          badges.push(`<span class="git-badge-warn">${escapeHtml(t('gitTagLarge', { size: it.size_label || '>10MB' }))}</span>`);
        }
        return `
        <label class="git-file-row">
          <input type="checkbox" class="git-file-cb" value="${escapeHtml(it.path)}" data-old-path="${escapeHtml(it.old_path || '')}" ${isRisk ? '' : 'checked'} />
          <span style="color:#58a6ff; min-width:22px; font-weight:600;">${escapeHtml(it.status)}</span>
          <span style="flex:1; min-width:0;">${escapeHtml(displayPath)}</span>
          ${badges.join('')}
        </label>
      `;
      }).join('');
      boxEl.innerHTML = guardHtml + rowsHtml;
      inputEl.disabled = false;
      commitBtn.disabled = false;
      pushBtn.disabled = !data.has_remote;
      inputEl.focus();
    } else {
      boxEl.innerHTML = guardHtml + `<div class="muted">${escapeHtml(t('gitCleanTree'))}</div>`;
      inputEl.disabled = true;
      commitBtn.disabled = true;
      pushBtn.disabled = !data.has_remote;
    }
  } catch (e) {
    metaEl.textContent = t('reqErr', { err: e.message });
  }
}

async function fixGitIgnore() {
  try {
    const res = await fetch('/api/git/gitignore', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{}',
    });
    const data = await res.json();
    if (data.error) {
      showToast(t('gitErrToast', { err: data.error }), 'error');
      return;
    }
    showToast(data.created ? t('gitIgnoreCreated') : t('gitIgnoreUpdated'), 'success');
    await refreshFiles();
    await openGitModal();
  } catch (e) {
    showToast(t('gitErrToast', { err: e.message }), 'error');
  }
}

function closeGitIdentityEditor() {
  const slot = document.getElementById('git-identity-editor-slot');
  if (slot) slot.innerHTML = '';
}

function configureGitIdentity() {
  const slot = document.getElementById('git-identity-editor-slot');
  if (!slot) return;
  if (slot.querySelector('.git-identity-editor')) {
    const existingName = document.getElementById('git-identity-name-input');
    if (existingName) {
      existingName.focus();
      existingName.select();
    }
    return;
  }
  const cur = window.__LAST_GIT_IDENTITY__ || { name: '', email: '' };
  slot.innerHTML =
    '<div class="git-identity-editor">' +
      '<div class="git-identity-fields">' +
        '<input id="git-identity-name-input" class="git-input" type="text" placeholder="' + escapeHtml(t('gitIdentityNamePlaceholder')) + '" />' +
        '<input id="git-identity-email-input" class="git-input" type="email" placeholder="' + escapeHtml(t('gitIdentityEmailPlaceholder')) + '" />' +
      '</div>' +
      '<div class="git-identity-foot">' +
        '<span class="git-identity-hint">' + escapeHtml(t('gitIdentityLocalHint')) + '</span>' +
        '<div class="git-identity-actions">' +
          '<button type="button" class="secondary" onclick="closeGitIdentityEditor()">' + escapeHtml(t('btnCancel')) + '</button>' +
          '<button type="button" id="git-identity-save-btn" onclick="saveGitIdentityInline()">' + escapeHtml(t('gitIdentitySaveBtn')) + '</button>' +
        '</div>' +
      '</div>' +
    '</div>';

  const nameInput = document.getElementById('git-identity-name-input');
  const emailInput = document.getElementById('git-identity-email-input');
  if (nameInput) nameInput.value = cur.name || '';
  if (emailInput) emailInput.value = cur.email || '';

  const onKeydown = (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      e.stopPropagation();
      saveGitIdentityInline();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      closeGitIdentityEditor();
    }
  };
  if (nameInput) {
    nameInput.addEventListener('keydown', onKeydown);
    nameInput.focus();
    nameInput.select();
  }
  if (emailInput) {
    emailInput.addEventListener('keydown', onKeydown);
  }
}

async function saveGitIdentityInline() {
  const nameInput = document.getElementById('git-identity-name-input');
  const emailInput = document.getElementById('git-identity-email-input');
  const saveBtn = document.getElementById('git-identity-save-btn');
  if (!nameInput || !emailInput) return;

  const name = nameInput.value.trim();
  const email = emailInput.value.trim();
  if (!name || !email) {
    showToast(t('gitIdentityRequired'), 'warn');
    if (!name) nameInput.focus();
    else emailInput.focus();
    return;
  }

  const origText = saveBtn ? saveBtn.textContent : '';
  if (saveBtn) {
    saveBtn.disabled = true;
    saveBtn.textContent = t('gitIdentitySaving');
  }
  nameInput.disabled = true;
  emailInput.disabled = true;

  try {
    const res = await fetch('/api/git/identity', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name, email }),
    });
    const data = await res.json();
    if (data.error) {
      showToast(t('gitErrToast', { err: data.error }), 'error');
      return;
    }
    const nextName = data.user_name || name;
    const nextEmail = data.user_email || email;
    window.__LAST_GIT_IDENTITY__ = { name: nextName, email: nextEmail };

    const textEl = document.getElementById('git-identity-text');
    if (textEl) {
      textEl.textContent = `${nextName} <${nextEmail}>`;
    }
    const guardEl = document.querySelector('#git-status-box [data-git-guard="identity"]');
    if (guardEl) guardEl.remove();

    closeGitIdentityEditor();
    showToast(t('gitIdentitySaved', { name: nextName }), 'success');
  } catch (e) {
    showToast(t('gitErrToast', { err: e.message }), 'error');
  } finally {
    if (saveBtn && document.body.contains(saveBtn)) {
      saveBtn.disabled = false;
      saveBtn.textContent = origText;
    }
    if (document.body.contains(nameInput)) nameInput.disabled = false;
    if (document.body.contains(emailInput)) emailInput.disabled = false;
  }
}

async function configureGitRemote() {
  const input = prompt(t('gitRemotePrompt'), window.__LAST_GIT_REMOTE_URL__ || '');
  if (input === null) return;
  const url = input.trim();
  if (!url) return;
  try {
    const res = await fetch('/api/git/remote', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url, name: 'origin' }),
    });
    const data = await res.json();
    if (data.error) {
      showToast(t('gitErrToast', { err: data.error }), 'error');
      return;
    }
    showToast(t('gitRemoteSaved', { name: data.name || 'origin' }), 'success');
    await openGitModal();
  } catch (e) {
    showToast(t('gitErrToast', { err: e.message }), 'error');
  }
}

async function submitGitAction(shouldPush) {
  const inputEl = document.getElementById('git-msg-input');
  const commitBtn = document.getElementById('git-commit-btn');
  const pushBtn = document.getElementById('git-push-btn');
  const message = inputEl.value.trim();

  const checkedFiles = [];
  document.querySelectorAll('#git-status-box .git-file-cb:checked').forEach(cb => {
    if (cb.dataset.oldPath) checkedFiles.push(cb.dataset.oldPath);
    if (cb.value) checkedFiles.push(cb.value);
  });

  if (checkedFiles.length && !message) {
    showToast(t('gitMsgRequired'), 'warn');
    inputEl.focus();
    return;
  }
  if (!checkedFiles.length && !shouldPush) {
    showToast(t('gitFilesRequired'), 'warn');
    return;
  }

  commitBtn.disabled = true;
  pushBtn.disabled = true;
  const origText = shouldPush ? pushBtn.textContent : commitBtn.textContent;
  if (shouldPush) pushBtn.textContent = t('gitPushing');
  else commitBtn.textContent = t('gitCommitting');
  showLoading(shouldPush ? t('loadingGitPush') : t('loadingGitCommit'));

  try {
    const res = await fetch('/api/git/commit', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message, push: shouldPush, files: checkedFiles }),
    });
    const data = await res.json();
    if (data.error) {
      showToast(data.error, 'error');
      await openGitModal();
      return;
    }
    const actionLabel = data.pushed
      ? (data.committed ? t('gitActCommitPush') : t('gitActPushOnly'))
      : t('gitActCommitOnly');
    showToast(t('gitDoneToast', { action: actionLabel, branch: data.branch }), 'success');
    closeModal('git-modal');
    await refreshFiles();
  } catch (e) {
    showToast(t('gitErrToast', { err: e.message }), 'error');
  } finally {
    hideLoading();
    if (shouldPush) pushBtn.textContent = origText;
    else commitBtn.textContent = origText;
  }
}

async function tryHandleSelectCommand(rawText, options = {}) {
  const clipHash = (options && options.clipHash) || '';
  if (/^(?:===+\s*)?FILE:\s*.+/m.test(rawText)) return false;
  const lines = rawText.replace(/\r\n/g, '\n').split('\n');
  let mode = '';
  let startIdx = -1;
  let projWarn = '';

  for (let i = 0; i < lines.length; i++) {
    const trimmed = lines[i].trim();
    const projMatch = trimmed.match(/^PROJECT:\s*(.+)$/i);
    if (projMatch) {
      const targetProj = projMatch[1].trim();
      if (targetProj && metaInfo.project && targetProj !== metaInfo.project) {
        projWarn = t('selectProjMismatch', { target: targetProj, current: metaInfo.project });
      }
      continue;
    }
    const selMatch = trimmed.match(/^(SELECT_ADD|SELECT):(.*)$/i);
    if (selMatch) {
      mode = selMatch[1].toUpperCase();
      startIdx = i;
      break;
    }
  }
  if (!mode) return false;

  if (projWarn) {
    showToast(projWarn, 'error');
    return true;
  }

  const candidates = [];
  const firstTail = lines[startIdx].trim().replace(/^(SELECT_ADD|SELECT):/i, '').trim();
  if (firstTail && !firstTail.startsWith('（') && !firstTail.startsWith('(')) {
    firstTail.split(/[,，]/).forEach(seg => {
      const cleaned = seg.trim().replace(/^['"`]|['"`]$/g, '').replace(/\\/g, '/').replace(/^\.?\//, '');
      if (cleaned) candidates.push(cleaned);
    });
  }
  for (let i = startIdx + 1; i < lines.length; i++) {
    const trimmed = lines[i].trim();
    if (!trimmed) continue;
    if (trimmed.startsWith('```')) break;
    const cleaned = trimmed
      .replace(/^[-*•]\s+/, '')
      .replace(/^['"`]|['"`]$/g, '')
      .replace(/\\/g, '/')
      .replace(/^\.?\//, '');
    if (cleaned) candidates.push(cleaned);
  }

  const allSet = new Set(allFiles);
  const matched = [];
  const missing = [];
  for (const p of candidates) {
    if (allSet.has(p)) {
      if (!matched.includes(p)) matched.push(p);
    } else {
      missing.push(p);
    }
  }

  if (!matched.length) {
    showToast(
      t('selectNotFound', { missing: missing.length ? ': ' + missing.join(', ') : '' }),
      'warn'
    );
    return true;
  }

  if (!confirmDiscardUnsaved(t('actionAutoSelect'))) return true;

  if (mode === 'SELECT') {
    selectedFiles = [...matched];
    editingFiles.clear();
    editDrafts.clear();
  } else {
    for (const f of matched) {
      if (!selectedFiles.includes(f)) selectedFiles.push(f);
    }
  }

  // 自动展开所选文件所在的折叠目录
  for (const f of matched) {
    const parts = f.split('/');
    for (let i = 1; i < parts.length; i++) {
      collapsedDirs.delete(parts.slice(0, i).join('/'));
    }
  }

  setProtocolCollapsed(true);
  renderFileList();
  showLoading(t('loadingSelect'));
  try {
    await renderCodeView();
  } finally {
    hideLoading();
  }

  const msgs = [t('selectDone', { count: matched.length })];
  if (missing.length) msgs.push(t('selectMissing', { list: missing.join(', ') }));
  showToast(msgs.join('\n'), missing.length ? 'warn' : 'success');
  const isEn = typeof getLang === 'function' && getLang() === 'en';
  let receipt = '';
  if (missing.length) {
    const tr = t('clipReceiptSelectMissing', { count: matched.length, missing: missing.join(', ') });
    receipt = tr === 'clipReceiptSelectMissing'
      ? (isEn ? `Selected ${matched.length} file(s) (not found: ${missing.join(', ')}). Please continue.` : `已勾选 ${matched.length} 个文件（未找到：${missing.join(', ')}），请继续。`)
      : tr;
  } else {
    const tr = t('clipReceiptSelect', { count: matched.length });
    receipt = tr === 'clipReceiptSelect'
      ? (isEn ? `Selected ${matched.length} file(s). Please continue.` : `已勾选 ${matched.length} 个文件，请继续。`)
      : tr;
  }
  writeClipboardReceipt(receipt, { expectedHash: clipHash });
  return true;
}

async function previewFromClipboard() {
  try {
    const text = await navigator.clipboard.readText();
    if (!text || !text.trim()) {
      showToast(t('clipboardEmpty'), 'warn');
      return;
    }
    if (await tryHandleSelectCommand(text)) return;
    await previewPatchText(text);
  } catch (e) {
    openPasteModal();
  }
}

document.addEventListener('paste', (e) => {
  const active = document.activeElement;
  if (active && (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA' || active.isContentEditable)) {
    return;
  }
  const blockingModalIds = ['paste-modal', 'diff-modal', 'delete-confirm-modal'];
  if (blockingModalIds.some(id => document.getElementById(id)?.classList.contains('open'))) {
    return;
  }
  const text = (e.clipboardData || window.clipboardData)?.getData('text') || '';
  if (!/^(?:(?:===+\s*)?FILE|SELECT|SELECT_ADD):/m.test(text)) {
    return;
  }
  e.preventDefault();
  hideClipFloat(true);
  tryHandleSelectCommand(text).then(handled => {
    if (!handled) previewPatchText(text);
  });
});

function getSnapStorageKey() {
  return `code_desk_snaps::${metaInfo.project || 'default'}`;
}

function loadSnapshots() {
  try {
    const raw = localStorage.getItem(getSnapStorageKey());
    const data = raw ? JSON.parse(raw) : {};
    return data && typeof data === 'object' ? data : {};
  } catch (e) {
    return {};
  }
}

function saveSnapshots(snaps) {
  localStorage.setItem(getSnapStorageKey(), JSON.stringify(snaps));
}

function renderSnapshotsList() {
  const snaps = loadSnapshots();
  const names = Object.keys(snaps).sort((a, b) => a.localeCompare(b));
  if (!names.length) {
    return `<div class="muted" style="padding:8px 10px;">${t('snapsEmptyHtml')}</div>`;
  }
  return names.map(name => {
    const files = Array.isArray(snaps[name]) ? snaps[name] : [];
    return `
      <div class="cmd-proj">
        <div class="cmd-proj-top" style="justify-content:space-between;">
          <div>
            <span class="cmd-key">${escapeHtml(name)}</span>
            <span class="muted" style="margin-left:6px;">${escapeHtml(t('snapsFileCount', { count: files.length }))}</span>
          </div>
          <div style="display:flex; gap:6px;">
            <button class="secondary" style="padding:2px 8px; font-size:12px;" onclick="loadSnapshotByName('${escapeHtml(name).replace(/'/g, "\\'")}')">${escapeHtml(t('btnLoad'))}</button>
            <button class="secondary" style="padding:2px 8px; font-size:12px;" onclick="deleteSnapshotByName('${escapeHtml(name).replace(/'/g, "\\'")}')">${escapeHtml(t('btnDelete'))}</button>
          </div>
        </div>
        <div class="muted">${escapeHtml(files.join(', '))}</div>
      </div>
    `;
  }).join('');
}

async function loadSnapshotByName(name) {
  const snaps = loadSnapshots();
  const files = snaps[name];
  if (!Array.isArray(files)) {
    showToast(t('snapNotFound', { name }), 'warn');
    return;
  }
  if (!confirmDiscardUnsaved(t('snapDiscardAction', { name }))) return;
  const allSet = new Set(allFiles);
  const valid = files.filter(f => allSet.has(f));
  selectedFiles = [...valid];
  editingFiles.clear();
  editDrafts.clear();
  for (const f of valid) {
    const segs = f.split('/');
    for (let i = 1; i < segs.length; i++) {
      collapsedDirs.delete(segs.slice(0, i).join('/'));
    }
  }
  renderFileList();
  await renderCodeView();
  closeModal('cmd-modal');
  showToast(t('snapLoaded', { name, count: valid.length }), 'success');
}

function deleteSnapshotByName(name) {
  const snaps = loadSnapshots();
  if (!(name in snaps)) return;
  delete snaps[name];
  saveSnapshots(snaps);
  const out = document.getElementById('cmd-output');
  if (out) out.innerHTML = renderSnapshotsList();
  showToast(t('snapDeleted', { name }), 'info');
}

async function removeProjectFromList(name) {
  if (!confirm(t('projRemoveConfirm', { name }))) {
    return;
  }
  try {
    const res = await fetch('/api/projects/remove', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name }),
    });
    const data = await res.json();
    if (data.error) {
      showToast(t('projRemoveFail', { err: data.error }), 'error');
      return;
    }
    showToast(t('projRemoved', { name }), 'info');
    await runCmdPalette('/list');
  } catch (e) {
    showToast(t('projRemoveReqErr', { err: e.message }), 'error');
  }
}

async function restoreTrashById(id, pathName) {
  try {
    const res = await fetch('/api/trash/restore', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id }),
    });
    const data = await res.json();
    if (data.error) {
      showToast(t('trashRestoreFail', { err: data.error }), 'error');
      return;
    }
    showToast(t('trashRestored', { path: data.restored || pathName }), 'success');
    await refreshFiles();
    await runCmdPalette('/trash');
  } catch (e) {
    showToast(t('trashRestoreReqErr', { err: e.message }), 'error');
  }
}

async function emptyTrashAction(id = '') {
  const msg = id ? t('trashEmptyOneConfirm') : t('trashEmptyAllConfirm');
  if (!confirm(msg)) return;
  try {
    const res = await fetch('/api/trash/empty', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(id ? { id } : {}),
    });
    const data = await res.json();
    if (data.error) {
      showToast(t('opFail', { err: data.error }), 'error');
      return;
    }
    showToast(id ? t('trashDeletedOne') : t('trashEmptied', { count: data.removed }), 'info');
    await runCmdPalette('/trash');
  } catch (e) {
    showToast(t('reqErr', { err: e.message }), 'error');
  }
}

function setRunCardCollapsed(collapsed) {
  const card = document.getElementById('run-card');
  const btn = document.getElementById('run-toggle-btn');
  if (!card) return;
  card.classList.toggle('collapsed', Boolean(collapsed));
  if (btn) {
    const isEn = typeof getLang === 'function' && getLang() === 'en';
    btn.textContent = collapsed ? (isEn ? 'Expand' : '展开') : (isEn ? 'Collapse' : '收起');
  }
}

function toggleRunCardBody() {
  const card = document.getElementById('run-card');
  if (!card) return;
  setRunCardCollapsed(!card.classList.contains('collapsed'));
}

function showRunCard({ state, badge, title, meta, output, showAiActions = false, showCopyAi = null, collapsed = false }) {
  const card = document.getElementById('run-card');
  const badgeEl = document.getElementById('run-badge');
  const titleEl = document.getElementById('run-title');
  const metaEl = document.getElementById('run-meta');
  const bodyEl = document.getElementById('run-body');
  if (!card) return;
  card.className = 'run-card' + (state ? ' ' + state : '');
  badgeEl.textContent = badge;
  titleEl.textContent = title;
  metaEl.textContent = meta || '';
  bodyEl.textContent = output || '';
  const copyAiBtn = document.getElementById('run-copy-ai-btn');
  const shouldShowCopyAi = showCopyAi !== null ? showCopyAi : showAiActions;
  if (copyAiBtn) copyAiBtn.style.display = shouldShowCopyAi ? 'inline-block' : 'none';
  const undoBtn = document.getElementById('run-undo-btn');
  if (undoBtn) undoBtn.style.display = (showAiActions && state === 'fail') ? 'inline-block' : 'none';
  setRunCardCollapsed(collapsed);
  card.style.display = 'block';
}

function closeRunCard() {
  const card = document.getElementById('run-card');
  if (!card) return;
  card.style.display = 'none';
  card.className = 'run-card';
  ['run-badge', 'run-title', 'run-meta', 'run-body'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.textContent = '';
  });
}

async function copyRunOutput() {
  const bodyEl = document.getElementById('run-body');
  if (!bodyEl) return;
  try {
    await navigator.clipboard.writeText(bodyEl.textContent);
    showToast(t('runCopied'), 'success');
  } catch (e) {
    showToast(t('copyFailManual'), 'error');
  }
}

async function executeProjectRun(cmd) {
  if (isReadOnly()) { showToast(t('readonlyBlockedToast'), 'warn'); return; }
  lastRunCommand = cmd;
  lastRunAction = { type: 'run', value: cmd };
  showRunCard({
    state: '',
    badge: 'RUN',
    title: cmd,
    meta: t('runMetaRunning'),
    output: t('runOutRunning'),
  });
  try {
    const res = await fetch('/api/run', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ command: cmd }),
    });
    const data = await res.json();
    if (data.error) {
      showRunCard({ state: 'fail', badge: 'ERR', title: cmd, meta: t('runMetaFail'), output: data.error });
      return;
    }
    const sec = (data.duration_ms / 1000).toFixed(2) + 's';
    const truncTag = data.truncated ? t('tagTruncated') : '';
    showRunCard({
      state: data.ok ? 'ok' : 'fail',
      badge: data.ok ? 'PASS' : `EXIT ${data.returncode}`,
      title: data.command,
      meta: t('runMetaDone', { sec, truncTag }),
      output: data.output,
      collapsed: Boolean(data.ok),
    });
    await refreshFiles();
  } catch (e) {
    showRunCard({ state: 'fail', badge: 'ERR', title: cmd, meta: t('runMetaReqErr'), output: e.message });
  }
}

async function executeLogTail(pathStr, lines = 100) {
  lastRunAction = { type: 'log', value: pathStr, lines };
  showRunCard({
    state: '',
    badge: 'LOG',
    title: pathStr,
    meta: t('logMetaReading'),
    output: t('logOutReading'),
  });
  try {
    const res = await fetch('/api/log', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ path: pathStr, lines }),
    });
    const data = await res.json();
    if (data.error) {
      showRunCard({ state: 'fail', badge: 'ERR', title: pathStr, meta: t('logMetaFail'), output: data.error });
      return;
    }
    showRunCard({
      state: 'ok',
      badge: 'LOG',
      title: data.path,
      meta: t('logMetaDone', { shown: data.shown_lines, total: data.total_lines }),
      output: data.output,
    });
  } catch (e) {
    showRunCard({ state: 'fail', badge: 'ERR', title: pathStr, meta: t('runMetaReqErr'), output: e.message });
  }
}

async function openHelpDoc(topic = '') {
  lastRunAction = { type: 'help', value: topic };
  showRunCard({
    state: '',
    badge: 'HELP',
    title: topic ? `/help ${topic}` : 'Help',
    meta: t('helpLoading'),
    output: t('helpLoading'),
  });
  try {
    const q = topic ? '?topic=' + encodeURIComponent(topic) : '';
    const res = await fetch('/api/help' + q);
    const data = await res.json();
    if (data.error) {
      showRunCard({ state: 'fail', badge: 'HELP', title: topic || 'Help', meta: t('logMetaFail'), output: data.error });
      return;
    }
    const topicsStr = (data.docs || []).map(d => d.id).join(' / ');
    showRunCard({
      state: 'ok',
      badge: 'HELP',
      title: data.title || 'Help',
      meta: topicsStr ? t('helpMetaTopics', { topics: topicsStr }) : '',
      output: data.content || '',
    });
  } catch (e) {
    showRunCard({ state: 'fail', badge: 'HELP', title: topic || 'Help', meta: t('runMetaReqErr'), output: e.message });
  }
}

async function rerunLastAction() {
  if (!lastRunAction) return;
  if (lastRunAction.type === 'run') {
    await executeProjectRun(lastRunAction.value);
  } else if (lastRunAction.type === 'log') {
    await executeLogTail(lastRunAction.value, lastRunAction.lines);
  } else if (lastRunAction.type === 'help') {
    await openHelpDoc(lastRunAction.value);
  }
}

function updateDevBtn(status) {
  const btn = document.getElementById('dev-btn');
  if (!btn || !status) return;
  const running = Boolean(status.running);
  const crashed = !running && status.exit_code !== null && status.exit_code !== undefined && status.exit_code !== 0;
  btn.classList.toggle('dev-running', running);
  btn.classList.toggle('dev-crashed', crashed);
  if (running) {
    btn.title = t('tipDevRunning', { cmd: status.command || metaInfo.dev_server_cmd || '' });
  } else {
    btn.title = t('tipDevServer');
  }
}

function normalizeDevUrl(raw) {
  const val = String(raw || '').trim();
  if (!val) return '';
  if (/^https?:\/\//i.test(val)) return val;
  const portOnly = val.match(/^:?(\d{2,5})(\/.*)?$/);
  if (portOnly) {
    return `http://127.0.0.1:${portOnly[1]}${portOnly[2] || ''}`;
  }
  return `http://${val}`;
}

function updateDevCmdHint() {
  const hintEl = document.getElementById('dev-cmd-hint');
  if (!hintEl) return;
  const cmd = (document.getElementById('dev-cmd-input')?.value || '').trim();
  if (!cmd) {
    hintEl.style.display = 'none';
    hintEl.textContent = '';
    return;
  }
  if (/\.md(?:\s|$|["'])/i.test(cmd)) {
    hintEl.textContent = t('devCmdHintDoc');
    hintEl.style.display = 'block';
  } else if (/(?:\.(?:bat|cmd|sh)(?:\s|$|["'])|^\s*start\s+|\bcmd\s+\/k\b|\bnohup\s+)/i.test(cmd)) {
    hintEl.textContent = t('devCmdHintScript');
    hintEl.style.display = 'block';
  } else {
    hintEl.style.display = 'none';
    hintEl.textContent = '';
  }
}

async function copyDevAskAiPrompt() {
  const cmd = (document.getElementById('dev-cmd-input')?.value || '').trim();
  const cmdLine = cmd ? t('devAskAiCmdLine', { cmd }) : '';
  const text = t('devAskAiPrompt', { project: metaInfo.project || 'project', cmdLine });
  try {
    await navigator.clipboard.writeText(text);
    showToast(t('devAskAiCopied'), 'success');
  } catch (e) {
    showToast(t('copyFailManual'), 'error');
  }
}

function syncDevPinHubState() {
  const cmdEl = document.getElementById('dev-cmd-input');
  const urlEl = document.getElementById('dev-url-input');
  const autoRestartEl = document.getElementById('dev-auto-restart-cb');
  const autoRestartLabel = document.getElementById('dev-auto-restart-label');
  const pinEl = document.getElementById('dev-pin-hub-cb');
  const labelEl = document.getElementById('dev-pin-hub-label');
  const askAiBtn = document.getElementById('dev-ask-ai-btn');
  const saveBtn = document.getElementById('dev-save-btn');
  const startBtn = document.getElementById('dev-start-btn');
  const lockHintEl = document.getElementById('dev-running-lock-hint');
  const cmd = (cmdEl?.value || '').trim();
  const url = (urlEl?.value || '').trim();
  const hasCmd = Boolean(cmd);
  const hasSavedCfg = Boolean((metaInfo.dev_server_cmd || '').trim() || (metaInfo.dev_server_url || '').trim());
  const isRunning = Boolean(lastDevStatus && lastDevStatus.running);
  if (cmdEl) cmdEl.disabled = isRunning;
  if (urlEl) urlEl.disabled = isRunning;
  if (autoRestartEl) autoRestartEl.disabled = isRunning;
  if (autoRestartLabel) {
    autoRestartLabel.style.opacity = isRunning ? '0.55' : '';
    autoRestartLabel.style.cursor = isRunning ? 'not-allowed' : 'pointer';
  }
  if (pinEl) {
    pinEl.disabled = isRunning || !hasCmd;
    if (!hasCmd) pinEl.checked = false;
  }
  if (labelEl) {
    const pinDisabled = isRunning || !hasCmd;
    labelEl.style.opacity = pinDisabled ? '0.45' : '';
    labelEl.style.cursor = pinDisabled ? 'not-allowed' : 'pointer';
  }
  if (askAiBtn) askAiBtn.disabled = isRunning;
  if (saveBtn) {
    saveBtn.disabled = isRunning || (!hasCmd && !url && !hasSavedCfg);
  }
  if (startBtn) {
    startBtn.disabled = isRunning || !hasCmd;
  }
  if (lockHintEl) {
    lockHintEl.style.display = isRunning ? 'block' : 'none';
  }
  updateDevCmdHint();
}

function renderDevModalState(status, syncInputs = false) {
  if (!status) return;
  lastDevStatus = status;
  metaInfo.dev_server_cmd = status.command || '';
  metaInfo.dev_server_url = status.url || '';
  metaInfo.dev_server_auto_restart = Boolean(status.auto_restart);
  metaInfo.dev_server_pin_hub = Boolean(status.pin_hub);
  metaInfo.dev_server_running = Boolean(status.running);
  updateDevBtn(status);

  if (syncInputs) {
    const cmdEl = document.getElementById('dev-cmd-input');
    const urlEl = document.getElementById('dev-url-input');
    const cbEl = document.getElementById('dev-auto-restart-cb');
    const pinEl = document.getElementById('dev-pin-hub-cb');
    if (cmdEl) cmdEl.value = status.command || '';
    if (urlEl) urlEl.value = status.url || '';
    if (cbEl) cbEl.checked = Boolean(status.auto_restart);
    if (pinEl) pinEl.checked = Boolean(status.pin_hub);
  }
  syncDevPinHubState();

  const badge = document.getElementById('dev-status-badge');
  if (badge) {
    if (status.running) {
      badge.className = 'dev-badge running';
      badge.textContent = t('devStatusRunning', { pid: status.pid || '?' });
    } else if (status.exit_code !== null && status.exit_code !== undefined && status.exit_code !== 0) {
      badge.className = 'dev-badge crashed';
      badge.textContent = t('devStatusCrashed', { code: status.exit_code });
    } else {
      badge.className = 'dev-badge';
      badge.textContent = t('devStatusStopped');
    }
  }

  const stopBtn = document.getElementById('dev-stop-btn');
  const restartBtn = document.getElementById('dev-restart-btn');
  const openBtn = document.getElementById('dev-open-btn');
  const isRunning = Boolean(status.running);
  if (stopBtn) stopBtn.disabled = !isRunning;
  if (restartBtn) restartBtn.disabled = !isRunning;
  if (openBtn) openBtn.disabled = !isRunning;
  syncDevPinHubState();

  const logBox = document.getElementById('dev-log-box');
  if (logBox) {
    const atBottom = (logBox.scrollHeight - logBox.scrollTop - logBox.clientHeight) < 30;
    logBox.textContent = status.logs || t('devLogEmpty');
    if (atBottom) logBox.scrollTop = logBox.scrollHeight;
  }
}

function stopDevLogPolling() {
  if (devLogPollTimer) {
    clearInterval(devLogPollTimer);
    devLogPollTimer = null;
  }
}

async function refreshDevStatus(syncInputs = false) {
  try {
    const res = await fetch('/api/dev/status');
    const data = await res.json();
    if (!data.error) renderDevModalState(data, syncInputs);
  } catch (e) {}
}

async function openDevModal() {
  if (isReadOnly()) { showToast(t('readonlyBlockedToast'), 'warn'); return; }
  document.getElementById('dev-modal').classList.add('open');
  await refreshDevStatus(true);
  stopDevLogPolling();
  devLogPollTimer = setInterval(() => {
    const modal = document.getElementById('dev-modal');
    if (!modal || !modal.classList.contains('open')) {
      stopDevLogPolling();
      return;
    }
    refreshDevStatus(false);
  }, 2000);
}

async function saveDevConfig(silent = false) {
  if (lastDevStatus && lastDevStatus.running) {
    if (!silent) showToast(t('devRunningLockHint'), 'warn');
    return false;
  }
  const command = (document.getElementById('dev-cmd-input')?.value || '').trim();
  const urlEl = document.getElementById('dev-url-input');
  const url = normalizeDevUrl(urlEl?.value || '');
  if (urlEl && url !== (urlEl.value || '').trim()) urlEl.value = url;
  const auto_restart = Boolean(document.getElementById('dev-auto-restart-cb')?.checked);
  const pin_hub = Boolean(command && document.getElementById('dev-pin-hub-cb')?.checked);
  try {
    const res = await fetch('/api/dev/config', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ command, url, auto_restart, pin_hub }),
    });
    const data = await res.json();
    if (data.error) {
      showToast(t('opFail', { err: data.error }), 'error');
      return false;
    }
    renderDevModalState(data, false);
    refreshDevPortsSummary();
    if (!silent) showToast(t('devCfgSaved'), 'success');
    return true;
  } catch (e) {
    showToast(t('reqErr', { err: e.message }), 'error');
    return false;
  }
}

async function startDevServerAction() {
  const command = (document.getElementById('dev-cmd-input')?.value || '').trim();
  const urlEl = document.getElementById('dev-url-input');
  const url = normalizeDevUrl(urlEl?.value || '');
  if (urlEl && url !== (urlEl.value || '').trim()) urlEl.value = url;
  const auto_restart = Boolean(document.getElementById('dev-auto-restart-cb')?.checked);
  const pin_hub = Boolean(document.getElementById('dev-pin-hub-cb')?.checked);
  try {
    const res = await fetch('/api/dev/start', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ command, url, auto_restart, pin_hub }),
    });
    const data = await res.json();
    if (data.error) {
      showToast(t('opFail', { err: data.error }), 'error');
      return;
    }
    renderDevModalState(data, true);
    refreshDevPortsSummary();
    showToast(t('devStarted'), 'success', url ? { label: t('devBtnOpen'), onClick: () => openDevUrl() } : null);
  } catch (e) {
    showToast(t('reqErr', { err: e.message }), 'error');
  }
}

async function restartDevServerAction() {
  try {
    const res = await fetch('/api/dev/restart', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ only_if_running: false }),
    });
    const data = await res.json();
    if (data.error) {
      showToast(t('opFail', { err: data.error }), 'error');
      return;
    }
    renderDevModalState(data, false);
    showToast(t('devRestarted'), 'success');
  } catch (e) {
    showToast(t('reqErr', { err: e.message }), 'error');
  }
}

async function stopDevServerAction() {
  try {
    const res = await fetch('/api/dev/stop', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{}',
    });
    const data = await res.json();
    if (data.error) {
      showToast(t('opFail', { err: data.error }), 'error');
      return;
    }
    renderDevModalState(data, false);
    showToast(t('devStopped'), 'info');
  } catch (e) {
    showToast(t('reqErr', { err: e.message }), 'error');
  }
}

function openDevUrl() {
  const raw = (document.getElementById('dev-url-input')?.value || metaInfo.dev_server_url || '').trim();
  const fullUrl = normalizeDevUrl(raw);
  if (!fullUrl) {
    showToast(t('devUrlEmpty'), 'warn');
    return;
  }
  window.open(fullUrl, '_blank', 'noopener');
}

async function clearDevLogs() {
  try {
    const res = await fetch('/api/dev/logs/clear', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{}',
    });
    const data = await res.json();
    if (!data.error) renderDevModalState(data, false);
  } catch (e) {}
}

async function copyDevLogsForAi() {
  const status = lastDevStatus || {};
  const logs = (status.logs || '').trim();
  const lines = logs ? logs.split('\n').slice(-60).join('\n') : t('devLogEmpty');
  const statusStr = status.running
    ? t('devStatusRunning', { pid: status.pid || '?' })
    : (status.exit_code !== null && status.exit_code !== undefined ? t('devStatusCrashed', { code: status.exit_code }) : t('devStatusStopped'));
  const text = t('devLogsForAiHeader', {
    cmd: status.command || metaInfo.dev_server_cmd || '-',
    status: statusStr,
    logs: lines,
  });
  try {
    await navigator.clipboard.writeText(text);
    showToast(t('devLogsCopied'), 'success');
  } catch (e) {
    showToast(t('copyFailManual'), 'error');
  }
}

async function triggerAutoRestartIfEnabled() {
  if (!metaInfo.dev_server_auto_restart || !metaInfo.dev_server_running) return;
  try {
    const res = await fetch('/api/dev/restart', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ only_if_running: true }),
    });
    const data = await res.json();
    if (data.error) {
      showToast(t('devAutoRestartFail', { err: data.error }), 'error');
      return;
    }
    renderDevModalState(data, false);
    if (data.restarted) {
      const url = data.url || metaInfo.dev_server_url || '';
      showToast(t('devAutoRestarted'), 'success', url ? { label: t('devBtnOpen'), onClick: () => openDevUrl() } : null);
    }
  } catch (e) {
    showToast(t('devAutoRestartFail', { err: e.message }), 'error');
  }
}

async function exportProjectZip() {
  if (isReadOnly()) { showToast(t('readonlyBlockedToast'), 'warn'); return; }
  showLoading(t('loadingExport'));
  try {
    const res = await fetch('/api/export', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{}',
    });
    const data = await res.json();
    if (!res.ok || data.error) {
      showToast(t('exportFail', { err: data.error || `HTTP ${res.status}` }), 'error');
      return;
    }
    showToast(t('exportDoneToast', {
      path: data.path || data.filename || '',
      count: data.file_count ?? '?',
    }), 'success');
    await refreshFiles();
  } catch (e) {
    showToast(t('exportFail', { err: e.message || t('netReqFail') }), 'error');
  } finally {
    hideLoading();
  }
}

function renderCmdHelp() {
  const cmds = [
    ['/autotest [cmd|off]', t('cmdAutotestDesc')],
    ['/clear', t('cmdClearDesc')],
    ['/clip [ultra|auto|prompt|off]', t('cmdClipDesc')],
    ['/dev', t('cmdDevDesc')],
    ['/export', t('cmdExportDesc')],
    ['/git', t('cmdGitDesc')],
    ['/help [topic]', t('cmdHelpDesc')],
    ['/keys', getLang() === 'en' ? 'Show keyboard shortcuts (?)' : '查看快捷键速查表（快捷键 ?）'],
    ['/lang [zh|en|auto]', t('cmdLangDesc')],
    ['/list', t('cmdListDesc')],
    ['/load <name>', t('cmdLoadDesc')],
    ['/log <path>', t('cmdLogDesc')],
    ['/msg', t('cmdMsgDesc')],
    ['/recent', t('cmdRecentDesc')],
    ['/refresh', t('cmdRefreshDesc')],
    ['/run <cmd>', t('cmdRunDesc')],
    ['/save <name>', t('cmdSaveDesc')],
    ['/select <keyword>', t('cmdSelectDesc')],
    ['/settings', t('cmdSettingsDesc')],
    ['/snaps', t('cmdSnapsDesc')],
    ['/theme [light|dark]', getLang() === 'en' ? 'Switch Light / Dark color mode' : '切换白天 / 暗黑界面主题'],
    ['/trash', t('cmdTrashDesc')],
    ['/tree', t('cmdTreeDesc')],
    ['/undo', t('cmdUndoDesc')],
  ];
  const rows = cmds.map(([cmd, desc]) => {
    const baseCmd = cmd.split(' ')[0];
    return `
    <div class="cmd-item" data-cmd="${escapeHtml(baseCmd)}" onclick="pickCmd('${escapeHtml(baseCmd)}')">
      <span class="cmd-key">${escapeHtml(cmd)}</span>
      <span class="cmd-desc">${escapeHtml(desc)}</span>
    </div>
  `;
  }).join('');
  const hintKey = isReadOnly() ? 'cmdShortcutsHintReadonly' : 'cmdShortcutsHint';
  return rows + `<div class="muted" style="padding:8px 10px 2px; border-top:1px solid #333; margin-top:6px;">${escapeHtml(t(hintKey))}</div>`;
}

function pickCmd(cmd) {
  const input = document.getElementById('cmd-input');
  if (['/select', '/run', '/log', '/save', '/load'].includes(cmd)) {
    input.value = cmd + ' ';
    input.focus();
    return;
  }
  input.value = cmd;
  runCmdPalette(cmd);
}

function setCmdActiveIndex(idx) {
  const items = document.querySelectorAll('#cmd-output .cmd-item');
  items.forEach(el => el.classList.remove('active'));
  if (!items.length || idx < 0) {
    cmdActiveIndex = -1;
    return;
  }
  cmdActiveIndex = ((idx % items.length) + items.length) % items.length;
  const target = items[cmdActiveIndex];
  target.classList.add('active');
  target.scrollIntoView({ block: 'nearest' });
}

function openShortcutsModal() {
  const modal = document.getElementById('shortcuts-modal');
  const titleEl = document.getElementById('shortcuts-modal-title');
  const listEl = document.getElementById('shortcuts-list');
  if (!modal || !listEl) return;
  const isEn = typeof getLang === 'function' && getLang() === 'en';
  const ro = isReadOnly();
  if (titleEl) {
    titleEl.textContent = isEn ? 'Keyboard Shortcuts' : '快捷键速查';
  }
  const items = [
    {
      keys: [['Ctrl', 'K'], ['Ctrl', '/']],
      desc: isEn ? 'Open Command Palette' : '呼出命令面板',
    },
    {
      keys: [['Ctrl', 'V']],
      desc: ro
        ? (isEn ? 'Auto-select files from clipboard (outside inputs)' : '空白处粘贴自动勾选文件')
        : (isEn ? 'Preview patch or auto-select files (outside inputs)' : '空白处粘贴预览补丁 / 自动勾选文件'),
    },
  ];
  if (!ro) {
    items.push(
      {
        keys: [['E']],
        desc: isEn ? 'Edit active file inline' : '进入当前激活文件的行内编辑',
      },
      {
        keys: [['Ctrl', 'S']],
        desc: isEn ? 'Save inline edit (in editor)' : '保存行内编辑（编辑态）',
      }
    );
  }
  items.push(
    {
      keys: [['Esc']],
      desc: ro
        ? (isEn ? 'Close active modal / exit protocol peek' : '关闭弹窗 / 退出协议预览')
        : (isEn ? 'Close modal / cancel inline edit' : '关闭弹窗 / 取消行内编辑'),
    },
    {
      keys: [['?']],
      desc: isEn ? 'Toggle this shortcuts sheet' : '打开 / 关闭快捷键速查表',
    }
  );
  const renderCombo = (combo) => combo.map(k => `<kbd class="kbd-pill">${escapeHtml(k)}</kbd>`).join('<span class="kbd-sep">+</span>');
  const orLabel = isEn ? 'or' : '或';
  listEl.innerHTML = items.map(item => {
    const keysHtml = item.keys.map(renderCombo).join(`<span class="kbd-sep">${orLabel}</span>`);
    return `<div class="shortcut-row"><span class="shortcut-desc">${escapeHtml(item.desc)}</span><span class="shortcut-keys">${keysHtml}</span></div>`;
  }).join('');
  closeOpenModals(['shortcuts-modal']);
  modal.classList.add('open');
}

function openCmdPalette(prefill = '/') {
  const modal = document.getElementById('cmd-modal');
  const input = document.getElementById('cmd-input');
  const out = document.getElementById('cmd-output');
  cmdActiveIndex = -1;
  input.value = prefill;
  out.innerHTML = renderCmdHelp();
  modal.classList.add('open');
  input.focus();
  input.setSelectionRange(input.value.length, input.value.length);
}

async function runCmdPalette(raw) {
  const out = document.getElementById('cmd-output');
  const text = raw.trim();
  if (!text) return;
  const parts = text.split(/\s+/);
  const cmd = parts[0].toLowerCase();
  const arg = parts.slice(1).join(' ').trim();
  if (isReadOnly() && (cmd === '/trash' || cmd === 'trash' || cmd === '/autotest' || cmd === '/undo' || cmd === '/git' || cmd === '/run' || cmd === '/dev' || cmd === '/export')) {
    closeModal('cmd-modal');
    showToast(t('readonlyBlockedToast'), 'warn');
    return;
  }

  if (cmd === '/lang' || cmd === 'lang') {
    const target = arg ? arg.toLowerCase() : (getLang() === 'en' ? getPreferredNonEnLang() : 'en');
    closeModal('cmd-modal');
    await onSettingsLangChange(target);
    return;
  }

  if (cmd === '/help' || cmd === 'help') {
    if (arg) {
      closeModal('cmd-modal');
      await openHelpDoc(arg);
      return;
    }
    out.innerHTML = renderCmdHelp();
    return;
  }

  if (cmd === '/keys' || cmd === '/shortcuts' || cmd === 'keys') {
    closeModal('cmd-modal');
    openShortcutsModal();
    return;
  }

  if (cmd === '/run') {
    const targetCmd = arg || lastRunCommand;
    if (!targetCmd) {
      out.innerHTML = `<div class="warn-box">${escapeHtml(t('cmdRunEmpty'))}</div>`;
      return;
    }
    closeModal('cmd-modal');
    await executeProjectRun(targetCmd);
    return;
  }

  if (cmd === '/autotest') {
    closeModal('cmd-modal');
    if (!arg) {
      await configureAutoTest(true);
      return;
    }
    if (arg.toLowerCase() === 'off') {
      if (await saveAutoTestConfig(false, metaInfo.auto_test_cmd || '')) {
        showToast(t('autoTestDisabled'), 'info');
      }
      return;
    }
    if (await saveAutoTestConfig(true, arg)) {
      showToast(t('autoTestEnabled', { cmd: arg }), 'success');
    }
    return;
  }

  if (cmd === '/log') {
    if (!arg) {
      out.innerHTML = `<div class="warn-box">${escapeHtml(t('cmdLogEmpty'))}</div>`;
      return;
    }
    const logParts = arg.split(/\s+/);
    const logPath = logParts[0];
    const logLines = logParts[1] ? parseInt(logParts[1], 10) || 100 : 100;
    closeModal('cmd-modal');
    await executeLogTail(logPath, logLines);
    return;
  }

  if (cmd === '/save') {
    if (!arg) {
      out.innerHTML = `<div class="warn-box">${escapeHtml(t('cmdSaveEmpty'))}</div>`;
      return;
    }
    if (!selectedFiles.length) {
      out.innerHTML = `<div class="warn-box">${escapeHtml(t('cmdSaveNoFiles'))}</div>`;
      return;
    }
    const snaps = loadSnapshots();
    snaps[arg] = [...selectedFiles];
    saveSnapshots(snaps);
    closeModal('cmd-modal');
    showToast(t('snapSaved', { name: arg, count: selectedFiles.length }), 'success');
    return;
  }

  if (cmd === '/load') {
    if (!arg) {
      out.innerHTML = renderSnapshotsList();
      return;
    }
    await loadSnapshotByName(arg);
    return;
  }

  if (cmd === '/snaps') {
    out.innerHTML = renderSnapshotsList();
    return;
  }

  if (cmd === '/trash' || cmd === 'trash') {
    out.innerHTML = `<div class="muted" style="padding:8px 10px;">${escapeHtml(t('trashLoading'))}</div>`;
    try {
      const res = await fetch('/api/trash');
      const data = await res.json();
      const items = data.items || [];
      if (!items.length) {
        out.innerHTML = `<div class="muted" style="padding:8px 10px;">${escapeHtml(t('trashEmpty'))}</div>`;
        return;
      }
      const header = `<div style="display:flex; justify-content:space-between; align-items:center; padding:4px 8px 8px; border-bottom:1px solid #333; margin-bottom:6px;">
        <span class="muted">${escapeHtml(t('trashCount', { count: items.length }))}</span>
        <button class="secondary" style="padding:2px 8px; font-size:12px;" onclick="emptyTrashAction('')">${escapeHtml(t('trashEmptyBtn'))}</button>
      </div>`;
      const rows = items.map(it => `<div class="cmd-proj">
          <div class="cmd-proj-top" style="justify-content:space-between;">
            <div style="display:flex; align-items:center; gap:6px; flex-wrap:wrap;">
              <span class="cmd-key" style="display:inline-flex; align-items:center; gap:5px;">${it.is_dir ? TREE_ICONS.folder : TREE_ICONS.file}<span>${escapeHtml(it.path)}</span></span>
            </div>
            <div style="display:flex; gap:6px;">
              <button class="secondary" style="padding:2px 8px; font-size:12px;" onclick="restoreTrashById('${escapeHtml(it.id)}', '${escapeHtml(it.path).replace(/'/g, "\\'")}')">${escapeHtml(t('btnRestore'))}</button>
              <button class="secondary" style="padding:2px 8px; font-size:12px;" onclick="emptyTrashAction('${escapeHtml(it.id)}')">${escapeHtml(t('btnDeletePerm'))}</button>
            </div>
          </div>
          <div class="muted">${escapeHtml(t('trashDeletedAt', { time: it.deleted_at || '' }))}</div>
        </div>`).join('');
      out.innerHTML = header + rows;
    } catch (e) {
      out.innerHTML = `<div class="err-box">${escapeHtml(t('trashLoadFail', { err: e.message }))}</div>`;
    }
    return;
  }

  if (cmd === '/list' || cmd === 'list') {
    out.innerHTML = `<div class="muted" style="padding:8px 10px;">${escapeHtml(t('projLoading'))}</div>`;
    try {
      const res = await fetch('/api/projects');
      const data = await res.json();
      const projects = data.projects || [];
      if (!projects.length) {
        out.innerHTML = `<div class="muted" style="padding:8px 10px;">${t('projEmptyHtml')}</div>`;
        return;
      }
      out.innerHTML = projects.map(p => `
        <div class="cmd-proj">
          <div class="cmd-proj-top" style="justify-content:space-between;">
            <div style="display:flex; align-items:center; gap:6px; flex-wrap:wrap;">
              <span class="cmd-key">${escapeHtml(p.name)}</span>
              ${p.is_current ? `<span class="cmd-tag">${escapeHtml(t('projCurrentTag'))}</span>` : ''}
              ${p.url ? `<a class="cmd-proj-link" href="${escapeHtml(p.url)}" target="_blank">${escapeHtml(p.url)} ↗</a>` : ''}
            </div>
            <button class="secondary" style="padding:2px 8px; font-size:12px;" title="${escapeHtml(t('projRemoveTip'))}" onclick="removeProjectFromList('${escapeHtml(p.name).replace(/'/g, "\\'")}')">${escapeHtml(t('btnRemove'))}</button>
          </div>
          <div class="muted">${escapeHtml(p.root)}</div>
        </div>
      `).join('');
    } catch (e) {
      out.innerHTML = `<div class="err-box">${escapeHtml(t('readFail', { err: e.message }))}</div>`;
    }
    return;
  }

  if (cmd === '/select') {
    if (!arg) {
      out.innerHTML = `<div class="warn-box">${escapeHtml(t('cmdSelectEmpty'))}</div>`;
      return;
    }
    const kw = arg.toLowerCase();
    const matched = allFiles.filter(f => f.toLowerCase().includes(kw));
    if (!matched.length) {
      out.innerHTML = `<div class="warn-box">${escapeHtml(t('cmdSelectNone', { kw: arg }))}</div>`;
      return;
    }
    if (!confirmDiscardUnsaved(t('cmdSelectDiscardAction'))) return;
    selectedFiles = [...matched];
    editingFiles.clear();
    editDrafts.clear();
    for (const f of matched) {
      const segs = f.split('/');
      for (let i = 1; i < segs.length; i++) {
        collapsedDirs.delete(segs.slice(0, i).join('/'));
      }
    }
    renderFileList();
    await renderCodeView();
    closeModal('cmd-modal');
    showToast(t('cmdSelectDone', { count: matched.length, kw: arg }), 'success');
    return;
  }

  if (cmd === '/clear') {
    closeModal('cmd-modal');
    await clearSelection();
    showToast(t('toastCleared'), 'info');
    return;
  }
  if (cmd === '/clip') {
    closeModal('cmd-modal');
    const a = arg.toLowerCase();
    if (a === 'ultra') {
      setClipWatchMode('ultra');
    } else if (a === 'auto' || a === 'on') {
      setClipWatchMode('auto');
    } else if (a === 'prompt') {
      setClipWatchMode('prompt');
    } else if (a === 'off') {
      setClipWatchMode('off');
    } else {
      cycleClipWatchMode();
    }
    return;
  }

  if (cmd === '/undo') {
    closeModal('cmd-modal');
    await undoLastChange();
    return;
  }

  if (cmd === '/dev') {
    closeModal('cmd-modal');
    await openDevModal();
    return;
  }

  if (cmd === '/export') {
    closeModal('cmd-modal');
    await exportProjectZip();
    return;
  }
  if (cmd === '/git') {
    closeModal('cmd-modal');
    await openGitModal();
    return;
  }

  if (cmd === '/settings' || cmd === '/setting') {
    closeModal('cmd-modal');
    openSettingsModal();
    return;
  }
  if (cmd === '/theme') {
    closeModal('cmd-modal');
    toggleColorMode(arg.toLowerCase());
    return;
  }
  if (cmd === '/tree') {
    closeModal('cmd-modal');
    toggleProjectTree();
    return;
  }

  if (cmd === '/refresh') {
    closeModal('cmd-modal');
    await refreshFiles();
    showToast(t('toastRefreshed'), 'success');
    return;
  }

  if (cmd === '/recent' || cmd === 'recent') {
    const epoch = ++recentChangesEpoch;
    out.innerHTML = `<div class="muted" style="padding:8px 10px;">${escapeHtml(t('recentLoading'))}</div>`;
    try {
      const res = await fetch('/api/recent-changes');
      const data = await res.json().catch(() => ({}));
      if (epoch !== recentChangesEpoch) return;
      if (!document.getElementById('cmd-modal')?.classList.contains('open')) return;
      if (!res.ok || data.error) {
        out.innerHTML = `<div class="err-box">${escapeHtml(t('readFail', { err: data.error || `HTTP ${res.status}` }))}</div>`;
        return;
      }
      const items = Array.isArray(data.items) ? data.items : [];
      metaInfo.recent_changes = items;
      renderRecentChangesBox();
      if (!items.length) {
        out.innerHTML = `<div class="muted" style="padding:8px 10px;">${escapeHtml(t('recentEmpty'))}</div>`;
        return;
      }
      const header = `<div style="display:flex; justify-content:space-between; align-items:center; padding:4px 8px 8px; border-bottom:1px solid #333; margin-bottom:6px;">
        <span class="muted">${escapeHtml(t('recentCount', { count: items.length }))}</span>
        <button class="secondary" style="padding:2px 8px; font-size:12px;" onclick="copyRecentChangesAll()">${escapeHtml(t('btnCopyAll'))}</button>
      </div>`;
      const rows = [...items].reverse().map(it => {
        const filesStr = Array.isArray(it.files) ? it.files.join(', ') : '';
        const note = (it.summary || '').trim() || (it.source === 'inline' ? 'inline edit' : (it.source || 'patch'));
        return `<div class="cmd-proj">
          <div class="cmd-proj-top" style="justify-content:space-between; gap:8px;">
            <span class="cmd-key" style="word-break:break-all;">${escapeHtml(filesStr)}</span>
            <span class="muted" style="flex-shrink:0; font-size:11px;">${escapeHtml(it.time || '')}</span>
          </div>
          <div style="font-size:12px; margin-top:2px; word-break:break-word;">${escapeHtml(note)}</div>
        </div>`;
      }).join('');
      out.innerHTML = header + rows;
    } catch (e) {
      if (epoch !== recentChangesEpoch) return;
      if (!document.getElementById('cmd-modal')?.classList.contains('open')) return;
      out.innerHTML = `<div class="err-box">${escapeHtml(t('readFail', { err: e.message }))}</div>`;
    }
    return;
  }
  if (cmd === '/msg') {
    closeModal('cmd-modal');
    openMsgModal();
    return;
  }

  out.innerHTML = `<div class="warn-box">${escapeHtml(t('cmdUnknown', { cmd }))}</div>` + renderCmdHelp();
}

const cmdInputEl = document.getElementById('cmd-input');
cmdInputEl.addEventListener('input', () => {
  setCmdActiveIndex(-1);
  const out = document.getElementById('cmd-output');
  if (out && out.querySelector('.warn-box, .err-box')) {
    out.innerHTML = renderCmdHelp();
  }
});
cmdInputEl.addEventListener('keydown', (e) => {
  const items = document.querySelectorAll('#cmd-output .cmd-item');
  if (e.key === 'ArrowDown' && items.length) {
    e.preventDefault();
    setCmdActiveIndex(cmdActiveIndex < 0 ? 0 : cmdActiveIndex + 1);
    return;
  }
  if (e.key === 'ArrowUp' && items.length) {
    e.preventDefault();
    setCmdActiveIndex(cmdActiveIndex < 0 ? items.length - 1 : cmdActiveIndex - 1);
    return;
  }
  if (e.key === 'Enter') {
    e.preventDefault();
    if (cmdActiveIndex >= 0 && items[cmdActiveIndex]) {
      const picked = items[cmdActiveIndex].dataset.cmd;
      setCmdActiveIndex(-1);
      if (picked) {
        pickCmd(picked);
        return;
      }
    }
    runCmdPalette(e.target.value);
  }
});

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    const loadingMask = document.getElementById('loading-mask');
    if (loadingMask && loadingMask.classList.contains('open')) return;
    const openModals = document.querySelectorAll('.modal-mask.open');
    if (openModals.length > 0) {
      openModals.forEach(m => {
        if (m.id) closeModal(m.id);
        else m.classList.remove('open');
      });
      toggleProtoPeek(false);
      stopDevLogPolling();
      return;
    }
    const mainEl = document.querySelector('main');
    if (mainEl && mainEl.classList.contains('proto-peek')) {
      toggleProtoPeek(false);
      return;
    }
    if (activeTabFile && editingFiles.has(activeTabFile)) {
      e.preventDefault();
      cancelInlineEdit(activeTabFile);
      return;
    }
    toggleProtoPeek(false);
    stopDevLogPolling();
    return;
  }
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
    e.preventDefault();
    openCmdPalette('/');
    return;
  }
  if ((e.ctrlKey || e.metaKey) && e.key === '/') {
    e.preventDefault();
    openCmdPalette('/');
    return;
  }
  if (!e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'e') {
    const active = document.activeElement;
    if (active && (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA' || active.tagName === 'SELECT' || active.isContentEditable)) {
      return;
    }
    if (document.querySelector('.modal-mask.open')) return;
    if (document.querySelector('main.proto-peek')) return;
    if (!activeTabFile || isReadOnly() || editingFiles.has(activeTabFile)) return;
    const activeEditBtn = document.querySelector(`.code-block.active-pane .btn-edit-inline[data-file="${CSS.escape(activeTabFile)}"]`);
    if (!activeEditBtn) return;
    e.preventDefault();
    enterInlineEdit(activeTabFile);
    return;
  }
  if (!e.ctrlKey && !e.metaKey && !e.altKey && e.key === '?') {
    const active = document.activeElement;
    if (active && (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA' || active.tagName === 'SELECT' || active.isContentEditable)) {
      return;
    }
    const shortcutsModal = document.getElementById('shortcuts-modal');
    if (shortcutsModal && shortcutsModal.classList.contains('open')) {
      e.preventDefault();
      closeModal('shortcuts-modal');
      return;
    }
    if (document.querySelector('.modal-mask.open')) return;
    e.preventDefault();
    openShortcutsModal();
  }
});

// 暴露给外部扩展的统一桥接接口
window.codeDeskGemini = {
  getInfo: () => ({ ...metaInfo, selectedFiles: [...selectedFiles] }),
  receivePatch: (rawText) => previewPatchText(rawText)
};

const CLIP_WATCH_STORAGE_KEY = 'code_desk_clip_watch';
const ULTRA_SCOPE_STORAGE_KEY = 'code_desk_ultra_scope';
const ULTRA_DOC_EXTS = ['.md', '.markdown', '.txt', '.rst', '.tex', '.org', '.adoc'];
let lastClipHash = "";
let dismissedClipHash = "";
let clipPollInitialized = false;
let clipPollInFlight = false;
let clipPollEpoch = 0;
let activeClipPayload = null;

function isUltraDocFile(filePath) {
  const lower = String(filePath || '').toLowerCase();
  return ULTRA_DOC_EXTS.some(ext => lower.endsWith(ext));
}

function getUltraScope() {
  try {
    const v = localStorage.getItem(ULTRA_SCOPE_STORAGE_KEY);
    if (v === 'docs' || v === 'all') return v;
    return 'off';
  } catch (e) {
    return 'off';
  }
}

function isUltraUnlocked() {
  return getUltraScope() !== 'off';
}

function setUltraScope(scope) {
  const prevScope = getUltraScope();
  const next = (scope === 'docs' || scope === 'all') ? scope : 'off';
  try {
    localStorage.setItem(ULTRA_SCOPE_STORAGE_KEY, next);
  } catch (e) {}
  const isEn = typeof getLang === 'function' && getLang() === 'en';
  if (next === 'off') {
    let curRaw = '';
    try { curRaw = localStorage.getItem(CLIP_WATCH_STORAGE_KEY) || ''; } catch (e) {}
    if (curRaw === 'ultra') {
      setClipWatchMode('auto');
    } else {
      updateClipWatchBtn();
      syncSettingsModal(false);
    }
    showToast(isEn ? 'Ultra direct apply disabled' : '已关闭 Ultra 直写（已从状态栏隐藏）', 'info');
    return;
  }
  const scopeRank = { off: 0, docs: 1, all: 2 };
  if (scopeRank[next] > scopeRank[prevScope] && getClipWatchMode() === 'ultra') {
    clipPollEpoch += 1;
    clipPollInFlight = false;
    clipPollInitialized = false;
    lastClipHash = '';
    dismissedClipHash = '';
    hideClipFloat(false);
    syncClipboardBaseline();
  }
  updateClipWatchBtn();
  syncSettingsModal(false);
  showToast(
    next === 'docs'
      ? (isEn ? 'Ultra unlocked: Text docs only (.md/.txt)' : '已解锁 Ultra 直写：仅文本文档（代码文件仍弹窗确认）')
      : (isEn ? 'Ultra unlocked: All files (incl. code)' : '已解锁 Ultra 直写：全部文件（含代码）'),
    'warn'
  );
}

function getClipWatchMode() {
  try {
    const v = localStorage.getItem(CLIP_WATCH_STORAGE_KEY);
    if (v === '0' || v === 'off') return 'off';
    if (v === 'auto') return 'auto';
    if (v === 'ultra') return isUltraUnlocked() ? 'ultra' : 'auto';
    return 'prompt';
  } catch (e) {
    return 'prompt';
  }
}

function isClipWatchEnabled() {
  return getClipWatchMode() !== 'off';
}

function getClipWatchModeLabel(mode) {
  const isEn = typeof getLang === 'function' && getLang() === 'en';
  if (mode === 'off') return isEn ? 'Off' : '关闭';
  if (mode === 'prompt') return isEn ? 'Prompt' : '逐次确认';
  if (mode === 'ultra') {
    const scope = getUltraScope();
    if (scope === 'docs') return isEn ? 'Ultra (Docs)' : 'Ultra 直写(文档)';
    return isEn ? 'Ultra' : 'Ultra 直写';
  }
  return isEn ? 'Auto' : '自动';
}

function updateClipWatchBtn() {
  const btn = document.getElementById('clip-watch-btn');
  const labelEl = document.getElementById('clip-watch-mode-label');
  const mode = getClipWatchMode();
  const modeLabel = getClipWatchModeLabel(mode);
  if (labelEl) {
    labelEl.textContent = `· ${modeLabel}`;
    labelEl.style.color = mode === 'ultra' ? '#e3b341' : '';
    labelEl.style.fontWeight = mode === 'ultra' ? '600' : '';
  }
  if (btn) {
    const isEn = typeof getLang === 'function' && getLang() === 'en';
    const cycleHint = isUltraUnlocked()
      ? (isEn ? 'Prompt / Auto / Ultra / Off' : '逐次确认 / 自动 / Ultra 直写 / 关闭')
      : (isEn ? 'Prompt / Auto / Off' : '逐次确认 / 自动 / 关闭');
    btn.title = isEn
      ? `Clipboard Watch: ${modeLabel} (click to cycle ${cycleHint})`
      : `剪贴板感应：${modeLabel}（点击切换：${cycleHint}）`;
  }
  updateWelcomeClipHint();
}

async function syncClipboardBaseline() {
  if (!isClipWatchEnabled()) return;
  const epoch = clipPollEpoch;
  try {
    const res = await fetch('/api/clipboard');
    if (epoch !== clipPollEpoch || !isClipWatchEnabled() || !res.ok) return;
    const data = await res.json();
    if (epoch !== clipPollEpoch || !isClipWatchEnabled()) return;
    clipPollInitialized = true;
    lastClipHash = data.hash || '';
    dismissedClipHash = lastClipHash;
  } catch (e) {}
}

function setClipWatchMode(mode) {
  let next = String(mode || '').toLowerCase();
  if (mode === true || next === '1' || next === 'on') next = 'prompt';
  else if (mode === false || next === '0') next = 'off';
  if (next !== 'ultra' && next !== 'auto' && next !== 'prompt' && next !== 'off') next = 'prompt';

  const isEn = typeof getLang === 'function' && getLang() === 'en';
  if (next === 'ultra' && !isUltraUnlocked()) {
    showToast(
      isEn
        ? 'Enable Ultra direct apply in Settings first.'
        : '请先在「设置」中开启 Ultra 免确认直写权限。',
      'warn'
    );
    syncSettingsModal(false);
    return;
  }

  const prevMode = getClipWatchMode();
  clipPollEpoch += 1;
  clipPollInFlight = false;
  try {
    localStorage.setItem(CLIP_WATCH_STORAGE_KEY, next);
  } catch (e) {}
  updateClipWatchBtn();
  syncSettingsModal(false);
  const modeLabel = getClipWatchModeLabel(next);
  if (next === 'off') {
    clipPollInitialized = false;
    lastClipHash = '';
    dismissedClipHash = '';
    hideClipFloat(false);
    showToast(isEn ? 'Clipboard Watch: Off (manual Ctrl+V)' : '剪贴板感应：已关闭（手工 Ctrl+V）', 'info');
  } else {
    const modeRank = { off: 0, prompt: 1, auto: 2, ultra: 3 };
    if (modeRank[next] > modeRank[prevMode] || !clipPollInitialized) {
      clipPollInitialized = false;
      lastClipHash = '';
      dismissedClipHash = '';
      hideClipFloat(false);
      syncClipboardBaseline();
    }
    if (next === 'ultra') {
      const isDocs = getUltraScope() === 'docs';
      showToast(
        isDocs
          ? (isEn
            ? 'Clipboard Watch: Ultra (Docs Only; code files & warnings still prompt)'
            : '剪贴板感应已切换为：Ultra 直写（仅文本文档；代码文件与告警仍会弹窗确认）')
          : (isEn
            ? 'Clipboard Watch: Ultra (direct apply; deletes, warnings & unselected files still prompt)'
            : '剪贴板感应已切换为：Ultra 直写（删除、告警与未勾选文件仍会弹窗确认）'),
        'warn'
      );
    } else {
      showToast(
        isEn ? `Clipboard Watch: ${modeLabel}` : `剪贴板感应已切换为：${modeLabel}`,
        'success'
      );
    }
  }
}

function setClipWatchEnabled(enabled) {
  setClipWatchMode(enabled ? 'auto' : 'off');
}

function cycleClipWatchMode() {
  const order = isUltraUnlocked() ? ['prompt', 'auto', 'ultra', 'off'] : ['prompt', 'auto', 'off'];
  const cur = getClipWatchMode();
  const idx = order.indexOf(cur);
  const next = order[(idx >= 0 ? idx + 1 : 0) % order.length];
  setClipWatchMode(next);
}

function ensureClipFloatEl() {
  let el = document.getElementById('clip-float');
  if (!el) {
    el = document.createElement('div');
    el.id = 'clip-float';
    el.className = 'clip-float';
    document.body.appendChild(el);
  }
  return el;
}

function hideClipFloat(rememberDismiss = false) {
  if (rememberDismiss && activeClipPayload && activeClipPayload.hash) {
    dismissedClipHash = activeClipPayload.hash;
  } else if (rememberDismiss && lastClipHash) {
    dismissedClipHash = lastClipHash;
  }
  activeClipPayload = null;
  const el = document.getElementById('clip-float');
  if (el) el.classList.remove('open');
}

function showClipFloat(data) {
  activeClipPayload = data;
  const el = ensureClipFloatEl();
  const isSelect = data.kind === 'select';
  const msg = isSelect
    ? t('clipDetectedSelect', { count: data.count || 1 })
    : t('clipDetectedPatch', { count: data.count || 1 });
  const unselectedList = isSelect ? [] : extractUnselectedExistingFromRaw(data.text || '');
  const unselHtml = unselectedList.length
    ? '<span style="color:#e3b341; font-weight:600;">' + escapeHtml(t('clipDetectedPatchUnselected', { count: unselectedList.length })) + '</span>'
    : '';
  const btnText = isSelect ? t('clipActionSelect') : t('clipActionPreview');

  el.innerHTML = '';
  const textSpan = document.createElement('span');
  textSpan.className = 'clip-float-text';
  textSpan.style.display = 'inline-flex';
  textSpan.style.alignItems = 'center';
  textSpan.style.gap = '6px';
  textSpan.innerHTML = TREE_ICONS.clipboard + '<span>' + escapeHtml(msg) + unselHtml + '</span>';

  const actBtn = document.createElement('button');
  actBtn.className = 'clip-float-act';
  actBtn.textContent = btnText;
  actBtn.onclick = async () => {
    const raw = activeClipPayload ? activeClipPayload.text : '';
    const activeHash = activeClipPayload ? (activeClipPayload.hash || '') : '';
    hideClipFloat(true);
    if (!raw) return;
    if (await tryHandleSelectCommand(raw, { clipHash: activeHash })) return;
    await previewPatchText(raw, { source: 'manual', clipHash: activeHash });
  };

  const closeBtn = document.createElement('button');
  closeBtn.className = 'toast-close';
  closeBtn.textContent = '×';
  closeBtn.onclick = () => hideClipFloat(true);

  el.appendChild(textSpan);
  el.appendChild(actBtn);
  el.appendChild(closeBtn);
  el.classList.add('open');
}

async function writeClipboardReceipt(text, options = {}) {
  const content = String(text || '');
  if (!content) return false;
  const opts = typeof options === 'boolean' ? { force: options } : (options || {});
  const force = Boolean(opts.force);
  const expectedHash = String(opts.expectedHash || '');
  if (!expectedHash) return false;
  if (!force && !isClipWatchEnabled()) return false;
  try {
    const res = await fetch('/api/clipboard/write', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: content, expected_hash: expectedHash }),
    });
    if (res.ok) {
      const data = await res.json();
      if (data && data.skipped) return false;
      if (data && data.hash) {
        lastClipHash = data.hash;
        dismissedClipHash = data.hash;
      }
      if (data && data.ok) return true;
    }
  } catch (e) {}
  return false;
}

function extractDeclaredProject(rawText) {
  const m = String(rawText || '').replace(/\r\n/g, '\n').match(/^PROJECT:\s*(.+)$/m);
  return m ? m[1].trim() : '';
}

async function handleDetectedClipboard(data, pollEpoch = clipPollEpoch) {
  const raw = String((data && data.text) || '');
  if (!raw.trim()) return;
  const clipHash = (data && data.hash) || '';
  const declaredProj = extractDeclaredProject(raw);
  if (declaredProj && metaInfo.project && declaredProj !== metaInfo.project) {
    dismissedClipHash = clipHash;
    hideClipFloat(false);
    return;
  }
  if (getClipWatchMode() === 'prompt') {
    showClipFloat(data);
    return;
  }
  const active = document.activeElement;
  const isTyping = Boolean(
    active && (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA' || active.isContentEditable)
  );
  if (isTyping) {
    showClipFloat(data);
    return;
  }
  if (data.kind === 'select') {
    dismissedClipHash = clipHash;
    hideClipFloat(false);
    await tryHandleSelectCommand(raw, { clipHash });
    return;
  }
  if (data.kind === 'patch') {
    if (isReadOnly()) return;
    const hasEnd = /(?:^|\n)===\s*END\s*===(?:\s*$|\n)/.test(raw.replace(/\r\n/g, '\n'));
    if (!hasEnd) {
      showClipFloat(data);
      return;
    }
    dismissedClipHash = clipHash;
    hideClipFloat(false);
    const patchSource = getClipWatchMode() === 'ultra' ? 'ultra' : 'auto';
    await previewPatchText(raw, { source: patchSource, clipHash, pollEpoch });
  }
}

async function pollClipboardOnce() {
  if (!isClipWatchEnabled()) return;
  if (document.hidden || clipPollInFlight) return;
  if (document.querySelector('.modal-mask.open')) return;
  const epoch = clipPollEpoch;
  clipPollInFlight = true;
  try {
    const q = lastClipHash ? '?last_hash=' + encodeURIComponent(lastClipHash) : '';
    const res = await fetch('/api/clipboard' + q);
    if (epoch !== clipPollEpoch || !isClipWatchEnabled()) return;
    if (!res.ok) return;
    const data = await res.json();
    if (epoch !== clipPollEpoch || !isClipWatchEnabled()) return;
    if (document.hidden || document.querySelector('.modal-mask.open')) return;
    if (!clipPollInitialized) {
      clipPollInitialized = true;
      lastClipHash = data.hash || '';
      dismissedClipHash = lastClipHash;
      return;
    }
    if (!data.changed) return;
    lastClipHash = data.hash || '';
    if (lastClipHash !== dismissedClipHash) {
      dismissedClipHash = '';
    }
    if ((data.kind === 'patch' || data.kind === 'select') && data.hash && data.hash !== dismissedClipHash) {
      await handleDetectedClipboard(data, epoch);
    } else if (data.kind === 'none') {
      hideClipFloat(false);
    }
  } catch (e) {
    // ignore transient errors
  } finally {
    if (epoch === clipPollEpoch) {
      clipPollInFlight = false;
    }
  }
}

function startClipboardWatcher() {
  updateClipWatchBtn();
  pollClipboardOnce();
  setInterval(pollClipboardOnce, 900);
}

const DUP_TAB_ID = Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8);
const dupPeerTabs = new Set();
let dupTabDismissed = false;
let dupTabChannel = null;

function renderDupTabBanner() {
  const el = document.getElementById('dup-tab-banner');
  const textEl = document.getElementById('dup-tab-text');
  if (!el || !textEl) return;
  if (dupPeerTabs.size > 0 && !dupTabDismissed) {
    textEl.textContent = t('dupTabWarn', { count: dupPeerTabs.size + 1 });
    el.style.display = 'flex';
  } else {
    el.style.display = 'none';
  }
}

function dismissDupTabBanner() {
  dupTabDismissed = true;
  renderDupTabBanner();
}

function initDuplicateTabGuard() {
  if (typeof BroadcastChannel === 'undefined' || dupTabChannel) return;
  try {
    dupTabChannel = new BroadcastChannel('side_coder_tabs::' + location.origin);
    dupTabChannel.onmessage = (ev) => {
      const msg = ev && ev.data;
      if (!msg || !msg.id || msg.id === DUP_TAB_ID) return;
      if (msg.type === 'hello') {
        dupPeerTabs.add(msg.id);
        dupTabDismissed = false;
        dupTabChannel.postMessage({ type: 'ack', id: DUP_TAB_ID });
        renderDupTabBanner();
      } else if (msg.type === 'ack') {
        dupPeerTabs.add(msg.id);
        renderDupTabBanner();
      } else if (msg.type === 'bye') {
        dupPeerTabs.delete(msg.id);
        if (dupPeerTabs.size === 0) dupTabDismissed = false;
        renderDupTabBanner();
      }
    };
    dupTabChannel.postMessage({ type: 'hello', id: DUP_TAB_ID });
    const sendBye = () => {
      try { dupTabChannel && dupTabChannel.postMessage({ type: 'bye', id: DUP_TAB_ID }); } catch (e) {}
    };
    window.addEventListener('pagehide', sendBye);
    window.addEventListener('beforeunload', sendBye);
  } catch (e) {}
}

let lastFocusFileRefreshAt = 0;
function refreshSelectedFilesOnFocus() {
  if (!selectedFiles.length || editingFiles.size > 0 || editDrafts.size > 0) return;
  if (document.querySelector('.modal-mask.open')) return;
  const now = Date.now();
  if (now - lastFocusFileRefreshAt < 1500) return;
  lastFocusFileRefreshAt = now;
  renderCodeView({ onlyIfChanged: true });
}

window.addEventListener('focus', () => {
  syncProjectThemeFromMeta();
  refreshSelectedFilesOnFocus();
  pollClipboardOnce();
});
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) {
    syncProjectThemeFromMeta();
    refreshSelectedFilesOnFocus();
    pollClipboardOnce();
  }
});

init();