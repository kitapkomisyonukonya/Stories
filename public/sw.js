/* Stories service worker: app shell offline, hashed assets cache-first, story media on request. */
// The build id (vite.config.ts, buildStamp): a new build installs a new worker, which drops the old
// app caches. Story media keeps its own cache across builds, so books saved offline stay saved.
const VERSION = '__STORIES_BUILD__';
const SHELL_CACHE = `stories-shell-${VERSION}`;
const ASSET_CACHE = `stories-assets-${VERSION}`;
// v2: re-narrated chapters keep their address, so v1 could still hold an older recording.
const MEDIA_CACHE = 'stories-media-v2';
const MEDIA_HOSTS = ['firebasestorage.googleapis.com', 'storage.googleapis.com'];

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(SHELL_CACHE)
      .then(cache => cache.addAll([new Request('/index.html', { cache: 'reload' })]))
      .then(() => self.skipWaiting()),
  );
});

// Earlier workers also stored Storage folder listings; drop them so every chapter shows up again.
const removeStoredStorageApiCalls = async () => {
  const cache = await caches.open(MEDIA_CACHE);
  const requests = await cache.keys();
  await Promise.all(requests.filter(request => isStorageApiCall(new URL(request.url))).map(request => cache.delete(request)));
};

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys().then(keys => Promise.all(
      keys.filter(key => key.startsWith('stories-') && ![SHELL_CACHE, ASSET_CACHE, MEDIA_CACHE].includes(key)).map(key => caches.delete(key)),
    ))
      .then(removeStoredStorageApiCalls)
      .then(() => self.clients.claim()),
  );
});

const isMediaRequest = url => MEDIA_HOSTS.includes(url.hostname);
// Firebase Storage also answers folder listings and file details on the same host. Those say which
// chapters have a recording and must always come fresh: a stored listing hid chapters voiced later.
const isStorageApiCall = url => url.hostname === 'firebasestorage.googleapis.com' && url.searchParams.get('alt') !== 'media';
const AUDIO_PATH = /\.(?:mp3|m4a|aac|wav|ogg|opus)$/i;
const isAudioUrl = url => {
  try {
    return AUDIO_PATH.test(decodeURIComponent(url.pathname));
  } catch {
    return AUDIO_PATH.test(url.pathname);
  }
};

// Navigations: the network first, so a deploy shows up; the cached shell when offline.
const handleNavigation = async request => {
  try {
    const response = await fetch(request);
    if (response.ok) {
      const cache = await caches.open(SHELL_CACHE);
      cache.put('/index.html', response.clone());
    }
    return response;
  } catch {
    const cache = await caches.open(SHELL_CACHE);
    return (await cache.match('/index.html')) || Response.error();
  }
};

// Hashed Vite assets and the fonts never change under the same name: cache first.
const handleAsset = async request => {
  const cache = await caches.open(ASSET_CACHE);
  const cached = await cache.match(request);
  if (cached) return cached;
  const response = await fetch(request);
  if (response.ok) cache.put(request, response.clone());
  return response;
};

// Story images and audio: serve what "Save this book offline" stored, or what was seen before;
// otherwise the network, remembering complete responses for next time.
// Recordings: the network first, because a re-narrated chapter keeps its address; the stored copy
// is used only offline (books saved with "Save this book offline").
const handleAudio = async request => {
  try {
    return await fetch(request);
  } catch (error) {
    const cache = await caches.open(MEDIA_CACHE);
    const cached = await cache.match(request.url, { ignoreVary: true });
    if (cached) return cached;
    throw error;
  }
};

const handleMedia = async request => {
  const cache = await caches.open(MEDIA_CACHE);
  const cached = await cache.match(request.url, { ignoreVary: true });
  if (cached) return cached;
  const response = await fetch(request);
  const complete = response.status === 200 || response.type === 'opaque';
  if (complete && !request.headers.has('range')) cache.put(request.url, response.clone());
  return response;
};

self.addEventListener('fetch', event => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);

  // PDFs open in their own tab: leave them to the browser so a PDF never replaces the cached app shell.
  if (request.mode === 'navigate' && !url.pathname.startsWith('/pdfs/')) {
    event.respondWith(handleNavigation(request));
    return;
  }
  if (url.origin === self.location.origin) {
    // The app's small copies of the Storage pictures are story media too (kept for offline reading).
    if (url.pathname === '/media-image') {
      event.respondWith(handleMedia(request));
      return;
    }
    // Icons, the manifest and version.json are left to the browser, so a new logo or build shows up.
    if (url.pathname.startsWith('/assets/') || /\.(ttf|woff2?)$/.test(url.pathname)) {
      event.respondWith(handleAsset(request));
    }
    return;
  }
  if (isMediaRequest(url)) {
    if (isStorageApiCall(url)) return;
    event.respondWith(isAudioUrl(url) ? handleAudio(request) : handleMedia(request));
  }
});

// "Save this book offline": fetch every media URL of the book that is not stored yet.
self.addEventListener('message', event => {
  const data = event.data || {};
  if (data.type !== 'cache-book' || !Array.isArray(data.urls)) return;
  const reply = payload => event.source && event.source.postMessage({ type: 'cache-book-result', id: data.id, ...payload });
  event.waitUntil((async () => {
    const cache = await caches.open(MEDIA_CACHE);
    let stored = 0;
    let failed = 0;
    for (const url of data.urls) {
      try {
        if (await cache.match(url, { ignoreVary: true })) { stored += 1; continue; }
        // A CORS response can be checked for success; when the bucket does not allow CORS, an
        // opaque response is stored as is (media elements can still play it).
        let response = await fetch(url, { mode: 'cors' }).catch(() => null);
        if (response && !response.ok) { failed += 1; continue; }
        if (!response) response = await fetch(url, { mode: 'no-cors' });
        if (response.status === 200 || response.type === 'opaque') {
          await cache.put(url, response);
          stored += 1;
        } else {
          failed += 1;
        }
      } catch {
        failed += 1;
      }
    }
    reply({ stored, failed, total: data.urls.length });
  })());
});

// New-story notices (sent from the panel through Firebase Cloud Messaging as data messages).
self.addEventListener('push', event => {
  let payload = {};
  try {
    payload = event.data ? event.data.json() : {};
  } catch {
    payload = {};
  }
  const data = payload.data || payload;
  const title = data.title || 'Lisandan Kültüre';
  const options = {
    body: data.body || '',
    icon: '/icons/brand-1014-192.png',
    badge: '/icons/brand-1127-badge-96.png',
    lang: data.lang || undefined,
    dir: data.lang === 'ar' ? 'rtl' : 'auto',
    tag: 'stories-news',
    renotify: true,
    data: { link: typeof data.link === 'string' && data.link.startsWith('/') ? data.link : '/' },
  };
  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener('notificationclick', event => {
  event.notification.close();
  const link = (event.notification.data && event.notification.data.link) || '/';
  const target = new URL(link, self.location.origin).href;
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const client of windows) {
      if (new URL(client.url).origin === self.location.origin && 'focus' in client) {
        await client.focus();
        if ('navigate' in client) await client.navigate(target).catch(() => undefined);
        return;
      }
    }
    await self.clients.openWindow(target);
  })());
});
