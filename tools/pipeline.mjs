// 全流程：从带 module 的源 HTML 抽出脚本 -> esbuild 打 IIFE -> 内联成单文件
// 用法: node pipeline.mjs <源HTML> <输出HTML> [--minify]
import fs from 'node:fs';
import path from 'node:path';
import { build } from 'esbuild';

const src = process.argv[2];
const outHtml = process.argv[3];
const minify = process.argv.includes('--minify');
if (!src || !outHtml) throw new Error('用法: node pipeline.mjs <源HTML> <输出HTML> [--minify]');

const html = fs.readFileSync(src, 'utf8');
const importmapAt = html.indexOf('<script type="importmap">');
const moduleAt = html.indexOf('<script type="module">', Math.max(0, importmapAt));
if (moduleAt < 0) throw new Error('找不到 <script type="module">');
const moduleEnd = html.indexOf('</script>', moduleAt);
if (moduleEnd < 0) throw new Error('module 脚本未闭合');
const bodyStart = moduleAt + '<script type="module">'.length;
const code = html.slice(bodyStart, moduleEnd);

const tmpEntry = path.join(import.meta.dirname, '__entry.js');
fs.writeFileSync(tmpEntry, code, 'utf8');

const result = await build({
  entryPoints: [tmpEntry],
  bundle: true,
  format: 'iife',
  target: ['chrome100'],
  write: false,
  minify,
  legalComments: 'none',
  logLevel: 'warning'
});
fs.rmSync(tmpEntry, { force: true });

const bundle = result.outputFiles[0].text;
if (/<\/script/i.test(bundle)) throw new Error('bundle 含 </script，需要转义');

const head = html.slice(0, importmapAt).replace(/\s*$/, '\n');
const tail = html.slice(moduleEnd + '</script>'.length);
const stamp = [
  '<script>',
  '/* 离线单文件构建 · 依赖已内联，零网络请求 · ' + new Date().toISOString() + ' */',
  bundle,
  '</script>'
].join('\n');

const finalHtml = head + stamp + tail;
fs.mkdirSync(path.dirname(outHtml), { recursive: true });
fs.writeFileSync(outHtml, finalHtml, 'utf8');

const kb = n => (n / 1024).toFixed(1) + ' KB';
console.log('入口脚本 : ' + kb(code.length));
console.log('bundle   : ' + kb(bundle.length) + (minify ? ' (minified)' : ''));
console.log('单文件   : ' + outHtml + '  ' + kb(finalHtml.length));
console.log('残留检查 : type=module ' + (finalHtml.match(/type="module"/g) || []).length +
            ' / importmap ' + (finalHtml.match(/importmap/g) || []).length +
            ' / script 标签 ' + (finalHtml.match(/<script/g) || []).length);
