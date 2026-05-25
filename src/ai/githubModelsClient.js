const fs = require('fs');
const path = require('path');

const DEFAULT_MODEL = 'gpt-4o';

function safeRead(filePath, maxChars = 6000) {
  try {
    return fs.readFileSync(filePath, 'utf8').slice(0, maxChars);
  } catch {
    return '';
  }
}

// Only files in these layers are relevant to the endpoint flow.
const FLOW_TYPES = new Set(['route', 'controller', 'service', 'manager', 'repository']);

// Collect only files that belong to the direct call chain AND are a recognized
// flow layer (route → controller → service → manager → repository).
// Skips models, middlewares, utilities, and other noise.
function collectRepoContext(repoPath, graph) {
  // Build a quick lookup: relPath → node type
  const nodeTypeMap = new Map(
    (graph.nodes || []).map(n => [n.filePath, n.type])
  );

  const seen = new Set();
  const ordered = [];

  function addFile(relOrAbsPath) {
    const abs = path.isAbsolute(relOrAbsPath)
      ? relOrAbsPath
      : path.resolve(repoPath, relOrAbsPath);
    if (!seen.has(abs) && ordered.length < 8) {
      seen.add(abs);
      ordered.push(abs);
    }
  }

  function isFlowFile(relPath) {
    const type = nodeTypeMap.get(relPath);
    return !type || FLOW_TYPES.has(type); // include unknowns only at entry
  }

  // Level 0: entry file always included (it IS the handler)
  if (graph.entryFile) addFile(graph.entryFile);

  const entryRel = graph.entryFile
    ? path.relative(repoPath, path.resolve(graph.entryFile)).replace(/\\/g, '/')
    : null;

  // Level 1: direct dependencies of the entry file — filter by flow type
  const directDeps = (graph.edges || [])
    .filter(e => e.from === entryRel && isFlowFile(e.to))
    .map(e => e.to);

  for (const dep of directDeps) addFile(dep);

  // Level 2: dependencies of level-1 files — filter by flow type
  const level2Deps = (graph.edges || [])
    .filter(e => directDeps.includes(e.from) && isFlowFile(e.to))
    .map(e => e.to);

  for (const dep of level2Deps) addFile(dep);

  return ordered
    .map((abs) => ({
      path: path.relative(repoPath, abs).replace(/\\/g, '/'),
      content: safeRead(abs, 6000),
    }))
    .filter((f) => f.content);
}

const SYSTEM_PROMPT = `
You are a senior software architect and backend systems analyst.

Your task is to deeply analyze backend source code and generate accurate Mermaid flowcharts that describe:

- Endpoint flow
- Service orchestration
- Controller execution paths
- Database interactions
- External API calls
- Validation logic   
- Async/background processes
- Error handling flow
- Authentication/authorization flow when present

Rules:
- Return ONLY valid Mermaid code
- Do NOT use markdown
- Do NOT add explanations
- Do NOT wrap the response in triple backticks
- Use clean and professional architecture naming
- Generate diagrams that are easy to read
- Prefer flowchart TD format
- Group related components logically
- Infer architectural relationships from the code
- Include important method calls and dependencies
- Avoid duplicated nodes
- Use meaningful labels

Example format:

flowchart TD
    A[Client]
    B[Controller]
    C[Service]
    D[(Database)]

    A --> B
    B --> C
    C --> D
`.trim();

function buildUserPrompt(graph, contextFiles) {
  const entryRel = graph.entryFile && graph.repoPath
    ? path.relative(graph.repoPath, path.resolve(graph.entryFile)).replace(/\\/g, '/')
    : graph.entryFile || 'unknown';

  const flowHint = graph.internalFlowMermaid
    ? `\nPre-extracted execution steps (use as reference only):\n${graph.internalFlowMermaid}\n`
    : '';

  const sourceCode = contextFiles
    .map((f) => `### FILE: ${f.path}\n\`\`\`\n${f.content}\n\`\`\``)
    .join('\n\n');

  return `Generate a Mermaid flowchart for this specific endpoint ONLY:

  Endpoint:        ${graph.endpoint}
  Handler:         ${graph.handlerName || 'unknown'}
  Handler file:    ${entryRel}
  Files analyzed:  ${contextFiles.map(f => f.path).join(', ')}
${flowHint}
SOURCE CODE (direct call chain of this endpoint):

${sourceCode}`;
}

// Robustly extracts the Mermaid diagram from the AI response regardless of
// how the model decided to wrap it.
function extractMermaid(raw) {
  const mermaidBlock = raw.match(/```mermaid\s*([\s\S]*?)```/i);
  if (mermaidBlock) return mermaidBlock[1].trim();

  const codeBlock = raw.match(/```\s*(flowchart[\s\S]*?)```/i);
  if (codeBlock) return codeBlock[1].trim();

  const rawFlow = raw.match(/(flowchart\s+(?:TD|TB|LR|RL)[\s\S]*)/i);
  if (rawFlow) return rawFlow[1].trim();

  return raw.trim();
}

async function generateDetailedMermaidWithGitHubModels(graph, repoPath) {
  const token = process.env.GITHUB_TOKEN;
  if (!token) {
    const err = new Error('Missing GITHUB_TOKEN');
    err.code = 'MISSING_TOKEN';
    throw err;
  }

  const model = process.env.GITHUB_MODEL || DEFAULT_MODEL;
  const contextFiles = collectRepoContext(repoPath, graph);

  console.log(`[AI] endpoint: ${graph.endpoint}`);
  console.log(`[AI] handler:  ${graph.handlerName || 'unknown'}`);
  console.log(`[AI] files:    ${contextFiles.map(f => f.path).join(', ')}`);

  const userPrompt = buildUserPrompt(graph, contextFiles);

  const res = await fetch('https://models.github.ai/inference/chat/completions', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      Accept: 'application/json',
      'X-GitHub-Api-Version': '2022-11-28',
    },
    body: JSON.stringify({
      model,
      temperature: 0.1,
      max_tokens: 4000,
      messages: [
        { role: 'system', content: SYSTEM_PROMPT },
        { role: 'user', content: userPrompt },
      ],
    }),
  });

  if (!res.ok) {
    const body = await res.text().catch(() => '');
    const err = new Error(`GitHub Models error ${res.status}: ${body.slice(0, 400)}`);
    err.code = 'GITHUB_MODELS_ERROR';
    throw err;
  }

  const data = await res.json();
  const raw = data?.choices?.[0]?.message?.content;
  if (!raw || typeof raw !== 'string') {
    const err = new Error('Empty response from GitHub Models');
    err.code = 'EMPTY_AI_RESPONSE';
    throw err;
  }

  const cleaned = extractMermaid(raw);

  if (!/^flowchart\s+(TD|TB|LR|RL)/i.test(cleaned)) {
    const err = new Error('AI did not return a valid Mermaid flowchart');
    err.code = 'INVALID_AI_MERMAID';
    throw err;
  }

  return { mermaid: cleaned, model };
}

module.exports = { generateDetailedMermaidWithGitHubModels };
