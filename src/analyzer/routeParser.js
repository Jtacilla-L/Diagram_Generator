const parser = require('@babel/parser');
const traverse = require('@babel/traverse').default;

const HTTP_METHODS = ['get', 'post', 'put', 'delete', 'patch', 'options', 'head'];

const PARSE_OPTS = {
  sourceType: 'unambiguous',
  plugins: ['typescript', 'jsx', ['decorators', { decoratorsBeforeExport: true }], 'importMeta', 'dynamicImport'],
  errorRecovery: true,
};

/**
 * Parses file content and returns all registered HTTP endpoints.
 * @param {string} code - file source code
 * @returns {{ method: string, path: string, handlerName: string|null }[]}
 */
function routeParser(code) {
  let ast;
  try {
    ast = parser.parse(code, PARSE_OPTS);
  } catch {
    return [];
  }

  const results = [];

  traverse(ast, {
    // router.get('/path', handler) or app.post('/path', handler)
    CallExpression(nodePath) {
      const { callee, arguments: args } = nodePath.node;
      if (
        callee.type === 'MemberExpression' &&
        HTTP_METHODS.includes(callee.property.name?.toLowerCase())
      ) {
        const method = callee.property.name.toUpperCase();
        const firstArg = args[0];
        if (firstArg && (firstArg.type === 'StringLiteral' || firstArg.type === 'TemplateLiteral')) {
          const routePath = firstArg.type === 'StringLiteral'
            ? firstArg.value
            : firstArg.quasis.map(q => q.value.cooked).join('*');
          const lastArg = args[args.length - 1];
          let handlerName = null;
          if (lastArg?.type === 'Identifier') {
            handlerName = lastArg.name;
          } else if (
            lastArg?.type === 'MemberExpression' &&
            lastArg.object?.type === 'Identifier'
          ) {
            // e.g. controller.createItem → resolve 'controller' to its import file
            handlerName = lastArg.object.name;
          }
          results.push({ method, path: routePath, handlerName });
        }
      }
    },

    // @Get('/path') / @Post('/path') decorators
    Decorator(nodePath) {
      const expr = nodePath.node.expression;
      if (expr.type !== 'CallExpression') return;
      const callee = expr.callee;
      const name = callee.name || callee.property?.name || '';
      const methodMap = { Get: 'GET', Post: 'POST', Put: 'PUT', Delete: 'DELETE', Patch: 'PATCH' };
      if (!methodMap[name]) return;
      const firstArg = expr.arguments[0];
      if (firstArg?.type === 'StringLiteral') {
        results.push({ method: methodMap[name], path: firstArg.value, handlerName: null });
      }
    },
  });

  // Deduplicate
  const seen = new Set();
  return results.filter(r => {
    const key = `${r.method} ${r.path}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

module.exports = { routeParser };
