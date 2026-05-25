const fc = require('fast-check');
const { routeParser } = require('../../src/analyzer/routeParser');

const RESERVED_HANDLER_NAMES = new Set([
  'if', 'do', 'for', 'while', 'switch', 'case', 'break', 'continue', 'return',
  'throw', 'catch', 'try', 'class', 'function', 'const', 'let', 'var',
  'import', 'export', 'default', 'new', 'delete', 'in', 'instanceof',
]);

// Feature: endpoint-flow-doc-generator, Property 13: Endpoint_Scanner detecta todos los endpoints sin duplicados
test('Property 13: all endpoints in a valid route file are detected without duplicates', () => {
  fc.assert(
    fc.property(
      fc.array(
        fc.record({
          method: fc.constantFrom('get', 'post', 'put', 'delete', 'patch'),
          path: fc.stringMatching(/^\/[a-z/]{1,20}$/),
          handler: fc.string({ minLength: 1, maxLength: 10 }).filter(
            s => /^[a-zA-Z]+$/.test(s) && !RESERVED_HANDLER_NAMES.has(s.toLowerCase())
          ),
        }),
        { minLength: 1, maxLength: 6 }
      ),
      (routes) => {
        const code = routes
          .map(r => `router.${r.method}('${r.path}', ${r.handler});`)
          .join('\n');
        const parsed = routeParser(code);

        // All unique method+path combos should be detected
        const unique = [...new Set(routes.map(r => `${r.method.toUpperCase()} ${r.path}`))];
        unique.forEach(key => {
          const [m, p] = key.split(' ');
          expect(parsed.some(r => r.method === m && r.path === p)).toBe(true);
        });

        // No duplicates
        const keys = parsed.map(r => `${r.method} ${r.path}`);
        expect(new Set(keys).size).toBe(keys.length);
      }
    ),
    { numRuns: 100 }
  );
});
