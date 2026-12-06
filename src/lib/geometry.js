// 几何工厂与逐面着色数据：给一个 id 出 geometry，给一个 geometry 出可涂色的三角组。
// 只依赖 three，不碰 DOM 与场景状态。
import * as THREE from 'three';
export const BASE_FACE_COLOR = '#bcc2be';
export const COLOR_EPS = 1e-4;
export const COLOR_SMOOTH_COS = Math.cos(10 * Math.PI / 180);

export function prism(points, depth){
  const shape = new THREE.Shape(points.map(p => new THREE.Vector2(p[0], p[1])));
  const geo = new THREE.ExtrudeGeometry(shape, { depth: depth, bevelEnabled: false, steps: 1, curveSegments: 1 });
  geo.translate(0, 0, -depth / 2);
  return geo;
}

export function makeGeometries(id){
  if (id === 'box')  return [ new THREE.BoxGeometry(2.3, 1.5, 1.7) ];
  if (id === 'cyl')  return [ new THREE.CylinderGeometry(0.95, 0.95, 2.1, 64) ];
  if (id === 'cone') return [ new THREE.CylinderGeometry(0.62, 1.14, 1.9, 64) ];
  if (id === 'hex'){
    const g = new THREE.CylinderGeometry(1.2, 1.2, 1.9, 6);
    g.rotateY(Math.PI / 6);
    return [ g ];
  }
  if (id === 'tri')  return [ prism([[-1.1,-0.85],[1.1,-0.85],[0,1.0]], 1.6) ];
  if (id === 'step') return [ prism([[-1.2,-0.85],[0.15,-0.85],[0.15,0.1],[1.2,0.1],[1.2,0.85],[-1.2,0.85]], 1.7) ];
  return [ new THREE.BoxGeometry(2.3, 1.5, 1.7) ];
}

export function buildSurfaceGroups(geometry){
  const pos = geometry.attributes.position;
  const triCount = Math.floor(pos.count / 3);
  const keys = new Array(triCount);
  const normals = new Float32Array(triCount * 3);
  const edgeMap = new Map();

  const pa = new THREE.Vector3();
  const pb = new THREE.Vector3();
  const pc = new THREE.Vector3();
  const ab = new THREE.Vector3();
  const ac = new THREE.Vector3();
  const normal = new THREE.Vector3();
  const keyAt = i => Math.round(pos.getX(i) / COLOR_EPS) + ',' +
                     Math.round(pos.getY(i) / COLOR_EPS) + ',' +
                     Math.round(pos.getZ(i) / COLOR_EPS);

  for (let t = 0; t < triCount; t++){
    const i0 = t * 3, i1 = i0 + 1, i2 = i0 + 2;
    pa.fromBufferAttribute(pos, i0);
    pb.fromBufferAttribute(pos, i1);
    pc.fromBufferAttribute(pos, i2);
    ab.subVectors(pb, pa);
    ac.subVectors(pc, pa);
    normal.crossVectors(ab, ac);
    if (normal.lengthSq() < 1e-12) normal.set(0, 1, 0);
    else normal.normalize();
    normals[t * 3] = normal.x;
    normals[t * 3 + 1] = normal.y;
    normals[t * 3 + 2] = normal.z;

    const ks = [keyAt(i0), keyAt(i1), keyAt(i2)];
    keys[t] = ks;
    for (let e = 0; e < 3; e++){
      const ka = ks[e], kb = ks[(e + 1) % 3];
      const ek = ka < kb ? ka + '|' + kb : kb + '|' + ka;
      if (!edgeMap.has(ek)) edgeMap.set(ek, []);
      edgeMap.get(ek).push(t);
    }
  }

  const adjacency = Array.from({ length: triCount }, () => []);
  edgeMap.forEach(list => {
    if (list.length < 2) return;
    for (let i = 0; i < list.length; i++){
      for (let j = i + 1; j < list.length; j++){
        const a = list[i], b = list[j];
        const dot = normals[a * 3] * normals[b * 3] +
                    normals[a * 3 + 1] * normals[b * 3 + 1] +
                    normals[a * 3 + 2] * normals[b * 3 + 2];
        if (dot >= COLOR_SMOOTH_COS){
          adjacency[a].push(b);
          adjacency[b].push(a);
        }
      }
    }
  });

  const groupOf = new Int32Array(triCount).fill(-1);
  const groups = [];
  for (let t = 0; t < triCount; t++){
    if (groupOf[t] !== -1) continue;
    const gi = groups.length;
    const triangles = [];
    const stack = [t];
    groupOf[t] = gi;
    while (stack.length){
      const cur = stack.pop();
      triangles.push(cur);
      const nbs = adjacency[cur];
      for (let i = 0; i < nbs.length; i++){
        const nb = nbs[i];
        if (groupOf[nb] === -1){
          groupOf[nb] = gi;
          stack.push(nb);
        }
      }
    }
    groups.push({ triangles });
  }

  return { groups, groupOf };
}

export function buildColorGeometry(geo, palette){
  const colorGeo = geo.index ? geo.toNonIndexed() : geo.clone();
  const { groups, groupOf } = buildSurfaceGroups(colorGeo);
  const count = colorGeo.attributes.position.count;
  const colors = new Float32Array(count * 3);
  const base = new THREE.Color(BASE_FACE_COLOR);

  for (let i = 0; i < count; i++){
    const o = i * 3;
    colors[o] = base.r;
    colors[o + 1] = base.g;
    colors[o + 2] = base.b;
  }

  const saved = palette || [];
  groups.forEach((group, gi) => {
    const hex = saved[gi];
    if (!hex) return;
    const c = new THREE.Color(hex);
    group.triangles.forEach(t => {
      const o = t * 3;
      for (let k = 0; k < 3; k++){
        const oo = (o + k) * 3;
        colors[oo] = c.r;
        colors[oo + 1] = c.g;
        colors[oo + 2] = c.b;
      }
    });
  });

  colorGeo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  return { colorGeo, groups, groupOf };
}
