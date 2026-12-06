// 看是哪些文件把 bundle 撑大了
import path from 'node:path';
import { build } from 'esbuild';

const root = path.resolve(import.meta.dirname, '..');
const res = await build({
  entryPoints: [path.join(root, 'src', 'app.js')],
  bundle: true,
  format: 'iife',
  target: ['chrome100'],
  write: false,
  metafile: true,
  legalComments: 'none',
  nodePaths: [path.join(root, 'build', 'node_modules')],
  logLevel: 'silent'
});

const inputs = res.metafile.inputs;
const rows = Object.entries(inputs).map(([f, v]) => ({ f, bytes: v.bytesInOutput || 0 }))
  .sort((a, b) => b.bytes - a.bytes);

console.log('总输出: ' + (res.outputFiles[0].contents.length / 1024).toFixed(1) + ' KB，文件数 ' + rows.length);
console.log('--- 前 12 大 ---');
rows.slice(0, 12).forEach(r => console.log((r.bytes / 1024).toFixed(1).padStart(9) + ' KB  ' + r.f));

const three = rows.filter(r => r.f.includes('node_modules/three'));
console.log('--- three 相关合计: ' + (three.reduce((s, r) => s + r.bytes, 0) / 1024).toFixed(1) + ' KB / ' + three.length + ' 个文件');
