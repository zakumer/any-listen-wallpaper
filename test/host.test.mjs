import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'

const require = createRequire(import.meta.url)
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const { ConfigStore, DEFAULT_CONFIG } = require(path.join(ROOT, 'src/host/config.js'))
const { Logger } = require(path.join(ROOT, 'src/host/log.js'))
const { ScanService, readProject } = require(path.join(ROOT, 'src/host/scan.js'))
const { WallpaperServer } = require(path.join(ROOT, 'src/host/server.js'))
const { isInside, contains, shortId, pathKey } = require(path.join(ROOT, 'src/host/util.js'))

function tempDir(name) {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'we-' + name + '-'))
}

test('util: isInside / contains 的边界', () => {
  const base = path.resolve('C:/tmp/base')
  assert.equal(isInside(base, path.join(base, 'a')), true)
  assert.equal(isInside(base, base), false)
  assert.equal(contains(base, base), true)
  assert.equal(isInside(base, path.resolve('C:/tmp/base2')), false)
  assert.equal(isInside(base, path.resolve('C:/tmp/other')), false)
  assert.equal(shortId('x'), shortId('x'))
  assert.notEqual(shortId('x'), shortId('y'))
})

test('config: 默认值、深合并、原子落盘', async () => {
  const dir = tempDir('config')
  const log = new Logger(dir)
  const store = new ConfigStore(dir, log)
  const first = store.load()
  assert.equal(first.wallpaper.fit, DEFAULT_CONFIG.wallpaper.fit)
  store.update({ glass: { alpha: 20 }, library: { hiddenIds: ['a'] } })
  await store.saveNow()
  const reloaded = new ConfigStore(dir, log).load()
  assert.equal(reloaded.glass.alpha, 20)
  assert.deepEqual(reloaded.library.hiddenIds, ['a'])
  assert.equal(reloaded.glass.blur, DEFAULT_CONFIG.glass.blur)
  fs.writeFileSync(path.join(dir, 'config.json'), '{oops')
  const recovered = new ConfigStore(dir, log).load()
  assert.equal(recovered.glass.alpha, DEFAULT_CONFIG.glass.alpha)
})

test('config: ui 默认值与非法值归一化', async () => {
  const dir = tempDir('config-ui')
  const log = new Logger(dir)
  const store = new ConfigStore(dir, log)
  const cfg = store.load()
  assert.equal(cfg.ui.dockMode, 'auto')
  assert.equal(cfg.ui.dockSide, 'right')
  assert.equal(cfg.ui.drawerWidth, 400)
  store.update({ ui: { dockMode: 'nope', dockSide: 'up', railDelay: 99999, drawerWidth: 10, backdrop: false } })
  const ui = store.get().ui
  assert.equal(ui.dockMode, 'auto')
  assert.equal(ui.dockSide, 'right')
  assert.equal(ui.railDelay, 5000)
  assert.equal(ui.drawerWidth, 320)
  assert.equal(ui.backdrop, false)
  const reloaded = new ConfigStore(dir, log).load()
  assert.equal(reloaded.ui.dockMode, 'auto')
  assert.equal(reloaded.version, DEFAULT_CONFIG.version)
})

test('config: perf 默认值与非法值归一化', () => {
  const dir = tempDir('config-perf')
  const log = new Logger(dir)
  const store = new ConfigStore(dir, log)
  const cfg = store.load()
  assert.equal(cfg.perf.releaseOnBackground, true)
  assert.equal(cfg.perf.releaseDelaySec, 30)
  assert.equal(cfg.perf.unloadVideo, true)
  assert.equal(cfg.perf.throttleOnBlur, true)
  assert.equal(cfg.perf.fpsOnBlur, 30)
  assert.equal(cfg.perf.dprOnBlur, 0.75)
  store.update({ perf: { releaseOnBackground: false, releaseDelaySec: 9999, fpsOnBlur: 5, dprOnBlur: 2, unloadVideo: false, throttleOnBlur: false } })
  const perf = store.get().perf
  assert.equal(perf.releaseOnBackground, false)
  assert.equal(perf.releaseDelaySec, 300)
  assert.equal(perf.fpsOnBlur, 15)
  assert.equal(perf.dprOnBlur, 1)
  assert.equal(perf.unloadVideo, false)
  assert.equal(perf.throttleOnBlur, false)
})

