// 按函数名整块替换（大括号配平按行数近似：从函数头到下一个顶层 function/const 前）
import fs from 'node:fs';

const [file, fnName, newPath] = process.argv.slice(2);
const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/);
const start = lines.findIndex(l => l.startsWith('function ' + fnName + '('));
if (start < 0) throw new Error('找不到 ' + fnName);

let end = start + 1;
const TOP = /^(function |const |let |var |class |\/\*|\/\/|window\.|document\.|isoBtn\.)/;
for (; end < lines.length; end++) {
  if (TOP.test(lines[end])) break;
}
let last = end - 1;
while (last > start && lines[last].trim() === '') last--;

const replacement = fs.readFileSync(newPath, 'utf8').replace(/\s+$/, '').split(/\r?\n/);
console.log(`替换 ${fnName}: L${start + 1}-${last + 1} (${last - start + 1} 行) -> ${replacement.length} 行`);
lines.splice(start, last - start + 1, ...replacement);
fs.writeFileSync(file, lines.join('\n'), 'utf8');
