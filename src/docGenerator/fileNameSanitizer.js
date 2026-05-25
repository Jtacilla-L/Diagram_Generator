/**
 * Sanitizes an HTTP method + path into a safe filename.
 * Removes query/hash and replaces filename-invalid chars with _.
 * @param {string} method - e.g. "GET"
 * @param {string} routePath - e.g. "/api/users/:id"
 * @returns {string} e.g. "GET__api_users__id.md"
 */
function sanitizeFileName(method, routePath) {
  const withoutQuery = String(routePath || '').split(/[?#]/)[0];
  // Windows-invalid chars: < > : " / \ | ? * plus whitespace
  const sanitized = withoutQuery.replace(/[<>:"/\\|?*\s]/g, '_');
  return `${method.toUpperCase()}_${sanitized}.md`;
}

module.exports = { sanitizeFileName };
