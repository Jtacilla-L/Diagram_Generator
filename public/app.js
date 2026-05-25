/* global mermaid */
'use strict';

// ── State ─────────────────────────────────────────────────────────────────────
const state = {
  repoPath: '',
  endpoints: [],
  diagramStates: {},   // endpoint → 'present' | 'absent'
  selected: null,
  browserPath: null,   // current path shown in folder modal
  recentRepos: [],
  isFullscreenFallback: false,
};

// ── DOM refs ──────────────────────────────────────────────────────────────────
const repoPathInput    = document.getElementById('repo-path');
const btnScan          = document.getElementById('btn-scan');
const btnBrowse        = document.getElementById('btn-browse');
const recentRepos       = document.getElementById('recent-repos');
const recentEmpty       = document.getElementById('recent-empty');
const btnClearRecent    = document.getElementById('btn-clear-recent');
const errorMsg         = document.getElementById('error-msg');
const spinner          = document.getElementById('spinner');
const endpointsSection = document.getElementById('endpoints-section');
const epCount          = document.getElementById('ep-count');
const epSearch         = document.getElementById('ep-search');
const epEmpty          = document.getElementById('ep-empty');
const endpointList     = document.getElementById('endpoint-list');
const actionPanel      = document.getElementById('action-panel');
const selectedLabel    = document.getElementById('selected-label');
const btnGenerateAi    = document.getElementById('btn-generate-ai');
const btnUpdate        = document.getElementById('btn-update');
const btnView          = document.getElementById('btn-view');
const actionSpinner    = document.getElementById('action-spinner');
const diagramView      = document.getElementById('diagram-view');
const notification     = document.getElementById('notification');
const mermaidError     = document.getElementById('mermaid-error');
const diagramContainer = document.getElementById('diagram-container');
const downloadLinks    = document.getElementById('download-links');
const btnFullscreen    = document.getElementById('btn-fullscreen');
const btnResetZoom     = document.getElementById('btn-reset-zoom');
const btnZoomIn        = document.getElementById('btn-zoom-in');
const btnZoomOut       = document.getElementById('btn-zoom-out');

// Modal
const folderModal      = document.getElementById('folder-modal');
const modalClose       = document.getElementById('modal-close');
const modalCancel      = document.getElementById('modal-cancel');
const modalSelect      = document.getElementById('modal-select');
const modalBreadcrumb  = document.getElementById('modal-breadcrumb');
const modalBody        = document.getElementById('modal-body');

const RECENT_REPOS_KEY = 'endpoint-flow-recent-repos-v1';

// ── Helpers ───────────────────────────────────────────────────────────────────
function showError(msg) {
  errorMsg.textContent = msg;
  errorMsg.style.display = 'block';
}
function clearError() { errorMsg.style.display = 'none'; }

function setSpinner(el, visible) { el.style.display = visible ? 'block' : 'none'; }

function loadRecentRepos() {
  try {
    const parsed = JSON.parse(localStorage.getItem(RECENT_REPOS_KEY) || '[]');
    state.recentRepos = Array.isArray(parsed) ? parsed.filter(Boolean).slice(0, 8) : [];
  } catch {
    state.recentRepos = [];
  }
}

function saveRecentRepos() {
  try {
    localStorage.setItem(RECENT_REPOS_KEY, JSON.stringify(state.recentRepos.slice(0, 8)));
  } catch {
    // ignore storage errors
  }
}

function addRecentRepo(repoPath) {
  const pathValue = String(repoPath || '').trim();
  if (!pathValue) return;
  state.recentRepos = [pathValue, ...state.recentRepos.filter(r => r !== pathValue)].slice(0, 8);
  saveRecentRepos();
  renderRecentRepos();
}

function renderRecentRepos() {
  if (!recentRepos) return;
  recentRepos.innerHTML = '';
  const hasItems = state.recentRepos.length > 0;
  if (recentEmpty) recentEmpty.style.display = hasItems ? 'none' : 'block';

  state.recentRepos.forEach((repoPath) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'recent-item';
    button.textContent = repoPath;
    button.title = repoPath;
    button.addEventListener('click', () => {
      repoPathInput.value = repoPath;
      clearError();
    });
    recentRepos.appendChild(button);
  });
}