test('config: 旧版本配置合并后补齐 ui', () => {
  const dir = tempDir('config-old')
  const log = new Logger(dir)
  fs.writeFileSync(path.join(dir, 'config.json'), JSON.stringify({ version: 1, glass: { alpha: 62 } }))
  const store = new ConfigStore(dir, log)
  const cfg = store.load()
  assert.equal(cfg.ui.dockMode, 'auto')
  assert.equal(cfg.ui.backdrop, true)
  assert.equal(cfg.glass.alpha, DEFAULT_CONFIG.glass.alpha)
  assert.equal(cfg.perf.releaseOnBackground, true)
  assert.equal(cfg.perf.releaseDelaySec, 30)
  assert.equal(cfg.version, DEFAULT_CONFIG.version)
})

test('config: theme 默认值与非法值归一化', () => {
  const dir = tempDir('config-theme')
  const log = new Logger(dir)
  const store = new ConfigStore(dir, log)
  const cfg = store.load()
  assert.equal(cfg.theme.enabled, true)
  assert.equal(cfg.theme.variant, 'auto')
  assert.equal(cfg.theme.scrim, 45)
  assert.equal(cfg.theme.surfaceOpacity, 38)
  assert.equal(cfg.theme.panelOpacity, 52)
  assert.equal(cfg.theme.textShadow, true)
  store.update({ theme: { enabled: false, variant: 'weird', scrim: 999, surfaceOpacity: 1, panelOpacity: 100, textShadow: false } })
  const theme = store.get().theme
  assert.equal(theme.enabled, false)
  assert.equal(theme.variant, 'auto')
  assert.equal(theme.scrim, 85)
  assert.equal(theme.surfaceOpacity, 10)
  assert.equal(theme.panelOpacity, 90)
  assert.equal(theme.textShadow, false)
})

test('config: v6 的 glass.veil 迁移到 theme.scrim', () => {
  const dir = tempDir('config-migrate')
  const log = new Logger(dir)
  fs.writeFileSync(path.join(dir, 'config.json'), JSON.stringify({ version: 6, glass: { veil: 70 } }))
  const cfg = new ConfigStore(dir, log).load()
  assert.equal(cfg.theme.scrim, 70)
  assert.equal(cfg.theme.enabled, true)
  assert.equal(cfg.version, DEFAULT_CONFIG.version)
})

test('util: pathKey 忽略大小写与尾部斜杠', () => {
  assert.equal(pathKey('D:\\Steam'), pathKey('d:\\steam'))
  assert.equal(pathKey('D:\\Steam\\'), pathKey('D:\\Steam'))
  assert.notEqual(pathKey('D:\\Steam'), pathKey('D:\\Steam2'))
})

test('we-paths: 扫描根按路径大小写去重', () => {
  const { scanRoots } = require(path.join(ROOT, 'src/host/we-paths.js'))
  const dir = tempDir('roots')
  fs.mkdirSync(path.join(dir, 'steamapps', 'workshop', 'content', '431960'), { recursive: true })
  const roots = scanRoots([], [dir, dir.toUpperCase(), dir + path.sep])
  assert.equal(roots.length, 1)
  assert.equal(roots[0].kind, 'workshop')
})

test('scan: 能读到本机 Wallpaper Engine 库', { timeout: 120000 }, () => {
  const dir = tempDir('scan')
  const config = new ConfigStore(dir, new Logger(dir))
  config.load()
  const scan = new ScanService({ dataDir: dir, config: config.get(), log: new Logger(dir) })
  const entries = scan.refresh(true)
  const detection = scan.detection()
  assert.ok(Array.isArray(entries))
  assert.ok(detection.installations.length > 0, '应能发现 Wallpaper Engine 安装')
  assert.ok(entries.length > 0, '应扫描到壁纸')
  const types = new Set(['scene', 'web', 'video', 'image'])
  for (const entry of entries) {
    assert.ok(types.has(entry.type), `非法类型 ${entry.type}`)
    assert.ok(entry.id && entry.title, 'entry 缺少 id/title')
    assert.ok(typeof entry.path === 'string')
  }
  const scene = entries.find((entry) => entry.type === 'scene')
  assert.ok(scene, '至少应有一个场景壁纸')
  const resolved = scan.resolveFile(scene.id, scene.entry)
  assert.ok(resolved && fs.existsSync(resolved.abs), '场景入口文件应可解析')
  assert.ok(isInside(scene.path, resolved.abs) || contains(scene.path, resolved.abs))
})

