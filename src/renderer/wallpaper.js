import { clamp, el, loadScript } from './util.js'

const DEFAULT_COLOR = '#101014'

function isSlide(entry) {
  return entry.type === 'image' && Array.isArray(entry.slides) && entry.slides.length > 1
}

export class Wallpaper {
  constructor({ api, store, player, onStatus }) {
    this.api = api
    this.store = store
    this.player = player
    this.onStatus = onStatus || (() => {})
    this.entries = []
    this.entry = null
    this.kind = ''
    this.scene = null
    this.video = null
    this.images = []
    this.slideIndex = 0
    this.slideTimer = 0
    this.rotateTimer = 0
    this.userPaused = false
    this.hiddenPaused = false
    this.released = false
    this.releaseTimer = 0
    this.parallax = { x: 0, y: 0 }
    this.webwall = null
    this.loading = false
  }

  async init() {
    this.root = el('div', { id: 'we-wallpaper', 'aria-hidden': 'true' })
    this.stage = el('div', { class: 'we-stage' })
    this.veil = el('div', { class: 'we-veil' })
    this.root.append(this.veil, this.stage)
    document.body.prepend(this.root)
    this.applyVisuals()

    document.addEventListener('visibilitychange', () => {
      this.hiddenPaused = document.hidden && this.store.getIn('pause.onHidden', true)
      this.syncPaused()
      this.handleVisibility(document.hidden)
    })
    window.addEventListener('blur', () => {
      if (this.store.getIn('pause.onBlur', false)) {
        this.hiddenPaused = true
        this.syncPaused()
      }
      this.applyFocusQuality(false)
    })
    window.addEventListener('focus', () => {
      if (this.store.getIn('pause.onBlur', false)) {
        this.hiddenPaused = false
        this.syncPaused()
      }
      this.applyFocusQuality(true)
    })
    if (this.store.getIn('pause.startPaused', false)) this.userPaused = true
    this.bindBattery()
  }

  bindBattery() {
    if (!navigator.getBattery) return
    navigator
      .getBattery()
      .then((battery) => {
        const update = () => {
          if (!this.store.getIn('pause.onBattery', false)) return
          this.hiddenPaused = !battery.charging && battery.level < 0.25
          this.syncPaused()
        }
        battery.addEventListener('levelchange', update)
        battery.addEventListener('chargingchange', update)
      })
      .catch(() => {})
  }

  setEntries(entries) {
    this.entries = (entries || []).filter((entry) => !entry.hidden)
    return this.entries
  }

  current() {
    return this.entry
  }

  async showById(id, { remember = true } = {}) {
    const entry = this.entries.find((item) => item.id === id)
    if (!entry) return false
    await this.show(entry, { remember })
    return true
  }

  async show(entry, { remember = true, force = false } = {}) {
    if (!entry) return
    this.cancelRelease()
    // 窗口在后台启动：先不挂载，等第一次可见再加载，避免开机最小化时白占资源。
    if (!force && document.hidden && this.store.getIn('perf.releaseOnBackground', true)) {
      this.entry = entry
      this.kind = entry.type
      this.released = true
      this.paused = true
      this.updateStatus()
      return
    }
    this.released = false
    if (!force && this.entry && this.entry.id === entry.id && !this.loading) {
      this.applyVisuals()
      return
    }
    if (entry.hidden) return
    this.loading = true
    this.entry = entry
    this.kind = entry.type
    this.updateStatus()
    if (remember) this.store.set({ activeId: entry.id })
    this.resetMedia()
    try {
      await this.swap(entry)
    } catch (error) {
      console.warn('[wallpaper] mount failed', entry && entry.title, error)
      this.fail(error)
    } finally {
      this.loading = false
      this.applyVisuals()
      this.syncPaused()
      this.updateStatus()
      this.scheduleRotation()
    }
  }

  resetMedia() {
    clearInterval(this.slideTimer)
    this.slideTimer = 0
    clearTimeout(this.rotateTimer)
    this.rotateTimer = 0
    this.destroyScene()
    if (this.video) {
      try {
        this.video.pause()
        this.video.removeAttribute('src')
        this.video.load()
      } catch {}
      this.video.remove()
      this.video = null
    }
    for (const node of this.images) node.remove()
    this.images = []
    this.stage.textContent = ''
  }

