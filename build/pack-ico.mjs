// 把多张 PNG 打成 Windows .ico（Vista+ 允许每个条目直接塞 PNG 数据）
import fs from 'node:fs';
const [outIco, ...pngs] = process.argv.slice(2);
if (!outIco || !pngs.length) throw new Error('用法: node pack-ico.mjs out.ico a.png b.png ...');

const imgs = pngs.map(p => {
  const buf = fs.readFileSync(p);
  // PNG IHDR: 宽高在 16..23
  const w = buf.readUInt32BE(16);
  const h = buf.readUInt32BE(20);
  return { buf, w, h };
});

const count = imgs.length;
const header = Buffer.alloc(6);
header.writeUInt16LE(0, 0);      // reserved
header.writeUInt16LE(1, 2);      // type = icon
header.writeUInt16LE(count, 4);

const entries = Buffer.alloc(16 * count);
let offset = 6 + 16 * count;
imgs.forEach((im, i) => {
  const o = i * 16;
  entries.writeUInt8(im.w >= 256 ? 0 : im.w, o + 0);
  entries.writeUInt8(im.h >= 256 ? 0 : im.h, o + 1);
  entries.writeUInt8(0, o + 2);   // palette
  entries.writeUInt8(0, o + 3);   // reserved
  entries.writeUInt16LE(1, o + 4); // planes
  entries.writeUInt16LE(32, o + 6); // bpp
  entries.writeUInt32LE(im.buf.length, o + 8);
  entries.writeUInt32LE(offset, o + 12);
  offset += im.buf.length;
});

fs.writeFileSync(outIco, Buffer.concat([header, entries, ...imgs.map(i => i.buf)]));
console.log('ico -> ' + outIco + '  ' + imgs.map(i => i.w + 'x' + i.h).join(', ') + '  ' + fs.statSync(outIco).size + ' bytes');
