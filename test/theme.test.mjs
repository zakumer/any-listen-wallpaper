import test from 'node:test'
import assert from 'node:assert/strict'
import { buildPalette, luminance, parseColor, pickVariantByBackground } from '../src/renderer/theme-palette.js'

test('parseColor 支持 hex / rgb / rgba', () => {
  assert.deepEqual(parseColor('#0a0b0c'), { r: 10, g: 11, b: 12, a: 1 })
  assert.deepEqual(parseColor('#fff'), { r: 255, g: 255, b: 255, a: 1 })
  assert.deepEqual(parseColor('rgb(1, 2, 3)'), { r: 1, g: 2, b: 3, a: 1 })
  assert.deepEqual(parseColor('rgba(1, 2, 3, 0.5)'), { r: 1, g: 2, b: 3, a: 0.5 })
  assert.equal(parseColor('nope'), null)
  assert.equal(parseColor(undefined), null)
})

test('亮度与深浅判定', () => {
  assert.ok(luminance('rgb(255, 255, 255)') > luminance('rgb(0, 0, 0)'))
  assert.equal(pickVariantByBackground('rgb(250, 250, 250)'), 'light')
  assert.equal(pickVariantByBackground('rgb(20, 22, 26)'), 'dark')
})

test('深色壁纸主题：透明外壳 + 亮色文字', () => {
  const { variant, vars } = buildPalette({
    themeColors: { '--color-850': 'rgb(199, 199, 199)', '--color-primary': 'rgb(150, 150, 150)' },
    extInfo: { '--background-image': 'url(x.png)' },
    variant: 'dark',
    theme: { scrim: 45, surfaceOpacity: 38, panelOpacity: 52, textShadow: true }
  })
  assert.equal(variant, 'dark')
  assert.equal(vars['--background-image'], 'none')
  assert.equal(vars['--background-blur'], '0px')
  assert.equal(vars['--color-850'], 'rgb(199, 199, 199)')
  assert.equal(vars['--color-content-background'], 'rgba(12, 13, 16, 0.380)')
  assert.equal(vars['--color-font'], 'rgb(243, 246, 251)')
  assert.equal(vars['--we-root-scrim'], 'rgba(4, 6, 10, 0.450)')
  assert.equal(vars['--we-panel-fill'], 'rgba(12, 13, 16, 0.520)')
  assert.ok(vars['--we-text-shadow'].includes('rgba(0, 0, 0'))
})

test('浅色壁纸主题：浅色面板 + 深色文字', () => {
  const { vars } = buildPalette({
    themeColors: { '--color-850': 'rgb(66, 66, 66)' },
    variant: 'light',
    theme: { scrim: 20, surfaceOpacity: 55, panelOpacity: 70, textShadow: false }
  })
  // 浅色面板按 1.5× / 1.35× 加实，白色遮罩按 0.25× 减弱。
  assert.equal(vars['--color-content-background'], 'rgba(250, 251, 253, 0.800)')
  assert.equal(vars['--color-font'], 'rgb(24, 28, 35)')
  assert.equal(vars['--we-root-scrim'], 'rgba(255, 255, 255, 0.050)')
  assert.equal(vars['--we-panel-fill'], 'rgba(250, 251, 253, 0.900)')
  assert.equal(vars['--we-text'], 'rgba(20, 24, 30, 0.92)')
  assert.equal(vars['--we-accent'], '#2f6fb7')
})

test('深色壁纸主题：插件面板文字保持亮色', () => {
  const { vars } = buildPalette({ variant: 'dark', theme: {} })
  assert.equal(vars['--we-text'], 'rgba(244, 248, 255, 0.94)')
  assert.equal(vars['--we-accent'], '#7cc4ff')
})

test('主题参数越界时夹紧', () => {
  const { vars } = buildPalette({ variant: 'dark', theme: { scrim: 500, surfaceOpacity: -5, panelOpacity: 0 } })
  assert.equal(vars['--we-root-scrim'], 'rgba(4, 6, 10, 0.850)')
  assert.equal(vars['--color-content-background'], 'rgba(12, 13, 16, 0.100)')
  assert.equal(vars['--we-panel-fill'], 'rgba(12, 13, 16, 0.200)')
})
