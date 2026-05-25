const path = require('path');
const fs = require('fs');
const os = require('os');
const fc = require('fast-check');
const { fileWalker } = require('../../src/analyzer/fileWalker');

// Helper: create a temp dir with given files, return its path
function makeTempRepo(files) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fw-test-'));
  for (const [rel, content] of Object.entries(files)) {
    const abs = path.join(dir, rel);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, content);
  }
  return dir;
}

// Feature: endpoint-flow-doc-generator, Property 2: Traversal excluye directorios prohibidos
test('Property 2: no files from node_modules or .git appear in results', async () => {
  await fc.assert(
    fc.asyncProperty(
      fc.constantFrom('node_modules', '.git'),
      fc.string({ minLength: 1, maxLength: 20 }).filter(s => /^[a-z]+$/.test(s)),
      async (forbidden, name) => {
        const dir = makeTempRepo({
          'src/app.js': '// ok',
          [`${forbidden}/${name}.js`]: '// forbidden',
        });
        try {
          const files = await fileWalker(dir);
          files.forEach(f => expect(f).not.toMatch(forbidden));
        } finally {
          fs.rmSync(dir, { recursive: true, force: true });
        }
      }
    ),
    { numRuns: 20 }
  );
});

// Feature: endpoint-flow-doc-generator, Property 3: Todos los archivos .js/.ts son visitados
test('Property 3: all .js/.ts/.jsx/.tsx files are included', async () => {
  await fc.assert(
    fc.asyncProperty(
      fc.array(
        fc.record({
          name: fc.string({ minLength: 1, maxLength: 10 }).filter(s => /^[a-z]+$/.test(s)),
          ext: fc.constantFrom('.js', '.ts', '.jsx', '.tsx', '.txt', '.json'),
        }),
        { minLength: 1, maxLength: 8 }
      ),
      async (fileSpecs) => {
        const entries = {};
        const validFiles = [];
        fileSpecs.forEach(({ name, ext }, i) => {
          const rel = `src/${name}${i}${ext}`;
          entries[rel] = '// content';
          if (['.js', '.ts', '.jsx', '.tsx'].includes(ext)) validFiles.push(`${name}${i}${ext}`);
        });
        const dir = makeTempRepo(entries);
        try {
          const files = await fileWalker(dir);
          const basenames = files.map(f => path.basename(f));
          validFiles.forEach(vf => expect(basenames).toContain(vf));
          basenames.forEach(b => {
            expect(['.js', '.ts', '.jsx', '.tsx']).toContain(path.extname(b));
          });
        } finally {
          fs.rmSync(dir, { recursive: true, force: true });
        }
      }
    ),
    { numRuns: 30 }
  );
});
