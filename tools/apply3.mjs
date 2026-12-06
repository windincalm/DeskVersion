// 应用 patches/*.md：支持一节里多对补丁、锚点带行号前缀。
// 规则：找到包含“补丁”字样的引导行，其后的代码块按顺序两两配对（锚点 → 替换）。
// 用法: node apply3.mjs <目标文件> <输出文件> patch1.md [patch2.md ...]
import fs from 'node:fs';

const [target, outFile, ...patchFiles] = process.argv.slice(2);
let text = fs.readFileSync(target, 'utf8');

const stripNum = (txt) => {
  const ls = txt.split('\n');
  const guarded = ls.filter(l => l.trim() !== '');
  if (!guarded.length) return txt;
  if (!guarded.every(l => /^\s*\d+\s*[│|]/.test(l))) return txt;
  return ls.map(l => l.replace(/^\s*\d+\s*[│|]\s?/, '')).join('\n');
};

const ok = [], bad = [];
for (const pf of patchFiles) {
  const lines = fs.readFileSync(pf, 'utf8').split(/\r?\n/);
  const sections = [];
  let cur = null, inFence = false, buf = [], lastText = '';

  const flush = () => { if (cur && buf.length) cur.blocks.push({ text: buf.join('\n') }); };

  for (const ln of lines) {
    if (inFence) {
      if (ln.trim().startsWith('```')) {
        inFence = false;
        cur.blocks.push({ text: buf.join('\n'), ctx: lastText });
        buf = [];
      } else buf.push(ln);
      continue;
    }
    const h = /^###\s*\[(必修|优化|可选)\]\s*(.+)$/.exec(ln);
    if (h) { cur = { level: h[1], title: h[2].trim(), blocks: [] }; sections.push(cur); lastText = ''; continue; }
    if (cur && ln.trim().startsWith('```')) { inFence = true; buf = []; continue; }
    if (ln.trim() && !ln.startsWith('|') && !ln.startsWith('- [')) lastText = ln.trim();
  }

  for (const s of sections) {
    const idx = s.blocks.findIndex(b => /补丁/.test(b.ctx || ''));
    let tail = idx >= 0 ? s.blocks.slice(idx) : s.blocks;
    if (tail.length % 2 === 1) tail = tail.slice(0, -1);
    if (!tail.length) { bad.push(`${s.title} :: 没有可配对的补丁块`); continue; }

    let hit = 0;
    for (let i = 0; i + 1 < tail.length; i += 2) {
      const oldStr = stripNum(tail[i].text);
      const newStr = tail[i + 1].text;
      if (!oldStr.trim()) { bad.push(`${s.title} :: 第 ${i / 2 + 1} 对锚点为空`); continue; }
      const n = text.split(oldStr).length - 1;
      if (n !== 1) { bad.push(`${s.title} :: 第 ${i / 2 + 1} 对命中 ${n} 次`); continue; }
      text = text.replace(oldStr, () => newStr);
      hit++;
    }
    if (hit) ok.push(`[${s.level}] ${s.title} (${hit} 对)`);
  }
}

fs.writeFileSync(outFile, text, 'utf8');
console.log(ok.map(s => 'OK   ' + s).join('\n'));
if (bad.length) console.log('\n未套用:\n' + bad.join('\n'));
console.log(`\n成功 ${ok.length} 节，问题 ${bad.length} 处`);
process.exitCode = bad.length ? 2 : 0;
