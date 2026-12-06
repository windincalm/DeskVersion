# 设计图形窗 / 组合建模 · 交互状态机审计补丁

目标：`C:\Users\Administrator\Downloads\正投影视图台_融合版.html`（5584 行，只读审计，未修改源文件）
约束：补丁为经典脚本，无 import / fetch / worker；新增标识符已核对无重名（`_segU/_segV/_segW/_segA/_segB`、`__seen`）。

## 结论速览（对应 9 项重点）

| # | 重点 | 结论 | 证据 |
|---|---|---|---|
| 1 | 捕捉规模 | 自由绘制分支的 pointermove **不**重算；全量触发点只有 4 类：`dT.dragging` 的每 move（4247）、落点前的 pointerdown（4309）、新增图元后（4323/4339/4371/4500）、捕捉开关变化（3718/3734）。单次全量 = O(L²) 交点 + O(P²) 去重 + 每对 5 次 `Vector3` 分配。`applyDesign` 把 1 个圆摊成 64 段，5 个圆 = 320 段 → 51,040 对 ≈ 25.5 万次分配/次刷新，拖动时按事件频率触发 → 定性为会卡 | 4004、4247、4309、4289 圆=64 段 |
| 2 | 状态机非法转移 | 换工具/关窗/Esc/右键都走 `cancelDraw`；**切基准面、拖活动面角度/偏移不收尾**，`dDrawStart`+虚线预览跨面残留 | 4104-4131、4097-4102、4595、4652 |
| 3 | aux+auxLocked+viewLocked | 无死锁；真正的坑是 `drawPlaneKey='aux'` 悬空：关一次活动面后 `DRAW_PLANES['aux'].name` 抛 TypeError，且后续图元仍画在已隐藏的活动面上 | 4106-4108、4520 |
| 4 | dR 生命周期 | 只建一次（3811 早退），主循环按 `__designOpen` 调 `renderDesign`（4837），无独立 rAF、无 per-open 监听、无累积。唯一累积是材质（条目 9） | 3811、3861-3864、4837 |
| 5 | 6/3 步长 | 一致：`applyDesign` 每 2 顶点 1 段 → 6 float（4618/4631），点 3 float（4633），`buildShape` 按 6/3 读（3258/3270）。空草图被 alert 拦（4606）。真缺陷是非有限坐标直接入数组 | 3258、3270、4618-4633 |
| 6 | dUndo 快照 | 只存对象引用，不存选中态/平面态 → 平面态不会因撤销错乱；但撤销后 `dSel` 悬空、`clear` 与 `dObjs` 共享数组、无 redo、无上限 | 4398-4413 |
| 7 | 事务性 | `applyDesign → buildShape(keepView+keepTransform) → pushHistory`，颜色/变换/视图不被重置；`captureState` 带 `sketch`（5071），`restoreState` 回灌（5140）→ 撤销不丢步 | 4635、5071、5140 |
| 8 | 事件绑定 | 指针事件全部绑在 `dR.domElement`，随 `initDesignEngine` 只执行一次；无 document 级 pointer 监听 → 反复开关不重复绑定 | 3861-3863 |
| 9 | 键盘冲突 | 全局 4 处 keydown 均有 `__designOpen` 守卫（3009/3027/4979/5400），设计窗为 capture 且 Esc 停传播 → 无同键双响应。缺口：窗内 Ctrl+Z 静默无效 | 3009、3027、4979、5400、4644-4657 |

---

