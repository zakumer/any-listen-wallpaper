/* 壁纸引擎早期注入层：在 any-listen 自己的模块脚本之前执行。
 * 职责：探到宿主端口、截获音频频谱、截获系统媒体控制、截获 IPC client。 */
;(function () {
  'use strict'

  var state = {
    token: window.__WE_TOKEN__ || '',
    port: 0,
    analyser: null,
    freq: null,
    handlers: {},
    client: null,
    ready: null
  }
  window.__WE_TOKEN__ = state.token
  window.__WE_EARLY__ = state

  // ---- 0. 渲染端诊断日志：写到主进程 logs/wallpaper.log ----
  state.pendingLogs = []
  function sendLog(level, message) {
    var entry = [level, String(message || '')]
    if (!state.port) {
      state.pendingLogs.push(entry)
      return
    }
    try {
      fetch('http://127.0.0.1:' + state.port + '/api/log', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-we-token': state.token },
        body: JSON.stringify({ level: entry[0], message: entry[1] })
      }).catch(function () {})
    } catch (e) {}
  }
  state.log = sendLog
  window.addEventListener('error', function (event) {
    var where = (event.filename || '') + ':' + (event.lineno || 0) + ':' + (event.colno || 0)
    sendLog('error', (event.message || 'script error') + ' @ ' + where)
  })
  window.addEventListener('unhandledrejection', function (event) {
    var reason = event.reason
    sendLog('error', 'unhandled rejection: ' + ((reason && (reason.stack || reason.message)) || reason))
  })
  sendLog('info', 'early.js loaded')

  // ---- 1. 找到宿主端口（43180-43189）----
  var ports = []
  for (var p = 43180; p <= 43189; p++) ports.push(p)
  state.ready = new Promise(function (resolve) {
    var pending = ports.length
    var found = 0
    function finish() {
      if (--pending === 0) {
        state.port = found
        window.__WE_PORT__ = found
        var queued = state.pendingLogs.splice(0)
        for (var i = 0; i < queued.length; i++) sendLog(queued[i][0], queued[i][1])
        try {
          window.dispatchEvent(new CustomEvent('we-host-ready', { detail: { port: found } }))
        } catch (e) {}
        resolve(found)
      }
    }
    ports.forEach(function (port) {
      var timer = setTimeout(finish, 1500)
      fetch('http://127.0.0.1:' + port + '/api/health', { cache: 'no-store' })
        .then(function (r) {
          return r.ok ? r.json() : null
        })
        .then(function (info) {
          if (info && info.ok && !found) found = port
        })
        .catch(function () {})
        .then(function () {
          clearTimeout(timer)
          finish()
        })
    })
  })

  // ---- 2. 音频频谱：接管 createMediaElementSource，挂一个静音 analyser ----
  function hookAudio() {
    var AC = window.AudioContext || window.webkitAudioContext
    if (!AC || !AC.prototype || !AC.prototype.createMediaElementSource) return
    var orig = AC.prototype.createMediaElementSource
    AC.prototype.createMediaElementSource = function (element) {
      var source = orig.call(this, element)
      try {
        var analyser = this.createAnalyser()
        analyser.fftSize = 256
        analyser.smoothingTimeConstant = 0.82
        source.connect(analyser)
        var silent = this.createGain()
        silent.gain.value = 0
        analyser.connect(silent)
        silent.connect(this.destination)
        state.analyser = analyser
        state.freq = new Uint8Array(analyser.frequencyBinCount)
        state.context = this
      } catch (error) {
        console.warn('[wallpaper] audio hook failed', error)
      }
      return source
    }
  }
  hookAudio()

  state.getLevels = function (bands) {
    bands = bands || 64
    var out = { left: new Float32Array(bands), right: new Float32Array(bands) }
    var analyser = state.analyser
    if (!analyser) return out
    try {
      analyser.getByteFrequencyData(state.freq)
    } catch (e) {
      return out
    }
    var n = state.freq.length
    // 对数分箱，低频更细，视觉上更接近 WE 的音频可视化。
    var minBin = 1
    var maxBin = Math.min(n - 1, Math.floor(n * 0.72))
    for (var i = 0; i < bands; i++) {
      var a = Math.floor(minBin + (maxBin - minBin) * Math.pow(i / bands, 1.7))
      var b = Math.floor(minBin + (maxBin - minBin) * Math.pow((i + 1) / bands, 1.7))
      if (b <= a) b = a + 1
      var sum = 0
      var count = 0
      for (var k = a; k < b && k < n; k++) {
        sum += state.freq[k]
        count++
      }
      var v = count ? sum / count / 255 : 0
      out.left[i] = v
      out.right[i] = v
    }
    return out
  }

  // ---- 3. 系统媒体：记录应用注册的 mediaSession 处理器，用于反向控制 ----
  function hookMediaSession() {
    var session = navigator.mediaSession
    if (!session || !session.setActionHandler) return
    var orig = session.setActionHandler.bind(session)
    session.setActionHandler = function (action, handler) {
      if (handler) state.handlers[action] = handler
      else delete state.handlers[action]
      try {
        return orig(action, handler)
      } catch (error) {
        console.warn('[wallpaper] mediaSession hook failed', action, error)
      }
    }
  }
  hookMediaSession()

  // ---- 4. IPC：截获 preload 暴露的初始化函数，拿到 client 对象 ----
  function hookIpc() {
    var orig = window.__anylisten_ipc_init__
    if (typeof orig !== 'function') return
    window.__anylisten_ipc_init__ = function (options) {
      var opts = options || {}
      var userOnConnected = opts.onConnected
      var wrapped = {}
      for (var key in opts) {
        if (Object.prototype.hasOwnProperty.call(opts, key)) wrapped[key] = opts[key]
      }
      wrapped.onConnected = function (client) {
        state.client = client
        window.__WE_CLIENT__ = client
        try {
          window.dispatchEvent(new CustomEvent('we-client-ready', { detail: { client: client } }))
        } catch (e) {}
        if (typeof userOnConnected === 'function') return userOnConnected(client)
      }
      return orig.call(this, wrapped)
    }
    state.ipcHooked = true
  }
  hookIpc()
})()
