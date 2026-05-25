const path = require('path');
const fs = require('fs');
const os = require('os');
const fc = require('fast-check');
const { generate } = require('../../src/docGenerator/index');

function makeGraph(overrides = {}) {
  return {
    endpoint: 'GET /api/users/:id',
    repoPath: path.join(os.tmpdir(), 'fake-repo'),
    generatedAt: new Date().toISOString(),
    nodes: [
      { id: 'src/controllers/userController.js', filePath: 'src/controllers/userController.js', functionName: 'getUser', type: 'controller' },
      { id: 'src/services/userService.js', filePath: 'src/services/userService.js', functionName: 'findById', type: 'service' },
    ],
    edges: [{ from: 'src/controllers/userController.js', to: 'src/services/userService.js' }],
    ...overrides,
  };
}

let originalCwd;
let tmpCwd;

beforeEach(() => {
  originalCwd = process.cwd();
  tmpCwd = fs.mkdtempSync(path.join(os.tmpdir(), 'docgen-'));
  process.chdir(tmpCwd);
});
afterEach(() => {
  process.chdir(originalCwd);
  fs.rmSync(tmpCwd, { recursive: true, force: true });
});

test('creates output directory if it does not exist', async () => {
  const graph = makeGraph({ repoPath: path.join(tmpCwd, 'my-project') });
  const { outputFilePath } = await generate(graph);
  expect(fs.existsSync(outputFilePath)).toBe(true);
});

test('isUpdate is false on first generation', async () => {
  const graph = makeGraph({ repoPath: path.join(tmpCwd, 'my-project') });
  const { isUpdate } = await generate(graph);
  expect(isUpdate).toBe(false);
});

test('isUpdate is true when file already exists', async () => {
  const graph = makeGraph({ repoPath: path.join(tmpCwd, 'my-project') });
  await generate(graph);
  const { isUpdate } = await generate(graph);
  expect(isUpdate).toBe(true);
});

test('output file contains ISO 8601 date', async () => {
  const graph = makeGraph({ repoPath: path.join(tmpCwd, 'my-project') });
  const { outputFilePath } = await generate(graph);
  const content = fs.readFileSync(outputFilePath, 'utf8');
  expect(content).toMatch(/\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/);
});

test('output file contains all node file paths', async () => {
  const graph = makeGraph({ repoPath: path.join(tmpCwd, 'my-project') });
  const { outputFilePath } = await generate(graph);
  const content = fs.readFileSync(outputFilePath, 'utf8');
  graph.nodes.forEach(n => expect(content).toContain(n.filePath));
});

// Feature: endpoint-flow-doc-generator, Property 7: Output_File contiene todos los nodos del grafo
test('Property 7: output file has one row per node', async () => {
  await fc.assert(fc.asyncProperty(
    fc.array(
      fc.record({
        name: fc.string({ minLength: 1, maxLength: 10 }).filter(s => /^[a-z]+$/.test(s)),
      }),
      { minLength: 1, maxLength: 6 }
    ),
    async (nodeSpecs) => {
      const nodes = nodeSpecs.map((n, i) => ({
        id: `src/${n.name}${i}.js`, filePath: `src/${n.name}${i}.js`,
        functionName: n.name, type: 'unknown',
      }));
      const graph = makeGraph({ nodes, edges: [], repoPath: path.join(tmpCwd, `repo-${Date.now()}`) });
      const { outputFilePath } = await generate(graph);
      const content = fs.readFileSync(outputFilePath, 'utf8');
      nodes.forEach(n => expect(content).toContain(n.filePath));
    }
  ), { numRuns: 20 });
});

// Feature: endpoint-flow-doc-generator, Property 9: Output_File contiene fecha ISO 8601 válida
test('Property 9: output file contains valid ISO 8601 date', async () => {
  await fc.assert(fc.asyncProperty(
    fc.string({ minLength: 1, maxLength: 5 }).filter(s => /^[a-z]+$/.test(s)),
    async (suffix) => {
      const graph = makeGraph({ repoPath: path.join(tmpCwd, `repo-${suffix}`) });
      const { outputFilePath } = await generate(graph);
      const content = fs.readFileSync(outputFilePath, 'utf8');
      const match = content.match(/\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d+Z/);
      expect(match).not.toBeNull();
      expect(isNaN(new Date(match[0]).getTime())).toBe(false);
    }
  ), { numRuns: 20 });
});

// Feature: endpoint-flow-doc-generator, Property 10: Idempotencia de la generación
test('Property 10: generating twice produces same structural content', async () => {
  const graph = makeGraph({ repoPath: path.join(tmpCwd, 'my-project') });
  const r1 = await generate(graph);
  // Use same generatedAt to ensure structural equality
  const graph2 = { ...graph, generatedAt: graph.generatedAt };
  const r2 = await generate(graph2);
  expect(r1.mermaidContent).toBe(r2.mermaidContent);
  const c1 = fs.readFileSync(r1.outputFilePath, 'utf8').replace(/Generated: .+/, 'Generated: X');
  const c2 = fs.readFileSync(r2.outputFilePath, 'utf8').replace(/Generated: .+/, 'Generated: X');
  expect(c1).toBe(c2);
});
