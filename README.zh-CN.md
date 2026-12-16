<!--
Date: 2026-12-16
Editor: weimingli (weimingli@chaocanshu.ai)
Model: gemini-4-neon
Agent: antigravity

Description: Folio Markdown 的中文安装、编辑、主题与 GitLab 语法兼容性说明。
-->
# Folio Markdown

[English](README.md) | 简体中文

[![VS Code Marketplace](https://img.shields.io/visual-studio-marketplace/v/weimingli.folio-markdown?label=VS%20Code%20Marketplace&color=1a3930)](https://marketplace.visualstudio.com/items?itemName=weimingli.folio-markdown)
[![Open VSX](https://img.shields.io/open-vsx/v/weimingli/folio-markdown?label=Open%20VSX&color=2b5b84)](https://open-vsx.org/extension/weimingli/folio-markdown)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

适用于 VS Code 1.100 及以上版本的本地 Markdown 预览与就地编辑器（兼容 GitLab Flavored Markdown）。提供紧凑阅读排版、20 套明暗主题、主题化 Mermaid 图表与内置渲染/源码 Diff 视图。

[VS Code Marketplace](https://marketplace.visualstudio.com/items?itemName=weimingli.folio-markdown) · [Open VSX](https://open-vsx.org/extension/weimingli/folio-markdown) · [GLFM 官方语法](https://docs.gitlab.com/user/markdown/) · [GLFM 兼容性](#gitlab-语法兼容性)

## 界面预览

**阅读排版与主题化 Mermaid 图表**：内置 20 套经典与创意明暗主题，正文、表格、代码块、提示块与 Mermaid 图表自动同步配色。

![暖白纸张主题下的阅读视图与主题化 Mermaid 架构图](docs/screenshots/overview-mermaid.png)

**深色主题与划词格式化**：双击原位编辑正文与表格，划选文本快速切换加粗、斜体、下划线、删除线与行内代码，支持 KaTeX 数学公式。

![黑曜鎏金主题下的表格与划词行内格式化工具栏](docs/screenshots/dark-inline-format.png)

**内置渲染级 Diff 与图表对比**：无需切换原生 Diff，支持在「渲染」与「源码」间切换对比 `Git HEAD` 或已保存版本，段落词级高亮、表格单元格与 Mermaid 变更前后一目了然。

![雾蓝主题下的渲染级 Diff 与 Mermaid 变更对比](docs/screenshots/diff-rendered.png)

## 安装与更新

### 从插件市场安装（推荐）

- **VS Code Marketplace**：在 VS Code 扩展视图搜索 **Folio Markdown**（`weimingli.folio-markdown`），访问 [Marketplace 页面](https://marketplace.visualstudio.com/items?itemName=weimingli.folio-markdown)，或运行：
  ```sh
  code --install-extension weimingli.folio-markdown
  ```
- **Open VSX Registry（Cursor、Windsurf、VSCodium、Trae、Antigravity 等兼容 IDE）**：在扩展视图搜索 **Folio Markdown**，或访问 [Open VSX 页面](https://open-vsx.org/extension/weimingli/folio-markdown) 安装。

### 手动安装 VSIX

1. 从 [GitHub Releases](https://github.com/wymli/folio-markdown/releases) 下载 `folio-markdown.vsix`（或从源码运行 `npm ci && npm run package` 打包，需要 Node.js 22+）。
2. 在 VS Code 按 `F1`，运行 `Extensions: Install from VSIX...` 并选择安装包。
3. 在扩展视图搜索 `@installed folio` 确认版本号。

### 脚本批量安装

在项目根目录运行以下命令（需要 Python 3.8+），默认安装到当前账号下检测到的所有兼容 IDE，并逐一验证版本号：

```sh
python3 scripts/install.py
```

Windows 可使用 `py -3 scripts/install.py`。

| 需要执行的操作 | 命令 |
| --- | --- |
| 查看检测到的 IDE、CLI 和扩展目录 | `python3 scripts/install.py --list` |
| 只安装到 VS Code | `python3 scripts/install.py --target vscode` |
| 安装到其他兼容 IDE | `python3 scripts/install.py --cli "/path/to/ide-cli"` |
| 安装到自定义扩展目录 | `python3 scripts/install.py --cli "/path/to/ide-cli" --extensions-dir "/path/to/extensions"` |
| 使用指定版本的安装包 | `python3 scripts/install.py --target vscode --vsix "/path/to/folio-markdown.vsix"` |

通过 VSIX 或脚本更新完成后，按 `F1` 运行 `Developer: Reload Window` 使新版生效。

## 开始使用

1. 从 Explorer 打开 `.md`、`.MD`、`.markdown` 或 `.mdown` 文件。顶部出现「渲染」「源码」与「编辑全文」即已进入 Folio。
2. 双击正文、标题、列表项或表格单元格即可原位编辑（`Enter` 完成，`Shift+Enter` 换行）。点击块旁铅笔编辑整块源码，点击「编辑全文」打开分屏，按 `Ctrl+S`（macOS 为 `⌘+S`）保存。
3. 点击「源码」可切换到原生文本编辑器；点击编辑器右上角的折页预览图标，或按 `F1` 运行 `Folio Markdown: 打开渲染编辑器` 返回 Folio。

如果双击 `.md` 默认进入其他编辑器，按 `F1` 运行 `View: Reopen Editor With...` → `Configure default editor` → 选择「Folio Markdown」。

## 编辑与核心能力

| 操作 | 方式 |
| --- | --- |
| 修改段落、标题或列表项 | 双击正文、标题、行内代码、链接或列表项原位编辑，光标定位到双击处；`Enter` 完成，`Shift+Enter` 换行。编号、复选框和子列表保持原位 |
| 划词行内格式化 | 划选正文、标题、列表项、提示块或表格单元格内的文字，点击悬浮栏的「加粗」「斜体」「下划线」「删除线」「代码」切换格式，支持 `Ctrl+Z` 撤销 |
| 移动、复制与删除块/章节 | 悬停在任意内容块或标题上，点击左侧「⋯」可上移、下移、复制一份、复制原始 Markdown 或删除当前块/本节（悬停删除会高亮预览范围） |
| 编辑整块或本节源码 | 点击左侧铅笔在原位展开整块或整节（含子章节）的 Markdown，`Ctrl+Enter`（macOS 为 `⌘+Enter`）完成 |
| 编辑多块选区 | 拖选多个连续内容块，点击「编辑选区」，自动扩展至首尾完整块一并编辑 |
| 插入内容块 | 悬停在目标块或空隙处，插入原始 Markdown、表格、列表、折叠块或提示块 |
| 操作 Markdown 表格 | 双击编辑单元格（`Shift+Enter` 写入 `<br>`），单击复制单元格文字；通过行首「⋯」、表头「⋮」、右键菜单或键盘方向键插入/删除行列 |
| 操作 JSON / HTML 表格 | 点击表格上方「编辑 JSON」「编辑 HTML」在原位编辑源码；`json:table` 支持排序、筛选与 Markdown 单元格渲染 |
| 查看变更 Diff | 点击顶部「查看 Diff」对比 `Git HEAD` 或已保存版本，支持「渲染 / 源码」切换、「仅看变更」折叠与逐处跳转，`Esc` 退出 |
| 分屏编辑全文 | 点击「编辑全文」开启上下或左右分屏，支持拖动分隔线并按方向分别记住比例 |
| 修改任务状态 | 直接点击 Task List 复选框切换完成状态 |
| 撤销、重做与同步 | 与原生视图共享 VS Code `TextDocument`，保留目标以外的源码、换行符和完整撤销历史 |

### 粘贴、复制与删除图片

- **粘贴图片**：在渲染视图、原位编辑、表格单元格或分屏中按 `Ctrl+V`（macOS 为 `⌘+V`）即可粘贴截图或 PNG/JPEG 文件。可通过 `folio.imagePaste.directory` 在 `perFile`（默认：`docs/assets/文档名/YYYYMMDDhhmmss.png`）与 `shared`（`docs/assets/YYYYMMDDhhmmss.png`）间切换。
- **复制与删除**：悬停图片右上角提供「复制」与「删除」。选择「删除图片及引用」前会扫描整个工作区引用，无其他引用时移至 Folio 回收站。
- **恢复图片**：在同一工作区按 `F1` 执行 `Folio Markdown: 恢复图片` 可按原路径找回文件。

### 一键优化

点击工具栏「一键优化」按规则处理全文并清理未引用图片（按 `Ctrl+Z` / `⌘+Z` 可撤销，输入与保存时不自动触发）：

| 默认规则 | 优化前 | 优化后 |
| --- | --- | --- |
| 统一括号（`folio.optimize.brackets`） | `【变更记录】` | `「变更记录」` |
| 调整中英文间距（`folio.optimize.spacing`） | `使用GitLab查看API文档` | `使用 GitLab 查看 API 文档` |
| 清理多余空行（`folio.optimize.blankLines`） | 段落间多个空行 | 段落间保留 1 个空行（保留代码、公式、Front Matter、`<br>`） |
| 清理未引用图片（`folio.optimize.unusedImages`） | 移除图片引用后残留文件 | 未引用的时间戳图片移至 Folio 回收站 |

可在 `settings.json` 中按需开关规则，并通过 `folio.optimize.replacements` 配置自定义字面替换：

```json
{
  "folio.optimize.brackets": true,
  "folio.optimize.spacing": true,
  "folio.optimize.blankLines": true,
  "folio.optimize.unusedImages": true,
  "folio.optimize.replacements": [
    { "find": "Github", "replace": "GitHub" },
    { "find": "登陆", "replace": "登录" }
  ]
}
```

### 提示块、折叠与目录

- **提示块（Alerts）**：支持 `> [!note]`、`> [!tip]`、`> [!important]`、`> [!caution]`、`> [!warning]` 五类 GitLab 提示块，支持自定义标题与悬停切换类型。
- **章节折叠与 `<details>` 折叠块**：点击标题左侧单箭头可在本地按工作区记住折叠状态（不改动源码）；点击左侧「创建折叠块」可生成标准 `<details><summary>`。
- **目录与导出到文首**：左侧自动生成可跳转目录，点击「导出到文首」可在 Front Matter 之后写入或幂等更新 GitLab 兼容目录。

## 主题

在工具栏「主题」中选择配色（保存于 `folio.theme`）。默认「跟随 VS Code」自动切换明暗；经典主题保留统一阅读排版，创意主题会联动标题、引用、表格、代码与 Mermaid 图表风格。

| 风格 | 浅色 | 深色 |
| --- | --- | --- |
| 经典 | Codex 浅色、暖白纸张、雾蓝、竹青、丁香雾 | Codex 深色、北境蓝灰、石墨黑、深焙咖啡、松烟墨绿 |
| 创意 | 朱印书页、工程蓝图、柠檬海报、杂志专栏、博物手账 | 极光之夜、霓虹街机、磷光终端、黑曜鎏金、夜樱绀青 |

## GitLab 语法兼容性

以下对照 [GitLab Flavored Markdown（GLFM）官方文档](https://docs.gitlab.com/user/markdown/)，说明 Folio `0.6.36` 本地离线预览时的支持情况（无需 GitLab 账号或 Token）。

### 正文与导航

| GLFM 功能 | Folio 本地预览 |
| --- | --- |
| 标题、锚点与 `[TOC]` / `[[_TOC_]]` | **支持**（重名锚点依次追加 `-1`、`-2`，支持左侧目录与导出到文首） |
| 段落、强制换行、强调与词内强调 | **支持**（`**粗体**`、`*斜体*`、`<u>下划线</u>`、`~~删除线~~`、`<br>`） |
| 行内 Diff（`{+新增+}`、`{-删除-}`） | **部分支持**（纯文本可着色，含复杂嵌套标记时可能显示原文） |
| 链接、脚注、引用与多行引用（`>>>`） | **支持**（相对路径限工作区内，`/` 从工作区根目录解析） |
| Alerts（`> [!note]` 至 `> [!warning]`） | **支持**（五种类型、自定义标题与悬停切换） |
| Emoji 短码（`:tada:`） | **部分支持**（内置短码转为 Unicode，自定义短码保留原文） |
| URL 自动链接 | **部分支持**（可打开 HTTP、HTTPS 和邮件链接） |
| 颜色色块、标题旁复制链接 | **未支持** |

### 列表、表格、代码与图表

| GLFM 功能 | Folio 本地预览 |
| --- | --- |
| 有序、无序、嵌套与任务列表（`[ ]`、`[x]`、`[~]`） | **支持**（`[ ]` 与 `[x]` 可直接点击切换） |
| 描述列表 | **部分支持**（支持多条描述，缺少术语锚点） |
| 常规表格与列对齐 | **支持**（单元格就地编辑、`<br>` 换行与完整行列菜单） |
| 表格内任务标记与 `json:table` | **部分支持**（表格任务标记着色显示；`json:table` 支持排序、筛选与 Markdown 单元格） |
| Grid tables、表头排序、从电子表格粘贴 | **未支持** |
| 行内代码、代码块与语法高亮 | **支持**（内置 Highlight.js 常用语言集） |
| Mermaid 图表 | **部分支持**（内置 Mermaid `10.7.0` 与主题配色同步；`treeView-beta` 等新版语法显示错误与源码） |
| 数学公式（`$...$`、`$$...$$`、`math` 代码块） | **支持**（内置 KaTeX `0.16.20`） |
| Front Matter（YAML `---`、TOML `+++`、JSON `;;;`） | **支持** |
| PlantUML 与 Kroki | **未支持**（保留代码块，不调用外部绘图服务） |

### 图片、HTML 与依赖 GitLab 的功能

| GLFM 功能 | Folio 本地预览 |
| --- | --- |
| 本地与网络图片 | **支持**（网络媒体仅在受信任工作区加载） |
| `<details>` / `<summary>` 折叠块与 HTML 注释 | **支持** |
| 内联 HTML（`<kbd>`、上下标、HTML 表格） | **部分支持**（经 DOMPurify 过滤脚本与不安全样式） |
| `<video controls>` / `<audio controls>` | **部分支持**（支持原生标签，图片语法不自动转为播放器） |
| 图片浮层、`{width=...}`、`{.float-*}`、嵌入 `iframe` | **未支持** |
| 项目引用（`@user`、`#123`、`!123`、`~label`）、`::include`、GLQL、Wiki 链接、Placeholders | **依赖 GitLab**（保留原文，不请求 GitLab 接口） |

## 开发、验证与发布

需要 Node.js 22 或以上版本。在项目目录运行以下命令，按 `F5` 启动 Extension Development Host：

```sh
npm ci
npm run build
npm test
python3 -B -m unittest discover -s test -p test_install.py
npm run package
```

- `npm run test:ui`：使用 Playwright 启动独立 VS Code 实例运行端到端测试（Linux 无显示器环境可用 `xvfb-run -a npm run test:ui`）。
- `npm run test:gitlab`：以 GitLab 18.7.6 公开文档为回归基线校验渲染结果。

### 通过 GitHub Actions 自动发布

[`.github/workflows/publish.yml`](.github/workflows/publish.yml) 在推送 `v*` 标签或手动触发 `workflow_dispatch` 时，自动运行测试、打包同一份 `folio-markdown.vsix` 并同步发布：

1. **VS Code Marketplace（OIDC Trusted Publishing，免 PAT）**：在 `production` 环境下通过 `vsce publish --oidc` 发布，无需长期 Token。
2. **Open VSX**：首次发布使用 `secrets.OVSX_PAT`；首个版本上线后可在 Open VSX 绑定 Trusted Publisher，并设置变量 `OVSX_TRUSTED_PUBLISHING=true` 切换为免密发布。
3. **GitHub Releases**：推送 `v*` 标签时自动创建 Release 并附带 `folio-markdown.vsix`。

```sh
# 确认版本号与 CHANGELOG.md 一致后打标签触发发布
git tag v0.6.36
git push origin v0.6.36
```

## 许可证

[MIT](LICENSE)