### [必修] 活动面关闭后 drawPlaneKey 悬空：updateDesignStatus 抛 TypeError，且之后仍画在已隐藏的活动面上
- 症状：开「活动面」再关掉，`drawPlaneKey` 被留在 `'aux'`，而 `DRAW_PLANES` 里没有 `aux` 键。紧接着的 `updateDesignStatus()` 读 `DRAW_PLANES['aux'].name` 直接抛 TypeError（未捕获，中断该 click 收尾）；此后每次落点/选择调用 `updateDesignStatus` 都再抛一次，画线收尾链在 `cancelDraw()` 之后被打断。同时 `drawPlane` 仍是活动面：平面网格已从场景移除，落点、圆、虚线预览却继续投在一个看不见的斜面上 —— 这就是「切不回正投影」的真正成因。另外 `auxLocked` 不参与任何复位，只是把两个滑杆 disable。
- 定位：4104-4131 `setDrawPlane`；4106-4108 `drawPlaneKey='aux'`；4520 `updateDesignStatus`
- 补丁：
```html
function setDrawPlane(k){
  if (k === 'aux'){
    auxActive = !auxActive;
    if (auxActive){
      drawPlaneKey = 'aux';
      dPlaneActive = true;
      applyActivePlane();
    } else {
      auxActive = false; auxLocked = false;
      dPlaneActive = false;
      if (dPlaneMesh){ dS.remove(dPlaneMesh); dPlaneMesh = null; }
    }
    syncPlaneButtons(); syncAuxControls(); updateDesignStatus();
    return;
  }
  auxActive = false; auxLocked = false;
  if (k === drawPlaneKey && dPlaneActive){
    dPlaneActive = false;
    if (dPlaneMesh){ dS.remove(dPlaneMesh); dPlaneMesh = null; }
    syncPlaneButtons(); syncAuxControls(); updateDesignStatus();
    return;
  }
  if (!DRAW_PLANES[k]) return;
  drawPlaneKey = k;
  dPlaneActive = true;
  applyActivePlane();
  syncPlaneButtons(); syncAuxControls(); updateDesignStatus();
}
```
```html
function setDrawPlane(k){
  if (k === 'aux'){
    auxActive = !auxActive;
    dPlaneActive = auxActive;
    if (auxActive){
      applyActivePlane();                 /* drawPlaneKey 保持上一个基准面，不再写成 'aux' */
    } else {
      auxLocked = false;
      if (dPlaneMesh){
        dS.remove(dPlaneMesh);
        dPlaneMesh.traverse(o => {
          if (o.geometry) o.geometry.dispose();
          if (o.material) o.material.dispose();
        });
        dPlaneMesh = null;
      }
      const back = DRAW_PLANES[drawPlaneKey] || DRAW_PLANES.top;
      drawPlaneKey = DRAW_PLANES[drawPlaneKey] ? drawPlaneKey : 'top';
      drawPlane = new THREE.Plane(back.normal, 0);
      drawU = back.u; drawV = back.v;
      cancelDraw();
    }
    syncPlaneButtons(); syncAuxControls(); applyViewLock(); updateDesignStatus();
    return;
  }
  if (!DRAW_PLANES[k]) return;
  if (!auxActive && k === drawPlaneKey && dPlaneActive){
    dPlaneActive = false;
    if (dPlaneMesh){
      dS.remove(dPlaneMesh);
      dPlaneMesh.traverse(o => {
        if (o.geometry) o.geometry.dispose();
        if (o.material) o.material.dispose();
      });
      dPlaneMesh = null;
    }
    cancelDraw();
    syncPlaneButtons(); syncAuxControls(); updateDesignStatus();
    return;
  }
  auxActive = false; auxLocked = false;
  drawPlaneKey = k;
  dPlaneActive = true;
  applyActivePlane();
  cancelDraw();
  syncPlaneButtons(); syncAuxControls(); applyViewLock(); updateDesignStatus();
}
```

### [必修] updateDesignStatus 平面名查表无防御，异常逃出绘制收尾
- 症状：`DRAW_PLANES[drawPlaneKey]` 未校验就取 `.name`。任何把 `drawPlaneKey` 写成非法键的路径（条目 1 的历史状态、外部恢复、后续新增平面）都会让状态栏更新抛异常，而它被放在 `onDesignPointerDown` 收尾（4323-4324）与 `closeDesign` 之后，异常会打断同一栈里后面的 UI 同步。顺带：`dWrapEl` 存在但徽标 DOM 缺失时同样静默。
- 定位：4516-4521 `updateDesignStatus`
- 补丁：
```html
function updateDesignStatus(){
  if (!dWrapEl) return;
  const badge = dWrapEl.querySelector('.design-badge');
  if (!badge) return;
  const pname = auxActive ? '活动面' : DRAW_PLANES[drawPlaneKey].name;
  let s = '三维空间 · ' + pname + ' · 物体 ' + dObjs.length;
```
```html
function updateDesignStatus(){
  if (!dWrapEl) return;
  const badge = dWrapEl.querySelector('.design-badge');
  if (!badge) return;
  const def = DRAW_PLANES[drawPlaneKey];
  const pname = auxActive ? '活动面' : (def ? def.name : '水平面');
  let s = '三维空间 · ' + pname + ' · 物体 ' + dObjs.length;
```

