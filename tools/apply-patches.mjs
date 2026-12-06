// 解析 patches/*.md 里的补丁块并套用到目标 HTML。
// 用法: node apply-patches.mjs <目标HTML> <outHTML> patch1.md patch2.md ...
// 每个补丁节: "### [级] 标题" + 两个围栏块(旧 -> 新)。锚点必须唯一命中。
import fs from 'node:fs';

const [target, outFile, ...patchFiles] = process.argv.slice(2);
if (!target || !outFile) throw new Error('用法: node apply-patches.mjs <目标HTML> <outHTML> <patch.md...>');

let text = fs.readFileSync(target, 'utf8');
const log = [];
const fails = [];

for (const pf of patchFiles) {
  const md = fs.readFileSync(pf, 'utf8');
  const lines = md.split(/\r?\n/);
  const sections = [];
  let cur = null;
  let fence = null;
  let buf = [];
  for (const ln of lines) {
    if (fence) {
      if (ln.trim().startsWith('```')) { cur.blocks.push(buf.join('\n')); fence = null; buf = []; }
      else buf.push(ln);
      continue;
    }
    const h = /^###\s*\[(必修|优化|可选)\]\s*(.+)$/.exec(ln);
    if (h) { cur = { level: h[1], title: h[2].trim(), blocks: [] }; sections.push(cur); continue; }
    if (cur && ln.trim().startsWith('```')) { fence = ln.trim(); buf = []; continue; }
  }

  const tag = pf.replace(/^.*[\\/]/, '');
  /* 有些补丁块的锚点带行号前缀（`3163│ document...`），先剥掉再匹配 */
  const stripNum = (txt) => {
    const ls = txt.split('\n');
    const guarded = ls.filter(l => l.trim() !== '');
    if (!guarded.every(l => /^\s*\d+\s*[│|]/.test(l))) return txt;
    return ls.map(l => l.replace(/^\s*\d+\s*[│|]\s?/, '')).join('\n');
  };
  for (const s of sections) {
    if (s.blocks.length < 2) { fails.push(`${tag} :: ${s.title} :: 缺少锚点/替换块`); continue; }
    const [oldRaw, newRaw] = s.blocks;
    const oldStr = stripNum(oldRaw);
    const newStr = newRaw;
    if (!oldStr.trim()) { fails.push(`${tag} :: ${s.title} :: 锚点为空`); continue; }
    const count = text.split(oldStr).length - 1;
    if (count !== 1) { fails.push(`${tag} :: ${s.title} :: 锚点命中 ${count} 次（需 1）`); continue; }
    text = text.replace(oldStr, () => newStr);
    log.push(`OK  [${s.level}] ${tag} :: ${s.title}`);
  }
}

fs.writeFileSync(outFile, text, 'utf8');
console.log(log.join('\n'));
if (fails.length) {
  console.log('\n--- 未套用 ---\n' + fails.join('\n'));
}
console.log(`\n套用 ${log.length} 条，失败 ${fails.length} 条，输出 ${outFile} (${(fs.statSync(outFile).size / 1024).toFixed(1)} KB)`);
process.exitCode = fails.length ? 2 : 0;
