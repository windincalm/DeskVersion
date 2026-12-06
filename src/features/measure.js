/* 测量工具：点两点量距离（毫米），走扩展内核，不改 app.js 的交互链路。
 * 这个文件本身就是"加一个功能"的样板：注册 + 工具 + 自己的图层。 */

import { registerFeature, services, setState, svgEl, clearNode, onEvent } from '../core/extend.js';

let layer = null;
let pts = [];          // 已确定的点（0 或 1 个）
let hover = null;      // 预缆线的终点
let savedHint = null;

function el(){ return document.getElementById('measureLayer'); }

function toScreen(p, rect){
  const v = p.clone().project(services.getActiveCamera());
  return { x: (v.x * 0.5 + 0.5) * rect.width, y: (-v.y * 0.5 + 0.5) * rect.height };
}

function pick(ev){
  return services.pickAt ? services.pickAt(ev.clientX, ev.clientY) : null;
}

function fmt(mm){
  if (mm >= 100) return mm.toFixed(0);
  if (mm >= 10) return mm.toFixed(1);
  return mm.toFixed(2);
}

function redraw(){
  const svg = el();
  if (!svg) return;
  clearNode(svg);
  const canvas = services.renderer.domElement;
  const rect = canvas.getBoundingClientRect();
  if (rect.width <= 0) return;
  svg.setAttribute('viewBox', '0 0 ' + rect.width + ' ' + rect.height);

  const a = pts[0];
  const b = hover || pts[1];
  if (!a || !b) { if (a) drawDot(a, rect); return; }

  const sa = toScreen(a, rect);
  const sb = toScreen(b, rect);
  const line = svgEl('line', {
    x1: sa.x, y1: sa.y, x2: sb.x, y2: sb.y,
    stroke: '#a6472b', 'stroke-width': 1.4, 'stroke-dasharray': pts[1] ? '0' : '5 4'
  });
  svg.appendChild(line);
  drawDot(a, rect);
  drawDot(b, rect);

  /* 距离直接在视图里读，不落盘、不进历史 */
  const dist = a.distanceTo(b) * (services.getMmPerUnit ? services.getMmPerUnit() : 1);
  const mx = (sa.x + sb.x) / 2;
  const my = (sa.y + sb.y) / 2 - 9;
  const box = svgEl('rect', {
    x: mx - 34, y: my - 11, width: 68, height: 17,
    fill: 'rgba(253,252,246,.94)', stroke: '#a6472b', 'stroke-width': .8
  });
  const text = svgEl('text', {
    x: mx, y: my + 1.5, 'text-anchor': 'middle', 'dominant-baseline': 'middle',
    'font-family': 'ui-monospace, Consolas, monospace', 'font-size': 11, fill: '#a6472b'
  });
  text.textContent = fmt(dist) + ' mm';
  svg.appendChild(box);
  svg.appendChild(text);
}

function drawDot(p, rect){
  const svg = el();
  const s = toScreen(p, rect);
  svg.appendChild(svgEl('circle', { cx: s.x, cy: s.y, r: 3, fill: '#a47b2b', stroke: '#fdfcf6', 'stroke-width': 1.2 }));
}

function setHint(text){
  const h = document.querySelector('.stage-hint');
  if (!h) return;
  if (savedHint === null) savedHint = h.textContent;
  h.textContent = text;
}

function restoreHint(){
  const h = document.querySelector('.stage-hint');
  if (h && savedHint !== null) h.textContent = savedHint;
  savedHint = null;
}

function reset(keepHint){
  pts = [];
  hover = null;
  redraw();
  if (!keepHint) setHint('测量：点模型取第一个点（Esc 退出）');
}

registerFeature({
  id: 'measure',
  label: '测量',
  title: '量两点之间的距离（M）',
  group: 'build',
  order: 10,
  mount: '#toolBtns',
  hotkey: { key: 'm', order: 35 },

  init(){
    layer = el();
    onEvent('tool', id => {
      if (id !== 'measure') { reset(true); restoreHint(); }
    });
    window.addEventListener('resize', () => { if (pts.length) redraw(); });
  },

  tool: {
    cursor: 'crosshair',

    onEnter(){
      layer = el();
      if (layer) layer.style.display = 'block';
      reset();
      setState({ measuring: true });
    },

    onExit(){
      if (layer){ clearNode(layer); layer.style.display = 'none'; }
      pts = [];
      hover = null;
      restoreHint();
      /* 交回主程序的提示同步，避免恢复成过期文案 */
      if (services.refreshHint) services.refreshHint();
      setState({ measuring: false });
    },

    onDown(ev){
      if (ev.button !== 0) return false;
      const p = pick(ev);
      if (!p) return true;              /* 点空也算消费，避免顺手转相机 */
      setState({ measureCount: pts.length });
      if (pts.length === 1){
        pts.push(p);
        hover = null;
        redraw();
        setHint('测量：距离已出，再点一次重新开始（Esc 退出）');
      } else {
        pts = [p];
        hover = null;
        redraw();
        setHint('测量：再点第二个点（Esc 退出）');
      }
      return true;
    },

    onMove(ev){
      const p = pick(ev);
      hover = p;
      redraw();
      return false;                     /* 不拦截，让光标照常 */
    },

    onUp(){ return false; }
  }
});
