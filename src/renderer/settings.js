import { clamp, el } from './util.js'

const TYPE_LABEL = { scene: '场景', web: '网页', video: '视频', image: '图片' }
const TYPE_ORDER = ['scene', 'web', 'video', 'image']

function swatch(type) {
  return { scene: '◈', web: '◇', video: '▶', image: '▣' }[type] || '▩'
}

function row(label, control, hint) {
  return el(
    'label',
    { class: 'we-row' },
    el('span', { class: 'we-row-label', text: label }),
    el('span', { class: 'we-row-control' }, control),
    hint ? el('span', { class: 'we-row-hint', text: hint }) : null
  )
}

function slider({ min, max, step = 1, value, onInput, suffix = '' }) {
  const output = el('span', { class: 'we-slider-value', text: String(value) + suffix })
  const input = el('input', {
    type: 'range',
    min: String(min),
    max: String(max),
    step: String(step),
    value: String(value),
    oninput: (event) => {
      const v = Number(event.target.value)
      output.textContent = String(v) + suffix
      onInput(v)
    }
  })
  return el('span', { class: 'we-slider' }, input, output)
}

function toggle(value, onInput) {
  const input = el('input', { type: 'checkbox', onchange: (event) => onInput(event.target.checked) })
  input.checked = Boolean(value)
  return el('span', { class: 'we-switch' }, input, el('i'))
}

function select(value, options, onInput) {
  const node = el(
    'select',
    { onchange: (event) => onInput(event.target.value) },
    options.map(([val, label]) => {
      const option = el('option', { value: val, text: label })
      if (val === value) option.selected = true
      return option
    })
  )
  return node
}

function color(value, onInput) {
  return el('input', { type: 'color', value: value || '#ffffff', oninput: (event) => onInput(event.target.value) })
}

function button(label, onClick, { primary = false, small = false } = {}) {
  return el('button', { class: `we-btn${primary ? ' primary' : ''}${small ? ' small' : ''}`, onclick: onClick, text: label })
}

function section(title) {
  return el('h3', { class: 'we-section-title', text: title })
}

export class Settings {
  constructor({ api, store, wallpaper, initialLibrary }) {
    this.api = api
    this.store = store
    this.wallpaper = wallpaper
    this.entries = (initialLibrary && initialLibrary.entries) || []
    this.detection = (initialLibrary && initialLibrary.detection) || null
    this.query = ''
    this.types = new Set()
    this.showHidden = false
    this.open = false
    this.tab = 'library'
    this.toastTimer = 0
    this.railTimer = 0
    this.lastFocus = null
  }

  init() {
    this.pauseBtn = el('button', {
      class: 'we-rail-btn',
      title: '暂停/继续',
      'aria-label': '暂停/继续',
      text: '⏸',
      onclick: () => {
        this.wallpaper.togglePause()
        this.applyUi()
        this.toast(this.wallpaper.paused ? '已暂停' : '继续播放')
      }
    })
    this.rail = el(
      'div',
      { id: 'we-rail', role: 'toolbar', 'aria-label': '壁纸引擎快捷操作' },
      el('button', { class: 'we-rail-btn', title: '壁纸库', 'aria-label': '壁纸库', text: '▦', onclick: () => this.toggle('library') }),
      el('button', { class: 'we-rail-btn', title: '外观设置', 'aria-label': '外观设置', text: '⚙', onclick: () => this.toggle('appearance') }),
      el('button', { class: 'we-rail-btn', title: '下一张', 'aria-label': '下一张', text: '⏭', onclick: () => this.wallpaper.next() }),
      this.pauseBtn
    )
    this.handle = el('button', {
      id: 'we-rail-handle',
      type: 'button',
      title: '打开壁纸引擎（Ctrl+Shift+W）',
      'aria-label': '打开壁纸引擎',
      'aria-controls': 'we-panel',
      'aria-expanded': 'false',
      text: '⋯',
      onclick: () => this.toggle(this.tab || 'library')
    })
    this.panel = el('aside', { id: 'we-panel', tabindex: '-1', 'aria-label': '壁纸引擎面板', 'aria-hidden': 'true' })
    this.backdrop = el('div', { id: 'we-backdrop', onclick: () => this.close() })
    this.toastNode = el('div', { id: 'we-toast' })
    document.body.append(this.rail, this.handle, this.panel, this.backdrop, this.toastNode)
    this.bindRail()
    this.buildPanel()
    this.renderLibrary()
    this.applyUi()
    this.onKey = (event) => this.handleKey(event)
    window.addEventListener('keydown', this.onKey)
  }

