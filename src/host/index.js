'use strict'

/**
 * any-listen 壁纸插件 —— 主进程宿主入口。
 * 由打补丁后的 dist/electron/main.js 以 `require("./wallpaper-host")` 载入。
 * 只做三件事：解析数据目录、起本地 HTTP 服务、把 Electron 原生对话框桥给服务。
 */

const fs = require('node:fs')
const path = require('node:path')
const { app, BrowserWindow, dialog } = require('electron')
const { Logger } = require('./log')
const { ConfigStore } = require('./config')
const { ScanService } = require('./scan')
const { WallpaperServer } = require('./server')

const APP_ROOT = path.resolve(__dirname, '..', '..') // resources/app/dist
const WALLPAPER_DIR = path.join(APP_ROOT, 'view-main', 'wallpaper')

function userDataDir() {
  if (process.platform === 'win32') {
    try {
      const portable = path.join(path.dirname(process.execPath), 'portable')
      if (fs.existsSync(portable)) return path.join(portable, 'userData')
    } catch {}
  }
  return app.getPath('userData')
}

function resolveDataDir() {
  return path.join(userDataDir(), 'AnyListenDatas', 'wallpaper-engine')
}

function readToken() {
  try {
    return fs.readFileSync(path.join(WALLPAPER_DIR, 'token.txt'), 'utf8').trim()
  } catch {
    return ''
  }
}

function focusedWindow() {
  return BrowserWindow.getFocusedWindow() || BrowserWindow.getAllWindows()[0] || null
}

let instance = null

function start() {
  if (instance) return instance
  const dataDir = resolveDataDir()
  fs.mkdirSync(dataDir, { recursive: true })
  const log = new Logger(path.join(dataDir, 'logs'))
  const config = new ConfigStore(dataDir, log)
  config.load()
  // scan 需要可变的普通配置对象；ConfigStore.get() 返回同一个引用，
  // 因此 scan 修改 extraDirs/hiddenIds 后由 server 调用 saveNow() 落盘。
  const scan = new ScanService({ dataDir, config: config.get(), log })

  const hooks = {
    async pickDirectory() {
      const win = focusedWindow()
      const result = await (win
        ? dialog.showOpenDialog(win, { title: '选择壁纸文件夹', properties: ['openDirectory', 'multiSelections'] })
        : dialog.showOpenDialog({ title: '选择壁纸文件夹', properties: ['openDirectory', 'multiSelections'] }))
      if (result.canceled) return []
      return result.filePaths
    },
    async pickMediaFiles() {
      const win = focusedWindow()
      const options = {
        title: '导入图片或视频壁纸',
        properties: ['openFile', 'multiSelections'],
        filters: [
          { name: '图片与视频', extensions: ['jpg', 'jpeg', 'png', 'webp', 'gif', 'bmp', 'avif', 'mp4', 'webm', 'mkv', 'mov', 'avi'] },
          { name: '所有文件', extensions: ['*'] }
        ]
      }
      const result = await (win ? dialog.showOpenDialog(win, options) : dialog.showOpenDialog(options))
      if (result.canceled) return []
      return result.filePaths
    },
    async saveJson(text, defaultDir) {
      const win = focusedWindow()
      const stamp = new Date().toISOString().slice(0, 10)
      const options = {
        title: '导出外观预设',
        defaultPath: path.join(defaultDir, `any-listen-wallpaper-${stamp}.json`),
        filters: [{ name: 'JSON', extensions: ['json'] }]
      }
      const result = await (win ? dialog.showSaveDialog(win, options) : dialog.showSaveDialog(options))
      if (result.canceled || !result.filePath) return null
      fs.writeFileSync(result.filePath, text)
      return result.filePath
    },
    async evalInPage(code) {
      const windows = BrowserWindow.getAllWindows().filter((win) => {
        try {
          return win.webContents && win.webContents.getURL().includes('view-main')
        } catch {
          return false
        }
      })
      const win = windows[0] || focusedWindow()
      if (!win || !win.webContents) return null
      return win.webContents.executeJavaScript(String(code), true)
    },
    async openJson() {
      const win = focusedWindow()
      const options = {
        title: '导入外观预设',
        properties: ['openFile'],
        filters: [{ name: 'JSON', extensions: ['json'] }]
      }
      const result = await (win ? dialog.showOpenDialog(win, options) : dialog.showOpenDialog(options))
      if (result.canceled || !result.filePaths[0]) return null
      return fs.readFileSync(result.filePaths[0], 'utf8')
    }
  }

  const version = (() => {
    try {
      return app.getVersion()
    } catch {
      return '0.0.0'
    }
  })()

  const server = new WallpaperServer({
    scan,
    config,
    token: readToken(),
    dataDir,
    log,
    hooks,
    version
  })

  instance = { dataDir, config, scan, server, log, version }
  log.info('wallpaper-host init, dataDir=' + dataDir)

  scan.refresh(true)
  server
    .listen()
    .then((port) => {
      try {
        fs.mkdirSync(dataDir, { recursive: true })
        fs.writeFileSync(path.join(dataDir, 'runtime.json'), JSON.stringify({ port, pid: process.pid, version }, null, 2))
      } catch {}
    })
    .catch((error) => log.error('host failed to listen:', error && error.message))

  return instance
}

function init() {
  if (instance) return
  app.whenReady().then(() => {
    try {
      start()
    } catch (error) {
      console.error('[wallpaper-engine] init failed:', error)
    }
  })
  app.on('before-quit', () => {
    try {
      instance && instance.server.close()
    } catch {}
  })
}

// 被 main.js require 时立即启动：require("./wallpaper-host") 只执行模块体。
init()

module.exports = { init, start, readToken, resolveDataDir, APP_ROOT, WALLPAPER_DIR }
