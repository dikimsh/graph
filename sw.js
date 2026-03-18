/**
 * Service Worker - Network First 전략 (캐시 우선 아님)
 * 1. 항상 네트워크 요청 우선
 * 2. 성공 시 응답 반환 + 캐시에 저장 (오프라인 대비)
 * 3. 실패 시에만 캐시 사용
 */

const CACHE_NAME = 'performance-curve-v1';

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  const isLocal = url.origin === location.origin;
  const isCdn = url.hostname.includes('cdn.jsdelivr.net');
  if (!isLocal && !isCdn) return;

  event.respondWith(
    fetch(event.request)
      .then((response) => {
        if (response.ok) {
          const clone = response.clone();
          caches.open(CACHE_NAME).then((cache) => {
            cache.put(event.request, clone);
          });
        }
        return response;
      })
      .catch(() => {
        return caches.match(event.request).then((cached) => {
          return cached || new Response('오프라인', {
            status: 503,
            statusText: 'Service Unavailable'
          });
        });
      })
  );
});
