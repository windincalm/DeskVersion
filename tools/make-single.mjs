// 把单文件 HTML 里的 <script type="module"> 换成内联的经典 IIFE bundle，
// 产出真正 file:// 双击可用的离线单文件。
// 用法: node make-single.mjs [源HTML] [bundle.js] [输出HTML]
import fs from 'node:fs';
import path from 'node:path';

const src = process.argv[2] || '../src/正投影视图台_源文件.html';
const bundlePath = process.argv[3] || './bundle.js';
const out = process.argv[4] || '../dist/正投影视图台.html';

const html = fs.readFileSync(src, 'utf8');
const bundle = fs.readFileSync(bundlePath, 'utf8');

if (/<\/script/i.test(bundle)) {
  throw new Error('bundle 里出现 </script，内联会截断，需要转义处理');
}

// 切点：importmap 脚本之前 + module 脚本之后
const importmapAt = html.indexOf('<script type="importmap">');
if (importmapAt < 0) throw new Error('找不到 importmap 脚本');
const moduleAt = html.indexOf('<script type="module">', importmapAt);
if (moduleAt < 0) throw new Error('找不到 module 脚本');
const moduleEnd = html.indexOf('</script>', moduleAt);
if (moduleEnd < 0) throw new Error('module 脚本未闭合');

const head = html.slice(0, importmapAt).replace(/\s*$/, '\n');
const tail = html.slice(moduleEnd + '</script>'.length);

const stamp = [
  '<script>',
  '/* 离线单文件构建：依赖已内联，无任何网络请求。',
  ' * 构建时间 ' + new Date().toISOString() + ' */',
  bundle,
  '</script>'
].join('\n');

// tail 里还留着 "\n</body>\n</html>\n"
const finalHtml = head + stamp + tail;
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, finalHtml, 'utf8');

const kb = (n) => (n / 1024).toFixed(1) + ' KB';
console.log('源文件 : ' + src + '  ' + kb(html.length));
console.log('bundle : ' + bundlePath + '  ' + kb(bundle.length));
console.log('输出   : ' + out + '  ' + kb(finalHtml.length));
console.log('校验   : type=module 剩余 ' + (finalHtml.match(/type="module"/g) || []).length +
            ' 处 / importmap 剩余 ' + (finalHtml.match(/importmap/g) || []).length +
            ' 处 / http(s) 资源 ' + (finalHtml.match(/https?:\/\/[^\s"'()<>]+/g) || []).length + ' 处');
