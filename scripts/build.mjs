/*
 * Date: 2026-12-11
 * Editor: weimingli (weimingli@chaocanshu.ai)
 * Model: gpt-6.2-astra @xhigh
 * Agent: codex
 *
 * Description: 打包 Extension Host、Webview 与字体资源。
 */
import { build } from 'esbuild';
import { cp, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';

await mkdir('dist', { recursive: true });
await rm('dist/web', { recursive: true, force: true });
const host = await build({
  metafile: true, entryPoints: ['src/extension.cjs'], outfile: 'dist/extension.cjs',
  bundle: true, platform: 'node', target: 'node20', external: ['vscode'], minify: true,
});
const web = await build({
  metafile: true, entryPoints: ['web/editor.js'], outdir: 'dist/web', bundle: true, format: 'esm',
  splitting: true, minify: true, target: 'chrome132', chunkNames: 'chunks/[name]-[hash]',
  assetNames: 'assets/[name]-[hash]', loader: { '.woff2': 'file', '.woff': 'file', '.ttf': 'file' },
});
await cp('web/editor.css', 'dist/web/layout.css');
await cp('web/themes.css', 'dist/web/themes.css');
await cp('web/editor.html', 'dist/web/editor.html');
await cp('web/diagram.js', 'dist/web/diagram.js');
await cp('node_modules/mermaid/dist/mermaid.min.js', 'dist/web/mermaid.min.js');


const packages = new Set(['node_modules/mermaid']);
for (const input of [...Object.keys(host.metafile.inputs), ...Object.keys(web.metafile.inputs)]) {
  const match = /^(.*node_modules\/(?:@[^/]+\/)?[^/]+)\//.exec(input);
  if (match) packages.add(match[1]);
}
const emoji = JSON.parse(await readFile('web/emoji.json', 'utf8'));
const notices = ['GitLab Emoji · 18.7.6\n' + emoji.header.license];
for (const folder of [...packages].sort()) {
  const manifest = JSON.parse(await readFile(folder + '/package.json', 'utf8'));
  const files = (await readdir(folder)).filter(name => /^(LICEN[SC]E|COPYING|NOTICE)(\..+)?$/i.test(name));
  const texts = await Promise.all(files.map(name => readFile(folder + '/' + name, 'utf8')));
  notices.push([manifest.name + ' ' + manifest.version, manifest.license || '', ...texts].join('\n'));
}
await writeFile('dist/ThirdPartyNotices.txt', notices.join('\n\n'));