  bindRail() {
    this.rail.addEventListener('pointerenter', () => this.openRail())
    this.rail.addEventListener('pointerleave', () => this.scheduleRailClose())
    this.rail.addEventListener('focusin', () => this.openRail())
    this.rail.addEventListener('focusout', (event) => {
      if (!this.rail.contains(event.relatedTarget)) this.scheduleRailClose()
    })
    this.handle.addEventListener('pointerenter', () => this.openRail())
    this.handle.addEventListener('focus', () => this.openRail())
  }

  openRail() {
    clearTimeout(this.railTimer)
    this.rail.dataset.open = 'true'
    this.handle.setAttribute('aria-expanded', this.open ? 'true' : 'false')
  }

  closeRail() {
    clearTimeout(this.railTimer)
    this.rail.dataset.open = 'false'
    this.handle.setAttribute('aria-expanded', this.open ? 'true' : 'false')
  }

  scheduleRailClose() {
    clearTimeout(this.railTimer)
    const ui = this.store.get().ui || {}
    this.railTimer = setTimeout(() => {
      if (this.open) return
      if (this.rail.matches(':hover') || this.rail.contains(document.activeElement) || this.handle.matches(':hover') || this.handle === document.activeElement) return
      this.closeRail()
    }, Number(ui.railDelay) || 450)
  }

  applyUi() {
    const ui = this.store.get().ui || {}
    document.body.dataset.weDockMode = ui.dockMode || 'auto'
    document.body.dataset.weDockSide = ui.dockSide || 'right'
    document.documentElement.style.setProperty('--we-drawer-width', `${ui.drawerWidth || 400}px`)
    this.panel.dataset.side = ui.dockSide || 'right'
    this.handle.textContent = ui.dockSide === 'left' ? '›' : '‹'
    this.backdrop.classList.toggle('show', Boolean(this.open && ui.backdrop))
    if (this.pauseBtn) this.pauseBtn.textContent = this.wallpaper.paused ? '▶' : '⏸'
    if (ui.dockMode === 'hidden' && !this.open) this.closeRail()
  }

  handleKey(event) {
    if (event.ctrlKey && event.shiftKey && event.code === 'KeyW') {
      event.preventDefault()
      this.toggle(this.tab)
      return
    }
    if (event.ctrlKey && event.altKey && event.code === 'KeyN') {
      event.preventDefault()
      this.wallpaper.next()
      return
    }
    if (event.key === 'Escape' && this.open) {
      this.close()
      return
    }
    if (event.key === 'Escape' && this.rail.dataset.open === 'true') {
      this.closeRail()
      return
    }
    if (event.key === 'Tab' && this.open) this.trapFocus(event)
  }