  destroyScene() {
    if (this.scene) {
      try {
        this.scene.destroy()
      } catch {}
      this.scene = null
    }
  }

  handleVisibility(hidden) {
    if (hidden) {
      this.maybeScheduleRelease()
      return
    }
    this.cancelRelease()
    if (this.released) this.restoreFromRelease()
    else this.scheduleRotation()
  }

  maybeScheduleRelease() {
    const perf = this.store.get().perf || {}
    if (!perf.releaseOnBackground) return
    if (!this.store.getIn('pause.onHidden', true)) return
    if (this.released || this.loading) return
    this.cancelRelease()
    const delay = clamp(Number(perf.releaseDelaySec) || 0, 0, 300)
    this.releaseTimer = setTimeout(() => this.releaseBackground(), delay * 1000)
  }

  cancelRelease() {
    if (this.releaseTimer) {
      clearTimeout(this.releaseTimer)
      this.releaseTimer = 0
    }
  }

  releaseBackground() {
    this.releaseTimer = 0
    if (!document.hidden || this.released) return
    if (this.loading) {
      this.maybeScheduleRelease()
      return
    }
    if (!this.entry) return
    this.released = true
    this.paused = true
    clearInterval(this.slideTimer)
    this.slideTimer = 0
    clearTimeout(this.rotateTimer)
    this.rotateTimer = 0
    this.destroyScene()
    if (this.video) {
      try {
        this.video.pause()
        this.video.removeAttribute('src')
        this.video.load()
      } catch {}
      this.video.remove()
      this.video = null
    }
    for (const node of this.images) node.remove()
    this.images = []
    if (this.stage) this.stage.textContent = ''
    this.updateStatus()
  }

  async restoreFromRelease() {
    if (!this.entry) return
    try {
      await this.show(this.entry, { remember: false, force: true })
    } catch (error) {
      this.fail(error)
    }
  }

  applyFocusQuality(focused) {
    const perf = this.store.get().perf || {}
    if (!perf.throttleOnBlur || !this.scene || this.released || document.hidden) return
    try {
      const cap = clamp(this.store.getIn('wallpaper.fpsCap', 60), 15, 120)
      if (focused) {
        this.scene.setFps(cap)
        this.scene.setRenderDpr && this.scene.setRenderDpr(0)
      } else {
        this.scene.setFps(Math.min(cap, clamp(perf.fpsOnBlur, 15, 60)))
        this.scene.setRenderDpr && this.scene.setRenderDpr(clamp(perf.dprOnBlur, 0.5, 1))
      }
    } catch {}
  }

  async ensureWebWall() {
    if (this.webwall) return this.webwall
    await loadScript('./wallpaper/vendor/webwallgl.global.min.js')
    if (!window.WebWallGL) throw new Error('WebWallGL 加载失败')
    this.webwall = window.WebWallGL
    return this.webwall
  }

  sceneOptions(WebWallGL) {
    const config = this.store.get()
    const wall = config.wallpaper
    const scene = config.scene
    return {
      source: WebWallGL.httpSource(this.api.base() + '/f/' + encodeURIComponent(this.entry.id) + '/', {
        headers: { 'x-we-token': window.__WE_TOKEN__ || '' }
      }),
      fit: wall.fit,
      fps: clamp(wall.fpsCap, 15, 120),
      volume: wall.videoMuted ? 0 : clamp(wall.videoVolume, 0, 1),
      renderDpr: 0,
      autoplay: true,
      autoQuality: Boolean(scene.autoQuality),
      scripts: Boolean(scene.scripts),
      properties: scene.userProps || {},
      webSandbox: 'legacy',
      localAssets: 'all',
      bake: true,
      media: this.player.attachWebWall(WebWallGL) || null,
      audio: this.player.audioSource || null
    }
  }

