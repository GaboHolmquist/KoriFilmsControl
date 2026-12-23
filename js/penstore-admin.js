// ==============================================================================
// KORI FILMS CONTROL — PenStore.cl Superadmin Controller
// ==============================================================================

import { requireAuth } from './auth-guard.js';
import { getDbClient } from './data-client.js';
import { initPenStoreTextEditor } from './penstore-text-editor.js?v=1';

const PENSTORE_ADMIN_API = 'https://quhgugcxkqrcoqnocdzm.supabase.co/functions/v1/admin-api';
const PENSTORE_ANON_KEY = 'sb_publishable_9J_U24EBb7isw_sxnSN0bw_PWuGJ1Fe';

const LIMIT_PRIMARY = 4;
const LIMIT_SECONDARY = 3;
const LIMIT_FEAT_NEW = 2;
const LIMIT_FEAT_USED = 2;
const LIMIT_GALLERY = 5;

let allPens = [];
let allOrders = [];
let editingPenId = null;
let editingGalleryImages = [];
let currentFilter = 'all';
let currentOrderFilter = 'active';
let currentSearch = '';
let currentViewMode = 'grid'; // 'grid' | 'list'
let toastTimeout = null;

function showToast(message) {
  const toast = document.getElementById('ps-toast');
  if (!toast) return;
  toast.textContent = message;
  toast.classList.remove('hidden');
  clearTimeout(toastTimeout);
  toastTimeout = setTimeout(() => {
    toast.classList.add('hidden');
  }, 2600);
}

async function getAuthHeaders() {
  const client = getDbClient();
  const { data: { session } } = await client.auth.getSession();
  const token = session?.access_token;
  if (!token) throw new Error('Sesión expirada');
  return {
    'Content-Type': 'application/json',
    apikey: PENSTORE_ANON_KEY,
    Authorization: `Bearer ${token}`,
  };
}