const METHOD_COLORS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'];
const METHOD_ORDER  = { GET: 0, POST: 1, PUT: 2, PATCH: 3, DELETE: 4 };
let   currentSort   = 'input';

// ── Sort & group ──────────────────────────────────────────────────────────────
function sortedEndpoints(endpoints) {
  if (currentSort === 'input') return [...endpoints];
  return [...endpoints].sort((a, b) => {
    const [ma, pa] = a.split(' ');
    const [mb, pb] = b.split(' ');
    if (currentSort === 'method') {
      const mo = (METHOD_ORDER[ma] ?? 9) - (METHOD_ORDER[mb] ?? 9);
      return mo !== 0 ? mo : pa.localeCompare(pb);
    }
    if (currentSort === 'status') {
      const sa = state.diagramStates[a] === 'present' ? 0 : 1;
      const sb = state.diagramStates[b] === 'present' ? 0 : 1;
      return sa !== sb ? sa - sb : pa.localeCompare(pb);
    }
    // path: alphabetical, method as tiebreaker
    const cmp = pa.localeCompare(pb);
    return cmp !== 0 ? cmp : (METHOD_ORDER[ma] ?? 9) - (METHOD_ORDER[mb] ?? 9);
  });
}

function getGroupKey(ep) {
  const [method, routePath] = ep.split(' ');
  if (currentSort === 'method') return method;
  if (currentSort === 'status') return state.diagramStates[ep] === 'present' ? '✅ Con diagrama' : '⭕ Sin diagrama';
  const parts = routePath.split('/').filter(Boolean);
  return '/' + (parts.slice(0, 2).join('/') || '');
}

function highlightMatch(text, query) {
  const idx = text.toLowerCase().indexOf(query);
  if (idx === -1) return escapeHtml(text);
  return (
    escapeHtml(text.slice(0, idx)) +
    `<mark style="background:#fef08a;border-radius:2px;">${escapeHtml(text.slice(idx, idx + query.length))}</mark>` +
    escapeHtml(text.slice(idx + query.length))
  );
}

function escapeHtml(s) {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function renderEndpointList() {
  const query    = (epSearch ? epSearch.value : '').toLowerCase().trim();
  const sorted   = sortedEndpoints(state.endpoints);
  const filtered = query ? sorted.filter(ep => ep.toLowerCase().includes(query)) : sorted;

  endpointList.innerHTML = '';
  if (epEmpty) epEmpty.style.display = filtered.length === 0 ? 'block' : 'none';

  const total = state.endpoints.length;
  epCount.textContent = query ? `(${filtered.length} de ${total})` : `(${total})`;

  let lastGroup = null;
  filtered.forEach(ep => {
    const group = getGroupKey(ep);
    if (group !== lastGroup) {
      lastGroup = group;
      const label = document.createElement('div');
      label.className = 'ep-group-label';
      label.textContent = group;
      endpointList.appendChild(label);
    }

    const [method, ...rest] = ep.split(' ');
    const routePath = rest.join(' ');
    const isPresent = state.diagramStates[ep] === 'present';

    const li = document.createElement('li');
    if (state.selected === ep) li.classList.add('active');

    const left = document.createElement('span');
    left.style.cssText = 'display:flex;align-items:center;gap:.3rem;overflow:hidden;';

    const methodTag = document.createElement('span');
    methodTag.className = `method-tag method-${METHOD_COLORS.includes(method) ? method : 'GET'}`;
    methodTag.textContent = method;

    const pathSpan = document.createElement('span');
    pathSpan.style.cssText = 'overflow:hidden;text-overflow:ellipsis;white-space:nowrap;';
    if (query) {
      pathSpan.innerHTML = highlightMatch(routePath, query);
    } else {
      pathSpan.textContent = routePath;
    }

    left.appendChild(methodTag);
    left.appendChild(pathSpan);

    const badge = document.createElement('span');
    badge.className = `badge badge-${isPresent ? 'present' : 'absent'}`;
    badge.textContent = isPresent ? 'present' : 'absent';

    li.appendChild(left);
    li.appendChild(badge);
    li.dataset.endpoint = ep;
    li.addEventListener('click', () => selectEndpoint(ep));
    endpointList.appendChild(li);
  });

  endpointsSection.style.display = 'block';
}

// ── Sort buttons ──────────────────────────────────────────────────────────────
document.querySelectorAll('.sort-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    currentSort = btn.dataset.sort;
    document.querySelectorAll('.sort-btn').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    renderEndpointList();
  });
});

