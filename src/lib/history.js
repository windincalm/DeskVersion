/* 撤销栈的“模型是否变了”签名。
 * 相机位姿不进签名：转视角、滚轮缩放不该占一格撤销。
 * 纯函数，不读全局、不碰 DOM。 */

export function historyEditKey(state){
  const s = state || {};
  const sketch = (s.sketch && typeof s.sketch === 'object') ? s.sketch : {};
  return JSON.stringify({
    shape: s.shape || '',
    transform: s.transform || null,
    colors: s.colors || {},
    extras: s.extras || [],
    sketch: {
      segments: Array.isArray(sketch.segments) ? sketch.segments : [],
      points: Array.isArray(sketch.points) ? sketch.points : []
    },
    projection: s.projection === 'oblique' ? 'oblique' : 'perspective',
    orthoStyle: s.orthoStyle === 'axonometric' ? 'axonometric' : 'oblique',
    is2D: !!s.is2D,
    view2D: s.view2D || null
  });
}
