const path = require('path');
const fs = require('fs');
const os = require('os');
const fc = require('fast-check');
const { resolveImport } = require('../../src/analyzer/importResolver');
const { buildCallGraph } = require('../../src/analyzer/callGraphBuilder');

// Feature: endpoint-flow-doc-generator, Property 4: Resolución de imports ESM y CJS
test('Property 4: resolveImport returns correct absolute path for valid relative imports', () => {
  fc.assert(
    fc.property(
      fc.string({ minLength: 1, maxLength: 12 }).filter(s => /^[a-z]+$/.test(s)),
      fc.constantFrom('.js', '.ts'),
      (name, ext) => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'prop4-'));
        const srcDir = path.join(dir, 'src');
        fs.mkdirSync(srcDir, { recursive: true });
        const targetFile = path.join(srcDir, `${name}${ext}`);
        fs.writeFileSync(targetFile, '');
        const fromFile = path.join(srcDir, 'caller.js');

        try {
          // With extension
          const r1 = resolveImport(`./${name}${ext}`, fromFile);
          expect(r1).toBe(targetFile);
          // Without extension
          const r2 = resolveImport(`./${name}`, fromFile);
          expect(r2).toBe(targetFile);
        } finally {
          fs.rmSync(dir, { recursive: true, force: true });
        }
      }
    ),
    { numRuns: 50 }
  );
});

// Feature: endpoint-flow-doc-generator, Property 5: FlowGraph contiene todos los nodos alcanzables
test('Property 5: all reachable nodes are in the graph', () => {
  // Build a chain: A requires B requires C
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'prop5-'));
  try {
    fs.writeFileSync(path.join(dir, 'c.js'), 'module.exports = {};');
    fs.writeFileSync(path.join(dir, 'b.js'), "const c = require('./c'); c();");
    fs.writeFileSync(path.join(dir, 'a.js'), "const b = require('./b'); b();");

    const { nodes } = buildCallGraph(path.join(dir, 'a.js'), dir);
    const ids = nodes.map(n => n.id);
    expect(ids.some(id => id.includes('a'))).toBe(true);
    expect(ids.some(id => id.includes('b'))).toBe(true);
    expect(ids.some(id => id.includes('c'))).toBe(true);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
