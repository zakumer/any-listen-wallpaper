#!/usr/bin/env node
// 安装器：把 any-listen 的 resources/app.asar 解包成 resources/app，注入宿主与渲染端插件。
// 可逆：原 asar 改名为 app.asar.bak，卸载时还原。
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { extractAsar, readAsarFile } from './asar.mjs'
import { patchMainJs, patchIndexHtml, verifyMainJs, verifyIndexHtml, MAIN_MARKER } from './patch.mjs'

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const INFO_NAME = 'wallpaper-engine-install.json'

function parseArgs(argv) {
  const args = { root: '', dryRun: false, force: false, help: false }
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i]
    if (a === '--root') args.root = argv[++i] || ''
    else if (a === '--dry-run') args.dryRun = true
    else if (a === '--force') args.force = true
    else if (a === '--help' || a === '-h') args.help = true
    else if (!args.root) args.root = a
  }
  return args
}

function exists(p) {
  try {
    fs.accessSync(p)
    return true
  } catch {
    return false
  }
}

function findResources(root) {
  if (!root) return null
  const candidates = [root, path.join(root, 'resources')]
  for (const dir of candidates) {
    if (exists(path.join(dir, 'app.asar'))) return dir
    if (exists(path.join(dir, 'app'))) return dir
  }
  return null
}

function detectDefaultRoots() {
  const roots = []
  if (process.env.ANY_LISTEN_ROOT) roots.push(process.env.ANY_LISTEN_ROOT)
  if (process.env.WE_APP_ROOT) roots.push(process.env.WE_APP_ROOT)
  const bases = ['C:/Program Files/any-listen', 'C:/Program Files (x86)/any-listen', 'D:/any-listen', 'C:/any-listen']
  for (const base of bases) roots.push(base)
  return roots
}

function readAsarJson(asarFile, rel) {
  const buf = readAsarFile(asarFile, rel)
  if (!buf) return null
  try {
    return JSON.parse(buf.toString('utf8'))
  } catch {
    return null
  }
}

function copyDir(src, dest, { skip = () => false } = {}) {
  fs.mkdirSync(dest, { recursive: true })
  let copied = 0
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    if (skip(entry.name)) continue
    const from = path.join(src, entry.name)
    const to = path.join(dest, entry.name)
    if (entry.isDirectory()) copied += copyDir(from, to, { skip })
    else if (entry.isFile()) {
      fs.copyFileSync(from, to)
      copied++
    }
  }
  return copied
}

function patchAppDir(appDir, { token, version, log }) {
  const mainPath = path.join(appDir, 'dist', 'electron', 'main.js')
  const htmlPath = path.join(appDir, 'dist', 'view-main', 'index.html')
  let main = fs.readFileSync(mainPath, 'utf8')
  if (!main.includes(MAIN_MARKER)) {
    main = patchMainJs(main)
    fs.writeFileSync(mainPath, main)
    log('已补丁 main.js（webgl + require wallpaper-host）')
  }
  const errors = verifyMainJs(main)
  if (errors.length) throw new Error('main.js 校验失败：' + errors.join('; '))

  let html = fs.readFileSync(htmlPath, 'utf8')
  html = patchIndexHtml(html, { token, version })
  fs.writeFileSync(htmlPath, html)
  const htmlErrors = verifyIndexHtml(html)
  if (htmlErrors.length) throw new Error('index.html 校验失败：' + htmlErrors.join('; '))
}

function installAssets(appDir, { token }) {
  const hostDest = path.join(appDir, 'dist', 'electron', 'wallpaper-host')
  const rendererDest = path.join(appDir, 'dist', 'view-main', 'wallpaper')
  fs.rmSync(hostDest, { recursive: true, force: true })
  fs.rmSync(rendererDest, { recursive: true, force: true })
  const hostCount = copyDir(path.join(REPO, 'src', 'host'), hostDest, {
    skip: (name) => name.endsWith('.test.js') || name === 'node_modules'
  })
  const rendererCount = copyDir(path.join(REPO, 'src', 'renderer'), rendererDest)
  fs.mkdirSync(path.join(rendererDest), { recursive: true })
  const tokenPath = path.join(rendererDest, 'token.txt')
  fs.writeFileSync(tokenPath, token, 'utf8')
  const version = JSON.parse(fs.readFileSync(path.join(REPO, 'package.json'), 'utf8')).version
  fs.writeFileSync(path.join(rendererDest, 'version.txt'), version, 'utf8')
  return { hostCount, rendererCount }
}

