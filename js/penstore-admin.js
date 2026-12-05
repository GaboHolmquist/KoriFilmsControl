// ==============================================================================
// KORI FILMS CONTROL — PenStore.cl Superadmin Controller
// ==============================================================================

import { requireAuth } from './auth-guard.js';
import { getDbClient } from './data-client.js';

const PENSTORE_ADMIN_API = 'https://quhgugcxkqrcoqnocdzm.supabase.co/functions/v1/admin-api';
const PENSTORE_ANON_KEY = 'sb_publishable_9J_U24EBb7isw_sxnSN0bw_PWuGJ1Fe';

let allPens = [];
let editingPenId = null;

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

document.addEventListener('DOMContentLoaded', async () => {
  const session = await requireAuth({ requireSuperadmin: true });
  if (!session) return;

  const emailEl = document.getElementById('navbar-user-email');
  if (emailEl) emailEl.textContent = session.email;

  setupTabs();
  setupModal();
  await loadPens();
});

function setupTabs() {
  const tabPens = document.getElementById('tab-pens');
  const tabOrders = document.getElementById('tab-orders');
  const panelPens = document.getElementById('panel-pens');
  const panelOrders = document.getElementById('panel-orders');

  tabPens.addEventListener('click', () => {
    tabPens.classList.add('active');
    tabOrders.classList.remove('active');
    panelPens.classList.remove('hidden');
    panelOrders.classList.add('hidden');
  });

  tabOrders.addEventListener('click', async () => {
    tabOrders.classList.add('active');
    tabPens.classList.remove('active');
    panelOrders.classList.remove('hidden');
    panelPens.classList.add('hidden');
    await loadOrders();
  });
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

function renderPens() {
  const grid = document.getElementById('pens-grid');
  grid.innerHTML = '';

  allPens.forEach((pen) => {
    const card = document.createElement('div');
    card.className = `ps-card ${pen.active ? '' : 'inactive'}`;
    card.innerHTML = `
      <img src="${resolveImgUrl(pen.image_url)}" alt="${pen.brand} ${pen.model}" class="ps-card-img">
      <div class="ps-card-body">
        <div>
          <div class="ps-badge-row">
            <span class="ps-pill ps-pill-gold">${pen.condition === 'new' ? 'Nueva' : pen.condition === 'vintage' ? 'Vintage' : 'Segunda Mano'}</span>
            <span class="ps-pill">${pen.color}</span>
            <span class="ps-pill">Stock: ${pen.stock}</span>
            ${pen.active ? '' : '<span class="ps-pill" style="color:#fca5a5;">Pausada</span>'}
          </div>
          <h3 style="margin: 0.6rem 0 0.2rem; font-size: 1.15rem;">${pen.brand} ${pen.model}</h3>
          <p style="font-size: 0.85rem; color: #94a3b8; margin: 0;">${pen.edition}</p>
        </div>
        <div>
          <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:0.65rem;">
            <span class="ps-price">${formatCLP(pen.price_clp)}</span>
            <span style="font-size:0.78rem; color:#94a3b8;">Plumín: ${(pen.nib_sizes || []).join(', ')}</span>
          </div>
          <div class="ps-actions">
            <button type="button" class="btn btn-sm btn-primary btn-edit-pen" data-id="${pen.id}" style="flex:1;">Editar</button>
            <button type="button" class="btn btn-sm btn-outline btn-toggle-pen" data-id="${pen.id}">
              ${pen.active ? 'Pausar' : 'Activar'}
            </button>
          </div>
        </div>
      </div>
    `;
    grid.appendChild(card);
  });

  grid.querySelectorAll('.btn-edit-pen').forEach((btn) => {
    btn.addEventListener('click', () => {
      const pen = allPens.find((p) => p.id === btn.dataset.id);
      if (pen) openModal(pen);
    });
  });

  grid.querySelectorAll('.btn-toggle-pen').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const pen = allPens.find((p) => p.id === btn.dataset.id);
      if (!pen) return;
      const headers = await getAuthHeaders();
      await fetch(PENSTORE_ADMIN_API, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          action: 'upsert_pen',
          pen: { ...pen, active: !pen.active },
        }),
      });
      await loadPens();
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
    const orders = data.orders || [];

    if (orders.length === 0) {
      list.innerHTML = '<div class="ps-order-card"><p class="text-muted">Aún no hay pedidos registrados en Mercado Pago.</p></div>';
      return;
    }

    list.innerHTML = orders
      .map(
        (o) => `
      <div class="ps-order-card">
        <div style="display:flex; justify-content:space-between; flex-wrap:wrap; gap:0.5rem;">
          <strong>${o.external_reference} · ${o.customer_name}</strong>
          <span class="ps-pill ps-pill-gold">${o.status.toUpperCase()} · ${formatCLP(o.total_clp)}</span>
        </div>
        <p style="font-size:0.85rem; color:#94a3b8; margin:0.4rem 0;">
          Tel: ${o.customer_phone} · Email: ${o.customer_email}<br>
          Envío: ${o.shipping_method} — ${o.shipping_address || ''}, ${o.shipping_city || ''}
        </p>
        <div style="font-size:0.85rem; color:#e2e8f0;">
          ${(o.items || []).map((i) => `• ${i.qty}x ${i.brand} ${i.model} (${i.edition}) [${i.nib}]`).join('<br>')}
        </div>
      </div>
    `
      )
      .join('');
  } catch (err) {
    list.innerHTML = `<p style="color:#fca5a5;">${err.message}</p>`;
  }
}