  trapFocus(event) {
    const nodes = [...this.panel.querySelectorAll('button, input, select, textarea, [tabindex]:not([tabindex="-1"])')]
      .filter((node) => !node.disabled && node.offsetParent !== null)
    if (!nodes.length) return
    const first = nodes[0]
    const last = nodes[nodes.length - 1]
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault()
      last.focus()
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault()
      first.focus()
    }
  }

  toggle(tab) {
    if (this.open && this.tab === tab) return this.close()
    this.tab = tab
    this.open = true
    this.lastFocus = document.activeElement
    this.panel.classList.add('open')
    this.panel.classList.toggle('left', (this.store.get().ui || {}).dockSide === 'left')
    this.panel.setAttribute('aria-hidden', 'false')
    this.handle.setAttribute('aria-expanded', 'true')
    this.openRail()
    this.buildPanel()
    this.applyUi()
    this.panel.focus({ preventScroll: true })
  }

  close() {
    this.open = false
    this.panel.classList.remove('open')
    this.panel.setAttribute('aria-hidden', 'true')
    this.handle.setAttribute('aria-expanded', 'false')
    this.backdrop.classList.remove('show')
    this.closeRail()
    const target = this.lastFocus && document.contains(this.lastFocus) ? this.lastFocus : this.handle
    target.focus?.({ preventScroll: true })
  }

  toast(message) {
    this.toastNode.textContent = message
    this.toastNode.classList.add('show')
    clearTimeout(this.toastTimer)
    this.toastTimer = setTimeout(() => this.toastNode.classList.remove('show'), 2200)
  }

  buildPanel() {
    this.panel.textContent = ''
    const tabs = [
      ['library', '壁纸库'],
      ['appearance', '外观'],
      ['playback', '播放'],
      ['effects', '特效'],
      ['about', '关于']
    ]
    const head = el(
      'div',
      { class: 'we-panel-head' },
      el('div', { class: 'we-panel-title', text: '壁纸引擎' }),
      el('div', { class: 'we-tabs' }, tabs.map(([id, label]) =>
        el('button', {
          class: 'we-tab' + (this.tab === id ? ' active' : ''),
          text: label,
          onclick: () => {
            this.tab = id
            this.buildPanel()
          }
        })
      )),
      el('button', { class: 'we-close', text: '×', onclick: () => this.close() })
    )
    const body = el('div', { class: 'we-panel-body' })
    if (this.tab === 'library') this.buildLibrary(body)
    if (this.tab === 'appearance') this.buildAppearance(body)
    if (this.tab === 'playback') this.buildPlayback(body)
    if (this.tab === 'effects') this.buildEffects(body)
    if (this.tab === 'about') this.buildAbout(body)
    this.panel.append(head, body)
  }

  buildLibrary(body) {
    const search = el('input', {
      class: 'we-search',
      placeholder: '搜索壁纸…',
      value: this.query,
      oninput: (event) => {
        this.query = event.target.value
        this.renderLibrary()
      }
    })
    const chips = el(
      'div',
      { class: 'we-chips' },
      ['all', ...TYPE_ORDER].map((type) =>
        el('button', {
          class:
            'we-chip' +
            ((type === 'all' && this.types.size === 0) || this.types.has(type) ? ' active' : ''),
          text: type === 'all' ? '全部' : TYPE_LABEL[type],
          onclick: () => {
            if (type === 'all') this.types.clear()
            else if (this.types.has(type)) this.types.delete(type)
            else this.types.add(type)
            this.buildPanel()
          }
        })
      )
    )
    const actions = el(
      'div',
      { class: 'we-actions' },
      button('刷新', async () => {
        this.toast('正在扫描…')
        await this.reload(true)
        this.toast(`找到 ${this.entries.length} 张壁纸`)
      }),
      button('添加文件夹', async () => {
        const result = await this.api.pick('wallpaperFolder')
        await this.reload(true)
        this.toast(result && result.dirs && result.dirs.length ? '已添加文件夹' : '未选择文件夹')
      }),
      button('导入媒体', async () => {
        const result = await this.api.pick('mediaFiles')
        await this.reload(true)
        this.toast(result && result.added && result.added.length ? `已导入 ${result.added.length} 个` : '未导入')
      }),
      button('导入预设', async () => {
        const result = await this.api.importPreset()
        if (result && result.cancelled) return
        if (result && result.config) {
          this.store.replace(result.config)
          this.toast('预设已导入')
        }
      }),
      button('导出预设', async () => {
        const result = await this.api.exportPreset(this.store.get())
        this.toast(result && result.saved ? '预设已导出' : '已取消')
      })
    )
    const hiddenToggle = row(
      '显示已隐藏',
      toggle(this.showHidden, (value) => {
        this.showHidden = value
        this.renderLibrary()
      })
    )
    this.grid = el('div', { class: 'we-grid' })
    body.append(
      el('div', { class: 'we-library-tools' }, search, chips, actions, hiddenToggle),
      this.grid
    )
    const detection = this.detection
    if (!detection || !detection.installations || !detection.installations.length) {
      this.grid.append(
        el('div', { class: 'we-empty', html: '没有找到 Wallpaper Engine。<br>可以点「添加文件夹」直接选场景工程，或「导入媒体」加入图片/视频。' })
      )
    }
    this.renderLibrary()
  }

  filtered() {
    const q = this.query.trim().toLowerCase()
    return this.entries.filter((entry) => {
      if (!this.showHidden && entry.hidden) return false
      if (this.types.size && !this.types.has(entry.type)) return false
      if (q && !String(entry.title || '').toLowerCase().includes(q)) return false
      return true
    })
  }

  renderLibrary() {
    if (!this.grid) return
    this.grid.textContent = ''
    const list = this.filtered()
    this.grid.dataset.count = String(list.length)
    for (const entry of list) {
      const thumb = el('div', { class: 'we-card-thumb' }, el('span', { class: 'we-card-glyph', text: swatch(entry.type) }))
      if (entry.preview) {
        const img = el('img', { src: this.api.fileUrl(entry, entry.preview), loading: 'lazy', alt: '' })
        thumb.append(img)
      } else {
        const img = el('img', { src: this.api.thumbUrl(entry.id), loading: 'lazy', alt: '' })
        img.addEventListener('error', () => img.remove(), { once: true })
        thumb.append(img)
      }
      const card = el(
        'button',
        {
          class: 'we-card' + (this.wallpaper.current() && this.wallpaper.current().id === entry.id ? ' active' : ''),
          title: entry.title,
          onclick: () => {
            this.wallpaper.show(entry)
            this.toast('已切换：' + entry.title)
          }
        },
        thumb,
        el(
          'span',
          { class: 'we-card-meta' },
          el('span', { class: 'we-card-title', text: entry.title }),
          el('span', { class: 'we-card-type', text: (TYPE_LABEL[entry.type] || entry.type) + (entry.hidden ? ' · 已隐藏' : '') })
        )
      )
      const hide = el('button', {
        class: 'we-card-hide',
        title: entry.hidden ? '恢复显示' : '从库里隐藏',
        text: entry.hidden ? '↺' : '✕',
        onclick: async (event) => {
          event.stopPropagation()
          const result = await this.api.hide(entry.id, !entry.hidden)
          entry.hidden = !entry.hidden
          this.renderLibrary()
          this.toast(entry.hidden ? '已隐藏' : '已恢复')
          if (result && Array.isArray(result.hiddenIds)) this.store.get().library.hiddenIds = result.hiddenIds
        }
      })
      card.append(hide)
      this.grid.append(card)
    }
    if (!list.length) this.grid.append(el('div', { class: 'we-empty', text: '没有匹配的壁纸' }))
  }

  async reload(force = false) {
    const data = await this.api.library(force)
    this.entries = data.entries || []
    this.detection = data.detection || this.detection
    this.wallpaper.setEntries(this.entries)
    this.buildPanel()
    return this.entries
  }

  buildAppearance(body) {
    const cfg = this.store.get()
    const theme = cfg.theme || {}
    const glass = cfg.glass
    const wall = cfg.wallpaper
    const ui = cfg.ui || {}
    body.append(
      section('界面'),
      row('入口方式', select(ui.dockMode || 'auto', [['auto', '自动隐藏'], ['pinned', '固定显示'], ['hidden', '完全隐藏']], (v) => {
        this.store.set({ ui: { dockMode: v } })
        this.applyUi()
        if (v === 'hidden') this.toast('入口已隐藏，按 Ctrl+Shift+W 呼出')
      }), '自动隐藏：鼠标靠近边缘才展开'),
      row('停靠边', select(ui.dockSide || 'right', [['right', '右侧'], ['left', '左侧']], (v) => this.store.set({ ui: { dockSide: v } }))),
      row('收起延迟', slider({ min: 0, max: 2000, step: 50, value: ui.railDelay ?? 450, suffix: 'ms', onInput: (v) => this.store.set({ ui: { railDelay: v } }) })),
      row('抽屉宽度', slider({ min: 320, max: 560, step: 20, value: ui.drawerWidth ?? 400, suffix: 'px', onInput: (v) => this.store.set({ ui: { drawerWidth: v } }) })),
      row('打开时暗化背景', toggle(ui.backdrop !== false, (v) => this.store.set({ ui: { backdrop: v } }))),

      section('壁纸主题'),
      row(
        '启用壁纸主题',
        toggle(theme.enabled !== false, (v) => this.store.set({ theme: { enabled: v } })),
        '让背景真正透出壁纸，并把文字与面板固定成可读配色；关闭后恢复原生主题'
      ),
      row('配色', select(theme.variant || 'auto', [['auto', '跟随主题'], ['dark', '深色'], ['light', '浅色']], (v) => this.store.set({ theme: { variant: v } }))),
      row('界面遮罩', slider({ min: 0, max: 85, value: theme.scrim ?? 45, suffix: '%', onInput: (v) => this.store.set({ theme: { scrim: v } }) }), '压暗整窗，保证亮壁纸上也能读清文字'),
      row('背景不透明度', slider({ min: 10, max: 80, value: theme.surfaceOpacity ?? 38, suffix: '%', onInput: (v) => this.store.set({ theme: { surfaceOpacity: v } }) })),
      row('面板不透明度', slider({ min: 20, max: 90, value: theme.panelOpacity ?? 52, suffix: '%', onInput: (v) => this.store.set({ theme: { panelOpacity: v } }) })),
      row('文字阴影', toggle(theme.textShadow !== false, (v) => this.store.set({ theme: { textShadow: v } }))),

      section('液态玻璃'),
      row('启用玻璃', toggle(glass.enabled, (value) => this.store.set({ glass: { enabled: value } })), '关闭后仍然保留壁纸主题，只有模糊消失'),
      row('模糊', slider({ min: 0, max: 60, value: glass.blur, suffix: 'px', onInput: (v) => this.store.set({ glass: { blur: v } }) })),
      row('饱和度', slider({ min: 1, max: 2.5, step: 0.1, value: glass.saturate, onInput: (v) => this.store.set({ glass: { saturate: v } }) })),
      row('染色', color(glass.tint, (v) => this.store.set({ glass: { tint: v } }))),
      row('染色强度', slider({ min: 0, max: 100, value: glass.tintStrength, suffix: '%', onInput: (v) => this.store.set({ glass: { tintStrength: v } }) })),
      row('描边', toggle(glass.border, (value) => this.store.set({ glass: { border: value } }))),

      section('壁纸'),
      row('填充', select(wall.fit, [['cover', '铺满'], ['contain', '完整'], ['stretch', '拉伸']], (v) => this.store.set({ wallpaper: { fit: v } }))),
      row('亮度', slider({ min: 20, max: 160, value: wall.brightness, suffix: '%', onInput: (v) => this.store.set({ wallpaper: { brightness: v } }) })),
      row('对比度', slider({ min: 20, max: 160, value: wall.contrast, suffix: '%', onInput: (v) => this.store.set({ wallpaper: { contrast: v } }) })),
      row('饱和度', slider({ min: 0, max: 200, value: wall.saturation, suffix: '%', onInput: (v) => this.store.set({ wallpaper: { saturation: v } }) })),
      row('不透明度', slider({ min: 0, max: 100, value: wall.opacity, suffix: '%', onInput: (v) => this.store.set({ wallpaper: { opacity: v } }) })),
      row('模糊', slider({ min: 0, max: 30, value: wall.blur, suffix: 'px', onInput: (v) => this.store.set({ wallpaper: { blur: v } }) })),
      row('水平翻转', toggle(wall.flip, (value) => this.store.set({ wallpaper: { flip: value } }))),
      row('过渡时长', slider({ min: 0, max: 2000, step: 50, value: wall.transitionMs, suffix: 'ms', onInput: (v) => this.store.set({ wallpaper: { transitionMs: v } }) })),
      row('底色', color(wall.backgroundColor, (v) => this.store.set({ wallpaper: { backgroundColor: v } })))
    )
  }

  buildPlayback(body) {
    const cfg = this.store.get()
    body.append(
      section('场景 / 网页'),
      row('帧率上限', slider({ min: 15, max: 120, value: cfg.wallpaper.fpsCap, suffix: 'fps', onInput: (v) => this.store.set({ wallpaper: { fpsCap: v } }) })),
      row('自动画质', toggle(cfg.scene.autoQuality, (value) => this.store.set({ scene: { autoQuality: value } }))),
      row('场景脚本', toggle(cfg.scene.scripts, (value) => this.store.set({ scene: { scripts: value } })), '关闭后 SceneScript 不运行'),

      section('视频'),
      row('静音', toggle(cfg.wallpaper.videoMuted, (value) => this.store.set({ wallpaper: { videoMuted: value } }))),
      row('音量', slider({ min: 0, max: 100, value: Math.round(cfg.wallpaper.videoVolume * 100), suffix: '%', onInput: (v) => this.store.set({ wallpaper: { videoVolume: v / 100 } }) })),
      row('倍速', slider({ min: 0.25, max: 4, step: 0.25, value: cfg.wallpaper.playbackRate, suffix: '×', onInput: (v) => this.store.set({ wallpaper: { playbackRate: v } }) })),

      section('轮播'),
      row('启用轮播', toggle(cfg.rotation.enabled, (value) => this.store.set({ rotation: { enabled: value } }))),
      row('间隔', slider({ min: 1, max: 240, value: cfg.rotation.intervalMin, suffix: '分钟', onInput: (v) => this.store.set({ rotation: { intervalMin: v } }) })),
      row('随机', toggle(cfg.rotation.shuffle, (value) => this.store.set({ rotation: { shuffle: value } }))),

      section('暂停规则'),
      row('窗口失焦暂停', toggle(cfg.pause.onBlur, (value) => this.store.set({ pause: { onBlur: value } }))),
      row('最小化暂停', toggle(cfg.pause.onHidden, (value) => this.store.set({ pause: { onHidden: value } }))),
      row('电池低于 25% 暂停', toggle(cfg.pause.onBattery, (value) => this.store.set({ pause: { onBattery: value } }))),
      row('启动时暂停', toggle(cfg.pause.startPaused, (value) => this.store.set({ pause: { startPaused: value } }))),

      section('性能 / 后台'),
      row(
        '后台释放资源',
        toggle(cfg.perf.releaseOnBackground, (value) => this.store.set({ perf: { releaseOnBackground: value } })),
        '最小化或被完全遮挡后卸载场景/网页/视频，恢复时重新加载'
      ),
      row(
        '释放延迟',
        slider({ min: 0, max: 300, step: 5, value: cfg.perf.releaseDelaySec, suffix: '秒', onInput: (v) => this.store.set({ perf: { releaseDelaySec: v } }) }),
        '给快速切换窗口留缓冲；0 表示立即释放'
      ),
      row('后台卸载视频', toggle(cfg.perf.unloadVideo, (value) => this.store.set({ perf: { unloadVideo: value } }))),
      row('失焦降帧', toggle(cfg.perf.throttleOnBlur, (value) => this.store.set({ perf: { throttleOnBlur: value } }))),
      row('失焦帧率', slider({ min: 15, max: 60, value: cfg.perf.fpsOnBlur, suffix: 'fps', onInput: (v) => this.store.set({ perf: { fpsOnBlur: v } }) })),
      row('失焦渲染比例', slider({ min: 50, max: 100, step: 5, value: Math.round(cfg.perf.dprOnBlur * 100), suffix: '%', onInput: (v) => this.store.set({ perf: { dprOnBlur: v / 100 } }) }))
    )
  }

  buildEffects(body) {
    const effects = this.store.get().effects
    body.append(
      section('特效'),
      row('3D 视差', toggle(effects.parallax, (value) => this.store.set({ effects: { parallax: value } }))),
      row('视差强度', slider({ min: 0, max: 40, value: effects.parallaxStrength, suffix: 'px', onInput: (v) => this.store.set({ effects: { parallaxStrength: v } }) })),
      row('点击涟漪', toggle(effects.clickRipple, (value) => this.store.set({ effects: { clickRipple: value } }))),
      row('鼠标拖尾', toggle(effects.trail, (value) => this.store.set({ effects: { trail: value } }))),
      row('拖尾长度', slider({ min: 8, max: 80, value: effects.trailLength, onInput: (v) => this.store.set({ effects: { trailLength: v } }) }))
    )
  }

  buildAbout(body) {
    const cfg = this.store.get()
    body.append(
      section('关于'),
      el('p', { class: 'we-about', html: 'any-listen 壁纸引擎 · 由 DSH 壁纸引擎插件移植。<br>场景/网页壁纸使用 WebWallGL 实时渲染，支持 Wallpaper Engine 工程与 Steam 创意工坊。' }),
      el('p', { class: 'we-about', text: `宿主端口：${window.__WE_PORT__ || '未连接'}` }),
      el('p', { class: 'we-about', text: `壁纸数量：${this.entries.length}` }),
      el(
        'div',
        { class: 'we-actions' },
        button('打开日志目录', () => this.api.post('/api/pick', { kind: 'logs' }).catch(() => this.toast('请在安装目录查看 logs'))),
        button('重新扫描', async () => {
          await this.reload(true)
          this.toast('扫描完成')
        }),
        button('恢复默认外观', () => {
          this.store.set({
            theme: { enabled: true, variant: 'auto', scrim: 45, surfaceOpacity: 38, panelOpacity: 52, textShadow: true },
            glass: { enabled: true, blur: 28, saturate: 1.6, tint: '#ffffff', tintStrength: 0, border: true }
          })
          this.toast('已恢复默认外观')
        })
      )
    )
  }

  destroy() {
    window.removeEventListener('keydown', this.onKey)
    clearTimeout(this.railTimer)
    this.rail && this.rail.remove()
    this.handle && this.handle.remove()
    this.panel && this.panel.remove()
    this.backdrop && this.backdrop.remove()
    this.toastNode && this.toastNode.remove()
  }
}
