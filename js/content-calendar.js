// ==============================================================================
// KORI FILMS CONTROL — Instagram Content Calendar & Content Manager
// Motor de Gestión de Contenido de Redes Sociales para Restaurantes
// ==============================================================================

(function() {
  'use strict';

  const STORAGE_KEY = 'kfc_instagram_content';
  const DB_NAME = 'kfc_content_calendar_db';
  const DB_VERSION = 1;
  const STORE_NAME = 'media_blobs';

  let isUploadingMedia = false;
  let activeUploadFilesState = [];
  let mediaDBInstance = null;

  // Conexión segura y con timeout preventivo a IndexedDB
  function getMediaDB() {
    return new Promise((resolve) => {
      if (!window.indexedDB) return resolve(null);
      if (mediaDBInstance) return resolve(mediaDBInstance);

      const timer = setTimeout(() => {
        console.warn('Timeout abriendo IndexedDB');
        resolve(null);
      }, 1000);

      try {
        const req = window.indexedDB.open(DB_NAME, DB_VERSION);
        req.onupgradeneeded = (e) => {
          const db = e.target.result;
          if (!db.objectStoreNames.contains(STORE_NAME)) {
            db.createObjectStore(STORE_NAME, { keyPath: 'id' });
          }
        };
        req.onsuccess = (e) => {
          clearTimeout(timer);
          mediaDBInstance = e.target.result;
          resolve(mediaDBInstance);
        };
        req.onerror = () => {
          clearTimeout(timer);
          resolve(null);
        };
        req.onblocked = () => {
          clearTimeout(timer);
          resolve(null);
        };
      } catch (err) {
        clearTimeout(timer);
        resolve(null);
      }
    });
  }

  // Caché en memoria de URLs de objetos (Object URLs) para reproducción instantánea sin congelamiento
  const mediaBlobUrlCache = new Map();

  async function saveMediaBlob(id, fileOrBlob, metadata = {}) {
    try {
      const db = await getMediaDB();
      if (!db) return null;

      let buffer = null;
      let mimeType = metadata.tipo || (fileOrBlob && fileOrBlob.type ? fileOrBlob.type : 'video/mp4');

      // Extraer ArrayBuffer para compatibilidad infalible con WebKit/Safari y Chrome (evita DataCloneError)
      if (fileOrBlob instanceof Blob || fileOrBlob instanceof File) {
        try {
          buffer = await fileOrBlob.arrayBuffer();
        } catch (e) {
          console.warn('Advertencia convirtiendo archivo a ArrayBuffer:', e);
        }
      } else if (fileOrBlob instanceof ArrayBuffer) {
        buffer = fileOrBlob;
      }

      // Registrar de inmediato en la caché en memoria para disponibilidad inmediata
      if (fileOrBlob instanceof Blob && !mediaBlobUrlCache.has(id)) {
        try {
          const quickUrl = URL.createObjectURL(fileOrBlob);
          mediaBlobUrlCache.set(id, quickUrl);
        } catch (_) {}
      }

      return new Promise((resolve) => {
        // Tiempo holgado de 30s para videos pesados de alta definición
        const timer = setTimeout(() => resolve(null), 30000);
        try {
          const tx = db.transaction([STORE_NAME], 'readwrite');
          const store = tx.objectStore(STORE_NAME);
          const record = {
            id,
            buffer: buffer || null,
            blob: null, // Evitar guardar raw Blob para no romper la clonación estructurada en WebKit
            mimeType: mimeType,
            tipo: metadata.tipo || (mimeType.startsWith('video') ? 'video' : 'imagen'),
            poster: metadata.poster || '',
            name: (fileOrBlob && fileOrBlob.name) || metadata.name || 'archivo',
            size: (fileOrBlob && fileOrBlob.size) || (buffer ? buffer.byteLength : 0),
            fecha: Date.now()
          };
          const req = store.put(record);
          req.onsuccess = () => {
            clearTimeout(timer);
            resolve(record);
          };
          req.onerror = () => {
            clearTimeout(timer);
            resolve(null);
          };
        } catch (e) {
          clearTimeout(timer);
          resolve(null);
        }
      });
    } catch (_) {
      return null;
    }
  }

  async function getMediaBlob(id) {
    try {
      const db = await getMediaDB();
      if (!db) return null;
      return new Promise((resolve) => {
        const timer = setTimeout(() => resolve(null), 30000);
        try {
          const tx = db.transaction([STORE_NAME], 'readonly');
          const store = tx.objectStore(STORE_NAME);
          const req = store.get(id);
          req.onsuccess = () => {
            clearTimeout(timer);
            resolve(req.result || null);
          };
          req.onerror = () => {
            clearTimeout(timer);
            resolve(null);
          };
        } catch (err) {
          clearTimeout(timer);
          resolve(null);
        }
      });
    } catch (_) {
      return null;
    }
  }

  // Obtener URL de reproducción de video garantizada (desde caché en memoria o IndexedDB)
  async function getMediaObjectUrl(id) {
    if (!id) return null;
    if (mediaBlobUrlCache.has(id)) {
      return mediaBlobUrlCache.get(id);
    }
    const rec = await getMediaBlob(id);
    if (rec) {
      try {
        let blob = null;
        if (rec.buffer) {
          blob = new Blob([rec.buffer], { type: rec.mimeType || 'video/mp4' });
        } else if (rec.blob) {
          blob = rec.blob;
        }
        if (blob) {
          const url = URL.createObjectURL(blob);
          mediaBlobUrlCache.set(id, url);
          return url;
        }
      } catch (err) {
        console.warn('Error generando ObjectURL:', err);
      }
    }
    return null;
  }

  async function deleteMediaBlob(id) {
    try {
      if (mediaBlobUrlCache.has(id)) {
        try { URL.revokeObjectURL(mediaBlobUrlCache.get(id)); } catch (_) {}
        mediaBlobUrlCache.delete(id);
      }
      const db = await getMediaDB();
      if (!db) return;
      const tx = db.transaction([STORE_NAME], 'readwrite');
      tx.objectStore(STORE_NAME).delete(id);
    } catch (_) {}
  }

  // Estado interno del Calendario
  const calendarState = {
    currentLocalId: 'tencha',
    currentLocalName: 'Tencha Matchería',
    currentLocalHandle: 'tencha.matcheria',
    currentDate: new Date(), // Mes y año en visualización
    hasExplicitlyNavigatedMonth: false,
    activeFilter: 'todos',
    selectedPostId: null,
    userRole: 'admin_local', // 'superadmin' | 'admin_local'
    userEmail: '',
    carouselSlideIndex: 0,
    isReelMuted: true
  };

  // Inicialización de posts semilla de demostración para Tencha si no existen
  function getSeedPosts() {
    const today = new Date();
    const y = today.getFullYear();
    const m = today.getMonth();

    const fmtDate = (d) => {
      const pad = (n) => String(n).padStart(2, '0');
      return `${y}-${pad(m + 1)}-${pad(d)}`;
    };

    return [
      {
        id: 'post_seed_1',
        localId: 'tencha',
        tipo: 'reel',
        fecha: fmtDate(Math.min(today.getDate() + 2, 28)),
        hora: '18:30',
        estado: 'pendiente',
        titulo: 'Reel: Preparación Ceremonial Uji',
        copy: 'El ritual del matcha no se apura, se vive 🍵✨\n\nNuestras maestras baten cada cuenco con chasen de bambú a 80°C exactos para despertar los aminoácidos y el dulzor natural de las hojas de Uji, Kioto.\n\n¿Prefieres disfrutarlo caliente o con hielo? Te leemos en comentarios 👇',
        hashtags: '#TenchaMatcheria #MatchaCeremonial #KyotoMatcha #SantiagoCafes #MatchaLovers #ReelsChile',
        archivos: [
          {
            url: 'https://tenchamatcheria.com/productos/02-creaciones-de-matcha/01-yuzu-coco/animacion.mp4',
            tipo: 'video',
            thumb: 'https://tenchamatcheria.com/productos/02-creaciones-de-matcha/01-yuzu-coco/foto.webp'
          }
        ],
        notas: 'Video vertical 9:16 con audio original relajante tipo ASMR. Objetivo: destacar autenticidad y técnica tradicional japonesa.',
        creadoPor: 'admin@korifilms.cl',
        creadoFecha: Date.now() - 86400000,
        aprobadoPor: null,
        aprobadoFecha: null,
        likesSimulados: 342
      },
      {
        id: 'post_seed_2',
        localId: 'tencha',
        tipo: 'carrusel',
        fecha: fmtDate(Math.min(today.getDate() + 4, 28)),
        hora: '19:00',
        estado: 'aprobado',
        titulo: 'Carrusel: Trilogía Dulce de Temporada',
        copy: 'Desliza para descubrir nuestra trilogía de repostería artesanal diseñada para maridar con tu bebida favorita 🥐🍵\n\n1️⃣ Roll Croissant Matcha con glaseado sedoso\n2️⃣ Pan de Queso horneado en el día\n3️⃣ Moka de especialidad con chocolate al 70%\n\n¿Con cuál empezarías tu tarde en Tencha? Guarda este post para tu próxima visita 🤍',
        hashtags: '#Tencha #PasteleriaArtesanal #MatchaBar #CafeteriasSantiago #Providencia #BakeryChile',
        archivos: [
          {
            url: 'https://tenchamatcheria.com/productos/02-creaciones-de-matcha/03-ube-matcha-latte/foto.webp',
            tipo: 'imagen'
          },
          {
            url: 'https://tenchamatcheria.com/productos/05-sandos/04-pan-de-queso/foto.webp',
            tipo: 'imagen'
          },
          {
            url: 'https://tenchamatcheria.com/productos/03-cafe-de-especialidad/05-moka/foto.webp',
            tipo: 'imagen'
          }
        ],
        notas: 'Carrusel de 3 fotos en formato 4:5 de alta definición. Aprobado por el local para publicación en horario de mayor concurrencia.',
        creadoPor: 'admin@korifilms.cl',
        creadoFecha: Date.now() - 172800000,
        aprobadoPor: 'contacto@tenchamatcheria.com',
        aprobadoFecha: Date.now() - 3600000,
        likesSimulados: 518
      },
      {
        id: 'post_seed_3',
        localId: 'tencha',
        tipo: 'post',
        fecha: fmtDate(Math.min(today.getDate() + 7, 28)),
        hora: '12:00',
        estado: 'pendiente',
        titulo: 'Post: Almuerzo Sando Pulled Pork',
        copy: 'En Tencha también hay cocina salada para tus mediodías 🥪🔥\n\nNuestro Sando de Pulled Pork cocinado a fuego lento por 12 horas, repollo morado encurtido y salsa japonesa en pan brioche de masa madre tostado a la plancha.\n\nDisponible de martes a domingo de 12:30 a 16:00 hrs.',
        hashtags: '#SandoJapones #PulledPork #AlmuerzoSantiago #ProvidenciaGourmet #TenchaMatcheria',
        archivos: [
          {
            url: 'https://tenchamatcheria.com/productos/05-sandos/02-pulled-pork/foto.webp',
            tipo: 'imagen'
          }
        ],
        notas: 'Post único de foto vertical. Busca equilibrar la percepción de la cafetería para atraer público en horario de almuerzo.',
        creadoPor: 'admin@korifilms.cl',
        creadoFecha: Date.now() - 43200000,
        aprobadoPor: null,
        aprobadoFecha: null,
        likesSimulados: 215
      },
      {
        id: 'post_seed_4',
        localId: 'tencha',
        tipo: 'post',
        fecha: fmtDate(Math.max(today.getDate() - 2, 1)),
        hora: '17:30',
        estado: 'publicado',
        titulo: 'Post: Cold Brew con Infusión de Matcha',
        copy: 'Dos mundos en un solo vaso: café de especialidad de Colombia y matcha ceremonial japonés 🌿☕\n\nLigero, refrescante y con un doble boost de energía limpia sin caídas bruscas. Ideal para las tardes calurosas de Santiago.',
        hashtags: '#ColdBrew #MatchaColdBrew #SpecialtyCoffee #TenchaMatcheria #SantiagoCafes',
        archivos: [
          {
            url: 'https://tenchamatcheria.com/productos/03-cafe-de-especialidad/06-cold-brew/foto.webp',
            tipo: 'imagen'
          }
        ],
        notas: 'Publicado el miércoles pasado con excelente recepción y guardados.',
        creadoPor: 'admin@korifilms.cl',
        creadoFecha: Date.now() - 345600000,
        aprobadoPor: 'contacto@tenchamatcheria.com',
        aprobadoFecha: Date.now() - 259200000,
        likesSimulados: 689
      }
    ];
  }

  // Purga de publicaciones publicadas con más de 3 meses (90 días) de antigüedad
  function purgeOldPublishedPosts(postsList) {
    if (!Array.isArray(postsList)) return [];
    const ninetyDaysMs = 90 * 24 * 60 * 60 * 1000;
    const now = Date.now();
    let changed = false;

    const filtered = postsList.filter(p => {
      if (p.estado === 'publicado') {
        const postTimestamp = p.fecha ? new Date(p.fecha).getTime() : (p.creadoFecha || now);
        if (!isNaN(postTimestamp) && (now - postTimestamp) > ninetyDaysMs) {
          changed = true;
          return false; // Eliminar post publicado tras 3 meses
        }
      }
      return true;
    });

    if (changed) {
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(filtered));
      } catch (_) {}
    }
    return filtered;
  }

  // Registro persistente de publicaciones eliminadas explícitamente para evitar resurrecciones
  function getDeletedPostIds() {
    try {
      const stored = localStorage.getItem('kfc_deleted_post_ids');
      return stored ? JSON.parse(stored) : [];
    } catch (_) {
      return [];
    }
  }

  function markPostAsDeleted(postId) {
    if (!postId) return;
    try {
      const list = getDeletedPostIds();
      if (!list.includes(postId)) {
        list.push(postId);
        localStorage.setItem('kfc_deleted_post_ids', JSON.stringify(list));
      }
    } catch (_) {}
  }

  function purgeSeedPosts(posts) {
    if (!Array.isArray(posts)) return [];
    // Si ya existen publicaciones reales creadas por el usuario, eliminar definitivamente los seed posts
    const hasRealPosts = posts.some(p => p && p.id && !p.id.startsWith('post_seed_'));
    if (hasRealPosts) {
      ['post_seed_1', 'post_seed_2', 'post_seed_3', 'post_seed_4'].forEach(markPostAsDeleted);
      return posts.filter(p => p && p.id && !p.id.startsWith('post_seed_'));
    }
    return posts;
  }

  // Operaciones de lectura y escritura en almacenamiento local
  function getAllPosts() {
    let posts = null;
    try {
      const stored = localStorage.getItem(STORAGE_KEY);
      if (stored) {
        posts = JSON.parse(stored);
      }
    } catch (_) {}

    const deletedIds = new Set(getDeletedPostIds());

    if (!posts || !Array.isArray(posts) || posts.length === 0) {
      if (deletedIds.has('post_seed_1')) {
        posts = [];
      } else {
        posts = getSeedPosts();
      }
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(posts));
      } catch (_) {}
    }

    // Filtrar posts eliminados y purgar semillas
    posts = posts.filter(p => p && p.id && !deletedIds.has(p.id));
    posts = purgeSeedPosts(posts);

    // Depurar cualquier fragmento inválido de base64 que se haya guardado previamente
    posts = posts.map(p => {
      if (p.archivos) {
        p.archivos = cleanInvalidMediaItems(p.archivos);
      }
      return p;
    });

    return purgeOldPublishedPosts(posts);
  }

  function getLocalPosts(localId = calendarState.currentLocalId) {
    const all = getAllPosts();
    return all.filter(p => p.localId === localId);
  }

  // Generador de póster elegante instantáneo para videos (Canvas ligero en DataURL)
  function createVideoPosterFallback(filename = 'Video') {
    try {
      const canvas = document.createElement('canvas');
      canvas.width = 640;
      canvas.height = 800;
      const ctx = canvas.getContext('2d');

      const grad = ctx.createLinearGradient(0, 0, 0, 800);
      grad.addColorStop(0, '#1e1b4b');
      grad.addColorStop(0.5, '#0f172a');
      grad.addColorStop(1, '#020617');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, 640, 800);

      ctx.beginPath();
      ctx.arc(320, 360, 55, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(99, 102, 241, 0.45)';
      ctx.fill();
      ctx.lineWidth = 3;
      ctx.strokeStyle = '#818cf8';
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(310, 335);
      ctx.lineTo(345, 360);
      ctx.lineTo(310, 385);
      ctx.closePath();
      ctx.fillStyle = '#ffffff';
      ctx.fill();

      ctx.fillStyle = '#f8fafc';
      ctx.font = 'bold 24px system-ui, -apple-system, sans-serif';
      ctx.textAlign = 'center';
      const cleanName = filename.length > 24 ? filename.substring(0, 21) + '...' : filename;
      ctx.fillText(cleanName, 320, 460);

      ctx.fillStyle = '#94a3b8';
      ctx.font = '16px system-ui, -apple-system, sans-serif';
      ctx.fillText('Video Reel (Instagram)', 320, 495);

      return canvas.toDataURL('image/webp', 0.8);
    } catch (_) {
      return '../assets/kori-mark.png';
    }
  }

  const DRAFT_KEY = 'kfc_post_editor_draft';
  const DAY_MARKERS_STORAGE_KEY = 'kfc_calendar_day_markers';

  // Limpiar posibles fragmentos corruptos de Base64 que generaban ítems 'Thumb' rotos
  function cleanInvalidMediaItems(items) {
    if (!Array.isArray(items)) return [];
    return items.filter(item => {
      if (!item) return false;
      const url = item.url || '';
      const thumb = item.thumb || '';
      if (url === 'data:image/webp;base64' || thumb === 'data:image/webp;base64') return false;
      if (url.startsWith('UklGR') || thumb.startsWith('UklGR')) return false;

      const isValidSrc = (s) => {
        if (!s || typeof s !== 'string') return false;
        const trimmed = s.trim();
        if (trimmed === 'data:image/webp;base64') return false;
        if (trimmed.startsWith('http://') || trimmed.startsWith('https://') || trimmed.startsWith('blob:') || trimmed.startsWith('../') || trimmed.startsWith('/')) {
          return true;
        }
        if (trimmed.startsWith('data:image/') || trimmed.startsWith('data:video/')) {
          return trimmed.length > 50;
        }
        return false;
      };

      if (!isValidSrc(url) && !isValidSrc(thumb)) return false;
      return true;
    });
  }

  // Sanitizador seguro para strings HTML
  function escapeHtml(str) {
    if (!str) return '';
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  // ==============================================================================
  // SINCRONIZACIÓN EN LA NUBE Y ALMACENAMIENTO (SUPABASE STORAGE + POSTGRES)
  // ==============================================================================
  const SYNC_PREFIX_POSTS = '__kfc_cal_sync_posts:';
  const SYNC_PREFIX_MARKERS = '__kfc_cal_sync_markers:';
  const SYNC_CHUNK_PREFIX = '__kfc_ck:';
  const CLOUD_API_URL = 'https://bkubdcfhgivgmckblsyt.supabase.co';
  const CLOUD_API_KEY = atob('c2JfcHVibGlzaGFibGVfNVNGNUo4eV9yMUtXSlRVMWFUXzQzd19WRUtoZGlxUw==');

  let isSyncing = false;

  function getSupabaseClient() {
    try {
      const sdk = window.supabase || window._dbSdk;
      if (!sdk || !sdk.createClient) return null;
      return sdk.createClient(CLOUD_API_URL, CLOUD_API_KEY);
    } catch (_) {
      return null;
    }
  }

  function dataURLToBlob(dataurl) {
    try {
      if (!dataurl || typeof dataurl !== 'string') return null;
      const parts = dataurl.split(',');
      if (parts.length < 2) return null;
      const mimeMatch = parts[0].match(/:(.*?);/);
      const mime = mimeMatch ? mimeMatch[1] : 'image/webp';
      const bstr = atob(parts[1]);
      let n = bstr.length;
      const u8arr = new Uint8Array(n);
      while (n--) {
        u8arr[n] = bstr.charCodeAt(n);
      }
      return new Blob([u8arr], { type: mime });
    } catch (_) {
      return null;
    }
  }

  async function uploadMediaFileToCloud(fileOrBlob, localId, postId, fileName, contentType) {
    const client = getSupabaseClient();
    if (!client || !client.storage) {
      throw new Error('Supabase Storage client no disponible');
    }

    const cleanName = (fileName || 'archivo').replace(/[^a-zA-Z0-9._-]/g, '_');
    const uniqueSuffix = Date.now() + '_' + Math.random().toString(36).substring(2, 6);
    const storagePath = `calendario/${localId || 'tencha'}/${postId || 'general'}/${uniqueSuffix}_${cleanName}`;

    const { data, error } = await client.storage
      .from('media')
      .upload(storagePath, fileOrBlob, {
        contentType: contentType || fileOrBlob.type || 'application/octet-stream',
        cacheControl: '3600',
        upsert: true
      });

    if (error) {
      console.error('Error subiendo archivo a Supabase Storage:', error);
      throw error;
    }

    const publicUrl = `${CLOUD_API_URL}/storage/v1/object/public/media/${storagePath}`;
    return publicUrl;
  }

  function compressImageToWebQualityBlob(file, maxDimension = 1080, quality = 0.82) {
    const cfg = window.KFCCompression?.getSettings(calendarState.currentLocalId || 'tencha');
    if (cfg) {
      if (cfg.imageBypass) {
        return Promise.resolve({ blob: file, type: file.type || 'image/jpeg' });
      }
      maxDimension = cfg.imageMaxDim > 0 ? cfg.imageMaxDim : 99999;
      quality = cfg.imageQuality || quality;
    }
    return new Promise((resolve) => {
      const img = new Image();
      const objUrl = URL.createObjectURL(file);
      img.onload = () => {
        URL.revokeObjectURL(objUrl);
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
        ctx.drawImage(img, 0, 0, width, height);

        canvas.toBlob((blob) => {
          if (blob && blob.size > 0) {
            resolve({ blob, type: 'image/webp' });
          } else {
            canvas.toBlob((jpgBlob) => {
              resolve({ blob: jpgBlob || file, type: 'image/jpeg' });
            }, 'image/jpeg', 0.85);
          }
        }, 'image/webp', quality);
      };
      img.onerror = () => {
        URL.revokeObjectURL(objUrl);
        resolve({ blob: file, type: file.type || 'image/jpeg' });
      };
      img.src = objUrl;
    });
  }

  function patchPostMediaSafely(postId, archIndex, archId, patchFields) {
    try {
      const freshAll = getAllPosts();
      const targetPost = freshAll.find(p => p && p.id === postId);
      if (!targetPost || !Array.isArray(targetPost.archivos)) return false;
      const targetArch = archId
        ? targetPost.archivos.find(a => a && a.id === archId)
        : targetPost.archivos[archIndex];
      if (!targetArch) return false;
      Object.assign(targetArch, patchFields);
      targetPost.modificadoFecha = Date.now();
      localStorage.setItem(STORAGE_KEY, JSON.stringify(freshAll.map(sanitizePostForLocalStorage)));
      return true;
    } catch (_) {
      return false;
    }
  }

  let autoMigrateRunning = false;
  async function autoMigrateLocalMediaToCloud() {
    if (autoMigrateRunning) return;
    autoMigrateRunning = true;
    try {
      const snapshot = getAllPosts();
      let modifiedAny = false;
      const targetLocal = calendarState.currentLocalId || 'tencha';
      for (let p = 0; p < snapshot.length; p++) {
        const post = snapshot[p];
        if (!post.archivos || !Array.isArray(post.archivos)) continue;
        for (let a = 0; a < post.archivos.length; a++) {
          const arch = post.archivos[a];

          // FOTOS
          if (arch.tipo !== 'video') {
            if (arch.thumb && arch.thumb.startsWith('data:image/')) {
              try {
                const b = dataURLToBlob(arch.thumb);
                if (b) {
                  const cloudImg = await uploadMediaFileToCloud(b, post.localId || targetLocal, post.id, 'foto.webp', 'image/webp');
                  if (patchPostMediaSafely(post.id, a, arch.id, { thumb: cloudImg, url: cloudImg })) {
                    modifiedAny = true;
                  }
                }
              } catch (eThumb) {
                console.warn('Migración de miniatura local omitida:', eThumb);
              }
            }
          }

          // VIDEOS (Reels)
          if (arch.tipo === 'video') {
            if (arch.thumb && arch.thumb.startsWith('data:image/')) {
              try {
                const b = dataURLToBlob(arch.thumb);
                if (b) {
                  const cloudPoster = await uploadMediaFileToCloud(b, post.localId || targetLocal, post.id, 'video_poster.webp', 'image/webp');
                  if (patchPostMediaSafely(post.id, a, arch.id, { thumb: cloudPoster })) {
                    modifiedAny = true;
                  }
                }
              } catch (_) {}
            }

            const isRealVideoUrl = arch.url && (
              arch.url.endsWith('.mp4') || 
              arch.url.endsWith('.mov') || 
              arch.url.endsWith('.webm') || 
              arch.url.includes('/animacion') ||
              /\.(mp4|mov|webm)(\?|#|$)/i.test(arch.url)
            );

            if (!isRealVideoUrl) {
              try {
                const storedBlob = await getMediaBlob(arch.id);
                if (storedBlob && (storedBlob.blob || storedBlob.buffer)) {
                  const fileBlob = storedBlob.blob || new Blob([storedBlob.buffer], { type: storedBlob.mimeType || 'video/mp4' });
                  let vidName = arch.name || 'video.mp4';
                  if (!/\.(mp4|mov|webm)$/i.test(vidName)) vidName += '.mp4';
                  const cloudVid = await uploadMediaFileToCloud(fileBlob, post.localId || targetLocal, post.id, vidName, fileBlob.type || 'video/mp4');
                  if (patchPostMediaSafely(post.id, a, arch.id, { url: cloudVid })) {
                    modifiedAny = true;
                  }
                } else if (arch.url && (arch.url.endsWith('.webp') || arch.url.endsWith('.jpg'))) {
                  if (patchPostMediaSafely(post.id, a, arch.id, { url: '' })) {
                    modifiedAny = true;
                  }
                }
              } catch (eVid) {
                console.warn('Migración de video IndexedDB omitida:', eVid);
              }
            }
          }
        }
      }
      if (modifiedAny) {
        await syncCalendarCloud('push', true);
        renderCalendar();
      }
    } catch (_) {
    } finally {
      autoMigrateRunning = false;
    }
  }

  function updateSyncButtonUI(syncing) {
    const btn = document.getElementById('btn-sync-cloud');
    const icon = document.getElementById('sync-icon');
    if (!btn || !icon) return;

    if (syncing) {
      btn.classList.add('syncing');
      icon.textContent = '⏳';
      const textSpan = btn.querySelector('.btn-text');
      if (textSpan) textSpan.textContent = 'Sincronizando...';
    } else {
      btn.classList.remove('syncing');
      icon.textContent = '☁️';
      const textSpan = btn.querySelector('.btn-text');
      if (textSpan) textSpan.textContent = 'Sincronizar';
    }
  }

  function mergeMarkers(localMarkers, cloudMarkers) {
    const result = {};
    const allLocals = new Set([
      ...Object.keys(localMarkers || {}),
      ...Object.keys(cloudMarkers || {})
    ]);
    allLocals.forEach(loc => {
      result[loc] = {
        ...(localMarkers && localMarkers[loc] ? localMarkers[loc] : {}),
        ...(cloudMarkers && cloudMarkers[loc] ? cloudMarkers[loc] : {})
      };
    });
    return result;
  }

  function mergePosts(localPosts, cloudPosts) {
    const deletedIds = new Set(getDeletedPostIds());
    const validCloud = (cloudPosts || []).filter(p => p && p.id && !deletedIds.has(p.id) && !p.id.startsWith('post_seed_'));
    const validLocal = (localPosts || []).filter(p => p && p.id && !deletedIds.has(p.id) && !p.id.startsWith('post_seed_'));

    if (validCloud.length === 0) return validLocal;
    if (validLocal.length === 0) return validCloud;

    const getEffectiveTime = (p) => Math.max(
      Number(p.modificadoFecha || 0),
      Number(p.aprobadoFecha || 0),
      Number(p.creadoFecha || 0)
    );

    const postMap = new Map();
    // Añadir locales primero
    validLocal.forEach(p => {
      if (p && p.id) postMap.set(p.id, p);
    });
    // Fusionar inteligentemente con datos de la nube
    validCloud.forEach(cp => {
      if (!cp || !cp.id) return;
      if (!postMap.has(cp.id)) {
        postMap.set(cp.id, cp);
      } else {
        const local = postMap.get(cp.id);
        const localTime = getEffectiveTime(local);
        const cloudTime = getEffectiveTime(cp);

        // Si la nube es igual o más reciente, prevalece la nube para evitar pisar cambios de otros usuarios
        if (cloudTime >= localTime) {
          postMap.set(cp.id, { ...local, ...cp });
        } else {
          const merged = { ...cp, ...local };
          if (!merged.notas && cp.notas) merged.notas = cp.notas;
          // Si la nube tiene URLs de video reales .mp4 de Supabase Storage, conservarlas
          if (cp.archivos && Array.isArray(cp.archivos) && local.archivos && Array.isArray(local.archivos)) {
            merged.archivos = local.archivos.map((la, idx) => {
              const ca = cp.archivos[idx];
              if (ca && ca.url && (ca.url.endsWith('.mp4') || ca.url.endsWith('.mov')) && (!la.url || !la.url.endsWith('.mp4'))) {
                return { ...la, url: ca.url, thumb: ca.thumb || la.thumb };
              }
              return la;
            });
          }
          postMap.set(cp.id, merged);
        }
      }
    });
    return Array.from(postMap.values());
  }

  async function pushCalendarToCloud() {
    const allPosts = getAllPosts();
    const sanitizedPosts = allPosts.map(sanitizePostForLocalStorage);
    const allMarkers = getAllDayMarkers();

    // 1. Enviar posts a la nube mediante fragmentos seguros (<2000 chars por fila para respetar Postgres B-Tree)
    const postsPayload = {
      timestamp: Date.now(),
      deletedIds: getDeletedPostIds(),
      posts: sanitizedPosts
    };
    const jsonStr = JSON.stringify(postsPayload);
    const CHUNK_SIZE = 2000;
    const totalChunks = Math.ceil(jsonStr.length / CHUNK_SIZE);
    const batchId = Date.now();

    try {
      for (let i = 0; i < totalChunks; i++) {
        const slice = jsonStr.substring(i * CHUNK_SIZE, (i + 1) * CHUNK_SIZE);
        const chunkVisitorId = `${SYNC_CHUNK_PREFIX}${batchId}:${i}:${totalChunks}:${slice}`;
        await fetch(`${CLOUD_API_URL}/rest/v1/visitas`, {
          method: 'POST',
          headers: {
            'apikey': CLOUD_API_KEY,
            'Authorization': `Bearer ${CLOUD_API_KEY}`,
            'Content-Type': 'application/json',
            'Prefer': 'return=minimal'
          },
          body: JSON.stringify({
            visitor_id: chunkVisitorId,
            es_recurrente: false
          })
        });
      }

      // Si el JSON total mide menos de 3500 bytes, también guardar en formato clásico para compatibilidad
      if (jsonStr.length < 3500) {
        fetch(`${CLOUD_API_URL}/rest/v1/visitas`, {
          method: 'POST',
          headers: {
            'apikey': CLOUD_API_KEY,
            'Authorization': `Bearer ${CLOUD_API_KEY}`,
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({
            visitor_id: SYNC_PREFIX_POSTS + jsonStr,
            es_recurrente: false
          })
        }).catch(() => {});
      }

      // Limpiar fragmentos antiguos (mantener solo los más recientes)
      fetch(`${CLOUD_API_URL}/rest/v1/visitas?visitor_id=like.${SYNC_CHUNK_PREFIX}*&order=id.desc&limit=100`, {
        headers: { 'apikey': CLOUD_API_KEY, 'Authorization': `Bearer ${CLOUD_API_KEY}` }
      }).then(r => r.json()).then(rows => {
        if (Array.isArray(rows) && rows.length > 30) {
          const toDelete = rows.slice(30).map(r => r.id);
          if (toDelete.length > 0) {
            fetch(`${CLOUD_API_URL}/rest/v1/visitas?id=in.(${toDelete.join(',')})`, {
              method: 'DELETE',
              headers: { 'apikey': CLOUD_API_KEY, 'Authorization': `Bearer ${CLOUD_API_KEY}` }
            }).catch(() => {});
          }
        }
      }).catch(() => {});
    } catch (e1) {
      console.warn('Advertencia subiendo posts a la nube:', e1);
    }

    // 2. Enviar markers a la nube
    const markersPayload = {
      timestamp: Date.now(),
      markers: allMarkers
    };
    try {
      const resM = await fetch(`${CLOUD_API_URL}/rest/v1/visitas`, {
        method: 'POST',
        headers: {
          'apikey': CLOUD_API_KEY,
          'Authorization': `Bearer ${CLOUD_API_KEY}`,
          'Content-Type': 'application/json',
          'Prefer': 'return=representation'
        },
        body: JSON.stringify({
          visitor_id: SYNC_PREFIX_MARKERS + JSON.stringify(markersPayload),
          es_recurrente: false
        })
      });
      if (resM.ok) {
        const dataM = await resM.json();
        if (dataM && dataM[0] && dataM[0].id) {
          fetch(`${CLOUD_API_URL}/rest/v1/visitas?visitor_id=like.${SYNC_PREFIX_MARKERS}*&id=lt.${dataM[0].id}`, {
            method: 'DELETE',
            headers: {
              'apikey': CLOUD_API_KEY,
              'Authorization': `Bearer ${CLOUD_API_KEY}`
            }
          }).catch(() => {});
        }
      }
    } catch (e2) {
      console.warn('Advertencia subiendo markers a la nube:', e2);
    }
  }

  async function pullCalendarFromCloud() {
    let changed = false;

    // 1. Obtener posts más recientes de la nube (vía fragmentos o legado)
    try {
      let cloudPosts = null;

      // A) Intentar leer fragmentos seguros más recientes
      const resChunks = await fetch(`${CLOUD_API_URL}/rest/v1/visitas?visitor_id=like.${SYNC_CHUNK_PREFIX}*&order=id.desc&limit=100`, {
        headers: {
          'apikey': CLOUD_API_KEY,
          'Authorization': `Bearer ${CLOUD_API_KEY}`
        }
      });

      if (resChunks.ok) {
        const rows = await resChunks.json();
        if (Array.isArray(rows) && rows.length > 0) {
          const chunksByBatch = {};
          for (let i = 0; i < rows.length; i++) {
            const r = rows[i];
            const match = r.visitor_id.match(/^__kfc_ck:(\d+):(\d+):(\d+):([\s\S]*)$/);
            if (match) {
              const bId = match[1];
              const idx = match[2];
              const total = match[3];
              const slice = match[4];
              if (!chunksByBatch[bId]) {
                chunksByBatch[bId] = { total: parseInt(total, 10), parts: {} };
              }
              chunksByBatch[bId].parts[parseInt(idx, 10)] = slice;
            }
          }

          const sortedBatches = Object.keys(chunksByBatch).sort((a, b) => Number(b) - Number(a));
          for (let b = 0; b < sortedBatches.length; b++) {
            const batch = chunksByBatch[sortedBatches[b]];
            let complete = true;
            let fullJson = '';
            for (let k = 0; k < batch.total; k++) {
              if (typeof batch.parts[k] === 'undefined') {
                complete = false;
                break;
              }
              fullJson += batch.parts[k];
            }
            if (complete) {
              try {
                const parsed = JSON.parse(fullJson);
                if (parsed && Array.isArray(parsed.deletedIds)) {
                  parsed.deletedIds.forEach(markPostAsDeleted);
                }
                if (parsed && Array.isArray(parsed.posts) && parsed.posts.length > 0) {
                  cloudPosts = parsed.posts;
                  break;
                }
              } catch (_) {}
            }
          }
        }
      }

      // B) Si no se encontraron fragmentos, consultar formato legado
      if (!cloudPosts) {
        const resP = await fetch(`${CLOUD_API_URL}/rest/v1/visitas?visitor_id=like.${SYNC_PREFIX_POSTS}*&order=id.desc&limit=1`, {
          headers: {
            'apikey': CLOUD_API_KEY,
            'Authorization': `Bearer ${CLOUD_API_KEY}`
          }
        });
        if (resP.ok) {
          const dataP = await resP.json();
          if (dataP && dataP[0] && dataP[0].visitor_id) {
            const raw = dataP[0].visitor_id.substring(SYNC_PREFIX_POSTS.length);
            const parsed = JSON.parse(raw);
            if (parsed && Array.isArray(parsed.posts) && parsed.posts.length > 0) {
              cloudPosts = parsed.posts;
            }
          }
        }
      }

      // Fusionar si obtuvimos posts de la nube (solo marcar changed si realmente cambió el contenido)
      if (cloudPosts && Array.isArray(cloudPosts) && cloudPosts.length > 0) {
        const prevRaw = localStorage.getItem(STORAGE_KEY) || '';
        const localPosts = getAllPosts();
        const merged = mergePosts(localPosts, cloudPosts);
        const nextRaw = JSON.stringify(merged);
        if (nextRaw !== prevRaw) {
          localStorage.setItem(STORAGE_KEY, nextRaw);
          changed = true;
        }
      }
    } catch (errP) {
      console.warn('Advertencia descargando posts de la nube:', errP);
    }

    // 2. Obtener markers de la nube
    try {
      const resM = await fetch(`${CLOUD_API_URL}/rest/v1/visitas?visitor_id=like.${SYNC_PREFIX_MARKERS}*&order=id.desc&limit=1`, {
        headers: {
          'apikey': CLOUD_API_KEY,
          'Authorization': `Bearer ${CLOUD_API_KEY}`
        }
      });
      if (resM.ok) {
        const dataM = await resM.json();
        if (dataM && dataM[0] && dataM[0].visitor_id) {
          const rawM = dataM[0].visitor_id.substring(SYNC_PREFIX_MARKERS.length);
          const parsedM = JSON.parse(rawM);
          if (parsedM && parsedM.markers && typeof parsedM.markers === 'object') {
            const prevMRaw = localStorage.getItem(DAY_MARKERS_STORAGE_KEY) || '';
            const localMarkers = getAllDayMarkers();
            const mergedM = mergeMarkers(localMarkers, parsedM.markers);
            const nextMRaw = JSON.stringify(mergedM);
            if (nextMRaw !== prevMRaw) {
              localStorage.setItem(DAY_MARKERS_STORAGE_KEY, nextMRaw);
              changed = true;
            }
          }
        }
      }
    } catch (errM) {
      console.warn('Advertencia descargando markers de la nube:', errM);
    }

    return changed;
  }

  let pendingSync = null;

  async function syncCalendarCloud(direction = 'both', silent = false) {
    if (isSyncing) {
      // Encolar para no perder cambios locales (push) o lecturas pendientes
      if (!pendingSync) {
        pendingSync = { direction, silent };
      } else {
        if (pendingSync.direction !== direction && pendingSync.direction !== 'both') {
          pendingSync.direction = 'both';
        }
        pendingSync.silent = pendingSync.silent && silent;
      }
      return;
    }
    isSyncing = true;
    updateSyncButtonUI(true);

    try {
      let didPullChange = false;
      if (direction === 'pull' || direction === 'both') {
        didPullChange = await pullCalendarFromCloud();
      }
      if (direction === 'push' || direction === 'both') {
        await pushCalendarToCloud();
      }
      if (direction === 'pull' && didPullChange) {
        renderCalendar();
      } else if (direction !== 'pull') {
        renderCalendar();
      }

      // Nunca reconstruir el modal de previsualización mientras está abierto para no reiniciar videos ni sonido

      if (!silent) {
        showCalendarToast('¡Sincronizado con la nube con éxito! ✓', 'success');
      }
    } catch (err) {
      console.warn('Error en syncCalendarCloud:', err);
      if (!silent) {
        showCalendarToast('⚠️ No se pudo sincronizar con la nube', 'warning');
      }
    } finally {
      isSyncing = false;
      updateSyncButtonUI(false);
      if (pendingSync) {
        const next = pendingSync;
        pendingSync = null;
        syncCalendarCloud(next.direction, next.silent);
      }
    }
  }

  // Gestión de marcas de color por día para planificación (Exclusivo Superadmin)
  function getAllDayMarkers() {
    try {
      const stored = localStorage.getItem(DAY_MARKERS_STORAGE_KEY);
      return stored ? JSON.parse(stored) : {};
    } catch (_) {
      return {};
    }
  }

  function getDayMarker(localId, dateStr) {
    const all = getAllDayMarkers();
    return (all[localId] && all[localId][dateStr]) || null;
  }

  function setDayMarker(localId, dateStr, color) {
    pushUndoSnapshot('Cambio de color en día');
    const all = getAllDayMarkers();
    if (!all[localId]) all[localId] = {};
    if (!color || color === 'none') {
      delete all[localId][dateStr];
    } else {
      all[localId][dateStr] = color;
    }
    try {
      localStorage.setItem(DAY_MARKERS_STORAGE_KEY, JSON.stringify(all));
    } catch (_) {}
    syncCalendarCloud('push', true);
  }

  let activeContextMenuDate = null;

  function ensureContextMenuDOM() {
    let menu = document.getElementById('day-color-context-menu');
    if (menu) return menu;

    menu = document.createElement('div');
    menu.id = 'day-color-context-menu';
    menu.className = 'day-context-menu';
    menu.style.display = 'none';

    menu.innerHTML = `
      <div class="day-context-title" id="day-context-date-title">Planificar Día</div>
      <button type="button" class="day-context-item" data-color="green">
        <span style="font-size:1.15rem;">🟢</span>
        <div>
          <div style="font-weight:700;">Día de Post (Verde)</div>
          <div style="font-size:0.7rem; color:#94a3b8;">Marcar día para publicar contenido</div>
        </div>
      </button>
      <button type="button" class="day-context-item" data-color="purple">
        <span style="font-size:1.15rem;">🟣</span>
        <div>
          <div style="font-weight:700;">Lanzamiento / Especial</div>
          <div style="font-size:0.7rem; color:#94a3b8;">Post de alta relevancia</div>
        </div>
      </button>
      <button type="button" class="day-context-item" data-color="amber">
        <span style="font-size:1.15rem;">🟡</span>
        <div>
          <div style="font-weight:700;">Por Confirmar</div>
          <div style="font-size:0.7rem; color:#94a3b8;">Fecha tentativa o de reserva</div>
        </div>
      </button>
      <div class="day-context-divider"></div>
      <button type="button" class="day-context-item day-context-clear" data-color="none">
        <span style="font-size:1rem;">✕</span>
        <span>Quitar Color / Marca</span>
      </button>
    `;

    document.body.appendChild(menu);

    menu.querySelectorAll('.day-context-item').forEach(btn => {
      btn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        const color = btn.dataset.color;
        if (activeContextMenuDate) {
          setDayMarker(calendarState.currentLocalId, activeContextMenuDate, color);
          renderCalendar();
          closeContextMenu();
          const colorNames = { green: 'verde (Día de post)', purple: 'púrpura (Especial)', amber: 'amarillo (Tentativo)' };
          if (color === 'none') {
            showCalendarToast(`Marca eliminada del día ${activeContextMenuDate}`, 'info');
          } else {
            showCalendarToast(`Día ${activeContextMenuDate} marcado en ${colorNames[color]} ✓`, 'success');
          }
        }
      });
    });

    document.addEventListener('click', (ev) => {
      if (!menu.contains(ev.target)) {
        closeContextMenu();
      }
    });

    document.addEventListener('keydown', (ev) => {
      if (ev.key === 'Escape') closeContextMenu();
    });

    return menu;
  }

  function showDayContextMenu(e, dateStr, dayNumber) {
    const menu = ensureContextMenuDOM();
    activeContextMenuDate = dateStr;

    const titleEl = menu.querySelector('#day-context-date-title');
    if (titleEl) {
      titleEl.textContent = `Día ${dayNumber} (${dateStr})`;
    }

    menu.style.display = 'block';

    const menuWidth = 230;
    const menuHeight = 220;
    let x = e.clientX;
    let y = e.clientY;

    if (x + menuWidth > window.innerWidth) {
      x = window.innerWidth - menuWidth - 10;
    }
    if (y + menuHeight > window.innerHeight) {
      y = window.innerHeight - menuHeight - 10;
    }

    menu.style.left = `${Math.max(10, x)}px`;
    menu.style.top = `${Math.max(10, y)}px`;
  }

  function closeContextMenu() {
    const menu = document.getElementById('day-color-context-menu');
    if (menu) menu.style.display = 'none';
    activeContextMenuDate = null;
  }

  function saveEditorDraft() {
    try {
      const idInput = document.getElementById('edit-post-id');
      if (idInput && idInput.value) return;

      const titleInput = document.getElementById('editor-post-title');
      const dateInput = document.getElementById('editor-post-date');
      const copyInput = document.getElementById('editor-post-copy');
      const activeFormatBtn = document.querySelector('.format-choice-btn.active');

      const draft = {
        titulo: titleInput ? titleInput.value : '',
        fecha: dateInput ? dateInput.value : '',
        copy: copyInput ? copyInput.value : '',
        tipo: activeFormatBtn ? activeFormatBtn.dataset.format : 'post',
        updatedAt: Date.now()
      };
      localStorage.setItem(DRAFT_KEY, JSON.stringify(draft));
    } catch (_) {}
  }

  function clearEditorDraft() {
    try {
      localStorage.removeItem(DRAFT_KEY);
    } catch (_) {}
  }

  function sanitizePostForLocalStorage(post) {
    if (!post) return post;
    const cleanPost = { ...post };
    if (cleanPost.archivos && Array.isArray(cleanPost.archivos)) {
      cleanPost.archivos = cleanInvalidMediaItems(cleanPost.archivos).map(item => {
        const copy = { ...item };
        if (!copy.thumb) {
          copy.thumb = copy.url && !copy.url.startsWith('blob:') ? copy.url : createVideoPosterFallback(copy.name || post.titulo);
        }
        if (copy.tipo === 'video' && copy.url && copy.url.startsWith('blob:')) {
          copy.url = '';
        }
        delete copy.blob;
        return copy;
      });
    }
    return cleanPost;
  }

  const UNDO_STACK_KEY = 'kfc_calendar_undo_stack';

  function getUndoStack() {
    try {
      const raw = sessionStorage.getItem(UNDO_STACK_KEY);
      return raw ? JSON.parse(raw) : [];
    } catch (_) {
      return [];
    }
  }

  function saveUndoStack(stack) {
    try {
      sessionStorage.setItem(UNDO_STACK_KEY, JSON.stringify(stack.slice(-10)));
    } catch (_) {}
    updateUndoButtonUI();
  }

  function pushUndoSnapshot(label = 'Último cambio') {
    const stack = getUndoStack();
    stack.push({
      label,
      ts: Date.now(),
      postsRaw: localStorage.getItem(STORAGE_KEY) || '[]',
      markersRaw: localStorage.getItem(DAY_MARKERS_STORAGE_KEY) || '{}',
      deletedIdsRaw: localStorage.getItem('kfc_deleted_post_ids') || '[]',
    });
    saveUndoStack(stack);
  }

  function updateUndoButtonUI() {
    const btn = document.getElementById('btn-undo-calendar');
    if (!btn) return;
    const stack = getUndoStack();
    if (stack.length > 0) {
      const last = stack[stack.length - 1];
      btn.style.display = 'inline-flex';
      btn.disabled = false;
      btn.title = `Deshacer: ${last.label}`;
    } else {
      btn.style.display = 'none';
      btn.disabled = true;
    }
  }

  function undoLastCalendarChange() {
    const stack = getUndoStack();
    if (stack.length === 0) return;
    const snap = stack.pop();
    try {
      localStorage.setItem(STORAGE_KEY, snap.postsRaw || '[]');
      localStorage.setItem(DAY_MARKERS_STORAGE_KEY, snap.markersRaw || '{}');
      localStorage.setItem('kfc_deleted_post_ids', snap.deletedIdsRaw || '[]');
    } catch (e) {
      console.error('Error restaurando snapshot:', e);
      return;
    }
    saveUndoStack(stack);
    renderCalendar();
    try {
      syncCalendarCloud('push', true);
    } catch (_) {}
    if (typeof showCalendarToast === 'function') {
      showCalendarToast(`↩️ Cambio deshecho (${snap.label})`, 'success');
    }
  }

  function savePost(postData) {
    pushUndoSnapshot(postData && postData.id ? 'Guardar/editar post' : 'Guardar post');
    if (postData && postData.archivos && Array.isArray(postData.archivos)) {
      postData.archivos.forEach(a => {
        if (a.id && a.url && a.url.startsWith('blob:')) {
          mediaBlobUrlCache.set(a.id, a.url);
        }
      });
    }

    const all = getAllPosts();
    const idx = all.findIndex(p => p.id === postData.id);
    if (idx >= 0) {
      all[idx] = { ...all[idx], ...postData };
    } else {
      all.unshift(postData);
    }

    try {
      const sanitized = all.map(sanitizePostForLocalStorage);
      localStorage.setItem(STORAGE_KEY, JSON.stringify(sanitized));
    } catch (err) {
      console.warn('Advertencia de cuota de almacenamiento, aplicando compresión segura:', err);
      try {
        const minimalList = all.map(p => {
          const cp = sanitizePostForLocalStorage(p);
          if (cp.archivos) {
            cp.archivos = cp.archivos.map(a => ({
              id: a.id,
              tipo: a.tipo,
              thumb: a.thumb || '',
              name: a.name || '',
              hasBlob: a.hasBlob || false
            }));
          }
          return cp;
        });
        localStorage.setItem(STORAGE_KEY, JSON.stringify(minimalList));
      } catch (e2) {
        console.error('Error crítico al escribir en localStorage:', e2);
      }
    }
    try {
      syncCalendarCloud('push', true);
    } catch (_) {}
    return postData;
  }

  function deletePost(postId) {
    pushUndoSnapshot('Eliminar post');
    markPostAsDeleted(postId);
    let all = getAllPosts();
    all = all.filter(p => p.id !== postId);
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(all.map(sanitizePostForLocalStorage)));
    } catch (_) {}
    try {
      syncCalendarCloud('push', true);
    } catch (_) {}
  }

  // Generación e inyección del DOM de los modales si aún no existen
  function ensureModalsDOM() {
    if (document.getElementById('instagram-calendar-modal')) return;

    const modalHTML = `
      <!-- MODAL 1: CALENDARIO DE CONTENIDO INSTAGRAM -->
      <div id="instagram-calendar-modal" class="calendar-modal-backdrop hidden" role="dialog" aria-modal="true">
        <div class="calendar-modal-window">
          <!-- Cabecera estilo Google Calendar con acciones compactas -->
          <div class="calendar-header">
            <div class="calendar-header-title-wrap">
              <div class="calendar-ig-icon">
                <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
                  <rect x="2" y="2" width="20" height="20" rx="5" ry="5"></rect>
                  <path d="M16 11.37A4 4 0 1 1 12.63 8 4 4 0 0 1 16 11.37z"></path>
                  <line x1="17.5" y1="6.5" x2="17.51" y2="6.5"></line>
                </svg>
              </div>
              <div class="calendar-title-text">
                <h3 id="cal-modal-local-name">Tencha Matchería</h3>
                <p>Planificación de publicaciones & previsualización interactiva</p>
              </div>
            </div>

            <div class="calendar-header-actions">
              <button type="button" id="btn-undo-calendar" class="cal-act-btn btn-sync" style="display:none; background:rgba(245, 158, 11, 0.16); border-color:rgba(245, 158, 11, 0.45); color:#fcd34d;" title="Deshacer último cambio">
                <span>↩️</span>
                <span class="btn-text">Deshacer</span>
              </button>
              <button type="button" id="btn-sync-cloud" class="cal-act-btn btn-sync" title="Sincronizar publicaciones entre dispositivos (Web y Móvil)">
                <span id="sync-icon">☁️</span>
                <span class="btn-text">Sincronizar</span>
              </button>
              <button type="button" id="btn-export-pdf" class="cal-act-btn btn-pdf" style="display:none;" title="Descargar PDF Grilla">
                <span>📄</span>
                <span class="btn-text">PDF Grilla</span>
              </button>
              <button type="button" id="btn-create-ig-post" class="cal-act-btn btn-create-post" style="display:none;" title="Programar Nuevo Post">
                <span class="btn-plus-icon">+</span>
                <span class="btn-text">Nuevo Post</span>
              </button>
              <button type="button" class="calendar-close-btn" id="btn-close-calendar" aria-label="Cerrar calendario">✕</button>
            </div>
          </div>

          <!-- Barra de navegación por mes y filtros de estado -->
          <div class="calendar-toolbar">
            <div class="calendar-nav-controls">
              <button type="button" class="btn-cal-nav" id="cal-prev-month">❮</button>
              <div class="calendar-current-month" id="cal-current-month-label">Noviembre 2026</div>
              <button type="button" class="btn-cal-nav" id="cal-next-month">❯</button>
              <button type="button" class="btn-cal-nav btn-cal-today" id="cal-today-btn">Hoy</button>
            </div>

            <div class="calendar-filters-group">
              <button type="button" class="cal-filter-pill active" data-filter="todos" id="filter-todos">Todos (0)</button>
              <button type="button" class="cal-filter-pill filter-pending" data-filter="pendiente" id="filter-pendiente">🟡 Por Aprobar (0)</button>
              <button type="button" class="cal-filter-pill filter-approved" data-filter="aprobado" id="filter-aprobado">🟢 Aprobados (0)</button>
              <button type="button" class="cal-filter-pill" data-filter="publicado" id="filter-publicado">🔵 Publicados (0)</button>

              <div id="cal-planning-stats-pill" style="display:none; align-items:center; gap:6px; background:rgba(16, 185, 129, 0.15); border:1px solid rgba(16, 185, 129, 0.4); border-radius:999px; padding:3px 10px; font-size:0.75rem; font-weight:700; color:#6ee7b7; margin-left:auto;">
                <span id="cal-planning-stats-text">🎯 0 planificados</span>
              </div>
            </div>
          </div>

          <!-- Grid del Calendario -->
          <div class="calendar-body">
            <div class="calendar-grid-weekdays">
              <div class="calendar-weekday"><span class="wd-full">Lunes</span><span class="wd-short">L</span></div>
              <div class="calendar-weekday"><span class="wd-full">Martes</span><span class="wd-short">M</span></div>
              <div class="calendar-weekday"><span class="wd-full">Miércoles</span><span class="wd-short">M</span></div>
              <div class="calendar-weekday"><span class="wd-full">Jueves</span><span class="wd-short">J</span></div>
              <div class="calendar-weekday"><span class="wd-full">Viernes</span><span class="wd-short">V</span></div>
              <div class="calendar-weekday"><span class="wd-full">Sábado</span><span class="wd-short">S</span></div>
              <div class="calendar-weekday"><span class="wd-full">Domingo</span><span class="wd-short">D</span></div>
            </div>
            <div class="calendar-grid-days" id="calendar-days-container">
              <!-- Celdas de días renderizadas dinámicamente -->
            </div>
          </div>
        </div>
      </div>

      <!-- MODAL 2: VISOR INTERACTIVO MOCKUP INSTAGRAM -->
      <div id="instagram-post-preview-modal" class="ig-preview-modal-backdrop hidden" role="dialog" aria-modal="true">
        <div class="ig-layout-container">
          
          <!-- Mockup Celular / Feed Instagram -->
          <div class="ig-phone-frame">
            <!-- Topbar post -->
            <div class="ig-phone-topbar">
              <div class="ig-post-author">
                <div class="ig-author-avatar-wrap">
                  <img src="../assets/tencha/logo.png" alt="Avatar" class="ig-author-avatar" id="ig-preview-avatar" onerror="this.src='../assets/kori-mark.png'">
                </div>
                <div class="ig-author-meta">
                  <span class="ig-author-handle">
                    <span id="ig-preview-handle">tencha.matcheria</span>
                    <span class="ig-verified-badge" title="Verificado">●</span>
                  </span>
                  <span class="ig-author-location" id="ig-preview-location">Santiago, Chile • Audio original</span>
                </div>
              </div>
              <div class="ig-post-status-pill" id="ig-preview-status-pill">Por Aprobar</div>
            </div>

            <!-- Contenedor Multimedia -->
            <div class="ig-media-box aspect-post" id="ig-media-box">
              <!-- Renderizado de imagen, video o carrusel según formato -->
            </div>

            <!-- Barra de Acciones Instagram -->
            <div class="ig-actions-bar">
              <div class="ig-actions-left">
                <button type="button" class="ig-action-btn" id="ig-btn-like" aria-label="Me gusta">
                  <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                    <path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"></path>
                  </svg>
                </button>
                <button type="button" class="ig-action-btn" aria-label="Comentar">
                  <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                    <path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z"></path>
                  </svg>
                </button>
                <button type="button" class="ig-action-btn" aria-label="Compartir">
                  <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                    <line x1="22" y1="2" x2="11" y2="13"></line>
                    <polygon points="22 2 15 22 11 13 2 9 22 2"></polygon>
                  </svg>
                </button>
              </div>
              <button type="button" class="ig-action-btn" aria-label="Guardar">
                <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                  <path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"></path>
                </svg>
              </button>
            </div>

            <!-- Likes -->
            <div class="ig-likes-text">
              <span id="ig-preview-likes">452</span> Me gusta
            </div>

            <!-- Copy del Post -->
            <div class="ig-caption-box">
              <span class="ig-caption-handle" id="ig-preview-caption-handle">tencha.matcheria</span>
              <span class="ig-caption-body" id="ig-preview-caption-text">Texto del post...</span>
            </div>
          </div>

          <!-- Panel Lateral de Acciones y Aprobación -->
          <div class="ig-sidebar-panel">
            <div class="ig-sidebar-header">
              <h4 class="ig-sidebar-title">Detalles de la Publicación</h4>
              <button type="button" class="ig-sidebar-close" id="btn-close-ig-preview" aria-label="Cerrar vista previa">✕</button>
            </div>

            <div class="ig-section-box">
              <span class="ig-section-label">Estado de la Publicación</span>
              <div class="ig-info-row">
                <span>Estado actual:</span>
                <strong id="sidebar-status-val">🟡 Por Aprobar</strong>
              </div>
              <div class="ig-info-row">
                <span>Fecha programada:</span>
                <strong id="sidebar-date-val">2026-11-28</strong>
              </div>
              <div class="ig-info-row">
                <span>Formato:</span>
                <strong id="sidebar-format-val">Reel (Video vertical)</strong>
              </div>
            </div>

            <!-- Notas para Edición / Observaciones del Cliente -->
            <div id="sidebar-notes-container"></div>

            <div class="ig-section-box" id="sidebar-copy-container">
              <span class="ig-section-label">Copy del Post</span>
              <div id="sidebar-copy-text" class="sidebar-copy-scrollable" style="font-size:0.85rem; color:#f1f5f9; line-height:1.5; white-space:pre-wrap; max-height:180px; overflow-y:auto; padding-right:4px;"></div>
            </div>

            <!-- Botones de Acción según Rol -->
            <div class="ig-approval-actions" id="ig-actions-container">
              <!-- Inyectado dinámicamente según sea Cliente o Superadmin -->
            </div>
          </div>

        </div>
      </div>

      <!-- MODAL 3: EDITOR / CREADOR DE POST -->
      <div id="instagram-post-editor-modal" class="post-editor-modal-backdrop hidden" role="dialog" aria-modal="true">
        <div class="post-editor-window">
          <div class="editor-header">
            <h3 class="editor-title" id="editor-modal-title">Programar Contenido Instagram</h3>
            <button type="button" class="calendar-close-btn" id="btn-close-editor">✕</button>
          </div>

          <form id="ig-post-editor-form">
            <div class="editor-body">
              <input type="hidden" id="edit-post-id" value="">

              <!-- Formato -->
              <div id="group-format-picker">
                <label class="form-label">Formato de Instagram</label>
                <div class="format-picker-grid">
                  <button type="button" class="format-choice-btn active" data-format="post" id="format-btn-post">
                    <span style="font-size:1.3rem;">📷</span>
                    <span>Post (1:1 / 4:5)</span>
                  </button>
                  <button type="button" class="format-choice-btn" data-format="reel" id="format-btn-reel">
                    <span style="font-size:1.3rem;">🎬</span>
                    <span>Reel (9:16)</span>
                  </button>
                  <button type="button" class="format-choice-btn" data-format="carrusel" id="format-btn-carrusel">
                    <span style="font-size:1.3rem;">📑</span>
                    <span>Carrusel (Multi)</span>
                  </button>
                </div>
              </div>

              <!-- Título de Referencia -->
              <div class="form-group" id="group-post-title">
                <label for="editor-post-title" class="form-label">Título Interno de Referencia</label>
                <input type="text" id="editor-post-title" class="form-input" placeholder="ej. Reel: Preparación Ceremonial Uji" required>
              </div>

              <!-- Fecha de Publicación -->
              <div class="form-group" id="group-post-schedule">
                <label for="editor-post-date" class="form-label">Fecha de Publicación</label>
                <input type="date" id="editor-post-date" class="form-input" required>
              </div>

              <!-- Subida de Archivos Multimedia / URL -->
              <div class="form-group" id="group-post-media">
                <label class="form-label">Archivos Multimedia (Fotos / Videos)</label>
                <div class="media-upload-preview-box" id="media-upload-dropzone">
                  <span style="font-size:1.4rem;">📁</span>
                  <div style="font-size:0.83rem; color:#cbd5e1; text-align:center;">
                    <strong>Haz clic o arrastra fotos o videos aquí</strong>
                    <div style="font-size:0.75rem; color:#64748b; margin-top:2px;">Formatos soportados: MP4, MOV, WebP, JPG, PNG</div>
                  </div>
                  <input type="file" id="editor-media-file-input" accept="image/*,video/*" multiple style="display:none;">
                </div>

                <!-- Progreso de Carga y Optimización en Tiempo Real -->
                <div id="media-upload-progress-container" class="media-upload-progress-container hidden">
                  <div class="upload-progress-header">
                    <span class="upload-progress-title">
                      <span class="upload-progress-spinner">⚙️</span>
                      <span id="upload-progress-label">Procesando archivos...</span>
                    </span>
                    <span class="upload-progress-percentage" id="upload-progress-percentage">0%</span>
                  </div>
                  <div class="upload-progress-bar-bg">
                    <div id="upload-progress-bar-fill" class="upload-progress-bar-fill" style="width: 0%;"></div>
                  </div>
                  <div id="upload-progress-files-list" class="upload-progress-files-list"></div>
                </div>

                <div id="carousel-reorder-hint-box" style="display:none;"></div>
                <div class="media-thumbnails-strip" id="editor-media-thumbnails"></div>
                <div style="margin-top:6px;">
                  <input type="text" id="editor-media-urls-manual" class="form-input" placeholder="O pega URLs separadas por coma (ej. https://.../animacion.mp4)">
                </div>
              </div>

              <!-- Copy / Texto de la Publicación -->
              <div class="form-group">
                <label for="editor-post-copy" class="form-label">Texto / Copy del Post (Caption)</label>
                <textarea id="editor-post-copy" class="form-input" rows="6" placeholder="Escribe el copy de la publicación y hashtags aquí..." required style="resize:vertical;"></textarea>
              </div>

              <!-- Notas para Edición / Anotaciones -->
              <div class="form-group" id="group-post-notas">
                <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:6px;">
                  <label for="editor-post-notas" class="form-label" style="margin-bottom:0;">📝 Notas para Edición (Anotaciones)</label>
                  <button type="button" id="btn-clear-editor-notes" style="display:none; background:none; border:none; color:#f87171; font-size:0.75rem; cursor:pointer; font-weight:600;">🗑️ Borrar nota (Corregida)</button>
                </div>
                <textarea id="editor-post-notas" class="form-input" rows="2" placeholder="Notas, especificaciones o correcciones solicitadas por el cliente..." style="resize:vertical;"></textarea>
              </div>

              <!-- Estado de la Publicación (Superadmin) -->
              <div class="form-group" id="group-post-status">
                <label for="editor-post-status-select" class="form-label">Estado de Aprobación</label>
                <select id="editor-post-status-select" class="form-select">
                  <option value="pendiente">🟡 Pendiente de Aprobación</option>
                  <option value="aprobado">🟢 Aprobado</option>
                  <option value="publicado">🔵 Publicado</option>
                  <option value="cambios">🟠 Cambios Solicitados</option>
                </select>
              </div>
            </div>

            <div class="editor-footer">
              <button type="button" class="btn btn-secondary" id="btn-cancel-editor">Cancelar</button>
              <button type="submit" class="btn btn-primary" id="btn-submit-post">Guardar Contenido</button>
            </div>
          </form>
        </div>
      </div>
    `;

    document.body.insertAdjacentHTML('beforeend', modalHTML);

    bindEvents();
  }

  // Enlace de eventos de los modales
  function bindEvents() {
    // Cerrar calendario
    const btnCloseCal = document.getElementById('btn-close-calendar');
    if (btnCloseCal) {
      btnCloseCal.addEventListener('click', closeCalendar);
    }

    // Deshacer último cambio
    const btnUndo = document.getElementById('btn-undo-calendar');
    if (btnUndo) {
      btnUndo.addEventListener('click', undoLastCalendarChange);
    }
    updateUndoButtonUI();

    // Sincronización en la Nube Web <-> Teléfono
    const btnSyncCloud = document.getElementById('btn-sync-cloud');
    if (btnSyncCloud) {
      btnSyncCloud.addEventListener('click', () => {
        syncCalendarCloud('both', false);
      });
    }

    // Navegación meses
    const btnPrev = document.getElementById('cal-prev-month');
    const btnNext = document.getElementById('cal-next-month');
    const btnToday = document.getElementById('cal-today-btn');

    if (btnPrev) {
      btnPrev.addEventListener('click', () => {
        calendarState.hasExplicitlyNavigatedMonth = true;
        calendarState.currentDate.setMonth(calendarState.currentDate.getMonth() - 1);
        renderCalendar();
      });
    }

    if (btnNext) {
      btnNext.addEventListener('click', () => {
        calendarState.hasExplicitlyNavigatedMonth = true;
        calendarState.currentDate.setMonth(calendarState.currentDate.getMonth() + 1);
        renderCalendar();
      });
    }

    if (btnToday) {
      btnToday.addEventListener('click', () => {
        calendarState.hasExplicitlyNavigatedMonth = true;
        calendarState.currentDate = new Date();
        renderCalendar();
      });
    }

    // Filtros de estado
    document.querySelectorAll('.cal-filter-pill').forEach(btn => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('.cal-filter-pill').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        calendarState.activeFilter = btn.dataset.filter;
        renderCalendar();
      });
    });

    // Abrir creador de post (Superadmin)
    const btnCreate = document.getElementById('btn-create-ig-post');
    if (btnCreate) {
      btnCreate.addEventListener('click', () => {
        openPostEditor(null);
      });
    }

    // Exportar grilla a PDF (Exclusivo Superadmin)
    const btnExportPdf = document.getElementById('btn-export-pdf');
    if (btnExportPdf) {
      btnExportPdf.addEventListener('click', () => {
        exportGridToPDF();
      });
    }

    // Cerrar visor Instagram
    const btnClosePreview = document.getElementById('btn-close-ig-preview');
    if (btnClosePreview) {
      btnClosePreview.addEventListener('click', closeInstagramPreview);
    }

    // Botón Me Gusta interactivo
    const btnLike = document.getElementById('ig-btn-like');
    if (btnLike) {
      btnLike.addEventListener('click', () => {
        btnLike.classList.toggle('liked');
        const likesEl = document.getElementById('ig-preview-likes');
        let likes = parseInt(likesEl.textContent || '0', 10);
        likes = btnLike.classList.contains('liked') ? likes + 1 : Math.max(0, likes - 1);
        likesEl.textContent = likes;
      });
    }

    // Selector de formatos en el editor
    document.querySelectorAll('.format-choice-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('.format-choice-btn').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        saveEditorDraft();
      });
    });

    // Auto-guardado de borrador al escribir
    ['editor-post-title', 'editor-post-date', 'editor-post-copy'].forEach(id => {
      const el = document.getElementById(id);
      if (el) el.addEventListener('input', saveEditorDraft);
    });

    // Subida de archivos
    const dropzone = document.getElementById('media-upload-dropzone');
    const fileInput = document.getElementById('editor-media-file-input');
    if (dropzone && fileInput) {
      dropzone.addEventListener('click', () => fileInput.click());
      fileInput.addEventListener('change', handleMediaUpload);

      dropzone.addEventListener('dragover', (e) => {
        e.preventDefault();
        dropzone.style.borderColor = '#818cf8';
        dropzone.style.background = 'rgba(99, 102, 241, 0.1)';
      });
      dropzone.addEventListener('dragleave', (e) => {
        e.preventDefault();
        dropzone.style.borderColor = 'rgba(255, 255, 255, 0.15)';
        dropzone.style.background = '#0a0d14';
      });
      dropzone.addEventListener('drop', (e) => {
        e.preventDefault();
        dropzone.style.borderColor = 'rgba(255, 255, 255, 0.15)';
        dropzone.style.background = '#0a0d14';
        if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files.length > 0) {
          handleMediaUpload({ target: { files: e.dataTransfer.files, value: '' } });
        }
      });
    }

    // Cerrar editor
    const btnCloseEditor = document.getElementById('btn-close-editor');
    const btnCancelEditor = document.getElementById('btn-cancel-editor');
    if (btnCloseEditor) btnCloseEditor.addEventListener('click', closePostEditor);
    if (btnCancelEditor) btnCancelEditor.addEventListener('click', closePostEditor);

    // Envío del formulario de editor
    const formEditor = document.getElementById('ig-post-editor-form');
    if (formEditor) {
      formEditor.addEventListener('submit', handleSavePostForm);
    }
  }

  // Renderizado del calendario mensual
  function renderCalendar() {
    const daysContainer = document.getElementById('calendar-days-container');
    const monthLabel = document.getElementById('cal-current-month-label');
    if (!daysContainer || !monthLabel) return;

    const date = calendarState.currentDate;
    const year = date.getFullYear();
    const month = date.getMonth();

    const monthNames = [
      'Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio',
      'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'
    ];
    monthLabel.textContent = `${monthNames[month]} ${year}`;

    // Actualizar nombre de local en título
    const titleEl = document.getElementById('cal-modal-local-name');
    if (titleEl) {
      titleEl.textContent = calendarState.currentLocalName || 'Tencha Matchería';
    }

    // Mostrar botones exclusivos de superadmin (crear post y descargar PDF)
    const isSuper = calendarState.userRole === 'superadmin';
    const btnCreate = document.getElementById('btn-create-ig-post');
    if (btnCreate) {
      btnCreate.style.display = isSuper ? 'inline-flex' : 'none';
    }
    const btnExportPdf = document.getElementById('btn-export-pdf');
    if (btnExportPdf) {
      btnExportPdf.style.display = isSuper ? 'inline-flex' : 'none';
    }

    // Obtener posts del local
    const posts = getLocalPosts(calendarState.currentLocalId);

    // Contadores de filtros
    const pendingCount = posts.filter(p => p.estado === 'pendiente' || p.estado === 'cambios').length;
    const approvedCount = posts.filter(p => p.estado === 'aprobado').length;
    const publishedCount = posts.filter(p => p.estado === 'publicado').length;

    const pillTodos = document.getElementById('filter-todos');
    const pillPend = document.getElementById('filter-pendiente');
    const pillAppr = document.getElementById('filter-aprobado');
    const pillPub = document.getElementById('filter-publicado');

    if (pillTodos) pillTodos.textContent = `Todos (${posts.length})`;
    if (pillPend) pillPend.textContent = `🟡 Por Aprobar (${pendingCount})`;
    if (pillAppr) pillAppr.textContent = `🟢 Aprobados (${approvedCount})`;
    if (pillPub) pillPub.textContent = `🔵 Publicados (${publishedCount})`;

    // Filtrar posts según filtro activo
    const filteredPosts = posts.filter(p => {
      if (calendarState.activeFilter === 'todos') return true;
      if (calendarState.activeFilter === 'pendiente') return p.estado === 'pendiente' || p.estado === 'cambios';
      return p.estado === calendarState.activeFilter;
    });

    // Cálculo de días del mes
    const firstDayIndex = new Date(year, month, 1).getDay(); // 0 = Domingo
    // Ajustar a Lunes como día 0 (0 = Lun, 6 = Dom)
    const adjustedFirstDay = (firstDayIndex + 6) % 7;

    const lastDateOfMonth = new Date(year, month + 1, 0).getDate();
    const lastDateOfPrevMonth = new Date(year, month, 0).getDate();

    const today = new Date();
    const isCurrentMonth = today.getFullYear() === year && today.getMonth() === month;

    daysContainer.innerHTML = '';

    // Días del mes anterior (padding)
    for (let i = adjustedFirstDay; i > 0; i--) {
      const dayNum = lastDateOfPrevMonth - i + 1;
      const cell = document.createElement('div');
      cell.className = 'calendar-day-cell other-month';
      cell.innerHTML = `
        <div class="day-header">
          <span class="day-number">${dayNum}</span>
        </div>
      `;
      daysContainer.appendChild(cell);
    }

    // Calcular días planificados para este mes
    const allMarkers = getAllDayMarkers()[calendarState.currentLocalId] || {};
    let plannedCount = 0;
    let pendingCreateCount = 0;

    for (let d = 1; d <= lastDateOfMonth; d++) {
      const pad = (n) => String(n).padStart(2, '0');
      const dStr = `${year}-${pad(month + 1)}-${pad(d)}`;
      if (allMarkers[dStr] === 'green' || allMarkers[dStr] === 'purple' || allMarkers[dStr] === 'amber') {
        plannedCount++;
        const hasPosts = posts.some(p => p.fecha === dStr);
        if (!hasPosts) pendingCreateCount++;
      }
    }

    const statsPill = document.getElementById('cal-planning-stats-pill');
    const statsText = document.getElementById('cal-planning-stats-text');
    if (statsPill && statsText) {
      if (plannedCount > 0) {
        statsPill.style.display = 'inline-flex';
        statsText.textContent = `🎯 ${plannedCount} planificados (${pendingCreateCount} por crear)`;
      } else {
        statsPill.style.display = 'none';
      }
    }

    // Días del mes actual
    for (let day = 1; day <= lastDateOfMonth; day++) {
      const pad = (n) => String(n).padStart(2, '0');
      const dateStr = `${year}-${pad(month + 1)}-${pad(day)}`;
      const dayPosts = filteredPosts.filter(p => p.fecha === dateStr);
      const isToday = isCurrentMonth && today.getDate() === day;
      const dayMarker = getDayMarker(calendarState.currentLocalId, dateStr);

      const cell = document.createElement('div');
      const markerClass = dayMarker ? `day-marked-${dayMarker}` : '';
      cell.className = `calendar-day-cell ${isToday ? 'today' : ''} ${markerClass}`.trim();
      cell.dataset.date = dateStr;

      let postsHTML = '';
      if (dayPosts.length > 0) {
        // Formato Widget Google Calendar: widget de estado al tope y foto debajo
        const primaryPost = dayPosts[0];
        let statusText = 'Por aprobar';
        let widgetClass = 'widget-status-pendiente';
        let typeIcon = '📷';
        if (primaryPost.tipo === 'reel') typeIcon = '🎬';
        if (primaryPost.tipo === 'carrusel') typeIcon = '📑';

        if (primaryPost.backgroundProcessing) {
          statusText = 'Procesando...';
          widgetClass = 'widget-status-procesando';
        } else if (primaryPost.estado === 'aprobado') {
          statusText = 'Aprobado';
          widgetClass = 'widget-status-aprobado';
        } else if (primaryPost.estado === 'publicado') {
          statusText = 'Publicado';
          widgetClass = 'widget-status-publicado';
        } else if (primaryPost.estado === 'cambios') {
          statusText = 'Cambios';
          widgetClass = 'widget-status-cambios';
        }

        const hasNote = Boolean(primaryPost.notas && primaryPost.notas.trim());
        const firstMedia = primaryPost.archivos && primaryPost.archivos[0] ? primaryPost.archivos[0] : null;
        const thumbUrl = firstMedia ? (firstMedia.thumb || firstMedia.url) : '../assets/kori-mark.png';
        const hasMore = dayPosts.length > 1;

        postsHTML = `
          <div class="cal-post-widget-card status-post-${primaryPost.estado}" draggable="true" data-post-id="${primaryPost.id}" title="${escapeHtml(primaryPost.titulo)} • ${statusText}${hasNote ? ' • 🔴 Nota: ' + escapeHtml(primaryPost.notas) : ''}">
            <div class="cal-status-widget ${widgetClass}">
              <span class="widget-dot">●</span>
              <span class="widget-text">${statusText}</span>
              ${hasMore ? `<span class="widget-more-badge">+${dayPosts.length - 1}</span>` : ''}
            </div>
            <div class="cal-post-photo-wrap">
              <img class="cal-post-thumb-img" src="${thumbUrl}" alt="Thumbnail" onerror="this.src='../assets/kori-mark.png'">
              ${hasNote ? `
                <div class="cal-post-note-balloon" title="Anotaciones de edición: ${escapeHtml(primaryPost.notas)}">
                  <span class="cal-post-note-dot"></span>
                  <span>Nota</span>
                </div>
              ` : ''}
            </div>
          </div>
        `;
      } else if (dayMarker === 'green') {
        postsHTML = `
          <div class="day-planned-empty-slot" data-date="${dateStr}" title="Día de post planificado: Haz clic para crear el contenido que falta">
            <span class="day-planned-empty-slot-icon">🟢</span>
            <span class="day-planned-empty-slot-text">Por crear</span>
          </div>
        `;
      } else if (dayMarker === 'purple') {
        postsHTML = `
          <div class="day-planned-empty-slot slot-purple" data-date="${dateStr}" title="Día especial planificado: Haz clic para crear el contenido">
            <span class="day-planned-empty-slot-icon">🟣</span>
            <span class="day-planned-empty-slot-text">Especial</span>
          </div>
        `;
      } else if (dayMarker === 'amber') {
        postsHTML = `
          <div class="day-planned-empty-slot slot-amber" data-date="${dateStr}" title="Día tentativo: Haz clic para crear post">
            <span class="day-planned-empty-slot-icon">🟡</span>
            <span class="day-planned-empty-slot-text">Por definir</span>
          </div>
        `;
      }

      cell.innerHTML = `
        <div class="day-header">
          <span class="day-number">${day}</span>
          ${calendarState.userRole === 'superadmin' ? `<button type="button" class="day-add-btn" data-date="${dateStr}" title="Programar en este día">+</button>` : ''}
        </div>
        <div class="day-posts-thumbs-wrap">
          ${postsHTML}
        </div>
      `;

      // Clic o tap en la celda del día (ideal para dispositivos táctiles/móviles)
      cell.addEventListener('click', (e) => {
        if (e.target.closest('.day-add-btn') || e.target.closest('.cal-post-widget-card') || e.target.closest('.cal-post-thumb-item')) return;
        if (dayPosts.length > 0) {
          openInstagramPreview(dayPosts[0].id);
        } else if (calendarState.userRole === 'superadmin' && dayMarker) {
          openPostEditor(null, dateStr);
        }
      });

      // Clic derecho exclusivo para Superadmin para cambiar color del día
      if (calendarState.userRole === 'superadmin') {
        cell.addEventListener('contextmenu', (e) => {
          e.preventDefault();
          e.stopPropagation();
          showDayContextMenu(e, dateStr, day);
        });
      }

      daysContainer.appendChild(cell);
    }

    // Drag & Drop y Click para cada miniatura de post
    let isDragging = false;

    daysContainer.querySelectorAll('.cal-post-widget-card, .cal-post-thumb-item').forEach(item => {
      item.addEventListener('dragstart', (e) => {
        isDragging = true;
        item.classList.add('is-dragging');
        e.dataTransfer.setData('text/plain', item.dataset.postId);
        e.dataTransfer.effectAllowed = 'move';
      });

      item.addEventListener('dragend', () => {
        item.classList.remove('is-dragging');
        setTimeout(() => { isDragging = false; }, 80);
      });

      item.addEventListener('click', (e) => {
        e.stopPropagation();
        if (isDragging) return;
        const postId = item.dataset.postId;
        openInstagramPreview(postId);
      });
    });

    // Zonas de Drop: cada celda de día
    daysContainer.querySelectorAll('.calendar-day-cell').forEach(cell => {
      if (cell.classList.contains('other-month')) return;

      cell.addEventListener('dragover', (e) => {
        e.preventDefault();
        e.dataTransfer.dropEffect = 'move';
        cell.classList.add('drag-over');
      });

      cell.addEventListener('dragleave', (e) => {
        if (!cell.contains(e.relatedTarget)) {
          cell.classList.remove('drag-over');
        }
      });

      cell.addEventListener('drop', (e) => {
        e.preventDefault();
        cell.classList.remove('drag-over');
        const postId = e.dataTransfer.getData('text/plain');
        const targetDate = cell.dataset.date;

        if (postId && targetDate) {
          const post = getLocalPosts().find(p => p.id === postId);
          if (post && post.fecha !== targetDate) {
            post.fecha = targetDate;
            post.modificadoFecha = Date.now();
            savePost(post);
            renderCalendar();
            showCalendarToast(`Publicación reprogramada al ${targetDate} 📅`, 'success');
          }
        }
      });
    });

    // Click en botón + de cada celda (superadmin)
    daysContainer.querySelectorAll('.day-add-btn').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const targetDate = btn.dataset.date;
        openPostEditor(null, targetDate);
      });
    });

    // Click en slot vacío de día planificado (superadmin) para crear el post directamente
    daysContainer.querySelectorAll('.day-planned-empty-slot').forEach(slot => {
      slot.addEventListener('click', (e) => {
        e.stopPropagation();
        if (calendarState.userRole === 'superadmin') {
          const targetDate = slot.dataset.date;
          openPostEditor(null, targetDate);
        }
      });
    });
  }

  // ==============================================================================
  // VISTA PREVIA INSTAGRAM MOCKUP
  // ==============================================================================

  function openInstagramPreview(postId) {
    const post = getLocalPosts().find(p => p.id === postId);
    if (!post) return;

    calendarState.selectedPostId = postId;
    calendarState.carouselSlideIndex = 0;
    calendarState.isReelMuted = true;

    lockBackgroundScroll();

    const modal = document.getElementById('instagram-post-preview-modal');
    if (!modal) return;

    // Metadatos
    const handleEl = document.getElementById('ig-preview-handle');
    const captionHandleEl = document.getElementById('ig-preview-caption-handle');
    const avatarEl = document.getElementById('ig-preview-avatar');
    const statusPillEl = document.getElementById('ig-preview-status-pill');
    const mediaBox = document.getElementById('ig-media-box');
    const captionTextEl = document.getElementById('ig-preview-caption-text');
    const hashtagsEl = document.getElementById('ig-preview-hashtags');
    const likesEl = document.getElementById('ig-preview-likes');

    // Sidebar
    const sideStatus = document.getElementById('sidebar-status-val');
    const sideDate = document.getElementById('sidebar-date-val');
    const sideFormat = document.getElementById('sidebar-format-val');
    const sideCopy = document.getElementById('sidebar-copy-text');
    const sideHashtags = document.getElementById('sidebar-copy-hashtags');
    const actionsContainer = document.getElementById('ig-actions-container');

    const handle = calendarState.currentLocalHandle || 'tencha.matcheria';
    if (handleEl) handleEl.textContent = handle;
    if (captionHandleEl) captionHandleEl.textContent = handle;

    // Avatar según local
    if (avatarEl) {
      if (calendarState.currentLocalId === 'tencha') {
        avatarEl.src = '../assets/tencha/logo.png';
      } else {
        avatarEl.src = '../assets/kori-mark.png';
      }
    }

    // Status pill
    if (statusPillEl) {
      if (post.estado === 'aprobado') {
        statusPillEl.textContent = '🟢 Aprobado';
        statusPillEl.className = 'ig-post-status-pill badge-aprobado';
      } else if (post.estado === 'publicado') {
        statusPillEl.textContent = '🔵 Publicado';
        statusPillEl.className = 'ig-post-status-pill badge-publicado';
      } else if (post.estado === 'cambios') {
        statusPillEl.textContent = '🟠 Cambios Solicitados';
        statusPillEl.className = 'ig-post-status-pill badge-cambios';
      } else {
        statusPillEl.textContent = '🟡 Por Aprobar';
        statusPillEl.className = 'ig-post-status-pill badge-pendiente';
      }
    }

    // Caption unificado (el copy contiene el texto y los hashtags)
    let fullCopy = post.copy || '';
    if (post.hashtags && !fullCopy.includes(post.hashtags.trim())) {
      fullCopy = fullCopy ? `${fullCopy}\n\n${post.hashtags.trim()}` : post.hashtags.trim();
    }

    if (captionTextEl) captionTextEl.textContent = fullCopy;
    if (likesEl) likesEl.textContent = post.likesSimulados || '420';

    // Formato
    let formatLabel = '📷 Post';
    if (post.tipo === 'reel') formatLabel = '🎬 Reel';
    if (post.tipo === 'carrusel') formatLabel = '📑 Carrusel';

    // Sidebar info
    if (sideStatus) sideStatus.textContent = statusPillEl ? statusPillEl.textContent : post.estado;
    if (sideDate) sideDate.textContent = post.fecha || '';
    if (sideFormat) sideFormat.textContent = formatLabel;
    if (sideCopy) sideCopy.textContent = fullCopy || 'Sin texto asignado.';

    // Renderizado de Notas para Edición / Anotaciones del Cliente
    const notesContainer = document.getElementById('sidebar-notes-container');
    if (notesContainer) {
      const isSuper = calendarState.userRole === 'superadmin';
      const hasNote = Boolean(post.notas && post.notas.trim());

      if (hasNote) {
        notesContainer.innerHTML = `
          <div class="ig-notes-box has-note" id="sidebar-notes-box">
            <div class="ig-notes-header">
              <div class="ig-notes-title-wrap">
                <span class="ig-notes-pulse-dot"></span>
                <span class="ig-notes-title">${isSuper ? 'Nota para Edición (Cliente)' : 'Tus Anotaciones para Edición'}</span>
              </div>
              <button type="button" class="btn-clear-note" id="btn-clear-post-note" title="Marcar como corregida y eliminar nota">
                🗑️ Borrar nota (Corregida)
              </button>
            </div>
            <div class="ig-notes-text" id="ig-notes-text-display">${escapeHtml(post.notas)}</div>
            <div class="ig-notes-footer-actions">
              <button type="button" class="btn-edit-note" id="btn-edit-post-note">✏️ Modificar anotación</button>
            </div>
            <div class="ig-notes-inline-form" id="ig-notes-inline-form" style="display:none;">
              <textarea class="ig-notes-textarea" id="ig-notes-edit-textarea" placeholder="Escribe aquí las especificaciones o correcciones solicitadas..."></textarea>
              <div class="ig-notes-form-buttons">
                <button type="button" class="btn-cancel-note" id="btn-cancel-edit-note">Cancelar</button>
                <button type="button" class="btn-save-note" id="btn-save-inline-note">Guardar Anotación</button>
              </div>
            </div>
          </div>
        `;
      } else {
        notesContainer.innerHTML = `
          <div class="ig-notes-box no-note" id="sidebar-notes-box">
            <div class="ig-notes-header">
              <span class="ig-section-label" style="margin-bottom:0;">📝 Notas para Edición</span>
              <button type="button" class="btn-add-note-action" id="btn-add-post-note">
                + Agregar Anotación
              </button>
            </div>
            <div class="ig-notes-empty-hint" id="ig-notes-empty-hint">
              ${isSuper 
                ? 'El cliente no ha dejado observaciones para esta publicación.' 
                : '¿Necesitas ajustes en el video, foto o copy? Agrega tus notas aquí y Kori Films las corregirá.'}
            </div>
            <div class="ig-notes-inline-form" id="ig-notes-inline-form" style="display:none;">
              <textarea class="ig-notes-textarea" id="ig-notes-edit-textarea" placeholder="Escribe aquí las especificaciones, correcciones o detalles que deseas que Kori Films ajuste..."></textarea>
              <div class="ig-notes-form-buttons">
                <button type="button" class="btn-cancel-note" id="btn-cancel-edit-note">Cancelar</button>
                <button type="button" class="btn-save-note" id="btn-save-inline-note">Guardar Anotación</button>
              </div>
            </div>
          </div>
        `;
      }

      // Eventos de Notas
      const btnClearNote = document.getElementById('btn-clear-post-note');
      if (btnClearNote) {
        btnClearNote.addEventListener('click', (e) => {
          e.stopPropagation();
          if (confirm('¿Deseas marcar esta nota como corregida y eliminarla? Desaparecerá el aviso de nota del calendario.')) {
            post.notas = '';
            if (post.estado === 'cambios') {
              post.estado = isSuper ? 'aprobado' : 'pendiente';
            }
            savePost(post);
            renderCalendar();
            openInstagramPreview(postId);
            showCalendarToast('✓ Nota eliminada y marcada como corregida', 'success');
          }
        });
      }

      const inlineForm = document.getElementById('ig-notes-inline-form');
      const editTextarea = document.getElementById('ig-notes-edit-textarea');
      const emptyHint = document.getElementById('ig-notes-empty-hint');
      const btnAddNote = document.getElementById('btn-add-post-note');
      const btnEditNote = document.getElementById('btn-edit-post-note');
      const btnCancelEdit = document.getElementById('btn-cancel-edit-note');
      const btnSaveInline = document.getElementById('btn-save-inline-note');

      const showInlineForm = () => {
        if (inlineForm) {
          inlineForm.style.display = 'flex';
          if (editTextarea) {
            editTextarea.value = post.notas || '';
            editTextarea.focus();
          }
          if (emptyHint) emptyHint.style.display = 'none';
          if (btnAddNote) btnAddNote.style.display = 'none';
          if (btnEditNote) btnEditNote.style.display = 'none';
        }
      };

      if (btnAddNote) btnAddNote.addEventListener('click', showInlineForm);
      if (btnEditNote) btnEditNote.addEventListener('click', showInlineForm);

      if (btnCancelEdit) {
        btnCancelEdit.addEventListener('click', () => {
          if (inlineForm) inlineForm.style.display = 'none';
          if (emptyHint) emptyHint.style.display = 'block';
          if (btnAddNote) btnAddNote.style.display = 'inline-flex';
          if (btnEditNote) btnEditNote.style.display = 'inline-block';
        });
      }

      if (btnSaveInline) {
        btnSaveInline.addEventListener('click', () => {
          const val = (editTextarea ? editTextarea.value : '').trim();
          if (!val) {
            alert('Por favor ingresa alguna anotación o haz clic en Cancelar.');
            return;
          }
          post.notas = val;
          if (post.estado !== 'publicado') {
            post.estado = 'cambios';
          }
          savePost(post);
          renderCalendar();
          openInstagramPreview(postId);
          showCalendarToast('✓ Anotación guardada. Aparecerá el globito de nota en el calendario.', 'warning');
        });
      }
    }

    // Renderizado Multimedia según formato
    const archivos = post.archivos && post.archivos.length > 0 ? post.archivos : [{ url: '../assets/kori-mark.png', tipo: 'imagen' }];
    const isSingleVideoPost = post.tipo === 'reel' || (post.tipo === 'post' && archivos.length === 1 && archivos[0].tipo === 'video');

    mediaBox.className = `ig-media-box ${isSingleVideoPost ? 'aspect-reel' : 'aspect-post'}`;
    mediaBox.innerHTML = '';

    if (isSingleVideoPost) {
      const vid = archivos[0];
      let videoSrc = vid.url || '';
      // Si por error previo videoSrc apunta a una miniatura .webp o .jpg, descartarla como fuente de video
      if (videoSrc && (videoSrc.endsWith('.webp') || videoSrc.endsWith('.jpg') || videoSrc.endsWith('.png'))) {
        videoSrc = '';
      }
      const posterSrc = vid.thumb || createVideoPosterFallback(vid.name || post.titulo);

      mediaBox.innerHTML = `
        <div class="ig-reel-overlay-badge">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><polygon points="5 3 19 12 5 21 5 3"></polygon></svg>
          <span>Reel</span>
        </div>
        <div class="ig-reel-loading-spinner" id="ig-reel-spinner" style="display:none;"></div>
        <div class="ig-reel-play-overlay" id="ig-reel-play-icon">▶</div>
        <div class="ig-reel-missing-source" id="ig-reel-no-source" style="display:none;">
          <div class="reel-missing-card">
            <div class="reel-missing-icon">🎬</div>
            <div class="reel-missing-title">Video listo para reproducir</div>
            <div class="reel-missing-text">Selecciona el archivo de video (.mp4 / .mov) para reproducir este reel con movimiento y audio en tu pantalla:</div>
            <label class="btn-reel-upload-direct">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path><polyline points="17 8 12 3 7 8"></polyline><line x1="12" y1="3" x2="12" y2="15"></line></svg>
              <span>Vincular Video Original</span>
              <input type="file" id="input-direct-reel-video" accept="video/mp4,video/quicktime,video/webm,video/*" style="display:none;">
            </label>
          </div>
        </div>
        <video class="ig-media-video" id="ig-active-video" ${videoSrc ? `src="${videoSrc}"` : ''} poster="${posterSrc}" playsinline webkit-playsinline loop muted preload="auto"></video>
        <button type="button" class="ig-reel-sound-toggle" id="btn-toggle-sound" title="${calendarState.isReelMuted ? 'Activar Sonido' : 'Silenciar'}">
          <span id="sound-icon">${calendarState.isReelMuted ? '🔇' : '🔊'}</span>
        </button>
      `;

      const videoEl = mediaBox.querySelector('#ig-active-video');
      const soundBtn = mediaBox.querySelector('#btn-toggle-sound');
      const soundIcon = mediaBox.querySelector('#sound-icon');
      const playOverlay = mediaBox.querySelector('#ig-reel-play-icon');
      const spinner = mediaBox.querySelector('#ig-reel-spinner');
      const missingNotice = mediaBox.querySelector('#ig-reel-no-source');
      const directVideoInput = mediaBox.querySelector('#input-direct-reel-video');

      // Función para reproducir el video de forma robusta
      const startVideoPlayback = (sourceUrl) => {
        if (!videoEl || !sourceUrl) return;
        if (missingNotice) missingNotice.style.display = 'none';
        if (videoEl.src !== sourceUrl) {
          videoEl.src = sourceUrl;
          videoEl.load();
        }
        videoEl.muted = calendarState.isReelMuted;
        if (spinner) spinner.style.display = 'block';

        const p = videoEl.play();
        if (p !== undefined) {
          p.then(() => {
            if (spinner) spinner.style.display = 'none';
            if (playOverlay) playOverlay.classList.remove('visible');
          }).catch(() => {
            if (spinner) spinner.style.display = 'none';
            if (playOverlay) playOverlay.classList.add('visible');
          });
        }
      };

      // Si ya hay videoSrc o está en caché en memoria, reproducir de inmediato
      if (videoSrc) {
        if (videoSrc.startsWith('https://')) {
          const cacheKey = `url_${videoSrc}`;
          if (mediaBlobUrlCache.has(cacheKey)) {
            startVideoPlayback(mediaBlobUrlCache.get(cacheKey));
          } else {
            // Cargar el video completo en memoria para evitar cortes por Range 206 en fMP4 móviles
            if (spinner) spinner.style.display = 'block';
            fetch(videoSrc)
              .then(r => (r.ok ? r.blob() : null))
              .then(blob => {
                if (blob && blob.size > 0) {
                  const fullBlobUrl = URL.createObjectURL(blob);
                  mediaBlobUrlCache.set(cacheKey, fullBlobUrl);
                  startVideoPlayback(fullBlobUrl);
                } else {
                  startVideoPlayback(videoSrc);
                }
              })
              .catch(() => startVideoPlayback(videoSrc));
          }
        } else {
          startVideoPlayback(videoSrc);
        }
      } else if (vid.id && mediaBlobUrlCache.has(vid.id)) {
        const cachedUrl = mediaBlobUrlCache.get(vid.id);
        vid.url = cachedUrl;
        startVideoPlayback(cachedUrl);
      } else if (vid.id) {
        if (spinner) spinner.style.display = 'block';
        getMediaObjectUrl(vid.id).then(url => {
          if (url) {
            vid.url = url;
            startVideoPlayback(url);
          } else {
            if (spinner) spinner.style.display = 'none';
            if (missingNotice) missingNotice.style.display = 'flex';
          }
        }).catch(() => {
          if (spinner) spinner.style.display = 'none';
          if (missingNotice) missingNotice.style.display = 'flex';
        });
      } else {
        // Post sin archivo previo cargado
        if (missingNotice) missingNotice.style.display = 'flex';
      }

      // Manejar vinculación directa del archivo desde la previsualización
      if (directVideoInput) {
        directVideoInput.addEventListener('change', async (ev) => {
          const file = ev.target.files && ev.target.files[0];
          if (!file) return;
          if (spinner) spinner.style.display = 'block';
          if (missingNotice) missingNotice.style.display = 'none';

          const newMediaId = vid.id || ('media_' + Date.now() + '_' + Math.random().toString(36).substring(2, 7));
          const newObjectUrl = URL.createObjectURL(file);
          mediaBlobUrlCache.set(newMediaId, newObjectUrl);
          startVideoPlayback(newObjectUrl);
          showCalendarToast('⏳ Optimizando y subiendo video a la nube...', 'info');

          try {
            const { blob: uploadBlob, mimeType: uploadMime, compressed } = await compressVideoForWeb(file);
            const ext = compressed ? (uploadMime.includes('mp4') ? 'mp4' : 'webm') : (file.name.split('.').pop() || 'mp4');
            const uploadName = compressed ? file.name.replace(/\.[^.]+$/, '') + `_opt.${ext}` : file.name;
            const cloudVidUrl = await uploadMediaFileToCloud(
              uploadBlob,
              post.localId || calendarState.currentLocalId,
              post.id,
              uploadName,
              uploadMime
            );
            vid.id = newMediaId;
            vid.url = cloudVidUrl;
            vid.size = uploadBlob.size || file.size;
            vid.hasBlob = true;
            vid.name = file.name;
            savePost(post);
            startVideoPlayback(cloudVidUrl);
            const origMB = (file.size / (1024 * 1024)).toFixed(1);
            const finalMB = ((uploadBlob.size || file.size) / (1024 * 1024)).toFixed(1);
            showCalendarToast(
              compressed
                ? `✓ Video optimizado (${origMB} MB → ${finalMB} MB) y guardado en la nube`
                : `✓ Video guardado (${finalMB} MB) en la nube`,
              'success'
            );
          } catch (errUp) {
            console.warn('Error subiendo video a la nube, guardando respaldo local:', errUp);
            saveMediaBlob(newMediaId, file, { tipo: 'video', poster: posterSrc, name: file.name }).catch(() => {});
            vid.id = newMediaId;
            vid.url = newObjectUrl;
            vid.hasBlob = true;
            vid.name = file.name;
            savePost(post);
            showCalendarToast('✓ Video vinculado localmente', 'warning');
          } finally {
            if (spinner) spinner.style.display = 'none';
          }
        });
      }

      // Eventos del reproductor
      if (videoEl) {
        videoEl.addEventListener('playing', () => {
          if (spinner) spinner.style.display = 'none';
          if (playOverlay) playOverlay.classList.remove('visible');
        });
        videoEl.addEventListener('pause', () => {
          if (playOverlay) playOverlay.classList.add('visible');
        });
        videoEl.addEventListener('waiting', () => {
          if (spinner) spinner.style.display = 'block';
        });
        videoEl.addEventListener('error', () => {
          if (spinner) spinner.style.display = 'none';
          // Si falló la reproducción de la URL remota, intentar rescatar desde IndexedDB local
          if (vid && vid.id) {
            getMediaObjectUrl(vid.id).then(url => {
              if (url && url !== videoEl.src) {
                startVideoPlayback(url);
                return;
              }
              if (missingNotice) missingNotice.style.display = 'flex';
            }).catch(() => {
              if (missingNotice) missingNotice.style.display = 'flex';
            });
          } else {
            if (missingNotice) missingNotice.style.display = 'flex';
          }
        });

        // Click en la pantalla del video para pausar o reanudar
        const togglePlay = () => {
          if (!videoEl || !videoEl.src) return;
          if (videoEl.paused) {
            videoEl.play().catch(() => {});
          } else {
            videoEl.pause();
          }
        };

        videoEl.addEventListener('click', togglePlay);

        if (playOverlay) {
          playOverlay.style.pointerEvents = 'auto';
          playOverlay.style.cursor = 'pointer';
          playOverlay.addEventListener('click', (e) => {
            e.stopPropagation();
            togglePlay();
          });
        }
      }

      // Conmutar sonido con soporte para audio real
      if (soundBtn && videoEl) {
        soundBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          calendarState.isReelMuted = !calendarState.isReelMuted;
          videoEl.muted = calendarState.isReelMuted;
          soundIcon.textContent = calendarState.isReelMuted ? '🔇' : '🔊';
          soundBtn.title = calendarState.isReelMuted ? 'Activar Sonido' : 'Silenciar';
          if (!calendarState.isReelMuted) {
            videoEl.volume = 1.0;
            if (videoEl.paused) videoEl.play().catch(() => {});
          }
        });
      }

    } else if (post.tipo === 'carrusel') {
      const slidesHTML = archivos.map((item, idx) => `
        <div class="ig-carousel-slide" data-slide-idx="${idx}">
          ${item.tipo === 'video' ? `
            <div class="carousel-video-slide-wrap" style="position:relative; width:100%; height:100%;">
              <video ${(item.url && (item.url.endsWith('.mp4') || item.url.endsWith('.mov') || item.url.endsWith('.webm') || item.url.includes('/animacion') || /\.(mp4|mov|webm)(\?|#|$)/i.test(item.url))) ? `src="${item.url}"` : ''} poster="${item.thumb || ''}" playsinline webkit-playsinline loop muted preload="auto" data-media-id="${item.id || ''}" style="width:100%; height:100%; object-fit:cover; display:block;"></video>
              <div class="carousel-vid-indicator" style="position:absolute; top:12px; left:12px; background:rgba(0,0,0,0.65); backdrop-filter:blur(4px); color:#fff; padding:4px 8px; border-radius:12px; font-size:11px; z-index:3; display:flex; align-items:center; gap:4px; pointer-events:none;">
                <span>🎬 Video</span>
              </div>
            </div>
          ` : `
            <img src="${item.url || item.thumb || '../assets/kori-mark.png'}" alt="Slide">
          `}
        </div>
      `).join('');

      const dotsHTML = archivos.map((_, i) => `<span class="ig-dot ${i === 0 ? 'active' : ''}"></span>`).join('');

      mediaBox.innerHTML = `
        <div class="ig-carousel-counter" id="ig-carousel-counter">1/${archivos.length}</div>
        <div class="ig-carousel-slides-wrap" id="ig-slides-wrap">
          ${slidesHTML}
        </div>
        ${archivos.length > 1 ? `
          <button type="button" class="ig-carousel-arrow arrow-prev" id="btn-carousel-prev" style="display:none;">❮</button>
          <button type="button" class="ig-carousel-arrow arrow-next" id="btn-carousel-next">❯</button>
          <div class="ig-carousel-dots" id="ig-carousel-dots-wrap">${dotsHTML}</div>
        ` : ''}
      `;

      // Cargar videos de carrusel desde URL remota o memoria / IndexedDB
      mediaBox.querySelectorAll('video[data-media-id]').forEach(v => {
        const mediaId = v.dataset.mediaId;
        const rawAttr = (v.getAttribute('src') || '').trim();
        const isRealVideoSrc = rawAttr && (
          rawAttr.endsWith('.mp4') || 
          rawAttr.endsWith('.mov') || 
          rawAttr.endsWith('.webm') || 
          rawAttr.includes('/animacion') || 
          /\.(mp4|mov|webm)(\?|#|$)/i.test(rawAttr)
        );

        const loadAndPlayCarouselVid = (url) => {
          if (!v || !url) return;
          if (v.src !== url) {
            v.src = url;
            v.load();
          }
          v.muted = calendarState.isReelMuted;
          const parentSlide = v.closest('.ig-carousel-slide');
          const slideIdx = parentSlide ? parseInt(parentSlide.dataset.slideIdx, 10) : 0;
          if (slideIdx === calendarState.carouselSlideIndex) {
            v.play().catch(() => {});
          }
        };

        if (isRealVideoSrc) {
          loadAndPlayCarouselVid(rawAttr);
        } else if (mediaId && mediaBlobUrlCache.has(mediaId)) {
          loadAndPlayCarouselVid(mediaBlobUrlCache.get(mediaId));
        } else if (mediaId) {
          getMediaObjectUrl(mediaId).then(url => {
            if (url) {
              loadAndPlayCarouselVid(url);
              // Subir a la nube en segundo plano si aún no tenía URL pública
              getMediaBlob(mediaId).then(rec => {
                if (rec && (rec.blob || rec.buffer)) {
                  const b = rec.blob || new Blob([rec.buffer], { type: rec.mimeType || 'video/mp4' });
                  uploadMediaFileToCloud(b, post.localId || calendarState.currentLocalId, post.id, rec.name || 'video.mp4', b.type || 'video/mp4')
                    .then(cloudUrl => {
                      const matchArch = post.archivos && post.archivos.find(a => a.id === mediaId);
                      if (matchArch) {
                        matchArch.url = cloudUrl;
                        savePost(post);
                      }
                    }).catch(() => {});
                }
              }).catch(() => {});
            }
          });
        }

        // Tap en el video para alternar play/pausa
        v.addEventListener('click', () => {
          if (v.paused) {
            v.play().catch(() => {});
          } else {
            v.pause();
          }
        });
      });

      setupCarouselControls(archivos.length);

    } else {
      // Post simple (Foto)
      const img = archivos[0];
      const imgSrc = img.url || img.thumb || '../assets/kori-mark.png';
      mediaBox.innerHTML = `
        <img class="ig-media-img" src="${imgSrc}" alt="${post.titulo}" onerror="this.src='../assets/kori-mark.png'">
      `;
    }

    // Acciones disponibles en sidebar según Rol
    if (actionsContainer) {
      const isSuper = calendarState.userRole === 'superadmin';

      if (isSuper) {
        // Superadmin: Puede editar todo, aprobar, publicar o eliminar
        actionsContainer.innerHTML = `
          <button type="button" class="btn-approve-post" id="btn-action-approve">
            ✓ ${post.estado === 'aprobado' ? 'Aprobado ✓' : 'Aprobar Publicación'}
          </button>
          <button type="button" class="btn-edit-copy" id="btn-action-edit-all">
            ✏️ Editar Post Completo
          </button>
          ${post.tipo === 'reel' ? `
            <label class="btn-edit-copy" style="cursor:pointer; display:flex; align-items:center; justify-content:center; gap:6px; background:rgba(99,102,241,0.18); border-color:#6366f1; color:#c7d2fe;">
              📹 Cambiar / Re-subir Video
              <input type="file" id="btn-sidebar-replace-reel" accept="video/mp4,video/quicktime,video/webm,video/*" style="display:none;">
            </label>
          ` : ''}
          ${post.estado !== 'publicado' ? `
            <button type="button" class="btn-edit-copy" id="btn-action-publish" style="background:rgba(59,130,246,0.18); border-color:#3b82f6; color:#93c5fd;">
              🚀 Marcar como Publicado
            </button>
          ` : ''}
          <button type="button" class="btn-delete-post" id="btn-action-delete">
            🗑️ Eliminar Publicación
          </button>
        `;
      } else {
        // Cliente (admin_local): Puede aprobar, editar copy o solicitar cambios
        actionsContainer.innerHTML = `
          ${post.estado !== 'aprobado' ? `
            <button type="button" class="btn-approve-post" id="btn-action-approve">
              ✓ Aprobar Publicación
            </button>
          ` : `
            <div style="background:rgba(16,185,129,0.15); border:1px solid #10b981; color:#34d399; font-weight:700; text-align:center; padding:10px; border-radius:10px;">
              ✓ Esta publicación ya fue aprobada por el restaurante
            </div>
          `}
          <button type="button" class="btn-edit-copy" id="btn-action-edit-copy">
            ✏️ Editar Texto / Copy
          </button>
          <button type="button" class="btn-request-changes" id="btn-action-request-changes">
            💬 Solicitar Cambios a Kori Films
          </button>
        `;
      }

      // Conexión de handlers
      const btnApprove = document.getElementById('btn-action-approve');
      if (btnApprove) {
        btnApprove.addEventListener('click', () => {
          approvePost(postId);
        });
      }

      const btnEditCopy = document.getElementById('btn-action-edit-copy');
      if (btnEditCopy) {
        btnEditCopy.addEventListener('click', () => {
          openPostEditor(postId, null, true); // Modo sólo copy
        });
      }

      const btnEditAll = document.getElementById('btn-action-edit-all');
      if (btnEditAll) {
        btnEditAll.addEventListener('click', () => {
          openPostEditor(postId, null, false); // Modo completo
        });
      }

      const btnSidebarReplaceReel = document.getElementById('btn-sidebar-replace-reel');
      if (btnSidebarReplaceReel) {
        btnSidebarReplaceReel.addEventListener('change', async (ev) => {
          const file = ev.target.files && ev.target.files[0];
          if (!file) return;
          const vid = (post.archivos && post.archivos[0]) || {};
          const newMediaId = vid.id || ('media_' + Date.now() + '_' + Math.random().toString(36).substring(2, 7));
          const newObjectUrl = URL.createObjectURL(file);
          mediaBlobUrlCache.set(newMediaId, newObjectUrl);
          vid.id = newMediaId;
          vid.url = newObjectUrl;
          vid.hasBlob = true;
          vid.name = file.name;
          post.archivos = [vid];
          savePost(post);
          renderCalendar();
          openInstagramPreview(postId);
          showCalendarToast('⏳ Optimizando y subiendo video a la nube...', 'info');

          try {
            const { blob: uploadBlob, mimeType: uploadMime, compressed } = await compressVideoForWeb(file);
            const ext = compressed ? (uploadMime.includes('mp4') ? 'mp4' : 'webm') : (file.name.split('.').pop() || 'mp4');
            const uploadName = compressed ? file.name.replace(/\.[^.]+$/, '') + `_opt.${ext}` : file.name;
            const cloudVidUrl = await uploadMediaFileToCloud(
              uploadBlob,
              post.localId || calendarState.currentLocalId,
              post.id,
              uploadName,
              uploadMime
            );
            vid.url = cloudVidUrl;
            vid.size = uploadBlob.size || file.size;
            savePost(post);
            const origMB = (file.size / (1024 * 1024)).toFixed(1);
            const finalMB = ((uploadBlob.size || file.size) / (1024 * 1024)).toFixed(1);
            showCalendarToast(
              compressed
                ? `✓ Video optimizado (${origMB} MB → ${finalMB} MB) y guardado en la nube`
                : `✓ Video guardado (${finalMB} MB) en la nube`,
              'success'
            );
          } catch (errUp) {
            console.warn('Error subiendo video a la nube:', errUp);
            saveMediaBlob(newMediaId, file, { tipo: 'video', name: file.name }).catch(() => {});
          }
        });
      }

      const btnReqChanges = document.getElementById('btn-action-request-changes');
      if (btnReqChanges) {
        btnReqChanges.addEventListener('click', () => {
          const form = document.getElementById('ig-notes-inline-form');
          const textarea = document.getElementById('ig-notes-edit-textarea');
          if (form) {
            form.style.display = 'flex';
            if (textarea) {
              textarea.value = post.notas || '';
              textarea.focus();
            }
            const emptyHint = document.getElementById('ig-notes-empty-hint');
            if (emptyHint) emptyHint.style.display = 'none';
            const btnAdd = document.getElementById('btn-add-post-note');
            if (btnAdd) btnAdd.style.display = 'none';
            const btnEdit = document.getElementById('btn-edit-post-note');
            if (btnEdit) btnEdit.style.display = 'none';
          } else {
            const notes = prompt('Ingresa los cambios o comentarios que deseas solicitar a Kori Films:', post.notas || '');
            if (notes !== null) {
              requestChanges(postId, notes);
            }
          }
        });
      }

      const btnPublish = document.getElementById('btn-action-publish');
      if (btnPublish) {
        btnPublish.addEventListener('click', () => {
          publishPost(postId);
        });
      }

      const btnDelete = document.getElementById('btn-action-delete');
      if (btnDelete) {
        btnDelete.addEventListener('click', () => {
          if (confirm(`¿Estás seguro de que deseas eliminar la publicación "${post.titulo}"?`)) {
            deletePost(postId);
            closeInstagramPreview();
            renderCalendar();
            showCalendarToast('Publicación eliminada correctamente', 'info');
          }
        });
      }
    }

    modal.classList.remove('hidden');
    if (!window.history.state || window.history.state.kfcModal !== 'instagram-preview') {
      window.history.pushState({ kfcModal: 'instagram-preview', postId: postId }, '', '#post-' + postId);
    }
  }

  function setupCarouselControls(totalSlides) {
    const wrap = document.getElementById('ig-slides-wrap');
    const prevBtn = document.getElementById('btn-carousel-prev');
    const nextBtn = document.getElementById('btn-carousel-next');
    const counter = document.getElementById('ig-carousel-counter');
    const dotsWrap = document.getElementById('ig-carousel-dots-wrap');

    if (!wrap) return;

    const updateCarousel = () => {
      wrap.style.transform = `translateX(-${calendarState.carouselSlideIndex * 100}%)`;
      if (counter) counter.textContent = `${calendarState.carouselSlideIndex + 1}/${totalSlides}`;
      if (prevBtn) prevBtn.style.display = calendarState.carouselSlideIndex > 0 ? 'flex' : 'none';
      if (nextBtn) nextBtn.style.display = calendarState.carouselSlideIndex < totalSlides - 1 ? 'flex' : 'none';

      if (dotsWrap) {
        const dots = dotsWrap.querySelectorAll('.ig-dot');
        dots.forEach((dot, idx) => {
          dot.classList.toggle('active', idx === calendarState.carouselSlideIndex);
        });
      }

      // Reproducir el video del slide activo y pausar los otros slides
      wrap.querySelectorAll('.ig-carousel-slide').forEach((slide, idx) => {
        const vid = slide.querySelector('video');
        if (vid) {
          if (idx === calendarState.carouselSlideIndex) {
            vid.muted = calendarState.isReelMuted;
            vid.play().catch(() => {});
          } else {
            vid.pause();
          }
        }
      });
    };

    if (prevBtn) {
      prevBtn.addEventListener('click', () => {
        if (calendarState.carouselSlideIndex > 0) {
          calendarState.carouselSlideIndex--;
          updateCarousel();
        }
      });
    }

    if (nextBtn) {
      nextBtn.addEventListener('click', () => {
        if (calendarState.carouselSlideIndex < totalSlides - 1) {
          calendarState.carouselSlideIndex++;
          updateCarousel();
        }
      });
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

  let isProgrammaticModalClose = false;

  function closeInstagramPreview(fromPopState = false) {
    const modal = document.getElementById('instagram-post-preview-modal');
    if (modal) {
      modal.classList.add('hidden');
      modal.querySelectorAll('video').forEach(v => {
        try {
          v.pause();
          v.removeAttribute('src');
          v.load();
        } catch (_) {}
      });
    }

    const calModal = document.getElementById('instagram-calendar-modal');
    if (!calModal || calModal.classList.contains('hidden')) {
      unlockBackgroundScroll();
    }

    if (!fromPopState && window.history.state && window.history.state.kfcModal === 'instagram-preview') {
      isProgrammaticModalClose = true;
      window.history.back();
    }
  }

  // ==============================================================================
  // ACCIONES DE APROBACIÓN Y CAMBIOS
  // ==============================================================================

  function approvePost(postId) {
    const post = getLocalPosts().find(p => p.id === postId);
    if (!post) return;

    const now = Date.now();
    post.estado = 'aprobado';
    post.aprobadoPor = calendarState.userEmail || (calendarState.userRole === 'superadmin' ? 'superadmin' : 'admin_local');
    post.aprobadoFecha = now;
    post.modificadoFecha = now;

    savePost(post);
    renderCalendar();
    openInstagramPreview(postId);
    showCalendarToast('¡Publicación aprobada exitosamente! ✓', 'success');
  }

  function requestChanges(postId, notes) {
    const post = getLocalPosts().find(p => p.id === postId);
    if (!post) return;

    post.estado = 'cambios';
    post.notas = notes;
    post.modificadoFecha = Date.now();

    savePost(post);
    renderCalendar();
    openInstagramPreview(postId);
    showCalendarToast('Cambios solicitados enviados a Kori Films 💬', 'warning');
  }

  function deletePostNote(postId) {
    const post = getLocalPosts().find(p => p.id === postId);
    if (!post) return;

    post.notas = '';
    if (post.estado === 'cambios') {
      post.estado = calendarState.userRole === 'superadmin' ? 'aprobado' : 'pendiente';
    }
    post.modificadoFecha = Date.now();

    savePost(post);
    renderCalendar();
    openInstagramPreview(postId);
    showCalendarToast('✓ Nota eliminada y marcada como corregida', 'success');
  }

  function publishPost(postId) {
    const post = getLocalPosts().find(p => p.id === postId);
    if (!post) return;

    post.estado = 'publicado';
    post.modificadoFecha = Date.now();
    savePost(post);
    renderCalendar();
    openInstagramPreview(postId);
    showCalendarToast('Marcado como Publicado en Instagram 🚀', 'success');
  }

  // ==============================================================================
  // EDITOR / CREADOR DE POST
  // ==============================================================================

  let tempUploadedMedia = [];

  function openPostEditor(postId = null, prefillDate = null, onlyCopyMode = false) {
    const modal = document.getElementById('instagram-post-editor-modal');
    if (!modal) return;

    lockBackgroundScroll();

    const idInput = document.getElementById('edit-post-id');
    const titleInput = document.getElementById('editor-post-title');
    const dateInput = document.getElementById('editor-post-date');
    const copyInput = document.getElementById('editor-post-copy');
    const statusSelect = document.getElementById('editor-post-status-select');
    const urlsInput = document.getElementById('editor-media-urls-manual');
    const modalTitle = document.getElementById('editor-modal-title');

    // Grupos que se pueden ocultar en modo "Sólo Copy"
    const groupFormat = document.getElementById('group-format-picker');
    const groupTitle = document.getElementById('group-post-title');
    const groupSchedule = document.getElementById('group-post-schedule');
    const groupMedia = document.getElementById('group-post-media');
    const groupStatus = document.getElementById('group-post-status');
    const groupNotas = document.getElementById('group-post-notas');
    const notasInput = document.getElementById('editor-post-notas');
    const btnClearEditorNotes = document.getElementById('btn-clear-editor-notes');

    tempUploadedMedia = [];

    if (onlyCopyMode) {
      if (modalTitle) modalTitle.textContent = 'Editar Texto y Copy del Post';
      if (groupFormat) groupFormat.style.display = 'none';
      if (groupTitle) groupTitle.style.display = 'none';
      if (groupSchedule) groupSchedule.style.display = 'none';
      if (groupMedia) groupMedia.style.display = 'none';
      if (groupStatus) groupStatus.style.display = 'none';
      if (groupNotas) groupNotas.style.display = 'none';
    } else {
      if (modalTitle) modalTitle.textContent = postId ? 'Editar Publicación' : 'Programar Nuevo Contenido';
      if (groupFormat) groupFormat.style.display = 'block';
      if (groupTitle) groupTitle.style.display = 'block';
      if (groupSchedule) groupSchedule.style.display = 'block';
      if (groupMedia) groupMedia.style.display = 'block';
      if (groupStatus) groupStatus.style.display = calendarState.userRole === 'superadmin' ? 'block' : 'none';
      if (groupNotas) groupNotas.style.display = 'block';
    }

    if (postId) {
      const post = getLocalPosts().find(p => p.id === postId);
      if (post) {
        if (idInput) idInput.value = post.id;
        if (titleInput) titleInput.value = post.titulo || '';
        if (dateInput) dateInput.value = post.fecha || '';
        if (copyInput) {
          let copyVal = post.copy || '';
          if (post.hashtags && !copyVal.includes(post.hashtags.trim())) {
            copyVal = copyVal ? `${copyVal}\n\n${post.hashtags.trim()}` : post.hashtags.trim();
          }
          copyInput.value = copyVal;
        }
        if (statusSelect) statusSelect.value = post.estado || 'pendiente';
        if (notasInput) notasInput.value = post.notas || '';

        if (btnClearEditorNotes) {
          btnClearEditorNotes.style.display = (post.notas && post.notas.trim()) ? 'inline-block' : 'none';
          btnClearEditorNotes.onclick = () => {
            if (confirm('¿Deseas borrar esta nota y marcarla como corregida?')) {
              if (notasInput) notasInput.value = '';
              btnClearEditorNotes.style.display = 'none';
            }
          };
        }

        // Formato activo
        document.querySelectorAll('.format-choice-btn').forEach(btn => {
          btn.classList.toggle('active', btn.dataset.format === (post.tipo || 'post'));
        });

        // Archivos
        if (post.archivos && Array.isArray(post.archivos)) {
          tempUploadedMedia = cleanInvalidMediaItems(post.archivos);
          // Restaurar URLs de video en memoria desde mediaBlobUrlCache o IndexedDB
          tempUploadedMedia.forEach(m => {
            if (m.tipo === 'video' && m.id && (!m.url || m.url.endsWith('.webp') || m.url.endsWith('.jpg'))) {
              if (mediaBlobUrlCache.has(m.id)) {
                m.url = mediaBlobUrlCache.get(m.id);
              } else {
                getMediaObjectUrl(m.id).then(u => {
                  if (u) m.url = u;
                });
              }
            }
          });
          renderMediaThumbnails();
          if (urlsInput) {
            // SOLO URLs externas HTTP/HTTPS reales, NUNCA poner cadenas Base64 en el input de texto
            const externalUrls = tempUploadedMedia
              .filter(a => a.url && (a.url.startsWith('http://') || a.url.startsWith('https://')))
              .map(a => a.url);
            urlsInput.value = externalUrls.join(', ');
          }
        }
      }
    } else {
      // Nuevo post: verificar si hay un borrador guardado para no perder nada tras recargar
      let draft = null;
      try {
        const savedDraft = localStorage.getItem(DRAFT_KEY);
        if (savedDraft) draft = JSON.parse(savedDraft);
      } catch (_) {}

      if (idInput) idInput.value = '';
      if (titleInput) titleInput.value = (draft && draft.titulo) || '';
      if (dateInput) dateInput.value = (draft && draft.fecha) || prefillDate || new Date().toISOString().split('T')[0];
      if (copyInput) copyInput.value = (draft && draft.copy) || '';
      if (statusSelect) statusSelect.value = 'pendiente';
      if (urlsInput) urlsInput.value = '';
      if (notasInput) notasInput.value = '';
      if (btnClearEditorNotes) btnClearEditorNotes.style.display = 'none';

      const draftFormat = (draft && draft.tipo) || 'post';
      document.querySelectorAll('.format-choice-btn').forEach(btn => {
        btn.classList.toggle('active', btn.dataset.format === draftFormat);
      });

      tempUploadedMedia = [];
      renderMediaThumbnails();

      const progressContainer = document.getElementById('media-upload-progress-container');
      if (progressContainer) progressContainer.classList.add('hidden');
      isUploadingMedia = false;

      if (draft && (draft.titulo || draft.copy)) {
        showCalendarToast('Borrador previo recuperado automáticamente 📝', 'info');
      }
    }

    modal.classList.remove('hidden');
    if (!window.history.state || window.history.state.kfcModal !== 'post-editor') {
      window.history.pushState({ kfcModal: 'post-editor', postId: postId || null }, '', '#editor');
    }
  }

  function closePostEditor(fromPopState = false) {
    const modal = document.getElementById('instagram-post-editor-modal');
    if (modal) modal.classList.add('hidden');

    const calModal = document.getElementById('instagram-calendar-modal');
    if (!calModal || calModal.classList.contains('hidden')) {
      unlockBackgroundScroll();
    }

    if (!fromPopState && window.history.state && window.history.state.kfcModal === 'post-editor') {
      isProgrammaticModalClose = true;
      window.history.back();
    }
  }

  // Extraer fotograma representativo del video para póster y miniatura con fallback ultra-rápido
  function extractVideoPoster(file) {
    return new Promise((resolve) => {
      let resolved = false;
      const finish = (posterUrl) => {
        if (!resolved) {
          resolved = true;
          resolve(posterUrl || createVideoPosterFallback(file.name));
        }
      };

      // Si el navegador no decodifica en 800ms, usar póster canvas generado sin trabar la interfaz
      const timer = setTimeout(() => {
        finish(createVideoPosterFallback(file.name));
      }, 900);

      try {
        const video = document.createElement('video');
        const url = URL.createObjectURL(file);
        video.src = url;
        video.muted = true;
        video.playsInline = true;
        video.preload = 'auto';

        video.onloadeddata = () => {
          try {
            video.currentTime = Math.min(0.5, (video.duration || 1) / 2);
          } catch (_) {
            clearTimeout(timer);
            finish();
          }
        };

        video.onseeked = () => {
          clearTimeout(timer);
          try {
            let width = video.videoWidth || 640;
            let height = video.videoHeight || 800;
            const maxDim = 800;
            if (width > maxDim || height > maxDim) {
              if (width > height) {
                height = Math.round((height * maxDim) / width);
                width = maxDim;
              } else {
                width = Math.round((width * maxDim) / height);
                height = maxDim;
              }
            }
            const canvas = document.createElement('canvas');
            canvas.width = width;
            canvas.height = height;
            const ctx = canvas.getContext('2d');
            ctx.drawImage(video, 0, 0, width, height);
            const poster = canvas.toDataURL('image/webp', 0.8);
            finish(poster);
          } catch (err) {
            finish();
          }
        };

        video.onerror = () => {
          clearTimeout(timer);
          finish();
        };

        video.load();
      } catch (e) {
        clearTimeout(timer);
        finish();
      }
    });
  }

  // Reducir y optimizar imagen a calidad web ligera (max 1080px, WebP 80%)
  function compressImageToWebQuality(file, maxDimension = 1080, quality = 0.8) {
    const cfg = window.KFCCompression?.getSettings(calendarState.currentLocalId || 'tencha');
    if (cfg) {
      if (cfg.imageBypass) {
        return new Promise((resolve) => {
          const reader = new FileReader();
          reader.onload = (ev) => resolve({ url: ev.target.result, tipo: 'imagen' });
          reader.onerror = () => resolve({ url: '../assets/kori-mark.png', tipo: 'imagen' });
          reader.readAsDataURL(file);
        });
      }
      maxDimension = cfg.imageMaxDim > 0 ? cfg.imageMaxDim : 99999;
      quality = cfg.imageQuality || quality;
    }
    return new Promise((resolve) => {
      const img = new Image();
      const reader = new FileReader();
      reader.onload = (event) => {
        img.onload = () => {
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
          ctx.drawImage(img, 0, 0, width, height);

          const compressedDataUrl = canvas.toDataURL('image/webp', quality);
          resolve({
            url: compressedDataUrl,
            tipo: 'imagen'
          });
        };
        img.onerror = () => {
          resolve({ url: event.target.result, tipo: 'imagen' });
        };
        img.src = event.target.result;
      };
      reader.onerror = () => resolve({ url: '../assets/kori-mark.png', tipo: 'imagen' });
      reader.readAsDataURL(file);
    });
  }

  // Comprimir video pesado en el navegador (Canvas + MediaRecorder con audio) para respetar tope de 50 MB y ahorrar espacio
  async function compressVideoForWeb(fileOrBlob, onProgress) {
    const MAX_NO_COMPRESS = 8 * 1024 * 1024; // 8 MB
    if (!fileOrBlob || fileOrBlob.size <= MAX_NO_COMPRESS) {
      return { blob: fileOrBlob, mimeType: fileOrBlob?.type || 'video/mp4', compressed: false };
    }

    if (typeof MediaRecorder === 'undefined') {
      return { blob: fileOrBlob, mimeType: fileOrBlob.type || 'video/mp4', compressed: false };
    }

    const mimeCandidates = [
      'video/mp4;codecs=avc1.42E01E,mp4a.40.2',
      'video/mp4',
      'video/webm;codecs=vp8,opus',
      'video/webm'
    ];
    const selectedMime = mimeCandidates.find((m) => MediaRecorder.isTypeSupported(m));
    if (!selectedMime) {
      return { blob: fileOrBlob, mimeType: fileOrBlob.type || 'video/mp4', compressed: false };
    }

    return new Promise((resolve) => {
      const objUrl = URL.createObjectURL(fileOrBlob);
      const video = document.createElement('video');
      video.src = objUrl;
      video.playsInline = true;
      video.preload = 'auto';
      video.crossOrigin = 'anonymous';
      video.style.position = 'fixed';
      video.style.left = '-9999px';
      video.style.top = '-9999px';
      video.style.width = '1px';
      video.style.height = '1px';
      document.body.appendChild(video);

      let audioCtx = null;
      let recorder = null;
      let rafId = null;
      let fallbackInterval = null;
      let finished = false;
      const MAX_DURATION_SEC = 60;

      const cleanup = () => {
        if (rafId) cancelAnimationFrame(rafId);
        if (fallbackInterval) clearInterval(fallbackInterval);
        try { video.pause(); } catch (_) {}
        try { video.remove(); } catch (_) {}
        try { URL.revokeObjectURL(objUrl); } catch (_) {}
        if (audioCtx) {
          try { audioCtx.close(); } catch (_) {}
        }
      };

      const failFallback = () => {
        if (finished) return;
        finished = true;
        cleanup();
        resolve({ blob: fileOrBlob, mimeType: fileOrBlob.type || 'video/mp4', compressed: false });
      };

      // Timeout de seguridad (máximo 150s)
      const safetyTimer = setTimeout(failFallback, 150000);

      video.onerror = () => {
        clearTimeout(safetyTimer);
        failFallback();
      };

      video.onloadedmetadata = async () => {
        try {
          const srcW = video.videoWidth || 720;
          const srcH = video.videoHeight || 1280;
          const maxShort = 540;
          let outW = srcW;
          let outH = srcH;
          if (Math.min(srcW, srcH) > maxShort) {
            const scale = maxShort / Math.min(srcW, srcH);
            outW = Math.round(srcW * scale);
            outH = Math.round(srcH * scale);
          }
          // Asegurar dimensiones pares para códecs H.264 / VP8
          outW = outW % 2 === 0 ? outW : outW - 1;
          outH = outH % 2 === 0 ? outH : outH - 1;

          const canvas = document.createElement('canvas');
          canvas.width = outW;
          canvas.height = outH;
          const ctx = canvas.getContext('2d');

          if (typeof canvas.captureStream !== 'function') {
            clearTimeout(safetyTimer);
            failFallback();
            return;
          }

          const canvasStream = canvas.captureStream(24);
          const combinedTracks = [...canvasStream.getVideoTracks()];

          // Capturar pista de audio sin reproducirla por los parlantes
          try {
            const AudioCtx = window.AudioContext || window.webkitAudioContext;
            if (AudioCtx) {
              audioCtx = new AudioCtx();
              const source = audioCtx.createMediaElementSource(video);
              const dest = audioCtx.createMediaStreamDestination();
              source.connect(dest);
              dest.stream.getAudioTracks().forEach((t) => combinedTracks.push(t));
            }
          } catch (_) {}

          const finalStream = new MediaStream(combinedTracks);
          const chunks = [];
          const videoCfg = window.KFCCompression?.getSettings(calendarState.currentLocalId || 'tencha');
          const vBitrate = (videoCfg && videoCfg.videoBitrate) ? videoCfg.videoBitrate : 1400000;
          recorder = new MediaRecorder(finalStream, {
            mimeType: selectedMime,
            videoBitsPerSecond: vBitrate,
            audioBitsPerSecond: 96000
          });

          recorder.ondataavailable = (ev) => {
            if (ev.data && ev.data.size > 0) chunks.push(ev.data);
          };

          recorder.onstop = () => {
            clearTimeout(safetyTimer);
            if (finished) return;
            finished = true;
            const cleanMime = selectedMime.split(';')[0];
            const outBlob = new Blob(chunks, { type: cleanMime });
            cleanup();
            if (outBlob.size > 0 && outBlob.size < fileOrBlob.size) {
              resolve({ blob: outBlob, mimeType: cleanMime, compressed: true });
            } else {
              resolve({ blob: fileOrBlob, mimeType: fileOrBlob.type || 'video/mp4', compressed: false });
            }
          };

          const stopRecordingSafely = () => {
            if (recorder && recorder.state !== 'inactive') {
              try { recorder.stop(); } catch (_) {}
            }
          };

          const effectiveDuration = Math.min(video.duration || MAX_DURATION_SEC, MAX_DURATION_SEC);

          const renderStep = () => {
            if (finished || video.paused || video.ended) return;
            if (video.currentTime >= MAX_DURATION_SEC) {
              try { video.pause(); } catch (_) {}
              stopRecordingSafely();
              return;
            }
            ctx.drawImage(video, 0, 0, outW, outH);
            if (onProgress && effectiveDuration > 0) {
              const pct = Math.min(99, Math.round((video.currentTime / effectiveDuration) * 100));
              onProgress(`Optimizando video (${pct}%)...`);
            }
          };

          const drawLoop = () => {
            if (finished || video.paused || video.ended) return;
            renderStep();
            rafId = requestAnimationFrame(drawLoop);
          };

          video.onended = stopRecordingSafely;

          // Iniciar sin timeslice (recorder.start()) para evitar MP4 fragmentado cada 500ms
          recorder.start();
          if (audioCtx && audioCtx.state === 'suspended') {
            await audioCtx.resume().catch(() => {});
          }
          await video.play();
          // Respaldo de intervalo por si la pestaña pierde foco durante la compresión
          fallbackInterval = setInterval(renderStep, 42);
          drawLoop();
        } catch (err) {
          clearTimeout(safetyTimer);
          failFallback();
        }
      };
    });
  }

  let heavyVideoOptRunning = false;
  async function autoOptimizeHeavyCloudVideos() {
    if (heavyVideoOptRunning || calendarState.userRole !== 'superadmin') return;
    heavyVideoOptRunning = true;
    try {
      const client = getSupabaseClient();
      if (!client || !client.storage) return;
      const snapshot = getAllPosts();
      let modified = false;
      const MAX_CLOUD_VIDEO_BYTES = 12 * 1024 * 1024; // > 12 MB

      for (let p = 0; p < snapshot.length; p++) {
        const post = snapshot[p];
        if (!post.archivos || !Array.isArray(post.archivos)) continue;
        for (let a = 0; a < post.archivos.length; a++) {
          const arch = post.archivos[a];
          if (
            arch.tipo === 'video' &&
            arch.url &&
            arch.url.startsWith(`${CLOUD_API_URL}/storage/v1/object/public/media/`) &&
            !arch.url.includes('_opt.') &&
            Number(arch.size || 0) > MAX_CLOUD_VIDEO_BYTES
          ) {
            try {
              const resp = await fetch(arch.url);
              if (!resp.ok) continue;
              const origBlob = await resp.blob();
              const { blob: optBlob, mimeType, compressed } = await compressVideoForWeb(origBlob);
              if (!compressed || optBlob.size >= origBlob.size) continue;

              const ext = mimeType.includes('mp4') ? 'mp4' : 'webm';
              const baseName = (arch.name || 'video').replace(/\.[^.]+$/, '') + `_opt.${ext}`;
              const newUrl = await uploadMediaFileToCloud(optBlob, post.localId || 'tencha', post.id, baseName, mimeType);

              // Eliminar el archivo pesado anterior de Supabase Storage para liberar espacio
              const prefix = `${CLOUD_API_URL}/storage/v1/object/public/media/`;
              const oldStoragePath = arch.url.substring(prefix.length);
              if (oldStoragePath && newUrl !== arch.url) {
                await client.storage.from('media').remove([oldStoragePath]).catch(() => {});
              }

              // Re-leer la lista fresca para no pisar posts creados o editados mientras se comprimía
              if (patchPostMediaSafely(post.id, a, arch.id, { url: newUrl, size: optBlob.size })) {
                modified = true;
              }
            } catch (eOpt) {
              console.warn('No se pudo optimizar video en nube:', eOpt);
            }
          }
        }
      }

      if (modified) {
        await syncCalendarCloud('push', true);
        renderCalendar();
        showCalendarToast('✓ Videos antiguos optimizados para ahorrar espacio en Supabase', 'success');
      }
    } catch (_) {
    } finally {
      heavyVideoOptRunning = false;
    }
  }

  // Procesar un archivo individual (video o foto) con subida a Supabase Storage
  async function processSingleMediaFile(file, onProgress) {
    const isVideo = file.type && file.type.startsWith('video') || /\.(mp4|mov|webm|m4v)$/i.test(file.name);
    const mediaId = 'media_' + Date.now() + '_' + Math.random().toString(36).substring(2, 7);
    const objectUrl = URL.createObjectURL(file);
    mediaBlobUrlCache.set(mediaId, objectUrl);

    const localId = calendarState.currentLocalId || 'tencha';
    const targetPostId = (document.getElementById('edit-post-id')?.value || '').trim() || ('post_' + Date.now());

    if (isVideo) {
      if (onProgress) onProgress('Generando póster...');
      const poster = await extractVideoPoster(file);
      let cloudPosterUrl = poster;
      if (poster && poster.startsWith('data:image/')) {
        try {
          const posterBlob = dataURLToBlob(poster);
          if (posterBlob) {
            cloudPosterUrl = await uploadMediaFileToCloud(posterBlob, localId, targetPostId, 'poster.webp', 'image/webp');
          }
        } catch (_) {}
      }

      if (onProgress) onProgress('Optimizando video para web...');
      const { blob: uploadBlob, mimeType: uploadMime, compressed } = await compressVideoForWeb(file, onProgress);

      if (uploadBlob.size > 49 * 1024 * 1024) {
        showCalendarToast('⚠️ El video supera los 50 MB permitidos por Supabase. Expórtalo más liviano.', 'warning');
      }

      if (onProgress) onProgress('Subiendo video al servidor...');
      let cloudVidUrl = '';
      try {
        const ext = compressed ? (uploadMime.includes('mp4') ? 'mp4' : 'webm') : (file.name.split('.').pop() || 'mp4');
        const uploadName = compressed
          ? file.name.replace(/\.[^.]+$/, '') + `_opt.${ext}`
          : file.name;
        cloudVidUrl = await uploadMediaFileToCloud(uploadBlob, localId, targetPostId, uploadName, uploadMime);
      } catch (errUp) {
        console.warn('Fallo al subir video a Supabase Storage, fallback local:', errUp);
        cloudVidUrl = objectUrl;
      }

      // Guardar también en IndexedDB asíncronamente como respaldo
      saveMediaBlob(mediaId, uploadBlob, { tipo: 'video', poster: cloudPosterUrl || poster, name: file.name }).catch(() => {});

      if (onProgress) onProgress('Listo ✓');
      return {
        id: mediaId,
        tipo: 'video',
        url: cloudVidUrl || objectUrl,
        thumb: cloudPosterUrl || poster,
        name: file.name,
        size: uploadBlob.size || file.size,
        hasBlob: true,
        status: 'ready'
      };
    } else {
      if (onProgress) onProgress('Optimizando foto a WebP...');
      const { blob: compressedBlob, type: compType } = await compressImageToWebQualityBlob(file);

      if (onProgress) onProgress('Subiendo foto al servidor...');
      let cloudImgUrl = '';
      try {
        const ext = compType === 'image/webp' ? 'foto.webp' : 'foto.jpg';
        cloudImgUrl = await uploadMediaFileToCloud(compressedBlob, localId, targetPostId, ext, compType);
      } catch (errUp) {
        console.warn('Fallo al subir foto a Supabase Storage, fallback local:', errUp);
        const compressed = await compressImageToWebQuality(file);
        cloudImgUrl = compressed.url;
      }

      saveMediaBlob(mediaId, compressedBlob, { tipo: 'imagen', poster: cloudImgUrl, name: file.name }).catch(() => {});

      if (onProgress) onProgress('Listo ✓');
      return {
        id: mediaId,
        tipo: 'imagen',
        url: cloudImgUrl,
        thumb: cloudImgUrl,
        name: file.name,
        size: compressedBlob.size || file.size,
        hasBlob: true,
        status: 'ready'
      };
    }
  }

  function formatBytesShort(bytes) {
    const b = Number(bytes || 0);
    if (b >= 1024 * 1024) return `${(b / (1024 * 1024)).toFixed(1)} MB`;
    if (b >= 1024) return `${Math.round(b / 1024)} KB`;
    return `${b} B`;
  }

  // Actualizar la interfaz visual de progreso de subida
  function updateUploadProgressUI(percent, label, files) {
    const container = document.getElementById('media-upload-progress-container');
    const labelEl = document.getElementById('upload-progress-label');
    const pctEl = document.getElementById('upload-progress-percentage');
    const fillEl = document.getElementById('upload-progress-bar-fill');
    const listEl = document.getElementById('upload-progress-files-list');

    if (!container) return;

    container.classList.remove('hidden');
    if (labelEl) labelEl.textContent = label || 'Procesando archivos...';
    if (pctEl) pctEl.textContent = `${Math.min(100, Math.round(percent))}%`;
    if (fillEl) fillEl.style.width = `${Math.min(100, percent)}%`;

    if (listEl && files && files.length > 0) {
      listEl.innerHTML = files.map(f => {
        const sizeLabel = f.finalSize
          ? (f.finalSize < f.size
              ? `${formatBytesShort(f.size)} → <strong style="color:#6ee7b7;">${formatBytesShort(f.finalSize)}</strong>`
              : `<strong style="color:#6ee7b7;">${formatBytesShort(f.finalSize)}</strong>`)
          : formatBytesShort(f.size);
        return `
        <div class="upload-file-item">
          <span class="upload-file-name" title="${f.name}">
            ${f.type && f.type.startsWith('video') ? '🎬' : '🖼️'} ${f.name}
            <span style="color:#94a3b8; font-size:0.72rem; margin-left:4px;">(${sizeLabel})</span>
          </span>
          <span class="upload-file-status status-${f.status || 'loading'}" style="${f.status === 'done' ? 'color:#34d399; font-weight:700;' : ''}">
            ${f.statusText || 'Procesando...'}
          </span>
        </div>
      `;
      }).join('');
    }
  }

  async function handleMediaUpload(e) {
    const rawFiles = Array.from(e.target.files || []);
    if (!rawFiles || rawFiles.length === 0) return;

    const filesState = rawFiles.map(f => ({
      file: f,
      name: f.name,
      size: f.size,
      finalSize: null,
      type: f.type,
      status: 'loading',
      statusText: 'Iniciando...'
    }));

    activeUploadFilesState = filesState;
    isUploadingMedia = true;
    updateUploadProgressUI(20, 'Preparando archivos multimedia...', filesState);

    const totalFiles = rawFiles.length;

    for (let i = 0; i < totalFiles; i++) {
      const fItem = filesState[i];
      const isVideo = fItem.type && fItem.type.startsWith('video') || /\.(mp4|mov|webm|m4v)$/i.test(fItem.name);
      fItem.status = 'optimizing';
      fItem.statusText = isVideo ? 'Generando miniatura...' : 'Optimizando WebP...';

      const progressPct = Math.round(((i + 0.4) / totalFiles) * 75) + 20;
      updateUploadProgressUI(progressPct, `Procesando ${i + 1} de ${totalFiles}...`, filesState);

      try {
        const processed = await processSingleMediaFile(fItem.file, (status) => {
          fItem.statusText = status;
          updateUploadProgressUI(progressPct, `Procesando ${i + 1} de ${totalFiles}...`, filesState);
        });

        tempUploadedMedia.push(processed);
        fItem.finalSize = processed.size || fItem.size;
        const wasCompressed = fItem.finalSize < fItem.size;
        fItem.status = 'done';
        fItem.statusText = wasCompressed
          ? `✓ Optimizado (${formatBytesShort(fItem.finalSize)})`
          : `✓ Listo (${formatBytesShort(fItem.finalSize)})`;
        renderMediaThumbnails();
      } catch (err) {
        console.error('Error procesando archivo:', err);
        const isVid = fItem.type && fItem.type.startsWith('video') || /\.(mp4|mov|webm|m4v)$/i.test(fItem.name);
        const objUrl = URL.createObjectURL(fItem.file);
        tempUploadedMedia.push({
          id: 'media_err_' + Date.now(),
          tipo: isVid ? 'video' : 'imagen',
          url: objUrl,
          thumb: isVid ? createVideoPosterFallback(fItem.name) : objUrl,
          name: fItem.name,
          size: fItem.size,
          status: 'ready'
        });
        fItem.finalSize = fItem.size;
        fItem.status = 'done';
        fItem.statusText = `✓ Listo (${formatBytesShort(fItem.size)})`;
        renderMediaThumbnails();
      }
    }

    isUploadingMedia = false;
    updateUploadProgressUI(100, '✓ ¡Archivos procesados y listos!', filesState);

    setTimeout(() => {
      const container = document.getElementById('media-upload-progress-container');
      if (container && !isUploadingMedia) {
        container.classList.add('hidden');
      }
    }, 6500);

    if (e.target) e.target.value = '';
  }

  let draggedThumbIndex = null;

  function renderMediaThumbnails() {
    const strip = document.getElementById('editor-media-thumbnails');
    const hintBox = document.getElementById('carousel-reorder-hint-box');
    if (!strip) return;

    if (tempUploadedMedia.length === 0) {
      strip.innerHTML = '';
      if (hintBox) hintBox.style.display = 'none';
      return;
    }

    // Auto-activar formato reel si hay 1 solo video, o carrusel si hay más de 1 archivo
    if (tempUploadedMedia.length === 1 && tempUploadedMedia[0].tipo === 'video') {
      const activeBtn = document.querySelector('.format-choice-btn.active');
      const reelBtn = document.querySelector('.format-choice-btn[data-format="reel"]');
      if (activeBtn && activeBtn.dataset.format === 'post' && reelBtn) {
        document.querySelectorAll('.format-choice-btn').forEach(b => b.classList.remove('active'));
        reelBtn.classList.add('active');
      }
      if (hintBox) hintBox.style.display = 'none';
    } else if (tempUploadedMedia.length > 1) {
      const activeBtn = document.querySelector('.format-choice-btn.active');
      const carruselBtn = document.querySelector('.format-choice-btn[data-format="carrusel"]');
      if (activeBtn && activeBtn.dataset.format === 'post' && carruselBtn) {
        document.querySelectorAll('.format-choice-btn').forEach(b => b.classList.remove('active'));
        carruselBtn.classList.add('active');
      }
      if (hintBox) {
        hintBox.style.display = 'block';
        hintBox.innerHTML = `
          <div class="carousel-reorder-hint">
            <span>⇄ <strong>Arrastra</strong> las miniaturas para cambiar el orden del carrusel</span>
            <span class="carousel-count-badge">${tempUploadedMedia.length} archivos</span>
          </div>
        `;
      }
    } else {
      if (hintBox) hintBox.style.display = 'none';
    }

    strip.innerHTML = tempUploadedMedia.map((m, idx) => `
      <div class="editor-draggable-thumb" draggable="true" data-media-index="${idx}" title="Arrastra para cambiar el orden (Posición ${idx + 1})">
        <div class="thumb-order-badge">${idx + 1}</div>
        ${m.tipo === 'video' ? `
          <img src="${m.thumb || '../assets/kori-mark.png'}" class="media-thumb-item" alt="Video Thumbnail" onerror="this.src='../assets/kori-mark.png'">
          <span class="thumb-video-badge">🎬 ${m.size ? `✓ ${formatBytesShort(m.size)}` : 'Video'}</span>
        ` : `
          <img src="${m.thumb || m.url || '../assets/kori-mark.png'}" class="media-thumb-item" alt="Thumb" onerror="this.src='../assets/kori-mark.png'">
          ${m.size ? `<span class="thumb-video-badge" style="background:rgba(16,185,129,0.85); color:#052e16;">✓ ${formatBytesShort(m.size)}</span>` : ''}
        `}
        <div class="thumb-reorder-buttons">
          ${idx > 0 ? `
            <button type="button" class="btn-nudge-order btn-nudge-left" onclick="window.ContentCalendar.moveMediaItem(${idx}, ${idx - 1})" title="Mover hacia atrás">‹</button>
          ` : ''}
          ${idx < tempUploadedMedia.length - 1 ? `
            <button type="button" class="btn-nudge-order btn-nudge-right" onclick="window.ContentCalendar.moveMediaItem(${idx}, ${idx + 1})" title="Mover hacia adelante">›</button>
          ` : ''}
        </div>
        <button type="button" class="btn-remove-thumb" onclick="window.ContentCalendar.removeMediaItem(${idx})" title="Eliminar archivo">✕</button>
      </div>
    `).join('');

    // Eventos nativos de Drag & Drop para reordenar archivos
    const thumbEls = strip.querySelectorAll('.editor-draggable-thumb');
    thumbEls.forEach(thumbEl => {
      thumbEl.addEventListener('dragstart', (e) => {
        draggedThumbIndex = parseInt(thumbEl.dataset.mediaIndex, 10);
        thumbEl.classList.add('is-dragging');
        e.dataTransfer.effectAllowed = 'move';
        e.dataTransfer.setData('text/plain', String(draggedThumbIndex));
      });

      thumbEl.addEventListener('dragend', () => {
        thumbEl.classList.remove('is-dragging');
        strip.querySelectorAll('.editor-draggable-thumb').forEach(el => el.classList.remove('drag-over'));
        draggedThumbIndex = null;
      });

      thumbEl.addEventListener('dragover', (e) => {
        e.preventDefault();
        e.dataTransfer.dropEffect = 'move';
        const targetIdx = parseInt(thumbEl.dataset.mediaIndex, 10);
        if (draggedThumbIndex !== null && draggedThumbIndex !== targetIdx) {
          thumbEl.classList.add('drag-over');
        }
      });

      thumbEl.addEventListener('dragleave', () => {
        thumbEl.classList.remove('drag-over');
      });

      thumbEl.addEventListener('drop', (e) => {
        e.preventDefault();
        thumbEl.classList.remove('drag-over');
        const targetIdx = parseInt(thumbEl.dataset.mediaIndex, 10);
        if (draggedThumbIndex !== null && targetIdx !== undefined && !isNaN(targetIdx) && draggedThumbIndex !== targetIdx) {
          reorderMediaItems(draggedThumbIndex, targetIdx);
        }
      });
    });
  }

  function reorderMediaItems(fromIndex, toIndex) {
    if (fromIndex < 0 || fromIndex >= tempUploadedMedia.length || toIndex < 0 || toIndex >= tempUploadedMedia.length) return;
    const [moved] = tempUploadedMedia.splice(fromIndex, 1);
    tempUploadedMedia.splice(toIndex, 0, moved);
    renderMediaThumbnails();
    showCalendarToast(`✓ Archivo movido a la posición ${toIndex + 1} del carrusel`, 'info');
  }

  function handleSavePostForm(e) {
    e.preventDefault();

    const idInput = document.getElementById('edit-post-id');
    const titleInput = document.getElementById('editor-post-title');
    const dateInput = document.getElementById('editor-post-date');
    const copyInput = document.getElementById('editor-post-copy');
    const statusSelect = document.getElementById('editor-post-status-select');
    const urlsInput = document.getElementById('editor-media-urls-manual');
    const notasInput = document.getElementById('editor-post-notas');
    const existingPost = getLocalPosts().find(p => p.id === ((idInput && idInput.value.trim()) || ''));

    const activeFormatBtn = document.querySelector('.format-choice-btn.active');
    let format = activeFormatBtn ? activeFormatBtn.dataset.format : 'post';

    const postId = (idInput && idInput.value.trim()) || ('post_' + Date.now() + '_' + Math.random().toString(36).substring(2, 6));

    // Si ingresaron URLs manuales, combinarlas (SOLO URLs externas válidas http:// o https://)
    if (urlsInput && urlsInput.value.trim()) {
      const urls = urlsInput.value
        .split(',')
        .map(s => s.trim())
        .filter(s => s.startsWith('http://') || s.startsWith('https://'));
      urls.forEach(u => {
        if (!tempUploadedMedia.some(m => m.url === u)) {
          tempUploadedMedia.push({
            id: 'url_' + Date.now() + '_' + Math.random().toString(36).substring(2, 6),
            url: u,
            thumb: u.endsWith('.mp4') ? '../assets/kori-mark.png' : u,
            tipo: u.endsWith('.mp4') ? 'video' : 'imagen'
          });
        }
      });
      urlsInput.value = '';
    }

    tempUploadedMedia = cleanInvalidMediaItems(tempUploadedMedia);
    if (format === 'post' && tempUploadedMedia.length === 1 && tempUploadedMedia[0].tipo === 'video') {
      format = 'reel';
    }

    const isBackground = isUploadingMedia;

    if (tempUploadedMedia.length === 0 && !isBackground) {
      tempUploadedMedia.push({
        url: 'https://tenchamatcheria.com/productos/02-creaciones-de-matcha/01-yuzu-coco/foto.webp',
        thumb: 'https://tenchamatcheria.com/productos/02-creaciones-de-matcha/01-yuzu-coco/foto.webp',
        tipo: 'imagen'
      });
    }

    const postObj = {
      id: postId,
      localId: calendarState.currentLocalId,
      tipo: format,
      titulo: (titleInput && titleInput.value.trim()) || 'Publicación Instagram',
      fecha: dateInput ? dateInput.value : '',
      hora: '18:30',
      copy: copyInput ? copyInput.value.trim() : '',
      hashtags: '',
      notas: (notasInput ? notasInput.value.trim() : (existingPost ? existingPost.notas : '')) || '',
      estado: statusSelect ? statusSelect.value : 'pendiente',
      archivos: [...tempUploadedMedia],
      backgroundProcessing: isBackground,
      modificadoFecha: Date.now()
    };

    savePost(postObj);
    clearEditorDraft();
    closePostEditor();
    renderCalendar();

    if (isBackground) {
      showCalendarToast('⏳ Guardando en segundo plano... Tus archivos se están procesando sin interrumpir tu navegación.', 'warning');

      // Monitoreo en segundo plano hasta finalizar la optimización y guardado
      const checkInterval = setInterval(() => {
        if (!isUploadingMedia) {
          clearInterval(checkInterval);
          const all = getAllPosts();
          const target = all.find(p => p.id === postId);
          if (target) {
            target.archivos = tempUploadedMedia.length > 0 ? [...tempUploadedMedia] : target.archivos;
            target.backgroundProcessing = false;
            savePost(target);
            renderCalendar();
            if (calendarState.selectedPostId === postId) {
              openInstagramPreview(postId);
            }
            showCalendarToast(`✓ Archivos de "${target.titulo}" procesados y guardados correctamente.`, 'success');
          }
        }
      }, 500);
      return;
    }

    // Si estaba abierto el preview, actualizarlo
    if (calendarState.selectedPostId === postId) {
      openInstagramPreview(postId);
    }

    showCalendarToast('¡Contenido guardado exitosamente! ✓', 'success');
  }

  // Notificación Toast liviana
  function showCalendarToast(msg, type = 'info') {
    const toast = document.createElement('div');
    toast.className = `toast toast-${type} toast-visible`;
    toast.style.position = 'fixed';
    toast.style.bottom = '24px';
    toast.style.right = '24px';
    toast.style.zIndex = '9999';
    toast.style.background = type === 'success' ? '#059669' : (type === 'warning' ? '#d97706' : '#4f46e5');
    toast.style.color = '#fff';
    toast.style.padding = '12px 20px';
    toast.style.borderRadius = '10px';
    toast.style.boxShadow = '0 10px 25px rgba(0,0,0,0.5)';
    toast.style.fontWeight = '700';
    toast.style.fontSize = '0.9rem';
    toast.textContent = msg;

    document.body.appendChild(toast);
    setTimeout(() => {
      toast.style.opacity = '0';
      toast.style.transition = 'opacity 0.3s ease';
      setTimeout(() => toast.remove(), 300);
    }, 3200);
  }

  // ==============================================================================
  // GESTIÓN DE NAVEGACIÓN Y HISTORIAL (GESTO ATRÁS EN MÓVIL)
  // ==============================================================================
  let popstateHandlerInstalled = false;
  function installPopstateHandler() {
    if (popstateHandlerInstalled) return;
    popstateHandlerInstalled = true;

    window.addEventListener('popstate', (e) => {
      if (isProgrammaticModalClose) {
        isProgrammaticModalClose = false;
        const calModal = document.getElementById('instagram-calendar-modal');
        if (calModal && (window.location.hash === '#calendario' || window.history.state?.kfcModal === 'calendar')) {
          calModal.classList.remove('hidden');
        }
        return;
      }

      const currentState = e.state || window.history.state;
      const previewModal = document.getElementById('instagram-post-preview-modal');
      const isPreviewOpen = previewModal && !previewModal.classList.contains('hidden');

      const editorModal = document.getElementById('instagram-post-editor-modal');
      const isEditorOpen = editorModal && !editorModal.classList.contains('hidden');

      const calModal = document.getElementById('instagram-calendar-modal');
      const isCalOpen = calModal && !calModal.classList.contains('hidden');

      // Si el historial regresó a '#calendario', cerrar ventanas hijas pero NUNCA el calendario
      if ((currentState && currentState.kfcModal === 'calendar') || window.location.hash === '#calendario') {
        if (isPreviewOpen) closeInstagramPreview(true);
        if (isEditorOpen) closePostEditor(true);
        if (calModal) calModal.classList.remove('hidden');
        return;
      }

      if (isPreviewOpen) {
        // Al deslizar o presionar Atrás desde el post, cerrar SOLO el visor de Instagram y mantener el calendario
        closeInstagramPreview(true);
        return;
      }

      if (isEditorOpen) {
        // Al deslizar o presionar Atrás desde el editor, cerrar SOLO el editor y mantener el calendario
        closePostEditor(true);
        return;
      }

      if (isCalOpen) {
        // Al presionar Atrás desde el propio calendario, cerrar el calendario
        closeCalendar(true);
      }
    });
  }

  // ==============================================================================
  // API PÚBLICA DEL MÓDULO
  // ==============================================================================

  function openCalendar(options = {}) {
    ensureModalsDOM();
    installPopstateHandler();

    let targetLocalId = options.localId;
    let targetLocalName = options.localName;

    if (!targetLocalId) {
      const urlParams = new URLSearchParams(window.location.search);
      targetLocalId = urlParams.get('local');
    }

    if (!targetLocalId) {
      try {
        const session = JSON.parse(localStorage.getItem('kfc_active_session') || '{}');
        targetLocalId = session.localId || 'tencha';
        targetLocalName = targetLocalName || session.nombreLocal || 'Tencha Matchería';
      } catch (_) {
        targetLocalId = 'tencha';
      }
    }

    calendarState.currentLocalId = targetLocalId || 'tencha';
    if (targetLocalName) {
      calendarState.currentLocalName = targetLocalName;
    } else if (calendarState.currentLocalId === 'tencha') {
      calendarState.currentLocalName = 'Tencha Matchería';
    } else {
      calendarState.currentLocalName = calendarState.currentLocalId.toUpperCase();
    }

    // Obtener handle de Instagram estimado según el local
    if (calendarState.currentLocalId === 'tencha') {
      calendarState.currentLocalHandle = 'tencha.matcheria';
    } else {
      calendarState.currentLocalHandle = (calendarState.currentLocalId || 'cliente').toLowerCase().replace(/[^a-z0-9]/g, '.');
    }

    // Rol y usuario
    try {
      const session = JSON.parse(localStorage.getItem('kfc_active_session') || '{}');
      calendarState.userRole = session.rol || (options.userRole || 'admin_local');
      calendarState.userEmail = session.email || options.userEmail || '';
    } catch (_) {
      calendarState.userRole = options.userRole || 'admin_local';
    }

    const modal = document.getElementById('instagram-calendar-modal');
    if (modal) {
      // Posicionar inicialmente en el mes que tenga contenido si el mes actual está vacío
      if (!calendarState.hasExplicitlyNavigatedMonth) {
        const posts = getLocalPosts(calendarState.currentLocalId);
        if (posts.length > 0) {
          const curYear = calendarState.currentDate.getFullYear();
          const curMonth = calendarState.currentDate.getMonth();
          const curPadMonth = String(curMonth + 1).padStart(2, '0');
          const curMonthPrefix = `${curYear}-${curPadMonth}`;
          const hasPostsInCurMonth = posts.some(p => p.fecha && p.fecha.startsWith(curMonthPrefix));

          if (!hasPostsInCurMonth) {
            const sorted = [...posts].sort((a, b) => (b.fecha || '').localeCompare(a.fecha || ''));
            if (sorted[0] && sorted[0].fecha) {
              const parts = sorted[0].fecha.split('-');
              if (parts.length >= 2) {
                const targetY = parseInt(parts[0], 10);
                const targetM = parseInt(parts[1], 10) - 1;
                if (!isNaN(targetY) && !isNaN(targetM)) {
                  calendarState.currentDate = new Date(targetY, targetM, 1);
                }
              }
            }
          }
        }
      }

      modal.classList.remove('hidden');
      lockBackgroundScroll();
      renderCalendar();
      if (!window.history.state || window.history.state.kfcModal !== 'calendar') {
        window.history.pushState({ kfcModal: 'calendar' }, '', '#calendario');
      }
      try {
        syncCalendarCloud('pull', true).then(() => {
          autoMigrateLocalMediaToCloud();
          autoOptimizeHeavyCloudVideos();
        });
      } catch (_) {}
    }
  }

  // Generación y descarga en PDF del resumen de la grilla mensual (Exclusivo Superadmin)
  function exportGridToPDF() {
    const date = calendarState.currentDate;
    const year = date.getFullYear();
    const month = date.getMonth();
    const monthNames = [
      'Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio',
      'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'
    ];
    const monthName = monthNames[month];

    const posts = getLocalPosts(calendarState.currentLocalId);
    const pad = (n) => String(n).padStart(2, '0');
    const monthPrefix = `${year}-${pad(month + 1)}`;
    const monthPosts = posts
      .filter(p => p.fecha && p.fecha.startsWith(monthPrefix))
      .sort((a, b) => (a.fecha > b.fecha ? 1 : -1));

    if (monthPosts.length === 0) {
      showCalendarToast('No hay publicaciones en este mes para generar el PDF', 'warning');
      return;
    }

    const localName = calendarState.currentLocalName || 'Cliente';
    const total = monthPosts.length;
    const aprobados = monthPosts.filter(p => p.estado === 'aprobado').length;
    const pendientes = monthPosts.filter(p => p.estado === 'pendiente' || p.estado === 'cambios').length;
    const publicados = monthPosts.filter(p => p.estado === 'publicado').length;

    const printWindow = window.open('', '_blank');
    if (!printWindow) {
      alert('Por favor permite ventanas emergentes en tu navegador para descargar el PDF de la grilla.');
      return;
    }

    const rowsHTML = monthPosts.map(p => {
      let formatLabel = '📷 Post (Feed)';
      if (p.tipo === 'reel') formatLabel = '🎬 Reel (9:16)';
      if (p.tipo === 'carrusel') formatLabel = '📑 Carrusel';

      let statusBadge = '<span style="background:#fef3c7; color:#92400e; padding:3px 9px; border-radius:99px; font-weight:700; font-size:11px;">🟡 Por Aprobar</span>';
      if (p.estado === 'aprobado') {
        statusBadge = '<span style="background:#d1fae5; color:#065f46; padding:3px 9px; border-radius:99px; font-weight:700; font-size:11px;">🟢 Aprobado</span>';
      } else if (p.estado === 'publicado') {
        statusBadge = '<span style="background:#dbeafe; color:#1e40af; padding:3px 9px; border-radius:99px; font-weight:700; font-size:11px;">🔵 Publicado</span>';
      } else if (p.estado === 'cambios') {
        statusBadge = '<span style="background:#ffedd5; color:#9a3412; padding:3px 9px; border-radius:99px; font-weight:700; font-size:11px;">🟠 Cambios</span>';
      }

      const firstMedia = p.archivos && p.archivos[0] ? (p.archivos[0].thumb || p.archivos[0].url) : '';

      return `
        <tr style="border-bottom: 1px solid #e2e8f0; page-break-inside: avoid;">
          <td style="padding: 12px; font-weight: 700; font-size: 13px; color: #1e293b; white-space: nowrap;">
            ${p.fecha}
          </td>
          <td style="padding: 12px; text-align: center; width: 75px;">
            ${firstMedia ? `<img src="${firstMedia}" style="width: 60px; height: 60px; object-fit: cover; border-radius: 8px; border: 1px solid #cbd5e1;">` : '<span style="font-size:11px; color:#94a3b8;">Sin foto</span>'}
          </td>
          <td style="padding: 12px; font-size: 12px; font-weight: 600; color: #334155; white-space: nowrap;">
            ${formatLabel}
          </td>
          <td style="padding: 12px; font-size: 12px; color: #1e293b; line-height: 1.45;">
            <div style="font-weight: 700; margin-bottom: 4px; color: #0f172a;">${p.titulo || 'Publicación'}</div>
            <div style="white-space: pre-wrap; color: #475569; font-size: 11.5px; max-height: 120px; overflow: hidden;">${p.copy || ''}</div>
            ${p.hashtags && !(p.copy || '').includes(p.hashtags.trim()) ? `<div style="color: #0284c7; font-size: 11px; margin-top: 4px; font-weight: 500;">${p.hashtags}</div>` : ''}
          </td>
          <td style="padding: 12px; text-align: center; white-space: nowrap;">
            ${statusBadge}
          </td>
        </tr>
      `;
    }).join('');

    printWindow.document.write(`
      <!DOCTYPE html>
      <html lang="es">
      <head>
        <meta charset="UTF-8">
        <title>Grilla_Instagram_${localName.replace(/\\s+/g, '_')}_${monthName}_${year}</title>
        <style>
          @page { size: A4 landscape; margin: 10mm; }
          body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif; color: #0f172a; margin: 0; padding: 20px; background: #fff; }
          .header-report { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 2px solid #0f172a; padding-bottom: 12px; margin-bottom: 16px; }
          .brand-title { font-size: 18px; font-weight: 800; letter-spacing: 0.05em; color: #0f172a; text-transform: uppercase; }
          .brand-sub { font-size: 12px; color: #64748b; margin-top: 2px; }
          .report-info { text-align: right; }
          .report-client { font-size: 18px; font-weight: 800; color: #0284c7; }
          .report-period { font-size: 13px; font-weight: 600; color: #334155; margin-top: 2px; }
          .stats-bar { display: flex; gap: 12px; margin-bottom: 16px; }
          .stat-card { flex: 1; background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; padding: 10px 14px; }
          .stat-num { font-size: 20px; font-weight: 800; color: #0f172a; }
          .stat-lbl { font-size: 11px; text-transform: uppercase; letter-spacing: 0.04em; color: #64748b; font-weight: 700; margin-top: 2px; }
          table { width: 100%; border-collapse: collapse; font-size: 12px; }
          th { background: #f1f5f9; color: #475569; font-weight: 700; text-align: left; padding: 10px 12px; border-bottom: 2px solid #cbd5e1; font-size: 11px; text-transform: uppercase; letter-spacing: 0.04em; }
          .footer-note { margin-top: 20px; font-size: 11px; color: #94a3b8; text-align: center; border-top: 1px solid #e2e8f0; padding-top: 10px; }
          @media print {
            body { padding: 0; }
            .no-print { display: none !important; }
          }
        </style>
      </head>
      <body>
        <div class="no-print" style="margin-bottom: 16px; display: flex; gap: 10px; align-items: center;">
          <button onclick="window.print()" style="background: #0284c7; color: #fff; border: none; padding: 8px 18px; border-radius: 6px; font-weight: 700; font-size: 13px; cursor: pointer;">🖨️ Guardar como PDF / Imprimir</button>
          <button onclick="window.close()" style="background: #e2e8f0; color: #334155; border: none; padding: 8px 14px; border-radius: 6px; font-weight: 600; font-size: 13px; cursor: pointer;">Cerrar</button>
          <span style="font-size: 12px; color: #64748b; margin-left: 8px;">En la ventana de impresión, selecciona 'Guardar como PDF' en Destino.</span>
        </div>

        <div class="header-report">
          <div>
            <div class="brand-title">Kori Films Control</div>
            <div class="brand-sub">Gestor de Contenido & Planificación de Redes Sociales</div>
          </div>
          <div class="report-info">
            <div class="report-client">${localName}</div>
            <div class="report-period">Grilla de Contenido • ${monthName} ${year}</div>
          </div>
        </div>

        <div class="stats-bar">
          <div class="stat-card">
            <div class="stat-num">${total}</div>
            <div class="stat-lbl">Total Publicaciones</div>
          </div>
          <div class="stat-card">
            <div class="stat-num" style="color: #059669;">${aprobados}</div>
            <div class="stat-lbl">Aprobadas por el Local</div>
          </div>
          <div class="stat-card">
            <div class="stat-num" style="color: #d97706;">${pendientes}</div>
            <div class="stat-lbl">Por Aprobar / Cambios</div>
          </div>
          <div class="stat-card">
            <div class="stat-num" style="color: #2563eb;">${publicados}</div>
            <div class="stat-lbl">Publicadas</div>
          </div>
        </div>

        <table>
          <thead>
            <tr>
              <th style="width: 100px;">Fecha</th>
              <th style="width: 80px; text-align: center;">Miniatura</th>
              <th style="width: 130px;">Formato</th>
              <th>Contenido & Copy</th>
              <th style="width: 110px; text-align: center;">Estado</th>
            </tr>
          </thead>
          <tbody>
            ${rowsHTML}
          </tbody>
        </table>

        <div class="footer-note">
          Documento generado por Kori Films Control el ${new Date().toLocaleDateString('es-CL')} • Los archivos originales en alta calidad son conservados en Google Drive para su publicación final.
        </div>
      </body>
      </html>
    `);
    printWindow.document.close();
    setTimeout(() => {
      printWindow.focus();
    }, 250);
  }

  function closeCalendar(fromPopState = false) {
    const modal = document.getElementById('instagram-calendar-modal');
    if (modal) modal.classList.add('hidden');
    unlockBackgroundScroll();
    closeInstagramPreview(true);
    closePostEditor(true);

    if (!fromPopState && window.history.state && window.history.state.kfcModal === 'calendar') {
      window.history.back();
    }
  }

  // Exportar al objeto global
  window.ContentCalendar = {
    open: openCalendar,
    close: closeCalendar,
    openPreview: openInstagramPreview,
    openEditor: openPostEditor,
    exportPDF: exportGridToPDF,
    approvePost,
    requestChanges,
    deletePostNote,
    moveMediaItem: reorderMediaItems,
    removeMediaItem: (idx) => {
      tempUploadedMedia.splice(idx, 1);
      tempUploadedMedia = cleanInvalidMediaItems(tempUploadedMedia);
    if (format === 'post' && tempUploadedMedia.length === 1 && tempUploadedMedia[0].tipo === 'video') {
      format = 'reel';
    }
      renderMediaThumbnails();
      const urlsInput = document.getElementById('editor-media-urls-manual');
      if (urlsInput) {
        const externalUrls = tempUploadedMedia
          .filter(a => a.url && (a.url.startsWith('http://') || a.url.startsWith('https://')))
          .map(a => a.url);
        urlsInput.value = externalUrls.join(', ');
      }
    }
  };

  // Helper global para onclick en HTML
  window.openInstagramCalendar = (localId, localName) => {
    openCalendar({ localId, localName });
  };

  // Pre-inicializar modales en el DOM y verificar auto-apertura por URL
  let autoRefreshInterval = null;
  function initCalendarModule() {
    ensureModalsDOM();
    try {
      setTimeout(() => {
        syncCalendarCloud('pull', true).then(() => {
          autoMigrateLocalMediaToCloud();
        });
      }, 300);
    } catch (_) {}

    // Refresco automático en segundo plano mientras el calendario esté abierto (como la carta)
    if (!autoRefreshInterval) {
      autoRefreshInterval = setInterval(() => {
        const modal = document.getElementById('instagram-calendar-modal');
        if (modal && !modal.classList.contains('hidden')) {
          syncCalendarCloud('pull', true);
        }
      }, 15000);
    }

    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) {
        const modal = document.getElementById('instagram-calendar-modal');
        if (modal && !modal.classList.contains('hidden')) {
          syncCalendarCloud('pull', true);
        }
      }
    });
    try {
      const urlParams = new URLSearchParams(window.location.search);
      const isAutoOpen = urlParams.get('gestor') === '1' || 
                         urlParams.get('gestor') === 'true' || 
                         urlParams.get('tab') === 'gestor' || 
                         urlParams.get('calendario') === '1' ||
                         window.location.hash === '#gestor' || 
                         window.location.hash === '#calendario';
      if (isAutoOpen) {
        setTimeout(() => {
          openCalendar();
        }, 150);
      }
    } catch (_) {}
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initCalendarModule);
  } else {
    initCalendarModule();
  }

})();
