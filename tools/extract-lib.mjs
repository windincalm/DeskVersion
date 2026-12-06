// 从 app.js 抽出纯函数到 src/lib/*.js，并在主文件里改成 import。
// 切分规则：从 `function NAME(` 行开始，到下一个顶层声明（function/const/let/var/class/注释/表达式语句）前结束。
// 用法: node extract-lib.mjs <app.js> <libDir> [--dry]
import fs from 'node:fs';
import path from 'node:path';

const [appPath, libDir, flag] = process.argv.slice(2);
const dry = flag === '--dry';
const lines = fs.readFileSync(appPath, 'utf8').split(/\r?\n/);

const TOP = /^(function |const |let |var |class |\/\*|\/\/|window\.|document\.|\(function|requestAnimationFrame\(|setTimeout\()/;

function blockOf(name) {
  const start = lines.findIndex(l => l.startsWith('function ' + name + '('));
  if (start < 0) throw new Error('找不到函数 ' + name);
  let end = start + 1;
  for (; end < lines.length; end++) {
    if (TOP.test(lines[end])) break;
  }
  // 去掉尾部的空行
  let last = end - 1;
  while (last > start && lines[last].trim() === '') last--;
  return { start, end: last + 1, text: lines.slice(start, last + 1).join('\n') };
}

const groups = {
  'util.js': ['clamp01', 'hexToRgb', 'rgbToHsv', 'hsvToRgb', 'hsvToHex', 'svgMake', 'clearSvg', 'easeInOutCubic'],
  'geometry.js': ['prism', 'makeGeometries', 'buildSurfaceGroups', 'buildColorGeometry'],
  'dim.js': ['projectBoxBoundsToScreen', 'addDimArrow', 'addDimText', 'drawDimensionSet']
};

const headers = {
  'util.js': '// 纯工具：数值夹取、颜色空间、SVG 节点、缓动。无副作用，不碰场景。',
  'geometry.js': '// 几何工厂与逐面着色数据：给一个 id 出 geometry，给一个 geometry 出可涂色的三角组。\n// 只依赖 three，不碰 DOM 与场景状态。',
  'dim.js': '// 尺寸标注绘制：把世界包围盒投影到屏幕，再画线、箭头、文字。\n// 纯绘制，不读写应用状态。'
};

const importsFor = {
  'util.js': '',
  'geometry.js': "import * as THREE from 'three';",
  'dim.js': "import * as THREE from 'three';\nimport { svgMake } from './util.js';"
};

const extra = {
  'geometry.js': "export const BASE_FACE_COLOR = '#bcc2be';\nexport const COLOR_EPS = 1e-4;\nexport const COLOR_SMOOTH_COS = Math.cos(10 * Math.PI / 180);\n"
};

const removals = [];
const outputs = {};

for (const [file, names] of Object.entries(groups)) {
  const chunks = [];
  for (const n of names) {
    const b = blockOf(n);
    removals.push(b);
    chunks.push(b.text.replace(/^function /, 'export function '));
    console.log(`  ${file}  <- ${n}  L${b.start + 1}-${b.end}`);
  }
  const needThree = file !== 'util.js';
  const head = [headers[file], importsFor[file] || '', extra[file] || '', '']
    .filter(Boolean).join('\n');
  outputs[file] = head + '\n' + chunks.join('\n\n') + '\n';
}

if (dry) {
  console.log('\n[dry] 共抽 ' + removals.length + ' 个函数');
  process.exit(0);
}

// 从后往前删，避免索引偏移
removals.sort((a, b) => b.start - a.start);
for (const r of removals) lines.splice(r.start, r.end - r.start);

fs.mkdirSync(libDir, { recursive: true });
for (const [file, text] of Object.entries(outputs)) {
  fs.writeFileSync(path.join(libDir, file), text, 'utf8');
  console.log('写出 ' + file + '  ' + text.length + ' chars');
}

// 主文件的 import 头：插在 three 的三行 import 之后
let src = lines.join('\n');
const marker = "import { TransformControls } from 'three/addons/controls/TransformControls.js';";
if (!src.includes(marker)) throw new Error('找不到 third-party import 锚点');
const libImports = [
  marker,
  '',
  '/* 纯逻辑模块：工具函数、几何工厂、标注绘制 */',
  "import { clamp01, hexToRgb, rgbToHsv, hsvToRgb, hsvToHex, svgMake, clearSvg, easeInOutCubic } from './lib/util.js';",
  "import { prism, makeGeometries, buildSurfaceGroups, buildColorGeometry, BASE_FACE_COLOR, COLOR_EPS, COLOR_SMOOTH_COS } from './lib/geometry.js';",
  "import { projectBoxBoundsToScreen, addDimArrow, addDimText, drawDimensionSet } from './lib/dim.js';"
].join('\n');
src = src.replace(marker, libImports);

// 常量定义搬进 geometry.js，主文件删掉
const constBlock = /\/\* =+ 材质 \/ 状态 =+ \*\/\nconst BASE_FACE_COLOR = '#bcc2be';\n/;
src = src.replace(constBlock, '/* ========== 材质 / 状态 ========== */\n');
src = src.replace(/const COLOR_EPS = 1e-4;\nconst COLOR_SMOOTH_COS = Math\.cos\(10 \* Math\.PI \/ 180\);\n/, '');

fs.writeFileSync(appPath, src, 'utf8');
console.log('\n主文件剩余 ' + src.split(/\r?\n/).length + ' 行');