async function apiFetch(query = '', options = {}) {
  const headers = await getAuthHeaders();
  const res = await fetch(`${PENSTORE_ADMIN_API}${query}`, {
    ...options,
    headers: { ...headers, ...(options.headers || {}) },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Error en la petición a PenStore');
  return data;
}

function formatCLP(amount) {
  return new Intl.NumberFormat('es-CL', {
    style: 'currency',
    currency: 'CLP',
    maximumFractionDigits: 0,
  }).format(amount || 0);
}

function resolveImgUrl(url) {
  if (!url) return 'https://penstore.cl/images/pens/jinhao-82-ivory.jpg';
  if (url.startsWith('/')) return `https://penstore.cl${url}`;
  return url;
}

function getDisplayCoverUrl(pen) {
  const defaultPlaceholder = '/images/pens/jinhao-82-ivory.jpg';
  const rawImg = String(pen?.image_url || '').trim();
  const gallery = Array.isArray(pen?.gallery_images) ? pen.gallery_images.filter(Boolean) : [];
  if ((!rawImg || rawImg === defaultPlaceholder) && gallery.length > 0) {
    return resolveImgUrl(gallery[0]);
  }
  return resolveImgUrl(rawImg);
}

function formatPenDisplayName(pen) {
  const base = `${pen?.brand || ''} ${pen?.model || ''}`.trim();
  const color = String(pen?.color || '').trim();
  if (color && !base.toLowerCase().includes(color.toLowerCase())) {
    return `${base} ${color}`;
  }
  return base;
}

document.addEventListener('DOMContentLoaded', async () => {
  const session = await requireAuth({ requireSuperadmin: true });
  if (!session) return;

  const emailEl = document.getElementById('navbar-user-email');
  if (emailEl) emailEl.textContent = session.email;

  setupTabs();
  setupToolbar();
  setupModal();
  setupNibStockModal();
  await loadPens();
});

function setupTabs() {
  const tabPens = document.getElementById('tab-pens');
  const tabOrders = document.getElementById('tab-orders');
  const tabSettings = document.getElementById('tab-settings');
  const panelPens = document.getElementById('panel-pens');
  const panelOrders = document.getElementById('panel-orders');
  const panelTexts = document.getElementById('panel-texts');
  const panelSettings = document.getElementById('panel-settings');
  const btnOpenTextEditor = document.getElementById('btn-open-text-editor');

  const activateTab = (activeBtn, activePanel) => {
    [tabPens, tabOrders, tabSettings].forEach((b) => b && b.classList.remove('active'));
    [panelPens, panelOrders, panelTexts, panelSettings].forEach((p) => p && p.classList.add('hidden'));
    if (activeBtn) activeBtn.classList.add('active');
    if (activePanel) activePanel.classList.remove('hidden');
  };

  const textEditor = initPenStoreTextEditor({
    apiFetch,
    showToast,
    onBack: () => {
      activateTab(tabSettings, panelSettings);
    },
  });

  tabPens.addEventListener('click', () => {
    activateTab(tabPens, panelPens);
  });

  tabOrders.addEventListener('click', async () => {
    activateTab(tabOrders, panelOrders);
    await loadOrders();
  });

  if (tabSettings && panelSettings) {
    tabSettings.addEventListener('click', () => {
      activateTab(tabSettings, panelSettings);
      setupSettingsPanel();
    });
  }

  if (btnOpenTextEditor && panelTexts) {
    btnOpenTextEditor.addEventListener('click', async () => {
      activateTab(tabSettings, panelTexts);
      await textEditor?.open();
    });
  }
}

function setupSettingsPanel() {
  const container = document.getElementById('ps-settings-container');
  if (!container || !window.KFCCompression) return;

  const projectKey = 'penstore';
  const idPrefix = 'ps-comp';
  container.innerHTML = `
    <div style="margin-bottom: 1rem;">
      <h3 style="margin: 0 0 0.35rem; font-size: 1.05rem; color: #f8fafc;">Ajustes de Compresión — PenStore.cl</h3>
      <p style="margin: 0; font-size: 0.82rem; color: #94a3b8;">Configura cómo se procesan las imágenes y videos antes de subirlos a Supabase para este catálogo.</p>
    </div>
    ${window.KFCCompression.renderSettingsFormHTML(projectKey, idPrefix)}
    <div style="display:flex; justify-content:flex-end; gap:0.65rem; margin-top:1.1rem; padding-top:0.85rem; border-top:1px solid rgba(255,255,255,0.08);">
      <button type="button" id="${idPrefix}-reset-btn" class="btn btn-sm btn-outline">Restaurar predeterminados</button>
      <button type="button" id="${idPrefix}-save-btn" class="btn btn-sm btn-primary">Guardar Ajustes</button>
    </div>
  `;

  window.KFCCompression.bindSettingsFormEvents(container, projectKey, idPrefix);

  const saveBtn = document.getElementById(`${idPrefix}-save-btn`);
  if (saveBtn) {
    saveBtn.addEventListener('click', () => {
      const next = window.KFCCompression.readSettingsFromContainer(container, idPrefix);
      window.KFCCompression.saveSettings(projectKey, next);
      showToast('✓ Ajustes de compresión guardados para PenStore.cl');
    });
  }

  const resetBtn = document.getElementById(`${idPrefix}-reset-btn`);
  if (resetBtn) {
    resetBtn.addEventListener('click', () => {
      const defaults = window.KFCCompression.getDefaults(projectKey);
      window.KFCCompression.saveSettings(projectKey, defaults);
      setupSettingsPanel();
      showToast('↺ Ajustes restaurados a valores predeterminados');
    });
  }
}

async function loadPens() {
  const loading = document.getElementById('ps-loading');
  const panel = document.getElementById('panel-pens');
  try {
    const headers = await getAuthHeaders();
    const res = await fetch(`${PENSTORE_ADMIN_API}?resource=pens`, { headers });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Error cargando catálogo');
    allPens = data.pens || [];
    renderPens();
  } catch (err) {
    alert(err.message);
  } finally {
    loading.classList.add('hidden');
    panel.classList.remove('hidden');
  }
}

function setupToolbar() {
  const pillsWrap = document.getElementById('ps-filter-pills');
  const searchInput = document.getElementById('ps-search');
  const btnList = document.getElementById('btn-view-list');
  const btnGrid = document.getElementById('btn-view-grid');

  if (pillsWrap) {
    pillsWrap.querySelectorAll('.ps-filter-pill').forEach((btn) => {
      btn.addEventListener('click', () => {
        currentFilter = btn.dataset.filter || 'all';
        pillsWrap.querySelectorAll('.ps-filter-pill').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        renderPens();
      });
    });
  }

  if (searchInput) {
    searchInput.addEventListener('input', () => {
      currentSearch = searchInput.value.trim().toLowerCase();
      renderPens();
    });
  }

  if (btnList && btnGrid) {
    btnList.addEventListener('click', () => {
      currentViewMode = 'list';
      btnList.classList.add('active');
      btnGrid.classList.remove('active');
      renderPens();
    });

    btnGrid.addEventListener('click', () => {
      currentViewMode = 'grid';
      btnGrid.classList.add('active');
      btnList.classList.remove('active');
      renderPens();
    });
  }

  const orderFiltersWrap = document.getElementById('ps-order-filters');
  if (orderFiltersWrap) {
    orderFiltersWrap.querySelectorAll('.ps-filter-pill').forEach((btn) => {
      btn.addEventListener('click', () => {
        currentOrderFilter = btn.dataset.orderFilter || 'active';
        orderFiltersWrap.querySelectorAll('.ps-filter-pill').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        renderOrders();
      });
    });
  }
}

async function quickUpdatePen(penId, patch, successMsg, triggerBtn) {
  const pen = allPens.find((p) => p.id === penId);
  if (!pen) return;

  if (triggerBtn) triggerBtn.disabled = true;
  try {
    const headers = await getAuthHeaders();
    const updatedPen = { ...pen, ...patch };
    const res = await fetch(PENSTORE_ADMIN_API, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        action: 'upsert_pen',
        pen: updatedPen,
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Error al actualizar el artículo');

    const idx = allPens.findIndex((p) => p.id === penId);
    if (idx >= 0) allPens[idx] = updatedPen;
    renderPens();
    if (successMsg) showToast(successMsg);
  } catch (err) {
    alert(err.message);
  } finally {
    if (triggerBtn) triggerBtn.disabled = false;
  }
}

function updateFilterCounts() {
  const setCount = (id, val) => {
    const el = document.getElementById(id);
    if (el) el.textContent = val;
  };
  setCount('count-all', allPens.length);
  setCount('count-primary', allPens.filter((p) => Boolean(p.show_primary_carousel)).length);
  setCount('count-secondary', allPens.filter((p) => Boolean(p.show_secondary_carousel)).length);
  setCount('count-feat-new', allPens.filter((p) => p.featured_section === 'new').length);
  setCount('count-feat-used', allPens.filter((p) => p.featured_section === 'used').length);
  setCount('count-repuestos', allPens.filter((p) => p.category === 'repuestos').length);
  setCount('count-accesorios', allPens.filter((p) => p.category === 'accesorios').length);
  setCount('count-inactive', allPens.filter((p) => !p.active).length);
}

function getFilteredPens() {
  const filtered = allPens.filter((pen) => {
    if (currentFilter === 'primary' && !pen.show_primary_carousel) return false;
    if (currentFilter === 'secondary' && !pen.show_secondary_carousel) return false;
    if (currentFilter === 'feat-new' && pen.featured_section !== 'new') return false;
    if (currentFilter === 'feat-used' && pen.featured_section !== 'used') return false;
    if (currentFilter === 'repuestos' && pen.category !== 'repuestos') return false;
    if (currentFilter === 'accesorios' && pen.category !== 'accesorios') return false;
    if (currentFilter === 'inactive' && pen.active) return false;

    if (currentSearch) {
      const haystack = `${pen.brand} ${pen.model} ${pen.edition} ${pen.color} ${pen.id}`.toLowerCase();
      if (!haystack.includes(currentSearch)) return false;
    }
    return true;
  });

  if (currentFilter === 'all') {
    filtered.sort((a, b) => {
      const nameCmp = formatPenDisplayName(a).localeCompare(formatPenDisplayName(b), 'es', {
        sensitivity: 'base',
        numeric: true,
      });
      return nameCmp !== 0 ? nameCmp : String(a.id || '').localeCompare(String(b.id || ''));
    });
  }

  return filtered;
}

function validatePlacementLimits(candidatePen, excludeId = null) {
  const others = allPens.filter((p) => p.id !== excludeId);
  if (candidatePen.show_primary_carousel) {
    const count = others.filter((p) => Boolean(p.show_primary_carousel)).length;
    if (count >= LIMIT_PRIMARY) {
      return `⚠️ Límite alcanzado: máximo ${LIMIT_PRIMARY} ítems en Carrusel Principal. Quita uno primero.`;
    }
  }
  if (candidatePen.show_secondary_carousel) {
    const count = others.filter((p) => Boolean(p.show_secondary_carousel)).length;
    if (count >= LIMIT_SECONDARY) {
      return `⚠️ Límite alcanzado: máximo ${LIMIT_SECONDARY} ítems en Carrusel Secundario. Quita uno primero.`;
    }
  }
  if (candidatePen.featured_section === 'new') {
    const count = others.filter((p) => p.featured_section === 'new').length;
    if (count >= LIMIT_FEAT_NEW) {
      return `⚠️ Límite alcanzado: máximo ${LIMIT_FEAT_NEW} ítems en Destacadas Nuevas. Quita uno primero.`;
    }
  }
  if (candidatePen.featured_section === 'used') {
    const count = others.filter((p) => p.featured_section === 'used').length;
    if (count >= LIMIT_FEAT_USED) {
      return `⚠️ Límite alcanzado: máximo ${LIMIT_FEAT_USED} ítems en Destacadas Usadas. Quita uno primero.`;
    }
  }
  return null;
}

function renderPlacementButtonsHTML(pen) {
  const isNew = pen.condition === 'new';
  const isPrimary = Boolean(pen.show_primary_carousel);
  const isSecondary = isNew && Boolean(pen.show_secondary_carousel);
  const isFeatNew = isNew && pen.featured_section === 'new';
  const isFeatUsed = !isNew && pen.featured_section === 'used';

  return `
    <button type="button" class="ps-place-btn btn-toggle-primary ${isPrimary ? 'active-primary' : ''}" data-id="${pen.id}" title="Carrusel Principal: acepta nuevas y usadas (máx ${LIMIT_PRIMARY})">
      ${isPrimary ? '✓ ' : ''}Carrusel Principal
    </button>
    ${isNew ? `
      <button type="button" class="ps-place-btn btn-toggle-secondary ${isSecondary ? 'active-secondary' : ''}" data-id="${pen.id}" title="Carrusel Secundario: solo productos nuevos (máx ${LIMIT_SECONDARY})">
        ${isSecondary ? '✓ ' : ''}Carrusel Secundario
      </button>
      <button type="button" class="ps-place-btn btn-toggle-feat-new ${isFeatNew ? 'active-feat-new' : ''}" data-id="${pen.id}" title="Destacadas Nuevas (arriba, máx ${LIMIT_FEAT_NEW})">
        ${isFeatNew ? '★ ' : '☆ '}Dest. Nueva
      </button>
    ` : `
      <button type="button" class="ps-place-btn btn-toggle-feat-used ${isFeatUsed ? 'active-feat-used' : ''}" data-id="${pen.id}" title="Destacadas Usadas (abajo, máx ${LIMIT_FEAT_USED})">
        ${isFeatUsed ? '★ ' : '☆ '}Dest. Usada
      </button>
    `}
  `;
}

function bindPenActionEvents(container) {
  container.querySelectorAll('.btn-edit-pen').forEach((btn) => {
    btn.addEventListener('click', () => {
      const pen = allPens.find((p) => p.id === btn.dataset.id);
      if (pen) openModal(pen);
    });
  });

  container.querySelectorAll('.btn-toggle-pen').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const pen = allPens.find((p) => p.id === btn.dataset.id);
      if (!pen) return;
      const nextActive = !pen.active;
      await quickUpdatePen(
        pen.id,
        { active: nextActive },
        nextActive ? `${pen.brand} ${pen.model} activada en tienda ✓` : `${pen.brand} ${pen.model} pausada`,
        btn
      );
    });
  });

  container.querySelectorAll('.btn-toggle-soldout').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const pen = allPens.find((p) => p.id === btn.dataset.id);
      if (!pen) return;
      const isSoldOut = (pen.stock ?? 0) <= 0;
      if (!isSoldOut) {
        await quickUpdatePen(
          pen.id,
          { stock: 0, active: true },
          `${pen.brand} ${pen.model} marcada como Agotada en la web ✓`,
          btn
        );
      } else {
        const input = window.prompt(`¿Cuántas unidades de "${formatPenDisplayName(pen)}" hay disponibles?`, '1');
        if (input === null) return;
        const qty = Math.max(1, parseInt(input, 10) || 1);
        await quickUpdatePen(
          pen.id,
          { stock: qty, active: true },
          `${pen.brand} ${pen.model} repuesta (${qty} en stock) ✓`,
          btn
        );
      }
    });
  });

  container.querySelectorAll('.btn-toggle-primary').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const pen = allPens.find((p) => p.id === btn.dataset.id);
      if (!pen) return;
      const nextVal = !pen.show_primary_carousel;
      const errMsg = validatePlacementLimits({ ...pen, show_primary_carousel: nextVal }, pen.id);
      if (errMsg) {
        showToast(errMsg);
        return;
      }
      await quickUpdatePen(
        pen.id,
        { show_primary_carousel: nextVal },
        nextVal ? `${pen.brand} ${pen.model} → Carrusel Principal ✓` : `${pen.brand} ${pen.model} quitada de Carrusel Principal`,
        btn
      );
    });
  });

  container.querySelectorAll('.btn-toggle-secondary').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const pen = allPens.find((p) => p.id === btn.dataset.id);
      if (!pen) return;
      const nextVal = !pen.show_secondary_carousel;
      const errMsg = validatePlacementLimits({ ...pen, show_secondary_carousel: nextVal }, pen.id);
      if (errMsg) {
        showToast(errMsg);
        return;
      }
      await quickUpdatePen(
        pen.id,
        { show_secondary_carousel: nextVal },
        nextVal ? `${pen.brand} ${pen.model} → Carrusel Secundario ✓` : `${pen.brand} ${pen.model} quitada de Carrusel Secundario`,
        btn
      );
    });
  });

  container.querySelectorAll('.btn-toggle-feat-new').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const pen = allPens.find((p) => p.id === btn.dataset.id);
      if (!pen) return;
      const nextSection = pen.featured_section === 'new' ? null : 'new';
      const errMsg = validatePlacementLimits({ ...pen, featured_section: nextSection }, pen.id);
      if (errMsg) {
        showToast(errMsg);
        return;
      }
      await quickUpdatePen(
        pen.id,
        { featured_section: nextSection, featured: nextSection !== null },
        nextSection === 'new'
          ? `${pen.brand} ${pen.model} → Destacadas Nuevas ★`
          : `${pen.brand} ${pen.model} quitada de Destacadas Nuevas`,
        btn
      );
    });
  });

  container.querySelectorAll('.btn-toggle-feat-used').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const pen = allPens.find((p) => p.id === btn.dataset.id);
      if (!pen) return;
      const nextSection = pen.featured_section === 'used' ? null : 'used';
      const errMsg = validatePlacementLimits({ ...pen, featured_section: nextSection }, pen.id);
      if (errMsg) {
        showToast(errMsg);
        return;
      }
      await quickUpdatePen(
        pen.id,
        { featured_section: nextSection, featured: nextSection !== null },
        nextSection === 'used'
          ? `${pen.brand} ${pen.model} → Destacadas Usadas ★`
          : `${pen.brand} ${pen.model} quitada de Destacadas Usadas`,
        btn
      );
    });
  });
}

