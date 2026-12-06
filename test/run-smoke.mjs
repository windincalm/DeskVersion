// 冒烟测试执行器：内置静态服务器 + Playwright headless，跑 test/smoke.html 并读 #sum 判定
// 用法:
//   node test/run-smoke.mjs                 # 用 Playwright 自带 chromium（CI 走这条）
//   SMOKE_CHANNEL=chrome node test/run-smoke.mjs   # 本机复用系统 Chrome，不下载浏览器
//   SMOKE_HEADFUL=1 node test/run-smoke.mjs        # 有头调试
// 退出码: 0 全绿且无 pageerror；1 有 FAIL / pageerror / 页面没跑完 / 启动失败
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const smokePath = process.env.SMOKE_PAGE || '/test/smoke.html';
const timeoutMs = Number(process.env.SMOKE_TIMEOUT || 120000);

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2'
};

function startServer () {
  const server = http.createServer((req, res) => {
    let pathname;
    try {
      pathname = decodeURIComponent(new URL(req.url, 'http://127.0.0.1').pathname);
    } catch {
      res.writeHead(400).end('bad request');
      return;
    }
    if (pathname === '/') pathname = smokePath;
    if (pathname === '/favicon.ico') { res.writeHead(204).end(); return; }
    const file = path.join(root, pathname);
    // 防目录穿越：解析后的路径必须仍在仓库根内
    if (!file.startsWith(root + path.sep)) {
      res.writeHead(403).end('forbidden');
      return;
    }
    fs.readFile(file, (err, buf) => {
      if (err) {
        res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' }).end('404 ' + pathname);
        return;
      }
      res.writeHead(200, {
        'content-type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream',
        'cache-control': 'no-store'
      }).end(buf);
    });
  });
  return new Promise((resolve, reject) => {
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => resolve({ server, port: server.address().port }));
  });
}

const log = (...args) => console.log(...args);

function formatPageError (err) {
  if (!err || typeof err.message !== 'string' || !err.message.trim()) {
    return String(err).replace(/\s*\n\s*/g, ' | ').trim() || '(无消息)';
  }
  const name = typeof err.name === 'string' && err.name.trim() ? err.name.trim() : 'Error';
  const text = err.message.replace(/\s*\n\s*/g, ' | ').trim();
  const head = text.startsWith(name + ':') ? text : name + ': ' + text;
  const at = typeof err.stack === 'string'
    ? (err.stack.split('\n').map(line => line.trim()).find(line => line.startsWith('at ')) || '')
    : '';
  // 每次冒烟端口都变，留下路径和行列就够定位。
  const where = at.replace(/https?:\/\/[^/\s)]+/g, '');
  return where ? head + ' (' + where + ')' : head;
}

async function main () {
  if (!fs.existsSync(path.join(root, 'dist', 'DeskVersion.html'))) {
    console.error('[smoke] 缺少 dist/DeskVersion.html，先跑 build');
    process.exit(1);
  }

  let chromium;
  try {
    ({ chromium } = await import('playwright'));
  } catch (err) {
    console.error('[smoke] 找不到 playwright。CI 里先执行 npm install playwright 与 npx playwright install chromium');
    console.error('[smoke] ' + err.message);
    process.exit(1);
  }

  const { server, port } = await startServer();
  const url = `http://127.0.0.1:${port}${smokePath}`;
  log(`[smoke] 静态服务 ${root} -> ${url}`);

  const launchArgs = [
    // headless 下没有 GPU，SwiftShader 是唯一能出 WebGL 的路
    '--enable-unsafe-swiftshader',
    '--use-angle=swiftshader',
    '--use-gl=angle',
    '--disable-gpu-sandbox',
    '--hide-scrollbars'
  ];
  const launchOpts = { headless: !process.env.SMOKE_HEADFUL, args: launchArgs };
  if (process.env.SMOKE_CHANNEL) launchOpts.channel = process.env.SMOKE_CHANNEL;

  let browser;
  try {
    browser = await chromium.launch(launchOpts);
  } catch (err) {
    console.error('[smoke] 浏览器启动失败（CI 里先跑 npx playwright install chromium）');
    console.error('[smoke] ' + err.message.split('\n')[0]);
    server.close();
    process.exit(1);
  }

  const pageErrors = [];
  const consoleErrors = [];
  let ok = false;
  try {
    const context = await browser.newContext({
      viewport: { width: 1600, height: 1000 },
      deviceScaleFactor: 1
    });
    const page = await context.newPage();
    page.on('pageerror', e => pageErrors.push(formatPageError(e)));
    page.on('console', m => { if (m.type() === 'error') consoleErrors.push(m.text()); });

    await page.goto(url, { waitUntil: 'domcontentloaded' });

    // smoke.html 自己把结论写进 #sum：先 "running…"，结束是 "N / N 通过"
    const deadline = Date.now() + timeoutMs;
    let sum = '';
    while (Date.now() < deadline) {
      sum = (await page.locator('#sum').innerText().catch(() => '')).trim();
      if (/通过/.test(sum) || /未加载|失败/.test(sum)) break;
      await page.waitForTimeout(300);
    }

    const rows = await page.$$eval('#log .row', els => els.map(el => ({
      ok: Boolean(el.querySelector('.tag.pass')),
      tag: (el.querySelector('.tag')?.textContent || '').trim(),
      note: (el.querySelector('span:last-child')?.textContent || '').trim()
    })));

    log(`[smoke] #sum = ${sum || '(空)'}`);
    for (const r of rows) log(`[smoke] ${r.ok ? 'PASS' : 'FAIL'} ${r.note}`);

    const m = sum.match(/(\d+)\s*\/\s*(\d+)\s*通过/);
    const pass = m ? Number(m[1]) : rows.filter(r => r.ok).length;
    const total = m ? Number(m[2]) : rows.length;

    if (consoleErrors.length) log('[smoke] console.error: ' + consoleErrors.join(' | '));

    // 断言全绿不够：收集到的 pageerror 也要让本次失败。
    const rowsOk = Boolean(m) && total > 0 && pass === total && rows.every(r => r.ok);
    ok = rowsOk && pageErrors.length === 0;

    if (!ok) {
      for (const msg of pageErrors) log('[smoke] FAIL pageerror: ' + msg);
      // 失败截图默认落在系统临时目录，CI 里用 SMOKE_ARTIFACT_DIR 指到可上传的位置
      const dir = process.env.SMOKE_ARTIFACT_DIR
        ? path.resolve(root, process.env.SMOKE_ARTIFACT_DIR)
        : path.join(os.tmpdir(), 'deskversion-smoke');
      fs.mkdirSync(dir, { recursive: true });
      const shot = path.join(dir, 'smoke-failure.png');
      await page.screenshot({ path: shot, fullPage: true }).catch(() => {});
      log(`[smoke] 失败截图: ${shot}`);
      log(`[smoke] 明细: ${pass} / ${total} 通过`);
      if (pageErrors.length) log('[smoke] 失败: pageerror: ' + pageErrors.join(' | '));
    } else {
      log(`[smoke] 通过: ${pass} / ${total}`);
    }
  } finally {
    await browser.close().catch(() => {});
    server.close();
  }

  process.exit(ok ? 0 : 1);
}

main().catch(err => {
  console.error('[smoke] 运行异常: ' + (err?.stack || err));
  process.exit(1);
});