function readInstalledInfo(resourcesDir) {
  try {
    return JSON.parse(fs.readFileSync(path.join(resourcesDir, INFO_NAME), 'utf8'))
  } catch {
    return null
  }
}

function writeInstalledInfo(resourcesDir, info) {
  fs.writeFileSync(path.join(resourcesDir, INFO_NAME), JSON.stringify(info, null, 2))
}

export function findInstallTarget(rootArg) {
  const tried = []
  const roots = rootArg ? [rootArg] : detectDefaultRoots()
  for (const root of roots) {
    tried.push(root)
    const resources = findResources(root)
    if (!resources) continue
    const asar = path.join(resources, 'app.asar')
    const appDir = path.join(resources, 'app')
    let pkg = null
    if (exists(asar)) pkg = readAsarJson(asar, 'package.json')
    if (!pkg && exists(path.join(appDir, 'package.json'))) {
      try {
        pkg = JSON.parse(fs.readFileSync(path.join(appDir, 'package.json'), 'utf8'))
      } catch {}
    }
    if (!pkg || pkg.name !== 'any-listen') continue
    return { root, resources, asar, appDir, pkg }
  }
  throw new Error('找不到 any-listen 安装（试过：' + tried.join(', ') + '）。请用 --root <安装目录> 指定。')
}

export function install({ root, dryRun = false, force = false, log = console.log } = {}) {
  const target = findInstallTarget(root)
  const { resources, asar, pkg } = target
  const appDir = path.join(resources, 'app')
  const backup = path.join(resources, 'app.asar.bak')
  const installed = readInstalledInfo(resources)
  const appVersion = pkg.version
  const repoVersion = JSON.parse(fs.readFileSync(path.join(REPO, 'package.json'), 'utf8')).version

  let mode
  if (force) mode = 'rebuild'
  else if (!exists(appDir)) mode = 'fresh'
  else if (exists(asar)) mode = 'rebuild'
  else if (installed && installed.appVersion && installed.appVersion !== appVersion) mode = 'rebuild'
  else mode = 'refresh'

  log(`any-listen ${appVersion} @ ${resources}`)
  log(`安装模式：${mode}`)
  if (dryRun) return { mode, appDir, backup, appVersion, repoVersion }

  fs.mkdirSync(path.join(appDir, 'dist'), { recursive: true })

  if (mode === 'fresh' || mode === 'rebuild') {
    const tmp = path.join(resources, 'app.tmp-wallpaper')
    fs.rmSync(tmp, { recursive: true, force: true })
    // 首次安装后 asar 已改名为 .bak；重建时必须从备份解包。
    const sourceAsar = exists(asar) ? asar : exists(backup) ? backup : ''
    if (!sourceAsar) throw new Error('找不到 app.asar 或 app.asar.bak，无法重建')
    log(`解包 ${path.basename(sourceAsar)} …`)
    const result = extractAsar(sourceAsar, tmp)
    log(`解包完成：${result.files} 个文件，${(result.bytes / 1048576).toFixed(1)} MB`)

    const token = exists(path.join(resources, 'app', 'dist', 'view-main', 'wallpaper', 'token.txt'))
      ? fs.readFileSync(path.join(resources, 'app', 'dist', 'view-main', 'wallpaper', 'token.txt'), 'utf8').trim()
      : crypto.randomBytes(24).toString('hex')

    patchAppDir(tmp, { token, version: repoVersion, log })
    const counts = installAssets(tmp, { token })
    log(`复制宿主 ${counts.hostCount} 个文件，渲染端 ${counts.rendererCount} 个文件`)

    const old = path.join(resources, 'app.old-wallpaper')
    fs.rmSync(old, { recursive: true, force: true })
    if (exists(appDir)) fs.renameSync(appDir, old)
    if (exists(asar) && sourceAsar === asar) {
      fs.rmSync(backup, { force: true })
      fs.renameSync(asar, backup)
    }
    fs.renameSync(tmp, appDir)
    fs.rmSync(old, { recursive: true, force: true })
  } else {
    // refresh：在已解包的目录上刷新资源与补丁，保留 token。
    const tokenPath = path.join(appDir, 'dist', 'view-main', 'wallpaper', 'token.txt')
    const token = exists(tokenPath) ? fs.readFileSync(tokenPath, 'utf8').trim() : crypto.randomBytes(24).toString('hex')
    patchAppDir(appDir, { token, version: repoVersion, log })
    const counts = installAssets(appDir, { token })
    log(`刷新宿主 ${counts.hostCount} 个文件，渲染端 ${counts.rendererCount} 个文件`)
  }

  const info = {
    appRoot: target.root,
    resourcesDir: resources,
    appAsar: asar,
    backup,
    appVersion,
    pluginVersion: repoVersion,
    installedAt: new Date().toISOString(),
    repo: REPO
  }
  writeInstalledInfo(resources, info)
  log('安装完成。请重启 any-listen。')
  return { mode, info }
}

