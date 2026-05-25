require('dotenv').config();
const express = require('express');
const path = require('path');
const fs = require('fs');
const { scan } = require('./scanner/index');
const { analyze } = require('./analyzer/index');
const { generate } = require('./docGenerator/index');
const { sanitizeFileName } = require('./docGenerator/fileNameSanitizer');
const { generateDetailedMermaidWithGitHubModels } = require('./ai/githubModelsClient');
const { generateDetailedMermaidWithClaude } = require('./ai/claudeClient');

const app = express();
app.use(express.json());
app.use(express.static(path.join(__dirname, '..', 'public')));

app.get('/health', (_req, res) => res.json({ status: 'ok' }));

// ── helpers ──────────────────────────────────────────────────────────────────

function validateRepoPath(repoPath, res) {
  if (!repoPath || !repoPath.trim())
    return res.status(400).json({ error: 'VALIDATION_ERROR', message: 'El campo repoPath es obligatorio' });
  if (!fs.existsSync(repoPath) || !fs.statSync(repoPath).isDirectory())
    return res.status(400).json({ error: 'VALIDATION_ERROR', message: `El directorio especificado no existe: ${repoPath}` });
  return null;
}

function withTimeout(fn, ms) {
  const controller = new AbortController();
  const id = setTimeout(() => controller.abort(), ms);
  return fn(controller.signal).finally(() => clearTimeout(id));
}

// ── POST /api/scan ────────────────────────────────────────────────────────────

app.post('/api/scan', async (req, res) => {
  const { repoPath } = req.body || {};
  const invalid = validateRepoPath(repoPath, res);
  if (invalid !== null) return;

  try {
    const endpoints = await withTimeout(
      () => scan(repoPath),
      30_000
    );

    if (endpoints.length === 0)
      return res.status(404).json({ error: 'NO_ENDPOINTS_FOUND', message: 'No se detectaron endpoints en el repositorio' });

    const repoName = path.basename(repoPath);
    const diagramStates = {};
    for (const endpoint of endpoints) {
      const [method, ...rest] = endpoint.split(' ');
      const fileName = sanitizeFileName(method, rest.join(' '));
      diagramStates[endpoint] = fs.existsSync(path.join(repoName, fileName)) ? 'present' : 'absent';
    }

    return res.json({ endpoints, diagramStates });
  } catch (err) {
    if (err.name === 'AbortError')
      return res.status(408).json({ error: 'TIMEOUT', message: 'Scan exceeded 30 seconds' });
    return res.status(500).json({ error: 'INTERNAL_ERROR', message: err.message });
  }
});

// ── POST /api/analyze ─────────────────────────────────────────────────────────

app.post('/api/analyze', async (req, res) => {
  const { endpoint, repoPath } = req.body || {};

  const invalid = validateRepoPath(repoPath, res);
  if (invalid !== null) return;

  if (!endpoint || !endpoint.trim())
    return res.status(400).json({ error: 'VALIDATION_ERROR', message: 'El campo endpoint es obligatorio' });

  if (!/^[A-Z]+ \/.+/.test(endpoint.trim()))
    return res.status(400).json({ error: 'VALIDATION_ERROR', message: 'Formato inválido. Use: METHOD /path (ej: GET /api/users)' });

  try {
    const { mermaidContent, outputFilePath, isUpdate } = await withTimeout(
      (signal) => analyze(endpoint.trim(), repoPath, { signal }).then(graph => generate(graph)),
      30_000
    );

    return res.json({ mermaidContent, outputFile: { path: outputFilePath, isUpdate } });
  } catch (err) {
    if (err.name === 'AbortError')
      return res.status(408).json({ error: 'TIMEOUT', message: 'Analysis exceeded 30 seconds' });
    if (err.code === 'ENDPOINT_NOT_FOUND')
      return res.status(404).json({ error: 'ENDPOINT_NOT_FOUND', message: err.message });
    return res.status(500).json({ error: 'INTERNAL_ERROR', message: err.message });
  }
});

// ── POST /api/analyze-ai ─────────────────────────────────────────────────────

