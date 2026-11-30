/**
 * C8 + R2 – mọi file *.test.js của backend đều nằm trong test/ và được `npm test` chạy:
 * Jest (cấu hình "jest" trong package.json) hoặc node:test (script test:node).
 */
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..', '..');
const pkg = require(path.join(root, 'package.json'));
const scripts = pkg.scripts;
const ignore = (pkg.jest.testPathIgnorePatterns || []).map((p) => new RegExp(p.replace('<rootDir>', root.replace(/\\/g, '/'))));

function walk(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((d) => {
    const full = path.join(dir, d.name);
    if (d.isDirectory()) return d.name === 'node_modules' ? [] : walk(full);
    return [full];
  });
}

test('npm test chạy cả Jest lẫn node:test', () => {
  expect(scripts.test).toBe('npm run test:jest && npm run test:node');
  expect(pkg.jest.testMatch).toEqual(['<rootDir>/test/**/*.test.js']);
});

test('không còn file *.test.js ở gốc backend/', () => {
  expect(fs.readdirSync(root).filter((f) => f.endsWith('.test.js'))).toEqual([]);
});

test('mỗi file test/**/*.test.js chạy đúng một lần (Jest hoặc test:node)', () => {
  const files = walk(path.join(root, 'test')).filter((f) => f.endsWith('.test.js'));
  const problems = files.flatMap((full) => {
    const rel = path.relative(root, full).split(path.sep).join('/');
    const inNode = scripts['test:node'].split(/\s+/).includes(rel);
    const inJest = !ignore.some((re) => re.test(full.split(path.sep).join('/')));
    return inNode === inJest ? [`${rel}: jest=${inJest} node=${inNode}`] : [];
  });
  expect(problems).toEqual([]);
});
