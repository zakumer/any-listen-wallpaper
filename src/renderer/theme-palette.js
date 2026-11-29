// 壁纸主题调色板（纯函数，便于单测）。
//
// any-listen 的主题由 232 个 --color-* 变量组成，应用 CSS 再从这些变量派生
// --color-font / --color-content-background 等语义变量。这里以官方内置主题为基底，
// 克隆整张调色板，再覆盖与“背景是否透出壁纸”相关的少数语义变量。

const SURFACE_DARK = { r: 12, g: 13, b: 16 }
const SURFACE_LIGHT = { r: 250, g: 251, b: 253 }

const DARK = {
  font: 'rgb(243, 246, 251)',
  label: 'rgba(226, 234, 245, 0.66)',
  buttonFont: 'rgb(248, 250, 255)',
  border: 'rgba(255, 255, 255, 0.14)',
  button: 'rgba(255, 255, 255, 0.09)',
  buttonHover: 'rgba(255, 255, 255, 0.15)',
  buttonActive: 'rgba(255, 255, 255, 0.21)',
  selected: 'rgba(124, 196, 255, 0.26)',
  scrim: '4, 6, 10',
  shadow: '0 1px 2px rgba(0, 0, 0, 0.62), 0 0 18px rgba(0, 0, 0, 0.32)'
}

const LIGHT = {
  font: 'rgb(24, 28, 35)',
  label: 'rgba(28, 34, 42, 0.7)',
  buttonFont: 'rgb(18, 22, 28)',
  border: 'rgba(0, 0, 0, 0.12)',
  button: 'rgba(0, 0, 0, 0.05)',
  buttonHover: 'rgba(0, 0, 0, 0.09)',
  buttonActive: 'rgba(0, 0, 0, 0.13)',
  selected: 'rgba(46, 125, 206, 0.18)',
  scrim: '255, 255, 255',
  shadow: '0 1px 2px rgba(255, 255, 255, 0.45)'
}

function clamp(n, min, max) {
  return Math.min(max, Math.max(min, n))
}

/** 解析 #rgb / #rrggbb / #rrggbbaa / rgb() / rgba()，失败返回 null。 */
export function parseColor(value) {
  if (typeof value !== 'string') return null
  const text = value.trim()
  const hex = /^#([0-9a-f]{3,8})$/i.exec(text)
  if (hex) {
    const h = hex[1]
    const full = h.length === 3 || h.length === 4 ? [...h].map((c) => c + c).join('') : h
    if (full.length !== 6 && full.length !== 8) return null
    return {
      r: parseInt(full.slice(0, 2), 16),
      g: parseInt(full.slice(2, 4), 16),
      b: parseInt(full.slice(4, 6), 16),
      a: full.length === 8 ? parseInt(full.slice(6, 8), 16) / 255 : 1
    }
  }
  const rgb = /^rgba?\(([^)]+)\)$/i.exec(text)
  if (!rgb) return null
  const parts = rgb[1].split(/[,/\s]+/).filter(Boolean).map(Number)
  if (parts.length < 3 || parts.some((n) => !Number.isFinite(n))) return null
  return { r: parts[0], g: parts[1], b: parts[2], a: parts.length > 3 ? parts[3] : 1 }
}

/** 相对亮度 0..1（sRGB 近似）。 */
export function luminance(color) {
  const c = typeof color === 'string' ? parseColor(color) : color
  if (!c) return 0.5
  const channel = (v) => {
    const x = clamp(v, 0, 255) / 255
    return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4
  }
  return 0.2126 * channel(c.r) + 0.7152 * channel(c.g) + 0.0722 * channel(c.b)
}

/** 读当前主题的背景色，决定壁纸主题该用深色还是浅色文字。 */
export function pickVariantByBackground(value) {
  return luminance(value) > 0.5 ? 'light' : 'dark'
}

function rgbaString(rgb, alpha) {
  return `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, ${clamp(alpha, 0, 1).toFixed(3)})`
}

/**
 * @param {object} options
 * @param {Record<string,string>} [options.themeColors] 主题的 232 个 --color-* 变量
 * @param {Record<string,string>} [options.extInfo]      主题的附加变量
 * @param {'dark'|'light'} options.variant
 * @param {object} options.theme                          { scrim, surfaceOpacity, panelOpacity, textShadow }
 * @returns {{variant:'dark'|'light', vars:Record<string,string>}}
 */
