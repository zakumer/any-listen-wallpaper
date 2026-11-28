import { clamp, rgba } from './util.js'

// 液态玻璃：不改 any-listen 源码，靠覆盖主题 CSS 变量 + 少量结构选择器实现。
// 变量是应用的公共接口（内置主题就是这么换肤的），所以对版本漂移最稳。
const STYLE_ID = 'we-glass-style'
const PANEL_CLASS = 'we-glass-panel'

function mix(a, b, t) {
  return Math.round(a + (b - a) * clamp(t, 0, 1))
}

export class Glass {
  constructor(store) {
    this.store = store
    this.timer = 0
    this.observed = new WeakSet()
  }

  init() {
    if (document.getElementById(STYLE_ID)) return
    const style = document.createElement('style')
    style.id = STYLE_ID
    style.textContent = `
      body.we-on #root {
        background: var(--we-root-scrim, rgba(8, 10, 14, 0.45)) !important;
        background-image: none !important;
      }
      body.we-on #root:before { display: none !important; }
      body.we-on #container { background-color: transparent !important; }
      body.we-on #view { background-color: transparent !important; }

      body.we-on .${PANEL_CLASS} {
        background-color: rgba(10, 12, 16, var(--we-panel-alpha, 0.45)) !important;
        -webkit-backdrop-filter: blur(var(--we-glass-blur)) saturate(var(--we-glass-sat));
        backdrop-filter: blur(var(--we-glass-blur)) saturate(var(--we-glass-sat));
      }
      body.we-on .we-glass-soft {
        background-color: rgba(10, 12, 16, 0.08) !important;
        -webkit-backdrop-filter: blur(3px) saturate(1.08);
        backdrop-filter: blur(3px) saturate(1.08);
      }
      body.we-on .${PANEL_CLASS}.we-glass-border {
        box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.16), 0 8px 32px rgba(0, 0, 0, 0.18) !important;
      }

      #we-wallpaper {
        position: fixed;
        inset: 0;
        z-index: 0;
        overflow: hidden;
        pointer-events: none;
        background: #101014;
      }
      #we-wallpaper .we-stage {
        position: absolute;
        inset: 0;
        transition: opacity var(--we-transition-ms, 600ms) ease;
        transform-origin: center;
      }
      #we-wallpaper .we-stage > canvas,
      #we-wallpaper .we-stage > video,
      #we-wallpaper .we-stage > img {
        width: 100%;
        height: 100%;
        object-fit: cover;
      }
      #we-wallpaper .we-veil {
        position: absolute;
        inset: 0;
        pointer-events: none;
        transition: opacity 300ms ease;
      }
      #we-wallpaper.we-paused .we-stage { opacity: 0.92; }

      .we-ripple {
        position: fixed;
        z-index: 2147483001;
        width: 14px;
        height: 14px;
        margin: -7px 0 0 -7px;
        pointer-events: none;
        border-radius: 999px;
        background: rgba(255, 255, 255, 0.35);
        box-shadow: 0 0 18px rgba(255, 255, 255, 0.5);
        animation: we-ripple 700ms ease-out forwards;
      }
      @keyframes we-ripple {
        from { transform: scale(0.4); opacity: 0.85; }
        to { transform: scale(9); opacity: 0; }
      }
      #we-trail {
        position: fixed;
        inset: 0;
        z-index: 2147483000;
        pointer-events: none;
      }
      @media (prefers-reduced-motion: reduce) {
        #we-wallpaper .we-stage, .we-ripple { transition: none !important; animation-duration: 1ms !important; }
      }
    `
    document.head.append(style)
    this.style = style
  }

  update() {
    const config = this.store.get()
    const glass = config.glass
    if (!glass || !glass.enabled) {
      document.body.classList.remove('we-on')
      document.querySelectorAll('.we-glass-soft').forEach((node) => node.classList.remove('we-glass-soft'))
      document.documentElement.style.removeProperty('--background-image')
      return
    }
    document.body.classList.add('we-on')
    this.applyVariables(glass)
    this.scheduleSurfaces()
  }