test('scan: project.json 越界路径被拒绝', () => {
  const dir = tempDir('evil')
  fs.mkdirSync(path.join(dir, 'proj'))
  fs.writeFileSync(
    path.join(dir, 'proj', 'project.json'),
    JSON.stringify({ title: 'evil', type: 'video', file: '../../etc/passwd' })
  )
  const entry = readProject(path.join(dir, 'proj'), 'custom')
  assert.equal(entry, null)
})

test('server: 鉴权、状态、隐藏、Range 文件', { timeout: 60000 }, async () => {
  const dir = tempDir('server')
  const log = new Logger(dir)
  const config = new ConfigStore(dir, log)
  config.load()
  const scan = new ScanService({ dataDir: dir, config: config.get(), log })
  scan.refresh(true)
  const token = 'test-token'
  const server = new WallpaperServer({
    scan,
    config,
    token,
    dataDir: dir,
    log,
    version: 'test',
    hooks: { pickDirectory: async () => [], pickMediaFiles: async () => [], saveJson: async () => ({ saved: false }), openJson: async () => ({ cancelled: true }) }
  })
  const port = await server.listen()
  assert.ok(port >= 43180 && port <= 43189)
  const base = `http://127.0.0.1:${port}`
  try {
    const health = await fetch(base + '/api/health')
    assert.equal(health.status, 200)
    const noAuth = await fetch(base + '/api/state')
    assert.equal(noAuth.status, 403)
    const state = await fetch(base + '/api/state', { headers: { 'x-we-token': token } })
    assert.equal(state.status, 200)
    const body = await state.json()
    assert.ok(body.config && body.config.wallpaper)
    const library = await fetch(base + '/api/library', { headers: { 'x-we-token': token } }).then((r) => r.json())
    const entry = library.entries[0]
    assert.ok(entry)
    const hide = await fetch(base + '/api/hide', {
      method: 'POST',
      headers: { 'x-we-token': token, 'content-type': 'application/json' },
      body: JSON.stringify({ id: entry.id, hidden: true })
    }).then((r) => r.json())
    assert.ok(hide.hiddenIds.includes(entry.id))
    await fetch(base + '/api/hide', {
      method: 'POST',
      headers: { 'x-we-token': token, 'content-type': 'application/json' },
      body: JSON.stringify({ id: entry.id, hidden: false })
    })
    const file = await fetch(`${base}/f/${encodeURIComponent(entry.id)}/${encodeURIComponent(entry.entry)}`, {
      headers: { 'x-we-token': token, range: 'bytes=0-1023' }
    })
    assert.ok([200, 206].includes(file.status), `文件请求状态 ${file.status}`)
    const buf = await file.arrayBuffer()
    assert.ok(buf.byteLength > 0)
  } finally {
    await server.close()
  }
})

test('patch: 主进程补丁与在线歌单保护（幂等）', async () => {
  const { patchMainJs, verifyMainJs, SYNC_MARKER } = await import('../scripts/patch.mjs')
  const syncFn = [
    'var syncList$2 = async (list) => {',
    '\ttry {',
    '\t\tif (!isUpdated) return;',
    '\t\tawait sendMusicListAction({',
    '\t\t\tdata: { lists: [{ ...list, meta: { ...list.meta, syncTime: Date.now() } }] }',
    '\t\t});',
    '\t} catch (e) {}',
    '};',
    'var handleSyncList$2 = 1;',
    ''
  ].join('\n')
  const original =
    'const p = "view-main.preload.js"; const w = { webgl: false };\n' +
    'const q = { webgl: false };\n' + syncFn
  const once = patchMainJs(original)
  assert.ok(once.includes(SYNC_MARKER), '注入同步保护标记')
  assert.ok(once.includes('songCount: newList.length'), '同步时修正 songCount')
  assert.ok(once.includes('require("./wallpaper-host")'), '注入宿主 require')
  assert.equal(patchMainJs(once), once, '重复 patch 应幂等')
  assert.deepEqual(verifyMainJs(once), [])
})
