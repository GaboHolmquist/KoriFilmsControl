// Editor Híbrido de Textos Web para PenStore.cl (Secciones + Vista Previa en Vivo)
export const PENSTORE_TEXT_SECTIONS = [
  {
    id: 'header',
    title: 'Navegación & Portada',
    scrollId: 'header',
    fields: [
      { key: 'brand_name', label: 'Nombre de marca (Barra superior)', defaultValue: 'PENSTORE.CL' },
      { key: 'nav_products', label: 'Botón menú: Ver productos', defaultValue: 'Ver productos' },
      { key: 'nav_collection', label: 'Enlace menú: Colección', defaultValue: 'Colección' },
      { key: 'nav_vintage', label: 'Enlace menú: Segunda Mano & Vintage', defaultValue: 'Segunda Mano & Vintage' },
      { key: 'nav_cart', label: 'Texto botón Carrito', defaultValue: 'Carrito' },
      { key: 'hero_cta_products', label: 'Botón principal bajo carrusel de videos', defaultValue: 'Ver productos' },
      { key: 'instagram_cta', label: 'Botón Instagram bajo carrusel', defaultValue: 'Síguenos en Instagram' },
    ],
  },
  {
    id: 'coleccion',
    title: '01 · Colección Principal',
    scrollId: 'coleccion',
    fields: [
      { key: 'collection_eyebrow', label: 'Número / Etiqueta superior', defaultValue: '01' },
      { key: 'collection_title', label: 'Título de sección', defaultValue: 'Colección principal' },
      { key: 'collection_badge', label: 'Subtítulo destacado', defaultValue: 'Piezas destacadas' },
      { key: 'collection_more_btn', label: 'Botón ver más', defaultValue: 'Ver más' },
    ],
  },
  {
    id: 'anatomia',
    title: '02 · Taller & Calibración',
    scrollId: 'anatomia',
    fields: [
      { key: 'workshop_eyebrow', label: 'Etiqueta superior', defaultValue: '02 · Taller Tito Penstore.cl' },
      { key: 'workshop_title', label: 'Título principal del taller', defaultValue: 'Cada plumín pasa por lupa antes de salir.' },
      {
        key: 'workshop_desc',
        label: 'Descripción del taller y regalo de tinta',
        multiline: true,
        defaultValue:
          'En Penstore.cl nos preocupamos de que todas las plumas, así sean nuevas, escriban como es debido, por eso cada pieza es revisada y calibrada antes de salir. Además, con tu pluma se regala una carga de tinta aleatoria que puede ser Pelikan 4001 Azul o Edelstein Apricot.',
      },
      { key: 'workshop_card1_title', label: 'Tarjeta 1 — Título', defaultValue: 'Alineación de Gavilanes' },
      {
        key: 'workshop_card1_desc',
        label: 'Tarjeta 1 — Descripción',
        multiline: true,
        defaultValue:
          'Se inspecciona cuidadosamente para que el raspado lateral sea lo más óptimo posible y que la pluma funcione de manera adecuada.',
      },
      { key: 'workshop_card2_title', label: 'Tarjeta 2 — Título', defaultValue: 'Lubricación de o-rings con silicona' },
      {
        key: 'workshop_card2_desc',
        label: 'Tarjeta 2 — Descripción',
        multiline: true,
        defaultValue:
          'Mantiene los sellos flexibles para evitar que se resequen, protege las roscas y previene filtraciones de tinta en el uso diario.',
      },
    ],
  },
  {
    id: 'vintage',
    title: '03 · Segunda Mano & Vintage',
    scrollId: 'vintage',
    fields: [
      { key: 'vintage_eyebrow', label: 'Etiqueta superior', defaultValue: '03 · Segunda Mano & Archivo Vintage' },
      { key: 'vintage_title', label: 'Título de sección', defaultValue: 'Piezas con historia y carácter propio.' },
      {
        key: 'vintage_desc',
        label: 'Descripción de sección',
        multiline: true,
        defaultValue:
          'Ejemplares únicos de segunda mano y archivo de época. Limpieza ultrasónica, revisión de sellos y prueba de escritura certificada.',
      },
      { key: 'vintage_more_btn', label: 'Botón ver más', defaultValue: 'Ver más' },
    ],
  },
  {
    id: 'catalog',
    title: 'Vista Catálogo',
    scrollId: 'catalog',
    fields: [
      { key: 'catalog_back_btn', label: 'Botón volver al inicio', defaultValue: 'Volver al inicio' },
      { key: 'catalog_title', label: 'Título página de catálogo', defaultValue: 'Todos los Productos' },
    ],
  },
  {
    id: 'footer',
    title: 'Pie de Página',
    scrollId: 'footer',
    fields: [
      { key: 'footer_brand', label: 'Nombre en pie de página', defaultValue: 'TITO PENSTORE.CL' },
      { key: 'footer_credit_prefix', label: 'Texto previo a KORI.FILMS', defaultValue: 'Página creada por' },
      { key: 'footer_instagram_cta', label: 'Botón Instagram en pie de página', defaultValue: 'Síguenos en Instagram' },
    ],
  },
];

