'use strict'

const fs = require('node:fs')
const path = require('node:path')

const CONFIG_VERSION = 7

const DEFAULT_CONFIG = {
  version: CONFIG_VERSION,
  activeId: null,
  wallpaper: {
    fit: 'cover',
    brightness: 100,
    contrast: 100,
    saturation: 100,
    opacity: 100,
    blur: 0,
    flip: false,
    transition: 'fade',
    transitionMs: 600,
    videoVolume: 0,
    videoMuted: true,
    playbackRate: 1,
    fpsCap: 60,
    backgroundColor: '#101014'
  },
  scene: {
    autoQuality: true,
    scripts: true,
    pauseWhenHidden: true,
    userProps: {}
  },
  rotation: {
    enabled: false,
    intervalMin: 30,
    shuffle: true,
    seed: null,
    groupId: null
  },
  library: {
    extraDirs: [],
    hiddenIds: [],
    typeFilter: [],
    ratingFilter: [],
    folderFilter: null,
    orientation: 'any',
    contentRating: ['Everyone', 'Questionable']
  },
  theme: {
    enabled: true,
    variant: 'auto',
    scrim: 45,
    surfaceOpacity: 38,
    panelOpacity: 52,
    textShadow: true
  },
  glass: {
    enabled: true,
    alpha: 80,
    veil: 58,
    tint: '#ffffff',
    tintStrength: 0,
    blur: 28,
    saturate: 1.6,
    border: true,
    shadow: true,
    autoContrast: true
  },
  effects: {
    parallax: true,
    parallaxStrength: 12,
    clickRipple: true,
    trail: false,
    trailLength: 24,
    cursor: null,
    font: null
  },
  media: {
    show: true,
    showLyrics: true
  },
  pause: {
    onHidden: true,
    onBlur: false,
    onBattery: false,
    startPaused: false
  },
  perf: {
    releaseOnBackground: true,
    releaseDelaySec: 30,
    unloadVideo: true,
    throttleOnBlur: true,
    fpsOnBlur: 30,
    dprOnBlur: 0.75
  },
  ui: {
    dockMode: 'auto',
    dockSide: 'right',
    railDelay: 450,
    drawerWidth: 400,
    backdrop: true
  }
}

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

/** 深合并：对象递归，数组/标量整体替换，null 视为显式清空 */
function mergeConfig(base, patch) {
  if (!isPlainObject(patch)) return base
  const out = Array.isArray(base) ? [...base] : { ...base }
  for (const [key, value] of Object.entries(patch)) {
    if (value === undefined) continue
    if (isPlainObject(value) && isPlainObject(out[key])) out[key] = mergeConfig(out[key], value)
    else out[key] = value
  }
  return out
}

function normalizeUi(ui) {
  const out = isPlainObject(ui) ? { ...ui } : {}
  if (!['auto', 'pinned', 'hidden'].includes(out.dockMode)) out.dockMode = 'auto'
  if (!['right', 'left'].includes(out.dockSide)) out.dockSide = 'right'
  out.railDelay = Math.min(5000, Math.max(0, Number(out.railDelay) || 0))
  out.drawerWidth = Math.min(560, Math.max(320, Number(out.drawerWidth) || 400))
  out.backdrop = out.backdrop !== false
  return out
}

function normalizePerf(perf) {
  const out = isPlainObject(perf) ? { ...perf } : {}
  out.releaseOnBackground = out.releaseOnBackground !== false
  out.releaseDelaySec = Math.min(300, Math.max(0, Number(out.releaseDelaySec) || 0))
  out.unloadVideo = out.unloadVideo !== false
  out.throttleOnBlur = out.throttleOnBlur !== false
  out.fpsOnBlur = Math.min(60, Math.max(15, Number(out.fpsOnBlur) || 30))
  out.dprOnBlur = Math.min(1, Math.max(0.5, Number(out.dprOnBlur) || 0.75))
  return out
}