export function uninstall({ root, log = console.log } = {}) {
  const target = findInstallTarget(root)
  const { resources } = target
  const appDir = path.join(resources, 'app')
  const backup = path.join(resources, 'app.asar.bak')
  const info = readInstalledInfo(resources)
  if (!exists(appDir)) throw new Error('没有找到已解包的 resources/app，可能未安装。')
  fs.rmSync(appDir, { recursive: true, force: true })
  if (exists(backup)) fs.renameSync(backup, path.join(resources, 'app.asar'))
  fs.rmSync(path.join(resources, INFO_NAME), { force: true })
  log(`已卸载并还原 app.asar（${info ? info.appVersion : '?'}）。用户数据保留在 AnyListenDatas/wallpaper-engine。`)
  return { resources }
}

export function verify({ root, log = console.log } = {}) {
  const target = findInstallTarget(root)
  const { resources } = target
  const appDir = path.join(resources, 'app')
  const backup = path.join(resources, 'app.asar.bak')
  const checks = []
  const add = (name, ok, detail = '') => checks.push({ name, ok, detail })

  add('resources/app 存在（已解包）', exists(appDir), appDir)
  add('app.asar.bak 备份存在', exists(backup), backup)
  add('resources/app.asar 已移走', !exists(path.join(resources, 'app.asar')))

  let main = ''
  try {
    main = fs.readFileSync(path.join(appDir, 'dist', 'electron', 'main.js'), 'utf8')
  } catch {}
  const mainErrors = main ? verifyMainJs(main) : ['main.js 不可读']
  add('main.js 补丁正确', mainErrors.length === 0, mainErrors.join('; '))

  let html = ''
  try {
    html = fs.readFileSync(path.join(appDir, 'dist', 'view-main', 'index.html'), 'utf8')
  } catch {}
  const htmlErrors = html ? verifyIndexHtml(html) : ['index.html 不可读']
  add('index.html 注入正确', htmlErrors.length === 0, htmlErrors.join('; '))

  const hostDir = path.join(appDir, 'dist', 'electron', 'wallpaper-host')
  const rendererDir = path.join(appDir, 'dist', 'view-main', 'wallpaper')
  add('宿主文件存在', exists(path.join(hostDir, 'index.js')) && exists(path.join(hostDir, 'server.js')), hostDir)
  add('渲染端文件存在', exists(path.join(rendererDir, 'main.js')) && exists(path.join(rendererDir, 'early.js')), rendererDir)
  add(
    'webwallgl 已就位',
    exists(path.join(rendererDir, 'vendor', 'webwallgl.global.min.js')),
    path.join(rendererDir, 'vendor')
  )
  const tokenPath = path.join(rendererDir, 'token.txt')
  add('token 存在', exists(tokenPath) && fs.readFileSync(tokenPath, 'utf8').trim().length >= 16)

  const info = readInstalledInfo(resources)
  add('安装记录存在', Boolean(info), info ? info.pluginVersion : '')

  for (const c of checks) log(`${c.ok ? '✓' : '✗'} ${c.name}${c.ok || !c.detail ? '' : ' — ' + c.detail}`)
  const ok = checks.every((c) => c.ok)
  if (!ok) throw new Error('校验失败')
  return { checks, ok, info }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = parseArgs(process.argv)
  if (args.help) {
    console.log('用法：node scripts/install.mjs [--root <any-listen 安装目录>] [--dry-run] [--force]')
    process.exit(0)
  }
  try {
    if (process.argv.includes('--uninstall')) uninstall({ root: args.root })
    else if (process.argv.includes('--verify')) verify({ root: args.root })
    else install({ root: args.root, dryRun: args.dryRun, force: args.force })
  } catch (error) {
    console.error('✗ ' + (error && error.message ? error.message : error))
    process.exit(1)
  }
}
