// 纯工具：数值夹取、颜色空间、SVG 节点、缓动。无副作用，不碰场景。
const SVG_NS = 'http://www.w3.org/2000/svg';

export function clamp01(n){ return Math.max(0, Math.min(1, n)); }

export function hexToRgb(hex){
  const m = /^#?([0-9a-f]{6})$/i.exec(String(hex).trim());
  if (!m) return null;
  const n = parseInt(m[1], 16);
  return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
}

export function rgbToHsv(r, g, b){
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;
  let h = 0;
  if (d !== 0){
    if (max === r) h = ((g - b) / d) % 6;
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h *= 60;
    if (h < 0) h += 360;
  }
  return { h, s: max === 0 ? 0 : d / max, v: max };
}

export function hsvToRgb(h, s, v){
  const c = v * s;
  const hp = (((h % 360) + 360) % 360) / 60;
  const x = c * (1 - Math.abs((hp % 2) - 1));
  let r = 0, g = 0, b = 0;
  if (hp < 1){ r = c; g = x; }
  else if (hp < 2){ r = x; g = c; }
  else if (hp < 3){ g = c; b = x; }
  else if (hp < 4){ g = x; b = c; }
  else if (hp < 5){ r = x; b = c; }
  else { r = c; b = x; }
  const m = v - c;
  return {
    r: Math.round((r + m) * 255),
    g: Math.round((g + m) * 255),
    b: Math.round((b + m) * 255)
  };
}

export function hsvToHex(h, s, v){
  const rgb = hsvToRgb(h, s, v);
  return '#' + [rgb.r, rgb.g, rgb.b].map(n => n.toString(16).padStart(2, '0')).join('').toUpperCase();
}

export function svgMake(tag, attrs){
  const el = document.createElementNS(SVG_NS, tag);
  if (attrs) Object.keys(attrs).forEach(k => el.setAttribute(k, attrs[k]));
  return el;
}

export function clearSvg(svg){
  if (!svg) return;
  while (svg.firstChild) svg.removeChild(svg.firstChild);
}

export function easeInOutCubic(t){
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}
