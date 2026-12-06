/* DeskVersion 扩展内核
 *
 * 目标：加一个功能，只写一个文件，不改 app.js 的指针分流、键盘表、面板结构。
 *
 * 三样东西：
 *   registerFeature(def)  声明一个功能：按钮、快捷键、工具、初始化
 *   registerTool(tool)    声明一个交互工具：指针/键盘事件由它接管
 *   services              运行期注入的场景能力（相机、场景、单位换算…）
 *
 * 约定：core 不 import 任何业务模块；业务模块只 import core。
 */

/* ---------------- 事件总线 ---------------- */
const listeners = new Map();

export function onEvent(name, fn){
  if (!listeners.has(name)) listeners.set(name, []);
  listeners.get(name).push(fn);
  return () => {
    const list = listeners.get(name) || [];
    const i = list.indexOf(fn);
    if (i >= 0) list.splice(i, 1);
  };
}

export function emitEvent(name, payload){
  const list = listeners.get(name);
  if (!list) return;
  for (let i = 0; i < list.length; i++){
    try { list[i](payload); } catch (err) { console.error('[DV event]', name, err); }
  }
}

/* ---------------- 新状态袋 ----------------
 * 老代码里的 is2D / xrayOn 等仍留在 app.js 自己的作用域里；
 * 新功能的状态一律放这里，避免再往顶层加 let。 */
export const appState = Object.create(null);

export function setState(patch){
  Object.assign(appState, patch);
  emitEvent('state', patch);
  return appState;
}

/* ---------------- 服务注入 ----------------
 * 用 getter 函数而不是快照，避免拿到过期的相机/物体引用。 */
export const services = Object.create(null);

export function provideServices(obj){
  Object.assign(services, obj);
  emitEvent('services', obj);
}

/* ---------------- 工具与指针路由 ---------------- */
const tools = new Map();
let activeId = null;
let routerBound = false;

export function registerTool(tool){
  if (!tool || !tool.id) throw new Error('registerTool: 缺少 id');
  tools.set(tool.id, tool);
  return tool;
}

export function activeTool(){ return activeId ? tools.get(activeId) : null; }
export function isToolActive(id){ return activeId === id; }
export function getTools(){ return [...tools.values()]; }

export function activateTool(id, opts){
  const next = id ? tools.get(id) : null;
  if (id && !next) throw new Error('未注册的工具: ' + id);
  if (activeId === (next ? next.id : null)) return activeId;

  const prev = activeTool();
  if (prev && prev.onExit) { try { prev.onExit(services); } catch (e) { console.error(e); } }

  activeId = next ? next.id : null;

  if (next && next.onEnter) { try { next.onEnter(services, opts || {}); } catch (e) { console.error(e); } }

  emitEvent('tool', activeId);
  return activeId;
}

export function deactivateTool(){ return activateTool(null); }

export function toggleTool(id){
  return activateTool(isToolActive(id) ? null : id);
}

/* 返回 true 表示事件已被工具消费，调用方应停止向旧的交互链路传递 */
export function routePointer(kind, ev){
  const tool = activeTool();
  if (!tool) return false;
  const fn = tool['on' + kind];
  if (typeof fn !== 'function') return false;
  let consumed = false;
  try { consumed = fn.call(tool, ev, services) === true; } catch (err) { console.error('[DV tool]', tool.id, err); }
  if (consumed && ev.cancelable) ev.preventDefault();
  return consumed;
}

/* 捕获阶段挂在画布上：工具优先，消费则拦掉后面所有监听（放置、涂色、变换、Orbit） */
export function bindPointerRouter(el){
  if (routerBound) return;
  routerBound = true;

  const map = { pointerdown: 'Down', pointermove: 'Move', pointerup: 'Up' };
  Object.keys(map).forEach(type => {
    el.addEventListener(type, ev => {
      if (!activeId) return;
      if (routePointer(map[type], ev)) ev.stopImmediatePropagation();
    }, true);
  });

  /* Esc 优先退出工具：放在捕获阶段，先于全局 Escape 分级 */
  document.addEventListener('keydown', ev => {
    if (!activeId) return;
    if (ev.key !== 'Escape') return;
    deactivateTool();
    ev.preventDefault();
    ev.stopPropagation();
  }, true);
}

/* ---------------- 功能注册 ---------------- */
const features = new Map();

export function registerFeature(def){
  if (!def || !def.id) throw new Error('registerFeature: 缺少 id');
  if (features.has(def.id)) throw new Error('功能重复注册: ' + def.id);
  features.set(def.id, def);
  return def;
}

export function getFeatures(){
  return [...features.values()].sort((a, b) => (a.order || 0) - (b.order || 0));
}

/**
 * 把已注册的功能挂到界面上：
 *   host.keymap     键盘表（数组），功能的 hotkey 会被塞进去并重排
 *   host.isBlocked  键盘守卫，返回 true 表示当前不该响应单键
 *   host.onMount    每个功能挂载后的回调
 */
export function mountFeatures(host){
  host = host || {};
  const list = getFeatures();

  list.forEach(f => {
    /* 1. 工具：功能的交互部分 */
    if (f.tool) registerTool(Object.assign({ id: f.id }, f.tool));

    /* 2. 快捷键 */
    if (f.hotkey && Array.isArray(host.keymap)){
      host.keymap.push({
        order: f.hotkey.order || 35,
        key: f.hotkey.key,
        when: e => !(host.isBlocked && host.isBlocked(e)),
        run: () => toggleTool(f.id),
        prevent: true,
        feature: f.id
      });
      host.keymap.sort((a, b) => a.order - b.order);
    }

    /* 3. 面板按钮 */
    if (f.mount){
      const slot = document.querySelector(f.mount);
      if (!slot){
        console.warn('[DV feature] 找不到挂载点:', f.mount, '->', f.id);
      } else {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'tool-btn feat-btn';
        btn.dataset.feature = f.id;
        btn.textContent = f.label;
        btn.title = f.title || f.label;
        btn.addEventListener('click', () => {
          if (f.tool) toggleTool(f.id);
          if (f.onActivate) f.onActivate();
        });
        slot.appendChild(btn);
      }
    }

    /* 4. 初始化 */
    if (f.init){
      try { f.init(); } catch (err) { console.error('[DV feature init]', f.id, err); }
    }
  });

  /* 按钮高亮跟随工具状态 */
  onEvent('tool', id => {
    document.querySelectorAll('.feat-btn').forEach(b => {
      b.classList.toggle('is-on', b.dataset.feature === id);
    });
  });

  emitEvent('features:mounted', list);
  return list;
}

/* ---------------- 小工具 ---------------- */
export function svgEl(tag, attrs){
  const el = document.createElementNS('http://www.w3.org/2000/svg', tag);
  if (attrs) Object.keys(attrs).forEach(k => el.setAttribute(k, attrs[k]));
  return el;
}

export function clearNode(el){
  if (!el) return;
  while (el.firstChild) el.removeChild(el.firstChild);
}

/* 开发期调试出口：控制台里能看状态、手工激活工具，不参与业务逻辑 */
if (typeof window !== 'undefined'){
  window.__DV = {
    services,
    appState,
    activateTool,
    deactivateTool,
    activeTool,
    getFeatures,
    getTools
  };
}