  applyVariables(glass) {
    const root = document.documentElement
    const a = clamp(glass.alpha / 100, 0.05, 0.98)
    const tint = glass.tint || '#ffffff'
    const t = clamp(glass.tintStrength / 100, 0, 1)
    // 深色玻璃基准 #101014，按 tintStrength 向用户选择的染色靠拢。
    const base = { r: 16, g: 16, b: 20 }
    const tintRgb = /^#?([0-9a-f]{6})$/i.exec(tint)
    const tc = tintRgb ? parseInt(tintRgb[1], 16) : 0xffffff
    const tr = (tc >> 16) & 255
    const tg = (tc >> 8) & 255
    const tb = tc & 255
    const r = mix(base.r, tr, t)
    const g = mix(base.g, tg, t)
    const b = mix(base.b, tb, t)

    const content = `rgba(${r}, ${g}, ${b}, ${(a * 0.92).toFixed(3)})`
    const main = `rgba(${r}, ${g}, ${b}, ${Math.min(0.97, a + 0.12).toFixed(3)})`
    const app = `rgba(${mix(r, 12, 0.3)}, ${mix(g, 12, 0.3)}, ${mix(b, 14, 0.3)}, ${Math.min(0.98, a + 0.04).toFixed(3)})`

    root.style.setProperty('--background-image', 'none')
    root.style.setProperty('--background-blur', '0px')
    root.style.setProperty('--color-content-background', content)
    root.style.setProperty('--color-main-background', main)
    root.style.setProperty('--color-app-background', app)
    root.style.setProperty('--we-root-scrim', `rgba(8, 10, 14, ${clamp((glass.veil ?? 30) / 100, 0, 0.85).toFixed(3)})`)
    root.style.setProperty('--we-glass-blur', `${clamp(glass.blur, 0, 60)}px`)
    root.style.setProperty('--we-glass-sat', String(clamp(glass.saturate, 1, 3)))
    root.style.setProperty('--we-panel-alpha', clamp(a * 0.55, 0.15, 0.92).toFixed(3))
  }

  scheduleSurfaces() {
    clearTimeout(this.timer)
    this.timer = setTimeout(() => this.decorateSurfaces(), 400)
  }

  decorateSurfaces() {
    const glass = this.store.get().glass
    const vw = innerWidth
    const vh = innerHeight
    const candidates = []
    const appMain = document.getElementById('app-main')
    if (appMain) {
      for (const child of appMain.children) {
        const rect = child.getBoundingClientRect()
        if (rect.width > 40 && rect.width < vw * 0.45 && rect.height > vh * 0.5) {
          candidates.push(child)
        } else if (rect.width > vw * 0.45 && rect.height > vh * 0.45) {
          child.classList.add('we-glass-soft')
        }
      }
    }
    const container = document.getElementById('container')
    if (container) {
      const children = [...container.children]
      const last = children[children.length - 1]
      if (last) {
        const rect = last.getBoundingClientRect()
        if (rect.height > 30 && rect.height < 160 && rect.width > vw * 0.45) candidates.push(last)
      }
      for (const child of children) {
        const rect = child.getBoundingClientRect()
        if (rect.height > 30 && rect.height < 120 && rect.width > vw * 0.45) candidates.push(child)
      }
    }
    document.querySelectorAll('.modal, .popup, .menu, .list').forEach((node) => {
      const rect = node.getBoundingClientRect()
      if (rect.width > 120 && rect.height > 60) candidates.push(node)
    })

    for (const node of candidates) {
      if (!node || node.closest('#we-wallpaper')) continue
      node.classList.add(PANEL_CLASS)
      if (glass.border) node.classList.add('we-glass-border')
      else node.classList.remove('we-glass-border')
      this.observed.add(node)
    }
  }
}
