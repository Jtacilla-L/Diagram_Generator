/**
 * @jest-environment jsdom
 */
'use strict';

const fc = require('fast-check');
const fs = require('fs');
const path = require('path');

const html = fs.readFileSync(path.join(__dirname, '../../public/index.html'), 'utf8');
const appCode = fs.readFileSync(path.join(__dirname, '../../public/app.js'), 'utf8');

function setupDOM() {
  document.documentElement.innerHTML = html;
  global.mermaid = {
    initialize: jest.fn(),
    render: jest.fn().mockResolvedValue({ svg: '<svg>ok</svg>' }),
  };
  // eslint-disable-next-line no-new-func
  new Function('mermaid', appCode)(global.mermaid);
}

beforeEach(() => {
  localStorage.clear();
  setupDOM();
  global.fetch = jest.fn();
});
afterEach(() => jest.clearAllMocks());

const wait = (ms = 50) => new Promise(r => setTimeout(r, ms));

async function doScan(endpoints, diagramStates) {
  global.fetch.mockResolvedValueOnce({
    ok: true,
    json: async () => ({ endpoints, diagramStates }),
  });
  document.getElementById('repo-path').value = '/some/repo';
  document.getElementById('btn-scan').click();
  await wait();
}

// ── Task 11 ───────────────────────────────────────────────────────────────────

test('campo vacío muestra error sin llamar al backend', () => {
  document.getElementById('repo-path').value = '';
  document.getElementById('btn-scan').click();
  expect(document.getElementById('error-msg').style.display).toBe('block');
  expect(global.fetch).not.toHaveBeenCalled();
});

// Feature: endpoint-flow-doc-generator, Property 1
test('Property 1: whitespace-only repoPath rejected without fetch', () => {
  fc.assert(fc.property(
    fc.stringMatching(/^\s+$/),
    (ws) => {
      document.getElementById('repo-path').value = ws;
      global.fetch = jest.fn();
      document.getElementById('btn-scan').click();
      expect(global.fetch).not.toHaveBeenCalled();
    }
  ), { numRuns: 50 });
});

test('spinner visible during scan, hidden after', async () => {
  global.fetch = jest.fn().mockResolvedValue({
    ok: true,
    json: async () => ({ endpoints: ['GET /api/users'], diagramStates: { 'GET /api/users': 'absent' } }),
  });
  document.getElementById('repo-path').value = '/some/repo';
  document.getElementById('btn-scan').click();
  expect(document.getElementById('spinner').style.display).toBe('block');
  await wait();
  expect(document.getElementById('spinner').style.display).toBe('none');
});

test('Endpoint_List renders present/absent badges', async () => {
  await doScan(
    ['GET /api/users', 'POST /api/items'],
    { 'GET /api/users': 'present', 'POST /api/items': 'absent' }
  );
  const items = document.querySelectorAll('#endpoint-list li');
  expect(items.length).toBe(2);
  expect(items[0].querySelector('.badge-present')).not.toBeNull();
  expect(items[1].querySelector('.badge-absent')).not.toBeNull();
});

test('absent endpoint shows only Generar button', async () => {
  await doScan(['GET /api/users'], { 'GET /api/users': 'absent' });
  document.querySelector('#endpoint-list li').click();
  expect(document.getElementById('btn-generate').style.display).toBe('inline-block');
  expect(document.getElementById('btn-update').style.display).toBe('none');
  expect(document.getElementById('btn-view').style.display).toBe('none');
});

test('present endpoint shows Actualizar and Ver buttons', async () => {
  await doScan(['GET /api/users'], { 'GET /api/users': 'present' });
  document.querySelector('#endpoint-list li').click();
  expect(document.getElementById('btn-generate').style.display).toBe('none');
  expect(document.getElementById('btn-update').style.display).toBe('inline-block');
  expect(document.getElementById('btn-view').style.display).toBe('inline-block');
});

// ── Task 12 ───────────────────────────────────────────────────────────────────