function renderPens() {
  updateFilterCounts();
  const listWrap = document.getElementById('pens-list-wrap');
  const grid = document.getElementById('pens-grid');
  const filtered = getFilteredPens();

  if (currentViewMode === 'list') {
    listWrap.classList.remove('hidden');
    grid.classList.add('hidden');
    listWrap.innerHTML = '';

    if (filtered.length === 0) {
      listWrap.innerHTML = '<div class="ps-order-card"><p class="text-muted" style="margin:0;">No hay artículos que coincidan con este filtro.</p></div>';
      return;
    }

    const header = document.createElement('div');
    header.className = 'ps-list-header';
    header.innerHTML = `
      <span>Artículo</span>
      <span>Precio / Stock</span>
      <span>Ubicación en Tienda (Carruseles &amp; Destacadas)</span>
      <span style="text-align:right;">Acciones</span>
    `;
    listWrap.appendChild(header);

    filtered.forEach((pen) => {
      const galleryCount = Array.isArray(pen.gallery_images) ? pen.gallery_images.length : 0;
      const mediaBadges = `${pen.video_url ? ' · 🎬 Video/GIF' : ''}${galleryCount > 0 ? ` · 🖼️ ${galleryCount}/5` : ''}`;
      const row = document.createElement('div');
      row.className = `ps-list-row ${pen.active ? '' : 'inactive'}`;
      row.innerHTML = `
        <div class="ps-row-item">
          <img src="${getDisplayCoverUrl(pen)}" alt="${formatPenDisplayName(pen)}" class="ps-row-thumb">
          <div class="ps-row-info">
            <div class="ps-row-title">${formatPenDisplayName(pen)}</div>
            <div class="ps-row-sub">
              ${pen.edition} · Plumín: ${(pen.nib_sizes || []).join(', ')}${mediaBadges}
              ${pen.active ? '' : ' · <span style="color:#fca5a5;">Pausada</span>'}
            </div>
          </div>
        </div>
        <div class="ps-row-meta">
          <span class="ps-price">${formatCLP(pen.price_clp)}</span>
          <span style="font-size:0.78rem; color:${(pen.stock ?? 0) <= 0 ? '#fca5a5; font-weight:700;' : '#94a3b8;'}">
            ${(pen.stock ?? 0) <= 0 ? 'Agotado (0)' : `Stock: ${pen.stock}`}
          </span>
        </div>
        <div class="ps-row-placements">
          ${renderPlacementButtonsHTML(pen)}
        </div>
        <div class="ps-row-actions">
          <button type="button" class="btn btn-sm btn-primary btn-edit-pen" data-id="${pen.id}">Editar</button>
          <button type="button" class="btn btn-sm btn-outline btn-toggle-soldout" data-id="${pen.id}" style="${(pen.stock ?? 0) <= 0 ? 'background:rgba(239,68,68,0.18);border-color:rgba(239,68,68,0.5);color:#fca5a5;' : ''}">
            ${(pen.stock ?? 0) <= 0 ? '✓ Reponer' : 'Agotado'}
          </button>
          <button type="button" class="btn btn-sm btn-outline btn-toggle-pen" data-id="${pen.id}">
            ${pen.active ? 'Pausar' : 'Activar'}
          </button>
        </div>
      `;
      listWrap.appendChild(row);
    });

    bindPenActionEvents(listWrap);
    return;
  }

  // Vista Tarjetas
  listWrap.classList.add('hidden');
  grid.classList.remove('hidden');
  grid.innerHTML = '';

  if (filtered.length === 0) {
    grid.innerHTML = '<div class="ps-order-card" style="grid-column:1/-1;"><p class="text-muted" style="margin:0;">No hay artículos que coincidan con este filtro.</p></div>';
    return;
  }

  filtered.forEach((pen) => {
    const galleryCount = Array.isArray(pen.gallery_images) ? pen.gallery_images.filter(Boolean).length : 0;
    const hasVideo = Boolean(pen.video_url && String(pen.video_url).trim());
    const card = document.createElement('div');
    card.className = `ps-card ${pen.active ? '' : 'inactive'}`;
    card.innerHTML = `
      <div class="ps-card-media-wrap">
        <img src="${getDisplayCoverUrl(pen)}" alt="${pen.brand} ${pen.model}" class="ps-card-img">
        <div class="ps-card-media-badges">
          <span class="ps-media-badge ${galleryCount > 0 ? 'has-media' : 'missing-media'}" title="Fotos en carrusel interno">
            📷 ${galleryCount}/5
          </span>
          <span class="ps-media-badge ${hasVideo ? 'has-media' : 'missing-media'}" title="${hasVideo ? 'Video cargado' : 'Sin video cargado'}">
            ${hasVideo ? '🎬 Video' : '🎬 0'}
          </span>
        </div>
      </div>
      <div class="ps-card-body">
        <div>
          <div class="ps-badge-row">
            <span class="ps-pill ps-pill-gold">${pen.condition === 'new' ? 'Nueva' : pen.condition === 'vintage' ? 'Vintage' : 'Segunda Mano'}</span>
            <span class="ps-pill">${pen.color}</span>
            ${(pen.stock ?? 0) <= 0
              ? '<span class="ps-pill" style="background:rgba(239,68,68,0.18);color:#fca5a5;border:1px solid rgba(239,68,68,0.4);">Agotado</span>'
              : `<span class="ps-pill">Stock: ${pen.stock}</span>`}
            ${pen.active ? '' : '<span class="ps-pill" style="color:#fca5a5;">Pausada</span>'}
          </div>
          <h3 style="margin: 0.6rem 0 0.2rem; font-size: 1.15rem;">${formatPenDisplayName(pen)}</h3>
          <p style="font-size: 0.85rem; color: #94a3b8; margin: 0;">${pen.edition}</p>
        </div>
        <div>
          <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:0.65rem;">
            <span class="ps-price">${formatCLP(pen.price_clp)}</span>
            <span style="font-size:0.78rem; color:#94a3b8;">Plumín: ${(pen.nib_sizes || []).join(', ')}</span>
          </div>
          <div class="ps-row-placements" style="margin-bottom: 0.7rem;">
            ${renderPlacementButtonsHTML(pen)}
          </div>
          <div class="ps-actions">
            <button type="button" class="btn btn-sm btn-primary btn-edit-pen" data-id="${pen.id}" style="flex:1;">Editar</button>
            <button type="button" class="btn btn-sm btn-outline btn-toggle-soldout" data-id="${pen.id}" style="${(pen.stock ?? 0) <= 0 ? 'background:rgba(239,68,68,0.18);border-color:rgba(239,68,68,0.5);color:#fca5a5;' : ''}">
              ${(pen.stock ?? 0) <= 0 ? '✓ Reponer' : 'Agotado'}
            </button>
            <button type="button" class="btn btn-sm btn-outline btn-toggle-pen" data-id="${pen.id}">
              ${pen.active ? 'Pausar' : 'Activar'}
            </button>
          </div>
        </div>
      </div>
    `;
    grid.appendChild(card);
  });

  bindPenActionEvents(grid);
}

