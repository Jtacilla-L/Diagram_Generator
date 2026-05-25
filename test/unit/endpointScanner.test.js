const path = require('path');
const { scan } = require('../../src/scanner/index');

const FIXTURE = path.join(__dirname, '..', 'fixtures', 'simple-express-app');

test('returns deduplicated endpoints from fixture', async () => {
  const endpoints = await scan(FIXTURE);
  expect(endpoints).toContain('GET /api/users/:id');
  expect(endpoints).toContain('POST /api/users');
  // No duplicates
  expect(new Set(endpoints).size).toBe(endpoints.length);
});

test('returns [] for a directory with no route files', async () => {
  const os = require('os');
  const fs = require('fs');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'scan-empty-'));
  fs.writeFileSync(path.join(dir, 'util.js'), 'function add(a,b){return a+b;}');
  try {
    const endpoints = await scan(dir);
    expect(endpoints).toEqual([]);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('all returned strings match METHOD /path format', async () => {
  const endpoints = await scan(FIXTURE);
  endpoints.forEach(e => expect(e).toMatch(/^[A-Z]+ \//));
});
