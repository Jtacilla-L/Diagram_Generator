const path = require('path');
const { fileWalker } = require('../../src/analyzer/fileWalker');

const FIXTURE = path.join(__dirname, '..', 'fixtures', 'simple-express-app');

test('returns only .js/.ts/.jsx/.tsx files', async () => {
  const files = await fileWalker(FIXTURE);
  expect(files.length).toBeGreaterThan(0);
  files.forEach(f => expect(['.js', '.ts', '.jsx', '.tsx']).toContain(path.extname(f)));
});

test('returns absolute paths', async () => {
  const files = await fileWalker(FIXTURE);
  files.forEach(f => expect(path.isAbsolute(f)).toBe(true));
});

test('does not include node_modules or .git files', async () => {
  const files = await fileWalker(FIXTURE);
  files.forEach(f => {
    expect(f).not.toMatch(/node_modules/);
    expect(f).not.toMatch(/\.git/);
  });
});

test('finds all expected fixture files', async () => {
  const files = await fileWalker(FIXTURE);
  const names = files.map(f => path.basename(f));
  expect(names).toContain('users.js');
  expect(names).toContain('userController.js');
  expect(names).toContain('userService.js');
  expect(names).toContain('userRepository.js');
  expect(names).toContain('User.js');
});
