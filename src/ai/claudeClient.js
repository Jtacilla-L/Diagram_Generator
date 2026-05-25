const fs = require('fs');
const path = require('path');
const { fileWalker } = require('../analyzer/fileWalker');

const DEFAULT_MODEL = 'claude-3-5-sonnet-latest';

function safeRead(filePath, maxChars = 5000) {
  try {
    return fs.readFileSync(filePath, 'utf8').slice(0, maxChars);
  } catch {
    return '';
  }
}

async function collectRepoContext(repoPath, graph) {
  const files = await fileWalker(repoPath);
  const filesSet = new Set();

  if (graph.entryFile) filesSet.add(path.resolve(graph.entryFile));

  for (const node of graph.nodes || []) {
    const absolute = path.resolve(repoPath, node.filePath);
    filesSet.add(absolute);
    if (filesSet.size >= 16) break;
  }

  if (filesSet.size < 16) {
    for (const f of files) {
      filesSet.add(path.resolve(f));
      if (filesSet.size >= 16) break;
    }
  }

  return [...filesSet]
    .map((absolutePath) => {
      const rel = path.relative(repoPath, absolutePath).replace(/\\/g, '/');
      return {
        path: rel,
        content: safeRead(absolutePath, 7000),
      };
    })
    .filter((f) => f.content);
}

function buildPrompt(graph, contextFiles) {
  const steps = (graph.logicSteps || [])
    .slice(0, 120)
    .map((s, i) => `${i + 1}. [${s.type}] ${s.text}`)
    .join('\n');

  const fileBlocks = contextFiles
    .map((f) => `### FILE: ${f.path}\n\`\`\`\n${f.content}\n\`\`\``)
    .join('\n\n');

  return [
    'Genera un diagrama Mermaid MUY detallado del flujo de este endpoint.',
    'Formato requerido:',
    '- Solo responde Mermaid valido sin markdown adicional.',
    '- Comienza con: flowchart TD',
    '- Usa nodos de decision con {}.',
    '- Usa etiquetas de ramas: si/no, case X, catch.',
    '- Representa DB como [(...)], paralelismo como [/(...)/], terminales como ([...]).',
    '- Incluye llamadas externas (mailing, keycloak, s3, etc.) cuando se detecten en codigo.',
    '- No inventes funciones que no aparezcan en los archivos.',
    '',
    `Endpoint: ${graph.endpoint}`,
    `Handler: ${graph.handlerName || 'unknown'}`,
    `Entry file: ${graph.entryFile || 'unknown'}`,
    '',
    'Pasos inferidos del analizador:',
    steps || '(sin pasos)',
    '',
    'Contexto de codigo:',
    fileBlocks,
  ].join('\n');
}

async function generateDetailedMermaidWithClaude(graph, repoPath) {
  const token = process.env.ANTHROPIC_API_KEY;
  if (!token) {
    const err = new Error('Missing ANTHROPIC_API_KEY');
    err.code = 'MISSING_TOKEN';
    throw err;
  }

  const model = process.env.ANTHROPIC_MODEL || DEFAULT_MODEL;
  const contextFiles = await collectRepoContext(repoPath, graph);
  const prompt = buildPrompt(graph, contextFiles);

  const baseUrl = process.env.ANTHROPIC_BASE_URL || 'https://api.anthropic.com';
  const res = await fetch(`${baseUrl}/v1/messages`, {
    method: 'POST',
    headers: {
      'x-api-key': token,
      'anthropic-version': '2023-06-01',
      'content-type': 'application/json',
      accept: 'application/json',
    },
    body: JSON.stringify({
      model,
      max_tokens: 4000,
      temperature: 0.1,
      system: 'Eres un analista de codigo backend experto en flujos de endpoint y Mermaid.',
      messages: [
        { role: 'user', content: prompt },
      ],
    }),
  });

  if (!res.ok) {
    const body = await res.text().catch(() => '');
    const err = new Error(`Claude API error ${res.status}: ${body.slice(0, 400)}`);
    err.code = 'CLAUDE_API_ERROR';
    throw err;
  }

  const data = await res.json();
  const content = (data?.content || [])
    .filter((c) => c?.type === 'text' && typeof c.text === 'string')
    .map((c) => c.text)
    .join('\n')
    .trim();

  if (!content) {
    const err = new Error('Empty response from Claude API');
    err.code = 'EMPTY_AI_RESPONSE';
    throw err;
  }

  const cleaned = content
    .replace(/^```mermaid\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/```$/i, '')
    .trim();

  if (!/^flowchart\s+T[D|B]/i.test(cleaned)) {
    const err = new Error('AI did not return a valid Mermaid flowchart');
    err.code = 'INVALID_AI_MERMAID';
    throw err;
  }

  return { mermaid: cleaned, model };
}

module.exports = { generateDetailedMermaidWithClaude };