  async swap(entry) {
    if (entry.type === 'scene' || entry.type === 'web') {
      const WebWallGL = await this.ensureWebWall()
      this.onStatus(entry.type === 'scene' ? '正在渲染场景壁纸…' : '正在渲染网页壁纸…')
      const host = el('div', { style: { position: 'absolute', inset: '0' } })
      this.stage.append(host)
      const instance = await WebWallGL.mount(host, this.sceneOptions(WebWallGL))
      this.scene = instance
      instance.onReady && instance.onReady((info) => this.onStatus(`${entry.title} · ${info.width}×${info.height}`))
      instance.onError && instance.onError((error) => this.fail(error))
      this.onStatus('')
      return
    }
    if (entry.type === 'video') {
      const url = this.api.fileUrl(entry, entry.entry)
      const video = el('video', {
        src: url,
        loop: true,
        playsinline: true,
        autoplay: true,
        muted: this.store.getIn('wallpaper.videoMuted', true) ? true : undefined
      })
      video.volume = clamp(this.store.getIn('wallpaper.videoVolume', 0), 0, 1)
      video.playbackRate = clamp(this.store.getIn('wallpaper.playbackRate', 1), 0.25, 4)
      video.addEventListener('error', () => this.fail(new Error('视频加载失败')))
      this.stage.append(video)
      this.video = video
      await video.play().catch(() => {})
      return
    }
    if (entry.type === 'image') {
      await this.showImage(entry.entry, { first: true })
      if (isSlide(entry)) this.startSlides(entry)
      return
    }
    this.fail(new Error('未知壁纸类型：' + entry.type))
  }

  async showImage(rel, { first = false } = {}) {
    const url = this.api.fileUrl(this.entry, rel)
    const img = el('img', { src: url, alt: '' })
    img.style.position = 'absolute'
    img.style.inset = '0'
    img.style.opacity = '0'
    img.style.transition = `opacity ${clamp(this.store.getIn('wallpaper.transitionMs', 600), 0, 3000)}ms ease`
    this.stage.append(img)
    await new Promise((resolve) => {
      if (img.complete) return resolve()
      img.addEventListener('load', resolve, { once: true })
      img.addEventListener('error', resolve, { once: true })
      setTimeout(resolve, 8000)
    })
    img.style.opacity = '1'
    const old = this.images[this.images.length - 1]
    if (old && !first) {
      old.style.opacity = '0'
      setTimeout(() => old.remove(), 900)
    }
    this.images.push(img)
    while (this.images.length > 2) {
      const node = this.images.shift()
      node.remove()
    }
  }

  startSlides(entry) {
    const interval = clamp(entry.slideIntervalMs || 600000, 5000, 3600000)
    let index = 0
    this.slideTimer = setInterval(() => {
      if (!this.entry || this.entry.id !== entry.id) return
      index = (index + 1) % entry.slides.length
      this.showImage(entry.slides[index])
    }, interval)
  }

  scheduleRotation() {
    clearTimeout(this.rotateTimer)
    const rotation = this.store.get().rotation
    if (!rotation || !rotation.enabled || this.entries.length < 2) return
    if (this.released || document.hidden) return
    const interval = clamp(rotation.intervalMin || 30, 1, 24 * 60) * 60 * 1000
    this.rotateTimer = setTimeout(() => this.next({ auto: true }), interval)
  }

  pickNext() {
    if (!this.entries.length) return null
    const index = this.entries.findIndex((item) => item.id === (this.entry && this.entry.id))
    if (index === -1) return this.entries[0]
    if (this.store.getIn('rotation.shuffle', true)) {
      if (this.entries.length <= 1) return this.entries[0]
      let next = index
      while (next === index) next = Math.floor(Math.random() * this.entries.length)
      return this.entries[next]
    }
    return this.entries[(index + 1) % this.entries.length]
  }

  next(options) {
    const entry = this.pickNext()
    if (entry) return this.show(entry, { remember: true })
    return Promise.resolve()
  }

  prev() {
    if (!this.entries.length) return Promise.resolve()
    const index = this.entries.findIndex((item) => item.id === (this.entry && this.entry.id))
    const entry = this.entries[(index - 1 + this.entries.length) % this.entries.length]
    return this.show(entry)
  }