### [必修] 切换基准面 / 拖动活动面角度时不收尾：dDrawStart 与虚线预览跨面残留
- 症状：画线（已落起点，虚线跟随鼠标）时拖「角度/平移」滑杆或切面，`applyActivePlane()` 只换 `drawPlane/drawU/drawV` 并重建平面网格，`dDrawStart` 仍是旧面上的点、`dDrawPreview` 仍是旧面的那根虚线。下一次落点会生成一根起点在旧平面、终点在新平面的斜线；圆心同理，半径按跨面距离算。`setDrawPlane` 里的 `cancelDraw`（条目 1 补丁）覆盖不到滑杆这条路径。
- 定位：4097-4102 `applyActivePlane`；3669-3678 角度/平移的 input 回调
- 补丁：
```html
function applyActivePlane(){
  const p = activePlane();
  drawPlane = new THREE.Plane(p.normal, p.constant);
  drawU = p.u; drawV = p.v;
  updateDrawPlaneVisual();
}
```
```html
function applyActivePlane(){
  const p = activePlane();
  const moved = !drawPlane ||
    drawPlane.normal.distanceToSquared(p.normal) > 1e-8 ||
    Math.abs(drawPlane.constant - p.constant) > 1e-6;
  if (moved) cancelDraw();              /* 平面变了：丢弃旧面的起点与虚线预览 */
  drawPlane = new THREE.Plane(p.normal, p.constant);
  drawU = p.u; drawV = p.v;
  updateDrawPlaneVisual();
}
```

### [必修] 交点捕捉 O(n²) 且每对线段 5 次 Vector3 分配，无包围盒早退
- 症状：`collectSnapCandidates` 对 `lines` 两两求交，`segSegIntersect` 每次 `q1.clone()/q2.clone()/p1.clone()` 加两处 `addScaledVector` 前后的 `p1.clone()/p2.clone()`，固定 5 个 `Vector3` 分配。`applyDesign` 把圆写成 64 段（4289），重新 seed 后一张圆就是 64 个 line 对象；5 张圆 = 320 段 → 51,040 对 → 单次刷新 25.5 万次分配，拖动时按 60Hz 刷新即 1500 万次/秒，GC 抖动明显。且绝大多数线段对相距很远，纯属白算。
- 定位：3887-3904 `segSegIntersect`；3944-3949 双重循环
- 补丁：
```html
function segSegIntersect(p1, q1, p2, q2){
  const u = q1.clone().sub(p1);
  const v = q2.clone().sub(p2);
  const w0 = p1.clone().sub(p2);
  const a = u.dot(u), b = u.dot(v), c = v.dot(v);
  const d = u.dot(w0), e = v.dot(w0);
  const denom = a * c - b * b;
  if (a < 1e-9 || c < 1e-9 || denom < 1e-9) return null;
  let s = (b * e - c * d) / denom;
  s = Math.min(1, Math.max(0, s));
  let t = (e + s * b) / c;
  if (t < 0){ t = 0; s = Math.min(1, Math.max(0, -d / a)); }
  else if (t > 1){ t = 1; s = Math.min(1, Math.max(0, (b - d) / a)); }
  const ca = p1.clone().addScaledVector(u, s);
  const cb = p2.clone().addScaledVector(v, t);
  if (ca.distanceTo(cb) > 0.04) return null;
  return ca.add(cb).multiplyScalar(0.5);
}
```
```html
const _segU = new THREE.Vector3(), _segV = new THREE.Vector3(), _segW = new THREE.Vector3();
const _segA = new THREE.Vector3(), _segB = new THREE.Vector3();

function segSegIntersect(p1, q1, p2, q2){
  /* AABB 早退：任一轴分离超过 0.04 必无交点，省掉整段解算 */
  if (Math.max(p1.x, q1.x) < Math.min(p2.x, q2.x) - 0.04) return null;
  if (Math.max(p2.x, q2.x) < Math.min(p1.x, q1.x) - 0.04) return null;
  if (Math.max(p1.y, q1.y) < Math.min(p2.y, q2.y) - 0.04) return null;
  if (Math.max(p2.y, q2.y) < Math.min(p1.y, q1.y) - 0.04) return null;
  if (Math.max(p1.z, q1.z) < Math.min(p2.z, q2.z) - 0.04) return null;
  if (Math.max(p2.z, q2.z) < Math.min(p1.z, q1.z) - 0.04) return null;
  const u = _segU.copy(q1).sub(p1);
  const v = _segV.copy(q2).sub(p2);
  const w0 = _segW.copy(p1).sub(p2);
  const a = u.dot(u), b = u.dot(v), c = v.dot(v);
  const d = u.dot(w0), e = v.dot(w0);
  const denom = a * c - b * b;
  if (a < 1e-9 || c < 1e-9 || denom < 1e-9) return null;
  let s = (b * e - c * d) / denom;
  s = Math.min(1, Math.max(0, s));
  let t = (e + s * b) / c;
  if (t < 0){ t = 0; s = Math.min(1, Math.max(0, -d / a)); }
  else if (t > 1){ t = 1; s = Math.min(1, Math.max(0, (b - d) / a)); }
  const ca = _segA.copy(p1).addScaledVector(u, s);
  const cb = _segB.copy(p2).addScaledVector(v, t);
  if (ca.distanceTo(cb) > 0.04) return null;
  return new THREE.Vector3().addVectors(ca, cb).multiplyScalar(0.5);   /* 命中才分配 */
}
```