function getDefaultsMap() {
  const map = {};
  PENSTORE_TEXT_SECTIONS.forEach((sec) => {
    sec.fields.forEach((f) => {
      map[f.key] = f.defaultValue;
    });
  });
  return map;
}

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function initPenStoreTextEditor({ apiFetch, showToast, onBack }) {
  const container = document.getElementById('ps-texts-container');
  if (!container) return;

  const defaults = getDefaultsMap();
  let savedContent = { ...defaults };
  let draftContent = { ...defaults };
  let activeSectionFilter = 'all';
  let searchQuery = '';
  let previewViewport = 'desktop';
  const isLocalHost =
    window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1';
  let previewBaseUrl = isLocalHost ? 'http://localhost:5173' : 'https://penstore.cl';
  let loaded = false;

  function hasUnsavedChanges() {
    return Object.keys(defaults).some((k) => (draftContent[k] ?? '') !== (savedContent[k] ?? ''));
  }

  function postPreviewToIframe() {
    const iframe = document.getElementById('ps-text-preview-iframe');
    if (iframe && iframe.contentWindow) {
      iframe.contentWindow.postMessage(
        { type: 'KFC_SITE_CONTENT_PREVIEW', content: draftContent },
        '*'
      );
    }
  }

  function scrollPreviewTo(sectionId) {
    const iframe = document.getElementById('ps-text-preview-iframe');
    if (iframe && iframe.contentWindow && sectionId) {
      iframe.contentWindow.postMessage(
        { type: 'KFC_SCROLL_TO_SECTION', sectionId },
        '*'
      );
    }
  }

  function updateDirtyUI() {
    const dirty = hasUnsavedChanges();
    const badge = document.getElementById('ps-text-dirty-badge');
    const saveBtn = document.getElementById('ps-text-save-btn');
    const discardBtn = document.getElementById('ps-text-discard-btn');
    if (badge) badge.style.display = dirty ? 'inline-flex' : 'none';
    if (saveBtn) saveBtn.disabled = !dirty;
    if (discardBtn) discardBtn.disabled = !dirty;
  }

  function renderFieldsOnly() {
    const listEl = document.getElementById('ps-text-fields-list');
    if (!listEl) return;

    const q = searchQuery.trim().toLowerCase();
    const sectionsToRender = PENSTORE_TEXT_SECTIONS.filter(
      (sec) => activeSectionFilter === 'all' || sec.id === activeSectionFilter
    );

    let html = '';
    sectionsToRender.forEach((sec) => {
      const matchingFields = sec.fields.filter((f) => {
        if (!q) return true;
        const val = String(draftContent[f.key] ?? '').toLowerCase();
        return (
          f.label.toLowerCase().includes(q) ||
          f.key.toLowerCase().includes(q) ||
          val.includes(q)
        );
      });
      if (matchingFields.length === 0) return;

      html += `
        <div class="ps-text-sec-card">
          <div class="ps-text-sec-header">
            <span>${escapeHtml(sec.title)}</span>
            <button type="button" class="ps-text-focus-btn" data-scroll="${sec.scrollId}" title="Ir a esta sección en la vista previa">👁️ Ver sección</button>
          </div>
          <div class="ps-text-fields-grid">
            ${matchingFields
              .map((f) => {
                const val = draftContent[f.key] ?? f.defaultValue;
                const isModified = val !== (savedContent[f.key] ?? '');
                const inputHtml = f.multiline
                  ? `<textarea class="form-input ps-text-input" data-key="${f.key}" rows="3">${escapeHtml(val)}</textarea>`
                  : `<input type="text" class="form-input ps-text-input" data-key="${f.key}" value="${escapeHtml(val)}">`;
                return `
                  <div class="form-group" style="margin:0;">
                    <div style="display:flex; justify-content:space-between; align-items:center; gap:0.5rem; margin-bottom:0.3rem;">
                      <label class="form-label" style="margin:0; font-size:0.78rem; color:${isModified ? '#fcd34d' : '#cbd5e1'};">
                        ${escapeHtml(f.label)}${isModified ? ' ●' : ''}
                      </label>
                      <button type="button" class="ps-text-reset-field" data-key="${f.key}" title="Restaurar texto original">↺ Original</button>
                    </div>
                    ${inputHtml}
                  </div>
                `;
              })
              .join('')}
          </div>
        </div>
      `;
    });

    if (!html) {
      html = '<div class="ps-order-card"><p class="text-muted" style="margin:0;">No hay textos que coincidan con tu búsqueda.</p></div>';
    }

    listEl.innerHTML = html;

    listEl.querySelectorAll('.ps-text-input').forEach((input) => {
      input.addEventListener('input', () => {
        const k = input.dataset.key;
        draftContent[k] = input.value;
        postPreviewToIframe();
        updateDirtyUI();
      });
      input.addEventListener('focus', () => {
        const sec = PENSTORE_TEXT_SECTIONS.find((s) => s.fields.some((f) => f.key === input.dataset.key));
        if (sec) scrollPreviewTo(sec.scrollId);
      });
    });

    listEl.querySelectorAll('.ps-text-reset-field').forEach((btn) => {
      btn.addEventListener('click', () => {
        const k = btn.dataset.key;
        draftContent[k] = defaults[k];
        renderFieldsOnly();
        postPreviewToIframe();
        updateDirtyUI();
      });
    });

    listEl.querySelectorAll('.ps-text-focus-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        scrollPreviewTo(btn.dataset.scroll);
      });
    });
  }

  function renderShell() {
    container.innerHTML = `
      <div class="ps-hybrid-layout">
        <div class="ps-hybrid-editor">
          <div class="ps-toolbar" style="margin-bottom:0.85rem;">
            <div style="display:flex; flex-direction:column; gap:0.2rem;">
              <div style="display:flex; align-items:center; gap:0.5rem; flex-wrap:wrap;">
                <button type="button" id="ps-text-back-btn" class="btn btn-sm btn-outline" style="padding:0.22rem 0.55rem;">← Ajustes</button>
                <strong style="font-size:0.95rem; color:#f8fafc;">Textos de PenStore.cl</strong>
                <span id="ps-text-dirty-badge" class="ps-pill ps-pill-gold" style="display:none;">Cambios sin guardar</span>
              </div>
              <span style="font-size:0.76rem; color:#94a3b8;">Edita a la izquierda y revisa en vivo a la derecha. Solo se publica al presionar Guardar.</span>
            </div>
            <div style="display:flex; gap:0.5rem; flex-wrap:wrap;">
              <button type="button" id="ps-text-discard-btn" class="btn btn-sm btn-outline" disabled>Descartar</button>
              <button type="button" id="ps-text-save-btn" class="btn btn-sm btn-primary" disabled>💾 Guardar y Publicar</button>
            </div>
          </div>

          <div style="display:flex; flex-direction:column; gap:0.65rem; margin-bottom:0.85rem;">
            <input id="ps-text-search" type="search" class="ps-search-input" style="width:100%;" placeholder="Buscar texto, título o sección..." value="${escapeHtml(searchQuery)}">
            <div id="ps-text-section-pills" class="ps-filter-pills">
              <button type="button" class="ps-filter-pill ${activeSectionFilter === 'all' ? 'active' : ''}" data-sec="all">Todas</button>
              ${PENSTORE_TEXT_SECTIONS.map(
                (s) =>
                  `<button type="button" class="ps-filter-pill ${activeSectionFilter === s.id ? 'active' : ''}" data-sec="${s.id}" data-scroll="${s.scrollId}">${escapeHtml(s.title)}</button>`
              ).join('')}
            </div>
          </div>

          <div id="ps-text-fields-list" class="ps-text-fields-list"></div>
        </div>

        <div class="ps-hybrid-preview">
          <div class="ps-preview-bar">
            <div style="display:flex; align-items:center; gap:0.45rem;">
              <span style="font-size:0.78rem; font-weight:700; color:#e2e8f0;">Vista Previa en Vivo</span>
              <span class="ps-pill" style="font-size:0.68rem;">Borrador</span>
            </div>
            <div style="display:flex; align-items:center; gap:0.4rem; flex-wrap:wrap;">
              <button type="button" id="ps-prev-desktop" class="ps-view-btn ${previewViewport === 'desktop' ? 'active' : ''}">🖥️ Escritorio</button>
              <button type="button" id="ps-prev-mobile" class="ps-view-btn ${previewViewport === 'mobile' ? 'active' : ''}">📱 Móvil</button>
              <button type="button" id="ps-prev-reload" class="ps-view-btn" title="Recargar vista previa">↻</button>
            </div>
          </div>
          <div class="ps-preview-stage ${previewViewport === 'mobile' ? 'is-mobile' : ''}">
            <iframe
              id="ps-text-preview-iframe"
              src="${previewBaseUrl}/?preview_cms=1"
              title="Vista previa en vivo de PenStore.cl"
            ></iframe>
          </div>
        </div>
      </div>
    `;

    document.getElementById('ps-text-back-btn')?.addEventListener('click', () => {
      if (typeof onBack === 'function') onBack();
    });

    document.getElementById('ps-text-search')?.addEventListener('input', (e) => {
      searchQuery = e.target.value || '';
      renderFieldsOnly();
    });

    container.querySelectorAll('#ps-text-section-pills .ps-filter-pill').forEach((pill) => {
      pill.addEventListener('click', () => {
        activeSectionFilter = pill.dataset.sec || 'all';
        container.querySelectorAll('#ps-text-section-pills .ps-filter-pill').forEach((p) =>
          p.classList.toggle('active', p === pill)
        );
        renderFieldsOnly();
        if (pill.dataset.scroll) scrollPreviewTo(pill.dataset.scroll);
      });
    });

    document.getElementById('ps-prev-desktop')?.addEventListener('click', () => {
      previewViewport = 'desktop';
      document.getElementById('ps-prev-desktop')?.classList.add('active');
      document.getElementById('ps-prev-mobile')?.classList.remove('active');
      container.querySelector('.ps-preview-stage')?.classList.remove('is-mobile');
    });

    document.getElementById('ps-prev-mobile')?.addEventListener('click', () => {
      previewViewport = 'mobile';
      document.getElementById('ps-prev-mobile')?.classList.add('active');
      document.getElementById('ps-prev-desktop')?.classList.remove('active');
      container.querySelector('.ps-preview-stage')?.classList.add('is-mobile');
    });

    document.getElementById('ps-prev-reload')?.addEventListener('click', () => {
      const iframe = document.getElementById('ps-text-preview-iframe');
      if (iframe) iframe.src = `${previewBaseUrl}/?preview_cms=1&t=${Date.now()}`;
    });

    document.getElementById('ps-text-discard-btn')?.addEventListener('click', () => {
      draftContent = { ...savedContent };
      renderFieldsOnly();
      postPreviewToIframe();
      updateDirtyUI();
      showToast('↺ Cambios descartados');
    });

    document.getElementById('ps-text-save-btn')?.addEventListener('click', async () => {
      const btn = document.getElementById('ps-text-save-btn');
      if (btn) {
        btn.disabled = true;
        btn.textContent = 'Guardando...';
      }
      try {
        const items = [];
        PENSTORE_TEXT_SECTIONS.forEach((sec) => {
          sec.fields.forEach((f) => {
            items.push({
              key: f.key,
              value: draftContent[f.key] ?? f.defaultValue,
              section: sec.id,
              label: f.label,
            });
          });
        });
        await apiFetch('', {
          method: 'POST',
          body: JSON.stringify({ action: 'save_site_content', items }),
        });
        savedContent = { ...draftContent };
        renderFieldsOnly();
        updateDirtyUI();
        showToast('✓ Textos publicados en PenStore.cl');
      } catch (err) {
        alert(err.message);
      } finally {
        if (btn) {
          btn.textContent = '💾 Guardar y Publicar';
          updateDirtyUI();
        }
      }
    });

    const iframe = document.getElementById('ps-text-preview-iframe');
    iframe?.addEventListener('load', () => {
      setTimeout(postPreviewToIframe, 250);
    });

    renderFieldsOnly();
    updateDirtyUI();
  }

  window.addEventListener('message', (event) => {
    if (event?.data?.type === 'KFC_PREVIEW_READY') {
      postPreviewToIframe();
    }
  });

  return {
    async open() {
      if (!loaded) {
        renderShell();
        try {
          const data = await apiFetch('?resource=site_content');
          const rows = data.content || [];
          const next = { ...defaults };
          rows.forEach((r) => {
            if (r && r.key && typeof r.value === 'string') {
              next[r.key] = r.value;
            }
          });
          savedContent = { ...next };
          draftContent = { ...next };
          loaded = true;
          renderFieldsOnly();
          postPreviewToIframe();
          updateDirtyUI();
        } catch (err) {
          showToast(`⚠️ No se pudieron cargar textos: ${err.message}`);
        }
      } else {
        postPreviewToIframe();
      }
    },
  };
}
