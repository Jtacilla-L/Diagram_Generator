const fs = require('fs');
const path = require('path');
const parser = require('@babel/parser');
const traverse = require('@babel/traverse').default;
const { fileWalker } = require('./fileWalker');
const { routeParser } = require('./routeParser');
const { resolveImport } = require('./importResolver');
const { buildCallGraph } = require('./callGraphBuilder');
const { extractInternalLogic } = require('./logicExtractor');
const { buildPrefixMap, normalizePath } = require('./prefixResolver');

const PARSE_OPTS = {
  sourceType: 'unambiguous',
  plugins: ['typescript', 'jsx', ['decorators', { decoratorsBeforeExport: true }], 'importMeta', 'dynamicImport'],
  errorRecovery: true,
};

/**
 * Given a route file and a handler name, resolves the file that exports that handler.
 * Falls back to the route file itself if not found.
 */
function resolveHandlerFile(routeFile, handlerName) {
  if (!handlerName) return routeFile;
  let code;
  try { code = fs.readFileSync(routeFile, 'utf8'); } catch { return routeFile; }

  let ast;
  try { ast = parser.parse(code, PARSE_OPTS); } catch { return routeFile; }

  let resolved = null;
  traverse(ast, {
    ImportDeclaration(nodePath) {
      for (const spec of nodePath.node.specifiers) {
        if (spec.local.name === handlerName) {
          resolved = resolveImport(nodePath.node.source.value, routeFile);
          nodePath.stop();
        }
      }
    },
    VariableDeclarator(nodePath) {
      const init = nodePath.node.init;
      if (!init || init.type !== 'CallExpression' || init.callee.name !== 'require') return;
      const arg = init.arguments[0];
      if (!arg || arg.type !== 'StringLiteral') return;
      const id = nodePath.node.id;
      let found = false;
      if (id.type === 'Identifier' && id.name === handlerName) found = true;
      if (id.type === 'ObjectPattern') {
        found = id.properties.some(p => p.value?.name === handlerName || p.key?.name === handlerName);
      }
      if (found) {
        resolved = resolveImport(arg.value, routeFile);
        nodePath.stop();
      }
    },
  });

  return resolved || routeFile;
}

/**
 * Analyzes a repository and returns a FlowGraph for the given endpoint.
 * @param {string} endpoint  - e.g. "GET /api/users/:id"
 * @param {string} repoPath  - absolute path to the repository root
 * @param {{ signal?: AbortSignal }} [options]
 * @returns {Promise<FlowGraph>}
 */
async function analyze(endpoint, repoPath, options = {}) {
  const { signal } = options;

  const files = await fileWalker(repoPath);
  const prefixMap = buildPrefixMap(files);

  let routeFile = null;
  let handlerName = null;

  for (const filePath of files) {
    if (signal?.aborted) throw Object.assign(new Error('Aborted'), { name: 'AbortError' });

    let code;
    try {
      code = fs.readFileSync(filePath, 'utf8');
    } catch (err) {
      console.error(`[analyzer] Cannot read ${filePath}: ${err.message}`);
      continue;
    }

    const routes = routeParser(code);
    const prefixes = prefixMap.has(filePath) ? [...prefixMap.get(filePath)] : [''];

    for (const r of routes) {
      for (const prefix of prefixes) {
        const fullPath = normalizePath(prefix + r.path);
        if (`${r.method} ${fullPath}` === endpoint) {
          routeFile = filePath;
          handlerName = r.handlerName;
          break;
        }
      }
      if (routeFile) break;
    }
    if (routeFile) break;
  }

  if (!routeFile) {
    const err = new Error(`Endpoint not found in repository: ${endpoint}`);
    err.code = 'ENDPOINT_NOT_FOUND';
    throw err;
  }

  if (signal?.aborted) throw Object.assign(new Error('Aborted'), { name: 'AbortError' });

  // Resolve the actual handler file (controller) as the graph entry point
  const entryFile = resolveHandlerFile(routeFile, handlerName);

  const { nodes, edges } = buildCallGraph(entryFile, repoPath);
  const { handlerName: resolvedHandlerName, logicSteps, internalFlowMermaid } = extractInternalLogic(entryFile, handlerName, endpoint);

  return {
    nodes,
    edges,
    entryFile,
    handlerName: resolvedHandlerName,
    logicSteps,
    internalFlowMermaid,
    endpoint,
    repoPath,
    generatedAt: new Date().toISOString(),
  };
}

module.exports = { analyze };
