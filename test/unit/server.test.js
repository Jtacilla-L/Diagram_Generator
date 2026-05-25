const request = require('supertest');
const path = require('path');
const fs = require('fs');
const os = require('os');

let app;
let originalCwd;
let tmpCwd;

const FIXTURE = path.join(__dirname, '..', 'fixtures', 'simple-express-app');

beforeEach(() => {
  originalCwd = process.cwd();
  tmpCwd = fs.mkdtempSync(path.join(os.tmpdir(), 'server-test-'));
  process.chdir(tmpCwd);
  // Re-require to pick up fresh cwd
  jest.resetModules();
  app = require('../../src/server');
});
afterEach(() => {
  process.chdir(originalCwd);
  fs.rmSync(tmpCwd, { recursive: true, force: true });
});

// ── POST /api/analyze ─────────────────────────────────────────────────────────

test('POST /api/analyze — endpoint vacío → 400', async () => {
  const res = await request(app).post('/api/analyze').send({ repoPath: FIXTURE, endpoint: '' });
  expect(res.status).toBe(400);
  expect(res.body.error).toBe('VALIDATION_ERROR');
});

test('POST /api/analyze — repoPath inexistente → 400', async () => {
  const res = await request(app).post('/api/analyze').send({ repoPath: '/no/existe', endpoint: 'GET /x' });
  expect(res.status).toBe(400);
});

test('POST /api/analyze — formato inválido → 400', async () => {
  const res = await request(app).post('/api/analyze').send({ repoPath: FIXTURE, endpoint: 'invalid' });
  expect(res.status).toBe(400);
  expect(res.body.error).toBe('VALIDATION_ERROR');
});

test('POST /api/analyze — endpoint no encontrado → 404', async () => {
  const res = await request(app).post('/api/analyze').send({ repoPath: FIXTURE, endpoint: 'GET /no/such' });
  expect(res.status).toBe(404);
  expect(res.body.error).toBe('ENDPOINT_NOT_FOUND');
});

test('POST /api/analyze — éxito → 200 con mermaidContent y outputFile', async () => {
  const res = await request(app).post('/api/analyze').send({ repoPath: FIXTURE, endpoint: 'GET /api/users/:id' });
  expect(res.status).toBe(200);
  expect(res.body.mermaidContent).toMatch(/^flowchart TD/);
  expect(res.body.outputFile.path).toMatch(/\.md$/);
  expect(typeof res.body.outputFile.isUpdate).toBe('boolean');
});

test('POST /api/analyze — segunda llamada → isUpdate: true', async () => {
  await request(app).post('/api/analyze').send({ repoPath: FIXTURE, endpoint: 'GET /api/users/:id' });
  const res2 = await request(app).post('/api/analyze').send({ repoPath: FIXTURE, endpoint: 'GET /api/users/:id' });
  expect(res2.body.outputFile.isUpdate).toBe(true);
});

// ── POST /api/analyze-ai ─────────────────────────────────────────────────────

test('POST /api/analyze-ai — endpoint vacío → 400', async () => {
  const res = await request(app).post('/api/analyze-ai').send({ repoPath: FIXTURE, endpoint: '' });
  expect(res.status).toBe(400);
  expect(res.body.error).toBe('VALIDATION_ERROR');
});

test('POST /api/analyze-ai — éxito con fallback cuando no hay token', async () => {
  delete process.env.GITHUB_TOKEN;
  const res = await request(app).post('/api/analyze-ai').send({ repoPath: FIXTURE, endpoint: 'GET /api/users/:id' });
  expect(res.status).toBe(200);
  expect(res.body.mermaidContent).toMatch(/^flowchart/);
  expect(res.body.outputFile.path).toMatch(/\.md$/);
  expect(res.body.ai).toBeDefined();
  expect(res.body.ai.used).toBe(false);
  expect(res.body.ai.fallback).toBe(true);
});

test('POST /api/analyze-ai — claude fallback cuando no hay ANTHROPIC_API_KEY', async () => {
  delete process.env.ANTHROPIC_API_KEY;
  process.env.AI_PROVIDER = 'claude';

  const res = await request(app).post('/api/analyze-ai').send({ repoPath: FIXTURE, endpoint: 'GET /api/users/:id' });
  expect(res.status).toBe(200);
  expect(res.body.ai).toBeDefined();
  expect(res.body.ai.provider).toBe('claude');
  expect(res.body.ai.used).toBe(false);
  expect(res.body.ai.fallback).toBe(true);

  delete process.env.AI_PROVIDER;
});

// ── GET /api/view ─────────────────────────────────────────────────────────────

test('GET /api/view — .md ausente → 404', async () => {
  const res = await request(app).get('/api/view')
    .query({ endpoint: 'GET /api/users/:id', repoPath: FIXTURE });
  expect(res.status).toBe(404);
  expect(res.body.error).toBe('DIAGRAM_NOT_FOUND');
});

test('GET /api/view — .md existente → 200 con mermaidContent', async () => {
  // Generate first
  await request(app).post('/api/analyze').send({ repoPath: FIXTURE, endpoint: 'GET /api/users/:id' });
  const res = await request(app).get('/api/view')
    .query({ endpoint: 'GET /api/users/:id', repoPath: FIXTURE });
  expect(res.status).toBe(200);
  expect(res.body.mermaidContent).toMatch(/flowchart TD/);
});
