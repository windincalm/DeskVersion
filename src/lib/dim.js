// 尺寸标注绘制：把世界包围盒投影到屏幕，再画线、箭头、文字。
// 纯绘制，不读写应用状态。
import * as THREE from 'three';
import { svgMake } from './util.js';
export function projectBoxBoundsToScreen(box, cam, width, height, rect){
  if (!box || !cam) return null;
  cam.updateMatrixWorld(true);
  const min = box.min, max = box.max;
  const p = new THREE.Vector3();
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (let i = 0; i < 8; i++){
    p.set(
      (i & 1) ? max.x : min.x,
      (i & 2) ? max.y : min.y,
      (i & 4) ? max.z : min.z
    ).project(cam);
    let x, y;
    if (rect){
      x = rect.x + (p.x + 1) * 0.5 * rect.w;
      y = rect.y + (1 - p.y) * 0.5 * rect.h;
    } else {
      x = (p.x + 1) * 0.5 * width;
      y = (1 - p.y) * 0.5 * height;
    }
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  if (!Number.isFinite(minX) || !Number.isFinite(minY) ||
      !Number.isFinite(maxX) || !Number.isFinite(maxY)) return null;
  if (maxX <= minX || maxY <= minY) return null;
  return { minX, maxX, minY, maxY };
}

export function addDimArrow(svg, x, y, dir, color){
  const s = 5.2;
  let pts;
  if (dir === 'left') pts = [[x, y], [x + s, y - s * 0.56], [x + s, y + s * 0.56]];
  else if (dir === 'right') pts = [[x, y], [x - s, y - s * 0.56], [x - s, y + s * 0.56]];
  else if (dir === 'up') pts = [[x, y], [x - s * 0.56, y + s], [x + s * 0.56, y + s]];
  else pts = [[x, y], [x - s * 0.56, y - s], [x + s * 0.56, y - s]];
  svg.appendChild(svgMake('polygon', {
    points: pts.map(q => q.join(',')).join(' '),
    fill: color
  }));
}

export function addDimText(svg, x, y, text, opts, rotate){
  const t = svgMake('text', {
    x, y,
    'text-anchor': 'middle',
    'dominant-baseline': 'middle',
    'font-family': 'ui-monospace, "SF Mono", Consolas, monospace',
    'font-size': opts.fontSize,
    fill: opts.color,
    stroke: '#fdfcf6',
    'stroke-width': 3.2,
    'paint-order': 'stroke',
    'stroke-linejoin': 'round'
  });
  if (rotate) t.setAttribute('transform', `rotate(-90 ${x} ${y})`);
  t.textContent = text;
  svg.appendChild(t);
}

export function drawDimensionSet(svg, bounds, labels, opts){
  if (!svg || !bounds || !labels) return;
  const width = opts.width;
  const height = opts.height;
  const margin = opts.margin;
  const color = opts.color || '#2e3936';
  const strokeW = opts.strokeWidth || 0.9;
  const minX = bounds.minX, maxX = bounds.maxX;
  const minY = bounds.minY, maxY = bounds.maxY;
  if (maxX - minX < 4 || maxY - minY < 4) return;

  const lineAttrs = { stroke: color, 'stroke-width': strokeW, fill: 'none', 'stroke-linecap': 'square' };
  const extAttrs = { stroke: color, 'stroke-width': strokeW * 0.8, fill: 'none', opacity: 0.72 };

  if (labels.h){
    const below = (height - maxY) >= margin + 14;
    const hY = below ? Math.min(height - 3, maxY + margin) : Math.max(3, minY - margin);
    const edgeY = below ? maxY : minY;
    const extEnd = hY + (below ? 5 : -5);

    [minX, maxX].forEach(x => {
      svg.appendChild(svgMake('line', Object.assign({
        x1: x, y1: edgeY, x2: x, y2: extEnd
      }, extAttrs)));
    });
    svg.appendChild(svgMake('line', Object.assign({
      x1: minX, y1: hY, x2: maxX, y2: hY
    }, lineAttrs)));
    addDimArrow(svg, minX, hY, 'left', color);
    addDimArrow(svg, maxX, hY, 'right', color);
    addDimText(svg, (minX + maxX) / 2, hY + (below ? 13 : -10), labels.h, opts, false);
  }

  if (labels.v){
    const left = minX >= margin + 14;
    const vX = left ? Math.max(3, minX - margin) : Math.min(width - 3, maxX + margin);
    const edgeX = left ? minX : maxX;
    const extEnd = vX + (left ? -5 : 5);

    [minY, maxY].forEach(y => {
      svg.appendChild(svgMake('line', Object.assign({
        x1: edgeX, y1: y, x2: extEnd, y2: y
      }, extAttrs)));
    });
    svg.appendChild(svgMake('line', Object.assign({
      x1: vX, y1: minY, x2: vX, y2: maxY
    }, lineAttrs)));
    addDimArrow(svg, vX, minY, 'up', color);
    addDimArrow(svg, vX, maxY, 'down', color);
    addDimText(svg, vX + (left ? -11 : 11), (minY + maxY) / 2, labels.v, opts, true);
  }
}
