/* @trace: REQ-010, REQ-013 */
const CACHE_NAME = 'ktvgo-next-v2';
const PRECACHE_URLS = ['/', '/manifest.webmanifest', '/icon.svg'];

/**
 * Xác định các request tuyệt đối không được cache (API realtime, Socket.IO, cross-origin).
 */
function shouldBypassCache(request) {
  if (request.method !== 'GET') return true;
  let url;
  try {
    url = new URL(request.url);
  } catch {
    return true;
  }
  if (url.origin !== self.location.origin) return true;
  if (url.pathname.startsWith('/api/') || url.pathname === '/api') return true;
  if (url.pathname.startsWith('/socket.io/') || url.pathname === '/socket.io') return true;
  return false;
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(PRECACHE_URLS))
      .catch(() => {})
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key)))
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (shouldBypassCache(request)) return;

  // Network-first strategy: luôn ưu tiên bản mới nhất, fallback cache khi mất mạng
  event.respondWith(
    fetch(request)
      .then((response) => {
        if (response && response.ok && response.type === 'basic') {
          const clone = response.clone();
          caches
            .open(CACHE_NAME)
            .then((cache) => cache.put(request, clone))
            .catch(() => {});
        }
        return response;
      })
      .catch(async () => {
        if (request.mode === 'navigate') {
          return new Response(
            '<!doctype html><html lang="vi"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>KTVgo Next · Mất kết nối</title><style>body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#090514;color:#e2e8f0;font-family:system-ui,sans-serif;padding:24px;text-align:center}.card{max-width:420px;border:1px solid rgba(34,211,238,.4);background:rgba(15,10,36,.95);border-radius:20px;padding:28px}h1{margin:0 0 10px;font-size:20px;color:#22d3ee}p{margin:0 0 16px;font-size:14px;line-height:1.5;color:#cbd5e1}button{border:0;border-radius:12px;background:linear-gradient(90deg,#ec4899,#22d3ee);color:#fff;font-weight:700;padding:10px 18px;cursor:pointer}</style></head><body><div class="card"><h1>Không kết nối được phòng hát</h1><p>Đường link KTVgo Next này có thể đã hết hạn sau khi máy chủ khởi động lại hoặc mạng 5G/Wi-Fi đang gián đoạn. Hãy xin chủ phòng gửi lại đường link mới nhất nhé!</p><button onclick="location.reload()">Thử tải lại</button></div></body></html>',
            {
              status: 503,
              statusText: 'Service Unavailable',
              headers: { 'Content-Type': 'text/html; charset=utf-8' },
            }
          );
        }
        const cached = await caches.match(request);
        if (cached) return cached;
        return new Response('Offline', {
          status: 503,
          statusText: 'Service Unavailable',
          headers: { 'Content-Type': 'text/plain; charset=utf-8' },
        });
      })
  );
});