### [优化] pushSnapPoint 去重是 O(n²)：几千个候选时单次刷新几百万次 distanceToSquared
- 症状：每插入一个候选都要线性扫全表做 `distanceToSquared`。端点+中点+圆心+象限+交点叠到 2000 级（多张圆 seed 后很常见）时，一次 `collectSnapCandidates` 就是 ~2×10⁶~4×10⁶ 次距离计算，纯 CPU 且全部同步。用坐标量化键做 O(1) 去重，行为等价（阈值从 3.2e-5 放宽到 1e-5，对捕捉点无感）。
- 定位：3880-3885 `pushSnapPoint`；调用方 3917-3951
- 补丁：
```html
function pushSnapPoint(list, p, label){
  for (let i = 0; i < list.length; i++){
    if (list[i].point.distanceToSquared(p) < 1e-9) return;
  }
  list.push({ point: p.clone(), label: label });
}
```
```html
function pushSnapPoint(list, p, label){
  const key = Math.round(p.x * 1e5) + ',' + Math.round(p.y * 1e5) + ',' + Math.round(p.z * 1e5);
  const seen = list.__seen || (list.__seen = new Set());   /* 仅挂在内部数组上，不进入 forEach/some */
  if (seen.has(key)) return;
  seen.add(key);
  list.push({ point: p.clone(), label: label });
}
```

### [优化] 变换拖动期间每个 pointermove 全量重建捕捉候选，应按帧限流
- 症状：`dT` 拖动（移动/旋转/缩放）时每个 pointermove 都同步跑一遍 `refreshSnapCandidates`（含条目 4 的交点 O(n²)），一帧内可触发多次；拖动 60Hz × 几十对线段时体感掉帧。捕捉点只需每帧一次。
- 定位：4247 `onDesignPointerMove` 拖动分支
- 补丁：
```html
  if (snapEnabled && dT && dT.dragging) refreshSnapCandidates();
  const hits = designRay(e).intersectObjects(dObjs, true);
```
```html
  if (snapEnabled && dT && dT.dragging && !onDesignPointerMove._snapRAF){
    onDesignPointerMove._snapRAF = requestAnimationFrame(() => {
      onDesignPointerMove._snapRAF = 0;
      if (dOpen && snapEnabled) refreshSnapCandidates();
    });
  }
  const hits = designRay(e).intersectObjects(dObjs, true);
```