app.post('/api/analyze-ai', async (req, res) => {
  const { endpoint, repoPath } = req.body || {};
  const requestedProvider = (req.body?.aiProvider || process.env.AI_PROVIDER || 'github').toLowerCase();
  const aiProvider = ['github', 'claude'].includes(requestedProvider) ? requestedProvider : 'github';
  const defaultModel = aiProvider === 'claude'
    ? (process.env.ANTHROPIC_MODEL || 'claude-3-5-sonnet-latest')
    : (process.env.GITHUB_MODEL || 'gpt-4.1-mini');

  const invalid = validateRepoPath(repoPath, res);
  if (invalid !== null) return;

  if (!endpoint || !endpoint.trim())
    return res.status(400).json({ error: 'VALIDATION_ERROR', message: 'El campo endpoint es obligatorio' });

  if (!/^[A-Z]+ \/.+/.test(endpoint.trim()))
    return res.status(400).json({ error: 'VALIDATION_ERROR', message: 'Formato inválido. Use: METHOD /path (ej: GET /api/users)' });

  try {
    const graph = await withTimeout(
      (signal) => analyze(endpoint.trim(), repoPath, { signal }),
      45_000
    );

    let aiMermaid = null;
    let aiMeta = {
      used: false,
      fallback: false,
      provider: aiProvider,
      model: defaultModel,
      warning: null,
    };

    try {
      const aiResult = await withTimeout(
        () => aiProvider === 'claude'
          ? generateDetailedMermaidWithClaude(graph, repoPath)
          : generateDetailedMermaidWithGitHubModels(graph, repoPath),
        45_000
      );
      aiMermaid = aiResult.mermaid;
      aiMeta = {
        used: true,
        fallback: false,
        provider: aiProvider,
        model: aiResult.model,
        warning: null,
      };
    } catch (aiErr) {
      aiMeta = {
        used: false,
        fallback: true,
        provider: aiProvider,
        model: defaultModel,
        warning: `AI fallback activado: ${aiErr.message}`,
      };
    }

    const fallbackMermaid = graph.internalFlowMermaid || undefined;
    const { mermaidContent, outputFilePath, isUpdate } = await generate(graph, {
      overrideMermaidContent: aiMermaid || fallbackMermaid,
    });

    return res.json({ mermaidContent, outputFile: { path: outputFilePath, isUpdate }, ai: aiMeta });
  } catch (err) {
    if (err.name === 'AbortError')
      return res.status(408).json({ error: 'TIMEOUT', message: 'Analysis exceeded time limit' });
    if (err.code === 'ENDPOINT_NOT_FOUND')
      return res.status(404).json({ error: 'ENDPOINT_NOT_FOUND', message: err.message });
    return res.status(500).json({ error: 'INTERNAL_ERROR', message: err.message });
  }
});

// ── GET /api/browse ──────────────────────────────────────────────────────────

app.get('/api/browse', (req, res) => {
  const os = require('os');
  let dirPath = req.query.path || os.homedir();

  // Resolve and normalize
  dirPath = path.resolve(dirPath);

  try {
    const stat = fs.statSync(dirPath);
    if (!stat.isDirectory())
      return res.status(400).json({ error: 'NOT_A_DIRECTORY', message: 'La ruta no es un directorio' });
  } catch {
    return res.status(400).json({ error: 'NOT_FOUND', message: 'Directorio no encontrado' });
  }

  const parentPath = path.dirname(dirPath);
  const isRoot = parentPath === dirPath;

  let entries = [];
  try {
    entries = fs.readdirSync(dirPath, { withFileTypes: true })
      .filter(e => e.isDirectory() && !e.name.startsWith('.') && e.name !== 'node_modules')
      .map(e => ({ name: e.name, path: path.join(dirPath, e.name) }))
      .sort((a, b) => a.name.localeCompare(b.name));
  } catch {
    entries = [];
  }

  return res.json({ current: dirPath, parent: isRoot ? null : parentPath, entries });
});

// ── GET /api/view ─────────────────────────────────────────────────────────────

app.get('/api/view', (req, res) => {
  const { endpoint, repoPath } = req.query;

  const invalid = validateRepoPath(repoPath, res);
  if (invalid !== null) return;

  if (!endpoint || !endpoint.trim())
    return res.status(400).json({ error: 'VALIDATION_ERROR', message: 'El campo endpoint es obligatorio' });

  const [method, ...rest] = endpoint.trim().split(' ');
  const repoName = path.basename(repoPath);
  const fileName = sanitizeFileName(method, rest.join(' '));
  const mdPath = path.join(repoName, fileName);

  if (!fs.existsSync(mdPath))
    return res.status(404).json({ error: 'DIAGRAM_NOT_FOUND', message: 'El diagrama no existe aún para este endpoint' });

  const content = fs.readFileSync(mdPath, 'utf8');
  // Extract mermaid block
  const match = content.match(/```mermaid\n([\s\S]*?)```/);
  const mermaidContent = match ? match[1].trim() : '';

  return res.json({ mermaidContent });
});

// ─────────────────────────────────────────────────────────────────────────────

const PORT = process.env.PORT || 3002;
if (require.main === module) {
  app.listen(PORT, () => console.log(`Server running on http://localhost:${PORT}`));
}

module.exports = app;
