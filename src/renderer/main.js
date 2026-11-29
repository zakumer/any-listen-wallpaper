import { createApi } from './api.js'
import { createStore } from './store.js'
import { Theme } from './theme.js'
import { Glass } from './glass.js'
import { Player } from './player.js'
import { Wallpaper } from './wallpaper.js'
import { Effects } from './effects.js'
import { Settings } from './settings.js'

let VERSION = '1.2.1'
// 版本号以安装时写入的 version.txt 为准，避免代码里的常量与 package.json 脱节。
try {
  const res = await fetch('./wallpaper/version.txt', { cache: 'no-store' })
  if (res.ok) VERSION = (await res.text()).trim() || VERSION
} catch {}

function showFatal(message) {
  if (document.getElementById('we-error')) return
  const box = document.createElement('div')
  box.id = 'we-error'
  const title = document.createElement('strong')
  title.textContent = '壁纸引擎未能启动'
  const body = document.createElement('div')
  body.textContent = String(message || '未知错误') + '\n\n可以按 Ctrl+Shift+W 打开面板；若持续失败，请查看安装目录下的 logs/wallpaper.log。'
  box.append(title, body)
  document.body.append(box)
  setTimeout(() => box.remove(), 12000)
}

function statusNode() {
  let node = document.getElementById('we-boot-status')
  if (!node) {
    node = document.createElement('div')
    node.id = 'we-boot-status'
    node.style.cssText =
      'position:fixed;left:50%;bottom:22px;transform:translateX(-50%);z-index:2147483004;' +
      'padding:6px 14px;border-radius:999px;background:rgba(12,16,22,.72);' +
      'border:1px solid rgba(255,255,255,.1);color:rgba(220,232,246,.7);' +
      'font:500 11px/1.4 system-ui,"Microsoft YaHei",sans-serif;letter-spacing:.04em;' +
      'pointer-events:none;transition:opacity .3s ease'
    document.body.append(node)
  }
  return node
}

let hideStatusTimer = 0
function setStatus(text) {
  const node = statusNode()
  node.textContent = text || ''
  node.style.opacity = text ? '1' : '0'
  clearTimeout(hideStatusTimer)
  if (text) hideStatusTimer = setTimeout(() => (node.style.opacity = '0'), 5000)
}

async function boot() {
  const early = window.__WE_EARLY__
  if (!early) throw new Error('early.js 未加载，页面注入可能被破坏')
  const port = await early.ready
  if (!port) throw new Error('没有找到主进程宿主（端口 43180-43189 未响应）')

  const api = createApi()
  const health = await api.health()
  if (!health || !health.ok) throw new Error('宿主健康检查失败')

  const state = await api.state()
  const config = (state && state.config) || {}
  const library = await api.library(false)
  const entries = (library && library.entries) || []

  const store = createStore(config, {
    onSave: (next) => api.saveConfig(next).catch((error) => console.warn('[wallpaper] save config failed', error))
  })

  const theme = new Theme(store)
  await theme.init()
  await theme.loadThemes()
  theme.update()

  const glass = new Glass(store)
  glass.init()

  const player = new Player({ api, store })
  player.init()

  const wallpaper = new Wallpaper({
    api,
    store,
    player,
    onStatus: (text) => setStatus(text)
  })
  await wallpaper.init()
  wallpaper.setEntries(entries)

  const effects = new Effects({ store, wallpaper })
  effects.init()

  const settings = new Settings({ api, store, wallpaper, initialLibrary: library })
  settings.init()

  store.subscribe(() => {
    try {
      theme.update()
      glass.update()
      wallpaper.applyVisuals()
      player.refresh()
      effects.update()
      settings.applyUi()
    } catch (error) {
      console.warn('[wallpaper] apply config failed', error)
    }
  })

  document.documentElement.classList.add('we-wallpaper-host')
  theme.update()
  glass.update()
  wallpaper.applyVisuals()

  // 初次选壁纸：优先上次使用，其次第一张
  const activeId = store.getIn('activeId', null)
  const first = entries.find((entry) => entry.id === activeId) || entries[0]
  if (first) {
    await wallpaper.show(first, { remember: false })
    setStatus(`壁纸引擎 ${VERSION} · ${entries.length} 张壁纸 · 端口 ${port}`)
  } else {
    setStatus('壁纸引擎已就绪，但壁纸库是空的：在面板里添加文件夹或导入媒体')
    settings.toast('壁纸库为空：按 Ctrl+Shift+W 打开壁纸库')
  }

  window.__WE_APP__ = { api, store, theme, glass, player, wallpaper, effects, settings, version: VERSION }
  if (early.log) early.log('info', `renderer booted, port=${port}, entries=${entries.length}`)
  window.dispatchEvent(new CustomEvent('we-ready', { detail: { port, version: VERSION } }))
}

function start() {
  const run = () => {
    boot().catch((error) => {
      console.error('[wallpaper] boot failed', error)
      const early = window.__WE_EARLY__
      if (early && early.log) early.log('error', 'boot failed: ' + ((error && (error.stack || error.message)) || error))
      showFatal(error && error.message ? error.message : error)
    })
  }
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', run, { once: true })
  } else {
    run()
  }
}

start()