### [必修] applyViewLock 矩阵错误：aux 关闭后「固定视角」变哑，绘制态下左键仍在转相机
- 症状：`enableRotate = !(auxActive && viewLocked)`。①aux 关掉后即使复选框仍勾着，旋转也被无条件放开，UI 与实际不一致；②更实际的问题：任意基准面上画线时，左键按下即被 OrbitControls 接管，手一抖相机就转，落点跟着漂，线/圆画歪。绘制态应与「固定视角」一起锁旋转。
- 定位：4138-4141 `applyViewLock`；调用点 3859、3687、4156
- 补丁：
```html
function applyViewLock(){
  if (!dO) return;
  dO.enableRotate = !(auxActive && viewLocked);
}
```
```html
function applyViewLock(){
  if (!dO) return;
  /* 勾了「固定视角」时：活动面 或 正在绘图 都锁旋转（滚轮缩放仍可用） */
  dO.enableRotate = !(viewLocked && (auxActive || !!dDrawTool));
}
```

### [必修] setDrawTool 不收尾：选中高亮残留、hover 橙色不还原、相机锁不跟着更新
- 症状：直接把 `dSel = null` 而不还原材质，上一根被选中的线仍是深蓝选中色、点仍是 `dMatSel`；hover 中的对象停在橙色（`dHover` 未清）；`applyViewLock` 没被调用，条目 7 的绘制锁要等下一次别的操作才生效。
- 定位：4067-4075 `setDrawTool`；4214-4222 `restoreDesignHover`
- 补丁：
```html
function setDrawTool(t){
  dDrawTool = (dDrawTool === t) ? null : t;
  cancelDraw();
  if (dT) dT.detach();
  dSel = null;
  setSnapHit(null);
  markToolButtons();
  updateDesignStatus();
}
```
```html
function setDrawTool(t){
  dDrawTool = (dDrawTool === t) ? null : t;
  cancelDraw();
  if (dSel) selectDesignObj(null);        /* 还原选中材质 + detach */
  else if (dT) dT.detach();
  restoreDesignHover();                   /* 清掉橙色 hover 残留 */
  setSnapHit(null);
  applyViewLock();                        /* 绘制态锁旋转 */
  markToolButtons();
  updateDesignStatus();
}
```

### [优化] updateDrawPlaneVisual 每次全量重建、材质与临时 PlaneGeometry 从不释放、且不看 dPlaneActive
- 症状：`applyActivePlane` 每次被调用（拖角度滑杆是每个 input 事件）都新建 Group + MeshBasicMaterial + LineBasicMaterial + 两个 PlaneGeometry；重建时只 dispose 子节点 geometry，材质永久泄漏，`EdgesGeometry(new THREE.PlaneGeometry(6,6))` 的源几何也从不 dispose —— 拖一次滑杆就留几十个材质对象与 GPU 资源。另外函数不判断 `dPlaneActive`，平面被「点同一个按钮关掉」后任何一次 `applyActivePlane` 都会把网格又加回来，与按钮高亮状态不一致。
- 定位：4159-4184 `updateDrawPlaneVisual`
- 补丁：
```html
function updateDrawPlaneVisual(){
  if (!dS) return;
  if (dPlaneMesh){
    dS.remove(dPlaneMesh);
    dPlaneMesh.traverse(o => { if (o.geometry) o.geometry.dispose(); });
    dPlaneMesh = null;
  }
  const p = activePlane();
  const n = p.normal;
  const g = new THREE.Group();
  g.position.copy(n.clone().multiplyScalar(-p.constant));
  const fill = new THREE.Mesh(
    new THREE.PlaneGeometry(6, 6),
    new THREE.MeshBasicMaterial({ color:0xbcd0e0, transparent:true, opacity:0.28, side:THREE.DoubleSide, depthWrite:false })
  );
  fill.lookAt(n.clone().multiplyScalar(2));
  g.add(fill);
  const border = new THREE.LineSegments(
    new THREE.EdgesGeometry(new THREE.PlaneGeometry(6, 6)),
    new THREE.LineBasicMaterial({ color:0x2c5c7e, transparent:true, opacity:0.6 })
  );
  border.lookAt(n.clone().multiplyScalar(2));
  g.add(border);
  dPlaneMesh = g;
  dS.add(g);
}
```
```html
function updateDrawPlaneVisual(){
  if (!dS) return;
  if (dPlaneMesh){
    dS.remove(dPlaneMesh);
    dPlaneMesh.traverse(o => {
      if (o.geometry) o.geometry.dispose();
      if (o.material) o.material.dispose();
    });
    dPlaneMesh = null;
  }
  if (!dPlaneActive) return;               /* 平面已关：只清理，不重建 */
  const p = activePlane();
  const n = p.normal;
  const g = new THREE.Group();
  g.position.copy(n.clone().multiplyScalar(-p.constant));
  const quad = new THREE.PlaneGeometry(6, 6);   /* 与描边共用，随 fill 一起被 dispose */
  const fill = new THREE.Mesh(
    quad,
    new THREE.MeshBasicMaterial({ color:0xbcd0e0, transparent:true, opacity:0.28, side:THREE.DoubleSide, depthWrite:false })
  );
  fill.lookAt(n.clone().multiplyScalar(2));
  g.add(fill);
  const border = new THREE.LineSegments(
    new THREE.EdgesGeometry(quad),
    new THREE.LineBasicMaterial({ color:0x2c5c7e, transparent:true, opacity:0.6 })
  );
  border.lookAt(n.clone().multiplyScalar(2));
  g.add(border);
  dPlaneMesh = g;
  dS.add(g);
}
```

