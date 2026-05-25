const path = require('path');
const fs = require('fs');
const os = require('os');
const { analyze } = require('../../src/analyzer/index');
const { extractInternalLogic } = require('../../src/analyzer/logicExtractor');

const FIXTURE = path.join(__dirname, '..', 'fixtures', 'simple-express-app');

test('analyze returns FlowGraph with nodes and edges for known endpoint', async () => {
  const graph = await analyze('GET /api/users/:id', FIXTURE);
  expect(graph.endpoint).toBe('GET /api/users/:id');
  expect(graph.repoPath).toBe(FIXTURE);
  expect(Array.isArray(graph.nodes)).toBe(true);
  expect(Array.isArray(graph.edges)).toBe(true);
  expect(graph.nodes.length).toBeGreaterThan(0);
  expect(graph.generatedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
});

test('analyze throws ENDPOINT_NOT_FOUND for unknown endpoint', async () => {
  await expect(analyze('GET /no/such/route', FIXTURE)).rejects.toMatchObject({
    code: 'ENDPOINT_NOT_FOUND',
  });
});

test('analyze respects AbortSignal', async () => {
  const controller = new AbortController();
  controller.abort();
  await expect(analyze('GET /api/users/:id', FIXTURE, { signal: controller.signal }))
    .rejects.toMatchObject({ name: 'AbortError' });
});

test('analyze graph contains controller, service, repository, model nodes', async () => {
  const graph = await analyze('GET /api/users/:id', FIXTURE);
  const types = graph.nodes.map(n => n.type);
  expect(types).toContain('controller');
  expect(types).toContain('service');
  expect(types).toContain('repository');
  expect(types).toContain('model');
});

test('analyze returns detailed internal flow mermaid for endpoint handler', async () => {
  const graph = await analyze('GET /api/users/:id', FIXTURE);
  expect(typeof graph.internalFlowMermaid).toBe('string');
  expect(graph.internalFlowMermaid).toContain('flowchart LR');
  expect(graph.internalFlowMermaid).toContain('GET /api/users/:id');
  expect(Array.isArray(graph.logicSteps)).toBe(true);
  expect(graph.logicSteps.length).toBeGreaterThan(0);
});

test('extractInternalLogic builds branch labels and Promise.all nodes', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'logic-extractor-'));
  const filePath = path.join(dir, 'handler.js');

  fs.writeFileSync(filePath, `
    async function createPostulante(req, res) {
      const result = await service.createPostulante(req.body);
      if (req.body.flag === 'CREATE') {
        await Promise.all([a(), b()]);
      } else {
        await repository.update(req.body);
      }
      return res.status(200).json(result);
    }
    module.exports = { createPostulante };
  `);

  try {
    const out = extractInternalLogic(filePath, 'createPostulante', 'POST /v1/postulantes/createPostulante');
    expect(out.internalFlowMermaid).toContain('{if req.body.flag');
    expect(out.internalFlowMermaid).toContain('-- si -->');
    expect(out.internalFlowMermaid).toContain('-- no -->');
    expect(out.internalFlowMermaid).toContain('/Promise.all/');
    expect(out.internalFlowMermaid).toContain('POST /v1/postulantes/createPostulante');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