// ── Search input ──────────────────────────────────────────────────────────────
if (epSearch) epSearch.addEventListener('input', renderEndpointList);

function selectEndpoint(ep) {
  state.selected = ep;
  selectedLabel.textContent = ep;
  actionPanel.style.display = 'block';
  diagramView.style.display = 'none';

  // Update active class
  document.querySelectorAll('#endpoint-list li').forEach(li => {
    li.classList.toggle('active', li.dataset.endpoint === ep);
  });

  const isPresent = state.diagramStates[ep] === 'present';
  if (btnGenerateAi) btnGenerateAi.style.display = isPresent ? 'none' : 'inline-block';
  btnUpdate.style.display = isPresent ? 'inline-block' : 'none';
  btnView.style.display   = isPresent ? 'inline-block' : 'none';
}

// ── Zoom / Pan ────────────────────────────────────────────────────────────────
const zoom = { scale: 1, x: 0, y: 0, dragging: false, startX: 0, startY: 0 };

function applyZoom() {
  const svg = diagramContainer.querySelector('svg');
  if (!svg) return;
  svg.style.transform = `translate(${zoom.x}px, ${zoom.y}px) scale(${zoom.scale})`;
}

function resetZoom() {
  zoom.scale = 1; zoom.x = 0; zoom.y = 0;
  applyZoom();
}

diagramContainer.addEventListener('wheel', (e) => {
  e.preventDefault();
  const rect = diagramContainer.getBoundingClientRect();
  const mx = e.clientX - rect.left;
  const my = e.clientY - rect.top;
  const factor = e.deltaY < 0 ? 1.15 : 0.87;
  const newScale = Math.min(Math.max(zoom.scale * factor, 0.1), 15);
  zoom.x = mx - (mx - zoom.x) * (newScale / zoom.scale);
  zoom.y = my - (my - zoom.y) * (newScale / zoom.scale);
  zoom.scale = newScale;
  applyZoom();
}, { passive: false });

diagramContainer.addEventListener('mousedown', (e) => {
  if (e.button !== 0) return;
  zoom.dragging = true;
  zoom.startX = e.clientX - zoom.x;
  zoom.startY = e.clientY - zoom.y;
  diagramContainer.classList.add('dragging');
  e.preventDefault();
});

window.addEventListener('mousemove', (e) => {
  if (!zoom.dragging) return;
  zoom.x = e.clientX - zoom.startX;
  zoom.y = e.clientY - zoom.startY;
  applyZoom();
});

window.addEventListener('mouseup', () => {
  if (!zoom.dragging) return;
  zoom.dragging = false;
  diagramContainer.classList.remove('dragging');
});

function zoomBy(factor) {
  const rect = diagramContainer.getBoundingClientRect();
  const cx = rect.width / 2;
  const cy = rect.height / 2;
  const newScale = Math.min(Math.max(zoom.scale * factor, 0.1), 15);
  zoom.x = cx - (cx - zoom.x) * (newScale / zoom.scale);
  zoom.y = cy - (cy - zoom.y) * (newScale / zoom.scale);
  zoom.scale = newScale;
  applyZoom();
}

if (btnResetZoom) btnResetZoom.addEventListener('click', resetZoom);
if (btnZoomIn)    btnZoomIn.addEventListener('click', () => zoomBy(1.25));
if (btnZoomOut)   btnZoomOut.addEventListener('click', () => zoomBy(0.8));

// ── Render ────────────────────────────────────────────────────────────────────
async function renderMermaid(mermaidContent) {
  mermaidError.style.display = 'none';
  diagramContainer.innerHTML = '';
  resetZoom();
  try {
    mermaid.initialize({ startOnLoad: false });
    const id = 'diagram-' + Date.now();
    const { svg } = await mermaid.render(id, mermaidContent);
    diagramContainer.innerHTML = svg;
    applyZoom();
  } catch (e) {
    mermaidError.textContent = 'Error al renderizar el diagrama: ' + e.message;
    mermaidError.style.display = 'block';
  }
}

function showNotification(msg, isUpdate) {
  notification.textContent = msg;
  notification.className = `alert ${isUpdate ? 'alert-warn' : 'alert-success'}`;
  notification.style.display = 'block';
}

