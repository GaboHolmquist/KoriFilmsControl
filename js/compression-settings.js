// ==============================================================================
// KORI FILMS CONTROL — Ajustes de Compresión Independientes por Proyecto
// ==============================================================================

(function () {
  'use strict';

  const STORAGE_PREFIX = 'kfc_comp_settings_';

  function getDefaults(projectKey) {
    if (projectKey === 'penstore') {
      return {
        imageMaxDim: 2000,
        imageQuality: 0.94,
        imageBypass: false,
        videoBitrate: 1400000,
      };
    }
    return {
      imageMaxDim: 1080,
      imageQuality: 0.85,
      imageBypass: false,
      videoBitrate: 1400000,
    };
  }

  function getSettings(projectKey) {
    const key = String(projectKey || 'default').trim().toLowerCase();
    const defaults = getDefaults(key);
    try {
      const raw = localStorage.getItem(STORAGE_PREFIX + key);
      if (!raw) return defaults;
      const parsed = JSON.parse(raw);
      return {
        imageMaxDim: typeof parsed.imageMaxDim === 'number' ? parsed.imageMaxDim : defaults.imageMaxDim,
        imageQuality:
          typeof parsed.imageQuality === 'number'
            ? Math.min(1, Math.max(0.5, parsed.imageQuality))
            : defaults.imageQuality,
        imageBypass: Boolean(parsed.imageBypass),
        videoBitrate:
          typeof parsed.videoBitrate === 'number' && parsed.videoBitrate >= 500000
            ? parsed.videoBitrate
            : defaults.videoBitrate,
      };
    } catch (_) {
      return defaults;
    }
  }

  function saveSettings(projectKey, settings) {
    const key = String(projectKey || 'default').trim().toLowerCase();
    const defaults = getDefaults(key);
    const clean = {
      imageMaxDim: typeof settings.imageMaxDim === 'number' ? settings.imageMaxDim : defaults.imageMaxDim,
      imageQuality:
        typeof settings.imageQuality === 'number'
          ? Math.min(1, Math.max(0.5, settings.imageQuality))
          : defaults.imageQuality,
      imageBypass: Boolean(settings.imageBypass),
      videoBitrate:
        typeof settings.videoBitrate === 'number' && settings.videoBitrate >= 500000
          ? settings.videoBitrate
          : defaults.videoBitrate,
    };
    try {
      localStorage.setItem(STORAGE_PREFIX + key, JSON.stringify(clean));
    } catch (_) {}
    return clean;
  }

  function renderSettingsFormHTML(projectKey, idPrefix = 'kfc-comp') {
    const s = getSettings(projectKey);
    const pct = Math.round((s.imageQuality || 0.9) * 100);
    return `
      <div style="display:flex; flex-direction:column; gap:1rem;">
        <div style="padding:0.85rem 1rem; border-radius:12px; background:rgba(255,255,255,0.03); border:1px solid rgba(255,255,255,0.08);">
          <label style="display:flex; align-items:center; gap:0.55rem; cursor:pointer; font-weight:600; color:#f8fafc;">
            <input id="${idPrefix}-bypass" type="checkbox" ${s.imageBypass ? 'checked' : ''}>
            Subir imágenes originales sin comprimir (calidad 100% intacta)
          </label>
          <p style="margin:0.35rem 0 0 1.55rem; font-size:0.78rem; color:#94a3b8;">
            Si activas esta opción, las fotos se subirán tal cual vienen de tu equipo sin pasar por compresión WebP.
          </p>
        </div>

        <div id="${idPrefix}-img-controls" style="display:flex; flex-direction:column; gap:0.9rem; ${s.imageBypass ? 'opacity:0.45; pointer-events:none;' : ''}">
          <div>
            <label class="form-label" style="display:flex; justify-content:space-between; align-items:center;">
              <span>Calidad de compresión WebP</span>
              <strong id="${idPrefix}-quality-val" style="color:#6ee7b7;">${pct}%</strong>
            </label>
            <input id="${idPrefix}-quality" type="range" min="60" max="100" step="1" value="${pct}" style="width:100%; accent-color:#10b981;">
            <div style="display:flex; justify-content:space-between; font-size:0.72rem; color:#64748b;">
              <span>60% (Más liviano)</span>
              <span>85% (Balanceado)</span>
              <span>94–100% (Máxima nitidez)</span>
            </div>
          </div>

          <div>
            <label class="form-label">Resolución máxima de imagen (lado largo)</label>
            <select id="${idPrefix}-maxdim" class="form-input">
              <option value="900" ${s.imageMaxDim === 900 ? 'selected' : ''}>900 px (Ultra ligero)</option>
              <option value="1080" ${s.imageMaxDim === 1080 ? 'selected' : ''}>1080 px (Estándar web)</option>
              <option value="1600" ${s.imageMaxDim === 1600 ? 'selected' : ''}>1600 px (Alta definición)</option>
              <option value="2000" ${s.imageMaxDim === 2000 ? 'selected' : ''}>2000 px (Estudio / Zoom nítido)</option>
              <option value="2400" ${s.imageMaxDim === 2400 ? 'selected' : ''}>2400 px (Ultra HD)</option>
              <option value="0" ${s.imageMaxDim === 0 ? 'selected' : ''}>Original (sin redimensionar)</option>
            </select>
          </div>
        </div>

        <div>
          <label class="form-label">Calidad de compresión de Video (Bitrate)</label>
          <select id="${idPrefix}-video-bitrate" class="form-input">
            <option value="1100000" ${s.videoBitrate === 1100000 ? 'selected' : ''}>1.1 Mbps — Ligero (~3 MB / 25s)</option>
            <option value="1400000" ${s.videoBitrate === 1400000 ? 'selected' : ''}>1.4 Mbps — Equilibrado (Recomendado)</option>
            <option value="2500000" ${s.videoBitrate === 2500000 ? 'selected' : ''}>2.5 Mbps — Alta calidad</option>
          </select>
        </div>
      </div>
    `;
  }

  function bindSettingsFormEvents(container, projectKey, idPrefix = 'kfc-comp') {
    const bypassEl = container.querySelector(`#${idPrefix}-bypass`);
    const imgControls = container.querySelector(`#${idPrefix}-img-controls`);
    const qualityEl = container.querySelector(`#${idPrefix}-quality`);
    const qualityVal = container.querySelector(`#${idPrefix}-quality-val`);

    if (bypassEl && imgControls) {
      bypassEl.addEventListener('change', () => {
        imgControls.style.opacity = bypassEl.checked ? '0.45' : '1';
        imgControls.style.pointerEvents = bypassEl.checked ? 'none' : 'auto';
      });
    }

    if (qualityEl && qualityVal) {
      qualityEl.addEventListener('input', () => {
        qualityVal.textContent = `${qualityEl.value}%`;
      });
    }
  }

  function readSettingsFromContainer(container, idPrefix = 'kfc-comp') {
    const bypassEl = container.querySelector(`#${idPrefix}-bypass`);
    const qualityEl = container.querySelector(`#${idPrefix}-quality`);
    const maxDimEl = container.querySelector(`#${idPrefix}-maxdim`);
    const vidEl = container.querySelector(`#${idPrefix}-video-bitrate`);

    return {
      imageBypass: Boolean(bypassEl && bypassEl.checked),
      imageQuality: qualityEl ? Number(qualityEl.value) / 100 : 0.9,
      imageMaxDim: maxDimEl ? Number(maxDimEl.value) : 2000,
      videoBitrate: vidEl ? Number(vidEl.value) : 1400000,
    };
  }

  function openSettingsModal(projectKey, projectLabel, onSaved) {
    let modal = document.getElementById('kfc-compression-settings-modal');
    if (!modal) {
      modal = document.createElement('div');
      modal.id = 'kfc-compression-settings-modal';
      modal.className = 'modal-backdrop hidden';
      modal.setAttribute('role', 'dialog');
      modal.setAttribute('aria-modal', 'true');
      modal.style.cssText = 'position:fixed; inset:0; z-index:9998; background:rgba(2,6,23,0.78); backdrop-filter:blur(6px); display:flex; align-items:center; justify-content:center; padding:1rem;';
      modal.innerHTML = `
        <div class="modal-window" style="max-width:520px; width:100%; background:#111827; border:1px solid rgba(255,255,255,0.12); border-radius:16px; overflow:hidden; color:#f8fafc;">
          <div class="modal-header" style="display:flex; justify-content:space-between; align-items:center; padding:1rem 1.25rem; border-bottom:1px solid rgba(255,255,255,0.08);">
            <h3 id="kfc-comp-modal-title" class="modal-title" style="margin:0; font-size:1.05rem;">⚙️ Ajustes de Compresión</h3>
            <button id="kfc-comp-modal-close" type="button" class="modal-close-btn" style="background:none; border:none; color:#94a3b8; font-size:1.2rem; cursor:pointer;">✕</button>
          </div>
          <div id="kfc-comp-modal-body" style="padding:1.2rem 1.25rem;"></div>
          <div style="display:flex; justify-content:space-between; align-items:center; gap:0.75rem; padding:0.9rem 1.25rem; border-top:1px solid rgba(255,255,255,0.08); background:rgba(255,255,255,0.02);">
            <button id="kfc-comp-modal-reset" type="button" class="btn btn-sm btn-outline">Restablecer</button>
            <button id="kfc-comp-modal-save" type="button" class="btn btn-sm btn-primary">Guardar Ajustes ✓</button>
          </div>
        </div>
      `;
      document.body.appendChild(modal);
    }

    const titleEl = modal.querySelector('#kfc-comp-modal-title');
    const bodyEl = modal.querySelector('#kfc-comp-modal-body');
    const closeBtn = modal.querySelector('#kfc-comp-modal-close');
    const resetBtn = modal.querySelector('#kfc-comp-modal-reset');
    const saveBtn = modal.querySelector('#kfc-comp-modal-save');

    if (titleEl) titleEl.textContent = `⚙️ Ajustes de Compresión — ${projectLabel || projectKey}`;
    bodyEl.innerHTML = renderSettingsFormHTML(projectKey, 'kfc-comp-modal');
    bindSettingsFormEvents(bodyEl, projectKey, 'kfc-comp-modal');

    const close = () => {
      modal.classList.add('hidden');
      modal.style.display = 'none';
      document.body.style.overflow = '';
      document.documentElement.style.overflow = '';
    };

    closeBtn.onclick = close;
    modal.onclick = (e) => {
      if (e.target === modal) close();
    };

    resetBtn.onclick = () => {
      const defs = getDefaults(projectKey);
      saveSettings(projectKey, defs);
      bodyEl.innerHTML = renderSettingsFormHTML(projectKey, 'kfc-comp-modal');
      bindSettingsFormEvents(bodyEl, projectKey, 'kfc-comp-modal');
    };

    saveBtn.onclick = () => {
      const next = readSettingsFromContainer(bodyEl, 'kfc-comp-modal');
      const saved = saveSettings(projectKey, next);
      close();
      if (typeof onSaved === 'function') onSaved(saved);
    };

    modal.classList.remove('hidden');
    modal.style.display = 'flex';
    document.body.style.overflow = 'hidden';
    document.documentElement.style.overflow = 'hidden';
  }

  window.KFCCompression = {
    getSettings,
    saveSettings,
    getDefaults,
    renderSettingsFormHTML,
    bindSettingsFormEvents,
    readSettingsFromContainer,
    openSettingsModal,
  };
})();
