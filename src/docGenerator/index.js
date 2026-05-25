const fs = require('fs');
const path = require('path');
const { sanitizeFileName } = require('./fileNameSanitizer');
const { buildMermaid } = require('./mermaidBuilder');

/**
 * Generates a .md file for the given FlowGraph.
 * Saves to {Repo_Name}/{METHOD}_{path_sanitized}.md relative to cwd.
 * @param {FlowGraph} graph
 * @param {{ overrideMermaidContent?: string }} [options]
 * @returns {Promise<{ outputFilePath: string, mermaidContent: string, isUpdate: boolean }>}
 */
async function generate(graph, options = {}) {
  const { overrideMermaidContent } = options;
  const [method, ...rest] = graph.endpoint.split(' ');
  const routePath = rest.join(' ');
  const repoName = path.basename(graph.repoPath);
  const fileName = sanitizeFileName(method, routePath);
  const outputFilePath = path.join(repoName, fileName);

  // Ensure directory exists
  fs.mkdirSync(repoName, { recursive: true });

  const isUpdate = fs.existsSync(outputFilePath);
  const mermaidContent = overrideMermaidContent || graph.internalFlowMermaid || buildMermaid(graph);

  const tableRows = graph.nodes
    .map(n => `| \`${n.filePath}\` | \`${n.functionName}\` | ${n.type} |`)
    .join('\n');

  const logicStepsMarkdown = (graph.logicSteps || [])
    .slice(0, 80)
    .map((s, i) => `${i + 1}. [${s.type}] ${s.text}`)
    .join('\n');

  // Show module-level dependency graph as secondary context only when the main
  // diagram is already the execution flow (avoids showing the same content twice)
  const moduleDepsSection = graph.nodes?.length > 0 && (graph.internalFlowMermaid || overrideMermaidContent)
    ? `\n## Module Dependencies\n\n\`\`\`mermaid\n${buildMermaid(graph)}\n\`\`\`\n`
    : '';

  const logicStepsSection = logicStepsMarkdown
    ? `\n## Internal Logic Steps\n\n${logicStepsMarkdown}\n`
    : '';

  const entryInfoSection = graph.entryFile
    ? `\n## Entry Point\n\n- Handler file: \`${graph.entryFile}\`\n- Handler function: \`${graph.handlerName || 'unknown'}\`\n`
    : '';

  const content = `# Flow: ${graph.endpoint}

> Generated: ${graph.generatedAt}

## Diagram

\`\`\`mermaid
${mermaidContent}
\`\`\`

${entryInfoSection}

${moduleDepsSection}

${logicStepsSection}

## Files and Functions

| File | Function/Class | Type |
|------|---------------|------|
${tableRows}
`;

  fs.writeFileSync(outputFilePath, content, 'utf8');

  return { outputFilePath, mermaidContent, isUpdate };
}

module.exports = { generate };
