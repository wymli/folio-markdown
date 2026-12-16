<!--
Date: 2026-12-16
Editor: weimingli (weimingli@chaocanshu.ai)
Model: gemini-4-neon
Agent: antigravity

Description: Folio Markdown overview, installation, editing guide, themes, and GLFM compatibility (English).
-->
# Folio Markdown

English | [简体中文](README.zh-CN.md)

[![VS Code Marketplace](https://img.shields.io/visual-studio-marketplace/v/weimingli.folio-markdown?label=VS%20Code%20Marketplace&color=1a3930)](https://marketplace.visualstudio.com/items?itemName=weimingli.folio-markdown)
[![Open VSX](https://img.shields.io/open-vsx/v/weimingli/folio-markdown?label=Open%20VSX&color=2b5b84)](https://open-vsx.org/extension/weimingli/folio-markdown)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

Local Markdown preview and in-place editor for VS Code (1.100+), compatible with GitLab Flavored Markdown (GLFM), with 20 curated themes, theme-aware Mermaid diagrams, and a built-in rendered & source Diff viewer.

[VS Code Marketplace](https://marketplace.visualstudio.com/items?itemName=weimingli.folio-markdown) · [Open VSX](https://open-vsx.org/extension/weimingli/folio-markdown) · [GLFM Spec](https://docs.gitlab.com/user/markdown/) · [GLFM Compatibility](#gitlab-flavored-markdown-compatibility)

## Preview

**Editorial Reading & Theme-Aware Mermaid Diagrams** — 20 classic and editorial light/dark themes that synchronize typography, tables, code blocks, alerts, and Mermaid diagrams.

![Service architecture overview with theme-aware Mermaid diagram in Paper theme](docs/screenshots/overview-mermaid.png)

**Dark Themes & Selection Formatting Toolbar** — Double-click prose or tables to edit in place; select any text to toggle bold, italic, underline, strikethrough, or inline code, alongside KaTeX math rendering.

![Release review notes and inline selection formatting toolbar in Obsidian theme](docs/screenshots/dark-inline-format.png)

**Built-in Rendered & Source Diff Viewer** — Inspect changes against `Git HEAD` or the last saved file right inside Folio, with word-level prose diff, cell-level table diff, and side-by-side Mermaid before/after comparisons.

![Rendered diff with word highlights, table diff, and Mermaid comparison in Mist theme](docs/screenshots/diff-rendered.png)

## Installation

### VS Code Marketplace

Search for **Folio Markdown** (`weimingli.folio-markdown`) in the VS Code Extensions view, visit the [VS Code Marketplace page](https://marketplace.visualstudio.com/items?itemName=weimingli.folio-markdown), or install via CLI:

```sh
code --install-extension weimingli.folio-markdown
```

### Open VSX Registry (Cursor, Windsurf, VSCodium, Trae, Antigravity)

Search for **Folio Markdown** (`weimingli.folio-markdown`) in your IDE's Extensions view or install from the [Open VSX Registry](https://open-vsx.org/extension/weimingli/folio-markdown).

### Manual VSIX or Script Install

- **From GitHub Releases**: Download `folio-markdown.vsix` from [Releases](https://github.com/wymli/folio-markdown/releases), press `F1` in VS Code, and run `Extensions: Install from VSIX...`.
- **From Source (Node.js 22+)**: Run `npm ci && npm run package`, then install the generated `folio-markdown.vsix`.
- **Batch Install Script (Python 3.8+)**: Run `python3 scripts/install.py` (or `py -3 scripts/install.py` on Windows) to install and verify across detected compatible IDEs.

| Action | Command |
| --- | --- |
| List detected IDEs, CLIs, and extension dirs | `python3 scripts/install.py --list` |
| Install to VS Code only | `python3 scripts/install.py --target vscode` |
| Install to another compatible IDE | `python3 scripts/install.py --cli "/path/to/ide-cli"` |
| Install to a custom extensions directory | `python3 scripts/install.py --cli "/path/to/ide-cli" --extensions-dir "/path/to/extensions"` |
| Install from a specific VSIX file | `python3 scripts/install.py --target vscode --vsix "/path/to/folio-markdown.vsix"` |

After manual or script updates, press `F1` and run `Developer: Reload Window`.

## Getting Started

1. Open any `.md`, `.MD`, `.markdown`, or `.mdown` file from Explorer. Folio activates with the **Rendered / Source** toggle and toolbar.
2. **Double-click** paragraphs, headings, list items, or table cells to edit in place (`Enter` to commit, `Shift+Enter` for newline). Click the pencil icon next to any block to edit its raw Markdown, or click **Full-Doc Split** to preview and edit side by side. Press `Ctrl+S` (`⌘+S` on macOS) to save.
3. Switch to **Source** anytime for the native VS Code text editor, and click the folded-page preview icon in the editor title bar (or run `Folio Markdown: 打开渲染编辑器`) to return to Folio.

If `.md` files open in another editor by default, press `F1`, run `View: Reopen Editor With...`, choose **Configure default editor**, and select **Folio Markdown**.

## Features & Editing

### In-Place, Block & Selection Editing

| Action | How |
| --- | --- |
| Edit paragraph, heading, or list item | Double-click to edit Markdown in place at the clicked offset (`Enter` commits, `Shift+Enter` inserts newline). Numbering, checkboxes, and nested lists stay intact |
| Selection inline formatting | Select text in paragraphs, headings, lists, alerts, or table cells to toggle **Bold**, **Italic**, **Underline**, **Strikethrough**, or **Code** from the floating toolbar (`Ctrl+Z` / `⌘+Z` to undo) |
| Block & section menu (`⋯`) | Hover any block or heading and click `⋯` on the left to **Move Up**, **Move Down**, **Duplicate**, **Copy Markdown**, or **Delete** (with hover scope preview) |
| Edit block or full section | Click the left pencil icon on a block or heading to expand its raw Markdown in place (`Ctrl+Enter` / `⌘+Enter` to commit) |
| Edit multi-block selection | Drag across multiple blocks and click **Edit Selection** to edit the full spanned blocks together |
| Insert blocks at any gap | Hover a block or empty gap to insert raw Markdown, tables, lists, collapsible `<details>` sections, or GitLab Alerts |
| Edit Markdown tables | Double-click any cell (`Shift+Enter` writes `<br>`), click a cell to copy its text, hover row `⋯` / column `⋮` (or right-click / use keyboard arrows) to insert or delete rows and columns |
| Edit JSON & HTML tables | Click **Edit JSON** or **Edit HTML** above the table to edit source in place; `json:table` supports sorting, filtering, and Markdown cell rendering |
| Built-in Diff viewer | Click **View Diff** in the toolbar to compare against `Git HEAD` or the last saved file, switch between **Rendered** and **Source** diff, toggle **Changes Only**, and jump across hunks (`Esc` to exit) |
| Split source editing | Click **Edit Full Doc** for vertical or horizontal split editing with draggable divider and remembered layout ratios |
| Undo / Redo & sync | Shares VS Code's underlying `TextDocument`, preserving untouched source, line endings, and full undo/redo history |

### Images: Paste, Copy, Delete & Restore

- **Paste (`Ctrl+V` / `⌘+V`)**: Paste screenshots or copied PNG/JPEG files in any editing mode or at an insertion line. Configure `folio.imagePaste.directory` between `perFile` (default, e.g. `docs/assets/<doc-name>/YYYYMMDDhhmmss.png`) and `shared` (`docs/assets/YYYYMMDDhhmmss.png`).
- **Copy & Delete**: Hover any rendered image for **Copy** and **Delete**. Deleting both the reference and local file checks workspace-wide references first and moves unreferenced local files under `assets/` to the Folio Recycle Bin.
- **Restore**: Run `Folio Markdown: 恢复图片` from the Command Palette to restore deleted images back to their original paths.

### One-Click Optimize

Click **Optimize** in the toolbar to format the document and clean unreferenced pasted images on demand (undoable with `Ctrl+Z` / `⌘+Z`; never runs automatically on typing or save).

| Built-in Rule | Before | After |
| --- | --- | --- |
| Normalize Chinese brackets (`folio.optimize.brackets`) | `【变更记录】` | `「变更记录」` |
| CJK–Latin spacing (`folio.optimize.spacing`) | `使用GitLab查看API文档` | `使用 GitLab 查看 API 文档` |
| Collapse extra blank lines (`folio.optimize.blankLines`) | 3 blank lines between blocks | 1 blank line (preserves code, math, Front Matter, `<br>`) |
| Clean unreferenced images (`folio.optimize.unusedImages`) | Removed pasted image reference | Moves unreferenced timestamped image to Folio Recycle Bin |

You can toggle individual rules or add custom ordered literal replacements in `settings.json` via `folio.optimize.replacements`:

```json
{
  "folio.optimize.brackets": true,
  "folio.optimize.spacing": true,
  "folio.optimize.blankLines": true,
  "folio.optimize.unusedImages": true,
  "folio.optimize.replacements": [
    { "find": "Github", "replace": "GitHub" }
  ]
}
```

### Alerts, Collapsible Sections & Table of Contents

- **GitLab Alerts**: Supports `> [!note]`, `> [!tip]`, `> [!important]`, `> [!caution]`, and `> [!warning]`, with hover type switching and custom titles.
- **Heading Folding & `<details>` Blocks**: Fold any `H1`–`H6` section locally (state persisted per workspace without modifying Markdown) or wrap blocks/sections into GitLab `<details><summary>` blocks.
- **Outline Sidebar & Export TOC**: Auto-generated left sidebar outline with click-to-jump and **Export to Top**, writing or idempotently updating a GitLab-compatible Markdown table of contents below Front Matter.

### Themes

Select from **Auto (Follow VS Code)** or 20 curated themes via the toolbar (`folio.theme`). Classic themes share clean editorial typography; creative themes customize headings, quotes, tables, code blocks, and Mermaid palettes.

| Style | Light | Dark |
| --- | --- | --- |
| Classic | Codex Light, Paper, Mist, Sage, Lilac | Codex Dark, Nord, Graphite, Espresso, Moss |
| Creative | Seal, Blueprint, Lemon, Editorial, Botanical | Aurora, Neon, Terminal, Obsidian, Sakura |

## GitLab Flavored Markdown Compatibility

Local rendering status against the [GitLab Flavored Markdown (GLFM) documentation](https://docs.gitlab.com/user/markdown/) for Folio `0.6.36` (offline, no GitLab account or token required).

### Prose & Navigation

| GLFM Feature | Folio Local Preview |
| --- | --- |
| Headings, anchors & `[TOC]` / `[[_TOC_]]` | **Supported** (deduplicated `-1`, `-2` anchors, sidebar outline, and exportable TOC) |
| Line breaks, emphasis & mid-word emphasis | **Supported** (`**bold**`, `*italic*`, `<u>underline</u>`, `~~strike~~`, `<br>`) |
| Inline diff (`{+add+}`, `{-del-}`) | **Partial** (styled for plain text; complex nested markup may render literally) |
| Links, footnotes, blockquotes & multiline quotes (`>>>`) | **Supported** (relative paths scoped to workspace; `/` resolves from workspace root) |
| Alerts (`> [!note]` … `> [!warning]`) | **Supported** (all 5 types, custom titles, hover switcher) |
| Emoji shortcodes (`:tada:`) | **Partial** (built-in shortcodes converted to Unicode; custom instance emoji kept literal) |
| URL auto-linking | **Partial** (opens HTTP, HTTPS, and mailto links) |
| Color chips / heading copy link | **Not supported** |

### Lists, Tables, Code & Diagrams

| GLFM Feature | Folio Local Preview |
| --- | --- |
| Ordered, unordered, nested & task lists (`[ ]`, `[x]`, `[~]`) | **Supported** (interactive checkboxes for `[ ]` and `[x]`) |
| Description lists | **Partial** (renders multiple descriptions per term; no term anchors) |
| Standard tables & column alignment | **Supported** (in-place cell editing, `<br>` line breaks, row/column menus) |
| Task markers in tables & `json:table` | **Partial** (table task badges styled inline; `json:table` supports sort, filter, and Markdown cells) |
| Grid tables / table header sorting / spreadsheet paste | **Not supported** |
| Code blocks & syntax highlighting | **Supported** (Highlight.js common languages) |
| Mermaid diagrams | **Partial** (bundled Mermaid `10.7.0` with theme-aware styling; newer syntax such as `treeView-beta` shows error + source) |
| Math equations (`$...$`, `$$...$$`, `math` blocks) | **Supported** (bundled KaTeX `0.16.20`) |
| Front Matter (YAML `---`, TOML `+++`, JSON `;;;`) | **Supported** |
| PlantUML / Kroki | **Not supported** (kept as code blocks; no external service calls) |

### Media, HTML & GitLab-Dependent Features

| GLFM Feature | Folio Local Preview |
| --- | --- |
| Local & remote images | **Supported** (remote media loads only in trusted workspaces) |
| `<details>` / `<summary>` & HTML comments | **Supported** |
| Inline HTML (`<kbd>`, `<sup>`, `<sub>`, HTML tables) | **Partial** (sanitized via DOMPurify; scripts and unsafe styles stripped) |
| `<video controls>` / `<audio controls>` | **Partial** (HTML tags supported; Markdown image syntax does not auto-convert to players) |
| Image lightbox / `{width=...}` / `{.float-*}` / iframes | **Not supported** |
| GitLab references (`@user`, `#123`, `!123`, `~label`), `::include`, GLQL, Wiki links, placeholders | **GitLab-dependent** (preserved literally without querying GitLab) |

## Development & Publishing

Requires **Node.js 22+**. Press `F5` in VS Code to launch an Extension Development Host.

```sh
npm ci
npm run build
npm test
python3 -B -m unittest discover -s test -p test_install.py
npm run package
```

- `npm run test:ui`: Playwright E2E tests against an isolated VS Code instance (use `VSCODE_EXECUTABLE` or `xvfb-run -a npm run test:ui` on headless Linux).
- `npm run test:gitlab`: Regression baseline against public GitLab 18.7.6 repository documents.

### Automated Publishing (GitHub Actions)

[`.github/workflows/publish.yml`](.github/workflows/publish.yml) runs tests, builds one `folio-markdown.vsix`, and publishes automatically on `v*` tags or manual `workflow_dispatch`:

1. **VS Code Marketplace (OIDC Trusted Publishing)**: Uses `vsce publish --oidc` under the `production` environment—no long-lived PAT required.
2. **Open VSX**: Uses `secrets.OVSX_PAT` (required for initial publication), or `ovsx publish --trusted-publishing` once `vars.OVSX_TRUSTED_PUBLISHING=true` is enabled.
3. **GitHub Releases**: Automatically creates a release attached with `folio-markdown.vsix` for `v*` tags.

```sh
# Tag and trigger automated release
git tag v0.6.36
git push origin v0.6.36
```

## License

[MIT](LICENSE)
