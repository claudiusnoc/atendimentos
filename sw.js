// Tempest Vision — Service Worker. Cache real e seguro.
// - tempest-vision-shell-v2: shell (HTML/JS/CSS) em network-first com fallback offline.
// - Ícones, fontes e áudio: cache-first com revalidação (stale-while-revalidate).
// - Nunca intercepta nem cacheia /api/ nem supabase.co, nem métodos diferentes de GET.
const SHELL_CACHE = 'tempest-vision-shell-v2';
const OFFLINE_SHELL = '/index.html';

const BLOCKED_PATH = '/api/';
const BLOCKED_HOST = 'supabase.co';

const SHELL_EXTENSIONS = ['.html', '.css', '.js'];
const ASSET_EXTENSIONS = ['.png', '.jpg', '.jpeg', '.webp', '.svg', '.gif', '.ico',
  '.woff', '.woff2', '.ttf', '.otf', '.mp3', '.wav', '.m4a', '.aac'];

function extension(url) {
  const path = url.pathname;
  const dot = path.lastIndexOf('.');
  return dot === -1 ? '' : path.slice(dot).toLowerCase();
}

function isBlocked(url) {
  return url.pathname.startsWith(BLOCKED_PATH) || url.hostname.endsWith(BLOCKED_HOST);
}

function isShellRequest(url) {
  const ext = extension(url);
  return !ext || SHELL_EXTENSIONS.includes(ext);
}

function isAssetRequest(url) {
  return ASSET_EXTENSIONS.includes(extension(url));
}

self.addEventListener('install', () => self.skipWaiting());

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((names) =>
      Promise.all(names
        .filter((name) => name !== SHELL_CACHE)
        .map((name) => caches.delete(name)))
    ).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  const url = new URL(request.url);

  // Somente GET, mesma origem e nunca API nem Supabase.
  if (request.method !== 'GET' || url.origin !== self.location.origin || isBlocked(url)) {
    return;
  }

  // Ícones, fontes e áudio: cache-first com revalidação em segundo plano.
  if (isAssetRequest(url)) {
    event.respondWith(
      caches.open(SHELL_CACHE).then((cache) =>
        cache.match(request).then((cached) => {
          const network = fetch(request).then((response) => {
            if (response.ok) {
              cache.put(request, response.clone());
            }
            return response;
          }, () => null);
          return cached || network.then((response) => response || cached);
        })
      )
    );
    return;
  }

  // HTML, JS e CSS: network-first com cache como fallback off-line.
  event.respondWith(
    fetch(request).then((response) => {
      if (response.ok) {
        caches.open(SHELL_CACHE).then((cache) => cache.put(request, response.clone()));
      }
      return response;
    }).catch(() =>
      caches.match(request).then((cached) => {
        if (cached) return cached;
        if (request.mode === 'navigate') {
          return caches.match(OFFLINE_SHELL);
        }
        return new Response('Indisponível off-line', { status: 503, statusText: 'Off-line' });
      })
    )
  );
});
