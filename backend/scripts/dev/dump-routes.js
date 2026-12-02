#!/usr/bin/env node
/**
 * RESTRUCTURE (R0): in danh sách route của backend để kiểm tra bất biến khi dời file.
 *
 * - Nạp backend/app.js (tạo app Express) mà KHÔNG kết nối MongoDB và KHÔNG listen.
 * - Mỗi dòng: `METHOD PATH [middleware1, middleware2, ...]`, kể cả router con.
 *   Middleware gắn bằng app.use / router.use in thành `USE PATH [tên]`.
 * - Mặc định in đã sắp xếp (để diff). `--ordered` in theo đúng thứ tự mount
 *   (thứ tự quyết định route nào bị che), mỗi dòng có số thứ tự.
 *
 * Cách dùng (trong backend/):
 *   node scripts/dev/dump-routes.js > ../docs/routes.before.txt
 *   node scripts/dev/dump-routes.js --ordered > ../docs/routes.before.ordered.txt
 *   node scripts/dev/dump-routes.js --app ./server.js   # nạp file khác (mặc định ./app.js)
 */
const path = require('path');
const Module = require('module');

const BACKEND = path.resolve(__dirname, '..', '..');
const args = process.argv.slice(2);
const ordered = args.includes('--ordered');
const appArgIdx = args.indexOf('--app');
const appFile = path.resolve(BACKEND, appArgIdx >= 0 ? args[appArgIdx + 1] : './app.js');

// Không mở kết nối DB: bỏ URI, tắt buffer để truy vấn lỡ chạy lúc nạp sẽ lỗi ngay thay vì treo.
// Đặt chuỗi rỗng thay vì delete: dotenv (app.js) không ghi đè biến đã tồn tại, nên sẽ không nạp lại URI Atlas từ .env
process.env.MONGO_URI = '';
process.env.MONGODB_URI = '';
process.env.NODE_ENV = process.env.NODE_ENV || 'test';
process.env.DUMP_ROUTES = '1';

// Ghi lại đường dẫn gốc của từng Layer. router@2 (Express 5) không giữ chuỗi path sau khi biên dịch,
// nên bọc constructor Layer trước khi Express nạp router.
const layerPath = require.resolve('router/lib/layer', { paths: [BACKEND] });
const OriginalLayer = require(layerPath);
function RecordingLayer(p, options, fn) {
  if (!(this instanceof RecordingLayer)) return new RecordingLayer(p, options, fn);
  OriginalLayer.call(this, p, options, fn);
  this.__dumpPath = p;
}
RecordingLayer.prototype = OriginalLayer.prototype;
Object.setPrototypeOf(RecordingLayer, OriginalLayer);
require.cache[layerPath].exports = RecordingLayer;

const mongoose = require(require.resolve('mongoose', { paths: [BACKEND] }));
mongoose.set('bufferCommands', false);

// Chặn log ồn ào trong lúc nạp app để stdout chỉ có danh sách route.
const realLog = console.log;
const realWarn = console.warn;
const realInfo = console.info;
console.log = () => {};
console.warn = () => {};
console.info = () => {};

const loaded = require(appFile);
const app = loaded && loaded.app ? loaded.app : loaded;
if (!app || typeof app.use !== 'function') {
  console.error(`dump-routes: ${appFile} không export app Express`);
  process.exit(1);
}

console.log = realLog;
console.warn = realWarn;
console.info = realInfo;

function fmtPath(p) {
  if (p === undefined || p === null) return '/';
  if (Array.isArray(p)) return `[${p.map(fmtPath).join(', ')}]`;
  if (p instanceof RegExp) return String(p);
  return String(p);
}

function join(prefix, p) {
  const part = fmtPath(p);
  if (!prefix) return part;
  if (part === '/' || part === '') return prefix;
  if (/^[[/]/.test(part) && !part.startsWith('/')) return `${prefix} + ${part}`;
  if (part.startsWith('/') && !(p instanceof RegExp)) return prefix.replace(/\/$/, '') + part;
  return `${prefix} + ${part}`;
}

function handlerName(fn) {
  return (fn && fn.name) || '<anonymous>';
}

const out = [];

function walk(stack, prefix) {
  for (const layer of stack) {
    const p = layer.__dumpPath;
    if (layer.route) {
      const full = join(prefix, layer.route.path !== undefined ? layer.route.path : p);
      const byMethod = new Map();
      for (const l of layer.route.stack) {
        const m = (l.method || 'all').toUpperCase();
        if (!byMethod.has(m)) byMethod.set(m, []);
        byMethod.get(m).push(handlerName(l.handle));
      }
      for (const [m, names] of byMethod) out.push(`${m} ${full} [${names.join(', ')}]`);
    } else if (layer.handle && Array.isArray(layer.handle.stack)) {
      const sub = join(prefix, p);
      out.push(`ROUTER ${sub} [${handlerName(layer.handle)}]`);
      walk(layer.handle.stack, sub === '/' ? '' : sub);
    } else {
      out.push(`USE ${join(prefix, p)} [${handlerName(layer.handle)}]`);
    }
  }
}

const rootStack = (app.router && app.router.stack) || (app._router && app._router.stack) || [];
walk(rootStack, '');

const lines = ordered
  ? out.map((l, i) => `${String(i + 1).padStart(4, '0')} ${l}`)
  : [...out].sort();
process.stdout.write(lines.join('\n') + '\n');
process.exit(0);