const FULFILLMENT_LABELS = {
  pending: '⏳ Por preparar',
  packing: '📦 Empaquetando',
  shipped: '🚚 Enviado',
  delivered: '✅ Entregado',
};

function updateOrderCounts() {
  const activeOrders = allOrders.filter((o) => !o.archived);
  const setC = (id, val) => {
    const el = document.getElementById(id);
    if (el) el.textContent = val;
  };
  setC('order-count-active', activeOrders.length);
  setC('order-count-pending', activeOrders.filter((o) => (o.fulfillment_status || 'pending') === 'pending').length);
  setC('order-count-packing', activeOrders.filter((o) => o.fulfillment_status === 'packing').length);
  setC('order-count-shipped', activeOrders.filter((o) => o.fulfillment_status === 'shipped').length);
  setC('order-count-delivered', activeOrders.filter((o) => o.fulfillment_status === 'delivered').length);
  setC('order-count-archived', allOrders.filter((o) => Boolean(o.archived)).length);
}

async function updateOrder(orderId, patch, successMsg, triggerBtn) {
  if (triggerBtn) triggerBtn.disabled = true;
  try {
    const headers = await getAuthHeaders();
    const res = await fetch(PENSTORE_ADMIN_API, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        action: 'update_order',
        id: orderId,
        ...patch,
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Error actualizando pedido');

    const idx = allOrders.findIndex((o) => o.id === orderId);
    if (idx >= 0 && data.order) allOrders[idx] = data.order;
    renderOrders();
    if (successMsg) showToast(successMsg);
  } catch (err) {
    alert(err.message);
  } finally {
    if (triggerBtn) triggerBtn.disabled = false;
  }
}

function renderOrders() {
  updateOrderCounts();
  const list = document.getElementById('orders-list');
  const filtered = allOrders.filter((o) => {
    const isArchived = Boolean(o.archived);
    const fStatus = o.fulfillment_status || 'pending';
    if (currentOrderFilter === 'archived') return isArchived;
    if (isArchived) return false;
    if (currentOrderFilter === 'active') return true;
    return fStatus === currentOrderFilter;
  });

  if (filtered.length === 0) {
    const msg =
      currentOrderFilter === 'archived'
        ? 'No hay pedidos en el historial / archivados.'
        : 'No hay pedidos en esta sección.';
    list.innerHTML = `<div class="ps-order-card"><p class="text-muted" style="margin:0;">${msg}</p></div>`;
    return;
  }

  list.innerHTML = filtered
    .map((o) => {
      const fStatus = o.fulfillment_status || 'pending';
      const fLabel = FULFILLMENT_LABELS[fStatus] || fStatus;
      const mpStatus = String(o.status || 'pending').toUpperCase();
      const dateStr = o.created_at ? new Date(o.created_at).toLocaleString('es-CL') : '';

      return `
      <div class="ps-order-card" style="${o.archived ? 'opacity:0.78;' : ''}">
        <div style="display:flex; justify-content:space-between; flex-wrap:wrap; gap:0.5rem; align-items:center;">
          <div>
            <strong>${o.external_reference} · ${o.customer_name || 'Sin nombre'}</strong>
            ${dateStr ? `<span style="font-size:0.76rem; color:#64748b; margin-left:0.5rem;">${dateStr}</span>` : ''}
          </div>
          <div style="display:flex; gap:0.4rem; flex-wrap:wrap; align-items:center;">
            <span class="ps-pill">${fLabel}</span>
            <span class="ps-pill ps-pill-gold">Pago MP: ${mpStatus} · ${formatCLP(o.total_clp)}</span>
          </div>
        </div>
        <p style="font-size:0.85rem; color:#94a3b8; margin:0.45rem 0;">
          Tel: ${o.customer_phone || '—'} · Email: ${o.customer_email || '—'}<br>
          Envío: ${o.shipping_method || '—'} — ${o.shipping_address || ''}, ${o.shipping_city || ''}
        </p>
        <div style="font-size:0.85rem; color:#e2e8f0; margin-bottom:0.75rem;">
          ${(o.items || []).map((i) => `• ${i.qty}x ${i.brand} ${i.model} (${i.edition}) [${i.nib}]`).join('<br>')}
        </div>
        <div style="display:flex; flex-wrap:wrap; justify-content:space-between; align-items:center; gap:0.5rem; padding-top:0.65rem; border-top:1px solid rgba(255,255,255,0.08);">
          <div style="display:flex; flex-wrap:wrap; gap:0.4rem;">
            <button type="button" class="ps-place-btn btn-order-status ${fStatus === 'packing' ? 'active-feat-new' : ''}" data-id="${o.id}" data-status="packing">📦 Empaquetando</button>
            <button type="button" class="ps-place-btn btn-order-status ${fStatus === 'shipped' ? 'active-secondary' : ''}" data-id="${o.id}" data-status="shipped">🚚 Enviado</button>
            <button type="button" class="ps-place-btn btn-order-status ${fStatus === 'delivered' ? 'active-primary' : ''}" data-id="${o.id}" data-status="delivered">✅ Entregado</button>
          </div>
          <div>
            ${
              o.archived
                ? `<button type="button" class="btn btn-sm btn-outline btn-order-archive" data-id="${o.id}" data-archive="false">↩ Restaurar a activos</button>`
                : `<button type="button" class="btn btn-sm btn-outline btn-order-archive" data-id="${o.id}" data-archive="true" style="color:#fca5a5; border-color:rgba(239,68,68,0.35);">🗑️ Quitar de lista (al Historial)</button>`
            }
          </div>
        </div>
      </div>
    `;
    })
    .join('');

  list.querySelectorAll('.btn-order-status').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const orderId = btn.dataset.id;
      const nextStatus = btn.dataset.status;
      await updateOrder(
        orderId,
        { fulfillment_status: nextStatus },
        `Pedido actualizado a ${FULFILLMENT_LABELS[nextStatus] || nextStatus} ✓`,
        btn
      );
    });
  });

  list.querySelectorAll('.btn-order-archive').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const orderId = btn.dataset.id;
      const archive = btn.dataset.archive === 'true';
      await updateOrder(
        orderId,
        { archived: archive },
        archive
          ? 'Pedido quitado de la lista y guardado en el Historial 🗄️'
          : 'Pedido restaurado a la lista activa ✓',
        btn
      );
    });
  });
}

