const path = require('path');
const fs = require('fs');
const os = require('os');
const { resolveImport } = require('../../src/analyzer/importResolver');

let dir;
beforeAll(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'resolver-'));
  fs.mkdirSync(path.join(dir, 'src', 'services'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'src', 'services', 'userService.js'), '');
  fs.mkdirSync(path.join(dir, 'src', 'utils'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'src', 'utils', 'index.js'), '');
  fs.writeFileSync(path.join(dir, 'src', 'helper.ts'), '');
});
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

const from = () => path.join(dir, 'src', 'controllers', 'userController.js');

test('resolves relative path with explicit .js extension', () => {
  const result = resolveImport('../services/userService.js', from());
  expect(result).toBe(path.join(dir, 'src', 'services', 'userService.js'));
});

test('resolves relative path without extension (implicit .js)', () => {
  const result = resolveImport('../services/userService', from());
  expect(result).toBe(path.join(dir, 'src', 'services', 'userService.js'));
});

test('resolves implicit .ts extension', () => {
  const result = resolveImport('../helper', from());
  expect(result).toBe(path.join(dir, 'src', 'helper.ts'));
});

test('resolves directory index.js', () => {
  const result = resolveImport('../utils', from());
  expect(result).toBe(path.join(dir, 'src', 'utils', 'index.js'));
});

test('returns null for non-relative specifiers (node_modules)', () => {
  expect(resolveImport('express', from())).toBeNull();
});

test('returns null for non-existent relative path', () => {
  expect(resolveImport('./nonexistent', from())).toBeNull();
});
