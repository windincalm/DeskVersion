// 第三批：导出图改成"所见即所得"，并且首次启动不再覆盖恢复出来的视角
import fs from 'node:fs';
const file = process.argv[2];
let text = fs.readFileSync(file, 'utf8');
const done = [], fail = [];
function sub(name, oldStr, newStr) {
  const n = text.split(oldStr).length - 1;
  if (n !== 1) { fail.push(`${name} :: 命中 ${n} 次`); return; }
  text = text.replace(oldStr, () => newStr);
  done.push(name);
}

sub('恢复视角不被覆盖', `  if (!projectionBooted){
    setProjectionMode('perspective', false);`, `  /* 已经有存档被恢复时，布局偏好不该再把用户视角推回默认 */
  if (!projectionBooted && !restored){
    setProjectionMode('perspective', false);`);

sub('导出所见即所得', `function exportPNG(){
  let src;
  if (is2D && view2D){
    const plate = PLATES.find(p => p.id === view2D);
    if (!plate || !plate.renderer) return;
    src = plate.renderer.domElement;
  } else {
    const live = PLATES.find(p => p.id === 'live');
    if (!live || !live.renderer) return;
    src = live.renderer.domElement;
  }
  const dpr = Math.min(window.devicePixelRatio || 1, 2);

  const c = document.createElement('canvas');
  c.width = src.width;
  c.height = src.height;
  const ctx = c.getContext('2d');

  ctx.fillStyle = '#fdfcf6';
  ctx.fillRect(0, 0, c.width, c.height);

  const step = 16 * dpr;
  ctx.strokeStyle = 'rgba(23,28,27,.08)';
  ctx.lineWidth = 1;
  for (let x = 0; x <= c.width; x += step){
    ctx.beginPath(); ctx.moveTo(x + .5, 0); ctx.lineTo(x + .5, c.height); ctx.stroke();
  }
  for (let y = 0; y <= c.height; y += step){
    ctx.beginPath(); ctx.moveTo(0, y + .5); ctx.lineTo(c.width, y + .5); ctx.stroke();
  }

  ctx.drawImage(src, 0, 0);

  const a = document.createElement('a');
  a.download = '投影视图_' + currentTag + '.png';
  a.href = c.toDataURL('image/png');
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
}`, `/* 导出当前主视口所见：与屏幕同一相机、同一缩放（含斜二测/二维），
   二维时把 SVG 尺寸层一起合成进去。主渲染器没有 preserveDrawingBuffer，
   所以必须在同一次任务里先 render 再 toDataURL。 */
function exportPNG(){
  const w = wrap3d.clientWidth;
  const h = wrap3d.clientHeight;
  if (w <= 0 || h <= 0) return;

  const cam = is2D ? camera2D : camera;
  drawMainDimensions();
  renderer.render(scene, cam);
  const src = renderer.domElement;
  const baseUrl = src.toDataURL('image/png');

  const out = document.createElement('canvas');
  out.width = src.width;
  out.height = src.height;
  const ctx = out.getContext('2d');
  ctx.fillStyle = '#f0f0ea';
  ctx.fillRect(0, 0, out.width, out.height);

  const base = new Image();
  base.onload = () => {
    ctx.drawImage(base, 0, 0, out.width, out.height);

    const finish = () => {
      const a = document.createElement('a');
      a.download = '投影视图_' + currentTag + '.png';
      a.href = out.toDataURL('image/png');
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
    };

    const dims = is2D && dimensionsOn ? dimLayer : null;
    if (!dims || !dims.childElementCount){ finish(); return; }

    const clone = dims.cloneNode(true);
    clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    clone.setAttribute('width', out.width);
    clone.setAttribute('height', out.height);
    const svgUrl = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(new XMLSerializer().serializeToString(clone));
    const dimImg = new Image();
    dimImg.onload = () => {
      const k = out.width / Math.max(1, w);
      ctx.save();
      ctx.scale(k, k);
      ctx.drawImage(dimImg, 0, 0, w, h);
      ctx.restore();
      finish();
    };
    dimImg.onerror = finish;
    dimImg.src = svgUrl;
  };
  base.onerror = () => { /* 极端情况下也不留一个永远不响应的按钮 */ };
  base.src = baseUrl;
}`);

fs.writeFileSync(file, text, 'utf8');
console.log(done.map(d => 'OK   ' + d).join('\n') + (fail.length ? '\n未套用:\n' + fail.join('\n') : ''));
process.exitCode = fail.length ? 2 : 0;
