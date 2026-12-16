/*
 * Date: 2026-12-11
 * Editor: weimingli (weimingli@chaocanshu.ai)
 * Model: gpt-6.2-astra @xhigh
 * Agent: codex
 *
 * Description: 在隔离的 iframe 中渲染与 Folio 主题一致的 Mermaid 图表并精修 SVG 细节。
 */
const SVG_NS = 'http://www.w3.org/2000/svg';

const FALLBACK_COLORS = {
  light: {
    bg: '#ffffff', fg: '#202124', muted: '#62666c', line: '#eaebed',
    soft: '#f5f6f7', selected: '#ffffff', link: '#245eab', accent: '#306a58',
    heading: '#202124', highlight: '#306a58', error: '#a23628',
  },
  dark: {
    bg: '#1c1e22', fg: '#e7e8ea', muted: '#aeb3bc', line: '#373a41',
    soft: '#26292f', selected: '#41454d', link: '#90b9ef', accent: '#8ecdb6',
    heading: '#e7e8ea', highlight: '#8ecdb6', error: '#ffa99b',
  },
};

const DEFAULT_STYLE = {
  nodeRadius: 8,
  clusterRadius: 12,
  edgeLabelRadius: 6,
  curve: 'basis',
  clusterDashed: true,
  shadow: true,
  strokeWidth: 1.35,
  edgeWidth: 1.5,
};

const THEME_STYLES = {
  blueprint: { nodeRadius: 2, clusterRadius: 3, edgeLabelRadius: 2, curve: 'linear', shadow: false },
  terminal: { nodeRadius: 0, clusterRadius: 0, edgeLabelRadius: 0, curve: 'linear', shadow: false },
  lemon: { nodeRadius: 3, clusterRadius: 4, edgeLabelRadius: 3, clusterDashed: false, shadow: false, strokeWidth: 1.6 },
  seal: { nodeRadius: 4, clusterRadius: 6, edgeLabelRadius: 4, shadow: false },
  editorial: { nodeRadius: 3, clusterRadius: 4, edgeLabelRadius: 3, shadow: false },
  botanical: { nodeRadius: 10, clusterRadius: 14, edgeLabelRadius: 6 },
  obsidian: { nodeRadius: 4, clusterRadius: 6, edgeLabelRadius: 4 },
};

let pendingDiagram = Promise.resolve();

function parseHex(hex) {
  const clean = /^#([0-9a-f]{6})$/i.exec(hex || '')?.[1];
  if (!clean) return [128, 128, 128];
  return [
    parseInt(clean.slice(0, 2), 16),
    parseInt(clean.slice(2, 4), 16),
    parseInt(clean.slice(4, 6), 16),
  ];
}

function toHex(r, g, b) {
  return '#' + [r, g, b]
    .map(channel => Math.max(0, Math.min(255, Math.round(channel))).toString(16).padStart(2, '0'))
    .join('');
}

function srgbToLinear(channel) {
  const value = channel / 255;
  return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
}

function linearToSrgb(value) {
  const clamped = Math.max(0, Math.min(1, value));
  return (clamped <= 0.0031308 ? clamped * 12.92 : 1.055 * clamped ** (1 / 2.4) - 0.055) * 255;
}

function rgbToOklab(r, g, b) {
  const lr = srgbToLinear(r);
  const lg = srgbToLinear(g);
  const lb = srgbToLinear(b);
  const l = Math.cbrt(0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb);
  const m = Math.cbrt(0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb);
  const s = Math.cbrt(0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb);
  return [
    0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s,
  ];
}

function oklabToRgb(L, a, b) {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.2914855480 * b) ** 3;
  return [
    linearToSrgb(+4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s),
    linearToSrgb(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s),
    linearToSrgb(-0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s),
  ];
}

// 在 Oklab 空间混合颜色并回落至 sRGB 色域，避免中性色偏红或发灰。
function mixHex(first, second, ratio) {
  const [L1, a1, b1] = rgbToOklab(...parseHex(first));
  const [L2, a2, b2] = rgbToOklab(...parseHex(second));
  const t = 1 - ratio;
  return toHex(...oklabToRgb(L1 * ratio + L2 * t, a1 * ratio + a2 * t, b1 * ratio + b2 * t));
}

