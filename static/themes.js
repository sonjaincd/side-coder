(function (global) {
  'use strict';

  const THEMES = [
    // 莫兰迪暗色系（沉稳耐看）
    { id: 'morandi-slate', group: 'morandi', nameZh: '雾霭蓝', nameEn: 'Mist Blue', accent: '#6d9dc5', rgb: '109, 157, 197' },
    { id: 'morandi-sage', group: 'morandi', nameZh: '灰豆绿', nameEn: 'Sage Green', accent: '#7fa88b', rgb: '127, 168, 139' },
    { id: 'morandi-terracotta', group: 'morandi', nameZh: '陶土红', nameEn: 'Terracotta', accent: '#c48375', rgb: '196, 131, 117' },
    { id: 'morandi-plum', group: 'morandi', nameZh: '烟熏紫', nameEn: 'Smoky Plum', accent: '#9e84b8', rgb: '158, 132, 184' },
    { id: 'morandi-ochre', group: 'morandi', nameZh: '古籍褐', nameEn: 'Parchment', accent: '#c2a46d', rgb: '194, 164, 109' },
    // 宝石霓虹暗色系（高辨识度）
    { id: 'gem-sapphire', group: 'gem', nameZh: '深海蓝', nameEn: 'Sapphire', accent: '#38bdf8', rgb: '56, 189, 248' },
    { id: 'gem-emerald', group: 'gem', nameZh: '翡翠绿', nameEn: 'Emerald', accent: '#34d399', rgb: '52, 211, 153' },
    { id: 'gem-amethyst', group: 'gem', nameZh: '电光紫', nameEn: 'Amethyst', accent: '#c084fc', rgb: '192, 132, 252' },
    { id: 'gem-crimson', group: 'gem', nameZh: '绯红', nameEn: 'Crimson', accent: '#fb7185', rgb: '251, 113, 133' },
    { id: 'gem-amber', group: 'gem', nameZh: '琥珀金', nameEn: 'Amber', accent: '#fbbf24', rgb: '251, 191, 36' },
  ];

  const DEPTHS = {
    light: {
      id: 'light',
      nameZh: '轻度',
      nameEn: 'Light',
      sidebarAlpha: 0.07,
      sidebarBorderAlpha: 0.22,
      activeAlpha: 0.16,
      cardBgAlpha: 0.05,
      cardBorderAlpha: 0.28,
    },
    medium: {
      id: 'medium',
      nameZh: '中度',
      nameEn: 'Medium',
      sidebarAlpha: 0.14,
      sidebarBorderAlpha: 0.34,
      activeAlpha: 0.24,
      cardBgAlpha: 0.10,
      cardBorderAlpha: 0.42,
    },
    deep: {
      id: 'deep',
      nameZh: '浓郁',
      nameEn: 'Deep',
      sidebarAlpha: 0.23,
      sidebarBorderAlpha: 0.48,
      activeAlpha: 0.34,
      cardBgAlpha: 0.17,
      cardBorderAlpha: 0.58,
    },
  };

  function hashProjectName(name) {
    const str = String(name || 'project');
    let h = 2166136261;
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return Math.abs(h) % THEMES.length;
  }

  function resolveTheme(themeId, projectName) {
    if (themeId) {
      const found = THEMES.find(t => t.id === themeId);
      if (found) return found;
    }
    return THEMES[hashProjectName(projectName)];
  }

  function resolveDepth(depthId) {
    return DEPTHS[depthId] || DEPTHS.light;
  }

  function buildFaviconDataUrl(accentColor, enabled) {
    const accent = enabled && accentColor ? accentColor : '#00E5FF';
    const border = enabled && accentColor ? accentColor : '#253042';
    const svg =
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128">' +
      '<rect x="4" y="4" width="120" height="120" rx="24" fill="#141923" stroke="' + border + '" stroke-width="4"/>' +
      '<path fill="none" stroke="' + accent + '" stroke-width="10" stroke-linecap="square" stroke-linejoin="miter" d="M46 28H26V100H46"/>' +
      '<path fill="none" stroke="#FFFFFF" stroke-width="10" stroke-linecap="square" stroke-linejoin="miter" d="M64 28L42 52L66 76L46 100"/>' +
      '<path fill="none" stroke="' + accent + '" stroke-width="10" stroke-linecap="square" stroke-linejoin="miter" d="M66 52L90 76L66 100"/>' +
      '<line x1="84" y1="100" x2="104" y2="100" stroke="#FFFFFF" stroke-width="10" stroke-linecap="square"/>' +
      '</svg>';
    return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
  }

  function applyFavicon(accentColor, enabled) {
    let link = document.querySelector('link[rel="icon"]');
    if (!link) {
      link = document.createElement('link');
      link.rel = 'icon';
      document.head.appendChild(link);
    }
    link.type = 'image/svg+xml';
    link.href = buildFaviconDataUrl(accentColor, enabled);
  }

  global.SideCoderThemes = {
    THEMES,
    DEPTHS,
    resolveTheme,
    resolveDepth,
    buildFaviconDataUrl,
    applyFavicon,
  };
})(window);