async function loadOrders() {
  const list = document.getElementById('orders-list');
  list.innerHTML = '<p class="text-muted">Cargando pedidos...</p>';
  try {
    const headers = await getAuthHeaders();
    const res = await fetch(`${PENSTORE_ADMIN_API}?resource=orders`, { headers });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Error cargando pedidos');
    allOrders = data.orders || [];
    renderOrders();
  } catch (err) {
    list.innerHTML = `<p style="color:#fca5a5;">${err.message}</p>`;
  }
}

async function compressImageToWebPBlob(file, maxDimension = 2000, quality = 0.94) {
  const cfg = window.KFCCompression?.getSettings('penstore');
  if (cfg) {
    if (cfg.imageBypass) {
      const extMatch = (file.name || '').match(/\.([a-zA-Z0-9]+)$/);
      const ext = extMatch ? extMatch[1].toLowerCase() : 'jpg';
      return { blob: file, contentType: file.type || 'image/jpeg', ext };
    }
    maxDimension = cfg.imageMaxDim > 0 ? cfg.imageMaxDim : 99999;
    quality = cfg.imageQuality || quality;
  }
  return new Promise((resolve) => {
    const objUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(objUrl);
      try {
        let { width, height } = img;
        if (width > maxDimension || height > maxDimension) {
          if (width > height) {
            height = Math.round((height * maxDimension) / width);
            width = maxDimension;
          } else {
            width = Math.round((width * maxDimension) / height);
            height = maxDimension;
          }
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(img, 0, 0, width, height);
        canvas.toBlob(
          (blob) => {
            if (blob && blob.size > 0) {
              resolve({ blob, contentType: 'image/webp', ext: 'webp' });
            } else {
              canvas.toBlob(
                (jpgBlob) => resolve({ blob: jpgBlob || file, contentType: 'image/jpeg', ext: 'jpg' }),
                'image/jpeg',
                0.92
              );
            }
          },
          'image/webp',
          quality
        );
      } catch {
        resolve({ blob: file, contentType: file.type || 'image/jpeg', ext: 'jpg' });
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(objUrl);
      resolve({ blob: file, contentType: file.type || 'image/jpeg', ext: 'jpg' });
    };
    img.src = objUrl;
  });
}

function blobToBase64(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',')[1]);
    reader.onerror = () => reject(new Error('No se pudo leer el archivo'));
    reader.readAsDataURL(blob);
  });
}

async function uploadMediaBlobToPenStore(blob, fileName, contentType) {
  const base64 = await blobToBase64(blob);
  const headers = await getAuthHeaders();
  const res = await fetch(PENSTORE_ADMIN_API, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      action: 'upload_media',
      fileName,
      contentType,
      base64,
    }),
  });
  const data = await res.json();
  if (!res.ok || !data.publicUrl) {
    throw new Error(data.error || 'Error subiendo archivo');
  }
  return data.publicUrl;
}

function syncCoverWithFirstGallery(prevFirstUrl) {
  const imgInput = document.getElementById('f-image');
  if (!imgInput) return;
  const current = imgInput.value.trim();
  const isDefaultPlaceholder = !current || current === '/images/pens/jinhao-82-ivory.jpg';
  const wasSyncedToOldFirst = prevFirstUrl && current === prevFirstUrl;
  if ((isDefaultPlaceholder || wasSyncedToOldFirst) && editingGalleryImages.length > 0) {
    imgInput.value = editingGalleryImages[0];
  }
}