async function doAnalyze(isUpdate) {
  const state = isUpdate ? 'present' : 'absent';
  const btn = isUpdate ? 'btn-update' : 'btn-generate';
  await doScan(['GET /api/users'], { 'GET /api/users': state });
  document.querySelector('#endpoint-list li').click();
  global.fetch.mockResolvedValueOnce({
    ok: true,
    json: async () => ({
      mermaidContent: 'flowchart TD\n  A --> B',
      outputFile: { path: 'repo/GET__api_users.md', isUpdate },
    }),
  });
  document.getElementById(btn).click();
  await wait();
}

test('Generar shows "creado" notification', async () => {
  await doAnalyze(false);
  expect(document.getElementById('notification').textContent).toContain('creado');
});

test('Actualizar shows "actualizado" notification', async () => {
  await doAnalyze(true);
  expect(document.getElementById('notification').textContent).toContain('actualizado');
});

test('download link points to correct path', async () => {
  await doAnalyze(false);
  const link = document.querySelector('#download-links a');
  expect(link).not.toBeNull();
  expect(link.getAttribute('href')).toContain('GET__api_users.md');
});

test('action-spinner hidden after analyze response', async () => {
  await doAnalyze(false);
  expect(document.getElementById('action-spinner').style.display).toBe('none');
});

test('AI analyze button calls /api/analyze-ai', async () => {
  await doScan(['GET /api/users'], { 'GET /api/users': 'absent' });
  document.querySelector('#endpoint-list li').click();

  global.fetch.mockResolvedValueOnce({
    ok: true,
    json: async () => ({
      mermaidContent: 'flowchart TD\n  A --> B',
      outputFile: { path: 'repo/GET__api_users.md', isUpdate: false },
      ai: { used: false, fallback: true },
    }),
  });

  document.getElementById('btn-generate-ai').click();
  await wait();

  const analyzeAiCall = global.fetch.mock.calls.find(c => String(c[0]).includes('/api/analyze-ai'));
  expect(analyzeAiCall).toBeTruthy();
});

// Feature: endpoint-flow-doc-generator, Property 11
test('Property 11: invalid Mermaid shows error in renderer', async () => {
  global.mermaid.render = jest.fn().mockRejectedValue(new Error('Parse error'));
  await doScan(['GET /api/users'], { 'GET /api/users': 'absent' });
  document.querySelector('#endpoint-list li').click();
  global.fetch.mockResolvedValueOnce({
    ok: true,
    json: async () => ({
      mermaidContent: 'not valid mermaid !!!',
      outputFile: { path: 'repo/GET__api_users.md', isUpdate: false },
    }),
  });
  document.getElementById('btn-generate').click();
  await wait(100);
  expect(document.getElementById('mermaid-error').style.display).toBe('block');
  expect(document.getElementById('mermaid-error').textContent).toContain('Error');
});

test('adds scanned repo path to recent repositories list', async () => {
  global.fetch.mockResolvedValueOnce({
    ok: true,
    json: async () => ({ endpoints: ['GET /api/users'], diagramStates: { 'GET /api/users': 'absent' } }),
  });

  document.getElementById('repo-path').value = '/repo/one';
  document.getElementById('btn-scan').click();
  await wait();

  const recent = [...document.querySelectorAll('#recent-repos .recent-item')].map(el => el.textContent);
  expect(recent[0]).toBe('/repo/one');
});

test('clicking recent repository fills repo input', async () => {
  localStorage.setItem('endpoint-flow-recent-repos-v1', JSON.stringify(['/repo/recent']));
  setupDOM();
  global.fetch = jest.fn();

  const item = document.querySelector('#recent-repos .recent-item');
  expect(item).not.toBeNull();
  item.click();
  expect(document.getElementById('repo-path').value).toBe('/repo/recent');
});

test('fullscreen button toggles fallback fullscreen class', async () => {
  await doAnalyze(false);
  const card = document.getElementById('diagram-view');
  const btn = document.getElementById('btn-fullscreen');

  btn.click();
  expect(card.classList.contains('fullscreen-card')).toBe(true);

  btn.click();
  expect(card.classList.contains('fullscreen-card')).toBe(false);
});