### [必修] clearDesign 不清 dConnPicks / 不还原选中：清空后「连接两端点」把已删对象的端点连起来
- 症状：`clearDesign` 只清 `dObjs/dSel`，`dConnPicks` 里仍留着两次点选时抓到的端点 `Vector3`（来自已被 `dS.remove` 的对象）。再开「选择与连线」点「连接两端点」，会凭空生成一根连到已删除图形位置的线，并且这根线被 push 进 `dUndo`，撤销历史里出现看不懂的步骤。同栈里 `dSel` 被置 null 但材质未还原、hover 未清、捕捉点未清空。
- 定位：4415-4426 `clearDesign`
- 补丁：
```html
function clearDesign(){
  if (!dObjs.length && !dDrawTool) return;
  dT.detach();
  cancelDraw();
  dDrawTool = null;
  markToolButtons();
  if (dObjs.length) dUndo.push({ type:'clear', objs:dObjs.slice() });
  dObjs.forEach(o => dS.remove(o));
  dObjs = []; dSel = null;
  refreshSnapCandidates();
  refreshDesignHistory(); updateDesignStatus();
}
```
```html
function clearDesign(){
  if (!dObjs.length && !dDrawTool && !dDrawStart && !dConnPicks.length) return;
  if (dSel) selectDesignObj(null);
  dT.detach();
  cancelDraw();
  dDrawTool = null;
  markToolButtons();
  if (dObjs.length) dUndo.push({ type:'clear', objs:dObjs.slice() });
  dObjs.forEach(o => dS.remove(o));
  dObjs = []; dSel = null; dConnPicks = [];     /* 连线拾取点跟着清，避免连到已删对象 */
  setSnapHit(null);
  refreshSnapCandidates();
  refreshDesignHistory(); updateDesignStatus();
}
```

