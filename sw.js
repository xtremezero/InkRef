const CACHE_NAME = 'refink-shell-v22';
const SHELL_ASSETS = [
    './',
    './index.html',
    './styles.css',
    './manifest.webmanifest',
    './icons/icon.svg',
    './src/app.js',
    './src/core/history.js',
    './src/core/geometry.js',
    './src/ui/studio.js',
    './src/ui/tools.js',
    './src/ui/reference.js',
    './src/core/zip.js',
    './src/core/storage.js',
    './src/core/groups.js',
    './src/core/shortcuts.js',
    './src/ui/icons.js',
    './src/ui/menuBar.js',
    './src/ui/statusBar.js',
    './src/ui/propertiesPanel.js',
    './src/ui/elementsPanel.js',
    './src/canvas/gridRenderer.js',
    './src/canvas/rulerRenderer.js',
    './src/canvas/spatialWorkspace.js',
    './src/ink/inkEngine.js',
    './src/media/imageProcessor.js',
    './src/media/pdfEngine.js',
    './src/media/eyedropper.js',
    './src/media/exporter.js',
    './src/media/videoItemView.js',
    './src/media/resourceGovernor.js',
    './src/io/clipboardBridge.js',
    './src/sync/e2eeSync.js'
];

self.addEventListener('install', (event) => {
    event.waitUntil(
        caches.open(CACHE_NAME).then(async (cache) => {
            await cache.addAll(SHELL_ASSETS);
            for (const opt of ['./vendor/pdfjs/pdf.mjs', './vendor/pdfjs/pdf.worker.mjs']) {
                try {
                    const res = await fetch(opt);
                    if (res.ok) await cache.put(opt, res);
                } catch { /* optional local pdf.js */ }
            }
        })
    );
    self.skipWaiting();
});

self.addEventListener('activate', (event) => {
    event.waitUntil(
        caches.keys().then((keys) =>
            Promise.all(keys.filter((k) => k.startsWith('refink-shell-') && k !== CACHE_NAME).map((k) => caches.delete(k)))
        )
    );
    self.clients.claim();
});

self.addEventListener('fetch', (event) => {
    if (event.request.method !== 'GET') return;
    const url = new URL(event.request.url);
    if (url.origin !== self.location.origin) return;

    event.respondWith(
        caches.match(event.request).then((cached) => {
            if (cached) return cached;
            return fetch(event.request).then((res) => {
                if (res && res.ok) {
                    const copy = res.clone();
                    caches.open(CACHE_NAME).then((cache) => cache.put(event.request, copy));
                }
                return res;
            }).catch(() => caches.match('./index.html'));
        })
    );
});