function showDownloadLink(filePath) {
  downloadLinks.innerHTML = `<a href="/${filePath}" download>⬇ Descargar ${filePath}</a>`;
}

function setFullscreenButtonLabel() {
  if (!btnFullscreen) return;
  const active = !!document.fullscreenElement || state.isFullscreenFallback;
  btnFullscreen.textContent = active ? '🗕 Salir fullscreen' : '⛶ Fullscreen';
}

function getDiagramCard() {
  return diagramView;
}

function ensureFullscreenBackdrop() {
  let backdrop = document.getElementById('diagram-fullscreen-backdrop');
  if (!backdrop) {
    backdrop = document.createElement('div');
    backdrop.id = 'diagram-fullscreen-backdrop';
    backdrop.className = 'fullscreen-backdrop';
    backdrop.style.display = 'none';
    backdrop.addEventListener('click', exitDiagramFullscreen);
    document.body.appendChild(backdrop);
  }
  return backdrop;
}

function enterFallbackFullscreen() {
  const card = getDiagramCard();
  if (!card) return;
  const backdrop = ensureFullscreenBackdrop();
  backdrop.style.display = 'block';
  card.classList.add('fullscreen-card');
  state.isFullscreenFallback = true;
  setFullscreenButtonLabel();
}

function exitFallbackFullscreen() {
  const card = getDiagramCard();
  if (!card) return;
  const backdrop = document.getElementById('diagram-fullscreen-backdrop');
  if (backdrop) backdrop.style.display = 'none';
  card.classList.remove('fullscreen-card');
  state.isFullscreenFallback = false;
  setFullscreenButtonLabel();
}

async function toggleDiagramFullscreen() {
  const card = getDiagramCard();
  if (!card) return;

  if (document.fullscreenElement) {
    await document.exitFullscreen();
    return;
  }

  if (state.isFullscreenFallback) {
    exitFallbackFullscreen();
    return;
  }

  if (typeof card.requestFullscreen === 'function') {
    try {
      await card.requestFullscreen();
      setFullscreenButtonLabel();
      return;
    } catch {
      // use fallback
    }
  }

  enterFallbackFullscreen();
}

async function exitDiagramFullscreen() {
  if (document.fullscreenElement && typeof document.exitFullscreen === 'function') {
    await document.exitFullscreen();
  }
  if (state.isFullscreenFallback) {
    exitFallbackFullscreen();
  }
}

// ── Folder browser ────────────────────────────────────────────────────────────
async function browseTo(dirPath) {
  modalBody.innerHTML = '<p style="color:var(--muted);text-align:center;padding:2rem;">Cargando...</p>';
  try {
    const params = dirPath ? new URLSearchParams({ path: dirPath }) : '';
    const res = await fetch(`/api/browse${params ? '?' + params : ''}`);
    const data = await res.json();
    if (!res.ok) {
      modalBody.innerHTML = `<p style="color:red;padding:1rem;">${data.message || 'Error'}</p>`;
      return;
    }

    state.browserPath = data.current;
    modalBreadcrumb.textContent = data.current;

    modalBody.innerHTML = '';

    // Parent ".." entry
    if (data.parent) {
      const up = document.createElement('div');
      up.className = 'dir-entry dir-up';
      up.innerHTML = '<span class="icon">⬆</span> ..  (carpeta superior)';
      up.addEventListener('click', () => browseTo(data.parent));
      modalBody.appendChild(up);
    }

    if (data.entries.length === 0) {
      const empty = document.createElement('p');
      empty.style.cssText = 'color:var(--muted);padding:1rem;text-align:center;font-size:.85rem;';
      empty.textContent = 'No hay subcarpetas';
      modalBody.appendChild(empty);
    }

    data.entries.forEach(entry => {
      const div = document.createElement('div');
      div.className = 'dir-entry';
      div.innerHTML = `<span class="icon">📁</span> ${entry.name}`;
      div.addEventListener('click', () => browseTo(entry.path));
      modalBody.appendChild(div);
    });
  } catch {
    modalBody.innerHTML = '<p style="color:red;padding:1rem;">Error de red al explorar carpetas.</p>';
  }
}

function openModal() {
  folderModal.classList.add('open');
  browseTo(repoPathInput.value.trim() || null);
}

