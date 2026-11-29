/**
 * C8 – mọi file test trong backend/ (gốc + test/) đều nằm trong script `npm test`.
 */
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..', '..');
const script = require(path.join(root, 'package.json')).scripts.test;

function listed(rel) {
  const dir = rel.split('/').slice(0, -1).join('/');
  return script.includes(rel) || (dir && script.split(/\s+/).includes(dir));
}

test('npm test chạy đủ các file *.test.js', () => {
  const files = [
    ...fs.readdirSync(root).filter((f) => f.endsWith('.test.js')),
    ...fs.readdirSync(path.join(root, 'test')).filter((f) => f.endsWith('.test.js')).map((f) => `test/${f}`)
  ];
  const missing = files.filter((f) => !listed(f));
  expect(missing).toEqual([]);
});
