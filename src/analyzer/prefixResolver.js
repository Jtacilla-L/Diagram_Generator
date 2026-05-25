const fs = require('fs');
const parser = require('@babel/parser');
const traverse = require('@babel/traverse').default;
const { resolveImport } = require('./importResolver');

const PARSE_OPTS = {
  sourceType: 'unambiguous',
  plugins: ['typescript', 'jsx', ['decorators', { decoratorsBeforeExport: true }], 'importMeta', 'dynamicImport'],
  errorRecovery: true,
};

function extractImportsFromAst(ast, filePath) {
  const imports = new Map();
  traverse(ast, {
    ImportDeclaration(nodePath) {
      const resolved = resolveImport(nodePath.node.source.value, filePath);
      if (!resolved) return;
      for (const spec of nodePath.node.specifiers) {
        imports.set(spec.local.name, resolved);
      }
    },
    VariableDeclarator(nodePath) {
      const init = nodePath.node.init;
      if (!init || init.type !== 'CallExpression' || init.callee.name !== 'require') return;
      const arg = init.arguments[0];
      if (!arg || arg.type !== 'StringLiteral') return;
      const resolved = resolveImport(arg.value, filePath);
      if (!resolved) return;
      const id = nodePath.node.id;
      if (id.type === 'Identifier') {
        imports.set(id.name, resolved);
      } else if (id.type === 'ObjectPattern') {
        for (const prop of id.properties) {
          if (prop.value?.type === 'Identifier') imports.set(prop.value.name, resolved);
        }
      }
    },
  });
  return imports;
}

/**
 * Scans all files for app.use('/prefix', router) calls and builds a map
 * of absoluteFilePath → Set<prefix>.
 * @param {string[]} files - absolute paths
 * @returns {Map<string, Set<string>>}
 */
function buildPrefixMap(files) {
  const prefixMap = new Map();

  for (const filePath of files) {
    let code;
    try { code = fs.readFileSync(filePath, 'utf8'); } catch { continue; }

    let ast;
    try { ast = parser.parse(code, PARSE_OPTS); } catch { continue; }

    const imports = extractImportsFromAst(ast, filePath);

    traverse(ast, {
      CallExpression(nodePath) {
        const { callee, arguments: args } = nodePath.node;
        if (
          callee.type !== 'MemberExpression' ||
          callee.property.name !== 'use' ||
          args.length < 2
        ) return;

        const firstArg = args[0];
        if (firstArg.type !== 'StringLiteral') return;
        const prefix = firstArg.value.replace(/\/$/, '');

        // All identifier args after the prefix could be routers
        for (let i = 1; i < args.length; i++) {
          const arg = args[i];
          if (arg.type !== 'Identifier') continue;
          const targetFile = imports.get(arg.name);
          if (!targetFile) continue;
          if (!prefixMap.has(targetFile)) prefixMap.set(targetFile, new Set());
          prefixMap.get(targetFile).add(prefix);
        }
      },
    });
  }

  return prefixMap;
}

function normalizePath(p) {
  const normalized = '/' + p.split('/').filter(Boolean).join('/');
  return normalized === '/' ? '/' : normalized;
}

module.exports = { buildPrefixMap, normalizePath };
