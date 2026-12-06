// 把 integrated.html 拆成 template.html + app.js，并输出可用的函数索引
import fs from 'node:fs';

const [htmlPath, tplPath, appPath] = process.argv.slice(2);
const html = fs.readFileSync(htmlPath, 'utf8');

const mAt = html.indexOf('<script type="module">');
if (mAt < 0) throw new Error('找不到 module 脚本');
const mEnd = html.indexOf('</script>', mAt);
if (mEnd < 0) throw new Error('module 脚本未闭合');

const body = html.slice(mAt + '<script type="module">'.length, mEnd);

let tpl = html.slice(0, mAt);
const imStart = tpl.indexOf('<script type="importmap">');
if (imStart >= 0) tpl = tpl.slice(0, imStart);
tpl = tpl.replace(/\s*$/, '\n') + '<!--APP_SCRIPT-->\n</body>\n</html>\n';

fs.writeFileSync(tplPath, tpl, 'utf8');
fs.writeFileSync(appPath, body, 'utf8');

const lines = body.split(/\r?\n/);
console.log('template: ' + tpl.length + ' chars');
console.log('app.js  : ' + body.length + ' chars / ' + lines.length + ' lines');

const names = ['clamp01','hexToRgb','rgbToHsv','hsvToRgb','hsvToHex','svgMake','clearSvg',
  'easeInOutCubic','prism','makeGeometries','buildSurfaceGroups','buildColorGeometry',
  'buildHiddenLineGroup','addDimArrow','addDimText','drawDimensionSet','formatDimension',
  'projectBoxBoundsToScreen'];
for (const n of names) {
  const i = lines.findIndex(l => l.startsWith('function ' + n + '('));
  console.log((i >= 0 ? 'OK   ' : 'MISS ') + n + (i >= 0 ? '  L' + (i + 1) : ''));
}
