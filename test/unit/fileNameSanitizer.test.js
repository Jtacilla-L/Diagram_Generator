const fc = require('fast-check');
const { sanitizeFileName } = require('../../src/docGenerator/fileNameSanitizer');
const { buildMermaid } = require('../../src/docGenerator/mermaidBuilder');

// --- FileNameSanitizer ---
test('GET /api/users/:id → GET__api_users__id.md', () => {
  expect(sanitizeFileName('GET', '/api/users/:id')).toBe('GET__api_users__id.md');
});
test('POST /api/auth/login → POST__api_auth_login.md', () => {
  expect(sanitizeFileName('POST', '/api/auth/login')).toBe('POST__api_auth_login.md');
});
test('GET /v1/banners?categoria=Postulante → GET__v1_banners.md', () => {
  expect(sanitizeFileName('GET', '/v1/banners?categoria=Postulante')).toBe('GET__v1_banners.md');
});
test('removes hash and invalid filename characters', () => {
  expect(sanitizeFileName('GET', '/v1/a<b>|c*#section')).toBe('GET__v1_a_b__c_.md');
});
test('result ends with .md and starts with uppercase method', () => {
  const r = sanitizeFileName('get', '/x');
  expect(r).toMatch(/^GET_/);
  expect(r).toMatch(/\.md$/);
});

// Feature: endpoint-flow-doc-generator, Property 6: Sanitización del nombre de archivo
test('Property 6: sanitized name has no /, : or spaces', () => {
  fc.assert(fc.property(
    fc.constantFrom('GET', 'POST', 'PUT', 'DELETE', 'PATCH'),
    fc.string({ minLength: 1, maxLength: 30 }),
    (method, p) => {
      const name = sanitizeFileName(method, p);
      expect(name).not.toMatch(/[/: ]/);
      expect(name).toMatch(/\.md$/);
      expect(name.startsWith(method + '_')).toBe(true);
    }
  ), { numRuns: 100 });
});

// --- MermaidBuilder ---
const graph = {
  nodes: [
    { id: 'src/controllers/userController.js', filePath: 'src/controllers/userController.js', functionName: 'getUser', type: 'controller' },
    { id: 'src/services/userService.js', filePath: 'src/services/userService.js', functionName: 'findById', type: 'service' },
  ],
  edges: [{ from: 'src/controllers/userController.js', to: 'src/services/userService.js' }],
};

test('buildMermaid starts with flowchart TD', () => {
  expect(buildMermaid(graph)).toMatch(/^flowchart TD/);
});
test('buildMermaid has one identifier per node', () => {
  const m = buildMermaid(graph);
  expect(m).toMatch(/src_controllers_userController_js/);
  expect(m).toMatch(/src_services_userService_js/);
});
test('buildMermaid has one --> per edge', () => {
  const arrows = (buildMermaid(graph).match(/-->/g) || []).length;
  expect(arrows).toBe(graph.edges.length);
});

// Feature: endpoint-flow-doc-generator, Property 8: Mermaid representa el grafo completo
test('Property 8: Mermaid has one ID per node and one --> per edge', () => {
  fc.assert(fc.property(
    fc.array(
      fc.record({
        id: fc.string({ minLength: 1, maxLength: 15 }).filter(s => /^[a-z]+$/.test(s)),
        functionName: fc.string({ minLength: 1, maxLength: 10 }).filter(s => /^[a-z]+$/.test(s)),
      }),
      { minLength: 1, maxLength: 5 }
    ),
    (nodeSpecs) => {
      const nodes = nodeSpecs.map((n, i) => ({
        id: `${n.id}${i}`, filePath: `src/${n.id}${i}.js`, functionName: n.functionName, type: 'unknown',
      }));
      // Build a simple chain of edges
      const edges = nodes.slice(1).map((n, i) => ({ from: nodes[i].id, to: n.id }));
      const m = buildMermaid({ nodes, edges });
      expect(m).toMatch(/^flowchart TD/);
      nodes.forEach(n => expect(m).toContain(n.id.replace(/[^a-zA-Z0-9]/g, '_')));
      expect((m.match(/-->/g) || []).length).toBe(edges.length);
    }
  ), { numRuns: 100 });
});