function closeModal() { folderModal.classList.remove('open'); }

btnBrowse.addEventListener('click', openModal);
modalClose.addEventListener('click', closeModal);
modalCancel.addEventListener('click', closeModal);
folderModal.addEventListener('click', e => { if (e.target === folderModal) closeModal(); });

modalSelect.addEventListener('click', () => {
  if (state.browserPath) repoPathInput.value = state.browserPath;
  closeModal();
});

if (btnClearRecent) {
  btnClearRecent.addEventListener('click', () => {
    state.recentRepos = [];
    saveRecentRepos();
    renderRecentRepos();
  });
}

if (btnFullscreen) btnFullscreen.addEventListener('click', toggleDiagramFullscreen);
document.addEventListener('fullscreenchange', setFullscreenButtonLabel);
document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && state.isFullscreenFallback) {
    exitFallbackFullscreen();
  }
});

// ── Scan ──────────────────────────────────────────────────────────────────────
btnScan.addEventListener('click', async () => {
  clearError();
  const repoPath = repoPathInput.value.trim();
  if (!repoPath) { showError('El campo de ruta del repositorio es obligatorio'); return; }

  state.repoPath = repoPath;
  addRecentRepo(repoPath);
  setSpinner(spinner, true);
  endpointsSection.style.display = 'none';
  actionPanel.style.display = 'none';
  diagramView.style.display = 'none';

  try {
    const res = await fetch('/api/scan', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ repoPath }),
    });
    const data = await res.json();
    if (!res.ok) { showError(data.message || 'Error al escanear'); return; }

    state.endpoints = data.endpoints;
    state.diagramStates = data.diagramStates;
    renderEndpointList();
  } catch (e) {
    showError('Error de red. Intenta de nuevo.');
  } finally {
    setSpinner(spinner, false);
  }
});

loadRecentRepos();
renderRecentRepos();
setFullscreenButtonLabel();

// ── Analyze (Generar / Actualizar) ────────────────────────────────────────────
async function doAnalyze(apiPath = '/api/analyze', mode = 'classic') {
  setSpinner(actionSpinner, true);
  diagramView.style.display = 'none';
  try {
    const res = await fetch(apiPath, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ endpoint: state.selected, repoPath: state.repoPath }),
    });
    const data = await res.json();
    if (!res.ok) { showError(data.message || 'Error al analizar'); return; }

    const { mermaidContent, outputFile } = data;
    state.diagramStates[state.selected] = 'present';
    renderEndpointList();
    selectEndpoint(state.selected);

    diagramView.style.display = 'block';
    if (mode === 'ai') {
      const ai = data.ai || {};
      const base = outputFile.isUpdate ? '✅ Diagrama IA actualizado' : '✅ Diagrama IA creado';
      const withFallback = ai.fallback ? `${base} (fallback clásico)` : base;
      showNotification(withFallback, outputFile.isUpdate);
    } else {
      showNotification(
        outputFile.isUpdate ? '✅ Diagrama actualizado' : '✅ Diagrama creado',
        outputFile.isUpdate
      );
    }
    showDownloadLink(outputFile.path);
    await renderMermaid(mermaidContent);
  } catch (e) {
    showError('Error de red. Intenta de nuevo.');
  } finally {
    setSpinner(actionSpinner, false);
  }
}

if (btnGenerateAi) btnGenerateAi.addEventListener('click', () => doAnalyze('/api/analyze-ai', 'ai'));
btnUpdate.addEventListener('click', () => doAnalyze('/api/analyze-ai', 'ai'));

// ── View ──────────────────────────────────────────────────────────────────────
btnView.addEventListener('click', async () => {
  setSpinner(actionSpinner, true);
  diagramView.style.display = 'none';
  try {
    const params = new URLSearchParams({ endpoint: state.selected, repoPath: state.repoPath });
    const res = await fetch(`/api/view?${params}`);
    const data = await res.json();
    if (!res.ok) { showError(data.message || 'Error al cargar el diagrama'); return; }

    diagramView.style.display = 'block';
    notification.style.display = 'none';
    downloadLinks.innerHTML = '';
    await renderMermaid(data.mermaidContent);
  } catch (e) {
    showError('Error de red. Intenta de nuevo.');
  } finally {
    setSpinner(actionSpinner, false);
  }
});

