import { el } from './util.js'

// 轻量特效：点击涟漪、鼠标拖尾、3D 视差。全部 pointer-events:none，不影响应用交互。
export class Effects {
  constructor({ store, wallpaper }) {
    this.store = store
    this.wallpaper = wallpaper
    this.canvas = null
    this.ctx = null
    this.points = []
    this.raf = 0
    this.pointer = { x: 0.5, y: 0.5 }
    this.moved = false
  }

  init() {
    document.addEventListener('pointerdown', (event) => this.ripple(event), { passive: true })
    window.addEventListener('pointermove', (event) => this.onMove(event), { passive: true })
    window.addEventListener('resize', () => this.resize())
    this.ensureCanvas()
    this.tick()
  }

  update() {
    const config = this.store.get()
    if (!config.effects.trail) {
      this.points = []
      if (this.canvas) this.canvas.style.display = 'none'
    } else if (this.canvas) {
      this.canvas.style.display = 'block'
    }
    if (!config.effects.parallax) this.wallpaper.setParallax(0, 0)
  }

  ensureCanvas() {
    if (this.canvas) return
    this.canvas = el('canvas', { id: 'we-trail' })
    this.canvas.style.display = 'none'
    document.body.append(this.canvas)
    this.resize()
  }

  resize() {
    if (!this.canvas) return
    const dpr = Math.min(2, window.devicePixelRatio || 1)
    this.canvas.width = Math.floor(innerWidth * dpr)
    this.canvas.height = Math.floor(innerHeight * dpr)
    this.canvas.style.width = innerWidth + 'px'
    this.canvas.style.height = innerHeight + 'px'
    this.ctx = this.canvas.getContext('2d')
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  }

  ripple(event) {
    if (!this.store.get().effects.clickRipple) return
    const node = el('div', { class: 'we-ripple' })
    node.style.left = event.clientX + 'px'
    node.style.top = event.clientY + 'px'
    document.body.append(node)
    node.addEventListener('animationend', () => node.remove(), { once: true })
    setTimeout(() => node.remove(), 900)
  }

  onMove(event) {
    const config = this.store.get().effects
    this.pointer.x = event.clientX / Math.max(1, innerWidth)
    this.pointer.y = event.clientY / Math.max(1, innerHeight)
    this.moved = true
    if (config.trail) {
      this.points.push({ x: event.clientX, y: event.clientY, t: performance.now() })
      if (this.points.length > Math.max(8, config.trailLength * 4)) this.points.splice(0, this.points.length - config.trailLength * 4)
    }
  }

  tick() {
    const config = this.store.get()
    if (config.effects.parallax && this.moved) {
      const s = Number(config.effects.parallaxStrength) || 0
      this.wallpaper.setParallax((this.pointer.x - 0.5) * 2 * s, (this.pointer.y - 0.5) * 2 * s)
      this.moved = false
    }
    if (config.effects.trail && this.ctx && this.canvas && this.canvas.style.display !== 'none') {
      this.drawTrail(config)
    }
    this.raf = requestAnimationFrame(() => this.tick())
  }

  drawTrail(config) {
    const ctx = this.ctx
    const now = performance.now()
    const life = 380
    this.points = this.points.filter((p) => now - p.t < life)
    ctx.clearRect(0, 0, innerWidth, innerHeight)
    if (this.points.length < 2) return
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'
    for (let i = 1; i < this.points.length; i++) {
      const a = this.points[i - 1]
      const b = this.points[i]
      const age = (now - b.t) / life
      ctx.strokeStyle = `rgba(255, 255, 255, ${Math.max(0, 0.5 * (1 - age))})`
      ctx.lineWidth = Math.max(1, Math.min(10, config.trailLength / 6) * (1 - age))
      ctx.beginPath()
      ctx.moveTo(a.x, a.y)
      ctx.lineTo(b.x, b.y)
      ctx.stroke()
    }
  }

  destroy() {
    cancelAnimationFrame(this.raf)
    this.canvas && this.canvas.remove()
  }
}
