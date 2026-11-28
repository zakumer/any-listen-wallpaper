// 与主进程宿主通信的小客户端。所有请求都带 x-we-token。
export function createApi() {
  const port = () => window.__WE_PORT__ || 0
  const base = () => `http://127.0.0.1:${port()}`

  async function request(pathname, { method = 'GET', body, timeout = 20000 } = {}) {
    if (!port()) throw new Error('宿主尚未就绪')
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), timeout)
    try {
      const response = await fetch(base() + pathname, {
        method,
        signal: controller.signal,
        headers: {
          'x-we-token': window.__WE_TOKEN__ || '',
          ...(body ? { 'content-type': 'application/json' } : {})
        },
        body: body ? JSON.stringify(body) : undefined
      })
      const text = await response.text()
      let data = null
      try {
        data = text ? JSON.parse(text) : null
      } catch {
        data = text
      }
      if (!response.ok) throw new Error((data && data.error) || `HTTP ${response.status}`)
      return data
    } finally {
      clearTimeout(timer)
    }
  }

  return {
    base,
    get: (pathname) => request(pathname),
    post: (pathname, body) => request(pathname, { method: 'POST', body }),
    health: () => request('/api/health', { timeout: 3000 }),
    state: () => request('/api/state'),
    library: (force) => request('/api/library' + (force ? '?force=1' : '')),
    saveConfig: (config) => request('/api/config', { method: 'POST', body: { config } }),
    hide: (id, hidden) => request('/api/hide', { method: 'POST', body: { id, hidden } }),
    addDir: (dir, remove = false) => request('/api/extra-dir', { method: 'POST', body: { dir, remove } }),
    pick: (kind) => request('/api/pick', { method: 'POST', body: { kind } }),
    upload: (name, dataUrl) =>
      request('/api/upload', { method: 'POST', body: { name, dataUrl }, timeout: 180000 }),
    saveThumb: (id, dataUrl) => request('/api/thumb/' + encodeURIComponent(id), { method: 'POST', body: { dataUrl } }),
    removeMedia: (id) => request('/api/media/remove', { method: 'POST', body: { id } }),
    exportPreset: (config) => request('/api/preset/export', { method: 'POST', body: { config } }),
    importPreset: () => request('/api/preset/import', { method: 'POST', body: {} }),
    refresh: () => request('/api/refresh', { method: 'POST', body: {} }),

    fileUrl(entry, rel = '') {
      const safe = String(rel || '')
        .split('/')
        .filter(Boolean)
        .map((part) => encodeURIComponent(part))
        .join('/')
      return `${base()}/f/${encodeURIComponent(entry.id)}/${safe}?token=${encodeURIComponent(window.__WE_TOKEN__ || '')}`
    },
    thumbUrl(id) {
      return `${base()}/thumb/${encodeURIComponent(id)}?token=${encodeURIComponent(window.__WE_TOKEN__ || '')}`
    },
    proxyUrl(url) {
      return `${base()}/api/proxy?url=${encodeURIComponent(url)}&token=${encodeURIComponent(window.__WE_TOKEN__ || '')}`
    }
  }
}