  syncPaused() {
    const config = this.store.get()
    this.paused = Boolean(this.userPaused || this.hiddenPaused)
    this.root.classList.toggle('we-paused', this.paused)
    if (this.scene) {
      try {
        this.paused ? this.scene.pause() : this.scene.resume()
      } catch {}
    }
    if (this.video) {
      try {
        this.paused ? this.video.pause() : this.video.play().catch(() => {})
      } catch {}
    }
    this.updateStatus()
  }

  togglePause() {
    this.userPaused = !this.userPaused
    this.syncPaused()
    return this.userPaused
  }

  applyVisuals() {
    if (!this.stage) return
    const wall = this.store.get().wallpaper
    const filters = [
      `brightness(${clamp(wall.brightness, 10, 200)}%)`,
      `contrast(${clamp(wall.contrast, 10, 200)}%)`,
      `saturate(${clamp(wall.saturation, 0, 300)}%)`
    ]
    if (wall.blur > 0) filters.push(`blur(${clamp(wall.blur, 0, 40)}px)`)
    this.stage.style.filter = filters.join(' ')
    this.stage.style.opacity = String(clamp(wall.opacity, 0, 100) / 100)
    this.stage.style.setProperty('--we-transition-ms', clamp(wall.transitionMs, 0, 3000) + 'ms')
    const flip = wall.flip ? -1 : 1
    this.stage.style.transform = `translate(${this.parallax.x}px, ${this.parallax.y}px) scale(${flip < 0 ? 1.03 : 1.03}) scaleX(${flip})`
    const dim = clamp((100 - clamp(wall.opacity, 0, 100)) / 100, 0, 1) * 0.85
    this.veil.style.background = dim > 0.001 ? `rgba(0, 0, 0, ${dim})` : 'transparent'
    this.root.style.background = wall.backgroundColor || DEFAULT_COLOR
    if (this.scene) {
      try {
        const perf = this.store.get().perf || {}
        const cap = clamp(wall.fpsCap, 15, 120)
        const focused = !this.released && document.hasFocus() && !document.hidden
        const throttled = !focused && perf.throttleOnBlur
        this.scene.setFit(wall.fit)
        this.scene.setFps(throttled ? Math.min(cap, clamp(perf.fpsOnBlur, 15, 60)) : cap)
        this.scene.setRenderDpr && this.scene.setRenderDpr(throttled ? clamp(perf.dprOnBlur, 0.5, 1) : 0)
        this.scene.setVolume(wall.videoMuted ? 0 : clamp(wall.videoVolume, 0, 1))
        this.scene.setProperties(this.store.getIn('scene.userProps', {}))
      } catch {}
    }
    if (this.video) {
      this.video.muted = Boolean(wall.videoMuted)
      this.video.volume = clamp(wall.videoVolume, 0, 1)
      this.video.playbackRate = clamp(wall.playbackRate, 0.25, 4)
    }
  }

  setParallax(x, y) {
    if (!this.store.getIn('effects.parallax', true)) return
    this.parallax = { x, y }
    if (!this.stage) return
    const flip = this.store.getIn('wallpaper.flip', false) ? -1 : 1
    this.stage.style.transform = `translate(${x}px, ${y}px) scale(1.03) scaleX(${flip})`
  }

  fail(error) {
    console.warn('[wallpaper]', error)
    const label = '壁纸加载失败：' + ((error && error.message) || error)
    this.onStatus(label)
    try {
      const early = window.__WE_EARLY__
      if (early && early.log) early.log('error', 'wallpaper: ' + ((error && (error.stack || error.message)) || error))
    } catch {}
  }

  updateStatus() {
    if (!this.entry) return this.onStatus('未选择壁纸')
    const suffix = this.released ? ' · 后台资源已释放' : this.paused ? ' · 已暂停' : ''
    this.onStatus(`${this.entry.title}${suffix}`)
  }

  destroy() {
    this.cancelRelease()
    this.resetMedia()
    this.root && this.root.remove()
  }
}