export function buildPalette({ themeColors, extInfo, variant, theme }) {
  const light = variant === 'light'
  const palette = light ? LIGHT : DARK
  const surface = light ? SURFACE_LIGHT : SURFACE_DARK
  const num = (value, fallback) => (Number.isFinite(Number(value)) ? Number(value) : fallback)
  // 浅色面板本身亮度高，需要更实一点才压得住彩色壁纸；深色遮罩也会把画面洗白，所以按比例减弱。
  const scrim = (light ? 0.25 : 1) * clamp(num(theme && theme.scrim, 45), 0, 85) / 100
  const surfaceBase = clamp(num(theme && theme.surfaceOpacity, 38), 10, 80) / 100
  const panelBase = clamp(num(theme && theme.panelOpacity, 52), 20, 90) / 100
  const surfaceAlpha = clamp(light ? surfaceBase * 1.5 : surfaceBase, 0.1, 0.8)
  const panelAlpha = clamp(light ? panelBase * 1.35 : panelBase, 0.2, 0.9)
  const content = palette.font
  const vars = {
    ...(themeColors || {}),
    ...(extInfo || {})
  }

  // 壁纸层负责画面，主题层只负责透明外壳与可读性。
  vars['--background-image'] = 'none'
  vars['--background-blur'] = '0px'
  vars['--background-image-position'] = 'center'
  vars['--background-image-size'] = 'cover'

  vars['--color-content-background'] = rgbaString(surface, surfaceAlpha)
  vars['--color-main-background'] = rgbaString(surface, Math.min(0.92, surfaceAlpha + 0.06))
  vars['--color-app-background'] = rgbaString(surface, Math.min(0.96, surfaceAlpha + 0.12))

  vars['--color-font'] = content
  vars['--color-font-label'] = palette.label
  vars['--color-font-error'] = light ? 'rgb(166, 36, 36)' : 'rgb(255, 156, 156)'
  vars['--color-font-warning'] = light ? 'rgb(140, 92, 12)' : 'rgb(255, 209, 130)'
  vars['--color-button-font'] = palette.buttonFont
  vars['--color-button-font-selected'] = light ? 'rgb(14, 18, 24)' : 'rgb(255, 255, 255)'
  vars['--color-primary-font'] = content
  vars['--color-primary-font-hover'] = light ? 'rgb(12, 16, 22)' : 'rgb(255, 255, 255)'
  vars['--color-primary-font-active'] = light ? 'rgb(12, 16, 22)' : 'rgb(255, 255, 255)'
  vars['--color-border'] = palette.border

  vars['--color-button-background'] = palette.button
  vars['--color-button-background-hover'] = palette.buttonHover
  vars['--color-button-background-active'] = palette.buttonActive
  vars['--color-button-background-selected'] = palette.selected
  vars['--color-primary-background'] = palette.selected
  vars['--color-primary-background-hover'] = light ? 'rgba(46, 125, 206, 0.26)' : 'rgba(124, 196, 255, 0.34)'

  vars['--we-root-scrim'] = `rgba(${palette.scrim}, ${scrim.toFixed(3)})`
  vars['--we-panel-fill'] = rgbaString(surface, panelAlpha)
  vars['--we-surface-soft'] = rgbaString(surface, panelAlpha * 0.45)
  vars['--we-text-shadow'] = palette.shadow

  // 插件自己的面板/抽屉文字（style.css 的 --we-*），必须跟着深浅一起换。
  vars['--we-text'] = light ? 'rgba(20, 24, 30, 0.92)' : 'rgba(244, 248, 255, 0.94)'
  vars['--we-text-dim'] = light ? 'rgba(28, 34, 42, 0.6)' : 'rgba(210, 222, 240, 0.62)'
  vars['--we-card-bg'] = light ? 'rgba(0, 0, 0, 0.05)' : 'rgba(255, 255, 255, 0.05)'
  vars['--we-panel-border'] = light ? 'rgba(0, 0, 0, 0.12)' : 'rgba(255, 255, 255, 0.12)'
  vars['--we-panel-bg'] = light ? 'rgba(250, 251, 253, 0.86)' : 'rgba(18, 22, 30, 0.78)'
  vars['--we-toast-bg'] = light ? 'rgba(255, 255, 255, 0.95)' : 'rgba(14, 18, 25, 0.92)'
  vars['--we-search-bg'] = light ? 'rgba(0, 0, 0, 0.06)' : 'rgba(0, 0, 0, 0.25)'
  vars['--we-placeholder'] = light ? 'rgba(28, 34, 42, 0.45)' : 'rgba(200, 214, 232, 0.42)'
  vars['--we-hover'] = light ? 'rgba(0, 0, 0, 0.07)' : 'rgba(255, 255, 255, 0.1)'
  vars['--we-accent'] = light ? '#2f6fb7' : '#7cc4ff'
  vars['--we-accent-strong'] = light ? '#1f4f8a' : '#a5d8ff'

  return { variant, vars }
}
