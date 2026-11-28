// 播放联动：从 mediaSession 读正在播放，从 IPC client 读进度，从 early 钩子读频谱。
export class Player {
  constructor({ api, store }) {
    this.api = api
    this.store = store
    this.media = null
    this.audioSource = null
    this.handlers = (window.__WE_EARLY__ && window.__WE_EARLY__.handlers) || {}
    this.snapshot = {
      title: '',
      artist: '',
      album: '',
      playing: false,
      position: 0,
      duration: 0,
      artwork: '',
      trackIndex: 0
    }
    this.timer = 0
    this.lastKey = ''
  }

  init() {
    const early = window.__WE_EARLY__
    this.early = early
    this.audioSource = {
      snapshot: (bands) => early.getLevels ? early.getLevels(bands || 64) : { left: new Float32Array(64), right: new Float32Array(64) }
    }
    window.addEventListener('we-client-ready', () => this.refresh(), { once: false })
    this.refresh()
    this.timer = setInterval(() => this.refresh(), 1000)
  }

  attachWebWall(WebWallGL) {
    if (this.media || !WebWallGL) return this.media
    const controls = {
      skipNext: () => this.invoke('nexttrack'),
      skipPrevious: () => this.invoke('previoustrack'),
      play: () => this.invoke('play'),
      pause: () => this.invoke('pause'),
      playPause: () => this.invoke(navigator.mediaSession && navigator.mediaSession.playbackState === 'playing' ? 'pause' : 'play')
    }
    try {
      this.media = WebWallGL.createMediaSource({ hasMedia: false, playing: false }, controls)
      this.pushSnapshot()
    } catch (error) {
      console.warn('[wallpaper] createMediaSource failed', error)
    }
    return this.media
  }

  invoke(action) {
    const handler = (this.early && this.early.handlers && this.early.handlers[action]) || this.handlers[action]
    if (typeof handler === 'function') {
      try {
        handler({ action })
        return true
      } catch (error) {
        console.warn('[wallpaper] media action failed', action, error)
      }
    }
    return false
  }

  async refresh() {
    const meta = navigator.mediaSession && navigator.mediaSession.metadata
    const next = {
      title: (meta && meta.title) || '',
      artist: (meta && meta.artist) || '',
      album: (meta && meta.album) || '',
      playing: Boolean(navigator.mediaSession && navigator.mediaSession.playbackState === 'playing'),
      artwork: '',
      position: 0,
      duration: 0
    }
    if (meta && Array.isArray(meta.artwork) && meta.artwork.length) {
      next.artwork = meta.artwork[meta.artwork.length - 1].src || ''
    }
    try {
      const client = (this.early && this.early.client) || window.__WE_CLIENT__
      if (client && typeof client.getPlayInfo === 'function') {
        const info = await client.getPlayInfo()
        if (info) {
          const maxTime = Number(info.maxTime) || 0
          const time = Number(info.time) || 0
          const isMs = maxTime > 7200
          next.duration = isMs ? maxTime / 1000 : maxTime
          next.position = isMs ? time / 1000 : time
        }
      }
    } catch {}
    const key = next.title + '\u0000' + next.artist + '\u0000' + (next.album || '')
    if (key !== this.lastKey) {
      this.lastKey = key
      this.snapshot.trackIndex++
    }
    Object.assign(this.snapshot, next)
    this.pushSnapshot()
  }

  pushSnapshot() {
    if (!this.media || !this.media.snapshot) return
    const snap = this.media.snapshot
    const data = this.snapshot
    try {
      snap.hasMedia = Boolean(data.title || data.artist)
      snap.state = data.playing ? 1 : data.hasMedia ? 2 : 0
      snap.title = data.title
      snap.artist = data.artist
      snap.album = data.album
      snap.position = data.position
      snap.duration = data.duration
      snap.trackIndex = data.trackIndex
      if (data.artwork) {
        snap.thumbnail = this.thumbnailUrl(data.artwork)
        snap.hasThumbnail = Boolean(snap.thumbnail)
      } else {
        snap.hasThumbnail = false
        snap.thumbnail = ''
      }
    } catch (error) {
      console.warn('[wallpaper] push media snapshot failed', error)
    }
  }

  thumbnailUrl(src) {
    if (!src) return ''
    if (src.startsWith('data:') || src.startsWith('same-origin:')) return src
    if (/^https?:\/\//i.test(src)) return this.api.proxyUrl(src)
    return src
  }

  destroy() {
    clearInterval(this.timer)
  }
}
