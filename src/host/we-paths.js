'use strict'

const fs = require('node:fs')
const path = require('node:path')
const { execFileSync } = require('node:child_process')
const { pathKey } = require('./util')

const WE_APP_ID = '431960'

function readRegistrySteamPath() {
  const found = []
  const queries = [
    ['HKCU\\Software\\Valve\\Steam', 'SteamPath'],
    ['HKLM\\SOFTWARE\\WOW6432Node\\Valve\\Steam', 'InstallPath'],
    ['HKLM\\SOFTWARE\\Valve\\Steam', 'InstallPath']
  ]
  for (const [key, value] of queries) {
    try {
      const out = execFileSync('reg', ['query', key, '/v', value], {
        windowsHide: true,
        encoding: 'utf8',
        timeout: 4000
      })
      const m = /REG_SZ\s+(.+)\s*$/m.exec(out)
      if (m) found.push(m[1].trim())
    } catch {}
  }
  return found
}

function guessSteamRoots() {
  const roots = new Set()
  for (const p of readRegistrySteamPath()) roots.add(p)
  const env = process.env
  const candidates = []
  if (env['ProgramFiles(x86)']) candidates.push(path.join(env['ProgramFiles(x86)'], 'Steam'))
  if (env.ProgramFiles) candidates.push(path.join(env.ProgramFiles, 'Steam'))
  if (env['ProgramFiles(x86)']) candidates.push(path.join(env['ProgramFiles(x86)'], 'Valve', 'Steam'))
  for (const drive of ['C', 'D', 'E', 'F', 'G']) {
    candidates.push(drive + ':\\Steam')
    candidates.push(drive + ':\\Program Files (x86)\\Steam')
    candidates.push(drive + ':\\Games\\Steam')
  }
  for (const c of candidates) {
    try {
      if (fs.existsSync(path.join(c, 'steamapps'))) roots.add(c)
    } catch {}
  }
  return [...roots]
}

function parseLibraryFolders(vdfFile) {
  try {
    const text = fs.readFileSync(vdfFile, 'utf8')
    const out = []
    const re = /"path"\s+"([^"]+)"/g
    let m
    while ((m = re.exec(text))) out.push(m[1].replace(/\\\\/g, '\\'))
    return out
  } catch {
    return []
  }
}

/**
 * 返回 Steam 库根目录（每个都含 steamapps）。去重、只保留真实存在的。
 */
function findSteamLibraries() {
  const libraries = new Map()
  for (const steamRoot of guessSteamRoots()) {
    libraries.set(pathKey(steamRoot), steamRoot)
    for (const file of ['steamapps\\libraryfolders.vdf', 'config\\libraryfolders.vdf']) {
      for (const lib of parseLibraryFolders(path.join(steamRoot, file))) libraries.set(pathKey(lib), lib)
    }
  }
  const valid = []
  for (const lib of libraries.values()) {
    try {
      if (fs.existsSync(path.join(lib, 'steamapps'))) {
        // 统一盘符为大写（VDF 里常写成小写，路径本身大小写不敏感）
        valid.push(path.normalize(lib).replace(/^([a-z]):/, (_, d) => d.toUpperCase() + ':'))
      }
    } catch {}
  }
  return valid
}

/** 找出 Wallpaper Engine 的安装目录（含 projects 或 workshop 内容目录任意一个即可） */
function findWallpaperEngine() {
  const installations = []
  for (const lib of findSteamLibraries()) {
    const dir = path.join(lib, 'steamapps', 'common', 'wallpaper_engine')
    try {
      if (fs.existsSync(dir)) installations.push(dir)
    } catch {}
  }
  return { installations, libraries: findSteamLibraries(), appId: WE_APP_ID }
}

/** 汇总扫描根：{kind:'projects'|'workshop', dir} */
function scanRoots(installations, libraries) {
  const roots = new Map()
  const add = (kind, dir) => {
    const key = pathKey(dir)
    if (!roots.has(key)) roots.set(key, { kind, dir })
  }
  for (const install of installations) {
    for (const sub of ['defaultprojects', 'myprojects']) {
      add('projects', path.join(install, 'projects', sub))
    }
  }
  for (const lib of libraries) {
    add('workshop', path.join(lib, 'steamapps', 'workshop', 'content', WE_APP_ID))
  }
  return [...roots.values()].filter((r) => {
    try {
      return fs.statSync(r.dir).isDirectory()
    } catch {
      return false
    }
  })
}

module.exports = { WE_APP_ID, findWallpaperEngine, findSteamLibraries, scanRoots, parseLibraryFolders }
