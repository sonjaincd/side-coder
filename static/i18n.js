(function () {
  const STORAGE_KEY = 'code_desk_lang';
  const BOOT = (window.__CODE_DESK_I18N_BOOT__ && typeof window.__CODE_DESK_I18N_BOOT__ === 'object')
    ? window.__CODE_DESK_I18N_BOOT__
    : {
        source: 'builtin',
        file: '',
        code: 'auto',
        name: '',
        messages: null,
        builtins: {},
        builtin_locales: [],
        global_locales: [],
        saved_lang: 'auto',
      };

  const MESSAGES = {};
  const rawBuiltins = (BOOT.builtins && typeof BOOT.builtins === 'object') ? BOOT.builtins : {};
  const EN_BASE = (rawBuiltins.en && typeof rawBuiltins.en === 'object') ? rawBuiltins.en : {};
  MESSAGES.en = Object.assign({}, EN_BASE);

  for (const [code, dict] of Object.entries(rawBuiltins)) {
    if (code === 'en' || !dict || typeof dict !== 'object') continue;
    MESSAGES[code] = Object.assign({}, MESSAGES.en, dict);
  }

  if (BOOT.messages && typeof BOOT.messages === 'object' && BOOT.code) {
    MESSAGES[BOOT.code] = Object.assign({}, MESSAGES.en, BOOT.messages);
  }

  function getBrowserRawLang() {
    return String(navigator.language || (navigator.languages && navigator.languages[0]) || 'en').trim();
  }

  function detectBrowserLang() {
    const raw = getBrowserRawLang().toLowerCase();
    if (MESSAGES[raw]) return raw;
    const base = raw.split(/[-_]/)[0];
    if (base && MESSAGES[base]) return base;
    return 'en';
  }

  function getLang() {
    if (BOOT.source === 'project' && BOOT.code && MESSAGES[BOOT.code]) {
      return BOOT.code;
    }
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved) {
        if (MESSAGES[saved]) return saved;
        localStorage.removeItem(STORAGE_KEY);
      }
    } catch (e) {}
    if (BOOT.source === 'global' && BOOT.code && MESSAGES[BOOT.code]) {
      return BOOT.code;
    }
    if (BOOT.saved_lang && BOOT.saved_lang !== 'auto' && MESSAGES[BOOT.saved_lang]) {
      return BOOT.saved_lang;
    }
    return detectBrowserLang();
  }

  function setLang(lang) {
    try {
      if (!lang || lang === 'auto') {
        localStorage.removeItem(STORAGE_KEY);
        BOOT.saved_lang = 'auto';
        if (BOOT.source === 'global') {
          BOOT.source = 'builtin';
          BOOT.code = 'auto';
        }
      } else if (MESSAGES[lang]) {
        localStorage.setItem(STORAGE_KEY, lang);
        BOOT.saved_lang = lang;
      }
    } catch (e) {}
    return getLang();
  }

  function getBaseLocale(lang = 'en') {
    return Object.assign({}, MESSAGES[lang] || MESSAGES.en);
  }

  function getI18nState() {
    const rawSaved = BOOT.saved_lang || 'auto';
    const savedLang = (rawSaved === 'auto' || MESSAGES[rawSaved]) ? rawSaved : 'auto';
    return {
      source: BOOT.source || 'builtin',
      file: BOOT.file || '',
      code: (BOOT.code && MESSAGES[BOOT.code]) ? BOOT.code : getLang(),
      name: (BOOT.code && MESSAGES[BOOT.code]) ? (BOOT.name || '') : '',
      builtinLocales: Array.isArray(BOOT.builtin_locales) ? BOOT.builtin_locales : [],
      globalLocales: Array.isArray(BOOT.global_locales) ? BOOT.global_locales : [],
      savedLang,
      browserRawLang: getBrowserRawLang(),
    };
  }

  function t(key, vars = {}) {
    const lang = getLang();
    const dict = MESSAGES[lang] || MESSAGES.en;
    let text = dict[key] !== undefined ? dict[key] : (MESSAGES.en[key] !== undefined ? MESSAGES.en[key] : key);
    for (const [k, v] of Object.entries(vars)) {
      text = text.replaceAll(`{${k}}`, String(v));
    }
    return text;
  }

  function applyI18n() {
    const lang = getLang();
    document.documentElement.lang = lang === 'zh' ? 'zh-CN' : lang;
    document.querySelectorAll('[data-i18n]').forEach(el => {
      el.textContent = t(el.dataset.i18n);
    });
    document.querySelectorAll('[data-i18n-title]').forEach(el => {
      el.title = t(el.dataset.i18nTitle);
    });
    document.querySelectorAll('[data-i18n-placeholder]').forEach(el => {
      el.placeholder = t(el.dataset.i18nPlaceholder);
    });
    const protoEl = document.getElementById('proto-body');
    const toggleBtn = document.getElementById('proto-toggle-btn');
    const protoSub = document.getElementById('proto-sub');
    if (protoEl && toggleBtn) {
      const isCollapsed = protoEl.classList.contains('collapsed');
      toggleBtn.classList.toggle('collapsed', isCollapsed);
      const label = toggleBtn.disabled
        ? t('protoCollapseDisabled')
        : (isCollapsed ? t('protoExpand') : t('protoCollapse'));
      toggleBtn.title = label;
      toggleBtn.setAttribute('aria-label', label);
      if (protoSub) {
        const info = (window.codeDeskGemini && window.codeDeskGemini.getInfo()) || {};
        const projName = info.project
          || (document.getElementById('proj-name') && document.getElementById('proj-name').textContent)
          || 'project';
        const isRo = Boolean(info.readonly || document.body.classList.contains('readonly-mode'));
        if (isRo) {
          protoSub.textContent = isCollapsed ? t('protoSubReadonlyCollapsed', { project: projName }) : t('protoSubReadonly');
        } else {
          protoSub.textContent = isCollapsed ? t('protoSubCollapsed', { project: projName }) : t('protoSub');
        }
      }
    }
  }

  window.t = t;
  window.getLang = getLang;
  window.setLang = setLang;
  window.applyI18n = applyI18n;
  window.getBaseLocale = getBaseLocale;
  window.getI18nState = getI18nState;
  window.getBrowserRawLang = getBrowserRawLang;
})();