### [优化] applyDesign 未校验坐标有效性：非有限值原样写进 sketchSegments，后续 buildShape 生成 NaN 包围球
- 症状：`worldToLocal` 在缩放为 0 或含异常变换时会产生 Infinity/NaN，`applyDesign` 不做检查就 push 进 `sketchSegments/sketchPoints`；`buildShape` 据此 setFromPoints 建几何 → 包围球 NaN、整段草图不可见，且该状态已被 `pushHistory` 记进历史，撤销只能退回，无法定位。顺序上 `pushHistory` 在 `buildShape` 之后，属正确；`dObjs` 为空时 alert 拦截也正确，不必改。
- 定位：4617-4633 `applyDesign`；配套读取 3258-3280
- 补丁：
```html
    const pos = o.geometry.attributes.position;
    for (let i = 0; i + 1 < pos.count; i += 2){
      const a = new THREE.Vector3().fromBufferAttribute(pos, i).applyMatrix4(o.matrixWorld);
      const b = new THREE.Vector3().fromBufferAttribute(pos, i + 1).applyMatrix4(o.matrixWorld);
      worldSegs.push(a, b);
    }
  });

  if (solidGroup){
    solidGroup.updateMatrixWorld(true);
    worldSegs.forEach(v => solidGroup.worldToLocal(v));
    worldPts.forEach(v => solidGroup.worldToLocal(v));
  }
  sketchSegments = [];
  worldSegs.forEach(v => { sketchSegments.push(v.x, v.y, v.z); });
  sketchPoints = [];
  worldPts.forEach(v => { sketchPoints.push(v.x, v.y, v.z); });
```
```html
    const pos = o.geometry.attributes.position;
    for (let i = 0; i + 1 < pos.count; i += 2){
      const a = new THREE.Vector3().fromBufferAttribute(pos, i).applyMatrix4(o.matrixWorld);
      const b = new THREE.Vector3().fromBufferAttribute(pos, i + 1).applyMatrix4(o.matrixWorld);
      worldSegs.push(a, b);
    }
  });

  if (solidGroup){
    solidGroup.updateMatrixWorld(true);
    worldSegs.forEach(v => solidGroup.worldToLocal(v));
    worldPts.forEach(v => solidGroup.worldToLocal(v));
  }
  const finite = v => Number.isFinite(v.x) && Number.isFinite(v.y) && Number.isFinite(v.z);
  sketchSegments = [];
  for (let i = 0; i + 1 < worldSegs.length; i += 2){      /* 成对写入，严格保持 6 步长 */
    const a = worldSegs[i], b = worldSegs[i + 1];
    if (!finite(a) || !finite(b)) continue;
    sketchSegments.push(a.x, a.y, a.z, b.x, b.y, b.z);
  }
  sketchPoints = [];
  worldPts.forEach(v => { if (finite(v)) sketchPoints.push(v.x, v.y, v.z); });   /* 3 步长 */
```

### [优化] undoDesign：无 redo、撤销后 dSel 悬空、'clear' 撤销与 dObjs 共享数组、dUndo 无上限
- 症状：①只从 `dUndo` 弹栈，没有重做栈，误撤销只能重画；②`del` 撤销把对象加回场景却不恢复选中/连线拾取，也不 refresh 工具按钮；③`clear` 撤销执行 `dObjs = act.objs`，把撤销记录里的数组当活数组用，后续 `push` 会污染历史项；④`dUndo` 只在 `resetDesignContent` 清，长时间作图层层堆积；⑤撤销时不清 `dDrawStart`，正在画的那半条线与撤销结果叠加。
- 定位：4398-4413 `undoDesign`
- 补丁：
```html
function undoDesign(){
  const act = dUndo.pop();
  if (!act) return;
  if (act.type === 'add'){
    dS.remove(act.obj);
    dObjs = dObjs.filter(o => o !== act.obj);
    if (dSel === act.obj) selectDesignObj(null);
  } else if (act.type === 'del'){
    dS.add(act.obj); dObjs.push(act.obj);
  } else if (act.type === 'clear'){
    act.objs.forEach(o => dS.add(o));
    dObjs = act.objs;
  }
  refreshSnapCandidates();
  refreshDesignHistory(); updateDesignStatus();
}
```
```html
function undoDesign(){
  if (!dUndo.length) return;
  if (dDrawStart || dDrawPreview) cancelDraw();        /* 撤销打断进行中的绘制 */
  const act = dUndo.pop();
  if (act.type === 'add'){
    dS.remove(act.obj);
    dObjs = dObjs.filter(o => o !== act.obj);
    if (dSel === act.obj) selectDesignObj(null);
    else if (dT && dT.object === act.obj) dT.detach();
  } else if (act.type === 'del'){
    dS.add(act.obj);
    if (dObjs.indexOf(act.obj) < 0) dObjs.push(act.obj);
  } else if (act.type === 'clear'){
    act.objs.forEach(o => { if (o.parent !== dS) dS.add(o); });
    dObjs = act.objs.slice();                          /* 不与历史项共享数组 */
  }
  dConnPicks = [];
  if (dUndo.length > 500) dUndo.splice(0, dUndo.length - 500);
  refreshSnapCandidates();
  refreshDesignHistory(); updateDesignStatus(); markToolButtons();
}
```
