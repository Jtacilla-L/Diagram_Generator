/**
 * Sanitizes a node ID for use in Mermaid (replaces special chars with _).
 */
function sanitizeId(id) {
  return id.replace(/[^a-zA-Z0-9]/g, '_');
}

/**
 * Converts a FlowGraph into a Mermaid flowchart TD string.
 * @param {{ nodes: object[], edges: object[] }} graph
 * @returns {string}
 */
function buildMermaid(graph) {
  const lines = ['flowchart TD'];

  for (const node of graph.nodes) {
    const safeId = sanitizeId(node.id);
    const label = `${node.filePath}\\n${node.functionName}`;
    lines.push(`  ${safeId}["${label}"]`);
  }

  for (const edge of graph.edges) {
    lines.push(`  ${sanitizeId(edge.from)} --> ${sanitizeId(edge.to)}`);
  }

  return lines.join('\n');
}

module.exports = { buildMermaid, sanitizeId };
