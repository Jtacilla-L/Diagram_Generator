const ignoreWalk = require('ignore-walk');
const path = require('path');

const VALID_EXTS = new Set(['.js', '.ts', '.jsx', '.tsx']);
const EXCLUDED_DIRS = new Set(['node_modules', '.git', '__tests__']);

// Supertest / Jest calls like request(app).get('/path') match the route
// pattern and produce false positives. Exclude test/spec files entirely.
const TEST_FILE_RE = /\.(test|spec)\.[jt]sx?$/;

/**
 * Lists all .js/.ts/.jsx/.tsx files in repoPath, respecting .gitignore.
 * Excludes node_modules, .git, __tests__ directories and *.test/spec.* files.
 * @param {string} repoPath
 * @returns {Promise<string[]>} absolute paths
 */
async function fileWalker(repoPath) {
  const files = await ignoreWalk({
    path: repoPath,
    ignoreFiles: ['.gitignore'],
    includeEmpty: false,
  });
  return files
    .filter(f => {
      const parts = f.split(/[\\/]/);
      if (parts.some(p => EXCLUDED_DIRS.has(p))) return false;
      if (TEST_FILE_RE.test(path.basename(f))) return false;
      return VALID_EXTS.has(path.extname(f));
    })
    .map(f => path.join(repoPath, f));
}

module.exports = { fileWalker };