function renderGalleryThumbs() {
  const wrap = document.getElementById('f-gallery-thumbs');
  const countEl = document.getElementById('f-gallery-count');
  if (countEl) countEl.textContent = editingGalleryImages.length;
  if (!wrap) return;

  wrap.innerHTML = '';
  editingGalleryImages.forEach((url, idx) => {
    const card = document.createElement('div');
    card.className = 'ps-gallery-thumb';
    card.innerHTML = `
      <img src="${resolveImgUrl(url)}" alt="Foto ${idx + 1}">
      <div class="ps-gallery-thumb-bar">
        <span>#${idx + 1}</span>
        <div>
          <button type="button" class="ps-gallery-mini-btn btn-gal-left" data-idx="${idx}" title="Mover izquierda">←</button>
          <button type="button" class="ps-gallery-mini-btn btn-gal-right" data-idx="${idx}" title="Mover derecha">→</button>
          <button type="button" class="ps-gallery-mini-btn btn-gal-del" data-idx="${idx}" title="Quitar" style="color:#fca5a5;">✕</button>
        </div>
      </div>
    `;
    wrap.appendChild(card);
  });

  wrap.querySelectorAll('.btn-gal-left').forEach((btn) => {
    btn.addEventListener('click', () => {
      const i = Number(btn.dataset.idx);
      if (i <= 0) return;
      const prevFirst = editingGalleryImages[0] || '';
      const tmp = editingGalleryImages[i - 1];
      editingGalleryImages[i - 1] = editingGalleryImages[i];
      editingGalleryImages[i] = tmp;
      syncCoverWithFirstGallery(prevFirst);
      renderGalleryThumbs();
    });
  });

  wrap.querySelectorAll('.btn-gal-right').forEach((btn) => {
    btn.addEventListener('click', () => {
      const i = Number(btn.dataset.idx);
      if (i >= editingGalleryImages.length - 1) return;
      const prevFirst = editingGalleryImages[0] || '';
      const tmp = editingGalleryImages[i + 1];
      editingGalleryImages[i + 1] = editingGalleryImages[i];
      editingGalleryImages[i] = tmp;
      syncCoverWithFirstGallery(prevFirst);
      renderGalleryThumbs();
    });
  });

  wrap.querySelectorAll('.btn-gal-del').forEach((btn) => {
    btn.addEventListener('click', () => {
      const i = Number(btn.dataset.idx);
      const prevFirst = editingGalleryImages[0] || '';
      editingGalleryImages.splice(i, 1);
      syncCoverWithFirstGallery(prevFirst);
      renderGalleryThumbs();
    });
  });
}

function syncModalConditionControls() {
  const condition = document.getElementById('f-condition').value;
  const isNew = condition === 'new';

  const secondaryWrap = document.getElementById('f-show-secondary-wrap');
  const secondaryCheck = document.getElementById('f-show-secondary');
  if (secondaryWrap && secondaryCheck) {
    secondaryWrap.style.display = isNew ? 'flex' : 'none';
    if (!isNew) secondaryCheck.checked = false;
  }

  const featSelect = document.getElementById('f-featured-section');
  if (featSelect) {
    const optNew = featSelect.querySelector('option[value="new"]');
    const optUsed = featSelect.querySelector('option[value="used"]');
    if (optNew) {
      optNew.hidden = !isNew;
      optNew.disabled = !isNew;
    }
    if (optUsed) {
      optUsed.hidden = isNew;
      optUsed.disabled = isNew;
    }
    if (isNew && featSelect.value === 'used') featSelect.value = '';
    if (!isNew && featSelect.value === 'new') featSelect.value = '';
  }
}

function lockBackgroundScroll() {
  document.body.style.overflow = 'hidden';
  document.documentElement.style.overflow = 'hidden';
}

function unlockBackgroundScroll() {
  document.body.style.overflow = '';
  document.documentElement.style.overflow = '';
}

function closeModal() {
  const modal = document.getElementById('pen-modal');
  if (modal) modal.classList.add('hidden');
  unlockBackgroundScroll();
}

function attachDropzoneHandlers(zoneEl, fileInputEl, onFiles) {
  if (!zoneEl) return;

  zoneEl.addEventListener('click', (e) => {
    if (fileInputEl && e.target !== fileInputEl) {
      fileInputEl.click();
    }
  });

  ['dragenter', 'dragover'].forEach((evt) => {
    zoneEl.addEventListener(evt, (e) => {
      e.preventDefault();
      e.stopPropagation();
      zoneEl.classList.add('dragover');
    });
  });

  ['dragleave', 'dragend'].forEach((evt) => {
    zoneEl.addEventListener(evt, (e) => {
      e.preventDefault();
      e.stopPropagation();
      zoneEl.classList.remove('dragover');
    });
  });

  zoneEl.addEventListener('drop', (e) => {
    e.preventDefault();
    e.stopPropagation();
    zoneEl.classList.remove('dragover');
    const files = Array.from(e.dataTransfer?.files || []);
    if (files.length > 0) onFiles(files);
  });
}

async function processCoverImageFile(file) {
  if (!file) return;
  const statusEl = document.getElementById('f-image-status');
  try {
    if (statusEl) statusEl.textContent = 'Optimizando a WebP...';
    const { blob, contentType, ext } = await compressImageToWebPBlob(file);
    const origKB = Math.round(file.size / 1024);
    const newKB = Math.round(blob.size / 1024);
    if (statusEl) statusEl.textContent = `Subiendo (${origKB} KB → ${newKB} KB)...`;
    const baseName = file.name.replace(/\.[^.]+$/, '') + '.' + ext;
    const publicUrl = await uploadMediaBlobToPenStore(blob, baseName, contentType);
    document.getElementById('f-image').value = publicUrl;
    if (statusEl) statusEl.textContent = `✓ Lista: ${origKB} KB → ${newKB} KB (WebP)`;
    showToast('✓ Portada optimizada y cargada');
  } catch (e) {
    if (statusEl) statusEl.textContent = '';
    alert(e.message);
  }
}

async function processVideoFile(file) {
  if (!file) return;
  const statusEl = document.getElementById('f-video-status');
  try {
    const mb = (file.size / (1024 * 1024)).toFixed(1);
    if (statusEl) statusEl.textContent = `Subiendo ${file.name} (${mb} MB)...`;
    const publicUrl = await uploadMediaBlobToPenStore(file, file.name, file.type || 'video/mp4');
    document.getElementById('f-video').value = publicUrl;
    if (statusEl) statusEl.textContent = `✓ Video/GIF subido (${mb} MB)`;
    showToast('✓ Video/GIF cargado');
  } catch (e) {
    if (statusEl) statusEl.textContent = '';
    alert(e.message);
  }
}

