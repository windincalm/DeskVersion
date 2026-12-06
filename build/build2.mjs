// 新构建链：template.html + styles/app.css + src/app.js → 单文件 HTML
// 用法: node build2.mjs [--minify] [outFile]
// 样式在源码里单独成文件，构建时内联回 <style>，产物仍是一份可离线双击的 HTML。
import fs from 'node:fs';
import path from 'node:path';
import { build } from 'esbuild';

const root = path.resolve(import.meta.dirname, '..');
const template = fs.readFileSync(path.join(root, 'src', 'template.html'), 'utf8');
const css = fs.readFileSync(path.join(root, 'src', 'styles', 'app.css'), 'utf8');
const appEntry = path.join(root, 'src', 'app.js');
const outFile = process.argv.find(a => a.endsWith('.html')) || path.join(root, 'dist', 'DeskVersion.html');
const minify = process.argv.includes('--minify');

if (!template.includes('<!--APP_STYLE-->')) throw new Error('template.html 缺少 <!--APP_STYLE--> 占位');
if (!template.includes('<!--APP_SCRIPT-->')) throw new Error('template.html 缺少 <!--APP_SCRIPT--> 占位');
if (/<\/style/i.test(css)) throw new Error('样式表含 </style，会提前闭合标签');

const result = await build({
  entryPoints: [appEntry],
  bundle: true,
  format: 'iife',
  target: ['chrome100'],
  write: false,
  minify,
  legalComments: 'none',
  nodePaths: [path.join(root, 'build', 'node_modules')],
  logLevel: 'warning'
});

const js = result.outputFiles[0].text;
if (/<\/script/i.test(js)) throw new Error('bundle 含 </script，需要转义');

const stamp = [
  '<script>',
  '/* DeskVersion · 离线单文件构建 · 依赖已内联，零网络请求 · ' + new Date().toISOString() + ' */',
  js,
  '</script>'
].join('\n');

const html = template
  .replace('<!--APP_STYLE-->', () => css.trimEnd())
  .replace('<!--APP_SCRIPT-->', () => stamp);
fs.mkdirSync(path.dirname(outFile), { recursive: true });
fs.writeFileSync(outFile, html, 'utf8');

const kb = n => (n / 1024).toFixed(1) + ' KB';
console.log('app.js   : ' + kb(fs.statSync(appEntry).size));
console.log('css      : ' + kb(css.length));
console.log('bundle   : ' + kb(js.length) + (minify ? ' (minified)' : ''));
console.log('单文件   : ' + outFile + '  ' + kb(html.length));
console.log('残留检查 : type=module ' + (html.match(/type="module"/g) || []).length +
            ' / importmap ' + (html.match(/importmap/g) || []).length +
            ' / script ' + (html.match(/<script/g) || []).length);