function normalizeTheme(theme) {
  const out = isPlainObject(theme) ? { ...theme } : {}
  const num = (value, fallback) => (Number.isFinite(Number(value)) ? Number(value) : fallback)
  out.enabled = out.enabled !== false
  if (!['auto', 'dark', 'light'].includes(out.variant)) out.variant = 'auto'
  out.scrim = Math.min(85, Math.max(0, num(out.scrim, 45)))
  out.surfaceOpacity = Math.min(80, Math.max(10, num(out.surfaceOpacity, 38)))
  out.panelOpacity = Math.min(90, Math.max(20, num(out.panelOpacity, 52)))
  out.textShadow = out.textShadow !== false
  return out
}

function clone(value) {
  return JSON.parse(JSON.stringify(value))
}
class ConfigStore {
  constructor(dir, log) {
    this.dir = dir
    this.file = path.join(dir, 'config.json')
    this.log = log || console
    this.config = clone(DEFAULT_CONFIG)
    this._saveTimer = null
  }

  load() {
    fs.mkdirSync(this.dir, { recursive: true })
    if (!fs.existsSync(this.file)) {
      this.saveNow()
      return this.config
    }
    try {
      const raw = JSON.parse(fs.readFileSync(this.file, 'utf8'))
      const merged = mergeConfig(clone(DEFAULT_CONFIG), raw)
      // v1 的玻璃太透（62%），文字压在亮壁纸上看不清：v2 起改用更实的默认值与整窗暗幕。
      if (!raw.version || raw.version < 4) {
        merged.glass.alpha = DEFAULT_CONFIG.glass.alpha
        merged.glass.blur = DEFAULT_CONFIG.glass.blur
        merged.glass.veil = DEFAULT_CONFIG.glass.veil
      }
      // v6 及更早把对比度遮罩放在 glass.veil；v7 起拆成独立的壁纸主题层。
      if (!raw.version || raw.version < 7) {
        const veil = raw.glass && Number(raw.glass.veil)
        merged.theme.scrim = Number.isFinite(veil) ? Math.min(85, Math.max(0, veil)) : DEFAULT_CONFIG.theme.scrim
      }
      if (!merged.version || merged.version < CONFIG_VERSION) merged.version = CONFIG_VERSION
      merged.theme = normalizeTheme(merged.theme)
      merged.ui = normalizeUi(merged.ui)
      merged.perf = normalizePerf(merged.perf)
      this.config = merged
    } catch (error) {
      this.log.warn?.('config corrupted, reset:', error && error.message)
      try {
        fs.copyFileSync(this.file, this.file + '.bad-' + Date.now())
      } catch {}
      this.config = clone(DEFAULT_CONFIG)
      this.saveNow()
    }
    return this.config
  }

  get() {
    return this.config
  }

  update(patch) {
    this.config = mergeConfig(this.config, patch)
    this.config.theme = normalizeTheme(this.config.theme)
    this.config.ui = normalizeUi(this.config.ui)
    this.config.perf = normalizePerf(this.config.perf)
    this.config.version = CONFIG_VERSION
    this.saveNow()
    return this.config
  }

  saveNow() {
    const tmp = this.file + '.tmp'
    try {
      fs.writeFileSync(tmp, JSON.stringify(this.config, null, 2))
      fs.renameSync(tmp, this.file)
    } catch (error) {
      this.log.warn?.('config save failed:', error && error.message)
    }
  }

  /** 安装预设时整体替换（保留未知字段由 merge 完成） */
  replace(patch) {
    const allowed = clone(DEFAULT_CONFIG)
    this.config = mergeConfig(allowed, patch)
    this.config.theme = normalizeTheme(this.config.theme)
    this.config.ui = normalizeUi(this.config.ui)
    this.config.perf = normalizePerf(this.config.perf)
    this.config.version = CONFIG_VERSION
    this.saveNow()
    return this.config
  }
}

module.exports = { ConfigStore, DEFAULT_CONFIG, CONFIG_VERSION, mergeConfig, normalizeTheme, normalizeUi, normalizePerf, clone }