async function processGalleryImageFiles(files) {
  if (!files || files.length === 0) return;
  const imageFiles = files.filter((f) => f.type?.startsWith('image/') || /\.(jpg|jpeg|png|webp|gif|avif)$/i.test(f.name));
  if (imageFiles.length === 0) {
    showToast('⚠️ Arrastra archivos de imagen válidos (JPG, PNG, WebP)');
    return;
  }
  const statusEl = document.getElementById('f-gallery-status');
  const remaining = LIMIT_GALLERY - editingGalleryImages.length;
  if (remaining <= 0) {
    showToast(`⚠️ Máximo ${LIMIT_GALLERY} fotos en el carrusel interno del producto.`);
    return;
  }
  const batch = imageFiles.slice(0, remaining);
  if (imageFiles.length > remaining) {
    showToast(`Solo se agregaron ${remaining} foto(s) para respetar el máximo de ${LIMIT_GALLERY}.`);
  }

  for (let i = 0; i < batch.length; i++) {
    const f = batch[i];
    try {
      if (statusEl) statusEl.textContent = `Optimizando foto ${i + 1} de ${batch.length} a WebP...`;
      const { blob, contentType, ext } = await compressImageToWebPBlob(f);
      const origKB = Math.round(f.size / 1024);
      const newKB = Math.round(blob.size / 1024);
      if (statusEl) statusEl.textContent = `Subiendo foto ${i + 1} (${origKB} KB → ${newKB} KB)...`;
      const baseName = f.name.replace(/\.[^.]+$/, '') + '.' + ext;
      const prevFirst = editingGalleryImages[0] || '';
      const publicUrl = await uploadMediaBlobToPenStore(blob, baseName, contentType);
      editingGalleryImages.push(publicUrl);
      syncCoverWithFirstGallery(prevFirst);
      renderGalleryThumbs();
    } catch (err) {
      alert(`Error subiendo ${f.name}: ${err.message}`);
    }
  }
  if (statusEl) statusEl.textContent = `✓ ${batch.length} foto(s) optimizadas y subidas`;
  showToast(`✓ ${batch.length} foto(s) agregadas al carrusel`);
}

function setupModal() {
  const modal = document.getElementById('pen-modal');
  const form = document.getElementById('pen-form');
  const btnNew = document.getElementById('btn-new-pen');
  const btnClose = document.getElementById('close-pen-modal');
  const btnDelete = document.getElementById('btn-delete-pen');
  const fileInput = document.getElementById('f-image-file');
  const videoInput = document.getElementById('f-video-file');
  const galleryInput = document.getElementById('f-gallery-files');
  const coverDropZone = document.getElementById('drop-cover-image');
  const videoDropZone = document.getElementById('drop-video-file');
  const galleryDropZone = document.getElementById('drop-gallery-images');
  const galleryThumbsZone = document.getElementById('f-gallery-thumbs');
  const conditionSelect = document.getElementById('f-condition');

  if (conditionSelect) {
    conditionSelect.addEventListener('change', syncModalConditionControls);
  }

  btnNew.addEventListener('click', () => openModal(null));
  btnClose.addEventListener('click', closeModal);

  if (modal) {
    modal.addEventListener('click', (e) => {
      if (e.target === modal) closeModal();
    });
  }

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && modal && !modal.classList.contains('hidden')) {
      closeModal();
    }
  });

  // Evitar que el navegador abra la imagen si se suelta por error en otro lugar del modal
  if (modal) {
    modal.addEventListener('dragover', (e) => e.preventDefault());
    modal.addEventListener('drop', (e) => e.preventDefault());
  }

  attachDropzoneHandlers(coverDropZone, fileInput, (files) => processCoverImageFile(files[0]));
  attachDropzoneHandlers(videoDropZone, videoInput, (files) => processVideoFile(files[0]));
  attachDropzoneHandlers(galleryDropZone, galleryInput, (files) => processGalleryImageFiles(files));
  if (galleryThumbsZone) {
    ['dragenter', 'dragover'].forEach((evt) => {
      galleryThumbsZone.addEventListener(evt, (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (galleryDropZone) galleryDropZone.classList.add('dragover');
      });
    });
    ['dragleave', 'dragend'].forEach((evt) => {
      galleryThumbsZone.addEventListener(evt, (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (galleryDropZone) galleryDropZone.classList.remove('dragover');
      });
    });
    galleryThumbsZone.addEventListener('drop', (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (galleryDropZone) galleryDropZone.classList.remove('dragover');
      const files = Array.from(e.dataTransfer?.files || []);
      if (files.length > 0) processGalleryImageFiles(files);
    });
  }

  fileInput.addEventListener('change', async () => {
    const file = fileInput.files?.[0];
    if (file) await processCoverImageFile(file);
    fileInput.value = '';
  });

  if (videoInput) {
    videoInput.addEventListener('change', async () => {
      const file = videoInput.files?.[0];
      if (file) await processVideoFile(file);
      videoInput.value = '';
    });
  }

  if (galleryInput) {
    galleryInput.addEventListener('change', async () => {
      const files = Array.from(galleryInput.files || []);
      await processGalleryImageFiles(files);
      galleryInput.value = '';
    });
  }

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const nibs = document
      .getElementById('f-nibs')
      .value.split(',')
      .map((s) => s.trim())
      .filter(Boolean);

    const conditionVal = document.getElementById('f-condition').value;
    const isNewCond = conditionVal === 'new';
    let featSecVal = document.getElementById('f-featured-section').value || null;
    if (isNewCond && featSecVal === 'used') featSecVal = null;
    if (!isNewCond && featSecVal === 'new') featSecVal = null;

    const pen = {
      id: document.getElementById('f-id').value.trim(),
      brand: document.getElementById('f-brand').value.trim(),
      model: document.getElementById('f-model').value.trim(),
      edition: document.getElementById('f-edition').value.trim(),
      price_clp: Number(document.getElementById('f-price').value),
      stock: Number(document.getElementById('f-stock').value),
      color: document.getElementById('f-color').value.trim(),
      nib_sizes: nibs.length > 0 ? nibs : ['F'],
      default_nib: nibs[0] || 'F',
      category: document.getElementById('f-category').value,
      condition: conditionVal,
      condition_label: document.getElementById('f-condition-label').value.trim(),
      year: document.getElementById('f-year').value.trim(),
      filling_system: document.getElementById('f-filling').value.trim(),
      material: document.getElementById('f-material').value.trim(),
      weight_grams: Number(document.getElementById('f-weight').value) || null,
      image_url:
        (!document.getElementById('f-image').value.trim() ||
          document.getElementById('f-image').value.trim() === '/images/pens/jinhao-82-ivory.jpg') &&
        editingGalleryImages.length > 0
          ? editingGalleryImages[0]
          : document.getElementById('f-image').value.trim(),
      video_url: document.getElementById('f-video').value.trim() || null,
      gallery_images: editingGalleryImages.slice(0, LIMIT_GALLERY),
      tagline: document.getElementById('f-tagline').value.trim(),
      description: document.getElementById('f-description').value.trim(),
      active: document.getElementById('f-active').checked,
      show_primary_carousel: document.getElementById('f-show-primary').checked,
      show_secondary_carousel: isNewCond ? document.getElementById('f-show-secondary').checked : false,
      featured_section: featSecVal,
      featured: featSecVal !== null,
    };

    const limitError = validatePlacementLimits(pen, editingPenId || pen.id);
    if (limitError) {
      alert(limitError);
      return;
    }

    const headers = await getAuthHeaders();
    const res = await fetch(PENSTORE_ADMIN_API, {
      method: 'POST',
      headers,
      body: JSON.stringify({ action: 'upsert_pen', pen }),
    });
    const data = await res.json();
    if (!res.ok) {
      alert(data.error || 'Error guardando pluma');
      return;
    }
    closeModal();
    showToast(`${pen.brand} ${pen.model} guardada ✓`);
    await loadPens();
  });

  btnDelete.addEventListener('click', async () => {
    if (!editingPenId || !confirm(`¿Eliminar ${editingPenId} permanentemente?`)) return;
    const headers = await getAuthHeaders();
    await fetch(PENSTORE_ADMIN_API, {
      method: 'POST',
      headers,
      body: JSON.stringify({ action: 'delete_pen', id: editingPenId }),
    });
    closeModal();
    await loadPens();
  });
}