function getLuminance(hex) {
  const [r, g, b] = parseHex(hex).map(srgbToLinear);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function getContrastRatio(foreground, background) {
  const a = getLuminance(foreground);
  const b = getLuminance(background);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

function ensureContrast(color, background, target, minRatio) {
  if (getContrastRatio(color, background) >= minRatio) return color;
  for (let step = 1; step <= 8; step++) {
    const candidate = mixHex(target, color, step / 8);
    if (getContrastRatio(candidate, background) >= minRatio) return candidate;
  }
  return target;
}

function normalizeTheme(theme, darkFlag) {
  const dark = Boolean(theme?.dark ?? darkFlag);
  const fallback = dark ? FALLBACK_COLORS.dark : FALLBACK_COLORS.light;
  const name = theme?.name || 'auto';
  const fontFamily = theme?.fontFamily || "'Segoe UI', 'Noto Sans CJK SC', sans-serif";
  return {
    dark,
    name,
    fontFamily,
    colors: { ...fallback, ...(theme?.colors || {}) },
    style: { ...DEFAULT_STYLE, ...(THEME_STYLES[name] || {}) },
  };
}

function getOklabDistance(first, second) {
  const [L1, a1, b1] = rgbToOklab(...parseHex(first));
  const [L2, a2, b2] = rgbToOklab(...parseHex(second));
  return Math.hypot(L1 - L2, (a1 - a2) * 1.4, (b1 - b2) * 1.4);
}

function buildSeriesColors(colors, dark) {
  const candidates = dark
    ? [colors.accent, colors.link, colors.highlight, colors.error, '#d9b583', '#b8a2e0', '#8ac4c8', '#9ec49f', '#e09fa8', '#7fb4e0']
    : [colors.accent, colors.link, colors.highlight, colors.error, '#3b7f6b', '#b07232', '#6f59a8', '#2a7f96', '#b5526a', '#4f7d3a'];
  const picked = [];
  for (const raw of candidates) {
    const color = mixHex(raw, colors.bg, dark ? 0.8 : 0.86);
    if (picked.every(existing => getOklabDistance(existing, color) > 0.14)) {
      picked.push(color);
    }
    if (picked.length === 8) break;
  }
  return picked;
}

function buildPalette(resolved) {
  const { dark, name, colors } = resolved;
  const nodeBkg = dark
    ? mixHex(colors.soft, colors.selected, 0.74)
    : colors.selected;
  const rawNodeBorder = name === 'lemon'
    ? mixHex(colors.heading, colors.accent, 0.75)
    : mixHex(colors.accent, colors.line, dark ? 0.46 : 0.38);
  const nodeBorder = ensureContrast(rawNodeBorder, nodeBkg, colors.muted, dark ? 1.85 : 1.6);
  const clusterBkg = dark
    ? mixHex(colors.soft, colors.bg, 0.44)
    : mixHex(colors.soft, colors.bg, 0.56);
  const clusterBorder = ensureContrast(mixHex(colors.muted, colors.line, 0.46), clusterBkg, colors.muted, dark ? 1.7 : 1.5);
  const clusterTitle = ensureContrast(mixHex(colors.accent, colors.heading, 0.55), clusterBkg, colors.heading, 4.5);
  const lineColor = ensureContrast(mixHex(colors.muted, colors.fg, 0.72), colors.bg, colors.fg, 3.0);
  const edgeLabelBkg = colors.bg;
  const edgeLabelBorder = 'none';
  const edgeLabelText = ensureContrast(mixHex(colors.muted, colors.fg, 0.72), clusterBkg, colors.fg, 4.5);
  const secondaryBkg = mixHex(colors.soft, nodeBkg, 0.65);
  const noteBkg = mixHex(colors.highlight, colors.bg, dark ? 0.16 : 0.11);
  const noteBorder = ensureContrast(mixHex(colors.highlight, colors.line, 0.56), noteBkg, colors.accent, 1.8);
  const activationBkg = mixHex(colors.accent, colors.bg, dark ? 0.24 : 0.15);
  const series = buildSeriesColors(colors, dark);

  return {
    bg: colors.bg,
    fg: colors.fg,
    muted: colors.muted,
    line: colors.line,
    soft: colors.soft,
    accent: colors.accent,
    link: colors.link,
    heading: colors.heading,
    error: colors.error,
    nodeBkg,
    nodeBorder,
    clusterBkg,
    clusterBorder,
    clusterTitle,
    lineColor,
    edgeLabelBkg,
    edgeLabelBorder,
    edgeLabelText,
    secondaryBkg,
    noteBkg,
    noteBorder,
    activationBkg,
    shadowColor: dark ? '#000000' : mixHex(colors.fg, '#000000', 0.4),
    shadowOpacity: dark ? '0.28' : '0.07',
    series,
  };
}

function buildThemeCss(palette, style, fontFamily) {
  const clusterDash = style.clusterDashed ? 'stroke-dasharray: 5 4;' : '';
  return [
    `svg { font-family: ${fontFamily}; background: transparent; }`,
    `:where(.label, .nodeLabel, .cluster-label text, .edgeLabel text, text) { font-family: ${fontFamily}; }`,
    `:where(.node rect, .node circle, .node ellipse, .node polygon, .node path) { stroke-width: ${style.strokeWidth}px; }`,
    `:where(.node .label text, .nodeLabel) { font-size: 13.5px; font-weight: 500; fill: ${palette.fg}; }`,
    `:where(.cluster rect) { fill: ${palette.clusterBkg}; stroke: ${palette.clusterBorder}; stroke-width: 1.2px; ${clusterDash} }`,
    `:where(.cluster-label text) { font-size: 13px; font-weight: 600; fill: ${palette.clusterTitle}; }`,
    `:where(.flowchart-link, .edgePath .path, .relation, .transition) { stroke: ${palette.lineColor}; stroke-width: ${style.edgeWidth}px; stroke-linecap: round; stroke-linejoin: round; }`,
    `:where(.marker, marker path) { fill: ${palette.lineColor}; stroke: ${palette.lineColor}; }`,
    `:where(.edgeLabel) { background-color: transparent; }`,
    `:where(.edgeLabel rect, .edgeLabel rect.folio-edge-bg) { opacity: 1; fill: ${palette.edgeLabelBkg}; stroke: none; }`,
    `:where(.edgeLabel text) { font-size: 12px; font-weight: 450; fill: ${palette.edgeLabelText}; }`,
    `:where(.actor) { fill: ${palette.nodeBkg}; stroke: ${palette.nodeBorder}; stroke-width: ${style.strokeWidth}px; }`,
    `:where(text.actor > tspan) { fill: ${palette.fg}; font-weight: 500; }`,
    `:where(.actor-line) { stroke: ${palette.clusterBorder}; stroke-width: 1.2px; stroke-dasharray: 4 3; }`,
    `:where(.messageLine0, .messageLine1) { stroke: ${palette.lineColor}; stroke-width: ${style.edgeWidth}px; }`,
    `:where(.messageText) { fill: ${palette.fg}; font-size: 13px; }`,
    `:where(.note) { fill: ${palette.noteBkg}; stroke: ${palette.noteBorder}; stroke-width: 1.2px; }`,
    `:where(.noteText > tspan) { fill: ${palette.fg}; font-size: 12.5px; }`,
    `:where(.loopLine) { stroke: ${palette.clusterBorder}; stroke-width: 1.2px; stroke-dasharray: 4 3; }`,
    `:where(.labelBox) { fill: ${palette.soft}; stroke: ${palette.clusterBorder}; stroke-width: 1.1px; }`,
    `:where(.labelText, .loopText, .loopText > tspan) { fill: ${palette.clusterTitle}; font-weight: 600; }`,
    `:where(.er.entityBox) { fill: ${palette.nodeBkg}; stroke: ${palette.nodeBorder}; stroke-width: ${style.strokeWidth}px; }`,
    `:where(.er.entityLabel) { fill: ${palette.fg}; font-weight: 600; }`,
    `:where(.er.relationshipLabelBox) { opacity: 1; fill: ${palette.bg}; stroke: none; }`,
    `:where(.er.relationshipLabel) { fill: ${palette.edgeLabelText}; font-size: 12px; }`,
    `:where(g.classGroup rect) { fill: ${palette.nodeBkg}; stroke: ${palette.nodeBorder}; stroke-width: ${style.strokeWidth}px; }`,
    `:where(g.classGroup line) { stroke: ${palette.line}; }`,
    `:where(.statediagram-state rect.basic) { fill: ${palette.nodeBkg}; stroke: ${palette.nodeBorder}; stroke-width: ${style.strokeWidth}px; }`,
    `:where(.statediagram-cluster rect) { fill: ${palette.clusterBkg}; stroke: ${palette.clusterBorder}; stroke-width: 1.2px; }`,
    `:where(.pieTitleText, .titleText) { fill: ${palette.heading}; font-weight: 600; }`,
  ].join('\n');
}

function buildMermaidConfig(resolved, palette) {
  const { dark, fontFamily, style } = resolved;
  const s = palette.series;
  const themeVariables = {
    darkMode: dark,
    fontFamily,
    fontSize: '14px',
    background: palette.bg,
    primaryColor: palette.nodeBkg,
    primaryTextColor: palette.fg,
    primaryBorderColor: palette.nodeBorder,
    secondaryColor: palette.secondaryBkg,
    secondaryTextColor: palette.fg,
    secondaryBorderColor: palette.clusterBorder,
    tertiaryColor: palette.clusterBkg,
    tertiaryTextColor: palette.fg,
    tertiaryBorderColor: palette.clusterBorder,
    lineColor: palette.lineColor,
    textColor: palette.fg,
    mainBkg: palette.nodeBkg,
    nodeBkg: palette.nodeBkg,
    nodeBorder: palette.nodeBorder,
    nodeTextColor: palette.fg,
    clusterBkg: palette.clusterBkg,
    clusterBorder: palette.clusterBorder,
    defaultLinkColor: palette.lineColor,
    arrowheadColor: palette.lineColor,
    titleColor: palette.clusterTitle,
    edgeLabelBackground: palette.edgeLabelBkg,
    actorBkg: palette.nodeBkg,
    actorBorder: palette.nodeBorder,
    actorTextColor: palette.fg,
    actorLineColor: palette.clusterBorder,
    signalColor: palette.lineColor,
    signalTextColor: palette.fg,
    labelBoxBkgColor: palette.soft,
    labelBoxBorderColor: palette.clusterBorder,
    labelTextColor: palette.clusterTitle,
    loopTextColor: palette.clusterTitle,
    noteBkgColor: palette.noteBkg,
    noteBorderColor: palette.noteBorder,
    noteTextColor: palette.fg,
    activationBkgColor: palette.activationBkg,
    activationBorderColor: palette.accent,
    sequenceNumberColor: palette.bg,
    attributeBackgroundColorOdd: palette.nodeBkg,
    attributeBackgroundColorEven: palette.clusterBkg,
    sectionBkgColor: palette.clusterBkg,
    altSectionBkgColor: palette.bg,
    sectionBkgColor2: palette.soft,
    gridColor: palette.line,
    taskBkgColor: palette.activationBkg,
    taskBorderColor: palette.accent,
    activeTaskBkgColor: s[1],
    activeTaskBorderColor: palette.link,
    doneTaskBkgColor: palette.soft,
    doneTaskBorderColor: palette.clusterBorder,
    critBkgColor: palette.error,
    critBorderColor: palette.error,
    todayLineColor: palette.accent,
    taskTextColor: palette.fg,
    taskTextDarkColor: palette.fg,
    taskTextOutsideColor: palette.fg,
    pieTitleTextColor: palette.heading,
    pieLegendTextColor: palette.fg,
    pieSectionTextColor: dark ? palette.bg : '#ffffff',
    pieStrokeColor: palette.bg,
    pieStrokeWidth: '2px',
    pieOuterStrokeColor: palette.line,
    pieOuterStrokeWidth: '1px',
    pieOpacity: '0.92',
    commitLabelColor: palette.fg,
    commitLabelBackground: palette.edgeLabelBkg,
    tagLabelColor: palette.fg,
    tagLabelBackground: palette.noteBkg,
    tagLabelBorder: palette.noteBorder,
  };

  for (let i = 0; i < 12; i++) {
    themeVariables['pie' + (i + 1)] = s[i % s.length];
    themeVariables['cScale' + i] = s[i % s.length];
  }
  for (let i = 0; i < 8; i++) {
    themeVariables['git' + i] = s[i % s.length];
    themeVariables['gitBranchLabel' + i] = dark ? palette.bg : '#ffffff';
  }

  return {
    startOnLoad: false,
    securityLevel: 'strict',
    theme: 'base',
    themeVariables,
    themeCSS: buildThemeCss(palette, style, fontFamily),
    htmlLabels: false,
    suppressErrorRendering: true,
    flowchart: {
      htmlLabels: false,
      curve: style.curve,
      padding: 18,
      nodeSpacing: 46,
      rankSpacing: 66,
      diagramPadding: 16,
    },
    sequence: {
      actorMargin: 52,
      messageMargin: 38,
      boxMargin: 12,
      boxTextMargin: 8,
      noteMargin: 12,
      diagramMarginX: 16,
      diagramMarginY: 16,
      actorFontFamily: fontFamily,
      noteFontFamily: fontFamily,
      messageFontFamily: fontFamily,
      actorFontSize: 13.5,
      messageFontSize: 13,
      noteFontSize: 12.5,
    },
    er: {
      diagramPadding: 16,
      entityPadding: 14,
      fontSize: 13,
    },
    state: {
      padding: 10,
      radius: style.nodeRadius,
    },
    class: {
      htmlLabels: false,
      diagramPadding: 16,
      padding: 10,
    },
  };
}

function createSvgElement(tag, attrs) {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [key, value] of Object.entries(attrs || {})) {
    el.setAttribute(key, String(value));
  }
  return el;
}

function ensureShadowFilter(svg, id, palette) {
  let defs = svg.querySelector('defs');
  if (!defs) {
    defs = createSvgElement('defs');
    svg.prepend(defs);
  }
  const filterId = 'folio-shadow-' + id;
  const filter = createSvgElement('filter', {
    id: filterId,
    x: '-12%',
    y: '-12%',
    width: '124%',
    height: '136%',
  });
  filter.append(createSvgElement('feDropShadow', {
    dx: '0',
    dy: '1.5',
    stdDeviation: '2.2',
    'flood-color': palette.shadowColor,
    'flood-opacity': palette.shadowOpacity,
  }));
  defs.append(filter);
  return 'url(#' + filterId + ')';
}

function getSafeBBox(element) {
  try {
    const box = element.getBBox();
    if (Number.isFinite(box.width) && Number.isFinite(box.height)) return box;
  } catch { /* 非渲染元素无法测量边界。 */ }
  return null;
}

function polishMultilineText(textEl, lineHeightEm) {
  const tspans = Array.from(textEl.querySelectorAll('tspan'));
  if (tspans.length <= 1) return false;
  for (let i = 1; i < tspans.length; i++) {
    tspans[i].setAttribute('dy', lineHeightEm + 'em');
  }
  return true;
}

function polishNodes(svg, style, shadowUrl) {
  for (const node of svg.querySelectorAll('.node')) {
    const rect = node.querySelector(':scope > rect.basic, :scope > rect.label-container');
    if (rect) {
      const currentRx = Number(rect.getAttribute('rx') || 0);
      if (currentRx === 0 && style.nodeRadius > 0) {
        rect.setAttribute('rx', String(style.nodeRadius));
        rect.setAttribute('ry', String(style.nodeRadius));
      }
      if (shadowUrl) rect.setAttribute('filter', shadowUrl);

      const labelGroup = node.querySelector(':scope > g.label');
      const text = labelGroup?.querySelector('text');
      if (text && polishMultilineText(text, 1.2)) {
        const textBox = getSafeBBox(text);
        const rectH = Number(rect.getAttribute('height') || 0);
        const rectW = Number(rect.getAttribute('width') || 0);
        if (textBox && rectH > 0) {
          const minHeight = textBox.height + 18;
          if (minHeight > rectH) {
            const nextH = Math.ceil(minHeight);
            rect.setAttribute('height', String(nextH));
            rect.setAttribute('y', String(-nextH / 2));
          }
          const minWidth = textBox.width + 26;
          if (minWidth > rectW) {
            const nextW = Math.ceil(minWidth);
            rect.setAttribute('width', String(nextW));
            rect.setAttribute('x', String(-nextW / 2));
          }
          const offsetX = -(textBox.x + textBox.width / 2);
          const offsetY = -(textBox.y + textBox.height / 2);
          labelGroup.setAttribute('transform', `translate(${offsetX}, ${offsetY})`);
        }
      }
    }
  }

  const secondaryRadius = Math.min(style.nodeRadius, 6);
  for (const rect of svg.querySelectorAll('rect.actor, g.classGroup rect, rect.er.entityBox, g.statediagram-state > rect.basic')) {
    if (secondaryRadius > 0) {
      rect.setAttribute('rx', String(secondaryRadius));
      rect.setAttribute('ry', String(secondaryRadius));
    }
    if (shadowUrl && rect.matches('rect.actor, g.statediagram-state > rect.basic')) {
      rect.setAttribute('filter', shadowUrl);
    }
  }
}

function getClusterBounds(svg) {
  const boxes = [];
  for (const cluster of svg.querySelectorAll('.cluster')) {
    const rect = cluster.querySelector(':scope > rect');
    if (!rect) continue;
    const x = Number(rect.getAttribute('x'));
    const y = Number(rect.getAttribute('y'));
    const width = Number(rect.getAttribute('width'));
    const height = Number(rect.getAttribute('height'));
    if ([x, y, width, height].every(Number.isFinite)) {
      boxes.push({ x, y, right: x + width, bottom: y + height });
    }
  }
  return boxes;
}

function getTranslatePoint(element) {
  const match = /translate\(\s*([-\d.]+)[,\s]+([-\d.]+)\s*\)/.exec(element.getAttribute('transform') || '');
  if (!match) return null;
  return { x: Number(match[1]), y: Number(match[2]) };
}

function polishEdgeLabels(svg, palette, style) {
  const clusters = getClusterBounds(svg);
  for (const edgeLabel of svg.querySelectorAll('.edgeLabel')) {
    const labelGroup = edgeLabel.querySelector(':scope > g.label');
    const text = labelGroup?.querySelector('text');
    if (!text || !text.textContent.trim()) continue;

    text.setAttribute('text-anchor', 'middle');
    for (const tspan of text.querySelectorAll('tspan')) {
      tspan.setAttribute('x', '0');
    }
    polishMultilineText(text, 1.2);

    const textBox = getSafeBBox(text);
    if (!textBox || textBox.width <= 0) continue;

    // 把文本几何中心锚定在连线中点，避免多行与中英文标签偏离连线。
    const shiftX = -(textBox.x + textBox.width / 2);
    const shiftY = -(textBox.y + textBox.height / 2);
    labelGroup.setAttribute('transform', `translate(${shiftX}, ${shiftY})`);

    const center = getTranslatePoint(edgeLabel);
    const inCluster = center && clusters.some(
      box => center.x >= box.x && center.x <= box.right && center.y >= box.y && center.y <= box.bottom,
    );

    let rect = labelGroup.querySelector(':scope > rect');
    if (!rect) {
      rect = createSvgElement('rect');
      labelGroup.prepend(rect);
    }
    const padX = 7;
    const padY = 3;
    rect.setAttribute('class', 'folio-edge-bg');
    rect.setAttribute('x', String(textBox.x - padX));
    rect.setAttribute('y', String(textBox.y - padY));
    rect.setAttribute('width', String(textBox.width + padX * 2));
    rect.setAttribute('height', String(textBox.height + padY * 2));
    rect.setAttribute('rx', String(Math.min(style.edgeLabelRadius, 4)));
    rect.setAttribute('ry', String(Math.min(style.edgeLabelRadius, 4)));
    rect.setAttribute('style', `fill: ${inCluster ? palette.clusterBkg : palette.bg}; stroke: none;`);
  }

  for (const relBox of svg.querySelectorAll('rect.er.relationshipLabelBox')) {
    const x = Number(relBox.getAttribute('x'));
    const y = Number(relBox.getAttribute('y'));
    const width = Number(relBox.getAttribute('width'));
    const height = Number(relBox.getAttribute('height'));
    if ([x, y, width, height].every(Number.isFinite)) {
      relBox.setAttribute('x', String(x - 4));
      relBox.setAttribute('y', String(y - 2));
      relBox.setAttribute('width', String(width + 8));
      relBox.setAttribute('height', String(height + 4));
    }
    if (style.edgeLabelRadius > 0) {
      relBox.setAttribute('rx', String(Math.min(style.edgeLabelRadius, 4)));
      relBox.setAttribute('ry', String(Math.min(style.edgeLabelRadius, 4)));
    }
  }
}

function polishClusters(svg, style) {
  for (const cluster of svg.querySelectorAll('.cluster')) {
    const rect = cluster.querySelector(':scope > rect');
    if (!rect) continue;
    if (style.clusterRadius > 0) {
      rect.setAttribute('rx', String(style.clusterRadius));
      rect.setAttribute('ry', String(style.clusterRadius));
    }

    const label = cluster.querySelector(':scope > .cluster-label');
    if (!label) continue;
    const rectY = Number(rect.getAttribute('y'));
    const rectH = Number(rect.getAttribute('height'));
    const labelPoint = getTranslatePoint(label);
    if (!Number.isFinite(rectY) || !Number.isFinite(rectH) || !labelPoint) continue;

    // 向上扩展容器顶边并上移标题，使标题上下留白均衡且不挤压首节点。
    const extraTop = 14;
    const extraBottom = 6;
    rect.setAttribute('y', String(rectY - extraTop));
    rect.setAttribute('height', String(rectH + extraTop + extraBottom));
    label.setAttribute('transform', `translate(${labelPoint.x}, ${labelPoint.y - 5})`);
  }
}

function expandViewBox(svg, padding) {
  const raw = svg.getAttribute('viewBox');
  if (!raw) return 0;
  const parts = raw.trim().split(/[\s,]+/).map(Number);
  if (parts.length !== 4 || parts.some(value => !Number.isFinite(value))) return 0;

  const [vx, vy, vw, vh] = parts;
  let minX = vx;
  let minY = vy;
  let maxX = vx + vw;
  let maxY = vy + vh;

  const contentBox = getSafeBBox(svg);
  if (contentBox && contentBox.width > 0 && contentBox.height > 0) {
    minX = Math.min(minX, contentBox.x - padding);
    minY = Math.min(minY, contentBox.y - padding);
    maxX = Math.max(maxX, contentBox.x + contentBox.width + padding);
    maxY = Math.max(maxY, contentBox.y + contentBox.height + padding);
  }

  const width = Math.ceil(maxX - minX);
  const height = Math.ceil(maxY - minY);
  svg.setAttribute('viewBox', `${Math.floor(minX)} ${Math.floor(minY)} ${width} ${height}`);
  svg.setAttribute('width', String(width));
  svg.setAttribute('height', String(height));
  svg.style.removeProperty('max-width');
  return width;
}

function polishSvg(svgMarkup, id, palette, style) {
  const host = document.createElement('div');
  host.style.cssText = 'position:fixed;left:-9999px;top:0;visibility:hidden;pointer-events:none;';
  host.innerHTML = svgMarkup;
  document.body.append(host);
  try {
    const svg = host.querySelector('svg');
    if (!svg) return { svg: svgMarkup, width: 0 };
    if (!svg.getAttribute('xmlns')) svg.setAttribute('xmlns', SVG_NS);
    const shadowUrl = style.shadow ? ensureShadowFilter(svg, id, palette) : null;
    polishNodes(svg, style, shadowUrl);
    polishClusters(svg, style);
    polishEdgeLabels(svg, palette, style);
    const width = expandViewBox(svg, 12);
    const serialized = new XMLSerializer().serializeToString(svg);
    return { svg: serialized, width };
  } finally {
    host.remove();
  }
}

async function renderDiagram({ text, dark, theme, id }, port) {
  try {
    const resolved = normalizeTheme(theme, dark);
    const palette = buildPalette(resolved);
    // 让 iframe 的测量环境使用与正文一致的字体，保证 SVG 文本边界准确。
    document.body.style.fontFamily = resolved.fontFamily;
    document.body.style.fontSize = '14px';
    mermaid.initialize(buildMermaidConfig(resolved, palette));
    const { svg } = await mermaid.render('folio-diagram-' + id, text);
    const result = polishSvg(svg, id, palette, resolved.style);
    port.postMessage(result);
  } catch (error) {
    port.postMessage({ error: error.message || String(error) });
  } finally {
    port.close();
  }
}

window.addEventListener('message', event => {
  if (event.source !== parent || !event.ports[0]) return;
  pendingDiagram = pendingDiagram.then(() => renderDiagram(event.data, event.ports[0]));
});
