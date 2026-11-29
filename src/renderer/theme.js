import { buildPalette, pickVariantByBackground } from './theme-palette.js'

// 壁纸主题：让背景真正透出，同时把文字/面板配色固定成可读的一套。
// 与液态玻璃解耦——关闭玻璃只失去模糊，不会露出 any-listen 的原生主题背景。
const STYLE_ID = 'we-theme-style'

function waitForClient(timeoutMs) {
  if (window.__WE_CLIENT__) return Promise.resolve(window.__WE_CLIENT__)
  return new Promise((resolve) => {
    let timer = 0
    const done = () => {
      clearTimeout(timer)
      window.removeEventListener('we-client-ready', done)
      resolve(window.__WE_CLIENT__ || null)
    }
    window.addEventListener('we-client-ready', done, { once: true })
    timer = setTimeout(done, timeoutMs)
  })
}

export class Theme {
  constructor(store) {
    this.store = store
    this.applied = new Set()
    this.themes = []
    this.detectedVariant = null
  }

  async init() {
    this.injectStyle()
    try {
      this.detectedVariant = pickVariantByBackground(
        getComputedStyle(document.documentElement).getPropertyValue('--color-content-background')
      )
    } catch {
      this.detectedVariant = 'dark'
    }
  }

  injectStyle() {
    if (document.getElementById(STYLE_ID)) return
    const style = document.createElement('style')
    style.id = STYLE_ID
    style.textContent = `
      body.we-on #root {
        background: var(--we-root-scrim, rgba(4, 6, 10, 0.45)) !important;
        background-image: none !important;
      }
      body.we-on #root:before { display: none !important; }
      body.we-on #container,
      body.we-on #view { background-color: transparent !important; }
      body.we-on.we-text-shadow #root { text-shadow: var(--we-text-shadow); }
    `
    document.head.append(style)
  }

  async loadThemes() {
    const client = await waitForClient(2000)
    if (!client || typeof client.getThemeList !== 'function') return false
    try {
      const data = await client.getThemeList()
      const list = data && data.themes
      if (!Array.isArray(list) || !list.length) return false
      this.themes = list
      return true
    } catch (error) {
      console.warn('[wallpaper] getThemeList failed', error)
      return false
    }
  }

  resolveVariant(theme) {
    if (theme && (theme.variant === 'dark' || theme.variant === 'light')) return theme.variant
    return this.detectedVariant || 'dark'
  }

  findBase(variant) {
    const list = this.themes || []
    if (variant === 'light') {
      return list.find((theme) => theme && theme.isDark === false && theme.config) || null
    }
    return list.find((theme) => theme && theme.id === 'black') || list.find((theme) => theme && theme.isDark) || null
  }

  update() {
    const config = this.store.get()
    const theme = config.theme || {}
    if (theme.enabled === false) {
      this.deactivate()
      return
    }
    const variant = this.resolveVariant(theme)
    const base = this.findBase(variant)
    const palette = buildPalette({
      themeColors: base && base.config && base.config.themeColors,
      extInfo: base && base.config && base.config.extInfo,
      variant,
      theme
    })

    const root = document.documentElement
    for (const [key, value] of Object.entries(palette.vars)) {
      root.style.setProperty(key, value)
      this.applied.add(key)
    }
    document.body.classList.toggle('we-text-shadow', theme.textShadow !== false)
    document.body.classList.add('we-on')
  }

  deactivate() {
    const root = document.documentElement
    for (const key of this.applied) root.style.removeProperty(key)
    this.applied.clear()
    root.classList.remove('we-text-shadow')
    document.body.classList.remove('we-on', 'we-text-shadow')
  }
}