function openModal(pen) {
  const modal = document.getElementById('pen-modal');
  const title = document.getElementById('pen-modal-title');
  const btnDelete = document.getElementById('btn-delete-pen');
  const idInput = document.getElementById('f-id');

  editingPenId = pen ? pen.id : null;
  editingGalleryImages = Array.isArray(pen?.gallery_images) ? [...pen.gallery_images] : [];
  title.textContent = pen ? `Editar: ${formatPenDisplayName(pen)}` : 'Nueva Pluma';
  btnDelete.style.display = pen ? 'inline-flex' : 'none';
  idInput.readOnly = Boolean(pen);

  document.getElementById('f-id').value = pen?.id || '';
  document.getElementById('f-brand').value = pen?.brand || '';
  document.getElementById('f-model').value = pen?.model || '';
  document.getElementById('f-edition').value = pen?.edition || '';
  document.getElementById('f-price').value = pen?.price_clp ?? 14990;
  document.getElementById('f-stock').value = pen?.stock ?? 1;
  document.getElementById('f-color').value = pen?.color || '';
  document.getElementById('f-nibs').value = (pen?.nib_sizes || ['EF', 'F', 'M']).join(', ');
  document.getElementById('f-category').value = pen?.category || 'collection';
  document.getElementById('f-condition').value = pen?.condition || 'new';
  document.getElementById('f-condition-label').value = pen?.condition_label || 'Nueva · Colección Atelier';
  document.getElementById('f-year').value = pen?.year || '2026';
  document.getElementById('f-filling').value = pen?.filling_system || 'Convertidor incluido / Cartucho estándar';
  document.getElementById('f-material').value = pen?.material || '';
  document.getElementById('f-weight').value = pen?.weight_grams || 19;
  document.getElementById('f-image').value = pen?.image_url || '/images/pens/jinhao-82-ivory.jpg';
  document.getElementById('f-video').value = pen?.video_url || '';
  document.getElementById('f-tagline').value = pen?.tagline || '';
  document.getElementById('f-description').value = pen?.description || '';
  document.getElementById('f-active').checked = pen ? Boolean(pen.active) : true;
  document.getElementById('f-show-primary').checked = Boolean(pen?.show_primary_carousel);
  document.getElementById('f-show-secondary').checked = Boolean(pen?.show_secondary_carousel);
  document.getElementById('f-featured-section').value = pen?.featured_section || '';

  const imgStatus = document.getElementById('f-image-status');
  const vidStatus = document.getElementById('f-video-status');
  const galStatus = document.getElementById('f-gallery-status');
  if (imgStatus) imgStatus.textContent = '';
  if (vidStatus) vidStatus.textContent = '';
  if (galStatus) galStatus.textContent = '';

  syncModalConditionControls();
  renderGalleryThumbs();
  lockBackgroundScroll();
  modal.classList.remove('hidden');
}

function setupNibStockModal() {
  const btnOpen = document.getElementById('btn-nib-stock');
  const modal = document.getElementById('nib-stock-modal');
  const btnClose = document.getElementById('close-nib-stock-modal');
  const listEl = document.getElementById('nib-stock-list');
  if (!btnOpen || !modal || !listEl) return;

  const closeModal = () => {
    modal.classList.add('hidden');
    unlockBackgroundScroll();
  };

  btnClose?.addEventListener('click', closeModal);
  modal.addEventListener('click', (e) => {
    if (e.target === modal) closeModal();
  });

  async function loadAndRenderNibs() {
    listEl.innerHTML = '<p class="text-muted" style="margin:0;">Cargando stock de plumines...</p>';
    try {
      const data = await apiFetch('?resource=nib_inventory');
      const nibs = data.nibs || [];
      if (nibs.length === 0) {
        listEl.innerHTML = '<p class="text-muted" style="margin:0;">No hay registros en nib_inventory.</p>';
        return;
      }

      const groupLabels = {
        'jinhao-82': 'Plumines Jinhao 82',
        'repuesto-d1': 'Repuestos D1 (Colores)',
      };

      listEl.innerHTML = nibs
        .map((n) => {
          const groupTitle = groupLabels[n.group_key] || n.group_key;
          return `
            <div class="ps-order-card" style="padding:0.8rem 1rem; display:flex; justify-content:space-between; align-items:center; gap:0.75rem; flex-wrap:wrap;">
              <div>
                <div style="font-size:0.72rem; text-transform:uppercase; letter-spacing:0.08em; color:#94a3b8;">${groupTitle}</div>
                <div style="font-size:1rem; font-weight:700; color:#f8fafc;">Plumín / Variante: <span style="color:#6ee7b7;">${n.nib_size}</span></div>
              </div>
              <div style="display:flex; align-items:center; gap:0.45rem;">
                <button type="button" class="btn btn-sm btn-outline btn-nib-step" data-id="${n.id}" data-delta="-1" style="padding:0.3rem 0.65rem;">−</button>
                <input type="number" min="0" class="form-input nib-stock-input" data-id="${n.id}" value="${n.stock ?? 0}" style="width:72px; text-align:center; padding:0.3rem 0.4rem;">
                <button type="button" class="btn btn-sm btn-outline btn-nib-step" data-id="${n.id}" data-delta="1" style="padding:0.3rem 0.65rem;">+</button>
                <button type="button" class="btn btn-sm btn-primary btn-nib-save" data-id="${n.id}">Guardar</button>
              </div>
            </div>
          `;
        })
        .join('');

      listEl.querySelectorAll('.btn-nib-step').forEach((btn) => {
        btn.addEventListener('click', () => {
          const id = btn.dataset.id;
          const delta = Number(btn.dataset.delta);
          const input = listEl.querySelector(`.nib-stock-input[data-id="${id}"]`);
          if (!input) return;
          const next = Math.max(0, (parseInt(input.value, 10) || 0) + delta);
          input.value = String(next);
        });
      });

      listEl.querySelectorAll('.btn-nib-save').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const id = btn.dataset.id;
          const input = listEl.querySelector(`.nib-stock-input[data-id="${id}"]`);
          const stock = Math.max(0, parseInt(input?.value, 10) || 0);
          btn.disabled = true;
          const prevText = btn.textContent;
          btn.textContent = '...';
          try {
            await apiFetch('', {
              method: 'POST',
              body: JSON.stringify({ action: 'update_nib_stock', id, stock }),
            });
            showToast(`✓ Stock actualizado (${id}: ${stock})`);
          } catch (err) {
            alert(err.message);
          } finally {
            btn.disabled = false;
            btn.textContent = prevText;
          }
        });
      });
    } catch (err) {
      listEl.innerHTML = `<p style="color:#fca5a5; margin:0;">Error: ${err.message}</p>`;
    }
  }

  btnOpen.addEventListener('click', async () => {
    lockBackgroundScroll();
    modal.classList.remove('hidden');
    await loadAndRenderNibs();
  });
}
