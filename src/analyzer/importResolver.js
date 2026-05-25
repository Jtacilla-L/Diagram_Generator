const path = require('path');
const fs = require('fs');

const EXTENSIONS = ['.js', '.ts', '.jsx', '.tsx'];

/**
 * Resolves a relative import/require specifier to an absolute path.
 * Returns null if the module cannot be resolved within the repo.
 * @param {string} specifier - e.g. './services/userService' or '../models/User'
 * @param {string} fromFile  - absolute path of the importing file
 * @returns {string|null}
 */
function resolveImport(specifier, fromFile) {
  // Only resolve relative paths (skip node_modules)
  if (!specifier.startsWith('.')) return null;

  const base = path.resolve(path.dirname(fromFile), specifier);

  // Try exact path first
  if (fs.existsSync(base) && fs.statSync(base).isFile()) return base;

  // Try with each extension
  for (const ext of EXTENSIONS) {
    const candidate = base + ext;
    if (fs.existsSync(candidate)) return candidate;
  }

  // Try as directory index
  for (const ext of EXTENSIONS) {
    const candidate = path.join(base, `index${ext}`);
    if (fs.existsSync(candidate)) return candidate;
  }

  return null;
}

module.exports = { resolveImport };
