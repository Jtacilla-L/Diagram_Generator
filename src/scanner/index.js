const fs = require('fs');
const { fileWalker } = require('../analyzer/fileWalker');
const { routeParser } = require('../analyzer/routeParser');
const { buildPrefixMap, normalizePath } = require('../analyzer/prefixResolver');

/**
 * Scans a repository and returns all detected HTTP endpoints (deduplicated).
 * Resolves app.use('/prefix', router) to produce full paths like GET /login/signin.
 * @param {string} repoPath
 * @returns {Promise<string[]>} e.g. ["GET /api/users/:id", "POST /api/users"]
 */
async function scan(repoPath) {
  const files = await fileWalker(repoPath);
  const prefixMap = buildPrefixMap(files);

  const seen = new Set();
  const endpoints = [];

  for (const filePath of files) {
    let code;
    try { code = fs.readFileSync(filePath, 'utf8'); } catch { continue; }

    const routes = routeParser(code);
    if (routes.length === 0) continue;

    const prefixes = prefixMap.has(filePath)
      ? [...prefixMap.get(filePath)]
      : [''];

    for (const { method, path: routePath } of routes) {
      for (const prefix of prefixes) {
        const fullPath = normalizePath(prefix + routePath);
        const key = `${method} ${fullPath}`;
        if (!seen.has(key)) {
          seen.add(key);
          endpoints.push(key);
        }
      }
    }
  }

  return endpoints;
}

module.exports = { scan };
