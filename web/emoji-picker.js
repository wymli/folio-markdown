/*
 * Date: 2026-12-17
 * Editor: weimingli (weimingli@chaocanshu.ai)
 * Model: gemini-4-neon
 * Agent: antigravity
 *
 * Description: 右下角常用 Emoji 悬浮按钮与快捷复制面板（原生 Popover + CSS Anchor Positioning）。
 */
import { getLocale, t } from './i18n.js';

const EMOJI_GROUPS = [
  {
    key: 'emoji.group.status',
    items: [
      ['✅', '已完成', 'Done'],
      ['❌', '失败 / 不支持', 'Failed'],
      ['⏳', '等待 / 进行中', 'Pending'],
      ['⚠️', '警告', 'Warning'],
      ['🔄', '处理中 / 同步', 'In Progress'],
      ['🚧', '施工中 / WIP', 'Work in Progress'],
      ['⏸️', '已暂停', 'Paused'],
      ['❓', '待确认', 'Question'],
    ],
  },
  {
    key: 'emoji.group.callout',
    items: [
      ['💡', '想法 / 提示', 'Idea / Tip'],
      ['📌', '重点 / 置顶', 'Pinned'],
      ['🔥', '热门 / 高优', 'Hot / Priority'],
      ['⭐', '推荐 / 精选', 'Star'],
      ['🎯', '目标', 'Target'],
      ['🚀', '发布 / 上线', 'Launch'],
      ['🎉', '完成 / 庆祝', 'Celebrate'],
      ['💬', '备注 / 讨论', 'Comment'],
    ],
  },
  {
    key: 'emoji.group.engineering',
    items: [
      ['🐛', '缺陷 / Bug', 'Bug'],
      ['🔧', '修复 / 调整', 'Fix'],
      ['⚙️', '配置 / 设置', 'Settings'],
      ['📦', '打包 / 依赖', 'Package'],
      ['🔒', '安全 / 加密', 'Security'],
      ['🔑', '密钥 / 鉴权', 'Auth / Key'],
      ['📝', '文档 / 记录', 'Docs / Notes'],
      ['📊', '数据 / 统计', 'Metrics'],
    ],
  },
  {
    key: 'emoji.group.indicator',
    items: [
      ['➡️', '流向 / 下一步', 'Arrow Right'],
      ['⬆️', '上升 / 升级', 'Arrow Up'],
      ['⬇️', '下降 / 降级', 'Arrow Down'],
      ['🔗', '链接', 'Link'],
      ['🟢', '正常 / 通过', 'Green'],
      ['🟡', '注意 / 观察', 'Yellow'],
      ['🔴', '异常 / 阻断', 'Red'],
      ['⚪', '未启用 / 未知', 'Neutral'],
    ],
  },
];

export function bindEmojiPicker(get, { canInsert, onSelect }) {
  const trigger = get('emoji-trigger');
  const panel = get('emoji-panel');
  const grid = get('emoji-groups');
  const hint = panel.querySelector('.emoji-panel-head span');

  function updateHint() {
    if (!hint) return;
    hint.textContent = canInsert() ? t('emoji.panelHintInsert') : t('emoji.panelHint');
  }

  function buildGroups() {
    const isEn = getLocale() === 'en';
    const fragment = document.createDocumentFragment();
    for (const group of EMOJI_GROUPS) {
      const section = document.createElement('section');
      section.className = 'emoji-group';

      const heading = document.createElement('div');
      heading.className = 'emoji-group-title';
      heading.textContent = t(group.key);
      section.append(heading);

      const list = document.createElement('div');
      list.className = 'emoji-grid';
      list.setAttribute('role', 'group');
      list.setAttribute('aria-label', t(group.key));

      for (const [glyph, zhLabel, enLabel] of group.items) {
        const label = isEn ? enLabel : zhLabel;
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'emoji-item';
        button.dataset.emoji = glyph;
        button.textContent = glyph;
        button.title = label;
        button.setAttribute('aria-label', label + ' ' + glyph);
        list.append(button);
      }

      section.append(list);
      fragment.append(section);
    }
    grid.replaceChildren(fragment);
    updateHint();
  }

  // 防止点击触发按钮或面板表情时抢走原位编辑输入框的焦点，确保可直接插入到光标处。
  trigger.addEventListener('mousedown', event => event.preventDefault());
  panel.addEventListener('mousedown', event => event.preventDefault());

  panel.addEventListener('beforetoggle', event => {
    if (event.newState === 'open') updateHint();
  });

  panel.addEventListener('toggle', event => {
    trigger.setAttribute('aria-expanded', String(event.newState === 'open'));
  });

  grid.addEventListener('click', event => {
    const button = event.target.closest('button.emoji-item');
    if (!button) return;
    const glyph = button.dataset.emoji;
    const rect = button.getBoundingClientRect();
    if (panel.matches(':popover-open')) panel.hidePopover();
    onSelect(glyph, rect);
  });

  buildGroups();

  return {
    refreshLocale: buildGroups,
    dismiss() {
      if (panel.matches(':popover-open')) panel.hidePopover();
    },
  };
}
