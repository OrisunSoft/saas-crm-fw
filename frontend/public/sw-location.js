self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('message', (event) => {
  const data = event.data;
  if (data && data.type === 'PING_LOCATION' && data.payload && data.token) {
    event.waitUntil(
      fetch('/api/attendance/location', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${data.token}`,
          ...(data.tenantId ? { 'X-Tenant-Id': String(data.tenantId) } : {}),
        },
        body: JSON.stringify(data.payload),
      }).catch(() => {})
    );
  }
});
