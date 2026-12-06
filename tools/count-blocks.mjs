import fs from 'node:fs';
for (const f of process.argv.slice(2)) {
  const lines = fs.readFileSync(f, 'utf8').split(/\r?\n/);
  let cur = null, inF = false, counts = [];
  for (const ln of lines) {
    if (inF) { if (ln.trim().startsWith('```')) { inF = false; cur.n++; } continue; }
    const h = /^###\s*\[/.exec(ln);
    if (h) { if (cur) counts.push(cur); cur = { title: ln.slice(4, 40), n: 0 }; continue; }
    if (cur && ln.trim().startsWith('```')) { inF = true; }
  }
  if (cur) counts.push(cur);
  console.log(f.replace(/^.*[\\/]/, '') + ' -> ' + counts.map(c => c.n).join(','));
}