function setupModal() {
  const modal = document.getElementById('pen-modal');
  const form = document.getElementById('pen-form');
  const btnNew = document.getElementById('btn-new-pen');
  const btnClose = document.getElementById('close-pen-modal');
  const btnDelete = document.getElementById('btn-delete-pen');
  const fileInput = document.getElementById('f-image-file');

  btnNew.addEventListener('click', () => openModal(null));
  btnClose.addEventListener('click', () => modal.classList.add('hidden'));

  fileInput.addEventListener('change', async () => {
    const file = fileInput.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async () => {
      try {
        const base64 = String(reader.result).split(',')[1];
        const headers = await getAuthHeaders();
        const res = await fetch(PENSTORE_ADMIN_API, {
          method: 'POST',
          headers,
          body: JSON.stringify({
            action: 'upload_media',
            fileName: file.name,
            contentType: file.type,
            base64,
          }),
        });
        const data = await res.json();
        if (res.ok && data.publicUrl) {
          document.getElementById('f-image').value = data.publicUrl;
        } else {
          alert(data.error || 'Error subiendo imagen');
        }
      } catch (e) {
        alert(e.message);
      }
    };
    reader.readAsDataURL(file);
  });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const nibs = document
      .getElementById('f-nibs')
      .value.split(',')
      .map((s) => s.trim())
      .filter(Boolean);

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
      condition: document.getElementById('f-condition').value,
      condition_label: document.getElementById('f-condition-label').value.trim(),
      year: document.getElementById('f-year').value.trim(),
      filling_system: document.getElementById('f-filling').value.trim(),
      material: document.getElementById('f-material').value.trim(),
      weight_grams: Number(document.getElementById('f-weight').value) || null,
      image_url: document.getElementById('f-image').value.trim(),
      video_url: document.getElementById('f-video').value.trim() || null,
      tagline: document.getElementById('f-tagline').value.trim(),
      description: document.getElementById('f-description').value.trim(),
      active: document.getElementById('f-active').checked,
      featured: document.getElementById('f-featured').checked,
    };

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
    modal.classList.add('hidden');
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
    modal.classList.add('hidden');
    await loadPens();
  });
}

function openModal(pen) {
  const modal = document.getElementById('pen-modal');
  const title = document.getElementById('pen-modal-title');
  const btnDelete = document.getElementById('btn-delete-pen');
  const idInput = document.getElementById('f-id');

  editingPenId = pen ? pen.id : null;
  title.textContent = pen ? `Editar: ${pen.brand} ${pen.model}` : 'Nueva Pluma';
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
  document.getElementById('f-featured').checked = pen ? Boolean(pen.featured) : false;

  modal.classList.remove('hidden');
}
