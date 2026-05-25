const fs = require('fs');
const path = require('path');
const parser = require('@babel/parser');
const traverse = require('@babel/traverse').default;
const { resolveImport } = require('./importResolver');

const PARSE_OPTS = {
  sourceType: 'unambiguous',
  plugins: ['typescript', 'jsx', ['decorators', { decoratorsBeforeExport: true }], 'importMeta', 'dynamicImport'],
  errorRecovery: true,
};

const TYPE_PATTERNS = [
  { pattern: /route/i,      type: 'route' },
  { pattern: /controller/i, type: 'controller' },
  { pattern: /service/i,    type: 'service' },
  { pattern: /repositor/i,  type: 'repository' },
  { pattern: /manager/i,    type: 'manager' },
  { pattern: /middleware/i, type: 'middleware' },
  { pattern: /model/i,      type: 'model' },
];

function classifyNode(filePath) {
  for (const { pattern, type } of TYPE_PATTERNS) {
    if (pattern.test(filePath)) return type;
  }
  return 'unknown';
}

/**
 * Extracts all imported local specifiers from a file's AST.
 * Returns Map<localName, absolutePath>
 */
function extractImports(ast, fromFile) {
  const imports = new Map();
  traverse(ast, {
    // ESM: import { foo } from './foo'  /  import foo from './foo'
    ImportDeclaration(nodePath) {
      const resolved = resolveImport(nodePath.node.source.value, fromFile);
      if (!resolved) return;
      for (const spec of nodePath.node.specifiers) {
        const local = spec.local.name;
        imports.set(local, resolved);
      }
    },
    // CJS: const { foo } = require('./foo')  /  const foo = require('./foo')
    VariableDeclarator(nodePath) {
      const init = nodePath.node.init;
      if (!init || init.type !== 'CallExpression') return;
      if (init.callee.name !== 'require') return;
      const arg = init.arguments[0];
      if (!arg || arg.type !== 'StringLiteral') return;
      const resolved = resolveImport(arg.value, fromFile);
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
 * BFS from entryFile, building a FlowGraph.
 * @param {string} entryFile  - absolute path of the entry file
 * @param {string} repoPath   - repository root (for relative paths)
 * @returns {{ nodes: object[], edges: object[] }}
 */
function buildCallGraph(entryFile, repoPath) {
  const nodes = new Map(); // id → FlowNode
  const edges = [];
  const queue = [entryFile];
  const visited = new Set();

  while (queue.length > 0) {
    const filePath = queue.shift();
    if (visited.has(filePath)) continue;
    visited.add(filePath);

    let code;
    try {
      code = fs.readFileSync(filePath, 'utf8');
    } catch {
      continue;
    }

    let ast;
    try {
      ast = parser.parse(code, PARSE_OPTS);
    } catch {
      continue;
    }

    const relPath = path.relative(repoPath, filePath).replace(/\\/g, '/');
    const fileName = path.basename(filePath, path.extname(filePath));
    const nodeId = relPath;
    const type = classifyNode(relPath);

    if (!nodes.has(nodeId)) {
      nodes.set(nodeId, { id: nodeId, filePath: relPath, functionName: fileName, type });
    }

    const imports = extractImports(ast, filePath);

    // For each imported local used in a call expression, add edge + enqueue
    traverse(ast, {
      CallExpression(nodePath) {
        const callee = nodePath.node.callee;
        let calleeName = null;
        if (callee.type === 'Identifier') calleeName = callee.name;
        else if (callee.type === 'MemberExpression' && callee.object.type === 'Identifier') {
          calleeName = callee.object.name;
        }
        if (!calleeName || !imports.has(calleeName)) return;

        const targetFile = imports.get(calleeName);
        const targetRel = path.relative(repoPath, targetFile).replace(/\\/g, '/');
        const targetId = targetRel;

        if (!nodes.has(targetId)) {
          const targetName = path.basename(targetFile, path.extname(targetFile));
          nodes.set(targetId, {
            id: targetId,
            filePath: targetRel,
            functionName: targetName,
            type: classifyNode(targetRel),
          });
        }

        const edgeKey = `${nodeId}->${targetId}`;
        if (!edges.some(e => e.from === nodeId && e.to === targetId)) {
          edges.push({ from: nodeId, to: targetId });
        }

        if (!visited.has(targetFile)) queue.push(targetFile);
      },
    });
  }

  return { nodes: [...nodes.values()], edges };
}

module.exports = { buildCallGraph };
