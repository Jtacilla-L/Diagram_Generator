const request = require('supertest');
const path = require('path');
const fs = require('fs');
const os = require('os');
const fc = require('fast-check');
const app = require('../../src/server');

const FIXTURE = path.join(__dirname, '..', 'fixtures', 'simple-express-app');

test('POST /api/scan — repoPath vacío → 400', async () => {
  const res = await request(app).post('/api/scan').send({});
  expect(res.status).toBe(400);
  expect(res.body.error).toBe('VALIDATION_ERROR');
});

test('POST /api/scan — repoPath solo whitespace → 400', async () => {
  const res = await request(app).post('/api/scan').send({ repoPath: '   ' });
  expect(res.status).toBe(400);
  expect(res.body.error).toBe('VALIDATION_ERROR');
});

test('POST /api/scan — directorio inexistente → 400', async () => {
  const res = await request(app).post('/api/scan').send({ repoPath: '/no/existe/jamas' });
  expect(res.status).toBe(400);
  expect(res.body.error).toBe('VALIDATION_ERROR');
});

test('POST /api/scan — repo sin endpoints → 404', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'scan-empty-'));
  fs.writeFileSync(path.join(dir, 'util.js'), 'function add(a,b){return a+b;}');
  try {
    const res = await request(app).post('/api/scan').send({ repoPath: dir });
    expect(res.status).toBe(404);
    expect(res.body.error).toBe('NO_ENDPOINTS_FOUND');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('POST /api/scan — fixture → 200 con endpoints y diagramStates', async () => {
  const res = await request(app).post('/api/scan').send({ repoPath: FIXTURE });
  expect(res.status).toBe(200);
  expect(Array.isArray(res.body.endpoints)).toBe(true);
  expect(res.body.endpoints.length).toBeGreaterThan(0);
  expect(typeof res.body.diagramStates).toBe('object');
  res.body.endpoints.forEach(ep => {
    expect(['present', 'absent']).toContain(res.body.diagramStates[ep]);
  });
});

// Feature: endpoint-flow-doc-generator, Property 12: diagramStates refleja existencia real de archivos
test('Property 12: diagramStates is "present" iff .md file exists', async () => {
  await fc.assert(
    fc.asyncProperty(
      fc.boolean(),
      async (createFile) => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'scan-prop12-'));
        const routesDir = path.join(dir, 'src', 'routes');
        fs.mkdirSync(routesDir, { recursive: true });
        fs.writeFileSync(path.join(routesDir, 'test.js'), `router.get('/test/prop', handler);`);

        const repoName = path.basename(dir);
        const mdDir = path.join(process.cwd(), repoName);
        const mdFile = path.join(mdDir, 'GET__test_prop.md');

        if (createFile) {
          fs.mkdirSync(mdDir, { recursive: true });
          fs.writeFileSync(mdFile, '# test');
        }

        try {
          const res = await request(app).post('/api/scan').send({ repoPath: dir });
          if (res.status === 200) {
            const state = res.body.diagramStates['GET /test/prop'];
            const fileExists = fs.existsSync(mdFile);
            expect(state).toBe(fileExists ? 'present' : 'absent');
          }
        } finally {
          fs.rmSync(dir, { recursive: true, force: true });
          if (fs.existsSync(mdDir)) fs.rmSync(mdDir, { recursive: true, force: true });
        }
      }
    ),
    { numRuns: 10 }
  );
});
